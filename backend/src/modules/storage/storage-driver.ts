import type { Readable } from 'node:stream';

export class ObjectTooLargeError extends Error {}

/** What the app needs from file storage. Keys are paths such as `uploads/<org>/<id>/export.zip`. */
export interface StorageDriver {
  /** Runs once at start-up (S3: create the bucket locally). */
  init(): Promise<void>;
  /** Streams `body` into storage; call abort() if the source fails. */
  startUpload(
    key: string,
    body: Readable,
    contentType: string,
  ): { done: Promise<unknown>; abort: () => Promise<void> };
  putBuffer(key: string, body: Buffer, contentType: string): Promise<void>;
  /** Downloads an object into memory, refusing anything larger than maxBytes (ObjectTooLargeError). */
  getBuffer(key: string, maxBytes: number): Promise<Buffer>;
  /** Deleting a missing object is not an error. */
  delete(key: string): Promise<void>;
  /** For readiness checks: throws when storage cannot be reached with the configured credentials. */
  ping(): Promise<void>;
  close(): void;
}

/** Collects a byte stream into one Buffer, stopping as soon as it exceeds maxBytes. */
export async function readBounded(
  chunks: AsyncIterable<Uint8Array>,
  key: string,
  maxBytes: number,
  onTooLarge?: () => void,
): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of chunks) {
    size += chunk.length;
    if (size > maxBytes) {
      onTooLarge?.();
      throw new ObjectTooLargeError(`${key} is larger than ${maxBytes} bytes`);
    }
    parts.push(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.length));
  }
  return Buffer.concat(parts, size);
}
