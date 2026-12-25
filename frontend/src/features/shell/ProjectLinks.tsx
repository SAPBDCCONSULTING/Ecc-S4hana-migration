'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import type { ObjectSection } from '@/features/scans/object-sections';
import { formatNumber } from '@/lib/format';
import styles from './ProjectSidebar.module.css';

type Item = { href: string; label: string; active: boolean; count?: string };

/**
 * The project menu. Active states come from the URL in the browser, so they are right even when the
 * sidebar was rendered for the previous page during a client-side navigation.
 */
export function ProjectLinks({
  projectId,
  scanId,
  hasResults,
  remaining,
  canRun,
  objectSection,
}: {
  projectId: string;
  /** The scan the results links point to; null before the first scan. */
  scanId: string | null;
  /** The scan finished, so it has findings, objects and the rest. Otherwise only its progress page exists. */
  hasResults: boolean;
  /** Findings still to fix (open or in progress), shown as a count next to Findings. */
  remaining: number | null;
  canRun: boolean;
  /** On an object page: which section lists the object. */
  objectSection?: ObjectSection;
}) {
  const pathname = usePathname();
  const board = useSearchParams().get('view') === 'board';
  const scan = scanId ? `/scans/${scanId}` : null;
  const under = (path: string) => pathname === path || pathname.startsWith(`${path}/`);

  const results: Item[] = !scan
    ? []
    : !hasResults
      ? [{ href: scan, label: 'Scan progress', active: pathname === scan }]
      : [
          { href: scan, label: 'Overview', active: pathname === scan },
          {
            href: `${scan}/findings`,
            label: 'Findings',
            active: (pathname === `${scan}/findings` && !board) || under('/findings'),
            count: remaining ? formatNumber(remaining) : undefined,
          },
          {
            href: `${scan}/findings?view=board`,
            label: 'Board',
            active: pathname === `${scan}/findings` && board,
          },
          {
            href: `${scan}/data-model`,
            label: 'Data model',
            active: under(`${scan}/data-model`) || (under('/objects') && objectSection === 'data-model'),
          },
          {
            href: `${scan}/code`,
            label: 'Code & CDS',
            active: under(`${scan}/code`) || (under('/objects') && objectSection === 'code'),
          },
          { href: `${scan}/impact`, label: 'Impact map', active: under(`${scan}/impact`) },
          { href: `${scan}/changes`, label: 'Changes', active: under(`${scan}/changes`) },
          { href: `${scan}/report`, label: 'Report', active: under(`${scan}/report`) },
        ];
  const project: Item[] = [
    { href: `/projects/${projectId}`, label: 'Scans', active: pathname === `/projects/${projectId}` },
    ...(canRun
      ? [
          {
            href: `/projects/${projectId}/scans/new`,
            label: 'New scan',
            active: under(`/projects/${projectId}/scans/new`),
          },
        ]
      : []),
    {
      href: `/projects/${projectId}/settings`,
      label: 'Settings',
      active: under(`/projects/${projectId}/settings`),
    },
  ];

  return (
    <>
      {results.length > 0 && <Group title="Results" items={results} />}
      {!scan && <p className={styles.hint}>Results appear here after the first scan.</p>}
      <Group title="Project" items={project} />
    </>
  );
}

function Group({ title, items }: { title: string; items: Item[] }) {
  const id = `nav-${title.toLowerCase()}`;
  return (
    <div className={styles.group}>
      <span id={id} className={styles.groupTitle}>
        {title}
      </span>
      <ul className={styles.links} aria-labelledby={id}>
        {items.map((i) => (
          <li key={i.href}>
            <Link
              href={i.href}
              className={i.active ? `${styles.link} ${styles.active}` : styles.link}
              aria-current={i.active ? 'page' : undefined}
            >
              {i.label}
              {i.count && (
                <span className={styles.count} title="Open or in progress">
                  {i.count}
                  <span className="visually-hidden"> still to fix</span>
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
