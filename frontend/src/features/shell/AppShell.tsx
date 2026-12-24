import type { CurrentUser } from '@migrax/contracts';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { NavLink } from './NavLink';
import { SignOutButton } from './SignOutButton';
import styles from './AppShell.module.css';

export function AppShell({ user, children }: { user: CurrentUser; children: ReactNode }) {
  const org = user.memberships[0];
  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <Link href="/projects" className={styles.brand}>
          <span className={styles.logo} aria-hidden="true" />
          Migrax AI
        </Link>
        <nav aria-label="Main" className={styles.nav}>
          <NavLink href="/projects">Projects</NavLink>
        </nav>
        <div className={styles.account}>
          <div className={styles.who}>
            <strong>{user.name}</strong>
            <span>{user.email}</span>
            {org && (
              <span>
                {org.organizationName} · {org.role}
              </span>
            )}
          </div>
          <SignOutButton />
        </div>
      </aside>
      <main className={styles.main}>{children}</main>
    </div>
  );
}
