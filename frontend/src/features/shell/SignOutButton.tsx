'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { apiSend } from '@/lib/api-client';
import styles from './AppShell.module.css';

export function SignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={styles.signOut}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await apiSend('POST', '/auth/logout');
        } finally {
          router.replace('/login');
          router.refresh();
        }
      }}
    >
      Sign out
    </button>
  );
}
