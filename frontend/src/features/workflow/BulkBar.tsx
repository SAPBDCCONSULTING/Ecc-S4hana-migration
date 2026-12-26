'use client';

import { type Assignee, type BulkResult, MAX_BULK, USER_STATUSES, type UserStatus } from '@migrax/contracts';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { apiSend } from '@/lib/api-client';
import { ApiRequestError } from '@/lib/api-error';
import { formatNumber } from '@/lib/format';
import { STATUS_SHORT } from './status';
import { ReasonDialog } from './WorkflowPanel';
import styles from './BulkBar.module.css';

export interface BulkChange {
  status?: UserStatus;
  assignee?: { id: string; name: string } | null;
}

/** Groups skip reasons so 40 identical messages read as one line. */
function summarise(result: BulkResult): string {
  const parts = [`Updated ${formatNumber(result.updated)}.`];
  const reasons = new Map<string, number>();
  for (const s of result.skipped) reasons.set(s.reason, (reasons.get(s.reason) ?? 0) + 1);
  for (const [reason, n] of reasons) parts.push(`${formatNumber(n)} unchanged: ${reason}`);
  return parts.join(' ');
}

/**
 * Status and owner for the selected findings in one request. The server applies the change to each finding
 * it is allowed for and reports the rest, so a mixed selection never fails as a whole.
 */
export function BulkBar({
  scanId,
  selected,
  assignees,
  meId,
  onApplied,
  onClear,
}: {
  scanId: string;
  selected: string[];
  assignees: Assignee[];
  meId: string;
  /** Called after a successful request with what changed and a one-line summary for the user. */
  onApplied: (updatedIds: string[], change: BulkChange, summary: string) => void;
  onClear: () => void;
}) {
  const id = useId();
  const [status, setStatus] = useState<UserStatus | ''>('');
  const [owner, setOwner] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<{ kind: 'dismissed' | 'retired'; opener: HTMLElement } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const tooMany = selected.length > MAX_BULK;
  const nothing = !status && !owner;

  async function apply(reason?: string): Promise<boolean> {
    setBusy(true);
    setMessage(null);
    const assigneeId = owner === '' ? undefined : owner === 'none' ? null : owner;
    try {
      const result = await apiSend<BulkResult>('POST', `/scans/${scanId}/findings/bulk`, {
        findingIds: selected,
        ...(status ? { status } : {}),
        ...(assigneeId !== undefined ? { assigneeId } : {}),
        ...(reason ? { reason } : {}),
      });
      const skipped = new Set(result.skipped.map((s) => s.id));
      onApplied(
        selected.filter((x) => !skipped.has(x)),
        {
          ...(status ? { status } : {}),
          ...(assigneeId !== undefined
            ? {
                assignee: assigneeId
                  ? { id: assigneeId, name: assignees.find((a) => a.id === assigneeId)?.name ?? '' }
                  : null,
              }
            : {}),
        },
        summarise(result),
      );
      setStatus('');
      setOwner('');
      return true;
    } catch (err) {
      setMessage(err instanceof ApiRequestError ? err.message : 'The change could not be saved. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.bar} role="region" aria-label="Change selected findings">
      <strong className={styles.count}>{formatNumber(selected.length)} selected</strong>
      <label className={styles.field}>
        <span>Status</span>
        <select value={status} onChange={(e) => setStatus(e.target.value as UserStatus | '')} disabled={busy}>
          <option value="">No change</option>
          {USER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_SHORT[s]}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.field}>
        <span>Owner</span>
        <select value={owner} onChange={(e) => setOwner(e.target.value)} disabled={busy}>
          <option value="">No change</option>
          <option value="none">Unassigned</option>
          {assignees.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
              {a.id === meId ? ' (you)' : ''}
            </option>
          ))}
        </select>
      </label>
      <Button
        variant="primary"
        loading={busy}
        disabled={nothing || tooMany}
        onClick={(e) =>
          status === 'dismissed' || status === 'retired'
            ? setDialog({ kind: status, opener: e.currentTarget })
            : apply()
        }
        aria-describedby={tooMany ? `${id}-limit` : undefined}
      >
        Apply
      </Button>
      <Button variant="ghost" onClick={onClear} disabled={busy}>
        Clear selection
      </Button>
      {tooMany && (
        <p id={`${id}-limit`} className={styles.note}>
          Select at most {formatNumber(MAX_BULK)} findings at a time.
        </p>
      )}
      <p className={styles.error} role="alert">
        {message}
      </p>
      {dialog && (
        <ReasonDialog
          kind={dialog.kind}
          returnFocus={dialog.opener}
          onCancel={() => setDialog(null)}
          onConfirm={async (reason) => {
            const ok = await apply(reason || undefined);
            if (ok) setDialog(null);
            return ok;
          }}
        />
      )}
    </div>
  );
}
