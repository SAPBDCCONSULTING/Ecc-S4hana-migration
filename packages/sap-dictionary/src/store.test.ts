import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { afterAll, describe, expect, it } from 'vitest';
import { compareDictionaries } from './compare';
import { DictionaryStore, importDictionary } from './store';
import { readXlsxRows } from './xlsx';

/** Builds a minimal .xlsx: shared strings for the header, inline strings, numbers, gaps and XML entities in the body. */
function xlsx(header: string[], rows: (string | number | null)[][]): Uint8Array {
  const col = (i: number) => String.fromCharCode(65 + i);
  const shared = header.map((h) => `<si><t>${h}</t></si>`).join('');
  const head = `<row r="1">${header.map((_, i) => `<c r="${col(i)}1" t="s"><v>${i}</v></c>`).join('')}</row>`;
  const body = rows
    .map((r, ri) => {
      const cells = r
        .map((v, i) => {
          const ref = `${col(i)}${ri + 2}`;
          if (v === null) return `<c r="${ref}" s="1"/>`;
          if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
          return `<c r="${ref}" t="inlineStr"><is><t>${v.replace(/&/g, '&amp;')}</t></is></c>`;
        })
        .join('');
      return `<row r="${ri + 2}">${cells}</row>`;
    })
    .join('');
  return zipSync({
    'xl/sharedStrings.xml': strToU8(`<sst count="${header.length}">${shared}</sst>`),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData>${head}${body}</sheetData></worksheet>`),
  });
}

const DD02 = ['TABNAME', 'AS4LOCAL', 'TABCLASS'];
const DD03 = [
  'TABNAME',
  'FIELDNAME',
  'AS4LOCAL',
  'KEYFLAG',
  'ROLLNAME',
  'DATATYPE',
  'LENG',
  'DECIMALS',
  'DOMNAME',
];
const root = mkdtempSync(join(tmpdir(), 'migrax-dict-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function system(name: string, tables: string[][], fields: (string | number | null)[][]) {
  const dir = join(root, 'src', name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'DD02L.xlsx'), xlsx(DD02, tables));
  // Split across two files with one table spanning both, as in real multi-file exports.
  writeFileSync(join(dir, 'DD03L_1.xlsx'), xlsx(DD03, fields.slice(0, 2)));
  writeFileSync(join(dir, 'DD03L_2.xlsx'), xlsx(DD03, fields.slice(2)));
  return dir;
}

describe('sap-dictionary', () => {
  it('reads xlsx rows with shared strings, inline strings, numbers, gaps and entities', async () => {
    const file = join(root, 'one.xlsx');
    writeFileSync(file, xlsx(['A', 'B', 'C'], [['x&y', null, 7]]));
    const rows: string[][] = [];
    await readXlsxRows(file, (c) => rows.push(c));
    expect(rows).toEqual([
      ['A', 'B', 'C'],
      ['x&y', '', '7'],
    ]);
  });

  it('imports, looks up and compares two systems', async () => {
    const ecc = system(
      'ecc',
      [
        ['MARA', 'A', 'TRANSP'],
        ['GLT0', 'A', 'TRANSP'],
        ['ZTAB', 'A', 'TRANSP'],
        ['OLD', 'N', 'TRANSP'],
      ],
      [
        ['MARA', 'MATNR', 'A', 'X', 'MATNR', 'CHAR', 18, 0, 'MATNR'],
        ['MARA', 'OLDFLD', 'A', '', 'XFELD', 'CHAR', 1, 0, ''],
        ['MARA', 'MTART', 'A', '', 'MTART', 'CHAR', 4, 0, 'MTART'],
        ['GLT0', 'RLDNR', 'A', 'X', 'RLDNR', 'CHAR', 2, 0, ''],
      ],
    );
    const s4 = system(
      's4',
      [
        ['MARA', 'A', 'TRANSP'],
        ['MATDOC', 'A', 'TRANSP'],
      ],
      [
        ['MARA', 'MATNR', 'A', 'X', 'MATNR', 'CHAR', 40, 0, 'MATNR'],
        ['MARA', 'MTART', 'A', '', 'MTART', 'CHAR', 4, 0, 'MTART'],
        ['MARA', 'NEWFLD', 'A', '', 'XFELD', 'CHAR', 1, 0, ''],
        ['MATDOC', 'MBLNR', 'A', 'X', 'MBLNR', 'CHAR', 10, 0, ''],
      ],
    );
    const out = join(root, 'out');
    const meta = await importDictionary({ system: 'ecc', sourceDir: ecc, outDir: join(out, 'ecc') });
    await importDictionary({ system: 's4', sourceDir: s4, outDir: join(out, 's4') });
    expect(meta).toMatchObject({ tables: 3, tablesWithFields: 2, fields: 4 });

    const store = await DictionaryStore.load(join(out, 'ecc'), { tables: new Set(['MARA']) });
    expect(store.hasTable('OLD')).toBe(false); // inactive version ignored
    expect(store.getTable('MARA')?.fields.map((f) => f.name)).toEqual(['MATNR', 'OLDFLD', 'MTART']);
    expect(store.getTable('GLT0')).toBeUndefined(); // known table, fields not loaded → unknown, not empty
    expect(store.getDataElement('MATNR')).toEqual({
      datatype: 'CHAR',
      length: 18,
      decimals: 0,
      domain: 'MATNR',
    });

    const report = await compareDictionaries(join(out, 'ecc'), join(out, 's4'));
    expect(report.excluded.customer.source).toBe(1);
    expect(report.removedTables.map((t) => t.table)).toEqual(['GLT0']);
    expect(report.addedTables.map((t) => t.table)).toEqual(['MATDOC']);
    expect(report.tableDiffs).toEqual([
      {
        table: 'MARA',
        tableClass: 'TRANSP',
        removedFields: ['OLDFLD'],
        addedFields: ['NEWFLD'],
        changedFields: [{ field: 'MATNR', from: 'CHAR 18', to: 'CHAR 40' }],
      },
    ]);
    expect(report.dataElementChanges).toEqual([{ dataElement: 'MATNR', from: 'CHAR 18', to: 'CHAR 40' }]);
  });

  it('rejects a folder without DD03L files with a clear message', async () => {
    const dir = join(root, 'src', 'broken');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'DD02L.xlsx'), xlsx(DD02, [['MARA', 'A', 'TRANSP']]));
    await expect(importDictionary({ system: 'x', sourceDir: dir, outDir: join(root, 'x') })).rejects.toThrow(
      /No DD03L files/,
    );
  });
});
