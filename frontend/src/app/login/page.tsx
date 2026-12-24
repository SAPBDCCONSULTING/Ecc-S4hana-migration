import type { Metadata } from 'next';
import { LoginForm } from '@/features/auth/LoginForm';
import styles from './page.module.css';

export const metadata: Metadata = { title: 'Sign in' };

export default function LoginPage() {
  return (
    <main className={styles.page}>
      <div className={styles.panel}>
        <div className={styles.brand}>
          <span className={styles.logo} aria-hidden="true" />
          Migrax AI
        </div>
        <h1 className={styles.title}>Sign in</h1>
        <p className={styles.lead}>Assess what your custom SAP code needs for S/4HANA.</p>
        <LoginForm />
      </div>
    </main>
  );
}
