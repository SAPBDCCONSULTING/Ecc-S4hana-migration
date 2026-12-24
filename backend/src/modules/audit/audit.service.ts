import { Inject, Injectable } from '@nestjs/common';
import { DB, type Database } from '../../database/database.module';
import { auditLog } from '../../database/schema';

export interface AuditEntry {
  organizationId?: string;
  actorId?: string;
  action: string;
  entityType: string;
  entityId?: string;
  data?: Record<string, unknown>;
}

type Executor = Pick<Database, 'insert'>;

@Injectable()
export class AuditService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Records an audit entry; pass a transaction to keep it atomic with the change it describes. */
  async record(entry: AuditEntry, tx: Executor = this.db): Promise<void> {
    await tx.insert(auditLog).values({
      organizationId: entry.organizationId ?? null,
      actorId: entry.actorId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      data: entry.data ?? null,
    });
  }
}
