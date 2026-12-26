import { Inject, Injectable } from '@nestjs/common';
import type { Role } from '@migrax/contracts';
import { eq } from 'drizzle-orm';
import { Errors } from '../../common/errors';
import { DB, type Database } from '../../database/database.module';
import { projects, scans } from '../../database/schema';
import { MembershipsService } from '../organizations/memberships.service';

type ProjectRow = typeof projects.$inferSelect;
type ScanRow = typeof scans.$inferSelect;

/**
 * Object-level authorisation for projects and everything under them. Something in an organisation the user
 * does not belong to is reported as not found, so ids cannot be probed. Members with too low a role get
 * 403 when they act (they may know the project exists).
 */
@Injectable()
export class AccessService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly memberships: MembershipsService,
  ) {}

  async organization(userId: string, organizationId: string, minimum: Role, what: string): Promise<Role> {
    try {
      return await this.memberships.require(userId, organizationId, minimum);
    } catch (err) {
      if (minimum !== 'viewer' && (err as { code?: string }).code === 'FORBIDDEN') throw err;
      throw Errors.notFound(what);
    }
  }

  async project(userId: string, projectId: string, minimum: Role = 'viewer'): Promise<ProjectRow> {
    const [project] = await this.db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    if (!project) throw Errors.notFound('Project');
    await this.organization(userId, project.organizationId, minimum, 'Project');
    return project;
  }

  async scan(userId: string, scanId: string, minimum: Role = 'viewer'): Promise<ScanRow> {
    const [row] = await this.db.select().from(scans).where(eq(scans.id, scanId)).limit(1);
    if (!row) throw Errors.notFound('Scan');
    await this.organization(userId, row.organizationId, minimum, 'Scan');
    return row;
  }
}
