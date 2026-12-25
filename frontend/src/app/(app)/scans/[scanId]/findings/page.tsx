import {
  type Assignee,
  BOARD_COLUMNS,
  type CurrentUser,
  type FindingFacets,
  type FindingPage,
  type Project,
  type Scan,
} from '@migrax/contracts';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { EmptyState } from '@/components/ui/EmptyState';
import { FindingsExplorer } from '@/features/scans/FindingsExplorer';
import {
  findingFiltersToParams,
  parseFindingFilters,
  parseView,
  type SearchParams,
} from '@/features/scans/findings-query';
import { canRunScans, roleIn } from '@/features/scans/scan-access';
import { ScanHeader } from '@/features/scans/ScanHeader';
import { Board } from '@/features/workflow/Board';
import { apiGet } from '@/lib/api-server';
import { uuidOrNotFound } from '@/lib/ids';

type Props = { params: Promise<{ scanId: string }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const scanId = uuidOrNotFound((await params).scanId);
  const scan = await apiGet<Scan>(`/scans/${scanId}`);
  const section = parseView(await searchParams) === 'board' ? 'Board' : 'Findings';
  return { title: `${section} · Scan #${scan.number}` };
}

export default async function ScanFindingsPage({ params, searchParams }: Props) {
  const scanId = uuidOrNotFound((await params).scanId);
  const scan = await apiGet<Scan>(`/scans/${scanId}`);
  // Findings only exist once a scan has finished; the scan page explains every other state.
  if (scan.status !== 'succeeded' || !scan.summary) redirect(`/scans/${scan.id}`);
  const [project, user] = await Promise.all([
    apiGet<Project>(`/projects/${scan.projectId}`),
    apiGet<CurrentUser>('/auth/me'),
  ]);
  const canEdit = canRunScans(roleIn(user, project));

  const sp = await searchParams;
  const filters = parseFindingFilters(sp);
  const view = parseView(sp);
  const qs = findingFiltersToParams(filters);
  qs.set('limit', '50');
  // The board's columns are statuses, so it ignores a status filter and asks once per column.
  const boardQuery = (statuses: readonly string[]) => {
    const q = findingFiltersToParams({ ...filters, status: [...statuses] });
    q.set('limit', '20');
    return apiGet<FindingPage>(`/scans/${scan.id}/findings?${q}`);
  };
  const [page, facets, assignees, columns] = await Promise.all([
    view === 'list' ? apiGet<FindingPage>(`/scans/${scan.id}/findings?${qs}`) : null,
    apiGet<FindingFacets>(
      `/scans/${scan.id}/findings/facets${filters.includeInfo ? '?includeInfo=true' : ''}`,
    ),
    canEdit ? apiGet<{ items: Assignee[] }>(`/projects/${project.id}/assignees`) : null,
    view === 'board'
      ? Promise.all(BOARD_COLUMNS.map(async (c) => ({ ...c, page: await boardQuery(c.statuses) })))
      : null,
  ]);

  return (
    <>
      <ScanHeader project={project} scan={scan} current={view === 'board' ? 'Board' : 'Findings'} />
      {scan.summary.findings === 0 ? (
        <EmptyState title="No findings">
          None of the scanned objects is affected by the rules in the catalogue.
        </EmptyState>
      ) : (
        <FindingsExplorer
          scanId={scan.id}
          filters={filters}
          facets={facets}
          initial={page ?? { items: [], nextCursor: null, total: 0 }}
          view={view}
          board={columns && <Board scanId={scan.id} columns={columns} filters={filters} />}
          editing={assignees ? { assignees: assignees.items, meId: user.id } : undefined}
        />
      )}
    </>
  );
}
