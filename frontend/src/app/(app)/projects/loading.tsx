import styles from '@/features/projects/ProjectList.module.css';

export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading projects">
      <div className={styles.skeletonTitle} />
      <div className={styles.grid}>
        {[0, 1, 2].map((i) => (
          <div key={i} className={`${styles.card} ${styles.skeleton}`} />
        ))}
      </div>
    </div>
  );
}
