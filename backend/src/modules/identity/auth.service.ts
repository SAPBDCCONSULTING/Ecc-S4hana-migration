import { Inject, Injectable } from '@nestjs/common';
import type { CurrentUser, LoginRequest } from '@migrax/contracts';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { Errors } from '../../common/errors';
import { RateLimiter } from '../../common/rate-limiter';
import { DB, type Database } from '../../database/database.module';
import { users } from '../../database/schema';
import { AuditService } from '../audit/audit.service';
import { MembershipsService } from '../organizations/memberships.service';
import { dummyVerify, verifyPassword } from './password';
import { SessionsService } from './sessions.service';

const LOGIN_LIMIT = { perIdentity: 5, perIp: 30, windowSeconds: 15 * 60 };

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly sessions: SessionsService,
    private readonly memberships: MembershipsService,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
  ) {}

  async login(input: LoginRequest, meta: { ip: string; userAgent?: string }) {
    const identityKey = `login:${input.email}:${meta.ip}`;
    await this.limiter.hit(identityKey, LOGIN_LIMIT.perIdentity, LOGIN_LIMIT.windowSeconds);
    await this.limiter.hit(`login-ip:${meta.ip}`, LOGIN_LIMIT.perIp, LOGIN_LIMIT.windowSeconds);

    const [user] = await this.db
      .select()
      .from(users)
      .where(and(sql`lower(${users.email}) = ${input.email}`, isNull(users.disabledAt)))
      .limit(1);

    const valid = user
      ? await verifyPassword(user.passwordHash, input.password)
      : await dummyVerify(input.password);
    if (!user || !valid) throw Errors.invalidCredentials();

    await this.limiter.reset(identityKey);
    const session = await this.sessions.create(user.id, meta);
    await this.audit.record({
      actorId: user.id,
      action: 'auth.login',
      entityType: 'user',
      entityId: user.id,
    });
    return { ...session, userId: user.id };
  }

  async currentUser(userId: string): Promise<CurrentUser> {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw Errors.unauthenticated();
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      memberships: await this.memberships.listForUser(user.id),
    };
  }
}
