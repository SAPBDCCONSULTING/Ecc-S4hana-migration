import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type Activity,
  type Assignee,
  type BulkResult,
  type BulkUpdate,
  canTransition,
  type CommentInput,
  type FindingStatus,
  type UpdateWorkflow,
  type Workflow,
} from '@migrax/contracts';
import { and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { AppError, Errors } from '../../common/errors';
import { DB, type Database } from '../../database/database.module';
import {
  findingActivity,
  findingDecisions,
  findings,
  memberships,
  scans,
  users,
} from '../../database/schema';
import { AuditService } from '../audit/audit.service';
import { AccessService } from './access.service';

type FindingRow = typeof findings.$inferSelect;
type DecisionRow = typeof findingDecisions.$inferSelect;
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

const ACTIVITY_LIMIT = 200;
const STATUS_LABEL: Record<FindingStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  fixed: 'Fixed',
  verified: 'Verified',
  retired: 'Retired',
  dismissed: 'Dismissed',
};

/** The change one request asks for, after validation. */
interface Change {
  status?: FindingStatus;
  assigneeId?: string | null;
  reason?: string;
}

type Outcome =
  { kind: 'apply'; statusChanged: boolean; assigneeChanged: boolean } | { kind: 'skip'; reason: string };

/**
 * Status, owner and comments of findings. Decisions belong to the project and are keyed by fingerprint, so a
 * decision made on one scan shows on every scan of the project. Rows are created on the first action; a finding
 * without one is "open" at version 0. "No action" findings (certainty none) have no workflow.
 */
@Injectable()
export class WorkflowService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  /** The finding and its scan, or 404 for anything outside the caller's organisations. */
  private async finding(userId: string, findingId: string, minimum: 'viewer' | 'developer') {
    const [row] = await this.db
      .select({ finding: findings, projectId: scans.projectId, organizationId: scans.organizationId })
      .from(findings)
      .innerJoin(scans, eq(scans.id, findings.scanId))
      .where(eq(findings.id, findingId))
      .limit(1);
    if (!row) throw Errors.notFound('Finding');
    await this.access.organization(userId, row.organizationId, minimum, 'Finding');
    return row;
  }

  async current(projectId: string, row: FindingRow): Promise<Workflow> {
    if (row.certainty === 'none') {
      return { status: null, assignee: null, reason: null, updatedAt: null, updatedBy: null, version: 0 };
    }
    const assignee = alias(users, 'assignee');
    const editor = alias(users, 'editor');
    const [d] = await this.db
      .select({
        decision: findingDecisions,
        assigneeName: assignee.name,
        editorName: editor.name,
      })
      .from(findingDecisions)
      .leftJoin(assignee, eq(assignee.id, findingDecisions.assigneeId))
      .leftJoin(editor, eq(editor.id, findingDecisions.updatedBy))
      .where(
        and(eq(findingDecisions.projectId, projectId), eq(findingDecisions.fingerprint, row.fingerprint)),
      )
      .limit(1);
    if (!d)
      return { status: 'open', assignee: null, reason: null, updatedAt: null, updatedBy: null, version: 0 };
    return {
      status: d.decision.status,
      assignee: d.decision.assigneeId ? { id: d.decision.assigneeId, name: d.assigneeName ?? '' } : null,
      reason: d.decision.reason,
      updatedAt: d.decision.version > 0 ? d.decision.updatedAt.toISOString() : null,
      updatedBy: d.decision.updatedBy ? { id: d.decision.updatedBy, name: d.editorName ?? '' } : null,
      version: d.decision.version,
    };
  }

  /** Owners must be members of the organisation who can work on findings (not viewers, not disabled). */
  private async checkAssignee(organizationId: string, assigneeId: string | null | undefined): Promise<void> {
    if (!assigneeId) return;
    const [m] = await this.db
      .select({ role: memberships.role })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.organizationId, organizationId),
          eq(memberships.userId, assigneeId),
          ne(memberships.role, 'viewer'),
          isNull(users.disabledAt),
        ),
      )
      .limit(1);
    if (!m) {
      throw new AppError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'INVALID_ASSIGNEE',
        'The owner must be a developer, lead or admin of this organisation.',
        [{ path: 'assigneeId', message: 'Not a member who can work on findings.' }],
      );
    }
  }

  private decide(row: FindingRow, decision: DecisionRow, change: Change): Outcome {
    if (row.certainty === 'none')
      return { kind: 'skip', reason: 'This finding needs no action, so it has no status.' };
    const statusChanged = change.status !== undefined && change.status !== decision.status;
    if (statusChanged && !canTransition(decision.status, change.status!)) {
      return {
        kind: 'skip',
        reason: `A ${STATUS_LABEL[decision.status].toLowerCase()} finding cannot be marked ${STATUS_LABEL[change.status!].toLowerCase()}.`,
      };
    }
    const assigneeChanged = change.assigneeId !== undefined && change.assigneeId !== decision.assigneeId;
    if (!statusChanged && !assigneeChanged) return { kind: 'skip', reason: 'Already set.' };
    return { kind: 'apply', statusChanged, assigneeChanged };
  }

  /**
   * Makes sure decision rows exist (version 0 = untouched) and locks them, so concurrent changes to the same
   * finding are serialised. Returns them by fingerprint.
   */
  private async lockDecisions(
    tx: Tx,
    projectId: string,
    organizationId: string,
    scanId: string,
    rows: FindingRow[],
  ): Promise<Map<string, DecisionRow>> {
    if (rows.length === 0) return new Map();
    await tx
      .insert(findingDecisions)
      .values(
        rows.map((r) => ({
          projectId,
          fingerprint: r.fingerprint,
          organizationId,
          ruleId: r.ruleId,
          objectKey: r.objectKey,
          objectType: r.objectType,
          package: r.package,
          title: r.title,
          severity: r.severity,
          lastFindingId: r.id,
          lastSeenScanId: scanId,
          version: 0,
        })),
      )
      .onConflictDoNothing();
    const locked = await tx
      .select()
      .from(findingDecisions)
      .where(
        and(
          eq(findingDecisions.projectId, projectId),
          inArray(
            findingDecisions.fingerprint,
            rows.map((r) => r.fingerprint),
          ),
        ),
      )
      .orderBy(asc(findingDecisions.fingerprint))
      .for('update');
    return new Map(locked.map((d) => [d.fingerprint, d]));
  }

  async update(userId: string, findingId: string, body: UpdateWorkflow): Promise<Workflow> {
    const { finding, projectId, organizationId } = await this.finding(userId, findingId, 'developer');
    if (finding.certainty === 'none') {
      throw Errors.conflict('NO_WORKFLOW', 'This finding needs no action, so it has no status or owner.');
    }
    await this.checkAssignee(organizationId, body.assigneeId);
    await this.db.transaction(async (tx) => {
      const decisions = await this.lockDecisions(tx, projectId, organizationId, finding.scanId, [finding]);
      const decision = decisions.get(finding.fingerprint)!;
      if (body.expectedVersion !== undefined && body.expectedVersion !== decision.version) {
        throw Errors.conflict(
          'WORKFLOW_CHANGED',
          'Someone else changed this finding in the meantime. Reload to see the latest status.',
        );
      }
      const outcome = this.decide(finding, decision, body);
      if (outcome.kind === 'skip') {
        if (outcome.reason === 'Already set.') return;
        throw Errors.conflict('TRANSITION_NOT_ALLOWED', outcome.reason);
      }
      await this.apply(tx, userId, projectId, organizationId, [decision], body, outcome);
    });
    return this.current(projectId, finding);
  }

  /** Writes the change to the given (locked) decisions and records the history. */
  private async apply(
    tx: Tx,
    userId: string,
    projectId: string,
    organizationId: string,
    decisions: DecisionRow[],
    change: Change,
    outcome: { statusChanged: boolean; assigneeChanged: boolean },
  ): Promise<void> {
    if (decisions.length === 0) return;
    const now = new Date();
    await tx
      .update(findingDecisions)
      .set({
        ...(outcome.statusChanged
          ? { status: change.status!, reason: change.reason || null, statusChangedAt: now }
          : {}),
        ...(outcome.assigneeChanged ? { assigneeId: change.assigneeId ?? null } : {}),
        version: sql`${findingDecisions.version} + 1`,
        updatedBy: userId,
        updatedAt: now,
      })
      .where(
        and(
          eq(findingDecisions.projectId, projectId),
          inArray(
            findingDecisions.fingerprint,
            decisions.map((d) => d.fingerprint),
          ),
        ),
      );
    const activity: (typeof findingActivity.$inferInsert)[] = [];
    for (const d of decisions) {
      const base = { projectId, fingerprint: d.fingerprint, organizationId, actorId: userId, createdAt: now };
      if (outcome.statusChanged) {
        activity.push({
          ...base,
          kind: 'status',
          fromStatus: d.status,
          toStatus: change.status!,
          body: change.reason || null,
        });
      }
      if (outcome.assigneeChanged) {
        activity.push({ ...base, kind: 'assignment', assigneeId: change.assigneeId ?? null });
      }
    }
    for (let i = 0; i < activity.length; i += 500) {
      await tx.insert(findingActivity).values(activity.slice(i, i + 500));
    }
  }

  /**
   * The same change for many findings of one scan. Each finding is either changed completely or skipped with
   * the reason (not allowed from its status, no workflow, already set, not in this scan).
   */
  async bulk(userId: string, scanId: string, body: BulkUpdate): Promise<BulkResult> {
    const scan = await this.access.scan(userId, scanId, 'developer');
    await this.checkAssignee(scan.organizationId, body.assigneeId);
    const ids = [...new Set(body.findingIds)];
    const rows = await this.db
      .select()
      .from(findings)
      .where(and(eq(findings.scanId, scanId), inArray(findings.id, ids)));
    const byId = new Map(rows.map((r) => [r.id, r]));
    const skipped: BulkResult['skipped'] = ids
      .filter((id) => !byId.has(id))
      .map((id) => ({ id, reason: 'Not a finding of this scan.' }));

    let updated = 0;
    await this.db.transaction(async (tx) => {
      const withWorkflow = rows.filter((r) => r.certainty !== 'none');
      for (const r of rows) {
        if (r.certainty === 'none') skipped.push({ id: r.id, reason: 'This finding needs no action.' });
      }
      const decisions = await this.lockDecisions(
        tx,
        scan.projectId,
        scan.organizationId,
        scanId,
        withWorkflow,
      );
      // Group by what actually changes, so each group is one UPDATE.
      const groups = new Map<
        string,
        { outcome: { statusChanged: boolean; assigneeChanged: boolean }; rows: DecisionRow[] }
      >();
      for (const r of withWorkflow) {
        const d = decisions.get(r.fingerprint)!;
        const outcome = this.decide(r, d, body);
        if (outcome.kind === 'skip') {
          skipped.push({ id: r.id, reason: outcome.reason });
          continue;
        }
        const key = `${outcome.statusChanged}:${outcome.assigneeChanged}`;
        const group = groups.get(key) ?? { outcome, rows: [] };
        // Two findings can share a fingerprint only across scans, never within one, so no double counting here.
        group.rows.push(d);
        groups.set(key, group);
        updated++;
      }
      for (const g of groups.values()) {
        await this.apply(tx, userId, scan.projectId, scan.organizationId, g.rows, body, g.outcome);
      }
      if (updated > 0) {
        await this.audit.record(
          {
            organizationId: scan.organizationId,
            actorId: userId,
            action: 'finding.bulk_update',
            entityType: 'scan',
            entityId: scanId,
            data: {
              projectId: scan.projectId,
              updated,
              skipped: skipped.length,
              ...(body.status ? { status: body.status } : {}),
              ...(body.assigneeId !== undefined ? { assigneeId: body.assigneeId } : {}),
            },
          },
          tx,
        );
      }
    });
    return { updated, skipped };
  }

  async comment(userId: string, findingId: string, body: CommentInput): Promise<Activity> {
    const { finding, projectId, organizationId } = await this.finding(userId, findingId, 'developer');
    const [row] = await this.db
      .insert(findingActivity)
      .values({
        projectId,
        fingerprint: finding.fingerprint,
        organizationId,
        kind: 'comment',
        actorId: userId,
        body: body.body,
      })
      .returning({ id: findingActivity.id });
    const all = await this.activityOf(projectId, finding.fingerprint, row!.id);
    return all[0]!;
  }

  /** History of a finding across all scans of the project, oldest first (the latest ACTIVITY_LIMIT entries). */
  async activity(userId: string, findingId: string): Promise<Activity[]> {
    const { finding, projectId } = await this.finding(userId, findingId, 'viewer');
    return this.activityOf(projectId, finding.fingerprint);
  }

  private async activityOf(projectId: string, fingerprint: string, onlyId?: string): Promise<Activity[]> {
    const actor = alias(users, 'actor');
    const assignee = alias(users, 'assignee');
    const rows = await this.db
      .select({
        a: findingActivity,
        actorName: actor.name,
        assigneeName: assignee.name,
        scanNumber: scans.number,
      })
      .from(findingActivity)
      .leftJoin(actor, eq(actor.id, findingActivity.actorId))
      .leftJoin(assignee, eq(assignee.id, findingActivity.assigneeId))
      .leftJoin(scans, eq(scans.id, findingActivity.scanId))
      .where(
        and(
          eq(findingActivity.projectId, projectId),
          eq(findingActivity.fingerprint, fingerprint),
          onlyId ? eq(findingActivity.id, onlyId) : undefined,
        ),
      )
      .orderBy(desc(findingActivity.createdAt), desc(findingActivity.id))
      .limit(ACTIVITY_LIMIT);
    return rows.reverse().map(({ a, actorName, assigneeName, scanNumber }) => ({
      id: a.id,
      kind: a.kind,
      actor: a.actorId ? { id: a.actorId, name: actorName ?? '' } : null,
      fromStatus: a.fromStatus,
      toStatus: a.toStatus,
      assignee: a.assigneeId ? { id: a.assigneeId, name: assigneeName ?? '' } : null,
      body: a.body,
      scanNumber: scanNumber ?? null,
      createdAt: a.createdAt.toISOString(),
    }));
  }

  /** People who can own findings in the project's organisation. */
  async assignees(userId: string, projectId: string): Promise<Assignee[]> {
    const project = await this.access.project(userId, projectId);
    const rows = await this.db
      .select({ id: users.id, name: users.name, role: memberships.role })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.organizationId, project.organizationId),
          ne(memberships.role, 'viewer'),
          isNull(users.disabledAt),
        ),
      )
      .orderBy(asc(users.name), asc(users.id))
      .limit(500);
    return rows.map((r) => ({ id: r.id, name: r.name, role: r.role as Assignee['role'] }));
  }
}
