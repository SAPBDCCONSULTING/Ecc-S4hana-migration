import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Loads `.env` from the backend folder or the repository root (first found), using Node's built-in loader.
 * Variables already set in the real environment win, so production config is never overridden by a file.
 */
export function loadEnvFiles(): void {
  for (const candidate of [resolve(process.cwd(), '.env'), resolve(process.cwd(), '..', '.env')]) {
    if (!existsSync(candidate)) continue;
    const before = { ...process.env };
    process.loadEnvFile(candidate);
    for (const [key, value] of Object.entries(before)) process.env[key] = value;
    return;
  }
}
