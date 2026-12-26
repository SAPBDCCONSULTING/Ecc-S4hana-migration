import type { ReactNode } from 'react';
import styles from './StatTile.module.css';

export function StatTile({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'alert';
}) {
  return (
    <div className={`${styles.tile} ${tone === 'alert' ? styles.alert : ''}`}>
      <span className={styles.label}>{label}</span>
      <strong className={styles.value}>{value}</strong>
      {hint && <small className={styles.hint}>{hint}</small>}
    </div>
  );
}
