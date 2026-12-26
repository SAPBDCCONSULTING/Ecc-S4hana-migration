'use client';

import type { Scan, ScanStage } from '@migrax/contracts';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { usePoll } from '@/hooks/usePoll';
import { apiGetClient, apiSend } from '@/lib/api-client';
import { ApiRequestError } from '@/lib/api-error';
import { STAGE_LABEL } from '@/lib/format';
import styles from './ScanProgress.module.css';

const STEPS: ScanStage[] = ['queued', 'downloading', 'analysing', 'saving'];
const POLL_MS = 1500;
const isActive = (s: Scan) => s.status === 'queued' || s.status === 'running';

/** Live status of a queued or running scan. Refreshes the page once the scan has finished. */
export function ScanProgress({ initial, canCancel }: { initial: Scan; canCancel: boolean }) {
  const router = useRouter();
  // The cancel response is newer than the last poll until the next poll arrives.
  const [override, setOverride] = useState<{ scan: Scan; after: Scan | undefined } | null>(null);
  const [cancelState, setCancelState] = useState<'idle' | 'sending' | 'error'>('idle');
  const [cancelMessage, setCancelMessage] = useState('');
  const poll = usePoll(initial.id, (signal) => apiGetClient<Scan>(`/scans/${initial.id}`, signal), {
    intervalMs: POLL_MS,
    isDone: (s) => !isActive(s),
    onDone: () => router.refresh(),
  });
  const scan = override && override.after === poll.value ? override.scan : (poll.value ?? initial);
  const pollError = poll.failing;

  async function cancel() {
    setCancelState('sending');
    try {
      const next = await apiSend<Scan>('POST', `/scans/${scan.id}/cancel`);
      setOverride({ scan: next, after: poll.value });
      setCancelState('idle');
      if (!isActive(next)) router.refresh();
    } catch (err) {
      // 409 means it finished in the meantime: show the result rather than an error.
      if (err instanceof ApiRequestError && err.status === 409) return router.refresh();
      setCancelState('error');
      setCancelMessage(err instanceof ApiRequestError ? err.message : 'Could not cancel the scan.');
    }
  }

  const current = STEPS.indexOf(scan.stage);
  const cancelling = scan.cancelRequested;

  return (
    <section className={styles.panel} aria-labelledby="progress-title">
      <div className={styles.head}>
        <div>
          <h2 id="progress-title" className={styles.title}>
            {cancelling ? 'Cancelling…' : STAGE_LABEL[scan.stage]}
          </h2>
          <p className={styles.sub}>
            {scan.status === 'queued'
              ? 'The scan starts as soon as a worker is free. You can leave this page; the scan carries on.'
              : 'Large exports can take a few minutes. You can leave this page; the scan carries on.'}
          </p>
        </div>
        {canCancel && (
          <Button onClick={cancel} loading={cancelState === 'sending'} disabled={cancelling}>
            {cancelling ? 'Cancelling' : 'Cancel scan'}
          </Button>
        )}
      </div>

      <div
        className={styles.bar}
        role="progressbar"
        aria-label="Scan progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={scan.progress}
      >
        <span style={{ width: `${Math.max(scan.progress, 2)}%` }} />
      </div>

      <ol className={styles.steps}>
        {STEPS.map((step, i) => {
          const state = i < current ? 'done' : i === current ? 'current' : 'todo';
          return (
            <li key={step} className={styles[state]} aria-current={state === 'current' ? 'step' : undefined}>
              <span className={styles.dot} aria-hidden="true" />
              {STAGE_LABEL[step]}
              <span className="visually-hidden">
                {state === 'done' ? ' (done)' : state === 'current' ? ' (in progress)' : ''}
              </span>
            </li>
          );
        })}
      </ol>

      <p className="visually-hidden" aria-live="polite">
        {cancelling ? 'Cancelling the scan' : STAGE_LABEL[scan.stage]}
      </p>
      {pollError && (
        <Alert tone="warn">Lost contact with the server. Retrying… The scan itself is not affected.</Alert>
      )}
      {cancelState === 'error' && <Alert>{cancelMessage}</Alert>}
    </section>
  );
}
