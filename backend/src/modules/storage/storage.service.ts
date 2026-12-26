import type { Readable } from 'node:stream';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { ENV, type Env } from '../../config/config.module';

export class ObjectTooLargeError extends Error {}

/** Thin S3 wrapper: streaming uploads, bounded downloads. Works with AWS S3 and S3-compatible servers. */
@Injectable()
export class StorageService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger(StorageService.name);
  private readonly s3: S3Client;
  private readonly bucket: string;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.bucket = env.S3_BUCKET;
    this.s3 = new S3Client({
      region: env.S3_REGION,
      ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {}),
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
      // Newer SDKs add CRC checksums to every request; several S3-compatible servers reject them.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      maxAttempts: 3,
    });
  }

  async onModuleInit(): Promise<void> {
    if (!this.env.S3_AUTO_CREATE_BUCKET) return;
    try {
      await this.s3.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      try {
        await this.s3.send(new CreateBucketCommand({ Bucket: this.bucket }));
        this.log.log(`Created bucket ${this.bucket}`);
      } catch (err) {
        // The API and the worker start together; whichever loses the race finds the bucket already there.
        const name = (err as { name?: string }).name ?? '';
        if (!['BucketAlreadyOwnedByYou', 'BucketAlreadyExists'].includes(name)) throw err;
      }
    }
  }

  onApplicationShutdown(): void {
    this.s3.destroy();
  }

  /** Starts a multipart upload fed by `body`; call abort() if the source fails. */
  startUpload(
    key: string,
    body: Readable,
    contentType: string,
  ): { done: Promise<unknown>; abort: () => Promise<void> } {
    const upload = new Upload({
      client: this.s3,
      params: { Bucket: this.bucket, Key: key, Body: body, ContentType: contentType },
      partSize: 8 * 1024 * 1024,
      queueSize: 2,
    });
    return { done: upload.done(), abort: () => upload.abort() };
  }

  async putBuffer(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.s3.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }),
    );
  }

  /** Downloads an object into memory, refusing anything larger than maxBytes. */
  async getBuffer(key: string, maxBytes: number): Promise<Buffer> {
    const res = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if ((res.ContentLength ?? 0) > maxBytes)
      throw new ObjectTooLargeError(`${key} is larger than ${maxBytes} bytes`);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of res.Body as Readable) {
      size += (chunk as Buffer).length;
      if (size > maxBytes) throw new ObjectTooLargeError(`${key} is larger than ${maxBytes} bytes`);
      chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks, size);
  }

  async delete(key: string): Promise<void> {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  /** For readiness checks. */
  async ping(): Promise<void> {
    await this.s3.send(new HeadBucketCommand({ Bucket: this.bucket }));
  }
}
