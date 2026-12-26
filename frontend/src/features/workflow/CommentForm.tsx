'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useId, useState, useTransition } from 'react';
import { Button } from '@/components/ui/Button';
import { apiSend } from '@/lib/api-client';
import { ApiRequestError } from '@/lib/api-error';
import styles from './Workflow.module.css';

const MAX = 2000;

export function CommentForm({ findingId }: { findingId: string }) {
  const router = useRouter();
  const id = useId();
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await apiSend('POST', `/findings/${findingId}/comments`, { body: body.trim() });
      setBody('');
      startRefresh(() => router.refresh());
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'The comment could not be saved. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className={styles.commentForm} onSubmit={submit}>
      <label htmlFor={id}>Add a comment</label>
      <textarea
        id={id}
        rows={3}
        maxLength={MAX}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="What was changed, who confirmed it, what is still open…"
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error && (
        <p id={`${id}-error`} className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.commentActions}>
        {body.length > MAX - 200 && (
          <small>
            {body.length} / {MAX}
          </small>
        )}
        <Button type="submit" loading={saving || refreshing} disabled={!body.trim()}>
          Add comment
        </Button>
      </div>
    </form>
  );
}
