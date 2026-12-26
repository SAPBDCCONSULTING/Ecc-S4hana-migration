import type { AiUsage, Project } from '@migrax/contracts';
import styles from '@/features/settings/Settings.module.css';
import { AiSwitch } from './AiSwitch';
import aiStyles from './AiSettings.module.css';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 });
/** Real requests cost fractions of a cent; "$0.00" would read as free. */
const money = (n: number) => (n > 0 && n < 0.01 ? 'less than $0.01' : usd.format(n));
const monthFmt = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export function providerName(usage: AiUsage): string {
  return usage.provider === 'fake' ? 'the test AI provider (no data leaves this server)' : 'OpenAI';
}

function Usage({ usage }: { usage: AiUsage }) {
  const share = usage.budgetUsd > 0 ? Math.min(1, usage.spentUsd / usage.budgetUsd) : 1;
  const month = monthFmt.format(new Date(`${usage.period}-01T00:00:00Z`));
  return (
    <div className={aiStyles.usage}>
      <p className={aiStyles.spend}>
        <strong>{money(usage.spentUsd)}</strong> of {usd.format(usage.budgetUsd)} used in {month}
      </p>
      <div className={aiStyles.track} aria-hidden="true">
        <div
          className={share >= 0.9 ? `${aiStyles.fill} ${aiStyles.high}` : aiStyles.fill}
          style={{ width: `${Math.max(share * 100, usage.spentUsd > 0 ? 1 : 0)}%` }}
        />
      </div>
      <p className={styles.note}>
        {usage.requests} request{usage.requests === 1 ? '' : 's'} in the organisation this month,{' '}
        {usage.projectRequests} in this project. The budget is shared by all projects and resets on the 1st;
        each person can make {usage.perUserHourLimit} requests per hour. Model: {usage.model}.
      </p>
    </div>
  );
}

/** Settings section: what AI assist sends, the opt-in (leads and admins) and this month's spend. */
export function AiSettings({
  project,
  usage,
  canEdit,
}: {
  project: Project;
  usage: AiUsage;
  canEdit: boolean;
}) {
  if (!usage.available) {
    return (
      <p>
        AI assist is not set up on this server. An administrator can enable it by configuring an OpenAI API
        key (see the README).
      </p>
    );
  }
  const name = providerName(usage);
  return (
    <>
      <p>
        AI assist explains findings and suggests code changes. Nothing is sent until someone clicks Explain or
        Suggest a fix; then the source code of that object, the rule and the places found go to {name}. User
        names, emails and the SAP system id are never sent. Answers are suggestions to review, never applied
        automatically.
      </p>
      {canEdit ? (
        <AiSwitch project={project} providerName={name} />
      ) : (
        <p className={styles.current}>
          AI assist is <strong>{project.aiEnabled ? 'on' : 'off'}</strong> for this project.
        </p>
      )}
      <Usage usage={usage} />
    </>
  );
}
