import Link from 'next/link';
import type { ReactNode } from 'react';
import { formatNumber } from '@/lib/format';
import styles from './BarList.module.css';

export interface BarItem {
  key: string;
  label: ReactNode;
  /** Plain-text label for the tooltip and screen readers. */
  text: string;
  value: number;
  href?: string;
  tone?: 'critical' | 'high' | 'medium' | 'low' | 'neutral';
}

/** Horizontal bars with the value written next to each one, so the bar length is never the only signal. */
export function BarList({ items, label }: { items: BarItem[]; label: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className={styles.bars} aria-label={label}>
      {items.map((i) => {
        const body = (
          <>
            <span className={styles.label}>{i.label}</span>
            <span className={styles.track} aria-hidden="true">
              <span
                className={`${styles.fill} ${styles[i.tone ?? 'neutral']}`}
                style={{ width: `${(i.value / max) * 100}%` }}
              />
            </span>
            <span className={styles.value}>{formatNumber(i.value)}</span>
          </>
        );
        return (
          <li key={i.key} title={`${i.text}: ${formatNumber(i.value)}`}>
            {i.href && i.value > 0 ? (
              <Link
                href={i.href}
                className={styles.row}
                aria-label={`${i.text}: ${formatNumber(i.value)}. Show these findings`}
              >
                {body}
              </Link>
            ) : (
              <span className={styles.row}>{body}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
