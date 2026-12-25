import {
  type CurrentUser,
  DONE_STATUSES,
  type FindingStatus,
  type Project,
  type Scan,
  type StatusCounts,
} from '@migrax/contracts';
import Link from 'next/link';
import type { ObjectSection } from '@/features/scans/object-sections';
import { canRunScans, roleIn } from '@/features/scans/scan-access';
import { apiGet, apiGetOptional } from '@/lib/api-server';
import { eccRelease, formatDate, formatNumber, STATUS_LABEL } from '@/lib/format';
import { MainNav } from './MainNav';
import { ProjectLinks } from './ProjectLinks';
import { type PickerScan, ScanPicker } from './ScanPicker';
import styles from './ProjectSidebar.module.css';

/** The picker lists this many recent scans; older ones are on the project page. Same path as the project page, so it is fetched once. */
const RECENT_SCANS = `scans?limit=20`;
const WAITING_STATUSES: readonly FindingStatus[] = ['fixed', 'retired'];

const sum = (counts: StatusCounts, statuses: readonly FindingStatus[]) =>
  statuses.reduce((n, s) => n + counts.byStatus[s], 0);
/** Rounded down, so 99.6% done never reads as 100%. */
const percent = (part: number, whole: number) => (whole > 0 ? Math.floor((part / whole) * 100) : 0);

/**
 * Sidebar inside a project: the sections of one scan's results plus the project's own pages.
 * `scan` is the scan the page shows; without one (project page, setup wizard) it is the newest finished scan.
 * A project or scan that cannot be loaded falls back to the main menu; the page itself reports the problem.
 */
export async function ProjectSidebar({
  projectId,
  scan: shown,
  objectSection,
}: {
  projectId: string;
  scan?: Scan;
  /** On an object page: the section the object is listed in, so that section is highlighted. */
  objectSection?: ObjectSection;
}) {
  const [project, recent, user, shownCounts] = await Promise.all([
    apiGetOptional<Project>(`/projects/${projectId}`),
    apiGetOptional<{ items: Scan[] }>(`/projects/${projectId}/${RECENT_SCANS}`),
    apiGet<CurrentUser>('/auth/me'),
    shown?.status === 'succeeded' ? apiGetOptional<StatusCounts>(`/scans/${shown.id}/status-counts`) : null,
  ]);
  if (!project || !recent) return <MainNav />;

  const latest = recent.items.find((s) => s.status === 'succeeded') ?? null;
  const scan = shown ?? latest;
  const counts =
    shown || !latest ? shownCounts : await apiGetOptional<StatusCounts>(`/scans/${latest.id}/status-counts`);
  const hasResults = scan?.status === 'succeeded';
  const older = hasResults && latest && scan.id !== latest.id && scan.number < latest.number ? latest : null;

  // The scan being viewed may be older than the recent list; keep it in the picker so it can show as selected.
  const pickerScans =
    scan && !recent.items.some((s) => s.id === scan.id) ? [...recent.items, scan] : recent.items;
  const picker: PickerScan[] = pickerScans.map((s) => {
    const when = [formatDate(s.createdAt), s.id === latest?.id ? 'latest' : null].filter(Boolean).join(' · ');
    // Same number as "Findings to resolve" on the overview: findings with certainty "none" need no work.
    const toResolve = s.summary ? s.summary.findings - s.summary.byCertainty.none : 0;
    return {
      id: s.id,
      number: s.number,
      succeeded: s.status === 'succeeded',
      when,
      detail: `${when} · ${
        s.status === 'succeeded'
          ? `${formatNumber(toResolve)} ${toResolve === 1 ? 'finding' : 'findings'}`
          : STATUS_LABEL[s.status].toLowerCase()
      }`,
    };
  });

  const source = latest?.system?.release ? eccRelease(latest.system.release) : 'ECC';
  const remaining = counts ? counts.byStatus.open + counts.byStatus.in_progress : null;

  return (
    <>
      <nav aria-label="Project" className={styles.nav}>
        <Link href="/projects" className={styles.back}>
          <span aria-hidden="true">‹</span> All projects
        </Link>
        <div className={styles.project}>
          <strong title={project.name}>{project.name}</strong>
          <small>
            {source} → S/4HANA {project.targetRelease}
          </small>
        </div>

        {picker.length > 0 && (
          <ScanPicker
            scans={picker}
            currentId={scan?.id ?? null}
            projectId={project.id}
            objectSection={objectSection}
          />
        )}
        {older && (
          <p className={styles.older}>
            You are viewing an older scan.{' '}
            <Link href={`/scans/${older.id}`}>Go to the latest (#{older.number})</Link>
          </p>
        )}

        <ProjectLinks
          projectId={project.id}
          scanId={scan?.id ?? null}
          hasResults={hasResults}
          remaining={remaining}
          canRun={canRunScans(roleIn(user, project))}
          objectSection={objectSection}
        />
      </nav>

      {hasResults && counts && <Progress counts={counts} />}
    </>
  );
}

/** Share of the scan's findings that are done or waiting for a re-scan to confirm them. */
function Progress({ counts }: { counts: StatusCounts }) {
  if (counts.actionable === 0) {
    return (
      <div className={styles.progress}>
        <small>Nothing to fix in this scan</small>
      </div>
    );
  }
  const done = percent(sum(counts, DONE_STATUSES), counts.actionable);
  const waiting = percent(sum(counts, WAITING_STATUSES), counts.actionable);
  const text = `${done}% done${waiting > 0 ? ` · ${waiting}% waiting for re-scan` : ''}`;
  return (
    <div className={styles.progress}>
      <div className={styles.meter} role="img" aria-label={`Progress of this scan: ${text}`}>
        <span className={styles.done} style={{ width: `${done}%` }} />
        <span className={styles.waiting} style={{ width: `${waiting}%` }} />
      </div>
      <small aria-hidden="true">{text}</small>
    </div>
  );
}
