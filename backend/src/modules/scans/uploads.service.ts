import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Upload, UploadLimits } from '@migrax/contracts';
import type { Queue } from 'bullmq';
import { eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { Errors } from '../../common/errors';
import { ENV, type Env } from '../../config/config.module';
import { DB, type Database } from '../../database/database.module';
import { scans, uploads } from '../../database/schema';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../storage/storage.service';
import { AccessService } from './access.service';
import { enqueueInspection, INSPECT_QUEUE, type InspectJobData } from './scan-queue';
import { readExtract, safeFileName, storeExport, type StoredExport, UploadErrors } from './upload';

export type UploadRow = typeof uploads.$inferSelect;

export function uploadToDto(row: UploadRow, retentionHours: number): Upload {
  return {
    id: row.id,
    projectId: row.projectId,
    status: row.status,
    fileName: row.fileName,
    sizeBytes: row.sizeBytes,
    sha256: row.sha256,
    hasSeparateExtract: row.extractKey !== null,
    inspection: row.inspection ?? null,
    error: row.errorCode ? { code: row.errorCode, message: row.errorMessage ?? '' } : null,
    createdAt: row.createdAt.toISOString(),
    expiresAt: new Date(row.createdAt.getTime() + retentionHours * 3600_000).toISOString(),
  };
}

@Injectable()
export class UploadsService {
  private readonly log = new Logger(UploadsService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(INSPECT_QUEUE) private readonly queue: Queue<InspectJobData>,
    private readonly access: AccessService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  limits(): UploadLimits {
    return {
      maxExportBytes: this.env.UPLOAD_MAX_MB * 1024 * 1024,
      maxExtractBytes: this.env.EXTRACT_MAX_MB * 1024 * 1024,
    };
  }

  /**
   * Receives a multipart upload (file field "export": ZIP, optional file field "extract": extract.json), streams
   * it to S3 and queues the quick inspection. Any stored file is removed again if the request fails.
   * Uploading is allowed while a scan runs; only starting a scan is limited to one at a time.
   */
  async create(userId: string, projectId: string, request: FastifyRequest): Promise<Upload> {
    if (!request.isMultipart()) throw UploadErrors.notMultipart();
    const project = await this.access.project(userId, projectId, 'developer');
    const limits = this.limits();
    const declared = Number(request.headers['content-length'] ?? 0);
    if (declared > limits.maxExportBytes + limits.maxExtractBytes + 64 * 1024) {
      throw UploadErrors.tooLarge('upload', limits.maxExportBytes);
    }

    const uploadId = randomUUID();
    const prefix = `orgs/${project.organizationId}/projects/${projectId}/uploads/${uploadId}`;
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

      const file = exportFile;
      const row = await this.db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(uploads)
          .values({
            id: uploadId,
            projectId,
            organizationId: project.organizationId,
            fileName: file.fileName,
            sizeBytes: file.sizeBytes,
            sha256: file.sha256,
            sourceKey: file.key,
            extractKey,
            createdBy: userId,
          })
          .returning();
        if (!inserted) throw new Error('Insert returned no row');
        await this.audit.record(
          {
            organizationId: project.organizationId,
            actorId: userId,
            action: 'upload.created',
            entityType: 'upload',
            entityId: uploadId,
            data: { projectId, fileName: file.fileName, sizeBytes: file.sizeBytes, sha256: file.sha256 },
          },
          tx,
        );
        return inserted;
      });

      // If Redis is down the upload stays "inspecting"; the worker's reconciler queues it once Redis is back.
      await enqueueInspection(this.queue, uploadId).catch((err: unknown) =>
        this.log.warn(
          { uploadId, err: (err as Error).message },
          'Could not queue inspection; the reconciler will retry',
        ),
      );
      return uploadToDto(row, this.env.UPLOAD_RETENTION_HOURS);
    } catch (err) {
      await Promise.allSettled(stored.map((key) => this.storage.delete(key)));
      throw err;
    }
  }

  async get(userId: string, uploadId: string): Promise<Upload> {
    return uploadToDto(await this.row(userId, uploadId), this.env.UPLOAD_RETENTION_HOURS);
  }

  /**
   * True when an upload that was never scanned is about to be removed by the retention clean-up (10-minute
   * margin), so a scan never starts from files that are being deleted.
   */
  async nearExpiry(row: UploadRow): Promise<boolean> {
    const deadline = row.createdAt.getTime() + this.env.UPLOAD_RETENTION_HOURS * 3600_000 - 10 * 60_000;
    if (Date.now() < deadline) return false;
    const [used] = await this.db
      .select({ id: scans.id })
      .from(scans)
      .where(eq(scans.uploadId, row.id))
      .limit(1);
    return !used;
  }

  /** The upload row, if the user may see it (or act on it, with a higher minimum role). */
  async row(
    userId: string,
    uploadId: string,
    minimum: 'viewer' | 'developer' = 'viewer',
  ): Promise<UploadRow> {
    const [row] = await this.db.select().from(uploads).where(eq(uploads.id, uploadId)).limit(1);
    if (!row) throw Errors.notFound('Upload');
    await this.access.organization(userId, row.organizationId, minimum, 'Upload');
    return row;
  }
}
