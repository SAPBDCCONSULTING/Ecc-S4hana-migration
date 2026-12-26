import type { CurrentUser } from '@migrax/contracts';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SidebarFrame } from './SidebarFrame';
import { SignOutButton } from './SignOutButton';
import styles from './AppShell.module.css';

/**
 * Page frame for signed-in users. `sidebar` is the navigation for the current page: the main menu, or the
 * project menu inside a project (from the layout's @sidebar slot).
 */
export function AppShell({
  user,
  sidebar,
  children,
}: {
  user: CurrentUser;
  sidebar: ReactNode;
  children: ReactNode;
}) {
  const org = user.memberships[0];
  return (
    <div className={styles.shell}>
      <SidebarFrame
        brand={
          <Link href="/projects" className={styles.brand}>
            <span className={styles.logo} aria-hidden="true" />
            Migrax AI
          </Link>
        }
      >
        {sidebar}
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
      </SidebarFrame>
      <main className={styles.main}>{children}</main>
    </div>
  );
}
