import type { ScanObjectDetail } from '@migrax/contracts';
import Link from 'next/link';
import { Alert } from '@/components/ui/Alert';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatTile } from '@/components/ui/StatTile';
import { FindingsTable } from '@/features/scans/FindingsResults';
import { formatNumber } from '@/lib/format';
import styles from './ObjectDetail.module.css';

function Related({
  title,
  items,
  total,
  empty,
}: {
  title: string;
  items: ScanObjectDetail['uses'];
  total: number;
  empty: string;
}) {
  return (
    <section className={styles.card} aria-label={title}>
      <h2>
        {title} <span className={styles.count}>{formatNumber(total)}</span>
      </h2>
      {items.length === 0 ? (
        <p className={styles.muted}>{empty}</p>
      ) : (
        <>
          <ul className={styles.related}>
            {items.map((r) => (
              <li key={r.objectKey}>
                {/* Objects outside the export (SAP standard, other packages) have no page of their own. */}
                {r.id ? <Link href={`/objects/${r.id}`}>{r.objectKey}</Link> : <span>{r.objectKey}</span>}
              </li>
            ))}
          </ul>
          {total > items.length && (
            <p className={styles.muted}>
              Showing {formatNumber(items.length)} of {formatNumber(total)}.
            </p>
          )}
        </>
      )}
    </section>
  );
}

export function ObjectDetail({ object: o }: { object: ScanObjectDetail }) {
  const runs = o.runs === null ? 'Unknown' : o.runs === 0 ? 'Never' : formatNumber(o.runs);
  return (
    <div className={styles.stack}>
      {o.unreadable && (
        <Alert tone="warn" title="The source of this object could not be read.">
          Findings for it may be incomplete. Check the scan warnings for the file and the reason.
        </Alert>
      )}

      <div className={styles.tiles}>
        <StatTile
          label="Findings"
          value={formatNumber(o.findingCount)}
          tone={o.maxSeverity === 'critical' ? 'alert' : undefined}
          hint={o.findingCount === 0 ? 'No work needed' : undefined}
        />
        <StatTile label="Runs" value={runs} hint={o.lastRun ? `Last on ${o.lastRun}` : undefined} />
        <StatTile
          label="Used by"
          value={formatNumber(o.dependentsTotal)}
          hint="Objects, directly or indirectly"
        />
        <StatTile label="Lines of code" value={o.loc ? formatNumber(o.loc) : '—'} />
      </div>

      <section aria-labelledby="obj-findings-title">
        <h2 id="obj-findings-title" className={styles.sectionTitle}>
          Findings
        </h2>
        {o.findings.length === 0 ? (
          <EmptyState title="Nothing to change">No rule in the catalogue matched this object.</EmptyState>
        ) : (
          <div className={styles.tableCard}>
            <FindingsTable items={o.findings} label={`Findings for ${o.name}`} />
            {o.findingCount > o.findings.length && (
              <p className={styles.muted}>
                Showing the {formatNumber(o.findings.length)} highest-priority of{' '}
                {formatNumber(o.findingCount)} findings.
              </p>
            )}
          </div>
        )}
      </section>

      {o.fields && o.fields.length > 0 && (
        <section className={styles.card} aria-labelledby="fields-title">
          <h2 id="fields-title">
            Fields <span className={styles.count}>{formatNumber(o.fields.length)}</span>
          </h2>
          <div className={styles.scroll} tabIndex={0} role="region" aria-label="Fields">
            <table className={styles.fields}>
              <thead>
                <tr>
                  <th scope="col">Field</th>
                  <th scope="col">Key</th>
                  <th scope="col">Data element</th>
                  <th scope="col">Type</th>
                  <th scope="col" className={styles.num}>
                    Length
                  </th>
                  <th scope="col" className={styles.num}>
                    Decimals
                  </th>
                </tr>
              </thead>
              <tbody>
                {o.fields.map((f) => (
                  <tr key={f.name}>
                    <td className={styles.mono}>{f.name}</td>
                    <td>{f.key ? 'Yes' : ''}</td>
                    <td className={styles.mono}>{f.rollname ?? '—'}</td>
                    <td>{f.datatype ?? '—'}</td>
                    <td className={styles.num}>{f.length ?? '—'}</td>
                    <td className={styles.num}>{f.decimals ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className={styles.split}>
        <Related
          title="Uses"
          items={o.uses}
          total={o.usesTotal}
          empty="This object does not use other custom objects."
        />
        <Related
          title="Used by"
          items={o.usedBy}
          total={o.usedByTotal}
          empty="No other object in the export uses this one."
        />
      </div>

      {o.files.length > 0 && (
        <details className={styles.card}>
          <summary>Source files in the export ({formatNumber(o.files.length)})</summary>
          <ul className={styles.files}>
            {o.files.map((f) => (
              <li key={f}>
                <code>{f}</code>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
