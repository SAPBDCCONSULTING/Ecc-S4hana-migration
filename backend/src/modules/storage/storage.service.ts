import type { Readable } from 'node:stream';
import { Inject, Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { ENV, type Env } from '../../config/config.module';
import { BlobDriver } from './blob-driver';
import { S3Driver } from './s3-driver';
import type { StorageDriver } from './storage-driver';

export { ObjectTooLargeError } from './storage-driver';

/** File storage for uploads: S3 (default) or Vercel Blob, chosen by STORAGE_DRIVER. */
@Injectable()
export class StorageService implements OnModuleInit, OnApplicationShutdown {
  private readonly driver: StorageDriver;

  constructor(@Inject(ENV) env: Env) {
    this.driver = createDriver(env);
  }

  onModuleInit(): Promise<void> {
    return this.driver.init();
  }

  onApplicationShutdown(): void {
    this.driver.close();
  }

  /** Starts a streaming upload fed by `body`; call abort() if the source fails. */
  startUpload(
    key: string,
    body: Readable,
    contentType: string,
  ): { done: Promise<unknown>; abort: () => Promise<void> } {
    return this.driver.startUpload(key, body, contentType);
  }

  putBuffer(key: string, body: Buffer, contentType: string): Promise<void> {
    return this.driver.putBuffer(key, body, contentType);
  }

  /** Downloads an object into memory, refusing anything larger than maxBytes. */
  getBuffer(key: string, maxBytes: number): Promise<Buffer> {
    return this.driver.getBuffer(key, maxBytes);
  }

  delete(key: string): Promise<void> {
    return this.driver.delete(key);
  }

  /** For readiness checks. */
  ping(): Promise<void> {
    return this.driver.ping();
  }
}

/** The settings are validated at start-up (config/env.ts); the checks here only narrow the types. */
function createDriver(env: Env): StorageDriver {
  if (env.STORAGE_DRIVER === 'vercel-blob') {
    if (!env.BLOB_READ_WRITE_TOKEN) throw new Error('BLOB_READ_WRITE_TOKEN is not set.');
    return new BlobDriver(env.BLOB_READ_WRITE_TOKEN);
  }
  const { S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = env;
  if (!S3_REGION || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
    throw new Error('S3 settings are not set.');
  }
  return new S3Driver(env, {
    region: S3_REGION,
    bucket: S3_BUCKET,
    accessKeyId: S3_ACCESS_KEY_ID,
    secretAccessKey: S3_SECRET_ACCESS_KEY,
  });
}
