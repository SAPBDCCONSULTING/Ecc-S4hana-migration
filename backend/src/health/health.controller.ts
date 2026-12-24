import { Controller, Get, HttpStatus, Inject, Res, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import type Redis from 'ioredis';
import type { Pool } from 'pg';
import { REDIS } from '../common/redis.module';
import { PG_POOL } from '../database/database.module';
import { StorageService } from '../modules/storage/storage.service';
import { Public } from '../modules/identity/auth.decorators';

async function check(fn: () => Promise<unknown>, timeoutMs = 2_000): Promise<'up' | 'down'> {
  try {
    await Promise.race([
      fn(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs)),
    ]);
    return 'up';
  } catch {
    return 'down';
  }
}

@ApiTags('health')
@Public()
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly storage: StorageService,
  ) {}

  @Get('live')
  @ApiOperation({ summary: 'Process is running' })
  live() {
    return { status: 'up' };
  }

  @Get('ready')
  @ApiOperation({ summary: 'Database, Redis and object storage are reachable' })
  async ready(@Res({ passthrough: true }) reply: FastifyReply) {
    const [database, redis, storage] = await Promise.all([
      check(() => this.pool.query('select 1')),
      check(() => this.redis.ping()),
      check(() => this.storage.ping()),
    ]);
    const ok = database === 'up' && redis === 'up' && storage === 'up';
    void reply.status(ok ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return { status: ok ? 'up' : 'down', checks: { database, redis, storage } };
  }
}
