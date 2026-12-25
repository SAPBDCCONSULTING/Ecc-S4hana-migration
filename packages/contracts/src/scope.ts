import { z } from 'zod';

/** Scope groups: dictionary objects (tables, data elements, domains, views), ABAP code, CDS views. */
export const SCOPE_GROUPS = ['dictionary', 'code', 'cds'] as const;
export type ScopeGroup = (typeof SCOPE_GROUPS)[number];

/** Package lists longer than this are not offered for selection; the scope is then "all packages". */
export const MAX_SCOPE_PACKAGES = 5000;

/** SAP package names: up to 30 characters, letters, digits, _ and namespace slashes. */
const packageName = z
  .string()
  .trim()
  .min(1)
  .max(30)
  .regex(/^[A-Za-z0-9_/$]+$/, 'not a valid package name')
  .transform((s) => s.toUpperCase());

export const scanScopeSchema = z.object({
  /** null = every package in the export, including packages that appear in later exports. */
  packages: z
    .array(packageName)
    .min(1)
    .max(MAX_SCOPE_PACKAGES)
    .transform((list) => [...new Set(list)].sort())
    .nullable(),
  groups: z
    .array(z.enum(SCOPE_GROUPS))
    .min(1)
    .max(SCOPE_GROUPS.length)
    .transform((list) => SCOPE_GROUPS.filter((g) => list.includes(g))),
});
export type ScanScope = z.infer<typeof scanScopeSchema>;
