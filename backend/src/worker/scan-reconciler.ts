import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { and, eq, inArray, lt, notExists } from 'drizzle-orm';
import { ENV, type Env } from '../config/config.module';
import { DB, type Database } from '../database/database.module';
import { scans, uploads } from '../database/schema';
import {
  enqueueInspection,
  enqueueScan,
  INSPECT_QUEUE,
  type InspectJobData,
  SCAN_QUEUE,
  type ScanJobData,
} from '../modules/scans/scan-queue';
import { StorageService } from '../modules/storage/storage.service';
import { ScanPersistence } from './scan-persistence';

const QUEUED_GRACE_MS = 30_000;
const RUNNING_GRACE_MS = 2 * 60_000;

/**
 * Keeps the database and the queue consistent:
 * - a queued scan without a job (Redis was down when it was created) is queued again;
 * - a running scan whose job is gone or finished (worker crashed, job exhausted its stall retries) is failed.
 * - an upload still "inspecting" without a job is queued again;
 * - uploads never used by a scan are deleted (row and files) after UPLOAD_RETENTION_HOURS.
 * Safe to run from several workers at once: job ids are scan/upload ids and updates check the current status.
 */
@Injectable()
export class ScanReconciler {
  private readonly log = new Logger(ScanReconciler.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(SCAN_QUEUE) private readonly queue: Queue<ScanJobData>,
    @Inject(INSPECT_QUEUE) private readonly inspections: Queue<InspectJobData>,
    private readonly storage: StorageService,
    private readonly persistence: ScanPersistence,
  ) {}

  async run(): Promise<void> {
    await this.reconcileScans();
    await this.reconcileUploads();
  }

  private async reconcileUploads(): Promise<void> {
    const stuck = await this.db
      .select({ id: uploads.id })
      .from(uploads)
      .where(
        and(eq(uploads.status, 'inspecting'), lt(uploads.updatedAt, new Date(Date.now() - QUEUED_GRACE_MS))),
      )
      .limit(200);
    for (const upload of stuck) {
      const job = await this.inspections.getJob(upload.id);
      const state = job ? await job.getState() : 'missing';
      if (state === 'missing' || state === 'unknown') {
        await enqueueInspection(this.inspections, upload.id);
        this.log.warn({ uploadId: upload.id }, 'Upload had no inspection job; queued it again');
      } else if (state === 'completed' || state === 'failed') {
        await this.db
          .update(uploads)
          .set({
            status: 'failed',
            errorCode: 'INSPECTION_FAILED',
            errorMessage: 'The export could not be checked. Upload it again.',
          })
          .where(and(eq(uploads.id, upload.id), eq(uploads.status, 'inspecting')));
      }
    }

    // Abandoned uploads: never scanned, older than the retention period. Scanned uploads stay (scans read them).
    const cutoff = new Date(Date.now() - this.env.UPLOAD_RETENTION_HOURS * 3600_000);
    const expired = await this.db
      .select({ id: uploads.id, sourceKey: uploads.sourceKey, extractKey: uploads.extractKey })
      .from(uploads)
      .where(
        and(
          lt(uploads.createdAt, cutoff),
          inArray(uploads.status, ['ready', 'failed']),
          notExists(this.db.select({ id: scans.id }).from(scans).where(eq(scans.uploadId, uploads.id))),
        ),
      )
      .limit(100);
    for (const upload of expired) {
      const keys = [upload.sourceKey, upload.extractKey].filter((k): k is string => Boolean(k));
      const results = await Promise.allSettled(keys.map((k) => this.storage.delete(k)));
      if (results.some((r) => r.status === 'rejected')) continue; // keep the row so the next run retries
      await this.db
        .delete(uploads)
        .where(
          and(
            eq(uploads.id, upload.id),
            notExists(this.db.select({ id: scans.id }).from(scans).where(eq(scans.uploadId, uploads.id))),
          ),
        );
      this.log.log({ uploadId: upload.id }, 'Removed an upload that was never scanned');
    }
  }

  private async reconcileScans(): Promise<void> {
    const now = Date.now();
    const active = await this.db
      .select({ id: scans.id, status: scans.status, updatedAt: scans.updatedAt })
      .from(scans)
      .where(
        and(
          inArray(scans.status, ['queued', 'running']),
          lt(scans.updatedAt, new Date(now - QUEUED_GRACE_MS)),
        ),
      )
      .limit(500);
    for (const scan of active) {
      const job = await this.queue.getJob(scan.id);
      const state = job ? await job.getState() : 'missing';
      const alive = ['waiting', 'active', 'delayed', 'prioritized', 'waiting-children'].includes(state);
      if (alive) continue;
      if (scan.status === 'queued' && (state === 'missing' || state === 'unknown')) {
        await enqueueScan(this.queue, scan.id);
        this.log.warn({ scanId: scan.id }, 'Queued scan had no job; queued it again');
      } else if (scan.status === 'running' && now - scan.updatedAt.getTime() > RUNNING_GRACE_MS) {
        await this.persistence.finish(scan.id, 'failed', {
          code: 'SCAN_INTERRUPTED',
          message: 'The scan was interrupted (the worker stopped). Start the scan again.',
        });
        this.log.warn({ scanId: scan.id, state }, 'Running scan had no live job; marked failed');
      } else if (scan.status === 'queued' && (state === 'failed' || state === 'completed')) {
        await this.persistence.finish(scan.id, 'failed', {
          code: 'SCAN_INTERRUPTED',
          message: 'The scan job ended without a result. Start the scan again.',
        });
      }
    }
  }
}
