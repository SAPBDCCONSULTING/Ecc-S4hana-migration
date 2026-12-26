import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { type AppError, Errors } from './errors';
import { REDIS } from './redis.module';

/** Fixed-window limiter stored in Redis, so it holds across several API instances. */
@Injectable()
export class RateLimiter {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  /** Throws `error` (RATE_LIMITED by default) once `key` has been hit more than `max` times within `windowSeconds`. */
  async hit(
    key: string,
    max: number,
    windowSeconds: number,
    error: () => AppError = Errors.rateLimited,
  ): Promise<void> {
    const redisKey = `ratelimit:${key}`;
    const [[, count]] = (await this.redis
      .multi()
      .incr(redisKey)
      .expire(redisKey, windowSeconds, 'NX')
      .exec()) as [[Error | null, number]];
    if (count > max) throw error();
  }

  async reset(key: string): Promise<void> {
    await this.redis.del(`ratelimit:${key}`);
  }
}
