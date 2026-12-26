import type { CurrentUser } from '@migrax/contracts';
import type { ReactNode } from 'react';
import { AppShell } from '@/features/shell/AppShell';
import { apiGet } from '@/lib/api-server';

/**
 * Every page in this group requires a session; apiGet redirects to /login when there is none.
 * `sidebar` is the @sidebar slot: the project menu inside a project, the main menu elsewhere.
 */
export default async function AppLayout({ children, sidebar }: { children: ReactNode; sidebar: ReactNode }) {
  const user = await apiGet<CurrentUser>('/auth/me');
  return (
    <AppShell user={user} sidebar={sidebar}>
      {children}
    </AppShell>
  );
}
