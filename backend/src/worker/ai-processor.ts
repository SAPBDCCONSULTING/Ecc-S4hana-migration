import { Inject, Injectable, Logger } from '@nestjs/common';
import { listZip, ZipRejected } from '@migrax/abap-parser';
import type { AiExplanation, AiFix, AiValidation } from '@migrax/contracts';
import { type CatalogueLoadResult, loadCatalogue } from '@migrax/rule-engine';
import { type Job, UnrecoverableError } from 'bullmq';
import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import { ENV, type Env } from '../config/config.module';
import { DB, type Database } from '../database/database.module';
import { aiResults, findings, projects, scanObjects, scans } from '../database/schema';
import { AuditService } from '../modules/audit/audit.service';
import { type AiSettings, costUsd } from '../modules/ai/ai-config';
import { type AiTask, buildPrompt, contextStats, selectSource, sourceFiles } from '../modules/ai/ai-context';
import { AI_SETTINGS, type AiResultRow, cacheKey, monthSpend, sourceHash } from '../modules/ai/ai-core';
import { AI_PROVIDER, type AiProvider, AiProviderError } from '../modules/ai/ai-provider';
import type { AiJobData } from '../modules/ai/ai-queue';
import { validateFix } from '../modules/ai/ai-validation';
import { ObjectTooLargeError, StorageService } from '../modules/storage/storage.service';
import { dictionaryDirs } from './dictionary-dirs';

/** Answers bigger than this are refused rather than stored (a normal one is a few kilobytes). */
const MAX_ANSWER_CHARS = 200_000;
const MAX_OUTPUT_TOKENS = { explain: 4_000, fix: 16_000 } as const;

/** A request that cannot succeed by retrying: stored as failed with a message for the user. */
class AiJobFailed extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly usage?: { inputTokens: number; outputTokens: number },
  ) {
    super(message);
  }
}

/**
 * Turns one queued AI request into a stored answer. Reads only the object's files from the stored export,
 * reuses an earlier answer for identical code, otherwise asks the provider and checks a suggested fix.
 */
@Injectable()
export class AiProcessor {
  private readonly log = new Logger(AiProcessor.name);
  private catalogue?: CatalogueLoadResult;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(AI_SETTINGS) private readonly settings: AiSettings | null,
    @Inject(AI_PROVIDER) private readonly provider: AiProvider | null,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  private rules(): CatalogueLoadResult {
    this.catalogue ??= loadCatalogue(this.env.CATALOGUE_DIR);
    return this.catalogue;
  }

  async process(job: Job<AiJobData>): Promise<string> {
    const { resultId } = job.data;
    const [row] = await this.db
      .update(aiResults)
      .set({ status: 'running' })
      .where(and(eq(aiResults.id, resultId), inArray(aiResults.status, ['queued', 'running'])))
      .returning();
    if (!row) return 'skipped';
    const started = Date.now();
    try {
      const outcome = await this.answer(row);
      this.log.log({ resultId, kind: row.kind, ms: Date.now() - started, ...outcome }, 'AI request answered');
      return outcome.cached ? 'cached' : 'succeeded';
    } catch (err) {
      const lastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
      const retryable = err instanceof AiProviderError ? err.retryable : !(err instanceof AiJobFailed);
      if (retryable && !lastAttempt) {
        this.log.warn({ resultId, err: (err as Error).message }, 'AI request attempt failed; retrying');
        throw err;
      }
      const failure =
        err instanceof AiJobFailed || err instanceof AiProviderError
          ? { code: err.code, message: err.message, usage: err.usage }
          : {
              code: 'AI_FAILED',
              message: 'The AI request failed unexpectedly. Try again later.',
              usage: undefined,
            };
      if (!(err instanceof AiJobFailed) && !(err instanceof AiProviderError)) {
        this.log.error({ resultId, err: (err as Error).stack ?? String(err) }, 'AI request failed');
      }
      await this.fail(row, failure.code, failure.message, failure.usage);
      throw new UnrecoverableError(failure.message);
    }
  }

  private async fail(
    row: AiResultRow,
    code: string,
    message: string,
    usage?: { inputTokens: number; outputTokens: number },
  ): Promise<void> {
    // A failed answer may still have used tokens; they count towards the budget.
    const cost =
      usage && this.settings ? costUsd(this.settings.price, usage.inputTokens, usage.outputTokens) : 0;
    await this.db
      .update(aiResults)
      .set({
        status: 'failed',
        errorCode: code,
        errorMessage: message,
        inputTokens: usage?.inputTokens ?? 0,
        outputTokens: usage?.outputTokens ?? 0,
        costUsd: cost,
        finishedAt: new Date(),
      })
      .where(and(eq(aiResults.id, row.id), inArray(aiResults.status, ['queued', 'running'])));
    await this.audit.record({
      organizationId: row.organizationId,
      ...(row.requestedBy ? { actorId: row.requestedBy } : {}),
      action: 'ai.failed',
      entityType: 'finding',
      ...(row.findingId ? { entityId: row.findingId } : {}),
      data: { resultId: row.id, kind: row.kind, model: row.model, code, ...(usage ?? {}), costUsd: cost },
    });
    this.log.warn({ resultId: row.id, code }, 'AI request failed');
  }

  private async answer(
    row: AiResultRow,
  ): Promise<{ cached: boolean; inputTokens?: number; costUsd?: number }> {
    const { settings, provider } = this;
    if (!settings || !provider)
      throw new AiJobFailed('AI_NOT_CONFIGURED', 'AI assist is not set up on this server.');

    const [project] = await this.db.select().from(projects).where(eq(projects.id, row.projectId)).limit(1);
    if (!project?.aiEnabled)
      throw new AiJobFailed('AI_DISABLED', 'AI assist was turned off for this project.');
    const [finding] = row.findingId
      ? await this.db.select().from(findings).where(eq(findings.id, row.findingId)).limit(1)
      : [];
    if (!finding) throw new AiJobFailed('AI_FINDING_GONE', 'The finding no longer exists.');
    const [scan] = await this.db.select().from(scans).where(eq(scans.id, finding.scanId)).limit(1);
    const [object] = finding.objectId
      ? await this.db.select().from(scanObjects).where(eq(scanObjects.id, finding.objectId)).limit(1)
      : [];
    if (!scan || !object || object.unreadable || object.files.length === 0) {
      throw new AiJobFailed('AI_NO_SOURCE', 'The export has no readable source for this object.');
    }

    // Only the object's files (and the export settings) are decompressed.
    const wanted = new Set(object.files);
    let zipFiles: Map<string, Uint8Array>;
    try {
      const zip = await this.storage.getBuffer(scan.sourceKey, this.env.UPLOAD_MAX_MB * 1024 * 1024);
      zipFiles = listZip(
        new Uint8Array(zip.buffer, zip.byteOffset, zip.byteLength),
        (p) => wanted.has(p) || p === '.abapgit.xml' || p.endsWith('/.abapgit.xml') || p === 'extract.json',
      ).files;
    } catch (err) {
      if (err instanceof ZipRejected || err instanceof ObjectTooLargeError) {
        throw new AiJobFailed('AI_NO_SOURCE', 'The stored export could not be read.');
      }
      throw err;
    }
    const objectFiles = new Map([...zipFiles].filter(([p]) => wanted.has(p)));
    if (objectFiles.size === 0)
      throw new AiJobFailed('AI_NO_SOURCE', 'The object is missing from the stored export.');
    const extract = await this.extract(scan, zipFiles);

    const hash = sourceHash(objectFiles);
    const key = cacheKey({
      kind: row.kind,
      ruleId: row.ruleId,
      ruleVersion: row.ruleVersion,
      sourceHash: hash,
      model: row.model,
    });
    await this.db
      .update(scanObjects)
      .set({ sourceHash: hash })
      .where(and(eq(scanObjects.id, object.id), isNull(scanObjects.sourceHash)));
    await this.db.update(aiResults).set({ sourceHash: hash, cacheKey: key }).where(eq(aiResults.id, row.id));

    const [earlier] = await this.db
      .select()
      .from(aiResults)
      .where(
        and(
          eq(aiResults.projectId, row.projectId),
          eq(aiResults.cacheKey, key),
          eq(aiResults.status, 'succeeded'),
          ne(aiResults.id, row.id),
        ),
      )
      .limit(1);
    if (earlier) {
      await this.succeed(row, {
        cached: true,
        context: earlier.context,
        explanation: earlier.explanation,
        fix: earlier.fix,
        validation: earlier.validation,
        usage: { inputTokens: 0, outputTokens: 0 },
      });
      return { cached: true };
    }

    // Checked again here: several requests may have been queued before the budget ran out.
    const spend = await monthSpend(this.db, row.organizationId);
    if (spend.spentUsd >= settings.budgetUsd) {
      throw new AiJobFailed('AI_BUDGET_EXCEEDED', "This month's AI budget is used up.");
    }

    const { source, partial } = selectSource(sourceFiles(objectFiles), finding.occurrences);
    if (source.length === 0)
      throw new AiJobFailed('AI_NO_SOURCE', 'No source code was found around the finding.');
    const task: AiTask = {
      kind: row.kind,
      targetRelease: scan.targetRelease,
      rule: {
        id: finding.ruleId,
        version: finding.ruleVersion,
        title: finding.title,
        description: finding.description,
        fixSummary: finding.fix.summary,
        template: finding.fix.template,
        replacements: finding.fix.replacements,
        reference: {
          title: finding.source.title,
          ...(finding.source.note ? { note: finding.source.note } : {}),
        },
      },
      object: { type: object.type, name: object.name },
      occurrences: finding.occurrences.map((o) => ({
        file: o.file,
        line: o.line,
        snippet: o.snippet,
        target: o.target,
      })),
      source,
      partial,
    };
    const prompt = buildPrompt(task);
    const response = await provider.complete({
      kind: row.kind,
      ...prompt,
      task,
      maxOutputTokens: MAX_OUTPUT_TOKENS[row.kind],
    });
    if (JSON.stringify(response.output).length > MAX_ANSWER_CHARS) {
      throw new AiJobFailed('AI_INVALID_OUTPUT', 'The answer was too long to show.', response.usage);
    }

    let validation: AiValidation | null = null;
    if (row.kind === 'fix') {
      const catalogue = this.rules();
      const dictionary = dictionaryDirs(this.env);
      try {
        validation = await validateFix({
          fix: response.output as AiFix,
          objectKey: object.objectKey,
          files: new Map([...zipFiles].filter(([p]) => p !== 'extract.json')),
          sent: source,
          ...(extract === undefined ? {} : { extract }),
          rule: catalogue.rules.find((r) => r.id === finding.ruleId),
          catalogueHash: catalogue.hash,
          ...(dictionary ? { dictionary } : {}),
          targetRelease: scan.targetRelease,
        });
      } catch (err) {
        this.log.warn({ resultId: row.id, err: (err as Error).message }, 'Fix checks could not run');
        validation = {
          status: 'needs_review',
          checks: [{ id: 'rule', result: 'skipped', message: 'The automatic checks could not run.' }],
        };
      }
    }

    const cost = costUsd(settings.price, response.usage.inputTokens, response.usage.outputTokens);
    await this.succeed(row, {
      cached: false,
      context: contextStats(task),
      explanation: row.kind === 'explain' ? (response.output as AiExplanation) : null,
      fix: row.kind === 'fix' ? (response.output as AiFix) : null,
      validation,
      usage: response.usage,
      costUsd: cost,
    });
    return { cached: false, inputTokens: response.usage.inputTokens, costUsd: cost };
  }

  private async succeed(
    row: AiResultRow,
    answer: {
      cached: boolean;
      context: AiResultRow['context'];
      explanation: AiExplanation | null;
      fix: AiFix | null;
      validation: AiValidation | null;
      usage: { inputTokens: number; outputTokens: number };
      costUsd?: number;
    },
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(aiResults)
        .set({
          status: 'succeeded',
          cached: answer.cached,
          context: answer.context,
          explanation: answer.explanation,
          fix: answer.fix,
          validation: answer.validation,
          inputTokens: answer.usage.inputTokens,
          outputTokens: answer.usage.outputTokens,
          costUsd: answer.costUsd ?? 0,
          errorCode: null,
          errorMessage: null,
          finishedAt: new Date(),
        })
        .where(eq(aiResults.id, row.id));
      await this.audit.record(
        {
          organizationId: row.organizationId,
          ...(row.requestedBy ? { actorId: row.requestedBy } : {}),
          action: 'ai.completed',
          entityType: 'finding',
          ...(row.findingId ? { entityId: row.findingId } : {}),
          // Model, tokens and cost only; never the code or the answer.
          data: {
            resultId: row.id,
            kind: row.kind,
            model: row.model,
            cached: answer.cached,
            ...answer.usage,
            costUsd: answer.costUsd ?? 0,
            ...(answer.validation ? { validation: answer.validation.status } : {}),
          },
        },
        tx,
      );
    });
  }

  /** extract.json uploaded separately wins over one inside the ZIP, as in the scan. */
  private async extract(
    scan: typeof scans.$inferSelect,
    zipFiles: Map<string, Uint8Array>,
  ): Promise<unknown> {
    const text = scan.extractKey
      ? (await this.storage.getBuffer(scan.extractKey, this.env.EXTRACT_MAX_MB * 1024 * 1024)).toString(
          'utf8',
        )
      : zipFiles.has('extract.json')
        ? new TextDecoder().decode(zipFiles.get('extract.json'))
        : undefined;
    if (text === undefined) return undefined;
    try {
      return JSON.parse(text.replace(/^\uFEFF/, '')) as unknown;
    } catch {
      return undefined;
    }
  }
}
