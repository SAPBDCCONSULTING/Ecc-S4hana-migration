import type { Project, Scan } from '@migrax/contracts';
import Link from 'next/link';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { apiGetOptional } from '@/lib/api-server';
import { eccRelease, formatBytes, formatDateTime, formatDuration } from '@/lib/format';
import { ScanStatusBadge } from './ScanStatusBadge';
import styles from './ScanHeader.module.css';

/** Breadcrumbs, title and facts shared by every scan page. The sections are in the sidebar. */
export async function ScanHeader({
  project,
  scan,
  current,
}: {
  project: Project;
  scan: Scan;
  current?: string;
}) {
  // Same request as the sidebar's scan picker, so it is fetched once.
  const recent = await apiGetOptional<{ items: Scan[] }>(`/projects/${project.id}/scans?limit=20`);
  const latest = recent?.items.find((s) => s.status === 'succeeded');
  const newer = scan.status === 'succeeded' && latest && latest.number > scan.number ? latest : null;
  return (
    <>
      <Breadcrumbs
        items={[
          { label: 'Projects', href: '/projects' },
          { label: project.name, href: `/projects/${project.id}` },
          { label: `Scan #${scan.number}`, href: current ? `/scans/${scan.id}` : undefined },
          ...(current ? [{ label: current }] : []),
        ]}
      />
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <h1>Scan #{scan.number}</h1>
          <ScanStatusBadge status={scan.status} />
          {newer && (
            <p className={styles.older}>
              Older scan. <Link href={`/scans/${newer.id}`}>Latest results: scan #{newer.number}</Link>
            </p>
          )}
        </div>
        <dl className={styles.meta}>
          <div>
            <dt>Export</dt>
            <dd title={scan.sourceFileName}>
              {scan.sourceFileName} ({formatBytes(scan.sourceSizeBytes)})
            </dd>
          </div>
          {scan.system?.sid && (
            <div>
              <dt>System</dt>
              <dd>
                {scan.system.sid}
                {scan.system.release ? ` · ${eccRelease(scan.system.release)}` : ''}
              </dd>
            </div>
          )}
          <div>
            <dt>Target</dt>
            <dd>S/4HANA {scan.targetRelease}</dd>
          </div>
          <div>
            <dt>Uploaded</dt>
            <dd>
              {formatDateTime(scan.createdAt)}
              {scan.createdBy ? ` by ${scan.createdBy.name}` : ''}
            </dd>
          </div>
          {scan.startedAt && scan.finishedAt && (
            <div>
              <dt>Took</dt>
              <dd>{formatDuration(scan.startedAt, scan.finishedAt)}</dd>
            </div>
          )}
        </dl>
      </header>
    </>
  );
}
