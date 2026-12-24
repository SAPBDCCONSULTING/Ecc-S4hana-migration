'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import styles from './TabNav.module.css';

/** Link-based tabs: each tab is a route, so it can be bookmarked and opened in a new tab. */
export function TabNav({ tabs, label }: { tabs: { href: string; label: string }[]; label: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className={styles.tabs}>
      {tabs.map((t) => {
        const active = pathname === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            className={active ? styles.active : undefined}
            aria-current={active ? 'page' : undefined}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
