import type { Readable } from 'node:stream';
import { BlobNotFoundError, del, get, head, put } from '@vercel/blob';
import { ObjectTooLargeError, readBounded, type StorageDriver } from './storage-driver';

/**
 * Vercel Blob, for setups without S3. Every object is private: the store must be created with private access
 * (fixed at creation), otherwise uploads are refused. The token is passed explicitly so nothing depends on
 * Vercel-only environment variables.
 */
export class BlobDriver implements StorageDriver {
  constructor(private readonly token: string) {}

  async init(): Promise<void> {
    // Nothing to create: the store exists before the app starts.
  }

  close(): void {
    // Plain HTTPS requests; nothing to release.
  }

  startUpload(key: string, body: Readable, contentType: string) {
    const controller = new AbortController();
    const done = put(key, body, {
      access: 'private',
      contentType,
      multipart: true,
      addRandomSuffix: false,
      allowOverwrite: true,
      token: this.token,
      abortSignal: controller.signal,
    });
    // The caller handles failures through `done`; this only prevents an unhandled rejection after abort().
    done.catch(() => undefined);
    return {
      done,
      abort: async () => {
        controller.abort();
      },
    };
  }

  async putBuffer(key: string, body: Buffer, contentType: string): Promise<void> {
    await put(key, body, {
      access: 'private',
      contentType,
      addRandomSuffix: false,
      allowOverwrite: true,
      token: this.token,
    });
  }

  async getBuffer(key: string, maxBytes: number): Promise<Buffer> {
    // Stored files never change after upload, but skip the CDN cache so a read never sees a stale copy.
    const res = await get(key, { access: 'private', token: this.token, useCache: false });
    if (!res || res.statusCode !== 200) throw new BlobNotFoundError();
    if (res.blob.size > maxBytes) {
      await res.stream.cancel();
      throw new ObjectTooLargeError(`${key} is larger than ${maxBytes} bytes`);
    }
    const reader = res.stream;
    return readBounded(reader, key, maxBytes, () => void reader.cancel().catch(() => undefined));
  }

  async delete(key: string): Promise<void> {
    await del(key, { token: this.token });
  }

  /** A missing marker is fine: the request still proves the token and the store work. */
  async ping(): Promise<void> {
    try {
      await head('health/ping', { token: this.token });
    } catch (err) {
      if (!(err instanceof BlobNotFoundError)) throw err;
    }
  }
}
