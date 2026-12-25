import type { Project } from '@migrax/contracts';
import { scopeText } from '@/features/setup/ScopeSummary';
import styles from './Settings.module.css';

/** The settings as text, for people who may not change them. */
export function ProjectFacts({ project }: { project: Project }) {
  return (
    <dl className={styles.facts}>
      <div>
        <dt>Name</dt>
        <dd>{project.name}</dd>
      </div>
      <div>
        <dt>Description</dt>
        <dd>{project.description ?? 'None'}</dd>
      </div>
      <div>
        <dt>Target release</dt>
        <dd>S/4HANA {project.targetRelease}</dd>
      </div>
      <div>
        <dt>Scope of the next scan</dt>
        <dd>{scopeText(project.scope)}</dd>
      </div>
    </dl>
  );
}
