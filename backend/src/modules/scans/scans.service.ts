import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { ListScansQuery, Role, Scan, StartScan } from '@migrax/contracts';
import type { Queue } from 'bullmq';
import { and, desc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { z } from 'zod';
import { AppError, Errors } from '../../common/errors';
import { decodeJsonCursor, encodeJsonCursor } from '../../common/json-cursor';
import { DB, type Database } from '../../database/database.module';
import { catalogueReleases, projects, scans, users } from '../../database/schema';
import { AuditService } from '../audit/audit.service';
import { AccessService } from './access.service';
import { scanToDto } from './scan-dto';
import { enqueueScan, SCAN_QUEUE, type ScanJobData } from './scan-queue';
import { UploadsService } from './uploads.service';

type ScanRow = typeof scans.$inferSelect;

const scanCursor = z.object({ c: z.iso.datetime(), id: z.uuid() });

const activeScanConflict = () =>
  Errors.conflict(
    'SCAN_ALREADY_ACTIVE',
    'A scan is already queued or running for this project. Wait for it to finish or cancel it.',
  );

const isUniqueViolation = (err: unknown) => {
  const cause = err instanceof Error && err.cause instanceof DatabaseError ? err.cause : err;
  return cause instanceof DatabaseError && cause.code === '23505';
};

@Injectable()
export class ScansService {
  private readonly log = new Logger(ScansService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(SCAN_QUEUE) private readonly queue: Queue<ScanJobData>,
    private readonly accessService: AccessService,
    private readonly uploads: UploadsService,
    private readonly audit: AuditService,
  ) {}

  /** Loads a scan the user may see; a scan in a foreign organisation is reported as not found. */
  access(userId: string, scanId: string, minimum: Role = 'viewer'): Promise<ScanRow> {
    return this.accessService.scan(userId, scanId, minimum);
  }

  private async hasActiveScan(projectId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: scans.id })
      .from(scans)
      .where(and(eq(scans.projectId, projectId), inArray(scans.status, ['queued', 'running'])))
      .limit(1);
    return Boolean(row);
  }

  /**
   * Starts a scan of an inspected upload with the chosen scope. The scope must select at least one object,
   * and blocking pre-checks must be acknowledged. The scope is saved on the project for the next scan.
   */
  async start(userId: string, projectId: string, body: StartScan): Promise<Scan> {
    const project = await this.accessService.project(userId, projectId, 'developer');
    const upload = await this.uploads.row(userId, body.uploadId, 'developer');
    if (upload.projectId !== projectId) throw Errors.notFound('Upload');
    if (upload.status !== 'ready' || !upload.inspection) {
      throw Errors.conflict(
        upload.status === 'failed' ? 'UPLOAD_FAILED' : 'UPLOAD_NOT_READY',
        upload.status === 'failed'
          ? 'This upload could not be read. Upload the export again.'
          : 'The upload is still being checked. Try again in a moment.',
      );
    }
    if (await this.uploads.nearExpiry(upload)) {
      throw Errors.conflict('UPLOAD_EXPIRED', 'This upload has expired. Upload the export again.');
    }
    const inspection = upload.inspection;
    // Very large package lists are not offered for selection, so such an export is always scanned whole.
    const scope = inspection.packagesTruncated ? { ...body.scope, packages: null } : body.scope;
    const objectsInScope = inspection.packagesTruncated
      ? scope.groups.reduce((n, g) => n + inspection.groups[g], 0)
      : inspection.packages
          .filter((p) => scope.packages === null || scope.packages.includes(p.name))
          .reduce((sum, p) => sum + scope.groups.reduce((n, g) => n + p.groups[g], 0), 0);
    if (objectsInScope === 0) {
      throw new AppError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'SCOPE_EMPTY',
        'The selected packages and object types contain no objects. Widen the scope.',
      );
    }
    const blockers = inspection.prechecks.filter((p) => p.level === 'blocker' && p.id !== 'PRE-EMPTY-001');
    if (blockers.length > 0 && !body.acknowledgeBlockers) {
      throw Errors.conflict(
        'PRECHECKS_NOT_ACKNOWLEDGED',
        `The export has ${blockers.length === 1 ? 'a blocking pre-check' : `${blockers.length} blocking pre-checks`} (${blockers.map((b) => b.title).join('; ')}). Confirm that you want to assess it anyway.`,
      );
    }
    // Fail fast with a clear message; the partial unique index still decides concurrent starts.
    if (await this.hasActiveScan(projectId)) throw activeScanConflict();

    const scanId = randomUUID();
    try {
      const row = await this.db.transaction(async (tx) => {
        const [next] = await tx
          .select({ n: sql<number>`coalesce(max(${scans.number}), 0) + 1` })
          .from(scans)
          .where(eq(scans.projectId, projectId));
        const [inserted] = await tx
          .insert(scans)
          .values({
            id: scanId,
            projectId,
            organizationId: project.organizationId,
            number: Number(next?.n ?? 1),
            sourceFileName: upload.fileName,
            sourceSizeBytes: upload.sizeBytes,
            sourceSha256: upload.sha256,
            sourceKey: upload.sourceKey,
            extractKey: upload.extractKey,
            uploadId: upload.id,
            scope,
            targetRelease: project.targetRelease,
            createdBy: userId,
          })
          .returning();
        if (!inserted) throw new Error('Insert returned no row');
        await tx.update(projects).set({ scope }).where(eq(projects.id, projectId));
        await this.audit.record(
          {
            organizationId: project.organizationId,
            actorId: userId,
            action: 'scan.created',
            entityType: 'scan',
            entityId: scanId,
            data: {
              projectId,
              uploadId: upload.id,
              fileName: upload.fileName,
              sha256: upload.sha256,
              scope,
              objectsInScope,
              ...(blockers.length ? { acknowledgedBlockers: blockers.map((b) => b.id) } : {}),
            },
          },
          tx,
        );
        return inserted;
      });
      // If Redis is down the scan stays queued; the worker's reconciler queues it once Redis is back.
      await enqueueScan(this.queue, scanId).catch((err: unknown) =>
        this.log.warn(
          { scanId, err: (err as Error).message },
          'Could not queue scan; the reconciler will retry',
        ),
      );
      return this.toDto(row);
    } catch (err) {
      if (isUniqueViolation(err)) throw activeScanConflict();
      throw err;
    }
  }

  async list(
    userId: string,
    projectId: string,
    query: ListScansQuery,
  ): Promise<{ items: Scan[]; nextCursor: string | null }> {
    await this.accessService.project(userId, projectId, 'viewer');
    const cursor = decodeJsonCursor(query.cursor, scanCursor);
    const rows = await this.db
      .select({
        scan: scans,
        creatorId: users.id,
        creatorName: users.name,
        catalogueHash: catalogueReleases.hash,
        catalogueRules: catalogueReleases.ruleCount,
      })
      .from(scans)
      .leftJoin(users, eq(users.id, scans.createdBy))
      .leftJoin(catalogueReleases, eq(catalogueReleases.id, scans.catalogueReleaseId))
      .where(
        and(
          eq(scans.projectId, projectId),
          cursor
            ? or(
                lt(scans.createdAt, new Date(cursor.c)),
                and(eq(scans.createdAt, new Date(cursor.c)), lt(scans.id, cursor.id)),
              )
            : undefined,
        ),
      )
      .orderBy(desc(scans.createdAt), desc(scans.id))
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1)?.scan;
    return {
      items: page.map((r) =>
        scanToDto(r.scan, {
          creator: r.creatorId && r.creatorName ? { id: r.creatorId, name: r.creatorName } : null,
          catalogue: r.catalogueHash ? { hash: r.catalogueHash, rules: r.catalogueRules ?? 0 } : null,
        }),
      ),
      nextCursor:
        rows.length > query.limit && last
          ? encodeJsonCursor({ c: last.createdAt.toISOString(), id: last.id })
          : null,
    };
  }

  async get(userId: string, scanId: string): Promise<Scan> {
    return this.toDto(await this.access(userId, scanId));
  }

  /**
   * Queued scans are cancelled at once; running scans get a cancel request that the worker honours between
   * steps (the analysis thread is stopped within a few seconds).
   */
  async cancel(userId: string, scanId: string): Promise<Scan> {
    const scan = await this.access(userId, scanId, 'developer');
    if (scan.status !== 'queued' && scan.status !== 'running') {
      throw Errors.conflict('SCAN_NOT_ACTIVE', 'Only a queued or running scan can be cancelled.');
    }
    const [updated] = await this.db
      .update(scans)
      .set({ cancelRequested: true })
      .where(and(eq(scans.id, scanId), inArray(scans.status, ['queued', 'running'])))
      .returning();
    if (scan.status === 'queued') {
      const job = await this.queue.getJob(scanId).catch(() => undefined);
      const removed = job
        ? await job
            .remove()
            .then(() => true)
            .catch(() => false)
        : true;
      if (removed) {
        const [cancelled] = await this.db
          .update(scans)
          .set({ status: 'cancelled', stage: 'done', finishedAt: new Date() })
          .where(and(eq(scans.id, scanId), eq(scans.status, 'queued')))
          .returning();
        if (cancelled) {
          await this.audit.record({
            organizationId: scan.organizationId,
            actorId: userId,
            action: 'scan.cancelled',
            entityType: 'scan',
            entityId: scanId,
          });
          return this.toDto(cancelled);
        }
      }
    }
    await this.audit.record({
      organizationId: scan.organizationId,
      actorId: userId,
      action: 'scan.cancel_requested',
      entityType: 'scan',
      entityId: scanId,
    });
    return this.toDto(updated ?? scan);
  }

  private async toDto(row: ScanRow): Promise<Scan> {
    const [creator, release] = await Promise.all([
      row.createdBy
        ? this.db
            .select({ id: users.id, name: users.name })
            .from(users)
            .where(eq(users.id, row.createdBy))
            .limit(1)
        : Promise.resolve([]),
      row.catalogueReleaseId
        ? this.db
            .select({ hash: catalogueReleases.hash, rules: catalogueReleases.ruleCount })
            .from(catalogueReleases)
            .where(eq(catalogueReleases.id, row.catalogueReleaseId))
            .limit(1)
        : Promise.resolve([]),
    ]);
    return scanToDto(row, { creator: creator[0] ?? null, catalogue: release[0] ?? null });
  }
}
