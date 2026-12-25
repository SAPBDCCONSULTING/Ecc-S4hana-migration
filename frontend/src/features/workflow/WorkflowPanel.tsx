'use client';

import {
  type Assignee,
  MIN_REASON_LENGTH,
  TRANSITIONS,
  type UpdateWorkflow,
  type UserStatus,
  type Workflow,
} from '@migrax/contracts';
import { useRouter } from 'next/navigation';
import { type FormEvent, useId, useState, useTransition } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Modal, ModalActions } from '@/components/ui/Modal';
import { apiSend } from '@/lib/api-client';
import { ApiRequestError } from '@/lib/api-error';
import { formatDateTime } from '@/lib/format';
import { actionLabel, STATUS_HELP } from './status';
import { StatusBadge } from './StatusBadge';
import styles from './Workflow.module.css';

/** The main next step from each status gets the primary button. */
const PRIMARY: Partial<Record<string, UserStatus>> = { open: 'in_progress', in_progress: 'fixed' };
const NEEDS_DIALOG: UserStatus[] = ['dismissed', 'retired'];

/**
 * Status and owner of one finding. Every change goes to the server with the version this page was rendered
 * with, so two people cannot overwrite each other silently; the page then re-renders with the new state
 * (the parent remounts this panel by version).
 */
export function WorkflowPanel({
  findingId,
  workflow,
  canEdit,
  assignees,
  meId,
}: {
  findingId: string;
  workflow: Workflow;
  canEdit: boolean;
  assignees: Assignee[];
  meId: string;
}) {
  const router = useRouter();
  const ownerId = useId();
  const [busy, setBusy] = useState<string | null>(null);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState<{ message: string; stale: boolean } | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'dismissed' | 'retired'; opener: HTMLElement } | null>(null);

  if (workflow.status === null) {
    return (
      <section className={styles.panel} aria-labelledby="wf-title">
        <h2 id="wf-title">Status</h2>
        <p className={styles.help}>No action needed, so this finding has no status or owner.</p>
      </section>
    );
  }
  const status = workflow.status;

  async function change(what: string, body: Omit<UpdateWorkflow, 'expectedVersion'>): Promise<boolean> {
    setBusy(what);
    setError(null);
    try {
      await apiSend('PATCH', `/findings/${findingId}/workflow`, {
        ...body,
        expectedVersion: workflow.version,
      });
      startRefresh(() => router.refresh());
      return true;
    } catch (err) {
      const e = err instanceof ApiRequestError ? err : null;
      setError({
        message: e?.message ?? 'The change could not be saved. Try again.',
        stale: e?.code === 'WORKFLOW_CHANGED',
      });
      return false;
    } finally {
      setBusy(null);
    }
  }

  const owners =
    workflow.assignee && !assignees.some((a) => a.id === workflow.assignee!.id)
      ? [...assignees, { ...workflow.assignee, role: 'developer' as const }]
      : assignees;
  const working = busy !== null || refreshing;

  return (
    <section className={styles.panel} aria-labelledby="wf-title" aria-busy={working || undefined}>
      <h2 id="wf-title">Status</h2>
      <div className={styles.statusRow}>
        <StatusBadge status={status} />
        {workflow.updatedAt && (
          <small className={styles.meta}>
            {workflow.updatedBy ? `by ${workflow.updatedBy.name}` : 'by a re-scan'},{' '}
            {formatDateTime(workflow.updatedAt)}
          </small>
        )}
      </div>
      <p className={styles.help}>{STATUS_HELP[status]}</p>
      {workflow.reason && (
        <blockquote className={styles.reason}>
          <span className="visually-hidden">Reason: </span>
          {workflow.reason}
        </blockquote>
      )}

      {error && (
        <Alert tone={error.stale ? 'warn' : 'bad'}>
          <p>{error.message}</p>
          {error.stale && (
            <Button variant="ghost" onClick={() => startRefresh(() => router.refresh())}>
              Show the latest
            </Button>
          )}
        </Alert>
      )}

      {canEdit && (
        <div className={styles.actions}>
          {TRANSITIONS[status].map((to) => (
            <Button
              key={to}
              variant={PRIMARY[status] === to ? 'primary' : 'secondary'}
              loading={busy === to}
              disabled={working}
              onClick={(e) =>
                NEEDS_DIALOG.includes(to)
                  ? setDialog({ kind: to as 'dismissed' | 'retired', opener: e.currentTarget })
                  : change(to, { status: to })
              }
            >
              {actionLabel(status, to)}
            </Button>
          ))}
        </div>
      )}

      <div className={styles.owner}>
        <label htmlFor={ownerId}>Owner</label>
        {canEdit ? (
          <div className={styles.ownerRow}>
            <select
              id={ownerId}
              value={workflow.assignee?.id ?? ''}
              disabled={working}
              onChange={(e) => change('owner', { assigneeId: e.target.value || null })}
            >
              <option value="">Unassigned</option>
              {owners.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.id === meId ? ' (you)' : ''}
                </option>
              ))}
            </select>
            {workflow.assignee?.id !== meId && assignees.some((a) => a.id === meId) && (
              <Button
                variant="ghost"
                disabled={working}
                onClick={() => change('owner', { assigneeId: meId })}
              >
                Assign to me
              </Button>
            )}
          </div>
        ) : (
          <p id={ownerId}>{workflow.assignee?.name ?? 'Unassigned'}</p>
        )}
      </div>

      {dialog && (
        <ReasonDialog
          kind={dialog.kind}
          returnFocus={dialog.opener}
          onCancel={() => setDialog(null)}
          onConfirm={async (reason) => {
            const ok = await change(dialog.kind, { status: dialog.kind, ...(reason ? { reason } : {}) });
            if (ok) setDialog(null);
            return ok;
          }}
        />
      )}
    </section>
  );
}

const DIALOG_TEXT = {
  dismissed: {
    title: 'Dismiss this finding?',
    description:
      'Dismissed findings are closed without a change and stay closed after re-scans. Say why, for the team and the report.',
    label: 'Reason',
    hint: `Required, at least ${MIN_REASON_LENGTH} characters. For example: "Report is no longer used; owner confirmed."`,
    confirm: 'Dismiss finding',
  },
  retired: {
    title: 'Retire this object?',
    description:
      'Use this when the object will be deleted instead of fixed. A re-scan whose export no longer contains the object marks it Verified.',
    label: 'Note (optional)',
    hint: 'For example: who confirmed it is unused.',
    confirm: 'Retire object',
  },
} as const;

export function ReasonDialog({
  kind,
  returnFocus,
  onCancel,
  onConfirm,
}: {
  kind: 'dismissed' | 'retired';
  /** The button that opened the dialog; focus goes back to it on close. */
  returnFocus?: HTMLElement | null;
  onCancel: () => void;
  onConfirm: (reason: string) => Promise<boolean>;
}) {
  const text = DIALOG_TEXT[kind];
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const required = kind === 'dismissed';
  const tooShort = required && reason.trim().length < MIN_REASON_LENGTH;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (tooShort) return;
    setSaving(true);
    await onConfirm(reason.trim());
    setSaving(false);
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && !saving && onCancel()}
      title={text.title}
      description={text.description}
      returnFocus={returnFocus}
    >
      <form onSubmit={submit} noValidate>
        <Field
          label={text.label}
          hint={text.hint}
          error={touched && tooShort ? `Write at least ${MIN_REASON_LENGTH} characters.` : undefined}
        >
          {(p) => (
            <textarea
              {...p}
              rows={4}
              maxLength={2000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              onBlur={() => setTouched(true)}
              required={required}
              autoFocus
            />
          )}
        </Field>
        <ModalActions>
          <Button type="button" onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            {text.confirm}
          </Button>
        </ModalActions>
      </form>
    </Modal>
  );
}
