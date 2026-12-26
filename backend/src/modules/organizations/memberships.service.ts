import { Inject, Injectable } from '@nestjs/common';
import type { Membership, Role } from '@migrax/contracts';
import { and, asc, eq } from 'drizzle-orm';
import { Errors } from '../../common/errors';
import { DB, type Database } from '../../database/database.module';
import { memberships, organizations } from '../../database/schema';

/** Higher number = more permissions. A role includes everything below it. */
const ROLE_RANK: Record<Role, number> = { viewer: 1, developer: 2, lead: 3, admin: 4 };

export function roleAtLeast(role: Role, minimum: Role): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}

@Injectable()
export class MembershipsService {
  constructor(@Inject(DB) private readonly db: Database) {}

  listForUser(userId: string): Promise<Membership[]> {
    return this.db
      .select({
        organizationId: organizations.id,
        organizationName: organizations.name,
        role: memberships.role,
      })
      .from(memberships)
      .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
      .where(eq(memberships.userId, userId))
      .orderBy(asc(organizations.name));
  }

  /**
   * Object-level authorisation: throws NOT_FOUND when the user is not a member (does not reveal that the
   * organisation exists) and FORBIDDEN when the role is too low.
   */
  async require(userId: string, organizationId: string, minimum: Role): Promise<Role> {
    const [row] = await this.db
      .select({ role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.userId, userId), eq(memberships.organizationId, organizationId)))
      .limit(1);
    if (!row) throw Errors.notFound('Organisation');
    if (!roleAtLeast(row.role, minimum)) throw Errors.forbidden();
    return row.role;
  }
}
