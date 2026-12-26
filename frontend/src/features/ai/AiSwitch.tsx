'use client';

import type { Project } from '@migrax/contracts';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { apiSend } from '@/lib/api-client';
import { ApiRequestError } from '@/lib/api-error';
import styles from '@/features/settings/Settings.module.css';

/** The project's AI opt-in (leads and admins). Turning it on is consent to send source code to the provider. */
export function AiSwitch({ project, providerName }: { project: Project; providerName: string }) {
  const router = useRouter();
  const [on, setOn] = useState(project.aiEnabled);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = on !== project.aiEnabled;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!dirty) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await apiSend<Project>('PATCH', `/projects/${project.id}`, { aiEnabled: on });
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save the change. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={onSubmit}>
      {error && <Alert>{error}</Alert>}
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setOn(e.target.checked);
            setSaved(false);
          }}
        />
        <span>
          Use AI assist in this project
          <small>
            I agree that the source code of each object someone asks about is sent to {providerName}.
          </small>
        </span>
      </label>
      <div className={styles.actions}>
        <Button type="submit" variant="primary" loading={saving} disabled={!dirty}>
          {dirty ? (on ? 'Turn on AI assist' : 'Turn off AI assist') : 'Save'}
        </Button>
        {saved && (
          <p className={styles.saved} role="status">
            {project.aiEnabled ? 'AI assist is on.' : 'AI assist is off.'}
          </p>
        )}
      </div>
    </form>
  );
}
