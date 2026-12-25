import type { Scan, ScanObjectDetail } from '@migrax/contracts';
import { sectionOfType } from '@/features/scans/object-sections';
import { MainNav } from '@/features/shell/MainNav';
import { ProjectSidebar } from '@/features/shell/ProjectSidebar';
import { apiGetOptional } from '@/lib/api-server';
import { isUuid } from '@/lib/ids';

/** An object belongs to one scan: show that scan's menu, with the object's section highlighted. */
export default async function Sidebar({ params }: { params: Promise<{ objectId: string }> }) {
  const { objectId } = await params;
  const object = isUuid(objectId)
    ? await apiGetOptional<ScanObjectDetail>(`/scan-objects/${objectId}`)
    : null;
  if (!object) return <MainNav />;
  const scan = await apiGetOptional<Scan>(`/scans/${object.scanId}`);
  if (!scan) return <MainNav />;
  return <ProjectSidebar projectId={scan.projectId} scan={scan} objectSection={sectionOfType(object.type)} />;
}
