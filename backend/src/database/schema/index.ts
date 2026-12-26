import {
  ACTIVITY_KINDS,
  AI_KINDS,
  AI_RESULT_STATUSES,
  type AiExplanation,
  type AiFix,
  type AiValidation,
  CERTAINTIES,
  DISPOSITIONS,
  FINDING_STATUSES,
  type Occurrence,
  type Precheck,
  SCAN_STAGES,
  SCAN_STATUSES,
  type Inspection,
  type ScanScope,
  type ScanSummary,
  SEVERITIES,
  UPLOAD_STATUSES,
} from '@migrax/contracts';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  numeric,
  doublePrecision,
  index,
  inet,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const roleEnum = pgEnum('role', ['admin', 'lead', 'developer', 'viewer']);
export const conversionTypeEnum = pgEnum('conversion_type', ['brownfield']);

export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  ...timestamps,
});

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    passwordHash: text('password_hash').notNull(),
    disabledAt: timestamp('disabled_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex('users_email_unique').on(sql`lower(${t.email})`)],
);

export const memberships = pgTable(
  'memberships',
  {
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: roleEnum('role').notNull(),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.userId] }), index('memberships_user_idx').on(t.userId)],
);

/** Server-side sessions. Only a SHA-256 hash of the cookie token is stored. */
export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tokenHash: text('token_hash').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ip: inet('ip'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('sessions_token_hash_unique').on(t.tokenHash),
    index('sessions_user_idx').on(t.userId),
    index('sessions_expires_idx').on(t.expiresAt),
  ],
);

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    conversionType: conversionTypeEnum('conversion_type').notNull().default('brownfield'),
    targetRelease: text('target_release').notNull(),
    description: text('description'),
    /** Scope of the last scan started; the default for the next one. Null = everything. */
    scope: jsonb('scope').$type<ScanScope>(),
    /** AI assist opt-in: off by default because it sends source code to the AI provider. */
    aiEnabled: boolean('ai_enabled').notNull().default(false),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [
    index('projects_org_created_idx').on(t.organizationId, t.createdAt.desc(), t.id.desc()),
    uniqueIndex('projects_org_name_unique').on(t.organizationId, sql`lower(${t.name})`),
  ],
);

/** Append-only record of who did what. Never updated or deleted by the application. */
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    data: jsonb('data').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('audit_org_created_idx').on(t.organizationId, t.createdAt.desc())],
);

export const scanStatusEnum = pgEnum('scan_status', SCAN_STATUSES);
export const scanStageEnum = pgEnum('scan_stage', SCAN_STAGES);
export const severityEnum = pgEnum('severity', SEVERITIES);
export const certaintyEnum = pgEnum('certainty', CERTAINTIES);
export const dispositionEnum = pgEnum('disposition', DISPOSITIONS);

export interface CatalogueRuleSummary {
  id: string;
  version: number;
  title: string;
  area: string;
  severity: string;
  certainty: string;
  status: string;
}

/** One distinct set of rule files, identified by its content hash. Scans point at the release they used. */
export const catalogueReleases = pgTable(
  'catalogue_releases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    hash: text('hash').notNull(),
    ruleCount: integer('rule_count').notNull(),
    rules: jsonb('rules').$type<CatalogueRuleSummary[]>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('catalogue_releases_hash_unique').on(t.hash)],
);

export const uploadStatusEnum = pgEnum('upload_status', UPLOAD_STATUSES);

/**
 * An uploaded export and its quick inspection (pre-checks, packages). Scans start from an upload with a scope.
 * Files live in S3 under sourceKey/extractKey; uploads never scanned are removed after the retention period.
 */
export const uploads = pgTable(
  'uploads',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    status: uploadStatusEnum('status').notNull().default('inspecting'),
    fileName: text('file_name').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    sha256: text('sha256').notNull(),
    sourceKey: text('source_key').notNull(),
    extractKey: text('extract_key'),
    inspection: jsonb('inspection').$type<Inspection>(),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [
    index('uploads_project_created_idx').on(t.projectId, t.createdAt.desc()),
    index('uploads_status_updated_idx').on(t.status, t.updatedAt),
  ],
);

/** One uploaded export and its assessment run. The export itself lives in S3 under sourceKey. */
export const scans = pgTable(
  'scans',
  {
    id: uuid('id').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    status: scanStatusEnum('status').notNull().default('queued'),
    stage: scanStageEnum('stage').notNull().default('queued'),
    progress: smallint('progress').notNull().default(0),
    cancelRequested: boolean('cancel_requested').notNull().default(false),
    attempts: smallint('attempts').notNull().default(0),
    sourceFileName: text('source_file_name').notNull(),
    sourceSizeBytes: bigint('source_size_bytes', { mode: 'number' }).notNull(),
    sourceSha256: text('source_sha256').notNull(),
    sourceKey: text('source_key').notNull(),
    extractKey: text('extract_key'),
    uploadId: uuid('upload_id').references(() => uploads.id, { onDelete: 'set null' }),
    scope: jsonb('scope').$type<ScanScope>(),
    targetRelease: text('target_release').notNull(),
    catalogueReleaseId: uuid('catalogue_release_id').references(() => catalogueReleases.id),
    engineVersion: text('engine_version'),
    rootPackage: text('root_package'),
    system: jsonb('system').$type<Record<string, unknown>>(),
    summary: jsonb('summary').$type<ScanSummary>(),
    prechecks: jsonb('prechecks').$type<Precheck[]>().notNull().default([]),
    warnings: jsonb('warnings').$type<{ file?: string; message: string }[]>().notNull().default([]),
    stats: jsonb('stats').$type<Record<string, unknown>>(),
    dictionary: jsonb('dictionary').$type<{ source: string; target: string }>(),
    timings: jsonb('timings').$type<Record<string, number>>(),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('scans_project_number_unique').on(t.projectId, t.number),
    // At most one queued or running scan per project; concurrent starts get a unique violation.
    uniqueIndex('scans_one_active_per_project')
      .on(t.projectId)
      .where(sql`${t.status} in ('queued', 'running')`),
    index('scans_project_created_idx').on(t.projectId, t.createdAt.desc(), t.id.desc()),
    index('scans_upload_idx').on(t.uploadId),
    index('scans_active_idx')
      .on(t.status, t.updatedAt)
      .where(sql`${t.status} in ('queued', 'running')`),
  ],
);

export interface DictionaryField {
  name: string;
  key?: boolean;
  rollname?: string;
  datatype?: string;
  length?: number;
  decimals?: number;
}

/** A custom object found in a scan's export (or reported unreadable by the collector). */
export const scanObjects = pgTable(
  'scan_objects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    scanId: uuid('scan_id')
      .notNull()
      .references(() => scans.id, { onDelete: 'cascade' }),
    objectKey: text('object_key').notNull(),
    type: text('type').notNull(),
    name: text('name').notNull(),
    package: text('package').notNull(),
    description: text('description'),
    loc: integer('loc').notNull().default(0),
    unreadable: boolean('unreadable').notNull().default(false),
    runs: integer('runs'),
    lastRun: text('last_run'),
    files: jsonb('files').$type<string[]>().notNull().default([]),
    /** SHA-256 of the object's files, set by the scan (scans from before it get it when AI assist reads the object). */
    sourceHash: text('source_hash'),
    tableClass: text('table_class'),
    fields: jsonb('fields').$type<DictionaryField[]>(),
    uses: jsonb('uses').$type<string[]>().notNull().default([]),
    usedBy: jsonb('used_by').$type<string[]>().notNull().default([]),
    dependentsTotal: integer('dependents_total').notNull().default(0),
    findingCount: integer('finding_count').notNull().default(0),
    maxSeverity: severityEnum('max_severity'),
  },
  (t) => [
    uniqueIndex('scan_objects_scan_key_unique').on(t.scanId, t.objectKey),
    index('scan_objects_scan_package_idx').on(t.scanId, t.package),
  ],
);

/** One rule hitting one object in one scan. Rule text is copied in so old reports stay stable. */
export const findings = pgTable(
  'findings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    scanId: uuid('scan_id')
      .notNull()
      .references(() => scans.id, { onDelete: 'cascade' }),
    objectId: uuid('object_id').references(() => scanObjects.id, { onDelete: 'set null' }),
    fingerprint: text('fingerprint').notNull(),
    ruleId: text('rule_id').notNull(),
    ruleVersion: integer('rule_version').notNull(),
    origin: text('origin').notNull(),
    objectKey: text('object_key').notNull(),
    objectName: text('object_name').notNull(),
    objectType: text('object_type').notNull(),
    package: text('package').notNull(),
    title: text('title').notNull(),
    area: text('area').notNull(),
    description: text('description').notNull(),
    certainty: certaintyEnum('certainty').notNull(),
    severity: severityEnum('severity').notNull(),
    disposition: dispositionEnum('disposition').notNull(),
    score: integer('score').notNull(),
    effortHours: doublePrecision('effort_hours').notNull(),
    occurrenceCount: integer('occurrence_count').notNull(),
    targets: text('targets').array().notNull(),
    occurrences: jsonb('occurrences').$type<Occurrence[]>().notNull(),
    dependents: jsonb('dependents').$type<{ direct: number; total: number }>().notNull(),
    usage: jsonb('usage').$type<{ runs: number; lastRun?: string }>(),
    fix: jsonb('fix')
      .$type<{ summary: string; template: string | null; replacements: Record<string, string> }>()
      .notNull(),
    source: jsonb('source').$type<{ type: string; title: string; note?: string; url?: string }>().notNull(),
    /** Lower-case object name, rule id, title and targets, for the free-text filter. */
    searchText: text('search_text').notNull(),
  },
  (t) => [
    uniqueIndex('findings_scan_fingerprint_unique').on(t.scanId, t.fingerprint),
    index('findings_scan_score_idx').on(t.scanId, t.score.desc(), t.id),
    index('findings_scan_object_idx').on(t.scanId, t.objectKey, t.id),
    index('findings_scan_rule_idx').on(t.scanId, t.ruleId, t.id),
    index('findings_object_idx').on(t.objectId),
  ],
);

export const findingStatusEnum = pgEnum('finding_status', FINDING_STATUSES);
export const activityKindEnum = pgEnum('activity_kind', ACTIVITY_KINDS);

/**
 * The project's decision on one finding, keyed by fingerprint (rule + object), so it carries over to later
 * scans. Created on the first action; a finding without a row is "open". Rule, object and title are copied in
 * so verified findings (absent from the latest scan) can still be listed.
 */
export const findingDecisions = pgTable(
  'finding_decisions',
  {
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    fingerprint: text('fingerprint').notNull(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    status: findingStatusEnum('status').notNull().default('open'),
    assigneeId: uuid('assignee_id').references(() => users.id, { onDelete: 'set null' }),
    reason: text('reason'),
    ruleId: text('rule_id').notNull(),
    objectKey: text('object_key').notNull(),
    objectType: text('object_type').notNull(),
    package: text('package').notNull(),
    title: text('title').notNull(),
    severity: severityEnum('severity').notNull(),
    lastFindingId: uuid('last_finding_id').references(() => findings.id, { onDelete: 'set null' }),
    lastSeenScanId: uuid('last_seen_scan_id').references(() => scans.id, { onDelete: 'set null' }),
    /** When the current status was set; a re-scan compares it with the upload time. */
    statusChangedAt: timestamp('status_changed_at', { withTimezone: true }).notNull().defaultNow(),
    version: integer('version').notNull().default(1),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [
    primaryKey({ columns: [t.projectId, t.fingerprint] }),
    index('finding_decisions_project_status_idx').on(t.projectId, t.status),
    index('finding_decisions_assignee_idx').on(t.assigneeId),
  ],
);

/** Append-only history of a finding's decision: status changes, assignments and comments. */
export const findingActivity = pgTable(
  'finding_activity',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    fingerprint: text('fingerprint').notNull(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    kind: activityKindEnum('kind').notNull(),
    /** null = the system (re-scan). */
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    fromStatus: findingStatusEnum('from_status'),
    toStatus: findingStatusEnum('to_status'),
    assigneeId: uuid('assignee_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body'),
    scanId: uuid('scan_id').references(() => scans.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('finding_activity_finding_idx').on(t.projectId, t.fingerprint, t.createdAt)],
);

export const aiKindEnum = pgEnum('ai_kind', AI_KINDS);
export const aiResultStatusEnum = pgEnum('ai_result_status', AI_RESULT_STATUSES);

/**
 * One AI request about a finding and its answer. A succeeded answer is reused for any later request with the
 * same cache key (kind, rule and version, object source hash, model, prompt version) in the project, so
 * unchanged code is never sent twice. Only the answer, token counts and cost are kept, never the prompt.
 */
export const aiResults = pgTable(
  'ai_results',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    kind: aiKindEnum('kind').notNull(),
    status: aiResultStatusEnum('status').notNull().default('queued'),
    /** Rule + object: the same finding in every scan of the project. */
    fingerprint: text('fingerprint').notNull(),
    findingId: uuid('finding_id').references(() => findings.id, { onDelete: 'set null' }),
    scanId: uuid('scan_id').references(() => scans.id, { onDelete: 'set null' }),
    ruleId: text('rule_id').notNull(),
    ruleVersion: integer('rule_version').notNull(),
    model: text('model').notNull(),
    promptVersion: integer('prompt_version').notNull(),
    /** Known once the worker has read the object's files. */
    sourceHash: text('source_hash'),
    cacheKey: text('cache_key'),
    cached: boolean('cached').notNull().default(false),
    context: jsonb('context').$type<{ partial: boolean; files: number; lines: number }>(),
    explanation: jsonb('explanation').$type<AiExplanation>(),
    fix: jsonb('fix').$type<AiFix>(),
    validation: jsonb('validation').$type<AiValidation>(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    costUsd: numeric('cost_usd', { precision: 12, scale: 6, mode: 'number' }).notNull().default(0),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'set null' }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('ai_results_finding_idx').on(t.projectId, t.fingerprint, t.kind, t.createdAt.desc()),
    index('ai_results_cache_idx')
      .on(t.projectId, t.cacheKey)
      .where(sql`${t.status} = 'succeeded'`),
    // Spend per organisation and month.
    index('ai_results_org_created_idx').on(t.organizationId, t.createdAt),
    // One request in flight per finding and kind; a double click joins the running one.
    uniqueIndex('ai_results_one_active')
      .on(t.projectId, t.fingerprint, t.kind)
      .where(sql`${t.status} in ('queued', 'running')`),
  ],
);
