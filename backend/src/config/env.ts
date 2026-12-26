import { isIP } from 'node:net';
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

/** An optional value where an empty string counts as not set. */
const optionalText = z
  .string()
  .optional()
  .transform((v) => v?.trim() || undefined);

const NAMED_RANGES = new Set(['loopback', 'linklocal', 'uniquelocal']);
const isTrustEntry = (entry: string): boolean => {
  if (NAMED_RANGES.has(entry)) return true;
  const [address, bits, ...rest] = entry.split('/');
  const version = isIP(address ?? '');
  if (!version || rest.length > 0) return false;
  if (bits === undefined) return true;
  const prefix = Number(bits);
  return /^\d+$/.test(bits) && prefix <= (version === 4 ? 32 : 128);
};

/**
 * Proxies allowed to report the client address in X-Forwarded-For: comma-separated IPs, CIDRs or the named ranges
 * loopback, linklocal and uniquelocal (private networks). The client address is the nearest one not in this list,
 * so entries a client puts in the header itself are ignored. "Trust everything" is not offered: it would let any
 * client pick its own address and get around the per-IP login limit.
 */
const trustProxy = z
  .string()
  .default('loopback')
  .transform((v) =>
    v
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean),
  )
  .refine((entries) => entries.length > 0, 'at least one address, range or name')
  .refine(
    (entries) => entries.every(isTrustEntry),
    'comma-separated IPs, CIDRs or loopback, linklocal, uniquelocal (not true, * or a hop count)',
  );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  TRUST_PROXY: trustProxy,
  /** Also run the worker (scans, upload checks, AI) inside the API process. For small single-instance setups. */
  RUN_WORKER_IN_API: bool,
  WEB_ORIGIN: z.url(),
  DATABASE_URL: z.url(),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  REDIS_URL: z.url(),
  /** s3 (AWS S3 or a compatible server) or vercel-blob (a private Vercel Blob store). */
  STORAGE_DRIVER: z.enum(['s3', 'vercel-blob']).default('s3'),
  /** Read-write token of a Vercel Blob store created with private access; required for vercel-blob. */
  BLOB_READ_WRITE_TOKEN: optionalText,
  /** The S3_* settings are required for the s3 driver (checked below). */
  S3_ENDPOINT: z.url().optional(),
  S3_REGION: optionalText,
  S3_BUCKET: optionalText,
  S3_ACCESS_KEY_ID: optionalText,
  S3_SECRET_ACCESS_KEY: optionalText,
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
  /** openai (default when OPENAI_API_KEY is set) or fake (canned answers for local tests; refused in production). */
  AI_PROVIDER: z.enum(['openai', 'fake']).optional(),
  OPENAI_API_KEY: z
    .string()
    .optional()
    .transform((v) => v?.trim() || undefined),
  OPENAI_MODEL: z
    .string()
    .regex(/^[a-z0-9._-]+$/i, 'a model id such as gpt-6-luna')
    .optional()
    .or(z.literal('').transform(() => undefined))
    .transform((v) => v ?? 'gpt-6-luna'),
  /** Prices in USD per million tokens; only needed for a model the server has no price for. */
  AI_PRICE_INPUT_USD_PER_M: z.coerce.number().min(0).max(1000).optional(),
  AI_PRICE_OUTPUT_USD_PER_M: z.coerce.number().min(0).max(1000).optional(),
  /** Spend limit per organisation and calendar month (UTC). 0 stops all AI requests. */
  AI_MONTHLY_BUDGET_USD: z.coerce.number().min(0).max(100_000).default(25),
  AI_REQUESTS_PER_USER_PER_HOUR: z.coerce.number().int().min(1).max(10_000).default(30),
  AI_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

/** The settings the chosen storage driver needs. */
function storageConfigProblem(env: Env): string | undefined {
  if (env.STORAGE_DRIVER === 'vercel-blob') {
    return env.BLOB_READ_WRITE_TOKEN
      ? undefined
      : 'BLOB_READ_WRITE_TOKEN: required when STORAGE_DRIVER=vercel-blob';
  }
  const missing = (['S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const).filter(
    (key) => !env[key],
  );
  return missing.length ? `${missing.join(', ')}: required when STORAGE_DRIVER=s3` : undefined;
}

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
  const storageProblem = storageConfigProblem(parsed.data);
  if (storageProblem) {
    console.error(`Invalid environment configuration:\n  - ${storageProblem}\nSee .env.example.`);
    process.exit(1);
  }
  if (parsed.data.NODE_ENV === 'production' && !parsed.data.COOKIE_SECURE) {
    console.error('COOKIE_SECURE must be true in production.');
    process.exit(1);
  }
  if (parsed.data.NODE_ENV === 'production' && parsed.data.AI_PROVIDER === 'fake') {
    console.error('AI_PROVIDER=fake is for local tests only and cannot be used in production.');
    process.exit(1);
  }
  cached = parsed.data;
  return cached;
}
