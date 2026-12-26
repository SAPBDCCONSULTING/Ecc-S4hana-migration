import type { CustomObject, DictionaryLookup } from './facts';
import type { Hit } from './matchers';
import type { Rule } from './rule';

const isCustomName = (name: string) => /^[ZY]/i.test(name) || /^\/[^/]+\//.test(name);

/**
 * Rules generated from comparing the reference ECC dictionary with the reference S/4HANA dictionary.
 * They catch what can be computed (a table or field that no longer exists, a data element whose type changed)
 * without curated knowledge. Curated rules win when both hit the same target in the same object.
 */
export const DICTIONARY_RULES: Record<'table' | 'field' | 'dataElement', Rule> = {
  table: base({
    id: 'DICT-TABLE-001',
    title: 'Standard table not found in the target S/4HANA dictionary',
    description:
      'The object uses a standard table that exists in the source ECC dictionary but not as a table in the target S/4HANA dictionary. It may have been removed, or replaced by a compatibility view (then reads can still work while writes fail).',
    certainty: 'potential',
    severity: 'high',
    fix: {
      summary: 'Find the successor table or view for this table and adapt the access.',
      template: null,
      replacements: {},
    },
    effort: { baseHours: 2, perOccurrenceHours: 0.5 },
  }),
  field: base({
    id: 'DICT-FIELD-001',
    title: 'Standard table field not found in the target S/4HANA dictionary',
    description:
      'The object uses a field of a standard table that exists in ECC but not in the same table in the target S/4HANA dictionary.',
    certainty: 'potential',
    severity: 'medium',
    fix: { summary: 'Find where the field moved and adapt the access.', template: null, replacements: {} },
    effort: { baseHours: 1, perOccurrenceHours: 0.5 },
  }),
  dataElement: base({
    id: 'DICT-DTEL-001',
    title: 'Data element type changed in S/4HANA',
    description:
      'A field of this custom table uses an SAP data element whose type or length differs between ECC and the target S/4HANA release. Fields typed with the SAP data element adjust automatically; check code that relies on the old length.',
    certainty: 'none',
    severity: 'low',
    fix: {
      summary: 'No change to the table needed; review code that assumes the old length.',
      template: null,
      replacements: {},
    },
    effort: { baseHours: 0, perOccurrenceHours: 0 },
  }),
};

function base(
  r: Pick<Rule, 'id' | 'title' | 'description' | 'certainty' | 'severity' | 'fix' | 'effort'>,
): Rule {
  return {
    ...r,
    version: 1,
    area: 'DDIC',
    source: { type: 'dictionary', title: 'Comparison of reference ECC and S/4HANA dictionaries' },
    releases: { from: '1511' },
    status: 'active',
    matcher: { kind: 'custom', params: { handler: 'dictionary' } },
    overrides: [],
    tests: { positive: [], negative: [] },
    reviewed_by: null,
    reviewed_on: null,
  };
}

/** Evaluates the generated dictionary rules for one object. */
export function dictionaryHits(
  o: CustomObject,
  source: DictionaryLookup,
  target: DictionaryLookup,
): { rule: Rule; hits: Hit[] }[] {
  const tableHits: Hit[] = [];
  const fieldHits: Hit[] = [];
  const deHits: Hit[] = [];

  for (const r of o.references) {
    if (isCustomName(r.name)) continue;
    if (r.kind === 'table' || r.kind === 'cds' || (r.kind === 'field' && r.field)) {
      const inSource = source.hasTable(r.name);
      if (!inSource) continue; // unknown to the reference dictionary: stay silent rather than guess
      if (!target.hasTable(r.name)) {
        tableHits.push({
          file: r.file,
          line: r.line,
          snippet: r.snippet,
          target: r.name,
          access: r.access,
          comparison: {
            kind: 'table',
            name: r.name,
            source: { exists: true, fields: source.getTable(r.name)?.fields.length ?? 0 },
            target: { exists: false },
          },
        });
        continue;
      }
      if (r.field) {
        // Field lists can be incomplete (a table listed without field rows); no field data means unknown, not removed.
        const tgtFields = target.getTable(r.name)?.fields ?? [];
        const srcField = source.getTable(r.name)?.fields.find((f) => f.name === r.field);
        const tgtField = tgtFields.some((f) => f.name === r.field);
        if (srcField && tgtFields.length > 0 && !tgtField) {
          fieldHits.push({
            file: r.file,
            line: r.line,
            snippet: r.snippet,
            target: `${r.name}-${r.field}`,
            access: r.access,
            comparison: {
              kind: 'field',
              name: `${r.name}-${r.field}`,
              source: {
                exists: true,
                datatype: srcField.datatype,
                length: srcField.length,
                decimals: srcField.decimals,
                ...(srcField.rollname ? { rollname: srcField.rollname } : {}),
              },
              target: { exists: false, fields: tgtFields.length },
            },
          });
        }
      }
    }
  }

  if (o.type === 'TABL') {
    for (const f of o.fields ?? []) {
      if (!f.rollname || isCustomName(f.rollname)) continue;
      const a = source.getDataElement(f.rollname);
      const b = target.getDataElement(f.rollname);
      if (a && b && (a.datatype !== b.datatype || a.length !== b.length || a.decimals !== b.decimals)) {
        deHits.push({
          file: o.files[0] ?? o.name,
          line: 0,
          snippet: `${o.name}-${f.name} TYPE ${f.rollname}: ${a.datatype} ${a.length}${a.decimals ? `,${a.decimals}` : ''} → ${b.datatype} ${b.length}${b.decimals ? `,${b.decimals}` : ''}`,
          target: `${o.name}-${f.name}`,
          comparison: {
            kind: 'data-element',
            name: f.rollname,
            source: { exists: true, datatype: a.datatype, length: a.length, decimals: a.decimals },
            target: { exists: true, datatype: b.datatype, length: b.length, decimals: b.decimals },
          },
        });
      }
    }
  }

  return [
    { rule: DICTIONARY_RULES.table, hits: tableHits },
    { rule: DICTIONARY_RULES.field, hits: fieldHits },
    { rule: DICTIONARY_RULES.dataElement, hits: deHits },
  ].filter((x) => x.hits.length > 0);
}
