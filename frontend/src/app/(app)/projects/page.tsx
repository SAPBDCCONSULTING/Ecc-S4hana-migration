import type { CurrentUser, Project } from '@migrax/contracts';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { ButtonLink } from '@/components/ui/Button';
import { ProjectList } from '@/features/projects/ProjectList';
import { apiGet } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Projects' };

export default async function ProjectsPage() {
  const [user, page] = await Promise.all([
    apiGet<CurrentUser>('/auth/me'),
    apiGet<{ items: Project[]; nextCursor: string | null }>('/projects?limit=50'),
  ]);
  const creatableOrgs = user.memberships.filter((m) => m.role === 'admin' || m.role === 'lead');

  return (
    <>
      <PageHeader
        title="Projects"
        description="Each project assesses one ECC system for conversion to S/4HANA."
        actions={
          creatableOrgs.length > 0 && (
            <ButtonLink href="/projects/new" variant="primary">
              New project
            </ButtonLink>
          )
        }
      />
      <ProjectList
        projects={page.items}
        canCreate={creatableOrgs.length > 0}
        hasMore={page.nextCursor !== null}
      />
    </>
  );
}
