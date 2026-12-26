import { CERTAINTIES, DISPOSITIONS, FINDING_SORTS, FINDING_STATUSES, SEVERITIES } from '@migrax/contracts';
import { isUuid } from '@/lib/ids';

export type SearchParams = Record<string, string | string[] | undefined>;

/** Filters the findings list understands, as they appear in the page URL and the API query. */
export interface FindingFilters {
  severity: string[];
  certainty: string[];
  disposition: string[];
  /** Workflow statuses (any of). */
  status: string[];
  /** "me", "none" or a user id. */
  assignee?: string;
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

function parseAssignee(v: string | undefined): string | undefined {
  if (!v) return undefined;
  return v === 'me' || v === 'none' || isUuid(v) ? v : undefined;
}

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
    status: list(sp.status, FINDING_STATUSES),
    assignee: parseAssignee(first(sp.assignee)),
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
  if (f.status.length) p.set('status', f.status.join(','));
  if (f.assignee) p.set('assignee', f.assignee);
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
  f.status.length > 0 ||
  Boolean(f.assignee) ||
  Boolean(f.area || f.ruleId || f.package || f.objectType || f.q) ||
  f.includeInfo;

/** Removes every filter but keeps the sort order. */
export const clearedFilters = (f: FindingFilters): FindingFilters => ({
  severity: [],
  certainty: [],
  disposition: [],
  status: [],
  includeInfo: false,
  sort: f.sort,
});

export type FindingsView = 'list' | 'board';
export const parseView = (sp: SearchParams): FindingsView => (first(sp.view) === 'board' ? 'board' : 'list');

/** Page URL query for a view and its filters (the board ignores the status filter: its columns are statuses). */
export function viewHref(path: string, view: FindingsView, f: FindingFilters): string {
  const p = findingFiltersToParams(view === 'board' ? { ...f, status: [] } : f);
  if (view === 'board') p.set('view', 'board');
  const qs = p.toString();
  return qs ? `${path}?${qs}` : path;
}

/** Download link for a CSV or Excel report of the findings these filters select. */
export function reportHref(scanId: string, format: 'csv' | 'xlsx', f: FindingFilters): string {
  const p = findingFiltersToParams(f);
  p.delete('sort');
  p.set('format', format);
  return `/api/v1/scans/${scanId}/report?${p}`;
}
