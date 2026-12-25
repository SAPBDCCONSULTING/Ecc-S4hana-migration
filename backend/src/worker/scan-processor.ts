import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ScanStage } from '@migrax/contracts';
import { type Job, UnrecoverableError } from 'bullmq';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { ENV, type Env } from '../config/config.module';
import { DB, type Database } from '../database/database.module';
import { scans } from '../database/schema';
import type { ScanJobData } from '../modules/scans/scan-queue';
import { ObjectTooLargeError, StorageService } from '../modules/storage/storage.service';
import { runInThread, ScanCancelled, ScanError } from './run-in-thread';
import { ScanPersistence } from './scan-persistence';

/** Turns one queued scan into stored findings. Safe to run again for the same scan (retries, redelivery). */
@Injectable()
export class ScanProcessor {
  private readonly log = new Logger(ScanProcessor.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    private readonly storage: StorageService,
    private readonly persistence: ScanPersistence,
  ) {}

  private async setStage(scanId: string, stage: ScanStage, progress: number): Promise<boolean> {
    const [row] = await this.db
      .update(scans)
      .set({ stage, progress })
      .where(and(eq(scans.id, scanId), eq(scans.status, 'running')))
      .returning({ cancel: scans.cancelRequested });
    if (!row) return false;
    if (row.cancel) throw new ScanCancelled('Cancelled by user');
    return true;
  }

  /** Touches updated_at (heartbeat for the reconciler) and reports whether a cancel was requested. */
  private async heartbeat(scanId: string): Promise<boolean> {
    const [row] = await this.db
      .update(scans)
      .set({ updatedAt: new Date() })
      .where(eq(scans.id, scanId))
      .returning({ cancel: scans.cancelRequested, status: scans.status });
    return !row || row.cancel || row.status !== 'running';
  }

  private dictionaryDirs(): { sourceDir: string; targetDir: string } | undefined {
    const sourceDir = join(this.env.DICTIONARY_DIR, this.env.DICTIONARY_SOURCE);
    const targetDir = join(this.env.DICTIONARY_DIR, this.env.DICTIONARY_TARGET);
    return existsSync(join(sourceDir, 'meta.json')) && existsSync(join(targetDir, 'meta.json'))
      ? { sourceDir, targetDir }
      : undefined;
  }

  async process(job: Job<ScanJobData>): Promise<string> {
    const { scanId } = job.data;
    const [claimed] = await this.db
      .update(scans)
      .set({
        status: 'running',
        stage: 'downloading',
        progress: 5,
        attempts: sql`${scans.attempts} + 1`,
        startedAt: sql`coalesce(${scans.startedAt}, now())`,
      })
      .where(
        and(
          eq(scans.id, scanId),
          inArray(scans.status, ['queued', 'running']),
          eq(scans.cancelRequested, false),
        ),
      )
      .returning();
    if (!claimed) {
      // Already finished, deleted, or cancelled before it started.
      await this.persistence.finish(scanId, 'cancelled');
      return 'skipped';
    }
    const started = Date.now();
    this.log.log({ scanId, attempt: job.attemptsMade + 1 }, 'Scan started');

    try {
      const maxBytes = this.env.UPLOAD_MAX_MB * 1024 * 1024;
      const zip = await this.storage.getBuffer(claimed.sourceKey, maxBytes);
      const extract = claimed.extractKey
        ? (await this.storage.getBuffer(claimed.extractKey, this.env.EXTRACT_MAX_MB * 1024 * 1024)).toString(
            'utf8',
          )
        : undefined;
      const downloadMs = Date.now() - started;

      await this.setStage(scanId, 'analysing', 15);
      const dictionary = this.dictionaryDirs();
      // Copy into a dedicated buffer so it can be transferred to the thread without detaching a shared pool.
      const bytes = new Uint8Array(zip.length);
      bytes.set(zip);
      const result = await runInThread(
        {
          zip: bytes.buffer,
          ...(extract !== undefined ? { extract } : {}),
          catalogueDir: this.env.CATALOGUE_DIR,
          ...(dictionary ? { dictionary } : {}),
          targetRelease: claimed.targetRelease,
          scope: claimed.scope ?? null,
        },
        {
          timeoutMs: this.env.SCAN_TIMEOUT_MINUTES * 60_000,
          maxHeapMb: this.env.SCAN_MAX_HEAP_MB,
          heartbeat: () => this.heartbeat(scanId),
        },
      );
      if (!dictionary) {
        result.report.warnings.unshift({
          message:
            'Reference dictionaries are not imported, so dictionary comparison rules (DICT-*) did not run.',
        });
      }

      await this.setStage(scanId, 'saving', 85);
      const saved = await this.persistence.saveResult(scanId, result.report, result.rules, result.rulesRun, {
        downloadMs,
        totalMs: Date.now() - started,
      });
      if (!saved) throw new ScanCancelled('Cancelled by user');
      this.log.log(
        {
          scanId,
          findings: result.report.findings.length,
          objects: result.report.objects.length,
          ms: Date.now() - started,
        },
        'Scan finished',
      );
      return 'succeeded';
    } catch (err) {
      return this.handleFailure(job, scanId, err);
    }
  }

  private async handleFailure(job: Job<ScanJobData>, scanId: string, err: unknown): Promise<string> {
    if (err instanceof ScanCancelled) {
      await this.persistence.finish(scanId, 'cancelled');
      this.log.log({ scanId }, 'Scan cancelled');
      return 'cancelled';
    }
    if (err instanceof ObjectTooLargeError) {
      err = new ScanError('UPLOAD_TOO_LARGE', 'The stored export is larger than the current upload limit.');
    }
    if (err instanceof ScanError && !err.retryable) {
      await this.persistence.finish(scanId, 'failed', { code: err.code, message: err.message });
      this.log.warn({ scanId, code: err.code, err: err.message, detail: err.detail }, 'Scan failed');
      throw new UnrecoverableError(err.message);
    }
    // Transient (storage, database): retry with backoff; fail the scan on the last attempt.
    const lastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    this.log.error({ scanId, err: (err as Error).message, lastAttempt }, 'Scan attempt failed');
    if (lastAttempt) {
      await this.persistence.finish(scanId, 'failed', {
        code: 'SCAN_FAILED',
        message: 'The scan could not be completed because a service was unavailable. Try again.',
      });
    } else {
      await this.db
        .update(scans)
        .set({ stage: 'queued', progress: 0 })
        .where(and(eq(scans.id, scanId), eq(scans.status, 'running')));
    }
    throw err;
  }
}
