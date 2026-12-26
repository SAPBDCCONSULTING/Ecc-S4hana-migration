import type { AiUsage, CurrentUser, Project, ProjectMember, Scan } from '@migrax/contracts';
import type { Metadata } from 'next';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { PageHeader } from '@/components/layout/PageHeader';
import { Alert } from '@/components/ui/Alert';
import { AiSettings } from '@/features/ai/AiSettings';
import { roleIn } from '@/features/scans/scan-access';
import { DeleteProject } from '@/features/settings/DeleteProject';
import { MembersList } from '@/features/settings/MembersList';
import { ProjectDetailsForm } from '@/features/settings/ProjectDetailsForm';
import { ProjectFacts } from '@/features/settings/ProjectFacts';
import { ScopeForm } from '@/features/settings/ScopeForm';
import styles from '@/features/settings/Settings.module.css';
import { apiGet } from '@/lib/api-server';
import { uuidOrNotFound } from '@/lib/ids';

type Params = { params: Promise<{ projectId: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const projectId = uuidOrNotFound((await params).projectId);
  const project = await apiGet<Project>(`/projects/${projectId}`);
  return { title: `Settings · ${project.name}` };
}

export default async function ProjectSettingsPage({ params }: Params) {
  const projectId = uuidOrNotFound((await params).projectId);
  const [project, user, members, scans, aiUsage] = await Promise.all([
    apiGet<Project>(`/projects/${projectId}`),
    apiGet<CurrentUser>('/auth/me'),
    apiGet<{ items: ProjectMember[] }>(`/projects/${projectId}/members`),
    // Same request as the sidebar's scan picker.
    apiGet<{ items: Scan[]; nextCursor: string | null }>(`/projects/${projectId}/scans?limit=20`),
    apiGet<AiUsage>(`/projects/${projectId}/ai/usage`),
  ]);
  const role = roleIn(user, project);
  // The server enforces these rules; here they only decide what is shown.
  const canEdit = role === 'lead' || role === 'admin';
  const organization =
    user.memberships.find((m) => m.organizationId === project.organizationId)?.organizationName ??
    'the organisation';
  const n = scans.items.length;
  const scanText = scans.nextCursor
    ? 'all its scans'
    : n === 0
      ? 'no scans'
      : n === 1
        ? 'its scan'
        : `its ${n} scans`;

  return (
    <>
      <Breadcrumbs
        items={[
          { label: 'Projects', href: '/projects' },
          { label: project.name, href: `/projects/${project.id}` },
          { label: 'Settings' },
        ]}
      />
      <PageHeader title="Settings" description={project.name} />
      <div className={styles.stack}>
        {!canEdit && (
          <Alert tone="info" title="Read-only">
            Only project leads and admins can change these settings.
          </Alert>
        )}
        <section className={styles.card} aria-labelledby="details-title">
          <h2 id="details-title">Project details</h2>
          {canEdit ? <ProjectDetailsForm project={project} /> : <ProjectFacts project={project} />}
        </section>
        {canEdit && (
          <section className={styles.card} aria-labelledby="scope-title">
            <h2 id="scope-title">Default scope for the next scan</h2>
            <p>
              The setup wizard starts with this scope after the next upload; you can still change it there.
            </p>
            <ScopeForm project={project} />
          </section>
        )}
        <section className={styles.card} aria-labelledby="ai-title">
          <h2 id="ai-title">AI assist</h2>
          <AiSettings project={project} usage={aiUsage} canEdit={canEdit} />
        </section>
        <section className={styles.card} aria-labelledby="members-title">
          <h2 id="members-title">People with access</h2>
          <MembersList members={members.items} organization={organization} />
        </section>
        {role === 'admin' && (
          <section className={`${styles.card} ${styles.danger}`} aria-labelledby="delete-title">
            <h2 id="delete-title">Delete project</h2>
            <DeleteProject project={project} scans={scanText} />
          </section>
        )}
      </div>
    </>
  );
}
