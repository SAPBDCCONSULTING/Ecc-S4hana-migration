'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { formatNumber } from '@/lib/format';
import styles from './ImpactMap.module.css';

/** Picks the SAP change (rule) to map; the choice lives in the URL so the view can be shared. */
export function RulePicker({
  rules,
  value,
}: {
  rules: { value: string; title: string; count: number }[];
  value: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  return (
    <label className={styles.picker}>
      <span>SAP change</span>
      <select
        value={value}
        aria-busy={pending || undefined}
        onChange={(e) =>
          startTransition(() =>
            router.replace(`${pathname}?ruleId=${encodeURIComponent(e.target.value)}`, { scroll: false }),
          )
        }
      >
        {rules.map((r) => (
          <option key={r.value} value={r.value}>
            {r.value} · {r.title} ({formatNumber(r.count)})
          </option>
        ))}
      </select>
    </label>
  );
}
