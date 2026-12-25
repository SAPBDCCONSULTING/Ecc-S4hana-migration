'use client';

import { useState } from 'react';
import { Button, ButtonLink } from '@/components/ui/Button';
import styles from './Setup.module.css';

/**
 * A blocking pre-check (for example a non-Unicode system) stops the conversion, not the assessment. The user
 * confirms that they understand before choosing the scope; the server checks the confirmation again.
 */
export function ContinueWithBlockers({ scopeHref, otherHref }: { scopeHref: string; otherHref: string }) {
  const [ack, setAck] = useState(false);
  return (
    <>
      <label className={styles.ack}>
        <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
        <span>
          <strong>Continue with the assessment anyway</strong>
          <small>
            The findings are still useful, but the conversion cannot start until the blocker is resolved.
          </small>
        </span>
      </label>
      <div className={styles.actions}>
        <ButtonLink href={otherHref} variant="ghost">
          Upload a different export
        </ButtonLink>
        {ack ? (
          <ButtonLink href={scopeHref} variant="primary">
            Choose scope
          </ButtonLink>
        ) : (
          <Button variant="primary" disabled>
            Choose scope
          </Button>
        )}
      </div>
    </>
  );
}
