import { type AiKind, aiExplanationSchema, aiFixSchema } from '@migrax/contracts';
import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import {
  type AiOutput,
  type AiProvider,
  AiProviderError,
  type AiRequest,
  type AiResponse,
} from './ai-provider';

const TIMEOUT_MS = 90_000;

/** OpenAI Responses API with structured outputs: the answer must match the zod schema or the request fails. */
export class OpenAiProvider implements AiProvider {
  readonly name = 'openai' as const;
  private readonly client: OpenAI;

  constructor(
    apiKey: string,
    readonly model: string,
  ) {
    // The SDK retries 408/409/429/5xx and connection errors with backoff; two retries, then the job decides.
    this.client = new OpenAI({ apiKey, timeout: TIMEOUT_MS, maxRetries: 2 });
  }

  async complete<K extends AiKind>(request: AiRequest<K>): Promise<AiResponse<K>> {
    const schema = request.kind === 'explain' ? aiExplanationSchema : aiFixSchema;
    let response;
    try {
      response = await this.client.responses.parse({
        model: this.model,
        instructions: request.instructions,
        input: request.input,
        text: { format: zodTextFormat(schema, request.kind === 'explain' ? 'explanation' : 'fix') },
        max_output_tokens: request.maxOutputTokens,
        // Nothing is kept at OpenAI for later retrieval.
        store: false,
      });
    } catch (err) {
      throw toProviderError(err);
    }
    const usage = {
      inputTokens: response.usage?.input_tokens ?? 0,
      outputTokens: response.usage?.output_tokens ?? 0,
    };
    const refusal = response.output
      .flatMap((item) => (item.type === 'message' ? item.content : []))
      .find((part) => part.type === 'refusal');
    if (refusal) throw new AiProviderError('AI_REFUSED', 'The model declined to answer.', false, usage);
    if (response.status === 'incomplete') {
      throw new AiProviderError(
        'AI_INVALID_OUTPUT',
        `The answer was cut off (${response.incomplete_details?.reason ?? 'incomplete'}).`,
        false,
        usage,
      );
    }
    if (!response.output_parsed) {
      throw new AiProviderError('AI_INVALID_OUTPUT', 'The answer was empty.', false, usage);
    }
    return { output: response.output_parsed as AiOutput<K>, usage };
  }
}

/** Maps SDK errors to ours, without the request (which holds source code) or the key. */
function toProviderError(err: unknown): AiProviderError {
  if (err instanceof AiProviderError) return err;
  if (err instanceof OpenAI.APIConnectionTimeoutError || err instanceof OpenAI.APIConnectionError) {
    return new AiProviderError('AI_PROVIDER_UNAVAILABLE', 'The AI service did not respond in time.', true);
  }
  if (err instanceof OpenAI.APIError) {
    const status = err.status ?? 0;
    if (status === 429 || status >= 500) {
      return new AiProviderError(
        'AI_PROVIDER_UNAVAILABLE',
        `The AI service is busy or unavailable (HTTP ${status}).`,
        true,
      );
    }
    return new AiProviderError(
      'AI_PROVIDER_REJECTED',
      `The AI service rejected the request (HTTP ${status}${err.code ? `, ${err.code}` : ''}).`,
      false,
    );
  }
  // zod or JSON parse errors from output_parsed.
  return new AiProviderError('AI_INVALID_OUTPUT', 'The answer did not have the expected format.', false);
}
