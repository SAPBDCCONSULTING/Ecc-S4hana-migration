import { isAbsolute, resolve } from 'node:path';
import { z } from 'zod';
import { loadEnvFiles } from './load-env';

/** Repository root (works from src/ under tsx and from dist/ after build). Relative paths resolve from here. */
const REPO_ROOT = resolve(__dirname, '..', '..', '..');
const path = (fallback: string) =>
  z
    .string()
    .min(1)
    .default(fallback)
    .transform((p) => (isAbsolute(p) ? p : resolve(REPO_ROOT, p)));
const systemName = (fallback: string) =>
  z
    .string()
    .regex(/^[a-z0-9_-]+$/i, 'letters, digits, - and _ only')
    .default(fallback);

const bool = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_ORIGIN: z.url(),
  DATABASE_URL: z.url(),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  REDIS_URL: z.url(),
  S3_ENDPOINT: z.url().optional(),
  S3_REGION: z.string().min(1),
  S3_BUCKET: z.string().min(3),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  S3_FORCE_PATH_STYLE: bool,
  /** Local development only: create the bucket on start. Production buckets are provisioned separately. */
  S3_AUTO_CREATE_BUCKET: bool,
  UPLOAD_MAX_MB: z.coerce.number().int().min(1).max(2048).default(200),
  EXTRACT_MAX_MB: z.coerce.number().int().min(1).max(200).default(20),
  CATALOGUE_DIR: path('catalogue'),
  DICTIONARY_DIR: path('data/dictionary'),
  DICTIONARY_SOURCE: systemName('ecc'),
  DICTIONARY_TARGET: systemName('s4hana'),
  SCAN_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(1),
  SCAN_TIMEOUT_MINUTES: z.coerce.number().int().min(1).max(240).default(30),
  SCAN_MAX_HEAP_MB: z.coerce.number().int().min(256).max(32768).default(4096),
  /** Uploads that were never scanned are deleted (database row and stored files) after this many hours. */
  UPLOAD_RETENTION_HOURS: z.coerce
    .number()
    .int()
    .min(1)
    .max(24 * 90)
    .default(72),
  SESSION_TTL_HOURS: z.coerce
    .number()
    .int()
    .min(1)
    .max(24 * 30)
    .default(12),
  COOKIE_SECURE: bool,
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

/** Parses and validates the environment once; exits with a readable message when something is missing. */
export function getEnv(): Env {
  if (cached) return cached;
  loadEnvFiles();
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    console.error(`Invalid environment configuration:\n${problems}\nSee .env.example.`);
    process.exit(1);
  }
  if (parsed.data.NODE_ENV === 'production' && !parsed.data.COOKIE_SECURE) {
    console.error('COOKIE_SECURE must be true in production.');
    process.exit(1);
  }
  cached = parsed.data;
  return cached;
}
