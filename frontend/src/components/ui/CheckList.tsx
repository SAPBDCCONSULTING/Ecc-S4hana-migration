import type { Precheck } from '@migrax/contracts';
import { Badge, type BadgeTone } from './Badge';
import styles from './CheckList.module.css';

const LEVEL: Record<Precheck['level'], { label: string; tone: BadgeTone }> = {
  blocker: { label: 'Blocker', tone: 'bad' },
  warning: { label: 'Warning', tone: 'warn' },
  info: { label: 'Note', tone: 'info' },
};

/** Readiness pre-checks: level (in words, not only colour), title and explanation. */
export function CheckList({ checks }: { checks: Precheck[] }) {
  return (
    <ul className={styles.checks}>
      {checks.map((p) => (
        <li key={p.id} className={styles[p.level]}>
          <div className={styles.head}>
            <Badge tone={LEVEL[p.level].tone}>{LEVEL[p.level].label}</Badge>
            <strong>{p.title}</strong>
          </div>
          <p className={styles.message}>{p.message}</p>
        </li>
      ))}
    </ul>
  );
}
