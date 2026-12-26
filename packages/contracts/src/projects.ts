import { z } from 'zod';
import { roleSchema } from './identity';
import { scanScopeSchema } from './scope';

export const CONVERSION_TYPES = ['brownfield'] as const;

/** Target S/4HANA releases offered when creating a project. */
export const TARGET_RELEASES = ['2023', '2022', '2021', '2020'] as const;

export const projectSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  name: z.string(),
  conversionType: z.enum(CONVERSION_TYPES),
  targetRelease: z.enum(TARGET_RELEASES),
  description: z.string().nullable(),
  /** The scope of the last scan started, offered again for the next one. */
  scope: scanScopeSchema.nullable(),
  /** AI assist is on: source code of objects people ask about is sent to the AI provider. */
  aiEnabled: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Project = z.infer<typeof projectSchema>;

export const createProjectSchema = z.object({
  organizationId: z.uuid(),
  name: z.string().trim().min(2).max(120),
  conversionType: z.enum(CONVERSION_TYPES).default('brownfield'),
  targetRelease: z.enum(TARGET_RELEASES),
  description: z.string().trim().max(2000).optional(),
});
export type CreateProject = z.infer<typeof createProjectSchema>;

export const listProjectsQuerySchema = z.object({
  organizationId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().max(200).optional(),
});
export type ListProjectsQuery = z.infer<typeof listProjectsQuerySchema>;

/** Project settings. Every field is optional; send only what changes. Leads and admins only. */
export const updateProjectSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    /** An empty description removes it. */
    description: z
      .string()
      .trim()
      .max(2000)
      .transform((s) => s || null)
      .nullable()
      .optional(),
    /** Applies to the next scans; finished scans keep the release they ran against. */
    targetRelease: z.enum(TARGET_RELEASES).optional(),
    /** Default scope offered for the next scan; null means everything in the export. */
    scope: scanScopeSchema.nullable().optional(),
    /** Turns AI assist on or off for the project. */
    aiEnabled: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Change at least one setting.' });
export type UpdateProject = z.infer<typeof updateProjectSchema>;

/** Someone who can open the project: an active member of its organisation. */
export const projectMemberSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  role: roleSchema,
});
export type ProjectMember = z.infer<typeof projectMemberSchema>;
