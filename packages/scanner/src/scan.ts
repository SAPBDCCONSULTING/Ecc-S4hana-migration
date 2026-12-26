import {
  type ExportScope,
  parseFiles,
  type ParsedExport,
  type ParseWarning,
  readZip,
} from '@migrax/abap-parser';
import {
  type CatalogueLoadResult,
  dependents,
  type DictionaryLookup,
  type EngineOptions,
  type Finding,
  type Precheck,
  runScan,
  type ScanSummary,
  type SystemInfo,
  type FieldFact,
} from '@migrax/rule-engine';
import { DictionaryStore, type StoreMeta } from '@migrax/sap-dictionary';
import { objectSourceHash } from './source-hash';

export interface ScanRequest {
  /** abapGit offline export: a ZIP, or its files already unpacked (path → bytes). extract.json may sit at the root. */
  input: { zip: Uint8Array } | { files: Map<string, Uint8Array> };
  /** extract.json contents when delivered separately; wins over one inside the ZIP. */
  extract?: unknown;
  catalogue: CatalogueLoadResult;
  /** Folders of two imported reference dictionaries (see @migrax/sap-dictionary). Optional. */
  dictionary?: { sourceDir: string; targetDir: string };
  targetRelease?: string;
  /** Only these packages and object groups are analysed; omitted means everything in the export. */
  scope?: ExportScope;
  engine?: Pick<EngineOptions, 'scoring' | 'customHandlers'>;
}

/** What a consumer needs to store about each object; the heavy facts (references, patterns) stay out. */
export interface ObjectSummary {
  key: string;
  type: string;
  name: string;
  package: string;
  description?: string;
  loc: number;
  unreadable: boolean;
  files: string[];
  /** SHA-256 of the object's files; unchanged code keeps the same hash across exports. */
  sourceHash: string;
  tableClass?: string;
  fields?: Omit<FieldFact, 'include'>[];
  usage: { runs: number; lastRun?: string } | null;
  uses: string[];
  usedBy: string[];
  dependentsTotal: number;
}

export interface ScanReport {
  meta: {
    engine: string;
    catalogueHash: string;
    rulesActive: number;
    targetRelease: string | null;
    dictionary: { source: DictionaryMeta; target: DictionaryMeta } | null;
    durationMs: { parse: number; dictionary: number; rules: number };
  };
  rootPackage: string;
  system: SystemInfo;
  stats: ParsedExport['stats'];
  warnings: ParseWarning[];
  prechecks: Precheck[];
  summary: ScanSummary;
  findings: Finding[];
  objects: ObjectSummary[];
}

type DictionaryMeta = Pick<StoreMeta, 'system' | 'release' | 'importedAt'>;

export const ENGINE_VERSION = '0.1.0';

/** Standard table names the export refers to: only these field lists need loading from the reference dictionaries. */
function referencedTables(parsed: ParsedExport): Set<string> {
  const names = new Set<string>();
  for (const o of parsed.objects) {
    for (const r of o.references)
      if (r.kind === 'table' || r.kind === 'field' || r.kind === 'cds') names.add(r.name.toUpperCase());
    if (o.appendTo) names.add(o.appendTo.toUpperCase());
  }
  return names;
}

/**
 * One assessment run: parse the export, attach the reference dictionaries, evaluate the catalogue.
 * Pure apart from reading the dictionary folders; it never contacts an SAP system.
 */
export async function scan(request: ScanRequest): Promise<ScanReport> {
  if (request.catalogue.errors.length > 0) {
    const first = request.catalogue.errors[0]!;
    throw new Error(
      `Catalogue has ${request.catalogue.errors.length} invalid rule file(s); first: ${first.file}: ${first.message}`,
    );
  }
  const t0 = performance.now();
  const parseOptions = {
    ...(request.extract === undefined ? {} : { extract: request.extract }),
    ...(request.scope ? { scope: request.scope } : {}),
  };
  const files = 'zip' in request.input ? readZip(request.input.zip) : request.input.files;
  const parsed = parseFiles(files, parseOptions);
  const t1 = performance.now();

  let dictionary: { source: DictionaryLookup; target: DictionaryLookup } | undefined;
  let dictionaryMeta: ScanReport['meta']['dictionary'] = null;
  if (request.dictionary) {
    const { sourceDir, targetDir } = request.dictionary;
    for (const dir of [sourceDir, targetDir]) {
      if (!DictionaryStore.exists(dir))
        throw new Error(`No imported dictionary in ${dir}; run the dictionary import first.`);
    }
    const tables = referencedTables(parsed);
    const [source, target] = await Promise.all([
      DictionaryStore.load(sourceDir, { tables }),
      DictionaryStore.load(targetDir, { tables }),
    ]);
    dictionary = { source, target };
    const pick = (m: StoreMeta): DictionaryMeta => ({
      system: m.system,
      ...(m.release ? { release: m.release } : {}),
      importedAt: m.importedAt,
    });
    dictionaryMeta = { source: pick(source.meta), target: pick(target.meta) };
  }
  const t2 = performance.now();

  const result = runScan({ ...parsed, ...(dictionary ? { dictionary } : {}) }, request.catalogue.rules, {
    ...request.engine,
    ...(request.targetRelease ? { targetRelease: request.targetRelease } : {}),
  });
  const t3 = performance.now();

  return {
    meta: {
      engine: ENGINE_VERSION,
      catalogueHash: request.catalogue.hash,
      rulesActive: request.catalogue.rules.filter((r) => r.status === 'active').length,
      targetRelease: request.targetRelease ?? null,
      dictionary: dictionaryMeta,
      durationMs: { parse: Math.round(t1 - t0), dictionary: Math.round(t2 - t1), rules: Math.round(t3 - t2) },
    },
    rootPackage: parsed.rootPackage,
    system: parsed.system,
    stats: parsed.stats,
    warnings: parsed.warnings,
    prechecks: result.prechecks,
    summary: result.summary,
    findings: result.findings,
    objects: parsed.objects.map((o) => {
      const usedBy = [...(result.graph.usedBy.get(o.key) ?? [])].sort();
      const runsKnown = parsed.usage && ['PROG', 'CLAS', 'FUGR', 'INTF'].includes(o.type);
      return {
        key: o.key,
        type: o.type,
        name: o.name,
        package: o.package,
        ...(o.description ? { description: o.description } : {}),
        loc: o.loc,
        unreadable: o.unreadable ?? false,
        files: o.files,
        sourceHash: objectSourceHash(o.files, files),
        ...(o.tableClass ? { tableClass: o.tableClass } : {}),
        ...(o.fields ? { fields: o.fields.map(({ include: _include, ...f }) => f) } : {}),
        // Same rule as the engine: an executable object missing from collected usage data never ran.
        usage: runsKnown ? (parsed.usage![o.key] ?? { runs: 0 }) : null,
        uses: [...(result.graph.uses.get(o.key) ?? [])].sort(),
        usedBy,
        // Objects nobody uses skip the graph walk, which keeps large exports fast.
        dependentsTotal: usedBy.length === 0 ? 0 : dependents(result.graph, o.key).total,
      };
    }),
  };
}
