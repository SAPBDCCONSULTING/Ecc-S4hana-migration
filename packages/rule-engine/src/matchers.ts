import type { DictionaryComparison } from './finding';
import type { Access, CustomObject, ScanInput } from './facts';
import type { Certainty, Matcher, Rule, Severity } from './rule';

/** One raw match of a rule in an object, before merging and scoring. */
export interface Hit {
  file: string;
  line: number;
  snippet: string;
  target: string;
  access?: Access;
  certainty?: Certainty;
  severity?: Severity;
  comparison?: DictionaryComparison;
}

export interface MatchContext {
  input: ScanInput;
  /** Custom objects by upper-case name (any type), for resolving custom data elements and dependencies. */
  objectsByName: Map<string, CustomObject[]>;
}

export type CustomHandler = (rule: Rule, object: CustomObject, ctx: MatchContext) => Hit[];

const isCustomName = (name: string) => /^[ZY]/i.test(name) || /^\/[^/]+\//.test(name);

function regex(pattern: string): RegExp {
  return new RegExp(pattern, 'i');
}

function tableReference(m: Extract<Matcher, { kind: 'table-reference' }>, o: CustomObject): Hit[] {
  const tables = new Set(m.params.tables);
  const fields = m.params.fields ? new Set(m.params.fields) : null;
  const access = m.params.access ? new Set(m.params.access) : null;
  return o.references
    .filter(
      (r) =>
        (r.kind === 'table' || r.kind === 'field' || r.kind === 'type' || r.kind === 'cds') &&
        tables.has(r.name),
    )
    .filter((r) => !fields || (r.field !== undefined && fields.has(r.field)))
    .filter((r) => !access || access.has(r.access))
    .map((r) => ({
      file: r.file,
      line: r.line,
      snippet: r.snippet,
      target: r.field ? `${r.name}-${r.field}` : r.name,
      access: r.access,
    }));
}

function callReference(m: Extract<Matcher, { kind: 'call-reference' }>, o: CustomObject): Hit[] {
  const names = new Set(m.params.names);
  return o.references
    .filter((r) => r.kind === m.params.callKind && names.has(r.name))
    .map((r) => ({ file: r.file, line: r.line, snippet: r.snippet, target: r.name, access: r.access }));
}

function fieldType(m: Extract<Matcher, { kind: 'field-type' }>, o: CustomObject, ctx: MatchContext): Hit[] {
  const p = m.params;
  const name = regex(p.namePattern);
  const sapDes = new Set(p.sapDataElements);
  const datatypes = new Set(p.datatypes);
  const customType = (rollname: string) =>
    ctx.objectsByName.get(rollname)?.find((x) => x.type === 'DTEL' || x.type === 'DOMA')?.typeInfo;

  if (p.target === 'table-field') {
    if (o.type !== 'TABL' || !o.fields) return [];
    const hits: Hit[] = [];
    for (const f of o.fields) {
      if (f.include) continue;
      const file = o.files[0] ?? `${o.name.toLowerCase()}.tabl.xml`;
      const snippet = `${o.name}-${f.name} ${f.rollname ? `TYPE ${f.rollname}` : `${f.datatype ?? '?'} ${f.length ?? '?'}`}`;
      const base = { file, line: 0, snippet, target: `${o.name}-${f.name}` };
      if (f.rollname && sapDes.has(f.rollname.toUpperCase())) {
        hits.push({ ...base, certainty: 'none', severity: 'low' });
      } else if (
        !f.rollname &&
        name.test(f.name) &&
        f.datatype &&
        datatypes.has(f.datatype) &&
        f.length === p.oldLength
      ) {
        hits.push(base);
      } else if (f.rollname && p.includeCustomDataElements && isCustomName(f.rollname)) {
        const t = customType(f.rollname.toUpperCase());
        if (
          t &&
          t.length === p.oldLength &&
          (!t.datatype || datatypes.has(t.datatype)) &&
          (name.test(f.name) || name.test(f.rollname))
        ) {
          hits.push({ ...base, target: `${o.name}-${f.name} (${f.rollname})` });
        }
      }
    }
    return hits;
  }

  if (p.target === 'data-element') {
    if ((o.type !== 'DTEL' && o.type !== 'DOMA') || !o.typeInfo) return [];
    const t = o.typeInfo;
    const own = t.length === p.oldLength && (!t.datatype || datatypes.has(t.datatype));
    if (own && (name.test(o.name) || (t.domain && name.test(t.domain)))) {
      return [
        {
          file: o.files[0] ?? o.name,
          line: 0,
          snippet: `${o.name}: ${t.datatype ?? ''} ${t.length ?? ''}`.trim(),
          target: o.name,
        },
      ];
    }
    return [];
  }

  // variable declarations
  return o.patterns
    .filter((x) => x.kind === 'char-declaration' && x.detail.length === String(p.oldLength))
    .filter((x) => name.test(x.detail.variable ?? ''))
    .map((x) => ({ file: x.file, line: x.line, snippet: x.snippet, target: x.detail.variable ?? x.snippet }));
}

function statementPattern(m: Extract<Matcher, { kind: 'statement-pattern' }>, o: CustomObject): Hit[] {
  const text = m.params.textPattern ? regex(m.params.textPattern) : null;
  const lengths = m.params.lengths ? new Set(m.params.lengths) : null;
  return o.patterns
    .filter((x) => x.kind === m.params.pattern)
    .filter((x) => !lengths || (x.detail.length !== undefined && lengths.has(x.detail.length)))
    .filter((x) => !text || text.test(x.snippet))
    .map((x) => ({
      file: x.file,
      line: x.line,
      snippet: x.snippet,
      target: x.detail.variable ?? x.detail.table ?? x.kind,
    }));
}

function structure(m: Extract<Matcher, { kind: 'structure' }>, o: CustomObject): Hit[] {
  const on = new Set(m.params.appendOn);
  if (o.type !== 'TABL' || !o.appendTo || !on.has(o.appendTo.toUpperCase())) return [];
  const fields = (o.fields ?? []).filter((f) => !f.include).map((f) => f.name);
  return [
    {
      file: o.files[0] ?? o.name,
      line: 0,
      snippet: `APPEND ${o.name} ON ${o.appendTo}: ${fields.join(', ')}`,
      target: o.appendTo.toUpperCase(),
    },
  ];
}

function fallback(m: Extract<Matcher, { kind: 'fallback' }>, o: CustomObject): Hit[] {
  if (m.params.check === 'unreadable') {
    return o.unreadable
      ? [{ file: o.files[0] ?? o.name, line: 0, snippet: 'Source could not be read', target: o.name }]
      : [];
  }
  return o.patterns
    .filter((x) => x.kind === 'unparsed')
    .map((x) => ({ file: x.file, line: x.line, snippet: x.snippet, target: 'unparsed statement' }));
}

/** Runs one rule against one object. System rules are evaluated separately (see engine pre-checks). */
export function runMatcher(
  rule: Rule,
  object: CustomObject,
  ctx: MatchContext,
  custom: Map<string, CustomHandler>,
): Hit[] {
  const m = rule.matcher;
  switch (m.kind) {
    case 'table-reference':
      return tableReference(m, object);
    case 'call-reference':
      return callReference(m, object);
    case 'field-type':
      return fieldType(m, object, ctx);
    case 'statement-pattern':
      return statementPattern(m, object);
    case 'structure':
      return structure(m, object);
    case 'fallback':
      return fallback(m, object);
    case 'custom': {
      const handler = custom.get(m.params.handler);
      if (!handler) throw new Error(`Rule ${rule.id}: no custom handler "${m.params.handler}" registered`);
      return handler(rule, object, ctx);
    }
    case 'system':
      return [];
  }
}

/**
 * Index keys an object offers. A rule is evaluated against an object only when one of the rule's trigger keys is
 * among them, so the cost grows with matches, not with rules × objects.
 */
export function objectKeys(o: CustomObject): Set<string> {
  const keys = new Set<string>([`type:${o.type}`, 'always']);
  for (const r of o.references)
    keys.add(`${r.kind === 'field' || r.kind === 'type' || r.kind === 'cds' ? 'table' : r.kind}:${r.name}`);
  for (const p of o.patterns) keys.add(`pattern:${p.kind}`);
  if (o.appendTo) keys.add(`append:${o.appendTo.toUpperCase()}`);
  if (o.unreadable) keys.add('unreadable');
  return keys;
}

export function ruleTriggers(rule: Rule): string[] {
  const m = rule.matcher;
  switch (m.kind) {
    case 'table-reference':
      return m.params.tables.map((t) => `table:${t}`);
    case 'call-reference':
      return m.params.names.map((n) => `${m.params.callKind}:${n}`);
    case 'field-type':
      return m.params.target === 'table-field'
        ? ['type:TABL']
        : m.params.target === 'data-element'
          ? ['type:DTEL', 'type:DOMA']
          : ['pattern:char-declaration'];
    case 'statement-pattern':
      return [`pattern:${m.params.pattern}`];
    case 'structure':
      return m.params.appendOn.map((t) => `append:${t}`);
    case 'fallback':
      return m.params.check === 'unreadable' ? ['unreadable'] : ['pattern:unparsed'];
    case 'custom':
      return ['always'];
    case 'system':
      return [];
  }
}
