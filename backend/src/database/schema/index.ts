import {
  CERTAINTIES,
  DISPOSITIONS,
  type Occurrence,
  type Precheck,
  SCAN_STAGES,
  SCAN_STATUSES,
  type ScanSummary,
  SEVERITIES,
} from '@migrax/contracts';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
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
