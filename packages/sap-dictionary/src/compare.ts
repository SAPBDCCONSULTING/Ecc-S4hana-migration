import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip, gunzipSync } from 'node:zlib';
import type { FieldTuple, StoreMeta } from './store';

/** Why a table is left out of the standard comparison. */
export type ExcludeReason = 'customer' | 'generated';

/**
 * Customer objects (Z*, Y*, customer condition tables A501-A999) and generated objects (/1*, BW-generated /BIC/, /BI0/)
 * differ between any two systems and say nothing about what SAP changed.
 */
export function excludeReason(table: string): ExcludeReason | undefined {
  if (/^[ZY]/.test(table) || /^A[5-9]\d\d$/.test(table)) return 'customer';
  if (/^\/1/.test(table) || /^\/BI[C0]\//.test(table)) return 'generated';
  return undefined;
}

export interface FieldChange {
  field: string;
  from: string;
  to: string;
}

export interface TableDiff {
  table: string;
  tableClass: string;
  removedFields: string[];
  addedFields: string[];
  changedFields: FieldChange[];
}

export interface ComparisonReport {
  source: Pick<StoreMeta, 'system' | 'release' | 'importedAt' | 'tables' | 'fields'>;
  target: Pick<StoreMeta, 'system' | 'release' | 'importedAt' | 'tables' | 'fields'>;
  generatedAt: string;
  excluded: Record<ExcludeReason, { source: number; target: number }>;
  summary: {
    tablesCompared: number;
    tablesRemoved: number;
    tablesAdded: number;
    tablesWithFieldChanges: number;
    tablesWithoutFieldData: number;
    dataElementsChanged: number;
  };
  /** In the source, not in the target (by table class). */
  removedTables: { table: string; tableClass: string }[];
  addedTables: { table: string; tableClass: string }[];
  tableDiffs: TableDiff[];
  dataElementChanges: { dataElement: string; from: string; to: string }[];
}

type Encoded = Map<string, Map<string, string>>;
const typeText = (t: FieldTuple) => `${t[3]} ${t[4]}${t[5] ? `,${t[5]}` : ''}`;

async function loadFieldTypes(dir: string, keep: (table: string) => boolean): Promise<Encoded> {
  const out: Encoded = new Map();
  const lines = createInterface({
    input: createReadStream(join(dir, 'fields.ndjson.gz')).pipe(createGunzip()),
    crlfDelay: Infinity,
  });
  for await (const line of lines) {
    if (!line) continue;
    const [table, fields] = JSON.parse(line) as [string, FieldTuple[]];
    if (!keep(table)) continue;
    const map = out.get(table) ?? new Map<string, string>();
    // Includes (.INCLUDE / .APPEND rows) are structure, not columns; their expanded fields are listed separately.
    for (const f of fields) if (!f[0].startsWith('.')) map.set(f[0], typeText(f));
    out.set(table, map);
  }
  return out;
}

const readJsonGz = <T>(path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString()) as T;
const readMeta = (dir: string) => {
  if (!existsSync(join(dir, 'meta.json')))
    throw new Error(`No imported dictionary in ${dir}; run the dictionary import first.`);
  return JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')) as StoreMeta;
};
const metaSummary = (m: StoreMeta) => ({
  system: m.system,
  ...(m.release ? { release: m.release } : {}),
  importedAt: m.importedAt,
  tables: m.tables,
  fields: m.fields,
});

/** Compares two imported dictionaries: tables removed/added, field changes in shared tables, data element type changes. */
export async function compareDictionaries(sourceDir: string, targetDir: string): Promise<ComparisonReport> {
  const [srcMeta, tgtMeta] = [readMeta(sourceDir), readMeta(targetDir)];
  const srcTables = readJsonGz<Record<string, string>>(join(sourceDir, 'tables.json.gz'));
  const tgtTables = readJsonGz<Record<string, string>>(join(targetDir, 'tables.json.gz'));

  const excluded: ComparisonReport['excluded'] = {
    customer: { source: 0, target: 0 },
    generated: { source: 0, target: 0 },
  };
  const standard = (tables: Record<string, string>, side: 'source' | 'target') =>
    Object.keys(tables).filter((t) => {
      const reason = excludeReason(t);
      if (reason) excluded[reason][side]++;
      return !reason;
    });
  const src = standard(srcTables, 'source');
  const tgt = standard(tgtTables, 'target');
  const tgtSet = new Set(tgt);
  const srcSet = new Set(src);
  const shared = src.filter((t) => tgtSet.has(t));
  const sharedSet = new Set(shared);

  const srcFields = await loadFieldTypes(sourceDir, (t) => sharedSet.has(t));
  const tgtFields = await loadFieldTypes(targetDir, (t) => sharedSet.has(t));

  const tableDiffs: TableDiff[] = [];
  let withoutFieldData = 0;
  for (const table of shared.sort()) {
    const a = srcFields.get(table);
    const b = tgtFields.get(table);
    if (!a || !b) {
      withoutFieldData++;
      continue;
    }
    const removedFields = [...a.keys()].filter((f) => !b.has(f));
    const addedFields = [...b.keys()].filter((f) => !a.has(f));
    const changedFields = [...a.entries()]
      .filter(([f, t]) => b.has(f) && b.get(f) !== t)
      .map(([field, from]) => ({ field, from, to: b.get(field)! }));
    if (removedFields.length || addedFields.length || changedFields.length) {
      tableDiffs.push({
        table,
        tableClass: tgtTables[table] ?? '',
        removedFields,
        addedFields,
        changedFields,
      });
    }
  }

  const srcDtel = readJsonGz<Record<string, [string, number, number, string]>>(
    join(sourceDir, 'dtel.json.gz'),
  );
  const tgtDtel = readJsonGz<Record<string, [string, number, number, string]>>(
    join(targetDir, 'dtel.json.gz'),
  );
  const dtelText = (d: [string, number, number, string]) => `${d[0]} ${d[1]}${d[2] ? `,${d[2]}` : ''}`;
  const dataElementChanges = Object.keys(srcDtel)
    .filter((n) => !/^[ZY]/.test(n) && tgtDtel[n] && dtelText(srcDtel[n]!) !== dtelText(tgtDtel[n]!))
    .sort()
    .map((n) => ({ dataElement: n, from: dtelText(srcDtel[n]!), to: dtelText(tgtDtel[n]!) }));

  const removedTables = src
    .filter((t) => !tgtSet.has(t))
    .sort()
    .map((table) => ({ table, tableClass: srcTables[table] ?? '' }));
  const addedTables = tgt
    .filter((t) => !srcSet.has(t))
    .sort()
    .map((table) => ({ table, tableClass: tgtTables[table] ?? '' }));

  return {
    source: metaSummary(srcMeta),
    target: metaSummary(tgtMeta),
    generatedAt: new Date().toISOString(),
    excluded,
    summary: {
      tablesCompared: shared.length,
      tablesRemoved: removedTables.length,
      tablesAdded: addedTables.length,
      tablesWithFieldChanges: tableDiffs.length,
      tablesWithoutFieldData: withoutFieldData,
      dataElementsChanged: dataElementChanges.length,
    },
    removedTables,
    addedTables,
    tableDiffs,
    dataElementChanges,
  };
}
