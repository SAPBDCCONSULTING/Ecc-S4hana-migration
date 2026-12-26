import type { FindingStatus, UserStatus } from '@migrax/contracts';
import type { BadgeTone } from '@/components/ui/Badge';

/** Short status names for tables, cards and badges. */
export const STATUS_SHORT: Record<FindingStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  fixed: 'Fixed',
  verified: 'Verified',
  retired: 'Retired',
  dismissed: 'Dismissed',
};

export const STATUS_TONE: Record<FindingStatus, BadgeTone> = {
  open: 'neutral',
  in_progress: 'info',
  fixed: 'warn',
  verified: 'good',
  retired: 'warn',
  dismissed: 'neutral',
};

/** What each status means for the person looking at it. */
export const STATUS_HELP: Record<FindingStatus, string> = {
  open: 'Nobody is working on this yet.',
  in_progress: 'Someone is working on this.',
  fixed:
    'Marked fixed. Upload a new export after the change: a re-scan that no longer finds it marks it Verified, and one that still finds it reopens it.',
  verified: 'A re-scan no longer finds this. If a later scan finds it again, it reopens.',
  retired:
    'The object is to be deleted. A re-scan whose export no longer contains the object marks it Verified.',
  dismissed: 'Closed without a change. The reason is kept in the history and the report.',
};

/** Button text for a status change, which depends on where the finding comes from. */
export function actionLabel(from: FindingStatus, to: UserStatus): string {
  switch (to) {
    case 'in_progress':
      return from === 'fixed' ? 'Back to in progress' : 'Start work';
    case 'fixed':
      return 'Mark fixed';
    case 'retired':
      return 'Retire object';
    case 'dismissed':
      return 'Dismiss';
    case 'open':
      return from === 'in_progress' ? 'Stop work' : 'Reopen';
  }
}
