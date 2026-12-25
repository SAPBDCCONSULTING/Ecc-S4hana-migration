'use client';

import { SEVERITIES, type FindingFacets } from '@migrax/contracts';
import { useEffect, useId, useRef, useState } from 'react';
import {
  CERTAINTY_LABEL,
  DISPOSITION_LABEL,
  formatNumber,
  OBJECT_TYPE_LABEL,
  SEVERITY_LABEL,
} from '@/lib/format';
import { STATUS_SHORT } from '@/features/workflow/status';
import { clearedFilters, hasActiveFilters, type FindingFilters, type FindingsView } from './findings-query';
import styles from './FindingFilterBar.module.css';

const SEARCH_DEBOUNCE_MS = 350;

/** Status choices: single statuses plus the board's "waiting" column, in workflow order. */
const STATUS_CHOICES: { value: string; label: string }[] = [
  { value: 'open', label: STATUS_SHORT.open },
  { value: 'in_progress', label: STATUS_SHORT.in_progress },
  { value: 'fixed,retired', label: 'Waiting for re-scan' },
  { value: 'fixed', label: STATUS_SHORT.fixed },
  { value: 'retired', label: STATUS_SHORT.retired },
  { value: 'verified', label: STATUS_SHORT.verified },
  { value: 'dismissed', label: STATUS_SHORT.dismissed },
];

export function FindingFilterBar({
  filters,
  facets,
  view = 'list',
  onChange,
}: {
  filters: FindingFilters;
  facets: FindingFacets;
  view?: FindingsView;
  onChange: (next: FindingFilters) => void;
}) {
  const id = useId();
  const advancedActive = Boolean(
    filters.assignee ||
    filters.area ||
    filters.ruleId ||
    filters.package ||
    filters.objectType ||
    filters.certainty.length ||
    filters.includeInfo,
  );
  const [showMore, setShowMore] = useState(advancedActive);
  const [text, setText] = useState(filters.q ?? '');
  const pushed = useRef(filters.q ?? '');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Follow the URL when it changes from outside the search box (Clear filters, back button).
  useEffect(() => {
    const q = filters.q ?? '';
    if (q !== pushed.current) {
      pushed.current = q;
      setText(q);
    }
  }, [filters.q]);
  useEffect(() => () => clearTimeout(timer.current), []);

  function onSearch(value: string) {
    setText(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const q = value.trim().slice(0, 100);
      pushed.current = q;
      onChange({ ...filters, q: q || undefined });
    }, SEARCH_DEBOUNCE_MS);
  }

  const count = (list: { value: string; count: number }[], value: string) =>
    list.find((f) => f.value === value)?.count ?? 0;
  const toggleSeverity = (s: string) =>
    onChange({
      ...filters,
      severity: filters.severity.includes(s)
        ? filters.severity.filter((x) => x !== s)
        : [...filters.severity, s],
    });
  const single = (key: 'certainty' | 'disposition', value: string) =>
    onChange({ ...filters, [key]: value ? [value] : [] });
  const text1 = (key: 'area' | 'ruleId' | 'package' | 'objectType', value: string) =>
    onChange({ ...filters, [key]: value || undefined });

  return (
    <div className={styles.bar} role="search" aria-label="Filter findings">
      <div className={styles.row}>
        <label className={styles.search}>
          <span className="visually-hidden">Search findings</span>
          <input
            type="search"
            value={text}
            onChange={(e) => onSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                clearTimeout(timer.current);
                const q = text.trim().slice(0, 100);
                pushed.current = q;
                onChange({ ...filters, q: q || undefined });
              }
            }}
            placeholder="Search object, rule, table or field"
            maxLength={100}
            autoComplete="off"
          />
        </label>

        <fieldset className={styles.chips}>
          <legend className="visually-hidden">Severity</legend>
          {SEVERITIES.map((s) => {
            const on = filters.severity.includes(s);
            return (
              <button
                key={s}
                type="button"
                className={`${styles.chip} ${styles[s]}`}
                aria-pressed={on}
                onClick={() => toggleSeverity(s)}
              >
                <i aria-hidden="true" />
                {SEVERITY_LABEL[s]}
                <span className={styles.chipCount}>{formatNumber(count(facets.severity, s))}</span>
              </button>
            );
          })}
        </fieldset>

        {view === 'list' && (
          <label className={styles.select}>
            <span>Status</span>
            <select
              value={filters.status.join(',')}
              onChange={(e) =>
                onChange({ ...filters, status: e.target.value ? e.target.value.split(',') : [] })
              }
            >
              <option value="">All statuses</option>
              {STATUS_CHOICES.map((c) => {
                const n = c.value.split(',').reduce((sum, v) => sum + count(facets.status, v), 0);
                return (
                  <option key={c.value} value={c.value}>
                    {c.label} ({formatNumber(n)})
                  </option>
                );
              })}
              {filters.status.length > 0 &&
                !STATUS_CHOICES.some((c) => c.value === filters.status.join(',')) && (
                  <option value={filters.status.join(',')}>Several statuses</option>
                )}
            </select>
          </label>
        )}

        <label className={styles.select}>
          <span>Action</span>
          <select
            value={filters.disposition[0] ?? ''}
            onChange={(e) => single('disposition', e.target.value)}
          >
            <option value="">All actions</option>
            {(['fix', 'manual', 'retire'] as const).map((d) => (
              <option key={d} value={d}>
                {DISPOSITION_LABEL[d]} ({formatNumber(count(facets.disposition, d))})
              </option>
            ))}
            {filters.includeInfo && (
              <option value="none">No action ({formatNumber(count(facets.disposition, 'none'))})</option>
            )}
          </select>
        </label>

        <label className={styles.select}>
          <span>Sort</span>
          <select
            value={filters.sort}
            onChange={(e) => onChange({ ...filters, sort: e.target.value as FindingFilters['sort'] })}
          >
            <option value="score">Priority</option>
            <option value="object">Object name</option>
            <option value="rule">Rule</option>
          </select>
        </label>

        <button
          type="button"
          className={styles.more}
          aria-expanded={showMore}
          aria-controls={`${id}-more`}
          onClick={() => setShowMore((v) => !v)}
        >
          {showMore ? 'Fewer filters' : 'More filters'}
        </button>
        {hasActiveFilters(filters) && (
          <button
            type="button"
            className={styles.clear}
            onClick={() => {
              clearTimeout(timer.current);
              pushed.current = '';
              setText('');
              onChange(clearedFilters(filters));
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      {showMore && (
        <div id={`${id}-more`} className={styles.row}>
          <label className={styles.select}>
            <span>Certainty</span>
            <select value={filters.certainty[0] ?? ''} onChange={(e) => single('certainty', e.target.value)}>
              <option value="">Any</option>
              {(['confirmed', 'potential'] as const).map((c) => (
                <option key={c} value={c}>
                  {CERTAINTY_LABEL[c]} ({formatNumber(count(facets.certainty, c))})
                </option>
              ))}
              {filters.includeInfo && <option value="none">{CERTAINTY_LABEL.none}</option>}
            </select>
          </label>
          <label className={styles.select}>
            <span>Owner</span>
            <select
              value={filters.assignee ?? ''}
              onChange={(e) => onChange({ ...filters, assignee: e.target.value || undefined })}
            >
              <option value="">Anyone</option>
              <option value="me">Me</option>
              <option value="none">Unassigned ({formatNumber(count(facets.assignee, 'none'))})</option>
              {facets.assignee
                .filter((a) => a.value !== 'none')
                .map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.name || 'Unknown user'} ({formatNumber(a.count)})
                  </option>
                ))}
              {filters.assignee &&
                !['me', 'none'].includes(filters.assignee) &&
                !facets.assignee.some((a) => a.value === filters.assignee) && (
                  <option value={filters.assignee}>Someone else (0)</option>
                )}
            </select>
          </label>
          <FacetSelect
            label="Area"
            value={filters.area}
            options={facets.area}
            onChange={(v) => text1('area', v)}
          />
          <FacetSelect
            label="Object type"
            value={filters.objectType}
            options={facets.objectType}
            format={(v) => OBJECT_TYPE_LABEL[v] ?? v}
            onChange={(v) => text1('objectType', v)}
          />
          <FacetSelect
            label="Rule"
            value={filters.ruleId}
            options={facets.rule}
            format={(v) => {
              const title = facets.rule.find((r) => r.value === v)?.title;
              return title ? `${v} · ${title}` : v;
            }}
            onChange={(v) => text1('ruleId', v)}
          />
          <FacetSelect
            label="Package"
            value={filters.package}
            options={facets.package}
            onChange={(v) => text1('package', v)}
          />
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={filters.includeInfo}
              onChange={(e) =>
                onChange({
                  ...filters,
                  includeInfo: e.target.checked,
                  // "No action" values are only valid while those findings are shown.
                  certainty: e.target.checked
                    ? filters.certainty
                    : filters.certainty.filter((c) => c !== 'none'),
                  disposition: e.target.checked
                    ? filters.disposition
                    : filters.disposition.filter((d) => d !== 'none'),
                })
              }
            />
            Show findings that need no action
          </label>
        </div>
      )}
    </div>
  );
}

function FacetSelect({
  label,
  value,
  options,
  format = (v) => v,
  onChange,
}: {
  label: string;
  value: string | undefined;
  options: { value: string; count: number }[];
  format?: (value: string) => string;
  onChange: (value: string) => void;
}) {
  // Keep a value from the URL selectable even if it has no findings (for example an outdated link).
  const values =
    value && !options.some((o) => o.value === value) ? [...options, { value, count: 0 }] : options;
  return (
    <label className={styles.select}>
      <span>{label}</span>
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} disabled={values.length === 0}>
        <option value="">All</option>
        {values.map((o) => (
          <option key={o.value} value={o.value}>
            {format(o.value)} ({formatNumber(o.count)})
          </option>
        ))}
      </select>
    </label>
  );
}
