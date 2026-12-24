import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ListScansQuery, Role, Scan, UploadLimits } from '@migrax/contracts';
import type { Queue } from 'bullmq';
import { and, desc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { DatabaseError } from 'pg';
import { z } from 'zod';
import { Errors } from '../../common/errors';
import { decodeJsonCursor, encodeJsonCursor } from '../../common/json-cursor';
import { ENV, type Env } from '../../config/config.module';
import { DB, type Database } from '../../database/database.module';
import { catalogueReleases, projects, scans, users } from '../../database/schema';
import { AuditService } from '../audit/audit.service';
import { MembershipsService } from '../organizations/memberships.service';
import { StorageService } from '../storage/storage.service';
import { scanToDto } from './scan-dto';
import { enqueueScan, SCAN_QUEUE, type ScanJobData } from './scan-queue';
import { readExtract, safeFileName, storeExport, type StoredExport, UploadErrors } from './upload';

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
    @Inject(ENV) private readonly env: Env,
    @Inject(SCAN_QUEUE) private readonly queue: Queue<ScanJobData>,
    private readonly memberships: MembershipsService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  limits(): UploadLimits {
    return {
      maxExportBytes: this.env.UPLOAD_MAX_MB * 1024 * 1024,
      maxExtractBytes: this.env.EXTRACT_MAX_MB * 1024 * 1024,
    };
  }

  /** Loads a scan the user may see; a scan in a foreign organisation is reported as not found. */
  async access(userId: string, scanId: string, minimum: Role = 'viewer'): Promise<ScanRow> {
    const [row] = await this.db.select().from(scans).where(eq(scans.id, scanId)).limit(1);
    if (!row) throw Errors.notFound('Scan');
    try {
      await this.memberships.require(userId, row.organizationId, minimum);
    } catch (err) {
      if (minimum !== 'viewer' && (err as { code?: string }).code === 'FORBIDDEN') throw err;
      throw Errors.notFound('Scan');
    }
    return row;
  }

  private async projectFor(userId: string, projectId: string, minimum: Role) {
    const [project] = await this.db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    if (!project) throw Errors.notFound('Project');
    try {
      await this.memberships.require(userId, project.organizationId, minimum);
    } catch (err) {
      if ((err as { code?: string }).code === 'FORBIDDEN') {
        // Members with a lower role may know the project exists; tell them why they cannot act.
        throw err;
      }
      throw Errors.notFound('Project');
    }
    return project;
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
   * Receives a multipart upload (field "export": ZIP, optional field "extract": extract.json), stores it in S3,
   * creates the scan and queues it. Any stored file is removed again if the request fails.
   */
  async createFromUpload(userId: string, projectId: string, request: FastifyRequest): Promise<Scan> {
    if (!request.isMultipart()) throw UploadErrors.notMultipart();
    const project = await this.projectFor(userId, projectId, 'developer');
    const limits = this.limits();
    const declared = Number(request.headers['content-length'] ?? 0);
    if (declared > limits.maxExportBytes + limits.maxExtractBytes + 64 * 1024) {
      throw UploadErrors.tooLarge('upload', limits.maxExportBytes);
    }
    // Fail before receiving the bytes when a scan is already running; the unique index below still decides races.
    if (await this.hasActiveScan(projectId)) throw activeScanConflict();

    const scanId = randomUUID();
    const prefix = `orgs/${project.organizationId}/projects/${projectId}/scans/${scanId}`;
    const stored: string[] = [];
    let exportFile: (StoredExport & { fileName: string }) | undefined;
    let extractKey: string | null = null;

    try {
      for await (const part of request.parts()) {
        if (part.type !== 'file') {
          throw Errors.validation([{ path: part.fieldname, message: 'Unexpected field' }]);
        }
        if (part.fieldname === 'export' && !exportFile) {
          const key = `${prefix}/export.zip`;
          const saved = await storeExport(this.storage, part.file, key, limits.maxExportBytes);
          stored.push(key);
          exportFile = { ...saved, fileName: safeFileName(part.filename) };
        } else if (part.fieldname === 'extract' && !extractKey) {
          const buffer = await readExtract(part.file, limits.maxExtractBytes);
          const key = `${prefix}/extract.json`;
          await this.storage.putBuffer(key, buffer, 'application/json');
          stored.push(key);
          extractKey = key;
        } else {
          part.file.resume();
          throw Errors.validation([
            {
              path: part.fieldname,
              message: 'Unexpected or repeated file field (use "export" and "extract")',
            },
          ]);
        }
      }
      if (!exportFile) throw Errors.validation([{ path: 'export', message: 'The export ZIP is required' }]);

      const created = exportFile;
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
            sourceFileName: created.fileName,
            sourceSizeBytes: created.sizeBytes,
            sourceSha256: created.sha256,
            sourceKey: created.key,
            extractKey,
            targetRelease: project.targetRelease,
            createdBy: userId,
          })
          .returning();
        if (!inserted) throw new Error('Insert returned no row');
        await this.audit.record(
          {
            organizationId: project.organizationId,
            actorId: userId,
            action: 'scan.created',
            entityType: 'scan',
            entityId: scanId,
            data: {
              projectId,
              fileName: created.fileName,
              sizeBytes: created.sizeBytes,
              sha256: created.sha256,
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
      await Promise.allSettled(stored.map((key) => this.storage.delete(key)));
      if (isUniqueViolation(err)) throw activeScanConflict();
      throw err;
    }
  }

  async list(
    userId: string,
    projectId: string,
    query: ListScansQuery,
  ): Promise<{ items: Scan[]; nextCursor: string | null }> {
    await this.projectFor(userId, projectId, 'viewer');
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
