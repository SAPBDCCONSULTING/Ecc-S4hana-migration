'use client';

import type { Assignee, FindingListItem, FindingPage } from '@migrax/contracts';
import { createColumnHelper } from '@tanstack/react-table';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createContext, useContext, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { type CoreFeatures, DataTable } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { SeverityLabel } from '@/components/ui/SeverityLabel';
import { BulkBar, type BulkChange } from '@/features/workflow/BulkBar';
import { StatusBadge } from '@/features/workflow/StatusBadge';
import { useCursorPages } from '@/hooks/useCursorPages';
import { apiGetClient } from '@/lib/api-client';
import {
  CERTAINTY_LABEL,
  DISPOSITION_SHORT,
  formatHours,
  formatNumber,
  OBJECT_TYPE_LABEL,
} from '@/lib/format';
import cells from './cells.module.css';
import { LoadMore } from './LoadMore';
import { CERTAINTY_TONE } from './tones';
import styles from './ResultsPanel.module.css';

const PAGE_SIZE = 50;

const helper = createColumnHelper<CoreFeatures, FindingListItem>();
export const findingColumns = helper.columns([
  helper.accessor('severity', {
    header: 'Severity',
    cell: (c) => <SeverityLabel severity={c.getValue()} />,
  }),
  helper.accessor('title', {
    header: 'Finding',
    cell: (c) => {
      const f = c.row.original;
      return (
        <div className={cells.stack}>
          <Link href={`/findings/${f.id}`} className={cells.primary}>
            {f.title}
          </Link>
          <small>
            {f.ruleId} · {f.area}
            {f.targets.length > 0 &&
              ` · ${f.targets.slice(0, 3).join(', ')}${f.targets.length > 3 ? '…' : ''}`}
          </small>
        </div>
      );
    },
  }),
  helper.accessor('objectName', {
    header: 'Object',
    cell: (c) => {
      const f = c.row.original;
      return (
        <div className={cells.stack}>
          {f.objectId ? (
            <Link href={`/objects/${f.objectId}`} className={cells.mono}>
              {f.objectName}
            </Link>
          ) : (
            <span className={cells.mono}>{f.objectName}</span>
          )}
          <small>
            {OBJECT_TYPE_LABEL[f.objectType] ?? f.objectType}
            {f.package ? ` · ${f.package}` : ''}
          </small>
        </div>
      );
    },
  }),
  helper.accessor('status', {
    header: 'Status',
    cell: (c) => <StatusBadge status={c.getValue()} />,
  }),
  helper.accessor((f) => f.assignee?.name ?? '', {
    id: 'owner',
    header: 'Owner',
    cell: (c) =>
      c.row.original.assignee ? (
        <span className={cells.nowrap}>{c.row.original.assignee.name}</span>
      ) : (
        <span className={cells.muted}>{c.row.original.status ? 'Unassigned' : ''}</span>
      ),
  }),
  helper.accessor('certainty', {
    header: 'Certainty',
    cell: (c) => <Badge tone={CERTAINTY_TONE[c.getValue()]}>{CERTAINTY_LABEL[c.getValue()]}</Badge>,
  }),
  helper.accessor('disposition', {
    header: 'Action',
    cell: (c) => <span className={cells.nowrap}>{DISPOSITION_SHORT[c.getValue()]}</span>,
  }),
  helper.accessor('occurrenceCount', {
    header: () => <span title="Places in the code">Hits</span>,
    cell: (c) => formatNumber(c.getValue()),
    meta: { numeric: true },
  }),
  helper.accessor('effortHours', {
    header: 'Effort',
    cell: (c) => formatHours(c.getValue()),
    meta: { numeric: true },
  }),
]);

/** Present when the user may change findings: enables selection and bulk changes. */
export interface WorkflowEditing {
  assignees: Assignee[];
  meId: string;
}

interface Selection {
  items: FindingListItem[];
  selected: Set<string>;
  setSelected: (update: (prev: Set<string>) => Set<string>) => void;
}

/**
 * Selection reaches the checkbox cells through context, so the column definitions stay the same object and
 * TanStack never remounts the cells (a remount would drop keyboard focus from the checkbox just toggled).
 */
const SelectionContext = createContext<Selection | null>(null);

function SelectAllBox() {
  const { items, selected, setSelected } = useContext(SelectionContext)!;
  const selectable = items.filter((i) => i.status !== null);
  const count = selectable.filter((i) => selected.has(i.id)).length;
  return (
    <input
      type="checkbox"
      aria-label="Select all findings shown"
      checked={selectable.length > 0 && count === selectable.length}
      ref={(el) => {
        if (el) el.indeterminate = count > 0 && count < selectable.length;
      }}
      disabled={selectable.length === 0}
      onChange={(e) => {
        const on = e.target.checked;
        setSelected(() => (on ? new Set(selectable.map((i) => i.id)) : new Set()));
      }}
    />
  );
}

function RowCheckbox({ finding: f }: { finding: FindingListItem }) {
  const { selected, setSelected } = useContext(SelectionContext)!;
  return (
    <input
      type="checkbox"
      aria-label={`Select ${f.objectName}, ${f.ruleId}`}
      disabled={f.status === null}
      checked={selected.has(f.id)}
      onChange={(e) => {
        const on = e.target.checked;
        setSelected((prev) => {
          const next = new Set(prev);
          if (on) next.add(f.id);
          else next.delete(f.id);
          return next;
        });
      }}
    />
  );
}

const selectableColumns = [
  helper.display({
    id: 'select',
    header: () => <SelectAllBox />,
    cell: (c) => <RowCheckbox finding={c.row.original} />,
  }),
  ...findingColumns,
];

/** One query's results: the server-rendered first page plus pages loaded with "Show more". */
export function FindingsResults({
  scanId,
  query,
  initial,
  pending,
  filtered,
  onClear,
  editing,
}: {
  scanId: string;
  query: string;
  initial: FindingPage;
  pending: boolean;
  filtered: boolean;
  onClear: () => void;
  editing?: WorkflowEditing;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const { items, cursor, loading, error, loadMore, updateItems } = useCursorPages(initial, (next) => {
    const qs = new URLSearchParams(query);
    qs.set('cursor', next);
    qs.set('limit', String(PAGE_SIZE));
    return apiGetClient<FindingPage>(`/scans/${scanId}/findings?${qs}`);
  });
  const total = initial.total ?? items.length;

  function applied(ids: string[], change: BulkChange, summary: string) {
    setNotice(summary);
    const changed = new Set(ids);
    updateItems((f) =>
      changed.has(f.id)
        ? {
            ...f,
            ...(change.status ? { status: change.status } : {}),
            ...(change.assignee !== undefined ? { assignee: change.assignee } : {}),
          }
        : f,
    );
    setSelected(new Set());
    // Counts in the filters and the overview come from the server.
    router.refresh();
  }

  if (items.length === 0) {
    return (
      <div className={styles.emptyWrap}>
        {filtered ? (
          <EmptyState
            title="No findings match these filters"
            action={
              <Button variant="primary" onClick={onClear}>
                Clear filters
              </Button>
            }
          >
            Try a shorter search, or remove a filter.
          </EmptyState>
        ) : (
          <EmptyState title="No findings to resolve">
            Nothing in this scan needs a change. Turn on &ldquo;Show findings that need no action&rdquo; under
            More filters to see informational findings.
          </EmptyState>
        )}
      </div>
    );
  }

  return (
    <div className={`${styles.results} ${pending ? styles.pending : ''}`} aria-busy={pending || undefined}>
      <p className={styles.summary} aria-live="polite">
        Showing {formatNumber(items.length)} of {formatNumber(total)} {total === 1 ? 'finding' : 'findings'}
        {notice && (
          <>
            {' · '}
            <strong className={styles.notice}>{notice}</strong>
          </>
        )}
      </p>
      <SelectionContext.Provider value={{ items, selected, setSelected }}>
        <DataTable
          columns={editing ? selectableColumns : findingColumns}
          data={items}
          label="Findings"
          minWidth={editing ? 1120 : 1080}
        />
      </SelectionContext.Provider>
      {editing && selected.size > 0 && (
        <BulkBar
          scanId={scanId}
          selected={[...selected]}
          assignees={editing.assignees}
          meId={editing.meId}
          onApplied={applied}
          onClear={() => setSelected(new Set())}
        />
      )}
      <LoadMore
        hasMore={cursor !== null}
        loading={loading}
        error={error}
        pageSize={PAGE_SIZE}
        onLoad={loadMore}
      />
    </div>
  );
}

/** A fixed list of findings (for example one object's), without filters or paging. */
export function FindingsTable({ items, label }: { items: FindingListItem[]; label: string }) {
  return <DataTable columns={findingColumns} data={items} label={label} minWidth={1080} />;
}
