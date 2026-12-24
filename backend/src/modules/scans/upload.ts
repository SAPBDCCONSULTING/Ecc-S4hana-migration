import { createHash } from 'node:crypto';
import { PassThrough, type Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { HttpStatus } from '@nestjs/common';
import { extractSchema } from '@migrax/abap-parser';
import { AppError } from '../../common/errors';
import type { StorageService } from '../storage/storage.service';

const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
/** A ZIP with no entries is 22 bytes (end-of-central-directory only); anything smaller is not a ZIP. */
const MIN_ZIP_BYTES = 22;

export const UploadErrors = {
  tooLarge: (what: string, maxBytes: number) =>
    new AppError(
      HttpStatus.PAYLOAD_TOO_LARGE,
      'UPLOAD_TOO_LARGE',
      `The ${what} is larger than the limit of ${Math.round(maxBytes / 1024 / 1024)} MB.`,
    ),
  notZip: () =>
    new AppError(
      HttpStatus.UNPROCESSABLE_ENTITY,
      'NOT_A_ZIP',
      'The export must be a ZIP file (an abapGit offline export).',
    ),
  emptyZip: () =>
    new AppError(HttpStatus.UNPROCESSABLE_ENTITY, 'EMPTY_EXPORT', 'The ZIP file contains no objects.'),
  invalidExtract: (details: { path: string; message: string }[]) =>
    new AppError(
      HttpStatus.UNPROCESSABLE_ENTITY,
      'INVALID_EXTRACT',
      'extract.json is not valid. Use the file produced by the Migrax collector.',
      details,
    ),
  notMultipart: () =>
    new AppError(
      HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      'MULTIPART_REQUIRED',
      'Send the export as multipart/form-data with a file field named "export".',
    ),
};

/** Keeps a display-safe file name: no folders, no control characters, bounded length. */
export function safeFileName(name: string | undefined): string {
  const base = (name ?? '').split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex -- stripping control characters is the point
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return (clean || 'export.zip').slice(0, 200);
}

export interface StoredExport {
  key: string;
  sizeBytes: number;
  sha256: string;
}

/**
 * Streams an uploaded export to S3 while hashing it, checking the ZIP signature on the first bytes and
 * enforcing the size limit. Nothing is buffered in memory beyond the S3 part size.
 */
export async function storeExport(
  storage: StorageService,
  file: Readable & { truncated?: boolean },
  key: string,
  maxBytes: number,
): Promise<StoredExport> {
  const hash = createHash('sha256');
  let size = 0;
  let head = Buffer.alloc(0);
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      if (head.length < ZIP_MAGIC.length) {
        head = Buffer.concat([head, chunk]).subarray(0, ZIP_MAGIC.length);
        if (head.length === ZIP_MAGIC.length && !head.equals(ZIP_MAGIC)) {
          // An empty archive starts with the end-of-central-directory signature instead.
          return callback(
            head.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
              ? UploadErrors.emptyZip()
              : UploadErrors.notZip(),
          );
        }
      }
      size += chunk.length;
      if (size > maxBytes) return callback(UploadErrors.tooLarge('export', maxBytes));
      hash.update(chunk);
      callback(null, chunk);
    },
  });
  const body = new PassThrough();
  const upload = storage.startUpload(key, body, 'application/zip');
  try {
    await Promise.all([pipeline(file, meter, body), upload.done]);
  } catch (err) {
    await upload.abort().catch(() => undefined);
    upload.done.catch(() => undefined);
    throw translateStreamError(err, 'export', maxBytes);
  }
  if (file.truncated) {
    await storage.delete(key).catch(() => undefined);
    throw UploadErrors.tooLarge('export', maxBytes);
  }
  if (size < MIN_ZIP_BYTES) {
    await storage.delete(key).catch(() => undefined);
    throw size === 0 ? UploadErrors.emptyZip() : UploadErrors.notZip();
  }
  return { key, sizeBytes: size, sha256: hash.digest('hex') };
}

/** Reads and validates a separately uploaded extract.json (small, so it is buffered). */
export async function readExtract(
  file: Readable & { truncated?: boolean },
  maxBytes: number,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of file) {
      size += (chunk as Buffer).length;
      if (size > maxBytes) throw UploadErrors.tooLarge('extract.json', maxBytes);
      chunks.push(chunk as Buffer);
    }
  } catch (err) {
    file.resume();
    throw translateStreamError(err, 'extract.json', maxBytes);
  }
  if (file.truncated) throw UploadErrors.tooLarge('extract.json', maxBytes);
  const buffer = Buffer.concat(chunks, size);
  let json: unknown;
  try {
    json = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw UploadErrors.invalidExtract([{ path: '(root)', message: 'Not valid JSON' }]);
  }
  const parsed = extractSchema.safeParse(json);
  if (!parsed.success) {
    throw UploadErrors.invalidExtract(
      parsed.error.issues
        .slice(0, 20)
        .map((i) => ({ path: i.path.join('.') || '(root)', message: i.message })),
    );
  }
  return buffer;
}

function translateStreamError(err: unknown, what: string, maxBytes: number): unknown {
  if (err instanceof AppError) return err;
  // @fastify/multipart raises FST_REQ_FILE_TOO_LARGE when the per-file limit is hit.
  if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE')
    return UploadErrors.tooLarge(what, maxBytes);
  return err;
}
