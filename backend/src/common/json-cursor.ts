import type { z } from 'zod';
import { Errors } from './errors';

/** Opaque keyset cursor carrying the sort values of the last row, validated on the way back in. */
export function encodeJsonCursor(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

export function decodeJsonCursor<T extends z.ZodType>(
  raw: string | undefined,
  schema: T,
): z.output<T> | undefined {
  if (!raw) return undefined;
  try {
    const parsed = schema.safeParse(JSON.parse(Buffer.from(raw, 'base64url').toString()));
    if (parsed.success) return parsed.data;
  } catch {
    // fall through to the validation error
  }
  throw Errors.validation([{ path: 'cursor', message: 'Invalid cursor' }]);
}

/** Escapes LIKE wildcards so user text is matched literally. */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
