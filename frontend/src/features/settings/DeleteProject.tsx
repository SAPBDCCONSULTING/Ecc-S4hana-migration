'use client';

import type { Project } from '@migrax/contracts';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Modal, ModalActions } from '@/components/ui/Modal';
import { apiSend } from '@/lib/api-client';
import { ApiRequestError } from '@/lib/api-error';
import styles from './Settings.module.css';

/** Admins only. The name must be typed to confirm, because nothing can be restored afterwards. */
export function DeleteProject({ project, scans }: { project: Project; scans: string }) {
  const router = useRouter();
  // The button that opened the dialog gets focus back: a click does not focus a button in every browser.
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [typed, setTyped] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmed = typed.trim() === project.name;
  const open = opener !== null;

  function close() {
    if (deleting) return;
    setOpener(null);
    setTyped('');
    setError(null);
  }

  async function remove() {
    setDeleting(true);
    setError(null);
    try {
      await apiSend<void>('DELETE', `/projects/${project.id}`);
      router.replace('/projects');
      router.refresh();
    } catch (err) {
      setDeleting(false);
      setError(err instanceof ApiRequestError ? err.message : 'Could not delete the project. Try again.');
    }
  }

  return (
    <>
      <p>
        Deletes the project with {scans}, every finding, status, owner and comment, and the uploaded exports.
        This cannot be undone. The audit log keeps a record that the project was deleted.
      </p>
      <div className={styles.actions}>
        <Button variant="danger" onClick={(e) => setOpener(e.currentTarget)}>
          Delete project…
        </Button>
      </div>
      {open && (
        <Modal
          open
          returnFocus={opener}
          onOpenChange={(o) => {
            if (!o) close();
          }}
          title="Delete this project?"
          description={`${project.name} and ${scans} will be deleted for everyone. This cannot be undone.`}
        >
          <form
            className={styles.fields}
            onSubmit={(e) => {
              e.preventDefault();
              if (confirmed && !deleting) void remove();
            }}
          >
            {error && <Alert>{error}</Alert>}
            <Field label={`Type the project name to confirm: ${project.name}`}>
              {(props) => (
                <input
                  {...props}
                  value={typed}
                  autoComplete="off"
                  spellCheck={false}
                  autoFocus
                  onChange={(e) => setTyped(e.target.value)}
                />
              )}
            </Field>
            <ModalActions>
              <Button type="button" variant="ghost" onClick={close} disabled={deleting}>
                Cancel
              </Button>
              <Button type="submit" variant="danger" disabled={!confirmed} loading={deleting}>
                Delete project
              </Button>
            </ModalActions>
          </form>
        </Modal>
      )}
    </>
  );
}
