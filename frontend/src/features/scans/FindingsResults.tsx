'use client';

import type { FindingListItem, FindingPage } from '@migrax/contracts';
import { createColumnHelper } from '@tanstack/react-table';
import Link from 'next/link';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { type CoreFeatures, DataTable } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { SeverityLabel } from '@/components/ui/SeverityLabel';
import { useCursorPages } from '@/hooks/useCursorPages';
import { apiGetClient } from '@/lib/api-client';
import {
  CERTAINTY_LABEL,
  DISPOSITION_SHORT,
  formatHours,
  formatNumber,
  OBJECT_TYPE_LABEL,
} from '@/lib/format';
import cells from './cells.module.css';
import { LoadMore } from './LoadMore';
import { CERTAINTY_TONE } from './tones';
import styles from './ResultsPanel.module.css';

const PAGE_SIZE = 50;

const helper = createColumnHelper<CoreFeatures, FindingListItem>();
export const findingColumns = helper.columns([
  helper.accessor('severity', {
    header: 'Severity',
    cell: (c) => <SeverityLabel severity={c.getValue()} />,
  }),
  helper.accessor('title', {
    header: 'Finding',
    cell: (c) => {
      const f = c.row.original;
      return (
        <div className={cells.stack}>
          <Link href={`/findings/${f.id}`} className={cells.primary}>
            {f.title}
          </Link>
          <small>
            {f.ruleId} · {f.area}
            {f.targets.length > 0 &&
              ` · ${f.targets.slice(0, 3).join(', ')}${f.targets.length > 3 ? '…' : ''}`}
          </small>
        </div>
      );
    },
  }),
  helper.accessor('objectName', {
    header: 'Object',
    cell: (c) => {
      const f = c.row.original;
      return (
        <div className={cells.stack}>
          {f.objectId ? (
            <Link href={`/objects/${f.objectId}`} className={cells.mono}>
              {f.objectName}
            </Link>
          ) : (
            <span className={cells.mono}>{f.objectName}</span>
          )}
          <small>
            {OBJECT_TYPE_LABEL[f.objectType] ?? f.objectType}
            {f.package ? ` · ${f.package}` : ''}
          </small>
        </div>
      );
    },
  }),
  helper.accessor('certainty', {
    header: 'Certainty',
    cell: (c) => <Badge tone={CERTAINTY_TONE[c.getValue()]}>{CERTAINTY_LABEL[c.getValue()]}</Badge>,
  }),
  helper.accessor('disposition', {
    header: 'Action',
    cell: (c) => <span className={cells.nowrap}>{DISPOSITION_SHORT[c.getValue()]}</span>,
  }),
  helper.accessor('occurrenceCount', {
    header: () => <span title="Places in the code">Hits</span>,
    cell: (c) => formatNumber(c.getValue()),
    meta: { numeric: true },
  }),
  helper.accessor('effortHours', {
    header: 'Effort',
    cell: (c) => formatHours(c.getValue()),
    meta: { numeric: true },
  }),
]);

/** One query's results: the server-rendered first page plus pages loaded with "Show more". */
export function FindingsResults({
  scanId,
  query,
  initial,
  pending,
  filtered,
  onClear,
}: {
  scanId: string;
  query: string;
  initial: FindingPage;
  pending: boolean;
  filtered: boolean;
  onClear: () => void;
}) {
  const { items, cursor, loading, error, loadMore } = useCursorPages(initial, (next) => {
    const qs = new URLSearchParams(query);
    qs.set('cursor', next);
    qs.set('limit', String(PAGE_SIZE));
    return apiGetClient<FindingPage>(`/scans/${scanId}/findings?${qs}`);
  });
  const total = initial.total ?? items.length;

  if (items.length === 0) {
    return (
      <div className={styles.emptyWrap}>
        {filtered ? (
          <EmptyState
            title="No findings match these filters"
            action={
              <Button variant="primary" onClick={onClear}>
                Clear filters
              </Button>
            }
          >
            Try a shorter search, or remove a filter.
          </EmptyState>
        ) : (
          <EmptyState title="No findings to resolve">
            Nothing in this scan needs a change. Turn on &ldquo;Show findings that need no action&rdquo; under
            More filters to see informational findings.
          </EmptyState>
        )}
      </div>
    );
  }

  return (
    <div className={`${styles.results} ${pending ? styles.pending : ''}`} aria-busy={pending || undefined}>
      <p className={styles.summary} aria-live="polite">
        Showing {formatNumber(items.length)} of {formatNumber(total)} {total === 1 ? 'finding' : 'findings'}
      </p>
      <DataTable columns={findingColumns} data={items} label="Findings" minWidth={880} />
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

/** A fixed list of findings (for example one object's), without filters or paging. */
export function FindingsTable({ items, label }: { items: FindingListItem[]; label: string }) {
  return <DataTable columns={findingColumns} data={items} label={label} minWidth={880} />;
}
