import type { Finding, Project, Scan } from '@migrax/contracts';
import type { Metadata } from 'next';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { FindingBadges, FindingDetail } from '@/features/findings/FindingDetail';
import { apiGet } from '@/lib/api-server';
import { uuidOrNotFound } from '@/lib/ids';
import styles from './page.module.css';

type Props = { params: Promise<{ findingId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const findingId = uuidOrNotFound((await params).findingId);
  const finding = await apiGet<Finding>(`/findings/${findingId}`);
  return { title: `${finding.objectName} · ${finding.ruleId}` };
}

export default async function FindingPage({ params }: Props) {
  const findingId = uuidOrNotFound((await params).findingId);
  const finding = await apiGet<Finding>(`/findings/${findingId}`);
  const scan = await apiGet<Scan>(`/scans/${finding.scanId}`);
  const project = await apiGet<Project>(`/projects/${scan.projectId}`);

  return (
    <>
      <Breadcrumbs
        items={[
          { label: 'Projects', href: '/projects' },
          { label: project.name, href: `/projects/${project.id}` },
          { label: `Scan #${scan.number}`, href: `/scans/${scan.id}` },
          { label: `${finding.objectName} · ${finding.ruleId}` },
        ]}
      />
      <header className={styles.header}>
        <h1>{finding.title}</h1>
        <p className={styles.sub}>
          <code>{finding.objectName}</code> · {finding.ruleId}
        </p>
        <FindingBadges finding={finding} />
      </header>
      <FindingDetail finding={finding} />
    </>
  );
}
