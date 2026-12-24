import { z } from 'zod';

export const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;
export const CERTAINTIES = ['confirmed', 'potential', 'none'] as const;
export type Severity = (typeof SEVERITIES)[number];
export type Certainty = (typeof CERTAINTIES)[number];

const upper = z
  .string()
  .min(1)
  .transform((v) => v.toUpperCase());
const accessSchema = z.enum(['read', 'write', 'type', 'call']);

/** Each matcher kind has its own parameter shape. Adding a kind = add a schema here + a matcher. */
export const matcherSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('table-reference'),
    params: z.object({
      tables: z.array(upper).min(1),
      fields: z.array(upper).optional(),
      access: z.array(accessSchema).optional(),
    }),
  }),
  z.object({
    kind: z.literal('call-reference'),
    params: z.object({
      callKind: z.enum(['function', 'transaction', 'class']),
      names: z.array(upper).min(1),
    }),
  }),
  z.object({
    kind: z.literal('field-type'),
    params: z.object({
      /** What to inspect: fields of custom tables, custom data elements/domains, or ABAP variable declarations. */
      target: z.enum(['table-field', 'data-element', 'variable']),
      /** Field or variable names (or domain names for data-element) that identify the concept, as regex. */
      namePattern: z.string().min(1),
      /** Typed via one of these SAP data elements: the field extends automatically. */
      sapDataElements: z.array(upper).default([]),
      /** Hit when typed with a built-in type of this length (e.g. CHAR 18). */
      oldLength: z.number().int().positive().optional(),
      datatypes: z.array(upper).default(['CHAR']),
      /** Also hit fields typed with a non-SAP (Z/Y) data element whose own length equals oldLength. */
      includeCustomDataElements: z.boolean().default(true),
    }),
  }),
  z.object({
    kind: z.literal('statement-pattern'),
    params: z.object({
      pattern: z.enum([
        'offset-length',
        'char-declaration',
        'dynamic-table',
        'native-sql',
        'db-hint',
        'select-single-row-no-order',
        'binary-search-unsorted',
        'cds-cast',
      ]),
      /** Only hit when the pattern detail value equals one of these (e.g. length 18). */
      lengths: z.array(z.string()).optional(),
      /** Only hit when the statement text matches this regex (case-insensitive). */
      textPattern: z.string().optional(),
    }),
  }),
  z.object({
    kind: z.literal('structure'),
    params: z.object({ appendOn: z.array(upper).min(1) }),
  }),
  z.object({
    kind: z.literal('system'),
    params: z.object({ check: z.enum(['non-unicode']) }),
  }),
  z.object({
    kind: z.literal('fallback'),
    params: z.object({ check: z.enum(['unparsed', 'unreadable']) }),
  }),
  z.object({
    kind: z.literal('custom'),
    params: z.object({ handler: z.string().min(1) }).catchall(z.unknown()),
  }),
]);
export type Matcher = z.infer<typeof matcherSchema>;
export type MatcherKind = Matcher['kind'];

const overrideSchema = z.object({
  when: z.object({ access: accessSchema.optional(), objectType: z.string().optional() }),
  severity: z.enum(SEVERITIES).optional(),
  certainty: z.enum(CERTAINTIES).optional(),
});

export const ruleSchema = z
  .object({
    id: z.string().regex(/^[A-Z0-9]+(-[A-Z0-9]+)+$/, 'Use an id like SD-VBUK-001'),
    version: z.number().int().positive(),
    title: z.string().min(5),
    area: z.string().min(2),
    description: z.string().min(10),
    source: z.object({
      type: z.enum(['simplification-item', 'sap-note', 'hana-guideline', 'dictionary', 'best-practice']),
      title: z.string().min(3),
      note: z
        .string()
        .regex(/^\d{6,10}$/)
        .optional(),
      url: z.url().optional(),
    }),
    releases: z.object({ from: z.string().min(3), to: z.string().optional() }),
    status: z.enum(['draft', 'active', 'deprecated']),
    matcher: matcherSchema,
    certainty: z.enum(CERTAINTIES),
    severity: z.enum(SEVERITIES),
    overrides: z.array(overrideSchema).default([]),
    effort: z.object({
      baseHours: z.number().min(0).max(200),
      perOccurrenceHours: z.number().min(0).max(40).default(0),
    }),
    fix: z
      .object({
        summary: z.string().min(5),
        /** Template for the replacement shown next to the original code; `null` means manual review. */
        template: z.string().nullable().default(null),
        replacements: z.record(z.string(), z.string()).default({}),
      })
      .strict(),
    tests: z.object({ positive: z.array(z.string()).default([]), negative: z.array(z.string()).default([]) }),
    reviewed_by: z.string().nullable().default(null),
    reviewed_on: z.string().nullable().default(null),
  })
  .strict()
  .superRefine((rule, ctx) => {
    if (rule.status === 'active' && (rule.tests.positive.length === 0 || rule.tests.negative.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['tests'],
        message: 'An active rule needs at least one positive and one negative test fixture.',
      });
    }
  });

export type Rule = z.infer<typeof ruleSchema>;
