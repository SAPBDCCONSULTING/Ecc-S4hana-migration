import type { Disposition, Finding, Occurrence } from '@migrax/contracts';
import Link from 'next/link';
import { Badge } from '@/components/ui/Badge';
import { SeverityLabel } from '@/components/ui/SeverityLabel';
import {
  CERTAINTY_LABEL,
  DISPOSITION_LABEL,
  formatHours,
  formatNumber,
  OBJECT_TYPE_LABEL,
} from '@/lib/format';
import { CERTAINTY_TONE } from '@/features/scans/tones';
import styles from './FindingDetail.module.css';

const SHOWN_FIRST = 20;

/** Only http(s) links from catalogue data are rendered, so a bad rule file cannot inject a javascript: URL. */
function safeUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

const paragraphs = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

const ACTION_HINT: Record<Disposition, string> = {
  fix: 'A suggested change is shown next to each place in the code. Review it before applying.',
  manual: 'There is no safe automatic change. A developer needs to adapt the code.',
  retire:
    'This object never ran in the usage period. Confirm with the business, then delete it instead of fixing it.',
  none: 'Informational only: nothing needs to change.',
};

const FIX_WITHOUT_CODE =
  'The standard change is described below. Apply it at each place listed under Where it occurs.';

function OccurrenceItem({ o }: { o: Occurrence }) {
  return (
    <li className={styles.occurrence}>
      <div className={styles.where}>
        <code>
          {o.file}:{o.line}
        </code>
        <span>
          {o.target}
          {o.access ? ` · ${o.access}` : ''}
        </span>
      </div>
      {o.suggestion ? (
        <div className={styles.compare}>
          <figure>
            <figcaption>Current</figcaption>
            <pre className={styles.before}>
              <code>{o.snippet}</code>
            </pre>
          </figure>
          <figure>
            <figcaption>Suggested</figcaption>
            <pre className={styles.after}>
              <code>{o.suggestion}</code>
            </pre>
          </figure>
        </div>
      ) : (
        <pre>
          <code>{o.snippet}</code>
        </pre>
      )}
    </li>
  );
}

export function FindingBadges({ finding }: { finding: Finding }) {
  return (
    <div className={styles.badges}>
      <SeverityLabel severity={finding.severity} />
      <Badge tone={CERTAINTY_TONE[finding.certainty]}>{CERTAINTY_LABEL[finding.certainty]}</Badge>
      <Badge tone={finding.disposition === 'retire' ? 'good' : 'neutral'}>
        {DISPOSITION_LABEL[finding.disposition]}
      </Badge>
    </div>
  );
}

export function FindingDetail({ finding: f }: { finding: Finding }) {
  const source = safeUrl(f.source.url);
  const first = f.occurrences.slice(0, SHOWN_FIRST);
  const rest = f.occurrences.slice(SHOWN_FIRST);
  const truncated = f.occurrenceCount > f.occurrences.length;
  const replacements = Object.entries(f.fix.replacements);
  const hasSuggestion = f.occurrences.some((o) => o.suggestion);

  return (
    <div className={styles.layout}>
      <div className={styles.main}>
        <section className={styles.card} aria-labelledby="what-title">
          <h2 id="what-title">What changed in S/4HANA</h2>
          {paragraphs(f.description).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </section>

        <section className={styles.card} aria-labelledby="todo-title">
          <h2 id="todo-title">What to do</h2>
          <p className={styles.action}>
            <strong>{DISPOSITION_LABEL[f.disposition]}.</strong>{' '}
            {f.disposition === 'fix' && !hasSuggestion ? FIX_WITHOUT_CODE : ACTION_HINT[f.disposition]}
          </p>
          {paragraphs(f.fix.summary).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
          {replacements.length > 0 && (
            <table className={styles.replacements}>
              <caption>Replacements</caption>
              <thead>
                <tr>
                  <th scope="col">ECC</th>
                  <th scope="col">S/4HANA</th>
                </tr>
              </thead>
              <tbody>
                {replacements.map(([from, to]) => (
                  <tr key={from}>
                    <td>
                      <code>{from}</code>
                    </td>
                    <td>{to ? <code>{to}</code> : <em className={styles.muted}>remove</em>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className={styles.card} aria-labelledby="where-title">
          <h2 id="where-title">
            Where it occurs <span className={styles.count}>{formatNumber(f.occurrenceCount)}</span>
          </h2>
          {truncated && (
            <p className={styles.muted}>
              Showing the first {formatNumber(f.occurrences.length)} of {formatNumber(f.occurrenceCount)}{' '}
              places.
            </p>
          )}
          {f.occurrences.length === 0 ? (
            <p className={styles.muted}>
              This finding comes from the object&rsquo;s definition, not from a line of code.
            </p>
          ) : (
            <>
              <ol className={styles.occurrences}>
                {first.map((o, i) => (
                  <OccurrenceItem key={`${o.file}:${o.line}:${i}`} o={o} />
                ))}
              </ol>
              {rest.length > 0 && (
                <details className={styles.more}>
                  <summary>Show {formatNumber(rest.length)} more</summary>
                  <ol className={styles.occurrences} start={SHOWN_FIRST + 1}>
                    {rest.map((o, i) => (
                      <OccurrenceItem key={`${o.file}:${o.line}:${i}`} o={o} />
                    ))}
                  </ol>
                </details>
              )}
            </>
          )}
        </section>
      </div>

      <aside className={styles.side} aria-label="Finding facts">
        <section className={styles.card}>
          <h2>Object</h2>
          <p className={styles.object}>
            {f.objectId ? <Link href={`/objects/${f.objectId}`}>{f.objectName}</Link> : f.objectName}
          </p>
          <dl className={styles.facts}>
            <dt>Type</dt>
            <dd>{OBJECT_TYPE_LABEL[f.objectType] ?? f.objectType}</dd>
            <dt>Package</dt>
            <dd>{f.package || '—'}</dd>
          </dl>
        </section>

        <section className={styles.card}>
          <h2>Impact</h2>
          <dl className={styles.facts}>
            <dt>Used by</dt>
            <dd>
              {f.dependents.total === 0
                ? 'No other objects'
                : `${formatNumber(f.dependents.direct)} directly, ${formatNumber(f.dependents.total)} in total`}
            </dd>
            <dt>Usage</dt>
            <dd>
              {f.usage === null
                ? 'Unknown (no usage data)'
                : f.usage.runs === 0
                  ? 'Never ran'
                  : `${formatNumber(f.usage.runs)} runs${f.usage.lastRun ? `, last on ${f.usage.lastRun}` : ''}`}
            </dd>
            <dt>Effort</dt>
            <dd>{formatHours(f.effortHours)}</dd>
            <dt>Priority</dt>
            <dd>{formatNumber(f.score)}</dd>
          </dl>
        </section>

        {f.targets.length > 0 && (
          <section className={styles.card}>
            <h2>Affects</h2>
            <ul className={styles.targets}>
              {f.targets.map((t) => (
                <li key={t}>
                  <code>{t}</code>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className={styles.card}>
          <h2>Rule</h2>
          <dl className={styles.facts}>
            <dt>Rule</dt>
            <dd>
              {f.ruleId} (version {f.ruleVersion})
            </dd>
            <dt>Area</dt>
            <dd>{f.area}</dd>
            <dt>Source</dt>
            <dd>
              {source ? (
                <a href={source} target="_blank" rel="noopener noreferrer">
                  {f.source.title}
                  <span className="visually-hidden"> (opens in a new tab)</span>
                </a>
              ) : (
                f.source.title
              )}
            </dd>
            {f.source.note && (
              <>
                <dt>SAP Note</dt>
                <dd>{f.source.note}</dd>
              </>
            )}
          </dl>
        </section>
      </aside>
    </div>
  );
}
