import { Inject, Injectable } from '@nestjs/common';
import type { CreateProject, ListProjectsQuery, Project } from '@migrax/contracts';
import { and, desc, eq, inArray, lt, or, type SQL } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { decodeCursor, encodeCursor } from '../../common/cursor';
import { Errors } from '../../common/errors';
import { DB, type Database } from '../../database/database.module';
import { memberships, projects } from '../../database/schema';
import { AuditService } from '../audit/audit.service';
import { MembershipsService } from '../organizations/memberships.service';

type ProjectRow = typeof projects.$inferSelect;

function toDto(row: ProjectRow): Project {
  return {
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    conversionType: row.conversionType,
    targetRelease: row.targetRelease as Project['targetRelease'],
    description: row.description,
    scope: row.scope ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class ProjectsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly memberships: MembershipsService,
    private readonly audit: AuditService,
  ) {}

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
    const [row] = await this.db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    if (!row) throw Errors.notFound('Project');
    try {
      await this.memberships.require(userId, row.organizationId, 'viewer');
    } catch {
      throw Errors.notFound('Project');
    }
    return toDto(row);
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
      const cause = err instanceof Error && err.cause instanceof DatabaseError ? err.cause : err;
      if (cause instanceof DatabaseError && cause.code === '23505') {
        throw Errors.conflict(
          'PROJECT_NAME_TAKEN',
          'A project with this name already exists in the organisation.',
        );
      }
      throw err;
    }
  }
}
