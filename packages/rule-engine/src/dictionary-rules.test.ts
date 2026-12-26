import { describe, expect, it } from 'vitest';
import { dictionaryHits } from './dictionary-rules';
import type { CustomObject, DictionaryLookup, DictionaryTable, DictionaryType } from './facts';

function dictionary(
  tables: DictionaryTable[],
  elements: Record<string, DictionaryType> = {},
): DictionaryLookup {
  const byName = new Map(tables.map((t) => [t.name, t]));
  return {
    hasTable: (n) => byName.has(n),
    getTable: (n) => byName.get(n),
    getDataElement: (n) => elements[n],
  };
}
const field = (name: string, datatype = 'CHAR', length = 10, rollname?: string) => ({
  name,
  key: false,
  datatype,
  length,
  decimals: 0,
  ...(rollname ? { rollname } : {}),
});

const ecc = dictionary(
  [
    { name: 'VBUK', fields: [field('VBELN'), field('GBSTK', 'CHAR', 1)] },
    { name: 'BSEG', fields: [field('BELNR'), field('OLDFLD', 'NUMC', 4, 'ZOLD')] },
  ],
  { VBTYP: { datatype: 'CHAR', length: 1, decimals: 0 } },
);
const s4 = dictionary([{ name: 'BSEG', fields: [field('BELNR')] }], {
  VBTYP: { datatype: 'CHAR', length: 4, decimals: 0 },
});

const program = (references: CustomObject['references']): CustomObject => ({
  key: 'PROG:ZTEST',
  type: 'PROG',
  name: 'ZTEST',
  package: 'ZPKG',
  loc: 10,
  files: ['src/ztest.prog.abap'],
  references,
  patterns: [],
});
const ref = (name: string, fieldName?: string) => ({
  kind: (fieldName ? 'field' : 'table') as 'field' | 'table',
  name,
  ...(fieldName ? { field: fieldName } : {}),
  access: 'read' as const,
  file: 'src/ztest.prog.abap',
  line: 3,
  snippet: `SELECT * FROM ${name}.`,
});

describe('dictionary comparisons', () => {
  it('describes a removed table and a removed field', () => {
    const result = dictionaryHits(program([ref('VBUK'), ref('BSEG', 'OLDFLD')]), ecc, s4);
    const comparisons = result.flatMap((r) => r.hits.map((h) => h.comparison));
    expect(comparisons).toEqual([
      { kind: 'table', name: 'VBUK', source: { exists: true, fields: 2 }, target: { exists: false } },
      {
        kind: 'field',
        name: 'BSEG-OLDFLD',
        source: { exists: true, datatype: 'NUMC', length: 4, decimals: 0, rollname: 'ZOLD' },
        target: { exists: false, fields: 1 },
      },
    ]);
  });

  it('describes a changed data element on a custom table field', () => {
    const table: CustomObject = {
      ...program([]),
      key: 'TABL:ZTAB',
      type: 'TABL',
      name: 'ZTAB',
      fields: [{ name: 'DOCTYPE', rollname: 'VBTYP' }],
    } as CustomObject;
    const [hit] = dictionaryHits(table, ecc, s4).flatMap((r) => r.hits);
    expect(hit?.comparison).toEqual({
      kind: 'data-element',
      name: 'VBTYP',
      source: { exists: true, datatype: 'CHAR', length: 1, decimals: 0 },
      target: { exists: true, datatype: 'CHAR', length: 4, decimals: 0 },
    });
  });

  it('stays silent for tables unknown to the source dictionary', () => {
    expect(dictionaryHits(program([ref('ZUNKNOWN'), ref('MARA')]), ecc, s4)).toEqual([]);
  });
});
