import type { Finding, Scan } from '@migrax/contracts';
import { MainNav } from '@/features/shell/MainNav';
import { ProjectSidebar } from '@/features/shell/ProjectSidebar';
import { apiGetOptional } from '@/lib/api-server';
import { isUuid } from '@/lib/ids';

/** A finding belongs to one scan: show that scan's menu. */
export default async function Sidebar({ params }: { params: Promise<{ findingId: string }> }) {
  const { findingId } = await params;
  const finding = isUuid(findingId) ? await apiGetOptional<Finding>(`/findings/${findingId}`) : null;
  const scan = finding ? await apiGetOptional<Scan>(`/scans/${finding.scanId}`) : null;
  return scan ? <ProjectSidebar projectId={scan.projectId} scan={scan} /> : <MainNav />;
}
