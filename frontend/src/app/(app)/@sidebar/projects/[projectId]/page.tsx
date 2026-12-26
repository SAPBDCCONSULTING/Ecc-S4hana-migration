import { MainNav } from '@/features/shell/MainNav';
import { ProjectSidebar } from '@/features/shell/ProjectSidebar';
import { isUuid } from '@/lib/ids';

/** Project page (and the setup wizard): the menu points at the newest finished scan. */
export default async function Sidebar({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return isUuid(projectId) ? <ProjectSidebar projectId={projectId} /> : <MainNav />;
}
