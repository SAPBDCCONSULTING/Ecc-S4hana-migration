'use client';

import type { ObjectPage, ScanObject } from '@migrax/contracts';
import { createColumnHelper } from '@tanstack/react-table';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Button } from '@/components/ui/Button';
import { type CoreFeatures, DataTable } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { SeverityLabel } from '@/components/ui/SeverityLabel';
import { useCursorPages } from '@/hooks/useCursorPages';
import { apiGetClient } from '@/lib/api-client';
import { formatNumber, OBJECT_TYPE_LABEL } from '@/lib/format';
import cells from './cells.module.css';
import bar from './FindingFilterBar.module.css';
import { LoadMore } from './LoadMore';
import { OBJECT_SECTIONS, type ObjectSection, sectionTypes } from './object-sections';
import { type ObjectFilters, objectFiltersToParams } from './objects-query';
import styles from './ResultsPanel.module.css';

const PAGE_SIZE = 50;

const helper = createColumnHelper<CoreFeatures, ScanObject>();
const columns = helper.columns([
  helper.accessor('name', {
    header: 'Object',
    cell: (c) => {
      const o = c.row.original;
      return (
        <div className={cells.stack}>
          <Link href={`/objects/${o.id}`} className={cells.mono}>
            {o.name}
          </Link>
          {o.description && <small>{o.description}</small>}
          {o.unreadable && <small>Source could not be read</small>}
        </div>
      );
    },
  }),
  helper.accessor('type', {
    header: 'Type',
    cell: (c) => <span className={cells.nowrap}>{OBJECT_TYPE_LABEL[c.getValue()] ?? c.getValue()}</span>,
  }),
  helper.accessor('package', {
    header: 'Package',
    cell: (c) => <span className={cells.mono}>{c.getValue() || '—'}</span>,
  }),
  helper.accessor('findingCount', {
    header: 'Findings',
    cell: (c) => {
      const o = c.row.original;
      if (o.findingCount === 0) return <span className={cells.muted}>None</span>;
      return (
        <span className={cells.nowrap}>
          {formatNumber(o.findingCount)}
          {o.maxSeverity && (
            <>
              {' · '}
              <SeverityLabel severity={o.maxSeverity} />
            </>
          )}
        </span>
      );
    },
  }),
  helper.accessor('runs', {
    header: 'Runs',
    cell: (c) => {
      const runs = c.getValue();
      if (runs === null) return <span className={cells.muted}>Unknown</span>;
      return runs === 0 ? 'Never' : formatNumber(runs);
    },
    meta: { numeric: true },
  }),
  helper.accessor('dependentsTotal', {
    header: () => <span title="Objects that use this one, directly or indirectly">Used by</span>,
    cell: (c) => formatNumber(c.getValue()),
    meta: { numeric: true },
  }),
  helper.accessor('loc', {
    header: 'Lines',
    cell: (c) => (c.getValue() ? formatNumber(c.getValue()) : '—'),
    meta: { numeric: true },
  }),
]);

/** The objects of one section (data model, or code and CDS) in a scan's export, including those that need no work. */
export function ObjectsExplorer({
  scanId,
  section,
  filters,
  initial,
}: {
  scanId: string;
  section: ObjectSection;
  filters: ObjectFilters;
  initial: ObjectPage;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const query = objectFiltersToParams(filters).toString();
  const [text, setText] = useState(filters.q ?? '');
  const pushed = useRef(filters.q ?? '');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const q = filters.q ?? '';
    if (q !== pushed.current) {
      pushed.current = q;
      setText(q);
    }
  }, [filters.q]);
  useEffect(() => () => clearTimeout(timer.current), []);

  function apply(next: ObjectFilters) {
    const qs = objectFiltersToParams(next).toString();
    if (qs === query) return;
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  }
  function search(value: string, now = false) {
    setText(value);
    clearTimeout(timer.current);
    const run = () => {
      const q = value.trim().slice(0, 100);
      pushed.current = q;
      apply({ ...filters, q: q || undefined });
    };
    if (now) run();
    else timer.current = setTimeout(run, 350);
  }

  function clearAll() {
    clearTimeout(timer.current);
    pushed.current = '';
    setText('');
    apply({});
  }

  const filtered = query !== '';
  return (
    <>
      <div className={bar.bar} role="search" aria-label="Filter objects">
        <div className={bar.row}>
          <label className={bar.search}>
            <span className="visually-hidden">Search objects by name</span>
            <input
              type="search"
              value={text}
              maxLength={100}
              autoComplete="off"
              placeholder="Search by object name"
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && search(text, true)}
            />
          </label>
          <label className={bar.select}>
            <span>Type</span>
            <select
              value={filters.type ?? ''}
              onChange={(e) => apply({ ...filters, type: e.target.value || undefined })}
            >
              <option value="">All types</option>
              {sectionTypes(section).map((t) => (
                <option key={t} value={t}>
                  {OBJECT_TYPE_LABEL[t] ?? t}
                </option>
              ))}
            </select>
          </label>
          <label className={bar.select}>
            <span>Impact</span>
            <select
              value={filters.affected ?? ''}
              onChange={(e) =>
                apply({ ...filters, affected: (e.target.value || undefined) as ObjectFilters['affected'] })
              }
            >
              <option value="">All objects</option>
              <option value="true">Need work</option>
              <option value="false">No work needed</option>
            </select>
          </label>
          {filtered && (
            <button type="button" className={bar.clear} onClick={clearAll}>
              Clear filters
            </button>
          )}
        </div>
      </div>
      <ObjectsResults
        key={query}
        scanId={scanId}
        section={section}
        query={query}
        initial={initial}
        pending={pending}
        filtered={filtered}
        onClear={clearAll}
      />
    </>
  );
}

function ObjectsResults({
  scanId,
  section,
  query,
  initial,
  pending,
  filtered,
  onClear,
}: {
  scanId: string;
  section: ObjectSection;
  query: string;
  initial: ObjectPage;
  pending: boolean;
  filtered: boolean;
  onClear: () => void;
}) {
  const { items, cursor, loading, error, loadMore } = useCursorPages(initial, (next) => {
    const qs = new URLSearchParams(query);
    qs.set('group', OBJECT_SECTIONS[section].groups.join(','));
    qs.set('cursor', next);
    qs.set('limit', String(PAGE_SIZE));
    return apiGetClient<ObjectPage>(`/scans/${scanId}/objects?${qs}`);
  });
  const total = initial.total ?? items.length;

  if (items.length === 0) {
    return (
      <div className={styles.emptyWrap}>
        <EmptyState
          title={filtered ? 'No objects match these filters' : OBJECT_SECTIONS[section].emptyTitle}
          action={
            filtered && (
              <Button variant="primary" onClick={onClear}>
                Clear filters
              </Button>
            )
          }
        >
          {filtered ? 'Try a shorter name or another type.' : OBJECT_SECTIONS[section].empty}
        </EmptyState>
      </div>
    );
  }
  return (
    <div className={`${styles.results} ${pending ? styles.pending : ''}`} aria-busy={pending || undefined}>
      <p className={styles.summary} aria-live="polite">
        Showing {formatNumber(items.length)} of {formatNumber(total)} {total === 1 ? 'object' : 'objects'}
      </p>
      <DataTable columns={columns} data={items} label="Objects" minWidth={820} />
      <LoadMore
        hasMore={cursor !== null}
        loading={loading}
        error={error}
        pageSize={PAGE_SIZE}
        onLoad={loadMore}
      />
    </div>
  );
}
