import {
  BOARD_COLUMNS,
  type Changes,
  DISPOSITIONS,
  SEVERITIES,
  type FindingListItem,
  type Scan,
  type ScanSummary,
  type StatusCounts,
} from '@migrax/contracts';
import Link from 'next/link';
import { Alert } from '@/components/ui/Alert';
import { CheckList } from '@/components/ui/CheckList';
import { BarList } from '@/components/ui/BarList';
import { EmptyState } from '@/components/ui/EmptyState';
import { SeverityLabel } from '@/components/ui/SeverityLabel';
import { StatTile } from '@/components/ui/StatTile';
import {
  DISPOSITION_LABEL,
  DISPOSITION_SHORT,
  eccRelease,
  formatHours,
  formatNumber,
  SEVERITY_LABEL,
} from '@/lib/format';
import styles from './ScanOverview.module.css';

const actionable = (s: ScanSummary) => s.findings - s.byCertainty.none;

/** Headline numbers, readiness checks and where to start, for a finished scan. */
export function ScanOverview({
  scan,
  top,
  counts,
  changes,
}: {
  scan: Scan & { summary: ScanSummary };
  top: FindingListItem[];
  /** Workflow status counts of this scan's findings. */
  counts: StatusCounts;
  /** Comparison with the previous scan, for the "resolved since" line. */
  changes: Changes;
}) {
  const statusCount = (list: readonly (keyof StatusCounts['byStatus'])[]) =>
    list.reduce((n, v) => n + counts.byStatus[v], 0);
  const s = scan.summary;
  const open = actionable(s);
  const blockers = scan.prechecks.filter((p) => p.level === 'blocker');
  const otherChecks = scan.prechecks.filter((p) => p.level !== 'blocker');
  const findingsHref = `/scans/${scan.id}/findings`;

  return (
    <div className={styles.overview}>
      {blockers.map((p) => (
        <Alert key={p.id} title={`Conversion blocker: ${p.title}`}>
          {p.message}
        </Alert>
      ))}

      <div className={styles.tiles}>
        <StatTile
          label="Findings to resolve"
          value={formatNumber(open)}
          hint={`${formatNumber(s.bySeverity.critical)} critical · ${formatNumber(s.byCertainty.potential)} need review`}
          tone={s.bySeverity.critical > 0 ? 'alert' : undefined}
        />
        <StatTile
          label="Estimated effort"
          value={formatHours(s.effortHours)}
          hint="Rough guide, before expert review"
        />
        <StatTile
          label="Custom objects affected"
          value={`${formatNumber(s.objectsAffected)} of ${formatNumber(s.objectsScanned)}`}
          hint={`${formatNumber(Math.max(0, s.objectsScanned - s.objectsAffected))} need no work`}
        />
        <StatTile
          label="Retire candidates"
          value={formatNumber(s.retireCandidates)}
          hint="Affected code that never ran"
        />
      </div>

      {s.retireCandidates > 0 && (
        <Alert tone="info" title="Do not fix what nobody uses.">
          {formatNumber(s.retireCandidates)} affected {s.retireCandidates === 1 ? 'object' : 'objects'} never
          ran in the usage period. Check with the business, then retire instead of fixing.{' '}
          <Link href={`${findingsHref}?disposition=retire`}>Review retire candidates</Link>
        </Alert>
      )}

      {otherChecks.length > 0 && (
        <section className={styles.card} aria-labelledby="checks-title">
          <h2 id="checks-title">Readiness checks</h2>
          <CheckList checks={otherChecks} />
        </section>
      )}

      {open === 0 ? (
        <EmptyState title="No changes needed">
          None of the {formatNumber(s.objectsScanned)} scanned objects is affected by the{' '}
          {scan.catalogue?.rules ?? ''} rules in the catalogue. Unknown tables and fields are reported
          separately in the scan details below.
        </EmptyState>
      ) : (
        <div className={styles.split}>
          <section className={styles.card} aria-labelledby="top-title">
            <h2 id="top-title">Fix these first</h2>
            <p className={styles.muted}>
              Ranked by severity, how many objects depend on it, and how often it runs.
            </p>
            <ol className={styles.top}>
              {top.slice(0, 5).map((f) => (
                <li key={f.id}>
                  <Link href={`/findings/${f.id}`}>
                    <SeverityLabel severity={f.severity} />
                    <span className={styles.topText}>
                      <strong>{f.title}</strong>
                      <small>
                        {f.objectName} · {f.ruleId}
                      </small>
                    </span>
                    <em>{formatHours(f.effortHours)}</em>
                  </Link>
                </li>
              ))}
            </ol>
            <p className={styles.more}>
              <Link href={findingsHref}>See all {formatNumber(open)} findings</Link>
            </p>
          </section>
          <section className={styles.card} aria-labelledby="sev-title">
            <h2 id="sev-title">Findings by severity</h2>
            <BarList
              label="Findings by severity"
              items={SEVERITIES.map((k) => ({
                key: k,
                label: <SeverityLabel severity={k} />,
                text: SEVERITY_LABEL[k],
                value: s.bySeverity[k],
                href: `${findingsHref}?severity=${k}`,
                tone: k,
              }))}
            />
            <h2 className={styles.second}>What to do</h2>
            <BarList
              label="Findings by recommended action"
              items={DISPOSITIONS.filter((d) => d !== 'none').map((d) => ({
                key: d,
                label: DISPOSITION_SHORT[d],
                text: DISPOSITION_LABEL[d],
                value: s.byDisposition[d],
                href: `${findingsHref}?disposition=${d}`,
              }))}
            />
            <h2 className={styles.second}>Progress</h2>
            <BarList
              label="Findings by status"
              items={BOARD_COLUMNS.map((c) => ({
                key: c.id,
                // The full title is cut off in this narrow card; it stays in the tooltip and accessible name.
                label: c.id === 'waiting' ? 'Awaiting re-scan' : c.title,
                text: c.title,
                value: statusCount(c.statuses),
                href: `${findingsHref}?status=${c.statuses.join(',')}`,
              }))}
            />
            {changes.previousScan && (
              <p className={styles.progressNote}>
                {changes.counts.resolved > 0 ? (
                  <>
                    {formatNumber(changes.counts.resolved)} resolved and {formatNumber(changes.counts.new)}{' '}
                    new since scan #{changes.previousScan.number}.{' '}
                  </>
                ) : (
                  <>
                    {formatNumber(changes.counts.new)} new since scan #{changes.previousScan.number}.{' '}
                  </>
                )}
                <Link href={`/scans/${scan.id}/changes`}>See what changed</Link>
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

/** System, catalogue and dictionary versions plus parser warnings: needed to reproduce or question a result. */
export function ScanDetails({ scan }: { scan: Scan }) {
  return (
    <details className={styles.details}>
      <summary>
        Scan details
        {scan.warnings.length > 0 && (
          <span className={styles.count}>
            {formatNumber(scan.warnings.length)} {scan.warnings.length === 1 ? 'warning' : 'warnings'}
          </span>
        )}
      </summary>
      <dl className={styles.facts}>
        <div>
          <dt>System</dt>
          <dd>
            {[
              scan.system?.sid,
              scan.system?.release && eccRelease(scan.system.release),
              scan.system?.basisRelease && `Basis ${scan.system.basisRelease}`,
              scan.system?.database,
              scan.system?.unicode === false ? 'Non-Unicode' : scan.system?.unicode ? 'Unicode' : undefined,
            ]
              .filter(Boolean)
              .join(' · ') || 'Not provided in the export'}
          </dd>
        </div>
        <div>
          <dt>Root package</dt>
          <dd>{scan.rootPackage ?? 'All packages in the export'}</dd>
        </div>
        <div>
          <dt>Rule catalogue</dt>
          <dd>{scan.catalogue ? `${scan.catalogue.rules} rules · version ${scan.catalogue.hash}` : '—'}</dd>
        </div>
        <div>
          <dt>Reference dictionaries</dt>
          <dd>
            {scan.dictionary
              ? `${scan.dictionary.source} → ${scan.dictionary.target}`
              : 'Not loaded: removed tables and fields could not be checked'}
          </dd>
        </div>
        <div>
          <dt>Usage data</dt>
          <dd>{scan.hasSeparateExtract ? 'Separate extract.json' : 'From the export (if present)'}</dd>
        </div>
        <div>
          <dt>File checksum (SHA-256)</dt>
          <dd className={styles.mono}>{scan.sourceSha256}</dd>
        </div>
      </dl>
      {scan.warnings.length > 0 && (
        <>
          <h3>Warnings</h3>
          <p className={styles.muted}>
            Files the scanner could not fully read. Findings in these files may be incomplete.
          </p>
          <ul className={styles.warnings}>
            {scan.warnings.map((w, i) => (
              <li key={i}>
                {w.file && <code>{w.file}</code>} {w.message}
              </li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}
