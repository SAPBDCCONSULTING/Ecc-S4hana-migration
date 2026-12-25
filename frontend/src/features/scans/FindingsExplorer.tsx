'use client';

import type { FindingFacets, FindingPage } from '@migrax/contracts';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useTransition } from 'react';
import { FindingFilterBar } from './FindingFilterBar';
import { FindingsResults, type WorkflowEditing } from './FindingsResults';
import {
  clearedFilters,
  type FindingFilters,
  type FindingsView,
  hasActiveFilters,
  reportHref,
  viewHref,
} from './findings-query';
import styles from './FindingsExplorer.module.css';

/**
 * Filters and the view live in the URL, so a filtered list or board can be bookmarked and shared. Changing a
 * filter replaces the URL; the server renders again and the old results stay visible (dimmed) until it arrives.
 */
export function FindingsExplorer({
  scanId,
  filters,
  facets,
  initial,
  view,
  board,
  editing,
}: {
  scanId: string;
  filters: FindingFilters;
  facets: FindingFacets;
  initial: FindingPage;
  view: FindingsView;
  /** The server-rendered board, when view is "board". */
  board?: ReactNode;
  editing?: WorkflowEditing;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const current = viewHref(pathname, view, filters);

  function apply(next: FindingFilters) {
    const href = viewHref(pathname, view, next);
    if (href === current) return;
    startTransition(() => router.replace(href, { scroll: false }));
  }

  return (
    <>
      <div className={styles.toolbar}>
        <nav className={styles.views} aria-label="Findings view">
          {(['list', 'board'] as const).map((v) => (
            <Link
              key={v}
              href={viewHref(pathname, v, filters)}
              aria-current={v === view ? 'page' : undefined}
              scroll={false}
            >
              {v === 'list' ? 'List' : 'Board'}
            </Link>
          ))}
        </nav>
        <div className={styles.exports}>
          <span>{hasActiveFilters(filters) ? 'Export these findings:' : 'Export:'}</span>
          <a href={reportHref(scanId, 'xlsx', filters)} download>
            Excel
          </a>
          <a href={reportHref(scanId, 'csv', filters)} download>
            CSV
          </a>
          <Link href={`/scans/${scanId}/report`}>Printable report</Link>
        </div>
      </div>
      <FindingFilterBar filters={filters} facets={facets} view={view} onChange={apply} />
      {view === 'board' ? (
        <div className={pending ? styles.pending : undefined} aria-busy={pending || undefined}>
          {board}
        </div>
      ) : (
        <FindingsResults
          key={current}
          scanId={scanId}
          query={current.split('?')[1] ?? ''}
          initial={initial}
          pending={pending}
          filtered={hasActiveFilters(filters)}
          onClear={() => apply(clearedFilters(filters))}
          editing={editing}
        />
      )}
    </>
  );
}
