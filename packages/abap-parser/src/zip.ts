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
  return listZip(data, () => true, limits).files;
}

/**
 * Lists every file in a ZIP with the same safety checks as readZip, but decompresses only the entries `keep`
 * accepts. Cheap for large exports: the quick inspection reads names and a few small metadata files.
 */
export function listZip(
  data: Uint8Array,
  keep: (path: string) => boolean,
  limits: ZipLimits = DEFAULT_ZIP_LIMITS,
): { names: string[]; files: Map<string, Uint8Array> } {
  let entries = 0;
  let total = 0;
  const names: string[] = [];
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data, {
      filter: (file) => {
        if (++entries > limits.maxEntries)
          throw new ZipRejected(`More than ${limits.maxEntries} files in the archive.`);
        const name = file.name.replace(/\\/g, '/');
        if (name.startsWith('/') || /^[a-z]:/i.test(name) || name.split('/').includes('..')) {
          throw new ZipRejected(`Unsafe path in archive: ${file.name}`);
        }
        if (file.originalSize > limits.maxEntryBytes)
          throw new ZipRejected(`File too large in archive: ${file.name}`);
        if ((total += file.originalSize) > limits.maxTotalBytes)
          throw new ZipRejected('Archive expands beyond the allowed size.');
        if (name.endsWith('/')) return false;
        names.push(name);
        return keep(name);
      },
    });
  } catch (err) {
    if (err instanceof ZipRejected) throw err;
    throw new ZipRejected(`Not a readable ZIP archive (${(err as Error).message}).`);
  }
  const out = new Map<string, Uint8Array>();
  for (const [name, bytes] of Object.entries(files)) {
    // originalSize comes from the archive and could lie; check what was really inflated.
    if (bytes.length > limits.maxEntryBytes) throw new ZipRejected(`File too large in archive: ${name}`);
    out.set(name.replace(/\\/g, '/'), bytes);
  }
  return { names, files: out };
}
