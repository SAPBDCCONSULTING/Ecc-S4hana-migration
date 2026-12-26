import { NavLink } from './NavLink';
import styles from './AppShell.module.css';

/** Navigation outside a project. */
export function MainNav() {
  return (
    <nav aria-label="Main" className={styles.nav}>
      <NavLink href="/projects">Projects</NavLink>
    </nav>
  );
}
