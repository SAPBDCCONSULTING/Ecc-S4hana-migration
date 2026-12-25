import { z } from 'zod';

/**
 * Finding workflow. Decisions belong to the project and are keyed by fingerprint (rule + object), so they carry
 * over to later scans. "verified" is set only by a re-scan that no longer finds the finding.
 */
export const FINDING_STATUSES = ['open', 'in_progress', 'fixed', 'verified', 'retired', 'dismissed'] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

/** Statuses a person may set. */
export const USER_STATUSES = ['open', 'in_progress', 'fixed', 'retired', 'dismissed'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/** Allowed manual transitions. Closed findings (fixed, retired, dismissed, verified) can always be reopened. */
export const TRANSITIONS: Record<FindingStatus, readonly UserStatus[]> = {
  open: ['in_progress', 'fixed', 'retired', 'dismissed'],
  in_progress: ['open', 'fixed', 'retired', 'dismissed'],
  fixed: ['open', 'in_progress'],
  retired: ['open'],
  dismissed: ['open'],
  verified: ['open'],
};

export function canTransition(from: FindingStatus, to: FindingStatus): boolean {
  return (TRANSITIONS[from] as readonly FindingStatus[]).includes(to);
}

/** Dismissing needs a written reason (kept in the history and the report). */
export const REASON_REQUIRED: readonly FindingStatus[] = ['dismissed'];
export const MIN_REASON_LENGTH = 5;

/** Board columns, left to right. */
export const BOARD_COLUMNS = [
  { id: 'todo', title: 'To do', statuses: ['open'] },
  { id: 'progress', title: 'In progress', statuses: ['in_progress'] },
  { id: 'waiting', title: 'Waiting for re-scan', statuses: ['fixed', 'retired'] },
  { id: 'done', title: 'Done', statuses: ['verified', 'dismissed'] },
] as const satisfies readonly { id: string; title: string; statuses: readonly FindingStatus[] }[];

/** Statuses that count as finished work in progress figures. */
export const DONE_STATUSES: readonly FindingStatus[] = ['verified', 'dismissed'];

/** How many of a scan's findings are in each status (findings without a workflow are not counted). */
export const statusCountsSchema = z.object({
  /** Findings that have a workflow: everything except certainty "none". */
  actionable: z.number().int(),
  byStatus: z.record(z.enum(FINDING_STATUSES), z.number().int()),
});
export type StatusCounts = z.infer<typeof statusCountsSchema>;

export interface RescanInput {
  status: FindingStatus;
  /** The new scan still reports this fingerprint. */
  found: boolean;
  /**
   * The new scan could have found it: same rule active (and dictionaries present for dictionary rules), the
   * object's package and type in scope, and the package present in the export. Otherwise nothing is concluded.
   */
  covered: boolean;
  /** The object itself is in the new scan. */
  objectPresent: boolean;
  /** The current status was set before the new scan's export was uploaded (so the export can show the fix). */
  setBeforeUpload: boolean;
}

export type RescanReason = 'gone' | 'object_removed' | 'found_again' | 'still_found';

/**
 * What a re-scan does to a decision: a status change with its reason, or null for no change.
 * - open, in progress or fixed and no longer found → verified;
 * - retired and the object is gone → verified (a retired object that still exists stays retired);
 * - verified but found again → open;
 * - fixed but still found in an export uploaded after it was marked fixed → open;
 * - dismissed never changes.
 */
export function rescanOutcome(input: RescanInput): { status: FindingStatus; reason: RescanReason } | null {
  if (!input.covered) return null;
  const { status } = input;
  if (input.found) {
    if (status === 'verified') return { status: 'open', reason: 'found_again' };
    if (status === 'fixed' && input.setBeforeUpload) return { status: 'open', reason: 'still_found' };
    return null;
  }
  if (status === 'open' || status === 'in_progress' || status === 'fixed') {
    return { status: 'verified', reason: 'gone' };
  }
  if (status === 'retired' && !input.objectPresent) return { status: 'verified', reason: 'object_removed' };
  return null;
}

export const personSchema = z.object({ id: z.uuid(), name: z.string() });
const person = personSchema;

/** The current decision on a finding. A finding nobody has touched is "open" with version 0. */
export const workflowSchema = z.object({
  /** null for "no action" findings (certainty none): they have no workflow. */
  status: z.enum(FINDING_STATUSES).nullable(),
  assignee: person.nullable(),
  reason: z.string().nullable(),
  updatedAt: z.iso.datetime().nullable(),
  updatedBy: person.nullable(),
  /** Increments on every change; send it back as expectedVersion to detect concurrent edits. */
  version: z.number().int(),
});
export type Workflow = z.infer<typeof workflowSchema>;

const changeFields = {
  status: z.enum(USER_STATUSES).optional(),
  /** A user id, or null to unassign. */
  assigneeId: z.uuid().nullable().optional(),
  reason: z.string().trim().max(2000).optional(),
};
const hasChange = (v: { status?: unknown; assigneeId?: unknown }) =>
  v.status !== undefined || v.assigneeId !== undefined;
const reasonOk = (v: { status?: FindingStatus; reason?: string }) =>
  !v.status || !REASON_REQUIRED.includes(v.status) || (v.reason?.length ?? 0) >= MIN_REASON_LENGTH;
const reasonIssue = {
  message: `Write a short reason (at least ${MIN_REASON_LENGTH} characters).`,
  path: ['reason'],
};

export const updateWorkflowSchema = z
  .object({ ...changeFields, expectedVersion: z.number().int().min(0).optional() })
  .refine(hasChange, { message: 'Change the status or the owner.' })
  .refine(reasonOk, reasonIssue);
export type UpdateWorkflow = z.infer<typeof updateWorkflowSchema>;

export const MAX_BULK = 500;

export const bulkUpdateSchema = z
  .object({ ...changeFields, findingIds: z.array(z.uuid()).min(1).max(MAX_BULK) })
  .refine(hasChange, { message: 'Change the status or the owner.' })
  .refine(reasonOk, reasonIssue);
export type BulkUpdate = z.infer<typeof bulkUpdateSchema>;

export const bulkResultSchema = z.object({
  updated: z.number().int(),
  /** Findings left unchanged, with the reason (not allowed from their status, no workflow, not found). */
  skipped: z.array(z.object({ id: z.uuid(), reason: z.string() })),
});
export type BulkResult = z.infer<typeof bulkResultSchema>;

export const commentSchema = z.object({ body: z.string().trim().min(1).max(2000) });
export type CommentInput = z.infer<typeof commentSchema>;

export const ACTIVITY_KINDS = ['status', 'assignment', 'comment'] as const;

export const activitySchema = z.object({
  id: z.uuid(),
  kind: z.enum(ACTIVITY_KINDS),
  /** null = the system (a re-scan). */
  actor: person.nullable(),
  fromStatus: z.enum(FINDING_STATUSES).nullable(),
  toStatus: z.enum(FINDING_STATUSES).nullable(),
  assignee: person.nullable(),
  /** Comment text, dismiss reason or re-scan note. */
  body: z.string().nullable(),
  scanNumber: z.number().int().nullable(),
  createdAt: z.iso.datetime(),
});
export type Activity = z.infer<typeof activitySchema>;

export const assigneeSchema = person.extend({ role: z.enum(['admin', 'lead', 'developer']) });
export type Assignee = z.infer<typeof assigneeSchema>;
