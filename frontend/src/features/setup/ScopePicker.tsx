'use client';

import {
  type Inspection,
  type Scan,
  type ScanScope,
  SCOPE_GROUPS,
  type ScopeGroup,
  type StartScanInput,
} from '@migrax/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useMemo, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button, ButtonLink } from '@/components/ui/Button';
import { apiSend } from '@/lib/api-client';
import { ApiRequestError } from '@/lib/api-error';
import { formatNumber } from '@/lib/format';
import setup from './Setup.module.css';
import styles from './ScopePicker.module.css';

const GROUP_LABEL: Record<ScopeGroup, { title: string; text: string }> = {
  dictionary: { title: 'Tables and dictionary', text: 'Custom tables, data elements, domains, views' },
  code: { title: 'ABAP code', text: 'Programs, classes, function groups, enhancements' },
  cds: { title: 'CDS views', text: 'Definitions and the tables they read' },
};

/** Long package lists are filtered; only this many matches are drawn at once. */
const MAX_SHOWN = 200;

type Mode = 'all' | 'some';

function initialSelection(inspection: Inspection, saved: ScanScope | null) {
  const present = new Set(inspection.packages.map((p) => p.name));
  const kept = saved?.packages?.filter((p) => present.has(p)) ?? [];
  // A saved list that matches nothing in this export falls back to everything rather than an empty scope.
  const mode: Mode = saved?.packages && kept.length > 0 ? 'some' : 'all';
  return {
    mode,
    packages: new Set(mode === 'some' ? kept : inspection.packages.map((p) => p.name)),
    groups: new Set<ScopeGroup>(saved?.groups ?? SCOPE_GROUPS),
    known: saved?.packages ? new Set(saved.packages) : null,
  };
}

/** Setup step 4: choose object types and packages, see how much will be scanned, start the scan. */
export function ScopePicker({
  projectId,
  uploadId,
  inspection,
  savedScope,
  acknowledged,
  backHref,
  disabledReason,
}: {
  projectId: string;
  uploadId: string;
  inspection: Inspection;
  savedScope: ScanScope | null;
  acknowledged: boolean;
  backHref: string;
  disabledReason?: string;
}) {
  const router = useRouter();
  const id = useId();
  const initial = useMemo(() => initialSelection(inspection, savedScope), [inspection, savedScope]);
  const [mode, setMode] = useState<Mode>(initial.mode);
  const [packages, setPackages] = useState(initial.packages);
  const [groups, setGroups] = useState(initial.groups);
  const [filter, setFilter] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ message: string; code: string } | null>(null);

  const matches = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q
      ? inspection.packages.filter(
          (p) => p.name.toLowerCase().includes(q) || p.description?.toLowerCase().includes(q),
        )
      : inspection.packages;
  }, [filter, inspection.packages]);

  const selectedObjects = inspection.packagesTruncated
    ? [...groups].reduce((n, g) => n + inspection.groups[g], 0)
    : inspection.packages
        .filter((p) => mode === 'all' || packages.has(p.name))
        .reduce((n, p) => n + [...groups].reduce((m, g) => m + p.groups[g], 0), 0);
  const problem =
    groups.size === 0
      ? 'Select at least one object type.'
      : mode === 'some' && packages.size === 0
        ? 'Select at least one package.'
        : selectedObjects === 0
          ? 'The selected packages contain none of the selected object types.'
          : null;

  const toggleGroup = (g: ScopeGroup) =>
    setGroups((prev) => {
      const next = new Set(prev);
      if (next.has(g)) next.delete(g);
      else next.add(g);
      return next;
    });
  const togglePackage = (name: string) =>
    setPackages((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  const setMany = (names: string[], on: boolean) =>
    setPackages((prev) => {
      const next = new Set(prev);
      for (const n of names) {
        if (on) next.add(n);
        else next.delete(n);
      }
      return next;
    });

  async function start() {
    if (problem || disabledReason) return;
    setSubmitting(true);
    setError(null);
    const body: StartScanInput = {
      uploadId,
      scope: {
        packages: mode === 'all' || inspection.packagesTruncated ? null : [...packages],
        groups: SCOPE_GROUPS.filter((g) => groups.has(g)),
      },
      acknowledgeBlockers: acknowledged,
    };
    try {
      const scan = await apiSend<Scan>('POST', `/projects/${projectId}/scans`, body);
      router.push(`/scans/${scan.id}`);
    } catch (err) {
      setSubmitting(false);
      setError(
        err instanceof ApiRequestError
          ? { message: err.message, code: err.code }
          : { message: 'Could not start the scan. Try again.', code: 'UNKNOWN' },
      );
    }
  }

  const shown = matches.slice(0, MAX_SHOWN);

  return (
    <div className={setup.panel}>
      <h2>What should be analysed?</h2>
      <p className={setup.lead}>
        Only the selected object types and packages are scanned. Your choice is saved for the next scan of
        this project.
      </p>

      <fieldset className={setup.choices}>
        <legend>Object types</legend>
        {SCOPE_GROUPS.map((g) => (
          <label key={g} className={setup.choice}>
            <input type="checkbox" checked={groups.has(g)} onChange={() => toggleGroup(g)} />
            <span className={setup.choiceHead}>
              <strong>{GROUP_LABEL[g].title}</strong>
              <Badge tone={groups.has(g) ? 'info' : 'neutral'}>{formatNumber(inspection.groups[g])}</Badge>
            </span>
            <small>{GROUP_LABEL[g].text}</small>
          </label>
        ))}
      </fieldset>

      {inspection.packagesTruncated ? (
        <Alert tone="info" title="All packages are scanned">
          This export has more packages than can be listed here, so every package is included. Export fewer
          packages per file to choose them individually.
        </Alert>
      ) : (
        <fieldset className={styles.packages}>
          <legend>Packages</legend>
          <div className={styles.modes}>
            <label className={setup.choice}>
              <input
                type="radio"
                name={`${id}-mode`}
                checked={mode === 'all'}
                onChange={() => setMode('all')}
              />
              <strong>All packages ({formatNumber(inspection.packages.length)})</strong>
              <small>Packages added in later exports are included automatically.</small>
            </label>
            <label className={setup.choice}>
              <input
                type="radio"
                name={`${id}-mode`}
                checked={mode === 'some'}
                onChange={() => setMode('some')}
              />
              <strong>Choose packages</strong>
              <small>
                {mode === 'some'
                  ? `${formatNumber(packages.size)} of ${formatNumber(inspection.packages.length)} selected`
                  : 'Pick the packages that are part of this conversion.'}
              </small>
            </label>
          </div>

          {mode === 'some' && (
            <div className={styles.picker}>
              <div className={styles.tools}>
                {inspection.packages.length > 8 && (
                  <input
                    type="search"
                    className={styles.filter}
                    placeholder="Filter packages"
                    aria-label="Filter packages by name or description"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                )}
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() =>
                    setMany(
                      matches.map((p) => p.name),
                      true,
                    )
                  }
                >
                  {filter ? 'Select matches' : 'Select all'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() =>
                    setMany(
                      matches.map((p) => p.name),
                      false,
                    )
                  }
                >
                  {filter ? 'Clear matches' : 'Clear all'}
                </Button>
              </div>
              {matches.length === 0 ? (
                <p className={styles.none}>No package matches “{filter}”.</p>
              ) : (
                <ul className={styles.list} aria-label="Packages">
                  {shown.map((p) => (
                    <li key={p.name}>
                      <label>
                        <input
                          type="checkbox"
                          checked={packages.has(p.name)}
                          onChange={() => togglePackage(p.name)}
                        />
                        <span className={styles.pkgHead}>
                          <span className={styles.pkgName}>{p.name}</span>
                          {initial.known && !initial.known.has(p.name) && <Badge tone="warn">New</Badge>}
                        </span>
                        <span className={styles.pkgText}>{p.description ?? ''}</span>
                        <span className={styles.pkgCount}>
                          {formatNumber(p.objects)} {p.objects === 1 ? 'object' : 'objects'}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              {matches.length > MAX_SHOWN && (
                <p className={styles.none}>
                  Showing {MAX_SHOWN} of {formatNumber(matches.length)} matching packages. Filter to find
                  others; “{filter ? 'Select matches' : 'Select all'}” includes all{' '}
                  {formatNumber(matches.length)}.
                </p>
              )}
            </div>
          )}
        </fieldset>
      )}

      <p className={styles.summary} aria-live="polite">
        {problem ? (
          <span className={styles.problem}>{problem}</span>
        ) : (
          <>
            <strong>{formatNumber(selectedObjects)}</strong> of {formatNumber(inspection.objects)} objects
            will be analysed.
          </>
        )}
      </p>

      {error && (
        <Alert title="The scan could not be started">
          {error.message}{' '}
          {error.code === 'PRECHECKS_NOT_ACKNOWLEDGED' && <Link href={backHref}>Review the pre-checks</Link>}
          {(error.code === 'UPLOAD_EXPIRED' || error.code === 'NOT_FOUND') && (
            <Link href={`/projects/${projectId}/scans/new`}>Upload the export again</Link>
          )}
        </Alert>
      )}
      {disabledReason && <Alert tone="info">{disabledReason}</Alert>}

      <div className={setup.actions}>
        <ButtonLink href={backHref} variant="ghost">
          Back to pre-checks
        </ButtonLink>
        <Button
          type="button"
          variant="primary"
          loading={submitting}
          disabled={Boolean(problem) || Boolean(disabledReason)}
          onClick={start}
        >
          Start scan
        </Button>
      </div>
    </div>
  );
}
