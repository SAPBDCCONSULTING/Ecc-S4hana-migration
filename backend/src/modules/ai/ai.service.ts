import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { type AiKind, type AiResult, type AiUsage, AI_KINDS, type FindingAi } from '@migrax/contracts';
import type { Queue } from 'bullmq';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { AppError, Errors } from '../../common/errors';
import { RateLimiter } from '../../common/rate-limiter';
import { DB, type Database } from '../../database/database.module';
import { aiResults, findings, projects, scanObjects, users } from '../../database/schema';
import { AuditService } from '../audit/audit.service';
import { roleAtLeast } from '../organizations/memberships.service';
import { AccessService } from '../scans/access.service';
import { type AiSettings, currentPeriod, PROMPT_VERSION } from './ai-config';
import { AI_SETTINGS, type AiResultRow, aiResultToDto, cacheKey, monthSpend } from './ai-core';
import { AI_QUEUE, type AiJobData, enqueueAi } from './ai-queue';

type FindingRow = typeof findings.$inferSelect;
type ObjectRow = Pick<typeof scanObjects.$inferSelect, 'files' | 'unreadable' | 'sourceHash'>;

const notConfigured = () => Errors.conflict('AI_NOT_CONFIGURED', 'AI assist is not set up on this server.');
const disabled = () =>
  Errors.conflict(
    'AI_DISABLED',
    'AI assist is off for this project. A lead or admin can turn it on in Settings.',
  );
const NO_SOURCE = 'The export has no readable source for this object, so there is nothing to send.';

const isUniqueViolation = (err: unknown) => {
  const cause = err instanceof Error && err.cause instanceof DatabaseError ? err.cause : err;
  return cause instanceof DatabaseError && cause.code === '23505';
};

@Injectable()
export class AiService {
  private readonly log = new Logger(AiService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(AI_SETTINGS) private readonly settings: AiSettings | null,
    @Inject(AI_QUEUE) private readonly queue: Queue<AiJobData>,
    private readonly access: AccessService,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
  ) {}

  /** The finding and its object, if the user can see it (not found otherwise, as for findings). */
  private async load(userId: string, findingId: string) {
    const [finding] = await this.db.select().from(findings).where(eq(findings.id, findingId)).limit(1);
    if (!finding) throw Errors.notFound('Finding');
    let role;
    let projectId: string;
    try {
      const scan = await this.access.scan(userId, finding.scanId);
      projectId = scan.projectId;
      role = await this.access.organization(userId, scan.organizationId, 'viewer', 'Finding');
    } catch {
      throw Errors.notFound('Finding');
    }
    const [project] = await this.db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    if (!project) throw Errors.notFound('Finding');
    const [object] = finding.objectId
      ? await this.db
          .select({
            files: scanObjects.files,
            unreadable: scanObjects.unreadable,
            sourceHash: scanObjects.sourceHash,
          })
          .from(scanObjects)
          .where(eq(scanObjects.id, finding.objectId))
          .limit(1)
      : [];
    return { finding, project, role, object };
  }

  private hasSource(object: ObjectRow | undefined): boolean {
    return Boolean(object && !object.unreadable && object.files.length > 0);
  }

  /**
   * The answer to show for one kind: a request in flight, else a finished answer for this rule version and
   * this code, else this finding's last failure.
   */
  private async current(
    settings: AiSettings,
    finding: FindingRow,
    projectId: string,
    object: ObjectRow | undefined,
    kind: AiKind,
  ): Promise<AiResultRow | undefined> {
    const rows = await this.db
      .select()
      .from(aiResults)
      .where(
        and(
          eq(aiResults.projectId, projectId),
          eq(aiResults.fingerprint, finding.fingerprint),
          eq(aiResults.kind, kind),
        ),
      )
      .orderBy(desc(aiResults.createdAt))
      .limit(20);
    const active = rows.find((r) => r.status === 'queued' || r.status === 'running');
    if (active) return active;
    const answers = rows.filter(
      (r) =>
        r.model === settings.model &&
        r.promptVersion === PROMPT_VERSION &&
        r.ruleVersion === finding.ruleVersion,
    );
    const succeeded = answers.find(
      (r) =>
        r.status === 'succeeded' &&
        (object?.sourceHash ? r.sourceHash === object.sourceHash : r.scanId === finding.scanId),
    );
    return succeeded ?? answers.find((r) => r.status === 'failed' && r.findingId === finding.id);
  }

  private async toDtos(rows: AiResultRow[]): Promise<Map<string, AiResult>> {
    const ids = [...new Set(rows.map((r) => r.requestedBy).filter((id): id is string => Boolean(id)))];
    const people = ids.length
      ? await this.db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ids))
      : [];
    const byId = new Map(people.map((p) => [p.id, p]));
    return new Map(
      rows.map((r) => [r.id, aiResultToDto(r, r.requestedBy ? (byId.get(r.requestedBy) ?? null) : null)]),
    );
  }

  async forFinding(userId: string, findingId: string): Promise<FindingAi> {
    const { finding, project, role, object } = await this.load(userId, findingId);
    const settings = this.settings;
    const hasSource = this.hasSource(object);
    const base = {
      available: settings !== null,
      enabled: project.aiEnabled,
      canGenerate: settings !== null && project.aiEnabled && hasSource && roleAtLeast(role, 'developer'),
      unavailableReason: hasSource ? null : NO_SOURCE,
    };
    if (!settings) return { ...base, explain: null, fix: null };
    const [explain, fix] = await Promise.all(
      AI_KINDS.map((kind) => this.current(settings, finding, project.id, object, kind)),
    );
    const dtos = await this.toDtos([explain, fix].filter((r): r is AiResultRow => Boolean(r)));
    return {
      ...base,
      explain: explain ? dtos.get(explain.id)! : null,
      fix: fix ? dtos.get(fix.id)! : null,
    };
  }

  /**
   * Starts a request, or returns the answer already known for this code (`fresh: false`). Joins a request
   * already in flight for the same finding and kind.
   */
  async request(
    userId: string,
    findingId: string,
    kind: AiKind,
  ): Promise<{ result: AiResult; fresh: boolean }> {
    const settings = this.settings;
    if (!settings) throw notConfigured();
    const { finding, project, role, object } = await this.load(userId, findingId);
    if (!roleAtLeast(role, 'developer')) throw Errors.forbidden();
    if (!project.aiEnabled) throw disabled();
    if (!this.hasSource(object)) throw Errors.conflict('AI_NO_SOURCE', NO_SOURCE);

    const existing = await this.current(settings, finding, project.id, object, kind);
    if (existing && existing.status !== 'failed') {
      // A finished answer for the same code is reused; an in-flight request is joined.
      return { result: (await this.toDtos([existing])).get(existing.id)!, fresh: false };
    }

    await this.limiter.hit(
      `ai:user:${userId}`,
      settings.perUserHour,
      3600,
      () =>
        new AppError(
          HttpStatus.TOO_MANY_REQUESTS,
          'AI_RATE_LIMITED',
          `You can make ${settings.perUserHour} AI requests per hour. Try again later.`,
        ),
    );
    const spend = await monthSpend(this.db, project.organizationId);
    if (spend.spentUsd >= settings.budgetUsd) {
      throw new AppError(
        HttpStatus.TOO_MANY_REQUESTS,
        'AI_BUDGET_EXCEEDED',
        `This month's AI budget of $${settings.budgetUsd.toFixed(2)} is used up. It resets on the first of next month.`,
      );
    }

    const id = randomUUID();
    let row: AiResultRow;
    try {
      row = await this.db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(aiResults)
          .values({
            id,
            organizationId: project.organizationId,
            projectId: project.id,
            kind,
            fingerprint: finding.fingerprint,
            findingId: finding.id,
            scanId: finding.scanId,
            ruleId: finding.ruleId,
            ruleVersion: finding.ruleVersion,
            model: settings.model,
            promptVersion: PROMPT_VERSION,
            // Known when the object was read before; otherwise the worker fills it in.
            ...(object?.sourceHash
              ? {
                  sourceHash: object.sourceHash,
                  cacheKey: cacheKey({
                    kind,
                    ruleId: finding.ruleId,
                    ruleVersion: finding.ruleVersion,
                    sourceHash: object.sourceHash,
                    model: settings.model,
                  }),
                }
              : {}),
            requestedBy: userId,
          })
          .returning();
        await this.audit.record(
          {
            organizationId: project.organizationId,
            actorId: userId,
            action: 'ai.requested',
            entityType: 'finding',
            entityId: finding.id,
            data: { kind, ruleId: finding.ruleId, model: settings.model, resultId: id },
          },
          tx,
        );
        return inserted!;
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      // Someone started the same request a moment ago: join it.
      const joined = await this.current(settings, finding, project.id, object, kind);
      if (!joined) throw err;
      return { result: (await this.toDtos([joined])).get(joined.id)!, fresh: false };
    }
    // If Redis is down the request stays queued; the AI worker queues waiting requests again.
    await enqueueAi(this.queue, id).catch((err: unknown) =>
      this.log.warn({ resultId: id, err: (err as Error).message }, 'Could not queue AI request; will retry'),
    );
    return { result: (await this.toDtos([row])).get(id)!, fresh: true };
  }

  async usage(userId: string, projectId: string): Promise<AiUsage> {
    const project = await this.access.project(userId, projectId);
    const settings = this.settings;
    const spend = await monthSpend(this.db, project.organizationId);
    const [projectCount] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(aiResults)
      .where(and(eq(aiResults.projectId, projectId), gte(aiResults.createdAt, currentPeriod().start)));
    return {
      available: settings !== null,
      enabled: project.aiEnabled,
      provider: settings?.provider ?? null,
      model: settings?.model ?? null,
      period: spend.period,
      budgetUsd: settings?.budgetUsd ?? 0,
      spentUsd: spend.spentUsd,
      requests: spend.requests,
      projectRequests: projectCount?.count ?? 0,
      perUserHourLimit: settings?.perUserHour ?? 0,
    };
  }
}
