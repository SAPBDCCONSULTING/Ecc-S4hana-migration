import type { ObjectPage, Project, Scan } from '@migrax/contracts';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { apiGet } from '@/lib/api-server';
import { uuidOrNotFound } from '@/lib/ids';
import type { SearchParams } from './findings-query';
import { OBJECT_SECTIONS, type ObjectSection, sectionTypes } from './object-sections';
import { ObjectsExplorer } from './ObjectsExplorer';
import { objectFiltersToParams, parseObjectFilters } from './objects-query';
import { ScanHeader } from './ScanHeader';
import styles from './ObjectsSectionPage.module.css';

export type ObjectsRouteProps = {
  params: Promise<{ scanId: string }>;
  searchParams: Promise<SearchParams>;
};

export async function objectsSectionMetadata(
  section: ObjectSection,
  { params }: ObjectsRouteProps,
): Promise<Metadata> {
  const scanId = uuidOrNotFound((await params).scanId);
  const scan = await apiGet<Scan>(`/scans/${scanId}`);
  return { title: `${OBJECT_SECTIONS[section].title} · Scan #${scan.number}` };
}

/** Data model or Code & CDS: the objects of one group, with search and filters. */
export async function ObjectsSectionPage({
  section,
  params,
  searchParams,
}: ObjectsRouteProps & { section: ObjectSection }) {
  const scanId = uuidOrNotFound((await params).scanId);
  const scan = await apiGet<Scan>(`/scans/${scanId}`);
  // Objects only exist once a scan has finished; the scan page explains every other state.
  if (scan.status !== 'succeeded') redirect(`/scans/${scan.id}`);
  const filters = parseObjectFilters(await searchParams, sectionTypes(section));
  const qs = objectFiltersToParams(filters);
  qs.set('group', OBJECT_SECTIONS[section].groups.join(','));
  qs.set('limit', '50');
  const [project, page] = await Promise.all([
    apiGet<Project>(`/projects/${scan.projectId}`),
    apiGet<ObjectPage>(`/scans/${scan.id}/objects?${qs}`),
  ]);

  return (
    <>
      <ScanHeader project={project} scan={scan} current={OBJECT_SECTIONS[section].title} />
      <p className={styles.intro}>{OBJECT_SECTIONS[section].intro}</p>
      <ObjectsExplorer scanId={scan.id} section={section} filters={filters} initial={page} />
    </>
  );
}
