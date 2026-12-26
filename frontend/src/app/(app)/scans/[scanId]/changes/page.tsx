import type { Changes, ChangeKind, Project, Scan } from '@migrax/contracts';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Alert } from '@/components/ui/Alert';
import { EmptyState } from '@/components/ui/EmptyState';
import { ChangesList } from '@/features/scans/ChangesList';
import type { SearchParams } from '@/features/scans/findings-query';
import { ScanHeader } from '@/features/scans/ScanHeader';
import { apiGet } from '@/lib/api-server';
import { formatNumber } from '@/lib/format';
import { uuidOrNotFound } from '@/lib/ids';
import styles from './page.module.css';

type Props = { params: Promise<{ scanId: string }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const scanId = uuidOrNotFound((await params).scanId);
  const scan = await apiGet<Scan>(`/scans/${scanId}`);
  return { title: `Changes · Scan #${scan.number}` };
}

const INTRO: Record<ChangeKind, string> = {
  new: 'Findings this scan reports that the previous scan did not.',
  resolved:
    'Findings the previous scan reported that this one no longer finds. Their status shows what the re-scan concluded.',
};

export default async function ScanChangesPage({ params, searchParams }: Props) {
  const scanId = uuidOrNotFound((await params).scanId);
  const scan = await apiGet<Scan>(`/scans/${scanId}`);
  if (scan.status !== 'succeeded') redirect(`/scans/${scan.id}`);
  const kind: ChangeKind = (await searchParams).kind === 'resolved' ? 'resolved' : 'new';
  const [project, changes] = await Promise.all([
    apiGet<Project>(`/projects/${scan.projectId}`),
    apiGet<Changes>(`/scans/${scan.id}/changes?kind=${kind}&limit=50`),
  ]);
  const base = `/scans/${scan.id}/changes`;

  return (
    <>
      <ScanHeader project={project} scan={scan} current="Changes" />
      {!changes.previousScan ? (
        <EmptyState title="Nothing to compare yet">
          This is the first completed scan of the project. After the next scan, this page lists what is new
          and what was resolved.
        </EmptyState>
      ) : (
        <div className={styles.stack}>
          <p className={styles.intro}>
            Compared with{' '}
            <Link href={`/scans/${changes.previousScan.id}`}>scan #{changes.previousScan.number}</Link>:{' '}
            {formatNumber(changes.counts.new)} new, {formatNumber(changes.counts.resolved)} resolved,{' '}
            {formatNumber(changes.counts.unchanged)} still open from before.
          </p>
          {changes.scopeChanged && (
            <Alert tone="warn" title="The two scans analysed a different scope">
              Some findings are new or resolved only because packages or object groups were added or left out,
              not because the system changed. Statuses are only changed for what both scans covered.
            </Alert>
          )}
          <nav className={styles.tabs} aria-label="Kind of change">
            {(['new', 'resolved'] as const).map((k) => (
              <Link key={k} href={`${base}?kind=${k}`} aria-current={k === kind ? 'page' : undefined}>
                {k === 'new' ? 'New' : 'Resolved'}
                <span>{formatNumber(changes.counts[k])}</span>
              </Link>
            ))}
          </nav>
          <p className={styles.muted}>{INTRO[kind]}</p>
          {changes.items.length === 0 ? (
            <EmptyState title={kind === 'new' ? 'No new findings' : 'Nothing was resolved'}>
              {kind === 'new'
                ? `Every finding in this scan was already in scan #${changes.previousScan.number}.`
                : `Every finding of scan #${changes.previousScan.number} is still reported.`}
            </EmptyState>
          ) : (
            <ChangesList key={kind} scanId={scan.id} kind={kind} initial={changes} />
          )}
        </div>
      )}
    </>
  );
}
