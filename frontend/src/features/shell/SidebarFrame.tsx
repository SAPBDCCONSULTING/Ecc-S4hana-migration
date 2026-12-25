'use client';

import { usePathname } from 'next/navigation';
import { type ReactNode, useRef, useState } from 'react';
import styles from './AppShell.module.css';

/**
 * The sidebar column. On narrow screens the navigation folds behind a Menu button; it closes again after
 * navigating and on Escape. It pushes the page down instead of covering it, so no focus trap is needed.
 */
export function SidebarFrame({ brand, children }: { brand: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const [shownFor, setShownFor] = useState(pathname);
  const button = useRef<HTMLButtonElement>(null);
  if (shownFor !== pathname) {
    setShownFor(pathname);
    setOpen(false);
  }

  return (
    <aside className={styles.sidebar}>
      <div className={styles.top}>
        {brand}
        <button
          ref={button}
          type="button"
          className={styles.menuButton}
          aria-expanded={open}
          aria-controls="sidebar-panel"
          onClick={() => setOpen((o) => !o)}
        >
          <span aria-hidden="true" className={styles.menuIcon} data-open={open || undefined} />
          Menu
        </button>
      </div>
      <div
        id="sidebar-panel"
        className={styles.panel}
        data-open={open || undefined}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            setOpen(false);
            button.current?.focus();
          }
        }}
      >
        {children}
      </div>
    </aside>
  );
}
