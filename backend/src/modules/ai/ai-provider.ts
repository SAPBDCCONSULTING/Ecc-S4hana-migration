import type { AiExplanation, AiFix, AiKind } from '@migrax/contracts';
import type { AiTask } from './ai-context';

export const AI_PROVIDER = Symbol('AI_PROVIDER');

export interface AiRequest<K extends AiKind = AiKind> {
  kind: K;
  instructions: string;
  input: string;
  /** The structured task the prompt was built from; only the fake provider reads it. */
  task: AiTask;
  maxOutputTokens: number;
}

export type AiOutput<K extends AiKind> = K extends 'explain' ? AiExplanation : AiFix;

export interface AiResponse<K extends AiKind> {
  output: AiOutput<K>;
  usage: { inputTokens: number; outputTokens: number };
}

/** A model that answers one structured request. Implementations: OpenAI, and a fake for local tests. */
export interface AiProvider {
  readonly name: 'openai' | 'fake';
  readonly model: string;
  complete<K extends AiKind>(request: AiRequest<K>): Promise<AiResponse<K>>;
}

/**
 * A failure talking to the provider. `retryable` failures (rate limits, timeouts, 5xx) are retried by the
 * job; the others (refusal, invalid answer, bad key) are not.
 */
export class AiProviderError extends Error {
  constructor(
    readonly code: 'AI_PROVIDER_UNAVAILABLE' | 'AI_INVALID_OUTPUT' | 'AI_REFUSED' | 'AI_PROVIDER_REJECTED',
    message: string,
    readonly retryable: boolean,
    readonly usage?: { inputTokens: number; outputTokens: number },
  ) {
    super(message);
  }
}
