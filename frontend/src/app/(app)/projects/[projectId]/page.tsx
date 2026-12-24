import type { CurrentUser, Project, Scan, UploadLimits } from '@migrax/contracts';
import type { Metadata } from 'next';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { PageHeader } from '@/components/layout/PageHeader';
import { canRunScans, roleIn } from '@/features/scans/scan-access';
import { ScanList } from '@/features/scans/ScanList';
import { UploadExport } from '@/features/scans/UploadExport';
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
  const [project, scans, limits, user] = await Promise.all([
    apiGet<Project>(`/projects/${projectId}`),
    apiGet<{ items: Scan[]; nextCursor: string | null }>(`/projects/${projectId}/scans?limit=20`),
    apiGet<UploadLimits>('/system/upload-limits'),
    apiGet<CurrentUser>('/auth/me'),
  ]);
  const active = scans.items.find((s) => s.status === 'queued' || s.status === 'running');
  const disabledReason = !canRunScans(roleIn(user, project))
    ? 'You have read-only access to this project. Ask a developer or project lead to start a scan.'
    : active
      ? `Scan #${active.number} is still ${active.status === 'queued' ? 'waiting to start' : 'running'}. You can start the next scan when it finishes.`
      : undefined;

  return (
    <>
      <Breadcrumbs items={[{ label: 'Projects', href: '/projects' }, { label: project.name }]} />
      <PageHeader
        title={project.name}
        description={`ECC → S/4HANA ${project.targetRelease} · Brownfield conversion${project.description ? ` · ${project.description}` : ''}`}
      />
      <div className={styles.stack}>
        <UploadExport projectId={project.id} limits={limits} disabledReason={disabledReason} />
        <section aria-labelledby="scans-title">
          <h2 id="scans-title" className={styles.sectionTitle}>
            Scans
          </h2>
          <ScanList scans={scans.items} hasMore={scans.nextCursor !== null} />
        </section>
      </div>
    </>
  );
}
