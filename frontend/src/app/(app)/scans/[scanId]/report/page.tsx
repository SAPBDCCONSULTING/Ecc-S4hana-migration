import {
  BOARD_COLUMNS,
  type FindingFacets,
  type FindingListItem,
  type FindingPage,
  type Project,
  type Scan,
  SEVERITIES,
} from '@migrax/contracts';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { ButtonLink } from '@/components/ui/Button';
import { PrintButton } from '@/features/report/PrintButton';
import { scopeText } from '@/features/setup/ScopeSummary';
import { STATUS_SHORT } from '@/features/workflow/status';
import { apiGet } from '@/lib/api-server';
import {
  eccRelease,
  formatDate,
  formatDateTime,
  formatHours,
  formatNumber,
  OBJECT_TYPE_LABEL,
  SEVERITY_LABEL,
} from '@/lib/format';
import { uuidOrNotFound } from '@/lib/ids';
import styles from './page.module.css';

type Props = { params: Promise<{ scanId: string }> };

/** A printed report stays readable; the full list is in the Excel download. */
const MAX_ROWS = 1000;
const PAGE = 200;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const scanId = uuidOrNotFound((await params).scanId);
  const scan = await apiGet<Scan>(`/scans/${scanId}`);
  return { title: `Report · Scan #${scan.number}` };
}

async function topFindings(scanId: string): Promise<{ items: FindingListItem[]; total: number }> {
  const items: FindingListItem[] = [];
  let cursor: string | null = null;
  let total = 0;
  do {
    const qs = new URLSearchParams({ limit: String(PAGE) });
    if (cursor) qs.set('cursor', cursor);
    const page: FindingPage = await apiGet<FindingPage>(`/scans/${scanId}/findings?${qs}`);
    if (page.total !== null) total = page.total;
    items.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor && items.length < MAX_ROWS);
  return { items: items.slice(0, MAX_ROWS), total };
}

export default async function ScanReportPage({ params }: Props) {
  const scanId = uuidOrNotFound((await params).scanId);
  const scan = await apiGet<Scan>(`/scans/${scanId}`);
  if (scan.status !== 'succeeded' || !scan.summary) redirect(`/scans/${scan.id}`);
  const [project, facets, findings] = await Promise.all([
    apiGet<Project>(`/projects/${scan.projectId}`),
    apiGet<FindingFacets>(`/scans/${scan.id}/findings/facets`),
    topFindings(scan.id),
  ]);
  const s = scan.summary;
  const actionable = s.byCertainty.confirmed + s.byCertainty.potential;
  const status = (list: readonly string[]) =>
    list.reduce((n, v) => n + (facets.status.find((x) => x.value === v)?.count ?? 0), 0);
  const generated = new Date().toISOString();

  return (
    <>
      <div className={styles.screenOnly}>
        <Breadcrumbs
          items={[
            { label: 'Projects', href: '/projects' },
            { label: project.name, href: `/projects/${project.id}` },
            { label: `Scan #${scan.number}`, href: `/scans/${scan.id}` },
            { label: 'Report' },
          ]}
        />
        <div className={styles.toolbar}>
          <PrintButton />
          <ButtonLink href={`/api/v1/scans/${scan.id}/report?format=xlsx`}>Download Excel</ButtonLink>
          <Link href={`/scans/${scan.id}`}>Back to the scan</Link>
        </div>
      </div>

      <article className={styles.report}>
        <header className={styles.head}>
          <p className={styles.kicker}>ECC to S/4HANA custom code assessment</p>
          <h1>{project.name}</h1>
          <dl className={styles.meta}>
            <div>
              <dt>Scan</dt>
              <dd>
                #{scan.number}, {scan.finishedAt ? formatDateTime(scan.finishedAt) : ''}
              </dd>
            </div>
            <div>
              <dt>Export</dt>
              <dd>{scan.sourceFileName}</dd>
            </div>
            {scan.system?.sid && (
              <div>
                <dt>System</dt>
                <dd>
                  {scan.system.sid}
                  {scan.system.release ? `, ${eccRelease(scan.system.release)}` : ''}
                  {scan.system.database ? `, ${scan.system.database}` : ''}
                </dd>
              </div>
            )}
            <div>
              <dt>Target</dt>
              <dd>S/4HANA {scan.targetRelease}</dd>
            </div>
            <div>
              <dt>Scope</dt>
              <dd>{scopeText(scan.scope)}</dd>
            </div>
            <div>
              <dt>Rules</dt>
              <dd>
                {scan.catalogue
                  ? `${scan.catalogue.rules} rules, version ${scan.catalogue.hash.slice(0, 12)}`
                  : '—'}
              </dd>
            </div>
          </dl>
        </header>

        <section aria-labelledby="sum-title" className={styles.section}>
          <h2 id="sum-title">Summary</h2>
          <div className={styles.figures}>
            <div>
              <strong>{formatNumber(actionable)}</strong>
              <span>findings to resolve</span>
            </div>
            <div>
              <strong>{formatHours(s.effortHours)}</strong>
              <span>estimated effort</span>
            </div>
            <div>
              <strong>
                {formatNumber(s.objectsAffected)} / {formatNumber(s.objectsScanned)}
              </strong>
              <span>objects affected</span>
            </div>
            <div>
              <strong>{formatNumber(s.retireCandidates)}</strong>
              <span>retire candidates</span>
            </div>
          </div>
          <div className={styles.twoCol}>
            <table className={styles.small}>
              <caption>By severity</caption>
              <tbody>
                {SEVERITIES.map((k) => (
                  <tr key={k}>
                    <th scope="row">{SEVERITY_LABEL[k]}</th>
                    <td>{formatNumber(s.bySeverity[k])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <table className={styles.small}>
              <caption>By status</caption>
              <tbody>
                {BOARD_COLUMNS.map((c) => (
                  <tr key={c.id}>
                    <th scope="row">{c.title}</th>
                    <td>{formatNumber(status(c.statuses))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {scan.prechecks.length > 0 && (
          <section aria-labelledby="pre-title" className={styles.section}>
            <h2 id="pre-title">Readiness checks</h2>
            <ul className={styles.checks}>
              {scan.prechecks.map((p) => (
                <li key={p.id}>
                  <strong>
                    {p.level === 'blocker' ? 'Blocker' : p.level === 'warning' ? 'Warning' : 'Note'}:{' '}
                    {p.title}.
                  </strong>{' '}
                  {p.message}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="list-title" className={styles.section}>
          <h2 id="list-title">Findings by priority</h2>
          {findings.total > findings.items.length && (
            <p className={styles.note}>
              This report lists the {formatNumber(findings.items.length)} highest-priority of{' '}
              {formatNumber(findings.total)} findings. The Excel download has all of them.
            </p>
          )}
          {findings.items.length === 0 ? (
            <p>No findings need action.</p>
          ) : (
            <table className={styles.findings}>
              <thead>
                <tr>
                  <th scope="col">Severity</th>
                  <th scope="col">Finding</th>
                  <th scope="col">Object</th>
                  <th scope="col">Status</th>
                  <th scope="col">Owner</th>
                  <th scope="col" className={styles.num}>
                    Effort
                  </th>
                </tr>
              </thead>
              <tbody>
                {findings.items.map((f) => (
                  <tr key={f.id}>
                    <td>{SEVERITY_LABEL[f.severity]}</td>
                    <td>
                      {f.title}
                      <small>{f.ruleId}</small>
                    </td>
                    <td>
                      <span className={styles.mono}>{f.objectName}</span>
                      <small>
                        {OBJECT_TYPE_LABEL[f.objectType] ?? f.objectType}
                        {f.package ? `, ${f.package}` : ''}
                      </small>
                    </td>
                    <td>{f.status ? STATUS_SHORT[f.status] : ''}</td>
                    <td>{f.assignee?.name ?? ''}</td>
                    <td className={styles.num}>{formatHours(f.effortHours)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <footer className={styles.foot}>
          Generated by Migrax AI on {formatDate(generated)}. Findings are an assessment aid; review them with
          an SAP expert before planning work.
        </footer>
      </article>
    </>
  );
}
