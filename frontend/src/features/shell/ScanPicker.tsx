'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { DropdownMenu } from 'radix-ui';
import type { ObjectSection } from '@/features/scans/object-sections';
import styles from './ScanPicker.module.css';

export type PickerScan = {
  id: string;
  number: number;
  /** Only finished scans have results pages; others open on their progress or error page. */
  succeeded: boolean;
  /** Date and "latest", for the button. Formatted on the server, like `detail`. */
  when: string;
  /** Date, "latest", and the findings to resolve or the scan's status, for the menu. */
  detail: string;
};

/** Results section of the current URL, so switching scans keeps you on the same kind of page. */
function sectionOf(pathname: string, currentId: string | null, objectSection?: ObjectSection): string {
  if (currentId && pathname.startsWith(`/scans/${currentId}/`))
    return pathname.slice(`/scans/${currentId}`.length);
  if (pathname.startsWith('/findings/')) return '/findings';
  if (pathname.startsWith('/objects/')) return `/${objectSection ?? 'code'}`;
  return '';
}

/** Switches between the project's scans; the menu handles focus, arrow keys and Escape. */
export function ScanPicker({
  scans,
  currentId,
  projectId,
  objectSection,
}: {
  scans: PickerScan[];
  currentId: string | null;
  projectId: string;
  objectSection?: ObjectSection;
}) {
  const pathname = usePathname();
  const section = sectionOf(pathname, currentId, objectSection);
  const current = scans.find((s) => s.id === currentId);

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className={styles.trigger}>
        <span className={styles.label}>
          <strong>{current ? `Scan #${current.number}` : 'Choose a scan'}</strong>
          {current && <small>{current.when}</small>}
        </span>
        <span className="visually-hidden">, change scan</span>
        <span aria-hidden="true" className={styles.chevron} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className={styles.menu} align="start" sideOffset={6} collisionPadding={8}>
          <DropdownMenu.Label className={styles.menuLabel}>Recent scans</DropdownMenu.Label>
          {scans.map((s) => (
            <DropdownMenu.Item key={s.id} asChild className={styles.item}>
              <Link
                href={`/scans/${s.id}${s.succeeded ? section : ''}`}
                aria-current={s.id === currentId ? 'page' : undefined}
              >
                <strong>Scan #{s.number}</strong>
                <small>{s.detail}</small>
                {s.id === currentId && (
                  <span className={styles.check} aria-hidden="true">
                    ✓
                  </span>
                )}
              </Link>
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Separator className={styles.separator} />
          <DropdownMenu.Item asChild className={styles.item}>
            <Link href={`/projects/${projectId}`}>All scans</Link>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
