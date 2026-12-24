import type { ObjectPage, Project, Scan } from '@migrax/contracts';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { SearchParams } from '@/features/scans/findings-query';
import { ObjectsExplorer } from '@/features/scans/ObjectsExplorer';
import { objectFiltersToParams, parseObjectFilters } from '@/features/scans/objects-query';
import { ScanHeader } from '@/features/scans/ScanHeader';
import { apiGet } from '@/lib/api-server';
import { uuidOrNotFound } from '@/lib/ids';

type Props = { params: Promise<{ scanId: string }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const scanId = uuidOrNotFound((await params).scanId);
  const scan = await apiGet<Scan>(`/scans/${scanId}`);
  return { title: `Objects · Scan #${scan.number}` };
}

export default async function ScanObjectsPage({ params, searchParams }: Props) {
  const scanId = uuidOrNotFound((await params).scanId);
  const scan = await apiGet<Scan>(`/scans/${scanId}`);
  // Objects only exist once a scan has finished; the scan page explains every other state.
  if (scan.status !== 'succeeded') redirect(`/scans/${scan.id}`);
  const filters = parseObjectFilters(await searchParams);
  const qs = objectFiltersToParams(filters);
  qs.set('limit', '50');
  const [project, page] = await Promise.all([
    apiGet<Project>(`/projects/${scan.projectId}`),
    apiGet<ObjectPage>(`/scans/${scan.id}/objects?${qs}`),
  ]);

  return (
    <>
      <ScanHeader project={project} scan={scan} current="Objects" />
      <ObjectsExplorer scanId={scan.id} filters={filters} initial={page} />
    </>
  );
}
