import * as abaplint from '@abaplint/core';
import type { Access, PatternFact, ReferenceFact } from '@migrax/rule-engine';

const { Expressions: E, Statements: S } = abaplint;

/** Built-in ABAP types: never references to dictionary objects. */
const BUILTIN = new Set([
  'C',
  'N',
  'I',
  'P',
  'F',
  'D',
  'T',
  'X',
  'STRING',
  'XSTRING',
  'INT1',
  'INT2',
  'INT4',
  'INT8',
  'DECFLOAT16',
  'DECFLOAT34',
  'ABAP_BOOL',
  'ANY',
  'DATA',
  'SIMPLE',
  'CLIKE',
  'CSEQUENCE',
  'XSEQUENCE',
  'NUMERIC',
  'OBJECT',
  'TABLE',
  'STANDARD',
  'SORTED',
  'HASHED',
  'INDEX',
  'REF',
  'LINE',
  'SY',
  'SYST',
  'UTCLONG',
  'DATN',
  'TIMN',
]);

/** Maps an SAP basis release ("702", "740", "750") to the abaplint syntax version. */
export function syntaxVersion(basisRelease?: string): abaplint.Version {
  const r = Number((basisRelease ?? '').replace(/\D/g, '').slice(0, 3));
  if (!r) return abaplint.Version.v758;
  if (r <= 700) return abaplint.Version.v700;
  if (r <= 731) return abaplint.Version.v702;
  if (r < 750) return abaplint.Version.v740sp08;
  const map: Record<number, abaplint.Version> = {
    750: abaplint.Version.v750,
    751: abaplint.Version.v751,
    752: abaplint.Version.v752,
    753: abaplint.Version.v753,
    754: abaplint.Version.v754,
    755: abaplint.Version.v755,
    756: abaplint.Version.v756,
    757: abaplint.Version.v757,
  };
  return map[r] ?? abaplint.Version.v758;
}

export interface SourceFacts {
  references: ReferenceFact[];
  patterns: PatternFact[];
  loc: number;
}

const snippetOf = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 300);
const unquote = (s: string) => s.replace(/^['`]|['`]$/g, '').toUpperCase();
/** Replaces the contents of '…', `…` and |…| literals with spaces, keeping positions and delimiters. */
const blankLiterals = (s: string) =>
  s.replace(
    /'(?:[^']|'')*'|`(?:[^`]|``)*`|\|(?:[^|\\]|\\.)*\|/g,
    (lit) => lit[0] + ' '.repeat(lit.length - 2) + lit[0],
  );

function parseFile(
  filename: string,
  source: string,
  version: abaplint.Version,
): readonly abaplint.Nodes.StatementNode[] {
  const reg = new abaplint.Registry(abaplint.Config.getDefault(version));
  reg.addFile(new abaplint.MemoryFile(filename, source));
  reg.parse();
  const obj = reg.getFirstObject() as abaplint.ABAPObject | undefined;
  const file = obj?.getABAPFiles?.()[0];
  return file ? file.getStatements() : [];
}

const isUnknown = (s: abaplint.Nodes.StatementNode) => s.get() instanceof abaplint.Unknown;

/**
 * Extracts references and statement patterns from one ABAP source file.
 * Parses with the system's syntax version; if that leaves unknown statements, retries with the newest
 * version and keeps whichever result understood more.
 */
export function analyseAbap(
  path: string,
  filename: string,
  source: string,
  version: abaplint.Version,
): SourceFacts {
  let statements = parseFile(filename, source, version);
  if (statements.some(isUnknown) && version !== abaplint.Version.v758) {
    const retry = parseFile(filename, source, abaplint.Version.v758);
    if (retry.filter(isUnknown).length < statements.filter(isUnknown).length) statements = retry;
  }

  const references: ReferenceFact[] = [];
  const patterns: PatternFact[] = [];
  const unsortedTables = new Set<string>();
  const ref = (
    kind: ReferenceFact['kind'],
    name: string,
    access: Access,
    line: number,
    snippet: string,
    field?: string,
  ) =>
    references.push({
      kind,
      name: name.toUpperCase(),
      access,
      file: path,
      line,
      snippet,
      ...(field ? { field: field.toUpperCase() } : {}),
    });
  const pattern = (
    kind: PatternFact['kind'],
    line: number,
    snippet: string,
    detail: Record<string, string> = {},
  ) => patterns.push({ kind, file: path, line, snippet, detail });

  for (const st of statements) {
    const kind = st.get();
    if (kind instanceof abaplint.Comment || kind instanceof abaplint.Empty) continue;
    const text = st.concatTokens();
    // Regex checks run on the statement with literal contents blanked, so text inside quotes ('MSEG~M', '(18)') is never code.
    const upper = blankLiterals(text).toUpperCase();
    const line = st.getStart().getRow();
    const snippet = snippetOf(text);

    if (isUnknown(st)) {
      pattern('unparsed', line, snippet);
      continue;
    }

    // Database tables
    const isWrite =
      kind instanceof S.UpdateDatabase ||
      kind instanceof S.ModifyDatabase ||
      kind instanceof S.InsertDatabase ||
      kind instanceof S.DeleteDatabase;
    const isRead = kind instanceof S.Select || kind instanceof S.SelectLoop || kind instanceof S.OpenCursor;
    if (isWrite || isRead) {
      const tables = st.findAllExpressions(E.DatabaseTable).map((e) => e.concatTokens());
      const aliases = new Map<string, string>();
      for (const m of upper.matchAll(/\b([A-Z0-9_/]+)\s+AS\s+([A-Z0-9_]+)/g)) aliases.set(m[2]!, m[1]!);
      for (const t of tables) {
        if (t.startsWith('(')) {
          pattern('dynamic-table', line, snippet, { table: t });
          continue;
        }
        ref('table', t, isWrite ? 'write' : 'read', line, snippet);
      }
      const staticTables = tables.filter((t) => !t.startsWith('('));
      if (isRead) {
        for (const m of upper.matchAll(/\b([A-Z0-9_]+)~([A-Z0-9_]+)/g)) {
          const table = aliases.get(m[1]!) ?? m[1]!;
          if (staticTables.some((t) => t.toUpperCase() === table))
            ref('field', table, 'read', line, snippet, m[2]);
        }
        if (staticTables.length === 1 && !upper.includes('~')) {
          const table = staticTables[0]!;
          const list =
            /^SELECT\s+(?:SINGLE\s+)?(?:DISTINCT\s+)?(.+?)\s+(?:FROM|INTO)\b/.exec(upper)?.[1] ?? '';
          const where = /\bWHERE\b(.+)$/.exec(upper)?.[1] ?? '';
          const names = new Set<string>();
          if (list.trim() !== '*')
            for (const w of list.split(/[\s,]+/))
              if (/^[A-Z][A-Z0-9_]*$/.test(w) && !['AS', 'COUNT', 'SUM', 'MAX', 'MIN', 'AVG'].includes(w))
                names.add(w);
          for (const m of where.matchAll(
            /\b([A-Z][A-Z0-9_]*)\s*(?:=|<>|<=|>=|<|>|\bEQ\b|\bNE\b|\bIN\b|\bLIKE\b|\bBETWEEN\b|\bIS\b)/g,
          ))
            names.add(m[1]!);
          for (const n of names) ref('field', table, 'read', line, snippet, n);
        }
        const ordered = /\bORDER\s+BY\b/.test(upper);
        if (/\bUP\s+TO\s+1\s+ROWS\b/.test(upper) && !ordered)
          pattern('select-single-row-no-order', line, snippet);
        const into = /\bINTO\s+(?:CORRESPONDING\s+FIELDS\s+OF\s+)?TABLE\s+(?:@?DATA\()?@?([A-Z0-9_]+)/.exec(
          upper,
        );
        if (into && !ordered) unsortedTables.add(into[1]!);
      } else {
        const m =
          /^(UPDATE|MODIFY|INSERT|DELETE)\s+(?:FROM\s+)?[A-Z0-9_/]+\s+SET\s+(.+?)(?:\s+WHERE\b|$)/.exec(
            upper,
          );
        if (m && staticTables.length === 1) {
          for (const f of m[2]!.matchAll(/\b([A-Z][A-Z0-9_]*)\s*=/g))
            ref('field', staticTables[0]!, 'write', line, snippet, f[1]);
        }
      }
    }

    if (kind instanceof S.Sort) {
      const m = /^SORT\s+([A-Z0-9_]+)/.exec(upper);
      if (m) unsortedTables.delete(m[1]!);
    }
    if (kind instanceof S.ReadTable && /\bBINARY\s+SEARCH\b/.test(upper)) {
      const m = /^READ\s+TABLE\s+([A-Z0-9_]+)/.exec(upper);
      if (m && unsortedTables.has(m[1]!)) pattern('binary-search-unsorted', line, snippet, { table: m[1]! });
    }

    if (kind instanceof S.CallTransaction) {
      const c = st.findFirstExpression(E.Constant)?.concatTokens();
      if (c) ref('transaction', unquote(c), 'call', line, snippet);
    }
    if (kind instanceof S.CallFunction) {
      const c = st.findFirstExpression(E.Constant)?.concatTokens();
      if (c) ref('function', unquote(c), 'call', line, snippet);
    }
    if (kind instanceof S.Submit) {
      const m = /^SUBMIT\s+([A-Z0-9_/]+)/.exec(upper);
      if (m && !m[1]!.startsWith('(')) ref('include', m[1]!, 'call', line, snippet);
    }
    if (kind instanceof S.Include) {
      const m = /^INCLUDE\s+([A-Z0-9_/]+)/.exec(upper);
      if (m && m[1] !== 'TYPE' && m[1] !== 'STRUCTURE') ref('include', m[1]!, 'call', line, snippet);
    }
    if (kind instanceof S.ExecSQL) pattern('native-sql', line, snippet);
    if (upper.includes('%_HINTS')) pattern('db-hint', line, snippet);

    // Types: TYPE matnr / TYPE mara-matnr / TYPE STANDARD TABLE OF vbuk / TYPE REF TO zcl_x
    for (const t of st.findAllExpressions(E.TypeName)) {
      const name = t.concatTokens().toUpperCase();
      const [base, field] = name.split('-');
      if (!base || BUILTIN.has(base) || base.includes('=>')) continue;
      ref('type', base, 'type', line, snippet, field);
    }
    for (const m of upper.matchAll(/\b([ZY][A-Z0-9_]*|\/[A-Z0-9_]+\/[A-Z0-9_]+)=>/g))
      ref('class', m[1]!, 'call', line, snippet);
    for (const m of upper.matchAll(/\bNEW\s+([ZY][A-Z0-9_]*)\s*\(/g))
      ref('class', m[1]!, 'call', line, snippet);

    // Character declarations with explicit length: DATA lv TYPE c LENGTH 18 / DATA lv(18) TYPE c
    const isDeclaration =
      kind instanceof S.Data ||
      kind instanceof S.Type ||
      kind instanceof S.Static ||
      kind instanceof S.Constant ||
      kind instanceof S.Parameter ||
      kind instanceof S.ClassData;
    if (isDeclaration) {
      const variable = st.findFirstExpression(E.DefinitionName)?.concatTokens().toUpperCase() ?? '';
      const len =
        /\bTYPE\s+C\s+LENGTH\s+(\d+)/.exec(upper)?.[1] ??
        new RegExp(
          `\\b${variable.replace(/[^A-Z0-9_]/g, '')}\\((\\d+)\\)\\s*(?:TYPE\\s+C\\b|VALUE\\b|\\.|$)`,
        ).exec(upper)?.[1];
      if (variable && len) pattern('char-declaration', line, snippet, { variable, length: len });
    }

    // Offset/length access: lv_matnr+0(18), lv_matnr(18)
    if (!isDeclaration) {
      for (const m of upper.matchAll(/([A-Z_][A-Z0-9_\-~>]*)(\+\d+)?\((\d+)\)/g)) {
        const before = upper.slice(0, m.index);
        if (/\b(?:LENGTH|CALL|METHOD)\s*$/.test(before) || /[A-Z0-9_]\($/.test(before)) continue;
        if (/^(?:SY-|MODULE|SET|PERFORM)/.test(m[1]!)) continue;
        pattern('offset-length', line, snippet, {
          variable: m[1]!,
          offset: (m[2] ?? '+0').slice(1),
          length: m[3]!,
        });
      }
    }
  }

  const loc = source
    .split('\n')
    .filter(
      (l) => l.trim() !== '' && !l.trimStart().startsWith('*') && !l.trimStart().startsWith('"'),
    ).length;
  return { references, patterns, loc };
}

/** Extracts references and patterns from a CDS data definition. */
export function analyseCds(path: string, filename: string, source: string): SourceFacts {
  const references: ReferenceFact[] = [];
  const patterns: PatternFact[] = [];
  const lineAt = (index: number) => source.slice(0, index).split('\n').length;
  const lines = source.split('\n');
  const snippetAt = (line: number) => snippetOf(lines[line - 1] ?? '');

  const reg = new abaplint.Registry(abaplint.Config.getDefault(abaplint.Version.v758));
  reg.addFile(new abaplint.MemoryFile(filename, source));
  reg.parse();
  const ddls = reg.getFirstObject() as abaplint.Objects.DataDefinition | undefined;
  let sources: { name: string }[];
  try {
    sources = ddls?.listSources?.() ?? [];
  } catch {
    sources = [];
  }
  if (sources.length === 0) {
    for (const m of source.matchAll(/\b(?:from|join)\s+([A-Za-z0-9_/]+)/gi)) sources.push({ name: m[1]! });
  }
  for (const s of sources) {
    const idx = source.search(new RegExp(`\\b${s.name.replace(/[/]/g, '\\/')}\\b`, 'i'));
    const line = idx >= 0 ? lineAt(idx) : 1;
    references.push({
      kind: 'cds',
      name: s.name.toUpperCase(),
      access: 'read',
      file: path,
      line,
      snippet: snippetAt(line),
    });
  }
  for (const m of source.matchAll(/association\s*(?:\[[^\]]*\])?\s*to\s+([A-Za-z0-9_/]+)/gi)) {
    const line = lineAt(m.index ?? 0);
    references.push({
      kind: 'cds',
      name: m[1]!.toUpperCase(),
      access: 'read',
      file: path,
      line,
      snippet: snippetAt(line),
    });
  }
  for (const m of source.matchAll(/cast\s*\(\s*([\w.~]+)\s+as\s+abap\.char\s*\(\s*(\d+)\s*\)/gi)) {
    const line = lineAt(m.index ?? 0);
    const field = m[1]!.split(/[.~]/).pop()!.toUpperCase();
    patterns.push({
      kind: 'cds-cast',
      file: path,
      line,
      snippet: snippetAt(line),
      detail: { variable: field, length: m[2]! },
    });
  }
  const loc = lines.filter((l) => l.trim() !== '' && !l.trim().startsWith('//')).length;
  return { references, patterns, loc };
}
