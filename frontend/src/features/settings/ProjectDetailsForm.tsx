'use client';

import { type Project, TARGET_RELEASES } from '@migrax/contracts';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { apiSend } from '@/lib/api-client';
import { ApiRequestError } from '@/lib/api-error';
import styles from './Settings.module.css';

/** Name, description and target release. Only changed fields are sent. */
export function ProjectDetailsForm({ project }: { project: Project }) {
  const router = useRouter();
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? '');
  const [release, setRelease] = useState<string>(project.targetRelease);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const changes: Record<string, string> = {};
  if (name.trim() !== project.name) changes.name = name.trim();
  if (description.trim() !== (project.description ?? '')) changes.description = description.trim();
  if (release !== project.targetRelease) changes.targetRelease = release;
  const dirty = Object.keys(changes).length > 0;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (name.trim().length < 2) {
      setFieldErrors({ name: 'Give the project a name (at least 2 characters).' });
      return;
    }
    if (!dirty) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    setFieldErrors({});
    try {
      await apiSend<Project>('PATCH', `/projects/${project.id}`, changes);
      setSaved(true);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'PROJECT_NAME_TAKEN') {
        setFieldErrors({ name: err.message });
      } else if (err instanceof ApiRequestError && err.details.length) {
        setFieldErrors(Object.fromEntries(err.details.map((d) => [d.path, d.message])));
      } else {
        setError(err instanceof ApiRequestError ? err.message : 'Could not save the changes. Try again.');
      }
    } finally {
      setSaving(false);
    }
  }

  const edited = () => setSaved(false);
  return (
    <form className={styles.fields} onSubmit={onSubmit} noValidate>
      {error && <Alert>{error}</Alert>}
      <Field label="Project name" error={fieldErrors.name}>
        {(props) => (
          <input
            {...props}
            value={name}
            maxLength={120}
            required
            autoComplete="off"
            onChange={(e) => {
              setName(e.target.value);
              edited();
            }}
          />
        )}
      </Field>
      <Field label="Description (optional)" error={fieldErrors.description}>
        {(props) => (
          <textarea
            {...props}
            rows={3}
            maxLength={2000}
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              edited();
            }}
          />
        )}
      </Field>
      <Field
        label="Target S/4HANA release"
        error={fieldErrors.targetRelease}
        hint={
          release !== project.targetRelease
            ? `The next scan checks against S/4HANA ${release}. Scans already run keep S/4HANA ${project.targetRelease}.`
            : 'Applies to the next scans; scans already run keep the release they ran against.'
        }
      >
        {(props) => (
          <select
            {...props}
            value={release}
            onChange={(e) => {
              setRelease(e.target.value);
              edited();
            }}
          >
            {TARGET_RELEASES.map((r) => (
              <option key={r} value={r}>
                S/4HANA {r}
              </option>
            ))}
          </select>
        )}
      </Field>
      <div className={styles.actions}>
        <Button type="submit" variant="primary" loading={saving} disabled={!dirty}>
          Save changes
        </Button>
        <p className={styles.saved} role="status">
          {saved && !dirty ? 'Saved.' : ''}
        </p>
      </div>
    </form>
  );
}
