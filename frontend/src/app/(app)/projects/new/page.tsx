import type { CurrentUser } from '@migrax/contracts';
import type { Metadata } from 'next';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { PageHeader } from '@/components/layout/PageHeader';
import { Alert } from '@/components/ui/Alert';
import { ButtonLink } from '@/components/ui/Button';
import { NewProjectForm } from '@/features/setup/NewProjectForm';
import { SetupSteps } from '@/features/setup/SetupSteps';
import { apiGet } from '@/lib/api-server';

export const metadata: Metadata = { title: 'New project' };

export default async function NewProjectPage() {
  const user = await apiGet<CurrentUser>('/auth/me');
  const organizations = user.memberships.filter((m) => m.role === 'admin' || m.role === 'lead');

  return (
    <>
      <Breadcrumbs items={[{ label: 'Projects', href: '/projects' }, { label: 'New project' }]} />
      <PageHeader
        title="New assessment"
        description="Set up the project, upload the export, check it and choose what to scan."
      />
      <SetupSteps current={1} />
      {organizations.length === 0 ? (
        <Alert tone="info" title="You cannot create projects">
          Only project leads and admins can create projects. Ask one in your organisation, then upload the
          export in the project. <ButtonLink href="/projects">Back to projects</ButtonLink>
        </Alert>
      ) : (
        <NewProjectForm organizations={organizations} />
      )}
    </>
  );
}
