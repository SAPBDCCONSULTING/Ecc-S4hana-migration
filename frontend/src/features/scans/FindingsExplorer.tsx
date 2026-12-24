'use client';

import type { FindingFacets, FindingPage } from '@migrax/contracts';
import { usePathname, useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { FindingFilterBar } from './FindingFilterBar';
import { FindingsResults } from './FindingsResults';
import {
  clearedFilters,
  findingFiltersToParams,
  hasActiveFilters,
  type FindingFilters,
} from './findings-query';

/**
 * Filters live in the URL, so a filtered list can be bookmarked and shared. Changing a filter replaces the URL;
 * the server renders the first page again and the old results stay visible (dimmed) until it arrives.
 */
export function FindingsExplorer({
  scanId,
  filters,
  facets,
  initial,
}: {
  scanId: string;
  filters: FindingFilters;
  facets: FindingFacets;
  initial: FindingPage;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const query = findingFiltersToParams(filters).toString();

  function apply(next: FindingFilters) {
    const qs = findingFiltersToParams(next).toString();
    if (qs === query) return;
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  }

  return (
    <>
      <FindingFilterBar filters={filters} facets={facets} onChange={apply} />
      <FindingsResults
        key={query}
        scanId={scanId}
        query={query}
        initial={initial}
        pending={pending}
        filtered={hasActiveFilters(filters)}
        onClear={() => apply(clearedFilters(filters))}
      />
    </>
  );
}
