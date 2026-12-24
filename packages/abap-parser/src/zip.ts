import { unzipSync } from 'fflate';

export interface ZipLimits {
  maxEntries: number;
  maxTotalBytes: number;
  maxEntryBytes: number;
}

export const DEFAULT_ZIP_LIMITS: ZipLimits = {
  maxEntries: 200_000,
  maxTotalBytes: 2 * 1024 ** 3,
  maxEntryBytes: 50 * 1024 ** 2,
};

export class ZipRejected extends Error {}

/**
 * Unpacks an export ZIP in memory with safety limits: entry count, per-entry and total uncompressed size
 * (zip-bomb defence), and path checks (no absolute paths, no "..").
 */
export function readZip(data: Uint8Array, limits: ZipLimits = DEFAULT_ZIP_LIMITS): Map<string, Uint8Array> {
  let entries = 0;
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzip(
      data,
      limits,
      () => ++entries,
      (size) => (total += size),
    );
  } catch (err) {
    if (err instanceof ZipRejected) throw err;
    throw new ZipRejected(`Not a readable ZIP archive (${(err as Error).message}).`);
  }
  const out = new Map<string, Uint8Array>();
  for (const [name, bytes] of Object.entries(files)) {
    if (bytes.length > limits.maxEntryBytes) throw new ZipRejected(`File too large in archive: ${name}`);
    out.set(name.replace(/\\/g, '/'), bytes);
  }
  return out;
}

function unzip(
  data: Uint8Array,
  limits: ZipLimits,
  nextEntry: () => number,
  addSize: (size: number) => number,
): Record<string, Uint8Array> {
  return unzipSync(data, {
    filter: (file) => {
      if (nextEntry() > limits.maxEntries)
        throw new ZipRejected(`More than ${limits.maxEntries} files in the archive.`);
      const name = file.name.replace(/\\/g, '/');
      if (name.startsWith('/') || /^[a-z]:/i.test(name) || name.split('/').includes('..')) {
        throw new ZipRejected(`Unsafe path in archive: ${file.name}`);
      }
      if (file.originalSize > limits.maxEntryBytes)
        throw new ZipRejected(`File too large in archive: ${file.name}`);
      if (addSize(file.originalSize) > limits.maxTotalBytes)
        throw new ZipRejected('Archive expands beyond the allowed size.');
      return !name.endsWith('/');
    },
  });
}
