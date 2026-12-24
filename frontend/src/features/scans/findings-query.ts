import { CERTAINTIES, DISPOSITIONS, FINDING_SORTS, SEVERITIES } from '@migrax/contracts';

export type SearchParams = Record<string, string | string[] | undefined>;

/** Filters the findings list understands, as they appear in the page URL and the API query. */
export interface FindingFilters {
  severity: string[];
  certainty: string[];
  disposition: string[];
  area?: string;
  ruleId?: string;
  package?: string;
  objectType?: string;
  q?: string;
  includeInfo: boolean;
  sort: (typeof FINDING_SORTS)[number];
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const text = (v: string | string[] | undefined, max: number) => {
  const s = first(v)?.trim();
  return s ? s.slice(0, max) : undefined;
};
const list = (v: string | string[] | undefined, allowed: readonly string[]) => [
  ...new Set((first(v) ?? '').split(',').filter((x) => allowed.includes(x))),
];

/**
 * Reads filters from the page URL. Unknown or malformed values are dropped rather than sent on, so a
 * hand-edited or outdated link still opens the page instead of an error.
 */
export function parseFindingFilters(sp: SearchParams): FindingFilters {
  const sort = first(sp.sort);
  return {
    severity: list(sp.severity, SEVERITIES),
    certainty: list(sp.certainty, CERTAINTIES),
    disposition: list(sp.disposition, DISPOSITIONS),
    area: text(sp.area, 60),
    ruleId: text(sp.ruleId, 40),
    package: text(sp.package, 60),
    objectType: text(sp.objectType, 10),
    q: text(sp.q, 100),
    includeInfo: first(sp.includeInfo) === 'true',
    sort: FINDING_SORTS.includes(sort as FindingFilters['sort']) ? (sort as FindingFilters['sort']) : 'score',
  };
}

/** Serialises filters for the URL and the API; defaults are left out to keep links short. */
export function findingFiltersToParams(f: FindingFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.severity.length) p.set('severity', f.severity.join(','));
  if (f.certainty.length) p.set('certainty', f.certainty.join(','));
  if (f.disposition.length) p.set('disposition', f.disposition.join(','));
  for (const key of ['area', 'ruleId', 'package', 'objectType', 'q'] as const) {
    const v = f[key];
    if (v) p.set(key, v);
  }
  if (f.includeInfo) p.set('includeInfo', 'true');
  if (f.sort !== 'score') p.set('sort', f.sort);
  return p;
}

export const hasActiveFilters = (f: FindingFilters) =>
  f.severity.length > 0 ||
  f.certainty.length > 0 ||
  f.disposition.length > 0 ||
  Boolean(f.area || f.ruleId || f.package || f.objectType || f.q) ||
  f.includeInfo;

/** Removes every filter but keeps the sort order. */
export const clearedFilters = (f: FindingFilters): FindingFilters => ({
  severity: [],
  certainty: [],
  disposition: [],
  includeInfo: false,
  sort: f.sort,
});
