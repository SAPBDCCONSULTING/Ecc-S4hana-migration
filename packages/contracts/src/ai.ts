import { z } from 'zod';

/** What can be asked about a finding: a plain-language explanation, or a suggested code change. */
export const AI_KINDS = ['explain', 'fix'] as const;
export type AiKind = (typeof AI_KINDS)[number];

export const AI_RESULT_STATUSES = ['queued', 'running', 'succeeded', 'failed'] as const;
export type AiResultStatus = (typeof AI_RESULT_STATUSES)[number];

/*
 * The two answer shapes are also the structured-output schemas the model must follow, so they use only
 * types, enums and array lengths (no string limits, which structured outputs may not support). The worker
 * checks sizes before storing.
 */

export const aiExplanationSchema = z.object({
  /** Two or three sentences a non-specialist can follow. */
  summary: z.string(),
  /** What breaks or behaves differently in S/4HANA for this object. */
  impact: z.string(),
  /** Ordered steps for the developer. */
  steps: z.array(z.string()).max(12),
  risk: z.enum(['low', 'medium', 'high']),
  /** Assumptions and things the model could not see. */
  caveats: z.array(z.string()).max(10),
});
export type AiExplanation = z.infer<typeof aiExplanationSchema>;

export const aiFixChangeSchema = z.object({
  file: z.string(),
  /** 1-based, inclusive, as numbered in the source the model received. */
  startLine: z.number().int(),
  endLine: z.number().int(),
  /** The lines being replaced, exactly as in the source (without line numbers). */
  original: z.string(),
  /** The new lines; empty to delete. */
  replacement: z.string(),
  explanation: z.string(),
});
export type AiFixChange = z.infer<typeof aiFixChangeSchema>;

export const aiFixSchema = z.object({
  summary: z.string(),
  /** True when no safe code change can be proposed; `changes` is then empty and `steps` explain why. */
  manualOnly: z.boolean(),
  changes: z.array(aiFixChangeSchema).max(20),
  steps: z.array(z.string()).max(12),
  caveats: z.array(z.string()).max(10),
  confidence: z.enum(['low', 'medium', 'high']),
});
export type AiFix = z.infer<typeof aiFixSchema>;

export const AI_CHECK_IDS = ['applies', 'syntax', 'rule'] as const;

/** Automatic checks of a suggested fix: does it match the code, does it parse, does the rule still fire. */
export const aiValidationSchema = z.object({
  status: z.enum(['checked', 'needs_review']),
  checks: z.array(
    z.object({
      id: z.enum(AI_CHECK_IDS),
      result: z.enum(['pass', 'fail', 'skipped']),
      message: z.string(),
    }),
  ),
});
export type AiValidation = z.infer<typeof aiValidationSchema>;

export const aiResultSchema = z.object({
  id: z.uuid(),
  kind: z.enum(AI_KINDS),
  status: z.enum(AI_RESULT_STATUSES),
  model: z.string(),
  /** Reused from an earlier answer for the same rule and unchanged code; nothing was sent this time. */
  cached: z.boolean(),
  /** How much of the object was sent. `partial` = only the code around the finding (large objects). */
  context: z.object({ partial: z.boolean(), files: z.number().int(), lines: z.number().int() }).nullable(),
  explanation: aiExplanationSchema.nullable(),
  fix: aiFixSchema.nullable(),
  validation: aiValidationSchema.nullable(),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
  requestedBy: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  createdAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
});
export type AiResult = z.infer<typeof aiResultSchema>;

/** The AI panel of a finding page. */
export const findingAiSchema = z.object({
  /** The server has an AI provider configured. When false the panel is hidden. */
  available: z.boolean(),
  /** The project has AI assist switched on. */
  enabled: z.boolean(),
  /** The caller may start a request (developer or higher, AI on, finding has readable source). */
  canGenerate: z.boolean(),
  /** Why a request cannot be made for this finding, when it cannot (e.g. no source in the export). */
  unavailableReason: z.string().nullable(),
  explain: aiResultSchema.nullable(),
  fix: aiResultSchema.nullable(),
});
export type FindingAi = z.infer<typeof findingAiSchema>;

export const requestAiSchema = z.object({ kind: z.enum(AI_KINDS) });
export type RequestAi = z.infer<typeof requestAiSchema>;

/** AI use for the settings page. Spend is counted per organisation and calendar month (UTC). */
export const aiUsageSchema = z.object({
  available: z.boolean(),
  enabled: z.boolean(),
  /** openai, or fake on local test setups; null when AI is not set up. */
  provider: z.enum(['openai', 'fake']).nullable(),
  model: z.string().nullable(),
  /** YYYY-MM */
  period: z.string(),
  budgetUsd: z.number(),
  spentUsd: z.number(),
  /** Requests sent to the provider this month, whole organisation. */
  requests: z.number().int(),
  /** Requests for this project this month, including answers reused from the cache. */
  projectRequests: z.number().int(),
  perUserHourLimit: z.number().int(),
});
export type AiUsage = z.infer<typeof aiUsageSchema>;
