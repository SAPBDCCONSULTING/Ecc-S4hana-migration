import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import fastifyCookie from '@fastify/cookie';
import fastifyHelmet from '@fastify/helmet';
import fastifyMultipart from '@fastify/multipart';
import { VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { getEnv } from './config/env';
import { startWorker } from './worker/start-worker';

async function bootstrap(): Promise<void> {
  const env = getEnv();
  const adapter = new FastifyAdapter({
    // Only these proxies may report the client address (X-Forwarded-For); see TRUST_PROXY in .env.example.
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 1024 * 1024,
    requestIdHeader: 'x-request-id',
    genReqId: () => randomUUID(),
  });
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.enableShutdownHooks();

  await app.register(fastifyCookie);
  // Exports stream straight to S3 (see modules/scans/upload.ts); these limits bound what one request may send.
  await app.register(fastifyMultipart, {
    limits: {
      fileSize: Math.max(env.UPLOAD_MAX_MB, env.EXTRACT_MAX_MB) * 1024 * 1024,
      files: 2,
      fields: 0,
      parts: 2,
      headerPairs: 100,
    },
  });
  await app.register(fastifyHelmet, { contentSecurityPolicy: env.NODE_ENV === 'production' });
  app
    .getHttpAdapter()
    .getInstance()
    .addHook('onSend', async (request, reply) => {
      void reply.header('x-request-id', request.id);
    });

  if (env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('Migrax API')
      .setDescription('ECC to S/4HANA assessment API. Sign in through POST /api/v1/auth/login first.')
      .setVersion('1')
      .addCookieAuth('migrax_sid')
      .build();
    SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, config));
  }

  await app.listen({ port: env.API_PORT, host: '0.0.0.0' });

  // Small deployments (one free instance): run the queue consumers in this process, so the libraries load once.
  if (env.RUN_WORKER_IN_API) await startWorker();
}

void bootstrap();
