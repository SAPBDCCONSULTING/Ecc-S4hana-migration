import { type ProjectMember, ROLE_LABEL } from '@migrax/contracts';
import styles from './Settings.module.css';

/** Who can open the project. Read-only: access is managed per organisation by an administrator. */
export function MembersList({ members, organization }: { members: ProjectMember[]; organization: string }) {
  return (
    <>
      <p>
        Everyone in {organization} can open this project. An administrator manages who belongs to the
        organisation and their role.
      </p>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <caption className="visually-hidden">People with access, highest role first</caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Email</th>
              <th scope="col">Role</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id}>
                <td>{m.name}</td>
                <td className={styles.email}>{m.email}</td>
                <td>{ROLE_LABEL[m.role]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={styles.note}>
        Project leads and admins can change settings; developers can work on findings; viewers can only read.
      </p>
    </>
  );
}
