import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  CreateProject,
  ListProjectsQuery,
  Project,
  ProjectMember,
  Role,
  UpdateProject,
} from '@migrax/contracts';
import { and, asc, desc, eq, inArray, isNull, lt, or, type SQL, sql } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { decodeCursor, encodeCursor } from '../../common/cursor';
import { AppError, Errors } from '../../common/errors';
import { DB, type Database } from '../../database/database.module';
import { memberships, projects, scans, uploads, users } from '../../database/schema';
import { AuditService } from '../audit/audit.service';
import { MembershipsService } from '../organizations/memberships.service';
import { StorageService } from '../storage/storage.service';

type ProjectRow = typeof projects.$inferSelect;

/** Organisations of a single-tenant deployment are small; the settings page lists at most this many people. */
const MAX_MEMBERS = 500;

function toDto(row: ProjectRow): Project {
  return {
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    conversionType: row.conversionType,
    targetRelease: row.targetRelease as Project['targetRelease'],
    description: row.description,
    scope: row.scope ?? null,
    aiEnabled: row.aiEnabled,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const nameTaken = () =>
  Errors.conflict('PROJECT_NAME_TAKEN', 'A project with this name already exists in the organisation.');

/** True for a unique-constraint violation, which Drizzle wraps in its own error. */
function isUniqueViolation(err: unknown): boolean {
  const cause = err instanceof Error && err.cause instanceof DatabaseError ? err.cause : err;
  return cause instanceof DatabaseError && cause.code === '23505';
}

@Injectable()
export class ProjectsService {
  private readonly log = new Logger(ProjectsService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly memberships: MembershipsService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  /** The project row if the user may act on it with at least `minimum`; not found for non-members. */
  private async authorised(userId: string, projectId: string, minimum: Role): Promise<ProjectRow> {
    const [row] = await this.db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    if (!row) throw Errors.notFound('Project');
    try {
      await this.memberships.require(userId, row.organizationId, minimum);
    } catch (err) {
      // A non-member must not learn that the project exists; a member with too low a role gets FORBIDDEN.
      if (err instanceof AppError && err.code === 'FORBIDDEN') throw err;
      throw Errors.notFound('Project');
    }
    return row;
  }

  /** Lists projects in the caller's organisations (or one organisation), newest first, keyset-paginated. */
  async list(
    userId: string,
    query: ListProjectsQuery,
  ): Promise<{ items: Project[]; nextCursor: string | null }> {
    if (query.organizationId) await this.memberships.require(userId, query.organizationId, 'viewer');
    const cursor = decodeCursor(query.cursor);

    const visibleOrgs = this.db
      .select({ id: memberships.organizationId })
      .from(memberships)
      .where(eq(memberships.userId, userId));

    const filters: SQL[] = [inArray(projects.organizationId, visibleOrgs)];
    if (query.organizationId) filters.push(eq(projects.organizationId, query.organizationId));
    if (cursor) {
      filters.push(
        or(
          lt(projects.createdAt, cursor.createdAt),
          and(eq(projects.createdAt, cursor.createdAt), lt(projects.id, cursor.id)),
        )!,
      );
    }

    const rows = await this.db
      .select()
      .from(projects)
      .where(and(...filters))
      .orderBy(desc(projects.createdAt), desc(projects.id))
      .limit(query.limit + 1);

    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map(toDto),
      nextCursor:
        rows.length > query.limit && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
    };
  }

  async get(userId: string, projectId: string): Promise<Project> {
    return toDto(await this.authorised(userId, projectId, 'viewer'));
  }

  /** Changes name, description, target release, default scope or the AI switch (leads and admins). */
  async update(userId: string, projectId: string, input: UpdateProject): Promise<Project> {
    const before = await this.authorised(userId, projectId, 'lead');
    const changes: Partial<typeof projects.$inferInsert> = {};
    if (input.name !== undefined && input.name !== before.name) changes.name = input.name;
    if (input.description !== undefined && input.description !== before.description)
      changes.description = input.description;
    if (input.targetRelease !== undefined && input.targetRelease !== before.targetRelease)
      changes.targetRelease = input.targetRelease;
    if (input.scope !== undefined) changes.scope = input.scope;
    if (input.aiEnabled !== undefined && input.aiEnabled !== before.aiEnabled)
      changes.aiEnabled = input.aiEnabled;
    if (Object.keys(changes).length === 0) return toDto(before);
    try {
      return await this.db.transaction(async (tx) => {
        const [row] = await tx.update(projects).set(changes).where(eq(projects.id, projectId)).returning();
        if (!row) throw Errors.notFound('Project');
        await this.audit.record(
          {
            organizationId: row.organizationId,
            actorId: userId,
            action: 'project.updated',
            entityType: 'project',
            entityId: row.id,
            data: {
              changed: Object.keys(changes),
              ...(changes.name ? { name: { from: before.name, to: row.name } } : {}),
              ...(changes.targetRelease
                ? { targetRelease: { from: before.targetRelease, to: row.targetRelease } }
                : {}),
              // Turning AI on is consent to send source code to the AI provider: keep who and when.
              ...(changes.aiEnabled !== undefined
                ? { aiEnabled: { from: before.aiEnabled, to: row.aiEnabled } }
                : {}),
            },
          },
          tx,
        );
        return toDto(row);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw nameTaken();
      throw err;
    }
  }

  /** Active members of the project's organisation, the people who can open it. Highest role first. */
  async members(userId: string, projectId: string): Promise<ProjectMember[]> {
    const project = await this.authorised(userId, projectId, 'viewer');
    return this.db
      .select({ id: users.id, name: users.name, email: users.email, role: memberships.role })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.organizationId, project.organizationId), isNull(users.disabledAt)))
      .orderBy(
        sql`case ${memberships.role} when 'admin' then 1 when 'lead' then 2 when 'developer' then 3 else 4 end`,
        asc(users.name),
      )
      .limit(MAX_MEMBERS);
  }

  /**
   * Deletes the project with its scans, findings, decisions and uploaded files (admins only). Refused while a
   * scan or an upload check is running, because the worker would still write to it. The project row is locked
   * first, so a scan cannot start in between. Files are removed after the commit; failures are logged.
   */
  async remove(userId: string, projectId: string): Promise<void> {
    await this.authorised(userId, projectId, 'admin');
    const keys = await this.db.transaction(async (tx) => {
      const [project] = await tx.select().from(projects).where(eq(projects.id, projectId)).for('update');
      if (!project) throw Errors.notFound('Project');
      const [busyScan] = await tx
        .select({ number: scans.number })
        .from(scans)
        .where(and(eq(scans.projectId, projectId), inArray(scans.status, ['queued', 'running'])))
        .limit(1);
      if (busyScan) {
        throw Errors.conflict(
          'PROJECT_BUSY',
          `Scan #${busyScan.number} is still running. Wait for it to finish or cancel it, then delete the project.`,
        );
      }
      const [checking] = await tx
        .select({ id: uploads.id })
        .from(uploads)
        .where(and(eq(uploads.projectId, projectId), eq(uploads.status, 'inspecting')))
        .limit(1);
      if (checking) {
        throw Errors.conflict(
          'PROJECT_BUSY',
          'An uploaded export is still being checked. Try again in a minute.',
        );
      }
      const files = await tx
        .select({ source: uploads.sourceKey, extract: uploads.extractKey })
        .from(uploads)
        .where(eq(uploads.projectId, projectId))
        .union(
          tx
            .select({ source: scans.sourceKey, extract: scans.extractKey })
            .from(scans)
            .where(eq(scans.projectId, projectId)),
        );
      const [scanCount] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(scans)
        .where(eq(scans.projectId, projectId));
      await tx.delete(projects).where(eq(projects.id, projectId));
      await this.audit.record(
        {
          organizationId: project.organizationId,
          actorId: userId,
          action: 'project.deleted',
          entityType: 'project',
          entityId: project.id,
          data: { name: project.name, scans: scanCount?.count ?? 0 },
        },
        tx,
      );
      return [...new Set(files.flatMap((f) => [f.source, f.extract]).filter((k): k is string => Boolean(k)))];
    });
    const results = await Promise.allSettled(keys.map((k) => this.storage.delete(k)));
    const failed = keys.filter((_, i) => results[i]?.status === 'rejected');
    if (failed.length) {
      this.log.warn(
        { projectId, failed },
        'Project deleted, but some files could not be removed from storage',
      );
    }
  }

  async create(userId: string, input: CreateProject): Promise<Project> {
    await this.memberships.require(userId, input.organizationId, 'lead');
    try {
      return await this.db.transaction(async (tx) => {
        const [row] = await tx
          .insert(projects)
          .values({
            organizationId: input.organizationId,
            name: input.name,
            conversionType: input.conversionType,
            targetRelease: input.targetRelease,
            description: input.description ?? null,
            createdBy: userId,
          })
          .returning();
        if (!row) throw new Error('Insert returned no row');
        await this.audit.record(
          {
            organizationId: row.organizationId,
            actorId: userId,
            action: 'project.created',
            entityType: 'project',
            entityId: row.id,
            data: { name: row.name, targetRelease: row.targetRelease },
          },
          tx,
        );
        return toDto(row);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw nameTaken();
      throw err;
    }
  }
}
