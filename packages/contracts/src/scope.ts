import { z } from 'zod';

/** Scope groups: dictionary objects (tables, data elements, domains, views), ABAP code, CDS views. */
export const SCOPE_GROUPS = ['dictionary', 'code', 'cds'] as const;
export type ScopeGroup = (typeof SCOPE_GROUPS)[number];

/** Which group each object type belongs to. The parser, the API filters and the web app share this list. */
export const OBJECT_TYPE_GROUP = {
  PROG: 'code',
  CLAS: 'code',
  INTF: 'code',
  FUGR: 'code',
  ENHO: 'code',
  TRAN: 'code',
  // Unreadable objects of unknown type are almost always protected code.
  OTHER: 'code',
  TABL: 'dictionary',
  DTEL: 'dictionary',
  DOMA: 'dictionary',
  VIEW: 'dictionary',
  TTYP: 'dictionary',
  DDLS: 'cds',
} as const satisfies Record<string, ScopeGroup>;

/** Object types in any of these groups. */
export const typesInGroups = (groups: readonly ScopeGroup[]): string[] =>
  Object.entries(OBJECT_TYPE_GROUP)
    .filter(([, g]) => groups.includes(g))
    .map(([t]) => t);

/** Package lists longer than this are not offered for selection; the scope is then "all packages". */
export const MAX_SCOPE_PACKAGES = 5000;

/** Characters allowed in SAP package names (letters, digits, _, $ and namespace slashes); at most 30 of them. */
export const PACKAGE_NAME_PATTERN = /^[A-Za-z0-9_/$]{1,30}$/;

/** SAP package names: up to 30 characters, letters, digits, _ and namespace slashes. */
const packageName = z
  .string()
  .trim()
  .min(1)
  .max(30)
  .regex(PACKAGE_NAME_PATTERN, 'not a valid package name')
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
