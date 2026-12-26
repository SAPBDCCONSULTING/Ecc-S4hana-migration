import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Env } from '../config/config.module';

/** Folders of the imported reference dictionaries, or undefined when either is missing (DICT-* rules skip). */
export function dictionaryDirs(env: Env): { sourceDir: string; targetDir: string } | undefined {
  const sourceDir = join(env.DICTIONARY_DIR, env.DICTIONARY_SOURCE);
  const targetDir = join(env.DICTIONARY_DIR, env.DICTIONARY_TARGET);
  return existsSync(join(sourceDir, 'meta.json')) && existsSync(join(targetDir, 'meta.json'))
    ? { sourceDir, targetDir }
    : undefined;
}
