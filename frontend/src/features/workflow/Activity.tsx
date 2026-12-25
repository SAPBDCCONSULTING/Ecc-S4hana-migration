import type { Activity } from '@migrax/contracts';
import { formatDateTime } from '@/lib/format';
import { CommentForm } from './CommentForm';
import { STATUS_SHORT } from './status';
import styles from './Workflow.module.css';

function describe(a: Activity): string {
  const who = a.actor?.name ?? (a.scanNumber ? `Scan #${a.scanNumber}` : 'A re-scan');
  if (a.kind === 'comment') return `${who} commented`;
  if (a.kind === 'assignment') {
    return a.assignee ? `${who} made ${a.assignee.name} the owner` : `${who} removed the owner`;
  }
  const to = a.toStatus ? STATUS_SHORT[a.toStatus] : '';
  const from = a.fromStatus ? STATUS_SHORT[a.fromStatus] : '';
  return from ? `${who} changed the status from ${from} to ${to}` : `${who} set the status to ${to}`;
}

/** History and comments of a finding, across every scan of the project. */
export function ActivityFeed({
  findingId,
  items,
  canComment,
}: {
  findingId: string;
  items: Activity[];
  canComment: boolean;
}) {
  return (
    <section className={styles.panel} aria-labelledby="activity-title">
      <h2 id="activity-title">History and comments</h2>
      {items.length === 0 ? (
        <p className={styles.help}>No changes or comments yet.</p>
      ) : (
        <ol className={styles.feed}>
          {items.map((a) => (
            <li key={a.id} className={a.kind === 'comment' ? styles.comment : undefined}>
              <div className={styles.feedHead}>
                <span>{describe(a)}</span>
                <time dateTime={a.createdAt}>{formatDateTime(a.createdAt)}</time>
              </div>
              {a.body && <p className={styles.body}>{a.body}</p>}
            </li>
          ))}
        </ol>
      )}
      {canComment && <CommentForm findingId={findingId} />}
    </section>
  );
}
