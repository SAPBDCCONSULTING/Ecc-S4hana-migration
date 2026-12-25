'use client';

import type { Upload } from '@migrax/contracts';
import { useRouter } from 'next/navigation';
import { Alert } from '@/components/ui/Alert';
import { usePoll } from '@/hooks/usePoll';
import { apiGetClient } from '@/lib/api-client';
import styles from './Setup.module.css';

/** Shown while the worker inspects an upload (normally a second or two); reloads the step when it is done. */
export function InspectionPending({ upload }: { upload: Upload }) {
  const router = useRouter();
  const { failing } = usePoll(upload.id, (signal) => apiGetClient<Upload>(`/uploads/${upload.id}`, signal), {
    intervalMs: 1000,
    isDone: (u) => u.status !== 'inspecting',
    onDone: () => router.refresh(),
  });
  return (
    <>
      <p className={styles.waiting} role="status" aria-live="polite">
        <span className={styles.spinner} aria-hidden="true" />
        Checking {upload.fileName}: reading the package list, system facts and usage data…
      </p>
      {failing && (
        <Alert tone="warn">
          Lost contact with the server. Retrying; the check carries on in the meantime.
        </Alert>
      )}
    </>
  );
}
