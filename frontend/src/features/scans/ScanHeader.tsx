import type { Project, Scan } from '@migrax/contracts';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { TabNav } from '@/components/layout/TabNav';
import { formatBytes, formatDateTime, formatDuration } from '@/lib/format';
import { ScanStatusBadge } from './ScanStatusBadge';
import styles from './ScanHeader.module.css';

/** Breadcrumbs, title and (for finished scans) the Findings / Objects tabs shared by every scan page. */
export function ScanHeader({ project, scan, current }: { project: Project; scan: Scan; current?: string }) {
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
                {scan.system.release ? ` · ECC ${scan.system.release}` : ''}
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
      {scan.status === 'succeeded' && (
        <TabNav
          label="Scan results"
          tabs={[
            { href: `/scans/${scan.id}`, label: 'Findings' },
            { href: `/scans/${scan.id}/objects`, label: 'Objects' },
            { href: `/scans/${scan.id}/changes`, label: 'Changes' },
            { href: `/scans/${scan.id}/impact`, label: 'Impact map' },
          ]}
        />
      )}
    </>
  );
}
