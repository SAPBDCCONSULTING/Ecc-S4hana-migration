import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { type Job, type Queue, Worker } from 'bullmq';
import { and, eq, inArray, lt } from 'drizzle-orm';
import { ENV, type Env } from '../config/config.module';
import { DB, type Database } from '../database/database.module';
import { aiResults } from '../database/schema';
import { aiSettings } from '../modules/ai/ai-config';
import { AI_QUEUE, AI_QUEUE_NAME, type AiJobData, enqueueAi } from '../modules/ai/ai-queue';
import { redisConnection } from '../modules/scans/scan-queue';
import { AiProcessor } from './ai-processor';

const HOUSEKEEPING_EVERY_MS = 60_000;
/** Queued this long without a job (Redis was down when it was requested): queue it again. */
const REQUEUE_AFTER_MS = 60_000;
/** Longer than three attempts with the provider timeout and retries; then the job was lost. */
const STUCK_AFTER_MS = 20 * 60_000;

@Injectable()
export class AiWorkerService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger(AiWorkerService.name);
  private worker?: Worker<AiJobData>;
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(DB) private readonly db: Database,
    @Inject(AI_QUEUE) private readonly queue: Queue<AiJobData>,
    private readonly processor: AiProcessor,
  ) {}

  onModuleInit(): void {
    const { settings, problem } = aiSettings(this.env);
    if (!settings) {
      this.log.log({ reason: problem }, 'AI assist is off');
      return;
    }
    this.log.log(
      { provider: settings.provider, model: settings.model, concurrency: this.env.AI_WORKER_CONCURRENCY },
      'AI worker starting',
    );
    this.worker = new Worker<AiJobData>(AI_QUEUE_NAME, (job: Job<AiJobData>) => this.processor.process(job), {
      connection: redisConnection(this.env, 'worker'),
      concurrency: this.env.AI_WORKER_CONCURRENCY,
      lockDuration: 120_000,
      maxStalledCount: 1,
    });
    this.worker.on('error', (err) => this.log.error({ err: err.message }, 'AI worker connection error'));
    const tidy = () =>
      this.housekeeping().catch((err: unknown) =>
        this.log.warn({ err: (err as Error).message }, 'AI housekeeping failed'),
      );
    void tidy();
    this.timer = setInterval(tidy, HOUSEKEEPING_EVERY_MS);
  }

  /** Fails requests whose job was lost (so a new one can start) and queues requests that never got a job. */
  private async housekeeping(): Promise<void> {
    const now = Date.now();
    const stuck = await this.db
      .update(aiResults)
      .set({
        status: 'failed',
        errorCode: 'AI_TIMEOUT',
        errorMessage: 'The request took too long and was stopped. Try again.',
        finishedAt: new Date(),
      })
      .where(
        and(
          inArray(aiResults.status, ['queued', 'running']),
          lt(aiResults.updatedAt, new Date(now - STUCK_AFTER_MS)),
        ),
      )
      .returning({ id: aiResults.id });
    if (stuck.length) this.log.warn({ ids: stuck.map((r) => r.id) }, 'Stopped AI requests that were stuck');

    const waiting = await this.db
      .select({ id: aiResults.id })
      .from(aiResults)
      .where(and(eq(aiResults.status, 'queued'), lt(aiResults.updatedAt, new Date(now - REQUEUE_AFTER_MS))))
      .limit(100);
    // Same job id as the original: a request that still has its job is not queued twice.
    for (const { id } of waiting) await enqueueAi(this.queue, id);
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.worker?.close();
  }
}
