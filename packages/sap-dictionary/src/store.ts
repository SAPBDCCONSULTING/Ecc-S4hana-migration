import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip, createGzip, gunzipSync, gzipSync } from 'node:zlib';
import type { DictionaryLookup, DictionaryTable, DictionaryType } from '@migrax/rule-engine';
import { readDelimitedRows, readXlsxRows } from './xlsx';

/**
 * Compact on-disk store of one reference SAP dictionary (standard tables + fields + derived data elements):
 *   <dir>/meta.json, tables.json.gz ({name: class}), fields.ndjson.gz (one table per line), dtel.json.gz
 * Field tuple: [name, key 0/1, rollname, datatype, length, decimals, domain]
 */
export type FieldTuple = [string, 0 | 1, string, string, number, number, string];

export interface StoreMeta {
  system: string;
  release?: string;
  importedAt: string;
  sourceFiles: string[];
  tables: number;
  tablesWithFields: number;
  fields: number;
  dataElements: number;
}

const rowsOf = (path: string, onRow: (c: string[]) => void) =>
  /\.xlsx$/i.test(path) ? readXlsxRows(path, onRow) : readDelimitedRows(path, onRow);

/** Maps column names to positions; required columns must exist, optional ones get -1 when absent. */
function headerIndex(
  header: string[],
  required: string[],
  file: string,
  optional: string[] = [],
): Record<string, number> {
  const idx: Record<string, number> = {};
  for (const n of [...required, ...optional]) {
    const i = header.findIndex((h) => h.trim().toUpperCase() === n);
    if (i === -1 && required.includes(n)) {
      throw new Error(`${file}: column ${n} missing (found: ${header.slice(0, 12).join(', ')}…)`);
    }
    idx[n] = i;
  }
  return idx;
}

/** Only the active version of a dictionary object counts (AS4LOCAL = 'A'); exports without the column are taken as-is. */
const isActive = (cells: string[], i: number) => i < 0 || !cells[i] || cells[i] === 'A';

/**
 * Imports DD02L (table list) and DD03L (fields) files from a folder into a compact store.
 * Files are recognised by name (DD02L*, DD03L*); .xlsx, .txt, .tsv and .csv are accepted.
 */
export async function importDictionary(options: {
  system: string;
  release?: string;
  sourceDir: string;
  outDir: string;
  onProgress?: (message: string) => void;
}): Promise<StoreMeta> {
  const log = options.onProgress ?? (() => {});
  const files = readdirSync(options.sourceDir)
    .filter((f) => /\.(xlsx|txt|tsv|csv)$/i.test(f))
    .sort();
  const dd02 = files.filter((f) => /^DD02L/i.test(f));
  const dd03 = files.filter((f) => /^DD03L/i.test(f));
  if (dd02.length === 0) throw new Error(`No DD02L file in ${options.sourceDir}`);
  if (dd03.length === 0) throw new Error(`No DD03L files in ${options.sourceDir}`);
  mkdirSync(options.outDir, { recursive: true });

  const tableClass: Record<string, string> = {};
  for (const f of dd02) {
    let idx: Record<string, number> | undefined;
    await rowsOf(join(options.sourceDir, f), (c) => {
      if (!idx) return void (idx = headerIndex(c, ['TABNAME', 'TABCLASS'], f, ['AS4LOCAL']));
      if (!isActive(c, idx.AS4LOCAL!)) return;
      const name = c[idx.TABNAME!];
      if (name) tableClass[name] = c[idx.TABCLASS!] ?? '';
    });
    log(`${f}: ${Object.keys(tableClass).length} tables`);
  }

  const out = createGzip();
  const sink = createWriteStream(join(options.outDir, 'fields.ndjson.gz'));
  out.pipe(sink);
  const dtelVotes = new Map<string, Map<string, number>>();
  let fieldCount = 0;
  const tablesWithFields = new Set<string>();

  for (const f of dd03) {
    let idx: Record<string, number> | undefined;
    const tables = new Map<string, FieldTuple[]>();
    await rowsOf(join(options.sourceDir, f), (c) => {
      if (!idx) {
        idx = headerIndex(
          c,
          ['TABNAME', 'FIELDNAME', 'KEYFLAG', 'ROLLNAME', 'DATATYPE', 'LENG', 'DECIMALS'],
          f,
          ['AS4LOCAL', 'DOMNAME'],
        );
        return;
      }
      if (!isActive(c, idx.AS4LOCAL!)) return;
      const table = c[idx.TABNAME!];
      const field = c[idx.FIELDNAME!];
      if (!table || !field) return;
      const tuple: FieldTuple = [
        field,
        c[idx.KEYFLAG!] === 'X' ? 1 : 0,
        c[idx.ROLLNAME!] ?? '',
        c[idx.DATATYPE!] ?? '',
        Number(c[idx.LENG!] || 0),
        Number(c[idx.DECIMALS!] || 0),
        idx.DOMNAME! >= 0 ? (c[idx.DOMNAME!] ?? '') : '',
      ];
      const list = tables.get(table) ?? [];
      list.push(tuple);
      tables.set(table, list);
      fieldCount++;
      const rollname = tuple[2];
      if (rollname && !field.startsWith('.') && tuple[3]) {
        const key = `${tuple[3]}|${tuple[4]}|${tuple[5]}|${tuple[6]}`;
        const votes = dtelVotes.get(rollname) ?? new Map<string, number>();
        votes.set(key, (votes.get(key) ?? 0) + 1);
        dtelVotes.set(rollname, votes);
      }
    });
    for (const [table, fields] of tables) {
      tablesWithFields.add(table);
      out.write(`${JSON.stringify([table, fields])}\n`);
    }
    log(`${f}: ${tables.size} tables, ${fieldCount} fields so far`);
  }
  await new Promise<void>((resolve, reject) => {
    sink.on('finish', resolve).on('error', reject);
    out.end();
  });

  // Data element types are derived from the fields that use them (most frequent type wins).
  const dtel: Record<string, [string, number, number, string]> = {};
  for (const [rollname, votes] of dtelVotes) {
    const best = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]![0].split('|');
    dtel[rollname] = [best[0]!, Number(best[1]), Number(best[2]), best[3]!];
  }
  writeFileSync(join(options.outDir, 'tables.json.gz'), gzipSync(JSON.stringify(tableClass)));
  writeFileSync(join(options.outDir, 'dtel.json.gz'), gzipSync(JSON.stringify(dtel)));
  const meta: StoreMeta = {
    system: options.system,
    ...(options.release ? { release: options.release } : {}),
    importedAt: new Date().toISOString(),
    sourceFiles: [...dd02, ...dd03],
    tables: Object.keys(tableClass).length,
    tablesWithFields: tablesWithFields.size,
    fields: fieldCount,
    dataElements: Object.keys(dtel).length,
  };
  writeFileSync(join(options.outDir, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
  return meta;
}

/** In-memory lookup over a store. Field lists are loaded only for the tables asked for (or all). */
export class DictionaryStore implements DictionaryLookup {
  private constructor(
    readonly meta: StoreMeta,
    private readonly tableClass: Record<string, string>,
    private readonly dtel: Record<string, [string, number, number, string]>,
    private readonly fields: Map<string, FieldTuple[]>,
  ) {}

  static exists(dir: string): boolean {
    return existsSync(join(dir, 'meta.json'));
  }

  static async load(dir: string, options: { tables?: Set<string> } = {}): Promise<DictionaryStore> {
    const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')) as StoreMeta;
    const tableClass = JSON.parse(gunzipSync(readFileSync(join(dir, 'tables.json.gz'))).toString()) as Record<
      string,
      string
    >;
    const dtel = JSON.parse(gunzipSync(readFileSync(join(dir, 'dtel.json.gz'))).toString()) as Record<
      string,
      [string, number, number, string]
    >;
    const fields = new Map<string, FieldTuple[]>();
    const wanted = options.tables;
    if (!wanted || wanted.size > 0) {
      const lines = createInterface({
        input: createReadStream(join(dir, 'fields.ndjson.gz')).pipe(createGunzip()),
        crlfDelay: Infinity,
      });
      for await (const line of lines) {
        if (!line) continue;
        const nameEnd = line.indexOf('",');
        const name = line.slice(2, nameEnd);
        if (wanted && !wanted.has(name)) continue;
        const [, list] = JSON.parse(line) as [string, FieldTuple[]];
        fields.set(name, [...(fields.get(name) ?? []), ...list]);
      }
    }
    return new DictionaryStore(meta, tableClass, dtel, fields);
  }

  hasTable(name: string): boolean {
    return name in this.tableClass;
  }

  tableNames(): string[] {
    return Object.keys(this.tableClass);
  }

  tableClassOf(name: string): string | undefined {
    return this.tableClass[name];
  }

  getTable(name: string): DictionaryTable | undefined {
    // Undefined when the fields are unknown (not loaded, or no DD03L rows for this table).
    const list = this.fields.get(name);
    if (!list) return undefined;
    return {
      name,
      fields: list.map(([field, key, rollname, datatype, length, decimals]) => ({
        name: field,
        key: key === 1,
        ...(rollname ? { rollname } : {}),
        datatype,
        length,
        decimals,
      })),
    };
  }

  /** Field tuples loaded for comparison (only for tables loaded). */
  loadedTables(): Map<string, FieldTuple[]> {
    return this.fields;
  }

  getDataElement(name: string): DictionaryType | undefined {
    const d = this.dtel[name];
    return d
      ? { datatype: d[0], length: d[1], decimals: d[2], ...(d[3] ? { domain: d[3] } : {}) }
      : undefined;
  }

  dataElementNames(): string[] {
    return Object.keys(this.dtel);
  }
}
