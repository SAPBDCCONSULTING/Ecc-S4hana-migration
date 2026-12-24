import type { ReactNode } from 'react';
import styles from './Alert.module.css';

export function Alert({
  tone = 'bad',
  title,
  children,
}: {
  tone?: 'bad' | 'warn' | 'good' | 'info';
  title?: string;
  children: ReactNode;
}) {
  return (
    <div className={`${styles.alert} ${styles[tone]}`} role={tone === 'bad' ? 'alert' : 'status'}>
      {title && <strong className={styles.title}>{title}</strong>}
      <div>{children}</div>
    </div>
  );
}
