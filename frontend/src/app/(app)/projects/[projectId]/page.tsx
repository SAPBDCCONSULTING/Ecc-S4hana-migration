import type { CurrentUser, Project, Scan } from '@migrax/contracts';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { PageHeader } from '@/components/layout/PageHeader';
import { Alert } from '@/components/ui/Alert';
import { ButtonLink } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { canRunScans, roleIn } from '@/features/scans/scan-access';
import { ScanList } from '@/features/scans/ScanList';
import { scopeText } from '@/features/setup/ScopeSummary';
import { apiGet } from '@/lib/api-server';
import { uuidOrNotFound } from '@/lib/ids';
import styles from './page.module.css';

type Params = { params: Promise<{ projectId: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const projectId = uuidOrNotFound((await params).projectId);
  const project = await apiGet<Project>(`/projects/${projectId}`);
  return { title: project.name };
}

export default async function ProjectPage({ params }: Params) {
  const projectId = uuidOrNotFound((await params).projectId);
  const [project, scans, user] = await Promise.all([
    apiGet<Project>(`/projects/${projectId}`),
    apiGet<{ items: Scan[]; nextCursor: string | null }>(`/projects/${projectId}/scans?limit=20`),
    apiGet<CurrentUser>('/auth/me'),
  ]);
  const canScan = canRunScans(roleIn(user, project));
  const active = scans.items.find((s) => s.status === 'queued' || s.status === 'running');
  const newScan = `/projects/${project.id}/scans/new`;

  return (
    <>
      <Breadcrumbs items={[{ label: 'Projects', href: '/projects' }, { label: project.name }]} />
      <PageHeader
        title={project.name}
        description={`ECC → S/4HANA ${project.targetRelease} · Brownfield conversion${project.description ? ` · ${project.description}` : ''}`}
        actions={
          canScan &&
          scans.items.length > 0 && (
            <ButtonLink href={newScan} variant="primary">
              New scan
            </ButtonLink>
          )
        }
      />
      <div className={styles.stack}>
        {active && (
          <Alert
            tone="info"
            title={`Scan #${active.number} is ${active.status === 'queued' ? 'waiting to start' : 'running'}`}
          >
            You can upload and check the next export meanwhile; it can be scanned when this one finishes.{' '}
            <Link href={`/scans/${active.id}`}>Show progress</Link>
          </Alert>
        )}
        {scans.items.length === 0 ? (
          <EmptyState
            title="No scans yet"
            action={
              canScan && (
                <ButtonLink href={newScan} variant="primary">
                  Upload an export
                </ButtonLink>
              )
            }
          >
            {canScan
              ? 'Upload the abapGit export of your custom packages. It is checked first, then you choose what to scan.'
              : 'You have read-only access. A developer or project lead can upload the first export.'}
          </EmptyState>
        ) : (
          <section aria-labelledby="scans-title">
            <h2 id="scans-title" className={styles.sectionTitle}>
              Scans
            </h2>
            {project.scope && (
              <p className={styles.scope}>Scope of the next scan: {scopeText(project.scope)}.</p>
            )}
            <ScanList scans={scans.items} hasMore={scans.nextCursor !== null} />
          </section>
        )}
      </div>
    </>
  );
}
