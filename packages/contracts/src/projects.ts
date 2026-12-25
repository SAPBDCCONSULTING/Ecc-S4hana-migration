import { z } from 'zod';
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
