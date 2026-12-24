/**
 * Facts: the normalised description of a customer export. The parser produces them; rules only ever read them.
 * Everything here is plain data (JSON-serialisable), so facts can be stored, cached and compared between scans.
 */

export type ObjectType =
  | 'PROG'
  | 'CLAS'
  | 'INTF'
  | 'FUGR'
  | 'TABL'
  | 'DTEL'
  | 'DOMA'
  | 'DDLS'
  | 'VIEW'
  | 'TTYP'
  | 'ENHO'
  | 'TRAN'
  | 'OTHER';

export type Access = 'read' | 'write' | 'type' | 'call';

/** Something an object uses: a table, a field, a type, a function module, a transaction, another object. */
export interface ReferenceFact {
  kind: 'table' | 'field' | 'type' | 'function' | 'transaction' | 'class' | 'include' | 'cds';
  /** Upper-case target name, e.g. VBUK, MATNR, BAPI_SALESORDER_GETLIST, XD01. */
  name: string;
  /** For kind=field (or a typed reference like MARA-MATNR): the field name. */
  field?: string;
  access: Access;
  file: string;
  line: number;
  /** The statement text (trimmed, max 300 chars), used as evidence and for fingerprints. */
  snippet: string;
}

export type PatternKind =
  | 'offset-length' // var+off(len) or var(len)
  | 'char-declaration' // TYPE c LENGTH n / c(n)
  | 'dynamic-table' // FROM (lv_tab), UPDATE (lv_tab)
  | 'native-sql' // EXEC SQL
  | 'db-hint' // %_HINTS
  | 'select-single-row-no-order' // SELECT ... UP TO 1 ROWS without ORDER BY
  | 'binary-search-unsorted' // READ TABLE ... BINARY SEARCH on a table filled by SELECT without ORDER BY/SORT
  | 'cds-cast' // CDS cast( ... as abap.char(n) )
  | 'unparsed'; // statement the parser could not understand

export interface PatternFact {
  kind: PatternKind;
  file: string;
  line: number;
  snippet: string;
  /** Pattern-specific values, e.g. { length: '18', variable: 'LV_MATNR' }. */
  detail: Record<string, string>;
}

/** A field of a custom table/structure, or of a customer append on a standard table. */
export interface FieldFact {
  name: string;
  key: boolean;
  /** Data element (DD03P-ROLLNAME); empty when the field is typed directly with a built-in type. */
  rollname?: string;
  datatype?: string;
  length?: number;
  decimals?: number;
  /** For .INCLUDE / .APPEND rows: the included structure. */
  include?: string;
}

export interface CustomObject {
  /** Stable key `${type}:${name}`. */
  key: string;
  type: ObjectType;
  name: string;
  package: string;
  description?: string;
  /** Lines of ABAP/CDS source (0 for pure dictionary objects). */
  loc: number;
  files: string[];
  /** Other names this object answers to, e.g. the function modules of a function group. */
  provides?: string[];
  references: ReferenceFact[];
  patterns: PatternFact[];
  /** TABL: fields; DTEL/DOMA: not used. */
  fields?: FieldFact[];
  /** TABL only. */
  tableClass?: 'TRANSP' | 'INTTAB' | 'APPEND' | 'CLUSTER' | 'POOL' | 'VIEW' | string;
  /** TABL with tableClass APPEND: the standard table it extends. */
  appendTo?: string;
  /** DTEL/DOMA: own type definition. */
  typeInfo?: { domain?: string; datatype?: string; length?: number; decimals?: number };
  /** Source could not be read (e.g. encrypted) or failed to parse entirely. */
  unreadable?: boolean;
}

export interface SystemInfo {
  sid?: string;
  release?: string;
  /** ABAP basis release, e.g. "702", "740", "750". Drives the parser's syntax version. */
  basisRelease?: string;
  unicode?: boolean;
  database?: string;
}

export interface UsageInfo {
  runs: number;
  lastRun?: string;
}

/** Read-only lookups into the reference SAP dictionaries (standard objects only). */
export interface DictionaryLookup {
  hasTable(name: string): boolean;
  getTable(name: string): DictionaryTable | undefined;
  getDataElement(name: string): DictionaryType | undefined;
}

export interface DictionaryType {
  datatype: string;
  length: number;
  decimals: number;
  domain?: string;
}

export interface DictionaryTable {
  name: string;
  fields: {
    name: string;
    key: boolean;
    rollname?: string;
    datatype: string;
    length: number;
    decimals: number;
  }[];
}

export interface ScanInput {
  system: SystemInfo;
  objects: CustomObject[];
  /** Keyed by object key; absent when the export carries no usage data. */
  usage?: Record<string, UsageInfo>;
  /** Reference dictionaries; optional, the dictionary matcher is skipped without them. */
  dictionary?: { source: DictionaryLookup; target: DictionaryLookup };
}
