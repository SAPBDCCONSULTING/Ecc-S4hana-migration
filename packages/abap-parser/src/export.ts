import { XMLParser } from 'fast-xml-parser';
import type { CustomObject, ObjectType, ScanInput, SystemInfo, UsageInfo } from '@migrax/rule-engine';
import { z } from 'zod';
import { analyseAbap, analyseCds, syntaxVersion } from './abap';
import { parseDescription, parseDoma, parseDtel, parseTabl } from './ddic';
import { listZip, readZip, type ZipLimits } from './zip';

/** extract.json: what our collector adds next to the abapGit export (system facts, usage, unreadable objects). */
export const extractSchema = z.object({
  format: z.literal('migrax-extract/1'),
  generatedAt: z.string().optional(),
  rootPackage: z.string().min(1).optional(),
  system: z
    .object({
      sid: z.string().optional(),
      release: z.string().optional(),
      basisRelease: z.string().optional(),
      unicode: z.boolean().optional(),
      database: z.string().optional(),
    })
    .default({}),
  usage: z
    .record(z.string(), z.object({ runs: z.number().int().min(0), lastRun: z.string().optional() }))
    .optional(),
  unreadableObjects: z
    .array(z.object({ type: z.string(), name: z.string(), package: z.string().optional() }))
    .default([]),
});
export type ExtractFile = z.infer<typeof extractSchema>;

const TYPES: Record<string, ObjectType> = {
  prog: 'PROG',
  clas: 'CLAS',
  intf: 'INTF',
  fugr: 'FUGR',
  tabl: 'TABL',
  dtel: 'DTEL',
  doma: 'DOMA',
  ddls: 'DDLS',
  view: 'VIEW',
  ttyp: 'TTYP',
  enho: 'ENHO',
  tran: 'TRAN',
};

/** Scope groups the user picks from: dictionary objects, ABAP code, CDS views. */
export type ObjectGroup = 'dictionary' | 'code' | 'cds';

export const OBJECT_GROUP: Record<ObjectType, ObjectGroup> = {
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
};

/** Which objects a scan analyses. `packages: null` means every package, including ones added later. */
export interface ExportScope {
  packages: string[] | null;
  groups: ObjectGroup[];
}

function inScope(scope: ExportScope | undefined, type: ObjectType, pkg: string): boolean {
  if (!scope) return true;
  if (!scope.groups.includes(OBJECT_GROUP[type])) return false;
  return scope.packages === null || scope.packages.includes(pkg);
}

export interface ParseWarning {
  file?: string;
  message: string;
}

export interface ParsedExport extends ScanInput {
  rootPackage: string;
  warnings: ParseWarning[];
  /** File counts by object type, including types we do not analyse. */
  stats: { files: number; objects: number; outOfScope: number; skippedTypes: Record<string, number> };
}

const decoder = new TextDecoder('utf-8');
const xml = new XMLParser({ ignoreAttributes: true, parseTagValue: false });

interface RepoSettings {
  startingFolder: string;
  folderLogic: 'PREFIX' | 'FULL';
}

function repoSettings(files: Map<string, Uint8Array>): RepoSettings {
  const entry = [...files.keys()].find((k) => k === '.abapgit.xml' || k.endsWith('/.abapgit.xml'));
  if (!entry) return { startingFolder: 'src/', folderLogic: 'PREFIX' };
  try {
    type RepoXml = {
      abapGit?: {
        'asx:abap'?: { 'asx:values'?: { DATA?: { STARTING_FOLDER?: string; FOLDER_LOGIC?: string } } };
      };
    };
    const doc = xml.parse(decoder.decode(files.get(entry))) as RepoXml;
    const data = doc.abapGit?.['asx:abap']?.['asx:values']?.DATA ?? {};
    const start = String(data.STARTING_FOLDER ?? '/src/').replace(/^\//, '');
    const prefix = entry.includes('/') ? entry.slice(0, entry.lastIndexOf('/') + 1) : '';
    return { startingFolder: prefix + start, folderLogic: data.FOLDER_LOGIC === 'FULL' ? 'FULL' : 'PREFIX' };
  } catch {
    return { startingFolder: 'src/', folderLogic: 'PREFIX' };
  }
}

function packageFor(path: string, settings: RepoSettings, root: string): string {
  const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
  const rel = dir.startsWith(settings.startingFolder) ? dir.slice(settings.startingFolder.length) : dir;
  const segments = rel
    .split('/')
    .filter(Boolean)
    .map((s) => s.toUpperCase().replace(/#/g, '/'));
  if (segments.length === 0) return root;
  if (settings.folderLogic === 'FULL') return segments.at(-1)!;
  return segments.reduce((pkg, s) => `${pkg}_${s}`, root);
}

/**
 * Turns an abapGit offline export (ZIP) plus our extract.json into scan facts.
 * extract.json may be passed separately or included at the root of the ZIP.
 */
export function parseExport(
  zip: Uint8Array,
  options: { extract?: unknown; limits?: ZipLimits; scope?: ExportScope } = {},
): ParsedExport {
  return parseFiles(readZip(zip, options.limits), options);
}

/** Same as parseExport, for files already in memory (path → bytes or text). Used by fixtures and tests. */
export function parseFiles(
  input: Map<string, Uint8Array | string>,
  options: { extract?: unknown; scope?: ExportScope } = {},
): ParsedExport {
  const files = new Map<string, Uint8Array>();
  for (const [k, v] of input) files.set(k, typeof v === 'string' ? new TextEncoder().encode(v) : v);
  const warnings: ParseWarning[] = [];

  const extract = readExtractJson(files, options.extract, warnings);
  const rootPackage = (extract?.rootPackage ?? 'ROOT').toUpperCase();
  const settings = repoSettings(files);
  const version = syntaxVersion(extract?.system.basisRelease);
  const { groups, skippedTypes } = groupFiles([...files.keys()], settings, rootPackage);
  let outOfScope = 0;
  for (const [key, g] of groups) {
    if (inScope(options.scope, g.type, g.package)) continue;
    groups.delete(key);
    outOfScope++;
  }

  const objects: CustomObject[] = [];
  for (const [key, g] of groups) {
    const object: CustomObject = {
      key,
      type: g.type,
      name: g.name,
      package: g.package,
      loc: 0,
      files: g.files,
      references: [],
      patterns: [],
    };
    const provides: string[] = [];
    for (const path of g.files) {
      const text = decoder.decode(files.get(path));
      const base = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
      try {
        if (base.endsWith('.abap')) {
          const facts = analyseAbap(path, base, text, version);
          object.references.push(...facts.references);
          object.patterns.push(...facts.patterns);
          object.loc += facts.loc;
          if (g.type === 'FUGR') {
            const include = base.split('.')[2];
            if (include && !include.startsWith('l') && !include.startsWith('sapl'))
              provides.push(include.toUpperCase());
          }
        } else if (base.endsWith('.asddls')) {
          const facts = analyseCds(path, base, text);
          object.references.push(...facts.references);
          object.patterns.push(...facts.patterns);
          object.loc += facts.loc;
        } else if (base.endsWith('.xml')) {
          if (g.type === 'TABL') {
            const t = parseTabl(text);
            object.fields = t.fields;
            object.tableClass = t.tableClass;
            if (t.appendTo) object.appendTo = t.appendTo;
            if (t.description) object.description = t.description;
            for (const f of t.fields)
              if (f.include)
                object.references.push({
                  kind: 'type',
                  name: f.include.toUpperCase(),
                  access: 'type',
                  file: path,
                  line: 0,
                  snippet: `${f.name} ${f.include}`,
                });
          } else if (g.type === 'DTEL') {
            const d = parseDtel(text);
            object.typeInfo = {
              domain: d.domain,
              datatype: d.datatype,
              length: d.length,
              decimals: d.decimals,
            };
            if (d.domain)
              object.references.push({
                kind: 'type',
                name: d.domain,
                access: 'type',
                file: path,
                line: 0,
                snippet: `DOMNAME ${d.domain}`,
              });
            if (d.description) object.description = d.description;
          } else if (g.type === 'DOMA') {
            const d = parseDoma(text);
            object.typeInfo = { datatype: d.datatype, length: d.length, decimals: d.decimals };
            if (d.description) object.description = d.description;
          } else {
            object.description ??= parseDescription(text);
          }
        }
      } catch (err) {
        warnings.push({ file: path, message: `Could not analyse: ${(err as Error).message}` });
      }
    }
    // A DTEL that refers to a custom domain inherits the domain's type when it has none of its own.
    if (provides.length) object.provides = provides;
    objects.push(object);
  }

  const byKey = new Map(objects.map((o) => [o.key, o]));
  for (const o of objects) {
    if (o.type === 'DTEL' && o.typeInfo?.domain && o.typeInfo.length === undefined) {
      const dom = byKey.get(`DOMA:${o.typeInfo.domain}`);
      if (dom?.typeInfo) o.typeInfo = { ...dom.typeInfo, domain: o.typeInfo.domain };
    }
  }

  for (const u of extract?.unreadableObjects ?? []) {
    const type = (TYPES[u.type.toLowerCase()] ?? 'OTHER') as ObjectType;
    const key = `${type}:${u.name.toUpperCase()}`;
    if (byKey.has(key)) {
      byKey.get(key)!.unreadable = true;
      continue;
    }
    const pkg = (u.package ?? rootPackage).toUpperCase();
    if (!inScope(options.scope, type, pkg)) {
      outOfScope++;
      continue;
    }
    objects.push({
      key,
      type,
      name: u.name.toUpperCase(),
      package: pkg,
      loc: 0,
      files: [],
      references: [],
      patterns: [],
      unreadable: true,
    });
  }

  objects.sort((a, b) => a.key.localeCompare(b.key));
  const system: SystemInfo = extract?.system ?? {};
  const usage: Record<string, UsageInfo> | undefined = extract?.usage;
  return {
    system,
    objects,
    ...(usage ? { usage } : {}),
    rootPackage,
    warnings,
    stats: { files: files.size, objects: objects.length, outOfScope, skippedTypes },
  };
}

function readExtractJson(
  files: Map<string, Uint8Array>,
  given: unknown,
  warnings: ParseWarning[],
): ExtractFile | undefined {
  let raw = given;
  if (raw === undefined && files.has('extract.json')) {
    try {
      raw = JSON.parse(decoder.decode(files.get('extract.json')));
    } catch {
      raw = null; // reported below as an invalid extract, not a crash
    }
  }
  if (raw === undefined) {
    warnings.push({ message: 'No extract.json: system facts and usage data are missing.' });
    return undefined;
  }
  const parsed = extractSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  warnings.push({
    file: 'extract.json',
    message: `Ignored: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
  });
  return undefined;
}

interface FileGroup {
  type: ObjectType;
  name: string;
  package: string;
  files: string[];
}

/** Groups export files into objects by abapGit file name (`name.type.*`); unknown types are only counted. */
function groupFiles(
  paths: string[],
  settings: RepoSettings,
  rootPackage: string,
): { groups: Map<string, FileGroup>; skippedTypes: Record<string, number> } {
  const groups = new Map<string, FileGroup>();
  const skippedTypes: Record<string, number> = {};
  for (const path of [...paths].sort()) {
    const base = path.slice(path.lastIndexOf('/') + 1);
    if (base.startsWith('.') || base === 'extract.json' || base === 'package.devc.xml') continue;
    const parts = base.split('.');
    if (parts.length < 3) continue;
    const typeCode = parts[1]!.toLowerCase();
    const type = TYPES[typeCode];
    if (!type) {
      skippedTypes[typeCode] = (skippedTypes[typeCode] ?? 0) + 1;
      continue;
    }
    const name = parts[0]!.toUpperCase().replace(/#/g, '/');
    const key = `${type}:${name}`;
    const group = groups.get(key) ?? {
      type,
      name,
      package: packageFor(path, settings, rootPackage),
      files: [],
    };
    group.files.push(path);
    groups.set(key, group);
  }
  return { groups, skippedTypes };
}

const zeroGroups = (): Record<ObjectGroup, number> => ({ dictionary: 0, code: 0, cds: 0 });

export interface PackageSummary {
  name: string;
  description?: string;
  objects: number;
  groups: Record<ObjectGroup, number>;
}

/** What an export contains, read without analysing any source: the basis for pre-checks and scope. */
export interface ExportInspection {
  rootPackage: string;
  system: SystemInfo;
  /** A valid extract.json was found (in the ZIP or delivered separately). */
  hasExtract: boolean;
  hasUsage: boolean;
  files: number;
  objects: number;
  unreadable: number;
  groups: Record<ObjectGroup, number>;
  /** Sorted by name. */
  packages: PackageSummary[];
  skippedTypes: Record<string, number>;
  warnings: ParseWarning[];
}

/**
 * Reads an export's file names, extract.json, .abapgit.xml and package descriptions only. Takes milliseconds
 * even for large exports, so it can run before the user decides what to scan.
 */
export function inspectExport(
  zip: Uint8Array,
  options: { extract?: unknown; limits?: ZipLimits } = {},
): ExportInspection {
  const { names, files } = listZip(
    zip,
    (path) => {
      const base = path.slice(path.lastIndexOf('/') + 1);
      return path === 'extract.json' || base === '.abapgit.xml' || base === 'package.devc.xml';
    },
    options.limits,
  );
  const warnings: ParseWarning[] = [];
  const extract = readExtractJson(files, options.extract, warnings);
  const rootPackage = (extract?.rootPackage ?? 'ROOT').toUpperCase();
  const settings = repoSettings(files);
  const { groups, skippedTypes } = groupFiles(names, settings, rootPackage);

  const packages = new Map<string, PackageSummary>();
  const pkg = (name: string) => {
    let p = packages.get(name);
    if (!p) packages.set(name, (p = { name, objects: 0, groups: zeroGroups() }));
    return p;
  };
  const totals = zeroGroups();
  for (const g of groups.values()) {
    const p = pkg(g.package);
    p.objects++;
    p.groups[OBJECT_GROUP[g.type]]++;
    totals[OBJECT_GROUP[g.type]]++;
  }
  let unreadable = 0;
  let objects = groups.size;
  for (const u of extract?.unreadableObjects ?? []) {
    unreadable++;
    const type = (TYPES[u.type.toLowerCase()] ?? 'OTHER') as ObjectType;
    if (groups.has(`${type}:${u.name.toUpperCase()}`)) continue;
    objects++;
    const p = pkg((u.package ?? rootPackage).toUpperCase());
    p.objects++;
    p.groups[OBJECT_GROUP[type]]++;
    totals[OBJECT_GROUP[type]]++;
  }
  for (const [path, bytes] of files) {
    if (!path.endsWith('package.devc.xml')) continue;
    try {
      type DevcXml = { abapGit?: { 'asx:abap'?: { 'asx:values'?: { DEVC?: { CTEXT?: string } } } } };
      const doc = xml.parse(decoder.decode(bytes)) as DevcXml;
      const text = doc.abapGit?.['asx:abap']?.['asx:values']?.DEVC?.CTEXT;
      const p = packages.get(packageFor(path, settings, rootPackage));
      if (p && text) p.description = String(text).slice(0, 200);
    } catch {
      // A broken package file only costs the description.
    }
  }

  return {
    rootPackage,
    system: extract?.system ?? {},
    hasExtract: extract !== undefined,
    hasUsage: Boolean(extract?.usage),
    files: names.length,
    objects,
    unreadable,
    groups: totals,
    packages: [...packages.values()].sort((a, b) => a.name.localeCompare(b.name)),
    skippedTypes,
    warnings,
  };
}
