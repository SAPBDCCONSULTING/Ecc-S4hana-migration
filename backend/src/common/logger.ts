import type { DynamicModule } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import type { Env } from '../config/env';

/** Shared pino setup for the API and the worker: JSON logs, request ids, secrets redacted. */
export function loggerModule(env: Env, service: 'api' | 'worker'): DynamicModule {
  return LoggerModule.forRoot({
    pinoHttp: {
      level: env.LOG_LEVEL,
      base: { service },
      // Fastify already assigns request ids; reuse them so logs and error bodies match.
      genReqId: (req) => String((req as { id?: unknown }).id ?? ''),
      redact: {
        paths: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
        censor: '[redacted]',
      },
      autoLogging: { ignore: (req) => (req.url ?? '').startsWith('/api/health') },
      transport:
        env.NODE_ENV === 'development' ? { target: 'pino-pretty', options: { singleLine: true } } : undefined,
    },
  });
}
