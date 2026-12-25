import { Inject, Injectable, Logger } from '@nestjs/common';
import { inspectExport, ZipRejected } from '@migrax/abap-parser';
import { MAX_SCOPE_PACKAGES, type Inspection } from '@migrax/contracts';
import { exportPrechecks, loadCatalogue, type Precheck, type Rule } from '@migrax/rule-engine';
import { type Job, UnrecoverableError } from 'bullmq';
import { and, eq } from 'drizzle-orm';
import { ENV, type Env } from '../config/config.module';
import { DB, type Database } from '../database/database.module';
import { uploads } from '../database/schema';
import type { InspectJobData } from '../modules/scans/scan-queue';
import { ObjectTooLargeError, StorageService } from '../modules/storage/storage.service';

const MAX_WARNINGS = 50;

/**
 * Reads an upload's file names and metadata (no ABAP parsing) and stores what the setup wizard shows:
 * system facts, pre-checks, and the packages and object types available for the scope.
 */
@Injectable()
export class InspectionProcessor {
  private readonly log = new Logger(InspectionProcessor.name);
  private systemRules?: Rule[];

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    private readonly storage: StorageService,
  ) {}

  /** System pre-check rules (Unicode and similar); the catalogue is validated when the worker starts. */
  private rules(): Rule[] {
    this.systemRules ??= loadCatalogue(this.env.CATALOGUE_DIR).rules.filter(
      (r) => r.status === 'active' && r.matcher.kind === 'system',
    );
    return this.systemRules;
  }

  async process(job: Job<InspectJobData>): Promise<string> {
    const { uploadId } = job.data;
    const [row] = await this.db.select().from(uploads).where(eq(uploads.id, uploadId)).limit(1);
    if (!row || row.status !== 'inspecting') return 'skipped';
    const started = Date.now();
    try {
      const zip = await this.storage.getBuffer(row.sourceKey, this.env.UPLOAD_MAX_MB * 1024 * 1024);
      const extract = row.extractKey
        ? parseJson(
            (await this.storage.getBuffer(row.extractKey, this.env.EXTRACT_MAX_MB * 1024 * 1024)).toString(
              'utf8',
            ),
          )
        : undefined;
      const result = inspectExport(new Uint8Array(zip.buffer, zip.byteOffset, zip.byteLength), {
        ...(extract !== undefined ? { extract } : {}),
      });
      const prechecks: Precheck[] = exportPrechecks(
        {
          system: result.system,
          hasUsage: result.hasUsage,
          objects: result.objects,
          unreadable: result.unreadable,
        },
        this.rules(),
      );
      if (!result.hasExtract) {
        prechecks.unshift({
          id: 'PRE-EXTRACT-001',
          level: 'warning',
          title: 'No extract.json',
          message:
            'System facts (release, Unicode, database) are unknown and there is no usage data. Run the Migrax collector to produce extract.json for a complete assessment.',
        });
      }
      const truncated = result.packages.length > MAX_SCOPE_PACKAGES;
      const inspection: Inspection = {
        rootPackage: result.rootPackage,
        system: result.system,
        hasExtract: result.hasExtract,
        hasUsage: result.hasUsage,
        files: result.files,
        objects: result.objects,
        unreadable: result.unreadable,
        groups: result.groups,
        packages: truncated ? [] : result.packages,
        packagesTruncated: truncated,
        skippedTypes: result.skippedTypes,
        warnings: result.warnings.slice(0, MAX_WARNINGS),
        prechecks,
      };
      await this.db
        .update(uploads)
        .set({ status: 'ready', inspection })
        .where(and(eq(uploads.id, uploadId), eq(uploads.status, 'inspecting')));
      this.log.log(
        { uploadId, objects: result.objects, packages: result.packages.length, ms: Date.now() - started },
        'Upload inspected',
      );
      return 'ready';
    } catch (err) {
      const deterministic = err instanceof ZipRejected || err instanceof ObjectTooLargeError;
      const lastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
      if (!deterministic && !lastAttempt) {
        this.log.warn({ uploadId, err: (err as Error).message }, 'Inspection attempt failed; retrying');
        throw err;
      }
      const message =
        err instanceof ZipRejected
          ? `The export could not be read: ${err.message}`
          : err instanceof ObjectTooLargeError
            ? 'The stored export is larger than the current upload limit.'
            : 'The export could not be checked because a service was unavailable. Upload it again.';
      await this.db
        .update(uploads)
        .set({
          status: 'failed',
          errorCode: err instanceof ZipRejected ? 'INVALID_EXPORT' : 'INSPECTION_FAILED',
          errorMessage: message,
        })
        .where(and(eq(uploads.id, uploadId), eq(uploads.status, 'inspecting')));
      // A file that cannot be read is of no further use; remove it now rather than at retention time.
      await Promise.allSettled(
        [row.sourceKey, row.extractKey]
          .filter((k): k is string => Boolean(k))
          .map((k) => this.storage.delete(k)),
      );
      this.log.warn({ uploadId, err: (err as Error).message }, 'Upload inspection failed');
      throw new UnrecoverableError(message);
    }
  }
}

/** extract.json was validated at upload; a parse failure here only means "no extract". */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return undefined;
  }
}
