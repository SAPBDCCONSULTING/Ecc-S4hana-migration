import type { Scan } from '@migrax/contracts';
import Link from 'next/link';
import { EmptyState } from '@/components/ui/EmptyState';
import { formatBytes, formatDateTime, formatNumber } from '@/lib/format';
import { ScanStatusBadge } from './ScanStatusBadge';
import styles from './ScanList.module.css';

export function ScanList({ scans, hasMore }: { scans: Scan[]; hasMore: boolean }) {
  if (scans.length === 0) {
    return (
      <EmptyState title="No scans yet">
        Upload an export above to run the first assessment. Each scan keeps its own results, so you can
        compare them after a re-export.
      </EmptyState>
    );
  }
  return (
    <div className={styles.wrap}>
      <table className={styles.table}>
        <caption className="visually-hidden">Scans of this project, newest first</caption>
        <thead>
          <tr>
            <th scope="col">Scan</th>
            <th scope="col">Status</th>
            <th scope="col">Export</th>
            <th scope="col" className={styles.num}>
              Findings
            </th>
            <th scope="col">Started by</th>
            <th scope="col">Uploaded</th>
          </tr>
        </thead>
        <tbody>
          {scans.map((s) => (
            <tr key={s.id}>
              <td>
                <Link href={`/scans/${s.id}`} className={styles.link}>
                  Scan #{s.number}
                </Link>
              </td>
              <td>
                <ScanStatusBadge status={s.status} />
              </td>
              <td className={styles.file}>
                <span title={s.sourceFileName}>{s.sourceFileName}</span>
                <small>{formatBytes(s.sourceSizeBytes)}</small>
              </td>
              <td className={styles.num}>
                {s.summary ? formatNumber(s.summary.findings - s.summary.byCertainty.none) : '—'}
              </td>
              <td>{s.createdBy?.name ?? '—'}</td>
              <td className={styles.date}>{formatDateTime(s.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {hasMore && <p className={styles.more}>Showing the 20 most recent scans.</p>}
    </div>
  );
}
