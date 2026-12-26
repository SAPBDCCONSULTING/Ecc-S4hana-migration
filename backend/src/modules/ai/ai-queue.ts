import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Queue } from 'bullmq';
import { ENV, type Env } from '../../config/config.module';
import { redisConnection } from '../scans/scan-queue';

export const AI_QUEUE_NAME = 'ai';
export const AI_QUEUE = Symbol('AI_QUEUE');

export interface AiJobData {
  resultId: string;
}

/** The job id is the result id, so queueing the same request twice (reconciler) is a no-op. */
export function enqueueAi(queue: Queue<AiJobData>, resultId: string) {
  return queue.add(
    'ai',
    { resultId },
    {
      jobId: resultId,
      attempts: 3,
      backoff: { type: 'exponential', delay: 10_000 },
      removeOnComplete: { age: 24 * 3600, count: 1_000 },
      removeOnFail: { age: 7 * 24 * 3600 },
    },
  );
}

@Global()
@Module({
  providers: [
    {
      provide: AI_QUEUE,
      inject: [ENV],
      useFactory: (env: Env) =>
        new Queue<AiJobData>(AI_QUEUE_NAME, { connection: redisConnection(env, 'producer') }),
    },
  ],
  exports: [AI_QUEUE],
})
export class AiQueueModule implements OnApplicationShutdown {
  constructor(@Inject(AI_QUEUE) private readonly queue: Queue<AiJobData>) {}

  async onApplicationShutdown(): Promise<void> {
    await this.queue.close();
  }
}
