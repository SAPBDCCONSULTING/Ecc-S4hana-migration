import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { type JobsOptions, Queue } from 'bullmq';
import { ENV, type Env } from '../../config/config.module';

export const SCAN_QUEUE_NAME = 'scans';
export const SCAN_QUEUE = Symbol('SCAN_QUEUE');

export interface ScanJobData {
  scanId: string;
}

/**
 * The job id is the scan id, so adding the same scan twice is a no-op (safe for retries and the reconciler).
 * Deterministic failures (bad export, timeout) are marked unrecoverable by the worker and not retried.
 */
export const SCAN_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5_000 },
  removeOnComplete: { age: 7 * 24 * 3600, count: 1_000 },
  removeOnFail: { age: 30 * 24 * 3600 },
};

export function redisConnection(env: Env, purpose: 'producer' | 'worker') {
  // Workers must retry forever (BullMQ requirement); producers fail fast so an API request never hangs.
  return purpose === 'worker'
    ? { url: env.REDIS_URL, maxRetriesPerRequest: null }
    : { url: env.REDIS_URL, maxRetriesPerRequest: 1, connectTimeout: 5_000 };
}

export function enqueueScan(queue: Queue<ScanJobData>, scanId: string) {
  return queue.add('scan', { scanId }, { ...SCAN_JOB_OPTIONS, jobId: scanId });
}

@Global()
@Module({
  providers: [
    {
      provide: SCAN_QUEUE,
      inject: [ENV],
      useFactory: (env: Env) =>
        new Queue<ScanJobData>(SCAN_QUEUE_NAME, { connection: redisConnection(env, 'producer') }),
    },
  ],
  exports: [SCAN_QUEUE],
})
export class ScanQueueModule implements OnApplicationShutdown {
  constructor(@Inject(SCAN_QUEUE) private readonly queue: Queue<ScanJobData>) {}

  async onApplicationShutdown(): Promise<void> {
    await this.queue.close();
  }
}
