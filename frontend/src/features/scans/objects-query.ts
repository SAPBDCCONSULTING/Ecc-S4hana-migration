import { OBJECT_TYPE_LABEL } from '@/lib/format';
import type { SearchParams } from './findings-query';

export interface ObjectFilters {
  q?: string;
  type?: string;
  affected?: 'true' | 'false';
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

/** Reads filters from the URL, dropping values the API would reject. */
export function parseObjectFilters(sp: SearchParams): ObjectFilters {
  const type = first(sp.type)?.toUpperCase();
  const affected = first(sp.affected);
  return {
    q: first(sp.q)?.slice(0, 100),
    type: type && type in OBJECT_TYPE_LABEL ? type : undefined,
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
