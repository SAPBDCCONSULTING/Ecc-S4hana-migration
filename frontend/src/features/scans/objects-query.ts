import type { SearchParams } from './findings-query';

export interface ObjectFilters {
  q?: string;
  type?: string;
  affected?: 'true' | 'false';
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

/** Reads filters from the URL, dropping values the API would reject and types the page does not list. */
export function parseObjectFilters(sp: SearchParams, types: readonly string[]): ObjectFilters {
  const type = first(sp.type)?.toUpperCase();
  const affected = first(sp.affected);
  return {
    q: first(sp.q)?.slice(0, 100),
    type: type && types.includes(type) ? type : undefined,
    affected: affected === 'true' || affected === 'false' ? affected : undefined,
  };
}

export function objectFiltersToParams(f: ObjectFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.q) p.set('q', f.q);
  if (f.type) p.set('type', f.type);
  if (f.affected) p.set('affected', f.affected);
  return p;
}
