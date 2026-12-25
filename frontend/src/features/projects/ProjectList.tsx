import type { Project } from '@migrax/contracts';
import Link from 'next/link';
import { ButtonLink } from '@/components/ui/Button';
import styles from './ProjectList.module.css';

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function ProjectList({
  projects,
  canCreate,
  hasMore,
}: {
  projects: Project[];
  canCreate: boolean;
  hasMore: boolean;
}) {
  if (projects.length === 0) {
    return (
      <div className={styles.empty}>
        <h2>No projects yet</h2>
        <p>
          {canCreate
            ? 'Create a project to upload an ECC export and start the assessment.'
            : 'Ask a project lead in your organisation to create one.'}
        </p>
        {canCreate && (
          <ButtonLink href="/projects/new" variant="primary">
            Start a new assessment
          </ButtonLink>
        )}
      </div>
    );
  }
  return (
    <>
      <ul className={styles.grid}>
        {projects.map((p) => (
          <li key={p.id} className={styles.card}>
            <h2 className={styles.name}>
              <Link href={`/projects/${p.id}`} className={styles.cardLink}>
                {p.name}
              </Link>
            </h2>
            <p className={styles.meta}>ECC → S/4HANA {p.targetRelease} · Brownfield</p>
            {p.description && <p className={styles.description}>{p.description}</p>}
            <p className={styles.date}>Created {dateFormat.format(new Date(p.createdAt))}</p>
          </li>
        ))}
      </ul>
      {hasMore && <p className={styles.more}>Showing the 50 most recent projects.</p>}
    </>
  );
}
