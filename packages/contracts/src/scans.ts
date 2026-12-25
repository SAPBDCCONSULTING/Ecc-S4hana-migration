import { z } from 'zod';
import { FINDING_STATUSES, personSchema, workflowSchema } from './workflow';
import { SCOPE_GROUPS, scanScopeSchema } from './scope';

/** Values match the rule engine (`@migrax/rule-engine`); kept here so the frontend does not depend on the engine. */
export const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;
export const CERTAINTIES = ['confirmed', 'potential', 'none'] as const;
export const DISPOSITIONS = ['fix', 'manual', 'retire', 'none'] as const;
export const SCAN_STATUSES = ['queued', 'running', 'succeeded', 'failed', 'cancelled'] as const;
export const SCAN_STAGES = ['queued', 'downloading', 'analysing', 'saving', 'done'] as const;

export type Severity = (typeof SEVERITIES)[number];
export type Certainty = (typeof CERTAINTIES)[number];
export type Disposition = (typeof DISPOSITIONS)[number];
export type ScanStatus = (typeof SCAN_STATUSES)[number];
export type ScanStage = (typeof SCAN_STAGES)[number];

const counts = <T extends readonly [string, ...string[]]>(keys: T) =>
  z.object(Object.fromEntries(keys.map((k) => [k, z.number().int()])) as Record<T[number], z.ZodNumber>);

export const scanSummarySchema = z.object({
  objectsScanned: z.number().int(),
  objectsAffected: z.number().int(),
  findings: z.number().int(),
  byCertainty: counts(CERTAINTIES),
  bySeverity: counts(SEVERITIES),
  byDisposition: counts(DISPOSITIONS),
  effortHours: z.number(),
  retireCandidates: z.number().int(),
});
export type ScanSummary = z.infer<typeof scanSummarySchema>;

export const precheckSchema = z.object({
  id: z.string(),
  level: z.enum(['blocker', 'warning', 'info']),
  title: z.string(),
  message: z.string(),
});
export type Precheck = z.infer<typeof precheckSchema>;

export const scanSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  number: z.number().int(),
  status: z.enum(SCAN_STATUSES),
  stage: z.enum(SCAN_STAGES),
  progress: z.number().int().min(0).max(100),
  cancelRequested: z.boolean(),
  sourceFileName: z.string(),
  sourceSizeBytes: z.number().int(),
  sourceSha256: z.string(),
  hasSeparateExtract: z.boolean(),
  /** The upload the scan read; it can be scanned again with another scope. Null for older scans. */
  uploadId: z.uuid().nullable(),
  targetRelease: z.string(),
  rootPackage: z.string().nullable(),
  /** What the scan analysed; null for scans started before scopes existed (everything). */
  scope: scanScopeSchema.nullable(),
  system: z
    .object({
      sid: z.string().optional(),
      release: z.string().optional(),
      basisRelease: z.string().optional(),
      unicode: z.boolean().optional(),
      database: z.string().optional(),
    })
    .nullable(),
  summary: scanSummarySchema.nullable(),
  prechecks: z.array(precheckSchema),
  warnings: z.array(z.object({ file: z.string().optional(), message: z.string() })),
  catalogue: z.object({ hash: z.string(), rules: z.number().int() }).nullable(),
  dictionary: z.object({ source: z.string(), target: z.string() }).nullable(),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
  createdBy: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  createdAt: z.iso.datetime(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
});
export type Scan = z.infer<typeof scanSchema>;

export const listScansQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(200).optional(),
});
export type ListScansQuery = z.infer<typeof listScansQuerySchema>;

const csv = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .string()
    .max(200)
    .transform((s) => s.split(',').filter(Boolean))
    .pipe(z.array(z.enum(values)).max(values.length));

export const FINDING_SORTS = ['score', 'object', 'rule'] as const;

export const listFindingsQuerySchema = z.object({
  severity: csv(SEVERITIES).optional(),
  certainty: csv(CERTAINTIES).optional(),
  disposition: csv(DISPOSITIONS).optional(),
  /** Workflow status; "no action" findings have none and are left out when this is set. */
  status: csv(FINDING_STATUSES).optional(),
  /** "me", "none" (unassigned) or a user id. */
  assignee: z.union([z.enum(['me', 'none']), z.uuid()]).optional(),
  area: z.string().trim().min(1).max(60).optional(),
  ruleId: z.string().trim().min(1).max(40).optional(),
  package: z.string().trim().min(1).max(60).optional(),
  objectType: z.string().trim().min(1).max(10).optional(),
  /** Free text over object name, rule id, title and targets. */
  q: z.string().trim().min(1).max(100).optional(),
  /** Include "no action" findings (certainty none). Off by default. */
  includeInfo: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  sort: z.enum(FINDING_SORTS).default('score'),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().max(300).optional(),
});
export type ListFindingsQuery = z.infer<typeof listFindingsQuerySchema>;
export type ListFindingsQueryInput = z.input<typeof listFindingsQuerySchema>;

const dictionarySideSchema = z.object({
  exists: z.boolean(),
  fields: z.number().int().optional(),
  datatype: z.string().optional(),
  length: z.number().int().optional(),
  decimals: z.number().int().optional(),
  rollname: z.string().optional(),
});

export const occurrenceSchema = z.object({
  file: z.string(),
  line: z.number().int(),
  snippet: z.string(),
  target: z.string(),
  access: z.string().optional(),
  suggestion: z.string().optional(),
  /** Dictionary rules only: the reference ECC and S/4HANA definitions of the target. */
  comparison: z
    .object({
      kind: z.enum(['table', 'field', 'data-element']),
      name: z.string(),
      source: dictionarySideSchema,
      target: dictionarySideSchema,
    })
    .optional(),
});
export type Occurrence = z.infer<typeof occurrenceSchema>;

export const findingListItemSchema = z.object({
  id: z.uuid(),
  ruleId: z.string(),
  title: z.string(),
  area: z.string(),
  objectId: z.uuid().nullable(),
  objectKey: z.string(),
  objectName: z.string(),
  objectType: z.string(),
  package: z.string(),
  certainty: z.enum(CERTAINTIES),
  severity: z.enum(SEVERITIES),
  disposition: z.enum(DISPOSITIONS),
  score: z.number().int(),
  effortHours: z.number(),
  occurrenceCount: z.number().int(),
  targets: z.array(z.string()),
  /** Current workflow status in the project; null for "no action" findings. */
  status: z.enum(FINDING_STATUSES).nullable(),
  assignee: personSchema.nullable(),
});
export type FindingListItem = z.infer<typeof findingListItemSchema>;

export const findingPageSchema = z.object({
  items: z.array(findingListItemSchema),
  nextCursor: z.string().nullable(),
  /** Number of findings matching the filters; only on the first page (no cursor), otherwise null. */
  total: z.number().int().nullable(),
});
export type FindingPage = z.infer<typeof findingPageSchema>;

export const findingSchema = findingListItemSchema.extend({
  scanId: z.uuid(),
  fingerprint: z.string(),
  ruleVersion: z.number().int(),
  origin: z.enum(['catalogue', 'dictionary']),
  description: z.string(),
  occurrences: z.array(occurrenceSchema),
  dependents: z.object({ direct: z.number().int(), total: z.number().int() }),
  usage: z.object({ runs: z.number().int(), lastRun: z.string().optional() }).nullable(),
  fix: z.object({
    summary: z.string(),
    template: z.string().nullable(),
    replacements: z.record(z.string(), z.string()),
  }),
  source: z.object({
    type: z.string(),
    title: z.string(),
    note: z.string().optional(),
    url: z.string().optional(),
  }),
  workflow: workflowSchema,
});
export type Finding = z.infer<typeof findingSchema>;

export const facetCountSchema = z.object({ value: z.string(), count: z.number().int() });
export const findingFacetsSchema = z.object({
  severity: z.array(facetCountSchema),
  certainty: z.array(facetCountSchema),
  disposition: z.array(facetCountSchema),
  area: z.array(facetCountSchema),
  package: z.array(facetCountSchema),
  objectType: z.array(facetCountSchema),
  rule: z.array(facetCountSchema.extend({ title: z.string() })),
  /** Workflow status counts (findings with a workflow only). */
  status: z.array(facetCountSchema),
  /** Owner counts; value is a user id or "none". */
  assignee: z.array(facetCountSchema.extend({ name: z.string() })),
});
export type FindingFacets = z.infer<typeof findingFacetsSchema>;

export const scanObjectSchema = z.object({
  id: z.uuid(),
  objectKey: z.string(),
  type: z.string(),
  name: z.string(),
  package: z.string(),
  description: z.string().nullable(),
  loc: z.number().int(),
  unreadable: z.boolean(),
  runs: z.number().int().nullable(),
  lastRun: z.string().nullable(),
  findingCount: z.number().int(),
  maxSeverity: z.enum(SEVERITIES).nullable(),
  dependentsTotal: z.number().int(),
});
export type ScanObject = z.infer<typeof scanObjectSchema>;

export const objectPageSchema = z.object({
  items: z.array(scanObjectSchema),
  nextCursor: z.string().nullable(),
  /** Number of objects matching the filters; only on the first page (no cursor), otherwise null. */
  total: z.number().int().nullable(),
});
export type ObjectPage = z.infer<typeof objectPageSchema>;

export const scanObjectDetailSchema = scanObjectSchema.extend({
  scanId: z.uuid(),
  files: z.array(z.string()),
  tableClass: z.string().nullable(),
  fields: z
    .array(
      z.object({
        name: z.string(),
        key: z.boolean().optional(),
        rollname: z.string().optional(),
        datatype: z.string().optional(),
        length: z.number().int().optional(),
        decimals: z.number().int().optional(),
      }),
    )
    .nullable(),
  uses: z.array(z.object({ objectKey: z.string(), id: z.uuid().nullable() })),
  usedBy: z.array(z.object({ objectKey: z.string(), id: z.uuid().nullable() })),
  /** uses/usedBy are capped at 500 entries each; these are the real counts. */
  usesTotal: z.number().int(),
  usedByTotal: z.number().int(),
  /** The 500 highest-scored findings of this object. */
  findings: z.array(findingListItemSchema),
});
export type ScanObjectDetail = z.infer<typeof scanObjectDetailSchema>;

export const listObjectsQuerySchema = z.object({
  /** Object groups, comma-separated: "dictionary" for the data model, "code,cds" for code and CDS views. */
  group: csv(SCOPE_GROUPS).optional(),
  type: z.string().trim().min(1).max(10).optional(),
  package: z.string().trim().min(1).max(60).optional(),
  q: z.string().trim().min(1).max(100).optional(),
  affected: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().max(300).optional(),
});
export type ListObjectsQuery = z.infer<typeof listObjectsQuerySchema>;

/** Limits the UI shows before an upload; the server enforces the same values. */
export const uploadLimitsSchema = z.object({
  maxExportBytes: z.number().int(),
  maxExtractBytes: z.number().int(),
});
export type UploadLimits = z.infer<typeof uploadLimitsSchema>;

export const impactQuerySchema = z.object({
  ruleId: z.string().trim().min(1).max(40),
});
export type ImpactQuery = z.infer<typeof impactQuerySchema>;

export const impactNodeSchema = z.object({
  id: z.uuid(),
  objectKey: z.string(),
  name: z.string(),
  type: z.string(),
  /** 1 = needs work for this change; 2+ = depends on an affected object (that many steps away). */
  depth: z.number().int().min(1),
  affected: z.boolean(),
  /** The finding of this rule on this object, for affected nodes. */
  findingId: z.uuid().nullable(),
});

/** One SAP change (rule) → the custom objects it hits → everything that depends on them. */
export const impactSchema = z.object({
  ruleId: z.string(),
  title: z.string(),
  /** Tables, fields or transactions the rule matched, across all affected objects. */
  targets: z.array(z.string()),
  nodes: z.array(impactNodeSchema),
  /** `from` null means the SAP change itself. */
  edges: z.array(z.object({ from: z.string().nullable(), to: z.string() })),
  /** True when the map was cut at the node or depth limit. */
  truncated: z.boolean(),
  affectedTotal: z.number().int(),
});
export type ImpactNode = z.infer<typeof impactNodeSchema>;
export type Impact = z.infer<typeof impactSchema>;

export const CHANGE_KINDS = ['new', 'resolved'] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

export const changesQuerySchema = z.object({
  kind: z.enum(CHANGE_KINDS).default('new'),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().max(300).optional(),
});
export type ChangesQuery = z.infer<typeof changesQuerySchema>;
export type ChangesQueryInput = z.input<typeof changesQuerySchema>;

/**
 * Differences against the project's previous successful scan, by fingerprint. "resolved" items come from the
 * previous scan (they are not in this one) and carry their current status, usually "verified".
 */
export const changesSchema = z.object({
  previousScan: z.object({ id: z.uuid(), number: z.number().int() }).nullable(),
  /** The previous scan analysed a different scope, so some differences come from the scope, not the system. */
  scopeChanged: z.boolean(),
  counts: z.object({ new: z.number().int(), resolved: z.number().int(), unchanged: z.number().int() }),
  items: z.array(findingListItemSchema),
  nextCursor: z.string().nullable(),
});
export type Changes = z.infer<typeof changesSchema>;

export const EXPORT_FORMATS = ['csv', 'xlsx'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/** A findings report: the same filters as the list, in score order. */
export const exportFindingsQuerySchema = listFindingsQuerySchema
  .omit({ sort: true, limit: true, cursor: true })
  .extend({ format: z.enum(EXPORT_FORMATS) });
export type ExportFindingsQuery = z.infer<typeof exportFindingsQuerySchema>;
