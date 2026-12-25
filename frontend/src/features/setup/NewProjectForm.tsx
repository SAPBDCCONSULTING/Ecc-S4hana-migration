'use client';

import { type Membership, type Project, TARGET_RELEASES } from '@migrax/contracts';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { apiSend } from '@/lib/api-client';
import { ApiRequestError } from '@/lib/api-error';
import styles from './Setup.module.css';

const APPROACHES = [
  {
    value: 'brownfield',
    title: 'Brownfield',
    subtitle: 'System conversion',
    text: 'Keep the existing system, data and custom code, and convert it to S/4HANA.',
    available: true,
  },
  {
    value: 'greenfield',
    title: 'Greenfield',
    subtitle: 'New implementation',
    text: 'Start on a new S/4HANA system and decide what to rebuild.',
    available: false,
  },
  {
    value: 'selective',
    title: 'Selective',
    subtitle: 'Selective data transition',
    text: 'Move chosen company codes, data or processes.',
    available: false,
  },
] as const;

/** Setup step 1: what the project is. Creating it leads straight to the upload step. */
export function NewProjectForm({ organizations }: { organizations: Membership[] }) {
  const router = useRouter();
  const [organizationId, setOrganizationId] = useState(organizations[0]?.organizationId ?? '');
  const [name, setName] = useState('');
  const [targetRelease, setTargetRelease] = useState<string>(TARGET_RELEASES[0]);
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (name.trim().length < 2) {
      setFieldErrors({ name: 'Give the project a name (at least 2 characters).' });
      return;
    }
    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    try {
      const project = await apiSend<Project>('POST', '/projects', {
        organizationId,
        name,
        targetRelease,
        conversionType: 'brownfield',
        ...(description.trim() ? { description } : {}),
      });
      router.push(`/projects/${project.id}/scans/new`);
    } catch (err) {
      setSubmitting(false);
      if (err instanceof ApiRequestError) {
        if (err.code === 'PROJECT_NAME_TAKEN') {
          setFieldErrors({ name: err.message });
          return;
        }
        setError(err.message);
        setFieldErrors(Object.fromEntries(err.details.map((d) => [d.path, d.message])));
      } else {
        setError('Could not create the project. Try again.');
      }
    }
  }

  return (
    <form className={styles.panel} onSubmit={onSubmit} noValidate>
      <h2>Which migration are you planning?</h2>
      <p className={styles.lead}>This decides what is analysed. Nothing is ever changed in an SAP system.</p>
      {error && !Object.keys(fieldErrors).length && <Alert>{error}</Alert>}

      <fieldset className={styles.choices}>
        <legend>Migration type</legend>
        {APPROACHES.map((a) => (
          <label key={a.value} className={styles.choice}>
            <input
              type="radio"
              name="approach"
              value={a.value}
              defaultChecked={a.value === 'brownfield'}
              disabled={!a.available}
            />
            <span className={styles.choiceHead}>
              <strong>{a.title}</strong>
              {a.available ? <Badge tone="good">Available</Badge> : <Badge>Coming later</Badge>}
            </span>
            <em>{a.subtitle}</em>
            <small>{a.text}</small>
          </label>
        ))}
      </fieldset>

      {organizations.length > 1 && (
        <Field label="Organisation">
          {(props) => (
            <select {...props} value={organizationId} onChange={(e) => setOrganizationId(e.target.value)}>
              {organizations.map((o) => (
                <option key={o.organizationId} value={o.organizationId}>
                  {o.organizationName}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      <Field label="Project name" error={fieldErrors.name} hint="For example: ECC Production – Wave 1">
        {(props) => (
          <input
            {...props}
            value={name}
            maxLength={120}
            required
            autoComplete="off"
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
        )}
      </Field>
      <Field label="Target S/4HANA release" error={fieldErrors.targetRelease}>
        {(props) => (
          <select {...props} value={targetRelease} onChange={(e) => setTargetRelease(e.target.value)}>
            {TARGET_RELEASES.map((r) => (
              <option key={r} value={r}>
                S/4HANA {r}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Description (optional)" error={fieldErrors.description}>
        {(props) => (
          <textarea
            {...props}
            rows={3}
            maxLength={2000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        )}
      </Field>

      <div className={styles.actions}>
        <ButtonLink href="/projects" variant="ghost">
          Cancel
        </ButtonLink>
        <Button type="submit" variant="primary" loading={submitting}>
          Create and continue
        </Button>
      </div>
    </form>
  );
}
