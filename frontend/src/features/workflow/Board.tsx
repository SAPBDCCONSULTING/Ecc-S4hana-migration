import type { FindingPage } from '@migrax/contracts';
import Link from 'next/link';
import { SeverityLabel } from '@/components/ui/SeverityLabel';
import { type FindingFilters, viewHref } from '@/features/scans/findings-query';
import { formatNumber } from '@/lib/format';
import styles from './Board.module.css';

export interface BoardColumn {
  id: string;
  title: string;
  statuses: readonly string[];
  page: FindingPage;
}

/**
 * Findings by workflow status, highest priority first. Read-only: status changes happen on the finding or
 * with bulk actions in the list, where the rules (reasons, re-scan verification) are explained.
 */
export function Board({
  scanId,
  columns,
  filters,
}: {
  scanId: string;
  columns: BoardColumn[];
  filters: FindingFilters;
}) {
  return (
    <div className={styles.board} role="list" aria-label="Findings by status">
      {columns.map((col) => {
        const total = col.page.total ?? col.page.items.length;
        const more = total - col.page.items.length;
        return (
          <section key={col.id} className={styles.column} role="listitem" aria-labelledby={`col-${col.id}`}>
            <h3 id={`col-${col.id}`} className={styles.head}>
              {col.title}
              <span className={styles.count}>{formatNumber(total)}</span>
            </h3>
            {col.page.items.length === 0 ? (
              <p className={styles.empty}>Nothing here.</p>
            ) : (
              <ol className={styles.cards}>
                {col.page.items.map((f) => (
                  <li key={f.id} className={styles.card}>
                    <SeverityLabel severity={f.severity} />
                    <Link href={`/findings/${f.id}`} className={styles.title}>
                      {f.title}
                    </Link>
                    <span className={styles.object}>{f.objectName}</span>
                    <span className={styles.owner}>{f.assignee?.name ?? 'Unassigned'}</span>
                  </li>
                ))}
              </ol>
            )}
            {more > 0 && (
              <Link
                className={styles.more}
                href={viewHref(`/scans/${scanId}/findings`, 'list', {
                  ...filters,
                  status: [...col.statuses],
                })}
              >
                Show all {formatNumber(total)} in the list
              </Link>
            )}
            {col.id === 'done' && (
              <p className={styles.note}>
                Findings a re-scan no longer finds are not in this scan.{' '}
                <Link href={`/scans/${scanId}/changes?kind=resolved`}>See what changed</Link>
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}
