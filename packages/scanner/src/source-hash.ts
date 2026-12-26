import { createHash } from 'node:crypto';

/**
 * SHA-256 over an object's files (path and content), independent of their order. The API uses it to tell
 * whether an object's code changed between scans (for example to reuse an AI answer).
 */
export function objectSourceHash(paths: readonly string[], files: ReadonlyMap<string, Uint8Array>): string {
  const hash = createHash('sha256');
  for (const path of [...paths].sort()) {
    hash
      .update(path)
      .update('\0')
      .update(files.get(path) ?? new Uint8Array())
      .update('\0');
  }
  return hash.digest('hex');
}
