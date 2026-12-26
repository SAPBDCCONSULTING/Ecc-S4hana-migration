import type {
  Changes,
  CurrentUser,
  FindingPage,
  Project,
  Scan,
  ScanSummary,
  StatusCounts,
} from '@migrax/contracts';
import type { Metadata } from 'next';
import { Alert } from '@/components/ui/Alert';
import { ButtonLink } from '@/components/ui/Button';
import { canRunScans, roleIn } from '@/features/scans/scan-access';
import { ScanHeader } from '@/features/scans/ScanHeader';
import { ScanDetails, ScanOverview } from '@/features/scans/ScanOverview';
import { ScanProgress } from '@/features/scans/ScanProgress';
import { apiGet } from '@/lib/api-server';
import { uuidOrNotFound } from '@/lib/ids';
import styles from './page.module.css';

type Props = { params: Promise<{ scanId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const scanId = uuidOrNotFound((await params).scanId);
  const scan = await apiGet<Scan>(`/scans/${scanId}`);
  return { title: `Scan #${scan.number}` };
}

/** What a failure code means for the user, in addition to the server's message. */
const FAILURE_HINT: Record<string, string> = {
  INVALID_EXPORT: 'Create the export again with the Migrax extractor and upload the new file.',
  SCAN_TIMEOUT: 'Export fewer packages per file, or ask your administrator to raise the time limit.',
  SCAN_OUT_OF_MEMORY: 'Export fewer packages per file and upload each part as its own scan.',
  SCAN_INTERRUPTED: 'Nothing is lost: start the scan again from the same upload.',
};

export default async function ScanPage({ params }: Props) {
  const scanId = uuidOrNotFound((await params).scanId);
  const scan = await apiGet<Scan>(`/scans/${scanId}`);
  const [project, user] = await Promise.all([
    apiGet<Project>(`/projects/${scan.projectId}`),
    apiGet<CurrentUser>('/auth/me'),
  ]);
  const canRun = canRunScans(roleIn(user, project));

  if (scan.status === 'queued' || scan.status === 'running') {
    return (
      <>
        <ScanHeader project={project} scan={scan} />
        <ScanProgress initial={scan} canCancel={canRun} />
      </>
    );
  }

  if (scan.status !== 'succeeded' || !scan.summary) {
    const failed = scan.status === 'failed';
    return (
      <>
        <ScanHeader project={project} scan={scan} />
        <div className={styles.stack}>
          <Alert tone={failed ? 'bad' : 'warn'} title={failed ? 'The scan failed' : 'The scan was cancelled'}>
            {failed ? (
              <>
                <p>{scan.error?.message ?? 'The scan stopped without a result.'}</p>
                {scan.error && FAILURE_HINT[scan.error.code] && <p>{FAILURE_HINT[scan.error.code]}</p>}
                {scan.error && <p className={styles.code}>Error code: {scan.error.code}</p>}
              </>
            ) : (
              <p>No results were saved. You can start the scan again.</p>
            )}
          </Alert>
          <div className={styles.actions}>
            {canRun && scan.uploadId && scan.error?.code !== 'INVALID_EXPORT' && (
              <ButtonLink
                href={`/projects/${project.id}/scans/new?upload=${scan.uploadId}&step=scope`}
                variant="primary"
              >
                Scan again
              </ButtonLink>
            )}
            {canRun ? (
              <ButtonLink href={`/projects/${project.id}/scans/new`}>Upload a new export</ButtonLink>
            ) : (
              <ButtonLink href={`/projects/${project.id}`}>Back to project</ButtonLink>
            )}
          </div>
          <ScanDetails scan={scan} />
        </div>
      </>
    );
  }

  const [top, counts, changes] = await Promise.all([
    apiGet<FindingPage>(`/scans/${scan.id}/findings?limit=5`),
    apiGet<StatusCounts>(`/scans/${scan.id}/status-counts`),
    apiGet<Changes>(`/scans/${scan.id}/changes?kind=resolved&limit=1`),
  ]);

  return (
    <>
      <ScanHeader project={project} scan={scan} />
      <div className={styles.stack}>
        <ScanOverview
          scan={scan as Scan & { summary: ScanSummary }}
          top={top.items}
          counts={counts}
          changes={changes}
        />
        <ScanDetails scan={scan} />
      </div>
    </>
  );
}
