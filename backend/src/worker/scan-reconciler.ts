import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { and, inArray, lt } from 'drizzle-orm';
import { DB, type Database } from '../database/database.module';
import { scans } from '../database/schema';
import { enqueueScan, SCAN_QUEUE, type ScanJobData } from '../modules/scans/scan-queue';
import { ScanPersistence } from './scan-persistence';

const QUEUED_GRACE_MS = 30_000;
const RUNNING_GRACE_MS = 2 * 60_000;

/**
 * Keeps the database and the queue consistent:
 * - a queued scan without a job (Redis was down when it was created) is queued again;
 * - a running scan whose job is gone or finished (worker crashed, job exhausted its stall retries) is failed.
 * Safe to run from several workers at once: job ids are scan ids and updates check the current status.
 */
@Injectable()
export class ScanReconciler {
  private readonly log = new Logger(ScanReconciler.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(SCAN_QUEUE) private readonly queue: Queue<ScanJobData>,
    private readonly persistence: ScanPersistence,
  ) {}

  async run(): Promise<void> {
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
