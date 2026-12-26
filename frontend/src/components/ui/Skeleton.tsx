import styles from './Skeleton.module.css';

type Block = 'title' | 'tiles' | 'panel' | 'table';

/** Placeholder shaped like the page that is loading, so nothing jumps when it arrives. */
export function PageSkeleton({ label, blocks }: { label: string; blocks: Block[] }) {
  return (
    <div className={styles.page} aria-busy="true" aria-label={label}>
      {blocks.map((b, i) =>
        b === 'tiles' ? (
          <div key={i} className={styles.tiles}>
            {[0, 1, 2, 3].map((t) => (
              <div key={t} className={`${styles.shimmer} ${styles.tile}`} />
            ))}
          </div>
        ) : (
          <div key={i} className={`${styles.shimmer} ${styles[b]}`} />
        ),
      )}
    </div>
  );
}
