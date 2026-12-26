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
import { Logger } from '@nestjs/common';
import type { Env } from '../../config/env';
import { ObjectTooLargeError, readBounded, type StorageDriver } from './storage-driver';

/** AWS S3 and S3-compatible servers (SeaweedFS locally, Neon object storage, Cloudflare R2). */
export class S3Driver implements StorageDriver {
  private readonly log = new Logger('StorageService');
  private readonly s3: S3Client;
  private readonly bucket: string;
  private readonly autoCreate: boolean;

  /** `s3` holds the S3_* settings, which env validation guarantees when STORAGE_DRIVER is s3. */
  constructor(
    env: Env,
    s3: { region: string; bucket: string; accessKeyId: string; secretAccessKey: string },
  ) {
    this.bucket = s3.bucket;
    this.autoCreate = env.S3_AUTO_CREATE_BUCKET;
    this.s3 = new S3Client({
      region: s3.region,
      ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {}),
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: { accessKeyId: s3.accessKeyId, secretAccessKey: s3.secretAccessKey },
      // Newer SDKs add CRC checksums to every request; several S3-compatible servers reject them.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      maxAttempts: 3,
    });
  }

  async init(): Promise<void> {
    if (!this.autoCreate) return;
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

  close(): void {
    this.s3.destroy();
  }

  startUpload(key: string, body: Readable, contentType: string) {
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

  async getBuffer(key: string, maxBytes: number): Promise<Buffer> {
    const res = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if ((res.ContentLength ?? 0) > maxBytes)
      throw new ObjectTooLargeError(`${key} is larger than ${maxBytes} bytes`);
    return readBounded(res.Body as Readable, key, maxBytes);
  }

  async delete(key: string): Promise<void> {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async ping(): Promise<void> {
    await this.s3.send(new HeadBucketCommand({ Bucket: this.bucket }));
  }
}
