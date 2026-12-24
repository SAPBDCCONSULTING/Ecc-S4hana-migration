import type { Severity } from '@migrax/contracts';
import { SEVERITY_LABEL } from '@/lib/format';
import styles from './SeverityLabel.module.css';

/** Severity is always shown as text plus a coloured marker, never colour alone. */
export function SeverityLabel({ severity }: { severity: Severity }) {
  return (
    <span className={styles.severity}>
      <i className={styles[severity]} aria-hidden="true" />
      {SEVERITY_LABEL[severity]}
    </span>
  );
}
