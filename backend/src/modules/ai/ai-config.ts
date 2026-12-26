import type { Env } from '../../config/config.module';

/**
 * USD per million tokens, from OpenAI's pricing page (checked 2026-12-26). Cached input is charged at the full
 * input price here, so the budget errs on the high side.
 */
const PRICES: Record<string, { input: number; output: number }> = {
  'gpt-6-luna': { input: 0.1, output: 0.5 },
  'gpt-6.2-sol': { input: 2, output: 10 },
  'gpt-6.3-astra': { input: 8, output: 40 },
};

/** Bump when the instructions or the context format change: cached answers from older prompts are not reused. */
export const PROMPT_VERSION = 1;

export interface AiSettings {
  provider: 'openai' | 'fake';
  model: string;
  price: { input: number; output: number };
  budgetUsd: number;
  perUserHour: number;
}

/**
 * The AI settings, or null when AI is unavailable on this server (no key, or a model without a known price).
 * `problem` says why, for the startup log.
 */
export function aiSettings(env: Env): { settings: AiSettings | null; problem?: string } {
  const provider = env.AI_PROVIDER ?? 'openai';
  if (provider === 'openai' && !env.OPENAI_API_KEY)
    return { settings: null, problem: 'OPENAI_API_KEY is not set' };
  const model = provider === 'fake' ? 'fake' : env.OPENAI_MODEL;
  const known = provider === 'fake' ? { input: 0.1, output: 0.5 } : PRICES[model];
  const input = env.AI_PRICE_INPUT_USD_PER_M ?? known?.input;
  const output = env.AI_PRICE_OUTPUT_USD_PER_M ?? known?.output;
  if (input === undefined || output === undefined) {
    return {
      settings: null,
      problem: `No price is known for ${model}; set AI_PRICE_INPUT_USD_PER_M and AI_PRICE_OUTPUT_USD_PER_M`,
    };
  }
  return {
    settings: {
      provider,
      model,
      price: { input, output },
      budgetUsd: env.AI_MONTHLY_BUDGET_USD,
      perUserHour: env.AI_REQUESTS_PER_USER_PER_HOUR,
    },
  };
}

export function costUsd(price: AiSettings['price'], inputTokens: number, outputTokens: number): number {
  return Math.round(((inputTokens * price.input + outputTokens * price.output) / 1_000_000) * 1e6) / 1e6;
}

/** Start of the current calendar month in UTC, and its YYYY-MM label. */
export function currentPeriod(now = new Date()): { start: Date; label: string } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  return { start, label: start.toISOString().slice(0, 7) };
}
