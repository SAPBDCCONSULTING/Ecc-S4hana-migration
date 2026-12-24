'use client';

import { type Membership, type Project, TARGET_RELEASES } from '@migrax/contracts';
import { Dialog } from 'radix-ui';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { apiSend } from '@/lib/api-client';
import { ApiRequestError } from '@/lib/api-error';
import styles from './NewProjectDialog.module.css';

export function NewProjectDialog({ organizations }: { organizations: Membership[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [organizationId, setOrganizationId] = useState(organizations[0]?.organizationId ?? '');
  const [name, setName] = useState('');
  const [targetRelease, setTargetRelease] = useState<string>(TARGET_RELEASES[0]);
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  function reset() {
    setName('');
    setDescription('');
    setError(null);
    setFieldErrors({});
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    try {
      await apiSend<Project>('POST', '/projects', {
        organizationId,
        name,
        targetRelease,
        conversionType: 'brownfield',
        ...(description.trim() ? { description } : {}),
      });
      setOpen(false);
      reset();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError(err.message);
        setFieldErrors(Object.fromEntries(err.details.map((d) => [d.path, d.message])));
        if (err.code === 'PROJECT_NAME_TAKEN') setFieldErrors({ name: err.message });
      } else {
        setError('Could not create the project. Try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <Dialog.Trigger asChild>
        <Button variant="primary">New project</Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.content}>
          <Dialog.Title className={styles.title}>New project</Dialog.Title>
          <Dialog.Description className={styles.description}>
            Brownfield conversion: the existing ECC system is converted to S/4HANA.
          </Dialog.Description>
          <form onSubmit={onSubmit} noValidate>
            {error && !Object.keys(fieldErrors).length && <Alert>{error}</Alert>}
            {organizations.length > 1 && (
              <Field label="Organisation">
                {(props) => (
                  <select
                    {...props}
                    value={organizationId}
                    onChange={(e) => setOrganizationId(e.target.value)}
                  >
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
              <Dialog.Close asChild>
                <Button type="button">Cancel</Button>
              </Dialog.Close>
              <Button type="submit" variant="primary" loading={submitting} disabled={name.trim().length < 2}>
                Create project
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
