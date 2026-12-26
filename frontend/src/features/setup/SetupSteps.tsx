import Link from 'next/link';
import styles from './SetupSteps.module.css';

export const SETUP_STEPS = ['Project', 'Upload export', 'Pre-checks', 'Scope'] as const;

/**
 * Where the user is in project setup. Finished steps link back when a href is given; the current step is
 * marked for screen readers with aria-current.
 */
export function SetupSteps({
  current,
  hrefs = {},
}: {
  /** 1-based index into SETUP_STEPS. */
  current: number;
  hrefs?: Partial<Record<number, string>>;
}) {
  return (
    <nav aria-label="Setup progress">
      <ol className={styles.steps}>
        {SETUP_STEPS.map((label, i) => {
          const n = i + 1;
          const state = n < current ? 'done' : n === current ? 'current' : 'todo';
          const href = n < current ? hrefs[n] : undefined;
          const content = (
            <>
              <span className={styles.dot} aria-hidden="true">
                {state === 'done' ? '✓' : n}
              </span>
              <span>
                {label}
                {state === 'done' && <span className="visually-hidden"> (done)</span>}
              </span>
            </>
          );
          return (
            <li key={label} className={styles[state]} aria-current={state === 'current' ? 'step' : undefined}>
              {href ? <Link href={href}>{content}</Link> : content}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
