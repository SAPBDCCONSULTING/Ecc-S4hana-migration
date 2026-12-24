import type { CurrentUser } from '@migrax/contracts';
import type { ReactNode } from 'react';
import { AppShell } from '@/features/shell/AppShell';
import { apiGet } from '@/lib/api-server';

/** Every page in this group requires a session; apiGet redirects to /login when there is none. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await apiGet<CurrentUser>('/auth/me');
  return <AppShell user={user}>{children}</AppShell>;
}
