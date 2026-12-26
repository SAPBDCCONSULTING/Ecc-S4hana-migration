'use client';

import {
  MAX_SCOPE_PACKAGES,
  PACKAGE_NAME_PATTERN,
  type Project,
  type ScanScope,
  SCOPE_GROUPS,
  type ScopeGroup,
} from '@migrax/contracts';
import { useRouter } from 'next/navigation';
import { type FormEvent, useId, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { GROUP_LABEL } from '@/features/setup/scope-labels';
import { scopeText } from '@/features/setup/ScopeSummary';
import { apiSend } from '@/lib/api-client';
import { ApiRequestError } from '@/lib/api-error';
import styles from './Settings.module.css';

/** Package names as typed: one per line, or separated by commas or spaces; upper-cased, duplicates removed. */
const parsePackages = (text: string) => [
  ...new Set(
    text
      .split(/[\s,;]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean),
  ),
];

/** The scope a form state stands for; null when it is everything (all groups, all packages). */
function toScope(groups: Set<ScopeGroup>, all: boolean, packages: string[]): ScanScope | null {
  if (all && groups.size === SCOPE_GROUPS.length) return null;
  return { packages: all ? null : [...packages].sort(), groups: SCOPE_GROUPS.filter((g) => groups.has(g)) };
}

/** Compares field by field: the server stores scopes as jsonb, which does not keep key order. */
function sameScope(a: ScanScope | null, b: ScanScope | null): boolean {
  if (a === null || b === null) return a === b;
  const list = (x: readonly string[] | null) => (x === null ? null : [...x].sort().join(','));
  return list(a.packages) === list(b.packages) && list(a.groups) === list(b.groups);
}

/** Default scope for the next scan. The setup wizard offers it after the next upload. */
export function ScopeForm({ project }: { project: Project }) {
  const router = useRouter();
  const ids = useId();
  const saved = project.scope;
  const [groups, setGroups] = useState(() => new Set<ScopeGroup>(saved?.groups ?? SCOPE_GROUPS));
  const [all, setAll] = useState(!saved?.packages);
  const [text, setText] = useState(saved?.packages?.join('\n') ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);

  const packages = parsePackages(text);
  const next = toScope(groups, all, packages);
  const dirty = !sameScope(next, saved);

  function validate(): string | null {
    if (groups.size === 0) return 'Choose at least one kind of object.';
    if (all) return null;
    if (packages.length === 0) return 'List at least one package, or choose all packages.';
    if (packages.length > MAX_SCOPE_PACKAGES) return `List at most ${MAX_SCOPE_PACKAGES} packages.`;
    const invalid = packages.filter((p) => !PACKAGE_NAME_PATTERN.test(p));
    if (invalid.length) {
      return `Not valid package names: ${invalid.slice(0, 5).join(', ')}${invalid.length > 5 ? ' …' : ''}. Package names have at most 30 letters, digits, _, $ or /.`;
    }
    return null;
  }

  async function save(scope: ScanScope | null) {
    setSaving(true);
    setDone(false);
    setError(null);
    try {
      await apiSend<Project>('PATCH', `/projects/${project.id}`, { scope });
      setDone(true);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save the scope. Try again.');
    } finally {
      setSaving(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const found = validate();
    setProblem(found);
    if (!found && dirty) void save(next);
  }

  function reset() {
    setGroups(new Set(SCOPE_GROUPS));
    setAll(true);
    setText('');
    setProblem(null);
    if (saved !== null) void save(null);
  }

  const edited = () => {
    setDone(false);
    setProblem(null);
  };
  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate>
      <p className={styles.current}>
        Next scan: <strong>{scopeText(saved)}</strong>
      </p>
      {error && <Alert>{error}</Alert>}

      <fieldset className={styles.fieldset}>
        <legend>What to analyse</legend>
        {SCOPE_GROUPS.map((g) => (
          <label key={g} className={styles.check}>
            <input
              type="checkbox"
              checked={groups.has(g)}
              onChange={() => {
                const copy = new Set(groups);
                if (copy.has(g)) copy.delete(g);
                else copy.add(g);
                setGroups(copy);
                edited();
              }}
            />
            <span>
              <strong>{GROUP_LABEL[g].title}</strong>
              <small>{GROUP_LABEL[g].text}</small>
            </span>
          </label>
        ))}
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend>Packages</legend>
        <label className={styles.check}>
          <input
            type="radio"
            name={`${ids}-packages`}
            checked={all}
            onChange={() => {
              setAll(true);
              edited();
            }}
          />
          <span>
            <strong>All packages</strong>
            <small>Including packages that appear in later exports</small>
          </span>
        </label>
        <label className={styles.check}>
          <input
            type="radio"
            name={`${ids}-packages`}
            checked={!all}
            onChange={() => {
              setAll(false);
              edited();
            }}
          />
          <span>
            <strong>Only these packages</strong>
            <small>Packages that are not in the next export are skipped</small>
          </span>
        </label>
        {!all && (
          <div className={styles.packages}>
            <label htmlFor={`${ids}-list`}>Package names, one per line or separated by commas</label>
            <textarea
              id={`${ids}-list`}
              rows={5}
              value={text}
              spellCheck={false}
              autoCapitalize="characters"
              aria-describedby={problem ? `${ids}-problem` : undefined}
              aria-invalid={problem ? true : undefined}
              onChange={(e) => {
                setText(e.target.value);
                edited();
              }}
            />
            <small>
              {packages.length} {packages.length === 1 ? 'package' : 'packages'}
            </small>
          </div>
        )}
      </fieldset>

      {problem && (
        <p id={`${ids}-problem`} className={styles.problem} role="alert">
          {problem}
        </p>
      )}
      <div className={styles.actions}>
        <Button type="submit" variant="primary" loading={saving} disabled={!dirty}>
          Save scope
        </Button>
        <Button type="button" variant="ghost" onClick={reset} disabled={saving || saved === null}>
          Reset to everything
        </Button>
        <p className={styles.saved} role="status">
          {done && !dirty ? 'Saved.' : ''}
        </p>
      </div>
    </form>
  );
}
