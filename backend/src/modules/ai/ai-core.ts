import { createHash } from 'node:crypto';
import { Global, Module } from '@nestjs/common';
import type { AiKind, AiResult } from '@migrax/contracts';
import { objectSourceHash } from '@migrax/scanner';
import { and, eq, gte, sql } from 'drizzle-orm';
import { ENV, type Env } from '../../config/config.module';
import type { Database } from '../../database/database.module';
import { aiResults } from '../../database/schema';
import { type AiSettings, aiSettings, currentPeriod, PROMPT_VERSION } from './ai-config';
import { AI_PROVIDER, type AiProvider } from './ai-provider';
import { FakeAiProvider } from './fake-provider';
import { OpenAiProvider } from './openai-provider';

export const AI_SETTINGS = Symbol('AI_SETTINGS');

/** AI settings and provider for the API and the worker; both are null when AI is not configured. */
@Global()
@Module({
  providers: [
    { provide: AI_SETTINGS, inject: [ENV], useFactory: (env: Env) => aiSettings(env).settings },
    {
      provide: AI_PROVIDER,
      inject: [ENV, AI_SETTINGS],
      useFactory: (env: Env, settings: AiSettings | null): AiProvider | null => {
        if (!settings) return null;
        return settings.provider === 'fake'
          ? new FakeAiProvider()
          : new OpenAiProvider(env.OPENAI_API_KEY!, settings.model);
      },
    },
  ],
  exports: [AI_SETTINGS, AI_PROVIDER],
})
export class AiCoreModule {}

export type AiResultRow = typeof aiResults.$inferSelect;

/** Identifies an answer that can be reused: same question, same rule version, same code, same model and prompt. */
export function cacheKey(parts: {
  kind: AiKind;
  ruleId: string;
  ruleVersion: number;
  sourceHash: string;
  model: string;
}): string {
  return createHash('sha256')
    .update(
      [parts.kind, parts.ruleId, parts.ruleVersion, parts.sourceHash, parts.model, PROMPT_VERSION].join('|'),
    )
    .digest('hex');
}

/** Same hash as the scanner stores per object, so answers carry over between scans of unchanged code. */
export function sourceHash(files: Map<string, Uint8Array>): string {
  return objectSourceHash([...files.keys()], files);
}

/** Provider spend and request count of an organisation in the current calendar month (UTC). */
export async function monthSpend(
  db: Pick<Database, 'select'>,
  organizationId: string,
): Promise<{ spentUsd: number; requests: number; period: string }> {
  const { start, label } = currentPeriod();
  const [row] = await db
    .select({
      spent: sql<string>`coalesce(sum(${aiResults.costUsd}), 0)`,
      requests: sql<number>`count(*) filter (where not ${aiResults.cached})::int`,
    })
    .from(aiResults)
    .where(and(eq(aiResults.organizationId, organizationId), gte(aiResults.createdAt, start)));
  return { spentUsd: Number(row?.spent ?? 0), requests: row?.requests ?? 0, period: label };
}

export function aiResultToDto(row: AiResultRow, requester: { id: string; name: string } | null): AiResult {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    model: row.model,
    cached: row.cached,
    context: row.context ?? null,
    explanation: row.explanation ?? null,
    fix: row.fix ?? null,
    validation: row.validation ?? null,
    error: row.errorCode ? { code: row.errorCode, message: row.errorMessage ?? 'The request failed.' } : null,
    requestedBy: requester,
    createdAt: row.createdAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}
