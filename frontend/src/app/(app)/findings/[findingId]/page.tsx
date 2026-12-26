import type { Activity, Assignee, CurrentUser, Finding, FindingAi, Project, Scan } from '@migrax/contracts';
import type { Metadata } from 'next';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { AiAssist } from '@/features/ai/AiAssist';
import { FindingBadges, FindingDetail } from '@/features/findings/FindingDetail';
import { canRunScans, roleIn } from '@/features/scans/scan-access';
import { ActivityFeed } from '@/features/workflow/Activity';
import { WorkflowPanel } from '@/features/workflow/WorkflowPanel';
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
  const [finding, user, activity, ai] = await Promise.all([
    apiGet<Finding>(`/findings/${findingId}`),
    apiGet<CurrentUser>('/auth/me'),
    apiGet<{ items: Activity[] }>(`/findings/${findingId}/activity`),
    apiGet<FindingAi>(`/findings/${findingId}/ai`),
  ]);
  const scan = await apiGet<Scan>(`/scans/${finding.scanId}`);
  const project = await apiGet<Project>(`/projects/${scan.projectId}`);
  // Developers, leads and admins work on findings; the server enforces the same rule.
  const role = roleIn(user, project);
  const canEdit = canRunScans(role);
  const assignees =
    canEdit && finding.workflow.status !== null
      ? (await apiGet<{ items: Assignee[] }>(`/projects/${project.id}/assignees`)).items
      : [];

  return (
    <>
      <Breadcrumbs
        items={[
          { label: 'Projects', href: '/projects' },
          { label: project.name, href: `/projects/${project.id}` },
          { label: `Scan #${scan.number}`, href: `/scans/${scan.id}` },
          { label: 'Findings', href: `/scans/${scan.id}/findings` },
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
      <FindingDetail
        finding={finding}
        status={
          <WorkflowPanel
            key={finding.workflow.version}
            findingId={finding.id}
            workflow={finding.workflow}
            canEdit={canEdit}
            assignees={assignees}
            meId={user.id}
          />
        }
        ai={
          <AiAssist
            key={finding.id}
            findingId={finding.id}
            initial={ai}
            settingsHref={`/projects/${project.id}/settings`}
            canManage={role === 'lead' || role === 'admin'}
          />
        }
        activity={<ActivityFeed findingId={finding.id} items={activity.items} canComment={canEdit} />}
      />
    </>
  );
}
