import { z } from 'zod';
import { precheckSchema } from './scans';
import { scanScopeSchema } from './scope';

const groupCounts = z.object({ dictionary: z.number().int(), code: z.number().int(), cds: z.number().int() });

export const inspectionSchema = z.object({
  rootPackage: z.string(),
  system: z.object({
    sid: z.string().optional(),
    release: z.string().optional(),
    basisRelease: z.string().optional(),
    unicode: z.boolean().optional(),
    database: z.string().optional(),
  }),
  hasExtract: z.boolean(),
  hasUsage: z.boolean(),
  files: z.number().int(),
  objects: z.number().int(),
  unreadable: z.number().int(),
  groups: groupCounts,
  packages: z.array(
    z.object({
      name: z.string(),
      description: z.string().optional(),
      objects: z.number().int(),
      groups: groupCounts,
    }),
  ),
  /** True when the export has more packages than MAX_SCOPE_PACKAGES; `packages` is then empty. */
  packagesTruncated: z.boolean(),
  /** File type codes the tool does not analyse, with counts (for example "sfpf": 3). */
  skippedTypes: z.record(z.string(), z.number().int()),
  warnings: z.array(z.object({ file: z.string().optional(), message: z.string() })),
  prechecks: z.array(precheckSchema),
});
export type Inspection = z.infer<typeof inspectionSchema>;

export const UPLOAD_STATUSES = ['inspecting', 'ready', 'failed'] as const;
export type UploadStatus = (typeof UPLOAD_STATUSES)[number];

/** An uploaded export, checked but not yet scanned. Scans start from an upload with a chosen scope. */
export const uploadSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  status: z.enum(UPLOAD_STATUSES),
  fileName: z.string(),
  sizeBytes: z.number().int(),
  sha256: z.string(),
  hasSeparateExtract: z.boolean(),
  inspection: inspectionSchema.nullable(),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
  createdAt: z.iso.datetime(),
  /** Uploads that never get scanned are deleted after this time. */
  expiresAt: z.iso.datetime(),
});
export type Upload = z.infer<typeof uploadSchema>;

export const startScanSchema = z.object({
  uploadId: z.uuid(),
  scope: scanScopeSchema,
  /** Required when the upload's pre-checks report a blocker (for example a non-Unicode system). */
  acknowledgeBlockers: z.boolean().default(false),
});
export type StartScan = z.infer<typeof startScanSchema>;
export type StartScanInput = z.input<typeof startScanSchema>;
