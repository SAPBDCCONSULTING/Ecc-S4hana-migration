import type { Scan } from '@migrax/contracts';
import { MainNav } from '@/features/shell/MainNav';
import { ProjectSidebar } from '@/features/shell/ProjectSidebar';
import { apiGetOptional } from '@/lib/api-server';
import { isUuid } from '@/lib/ids';

/** Every page of a scan. A missing scan falls back to the main menu; the page shows the not-found message. */
export default async function Sidebar({ params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  const scan = isUuid(scanId) ? await apiGetOptional<Scan>(`/scans/${scanId}`) : null;
  return scan ? <ProjectSidebar projectId={scan.projectId} scan={scan} /> : <MainNav />;
}
