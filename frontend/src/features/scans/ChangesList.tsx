'use client';

import type { ChangeKind, Changes } from '@migrax/contracts';
import { DataTable } from '@/components/ui/DataTable';
import { useCursorPages } from '@/hooks/useCursorPages';
import { apiGetClient } from '@/lib/api-client';
import { formatNumber } from '@/lib/format';
import { findingColumns } from './FindingsResults';
import { LoadMore } from './LoadMore';
import styles from './ResultsPanel.module.css';

const PAGE_SIZE = 50;

/** New or resolved findings, with "Show more" pages. Resolved ones link to the previous scan's finding. */
export function ChangesList({
  scanId,
  kind,
  initial,
}: {
  scanId: string;
  kind: ChangeKind;
  initial: Changes;
}) {
  const { items, cursor, loading, error, loadMore } = useCursorPages(initial, (next) =>
    apiGetClient<Changes>(
      `/scans/${scanId}/changes?kind=${kind}&limit=${PAGE_SIZE}&cursor=${encodeURIComponent(next)}`,
    ),
  );
  const total = initial.counts[kind];
  return (
    <div className={`${styles.results} ${styles.rounded}`}>
      <DataTable
        columns={findingColumns}
        data={items}
        label={kind === 'new' ? 'New findings' : 'Resolved findings'}
        minWidth={1080}
      />
      <p className={styles.summary} aria-live="polite">
        Showing {formatNumber(items.length)} of {formatNumber(total)}
      </p>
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
