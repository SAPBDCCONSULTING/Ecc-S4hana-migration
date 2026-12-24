import { XMLParser } from 'fast-xml-parser';
import type { FieldFact } from '@migrax/rule-engine';

const xml = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true });

type Values = Record<string, unknown>;

function values(text: string): Values {
  const doc = xml.parse(text) as Values;
  const abapGit = doc['abapGit'] as Values | undefined;
  const abap = (abapGit?.['asx:abap'] ?? doc['asx:abap']) as Values | undefined;
  return ((abap?.['asx:values'] as Values | undefined) ?? {}) as Values;
}

const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
const num = (v: unknown): number | undefined => {
  const s = str(v);
  if (s === undefined) return undefined;
  const n = Number.parseInt(s, 10);
  return Number.isNaN(n) ? undefined : n;
};
const list = (v: unknown): Values[] => (Array.isArray(v) ? (v as Values[]) : v ? [v as Values] : []);

export interface TableXml {
  name: string;
  description?: string;
  tableClass?: string;
  appendTo?: string;
  fields: FieldFact[];
}

/** Parses an abapGit TABL serialisation (DD02V + DD03P_TABLE). */
export function parseTabl(text: string): TableXml {
  const v = values(text);
  const head = (v['DD02V'] ?? {}) as Values;
  const rows = list((v['DD03P_TABLE'] as Values | undefined)?.['DD03P']);
  const fields: FieldFact[] = rows.map((r) => {
    const name = str(r['FIELDNAME']) ?? '';
    const isInclude = name.startsWith('.INCLUDE') || name.startsWith('.APPEND');
    const rollname = str(r['ROLLNAME']);
    return {
      name,
      key: str(r['KEYFLAG']) === 'X',
      ...(isInclude ? { include: str(r['PRECFIELD']) ?? rollname ?? '' } : {}),
      ...(!isInclude && rollname ? { rollname: rollname.toUpperCase() } : {}),
      ...(str(r['DATATYPE']) ? { datatype: str(r['DATATYPE'])!.toUpperCase() } : {}),
      ...(num(r['LENG']) !== undefined ? { length: num(r['LENG']) } : {}),
      ...(num(r['DECIMALS']) !== undefined ? { decimals: num(r['DECIMALS']) } : {}),
    };
  });
  const tableClass = str(head['TABCLASS']);
  return {
    name: (str(head['TABNAME']) ?? '').toUpperCase(),
    description: str(head['DDTEXT']),
    tableClass,
    // For an append structure, SQLTAB holds the standard table it extends.
    appendTo: tableClass === 'APPEND' ? str(head['SQLTAB'])?.toUpperCase() : undefined,
    fields,
  };
}

/** Parses an abapGit DTEL serialisation (DD04V). */
export function parseDtel(text: string): {
  description?: string;
  domain?: string;
  datatype?: string;
  length?: number;
  decimals?: number;
} {
  const d = (values(text)['DD04V'] ?? {}) as Values;
  return {
    description: str(d['DDTEXT']) ?? str(d['SCRTEXT_L']),
    domain: str(d['DOMNAME'])?.toUpperCase(),
    datatype: str(d['DATATYPE'])?.toUpperCase(),
    length: num(d['LENG']),
    decimals: num(d['DECIMALS']),
  };
}

/** Parses an abapGit DOMA serialisation (DD01V). */
export function parseDoma(text: string): {
  description?: string;
  datatype?: string;
  length?: number;
  decimals?: number;
} {
  const d = (values(text)['DD01V'] ?? {}) as Values;
  return {
    description: str(d['DDTEXT']),
    datatype: str(d['DATATYPE'])?.toUpperCase(),
    length: num(d['LENG']),
    decimals: num(d['DECIMALS']),
  };
}

/** Program/class/function group description from its XML, when present. */
export function parseDescription(text: string): string | undefined {
  const v = values(text);
  for (const key of ['TPOOL', 'VSEOCLASS', 'VSEOINTERF', 'AREAT', 'DD02V', 'DDLS']) {
    const node = v[key] as Values | undefined;
    if (!node) continue;
    if (key === 'TPOOL') {
      const item = list(node['item']).find((i) => str(i['ID']) === 'R');
      if (item) return str(item['ENTRY']);
      continue;
    }
    const d =
      str(node['DESCRIPT']) ?? str(node['DDTEXT']) ?? (typeof node === 'string' ? str(node) : undefined);
    if (d) return d;
  }
  return undefined;
}
