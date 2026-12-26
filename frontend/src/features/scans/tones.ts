import type { Certainty } from '@migrax/contracts';
import type { BadgeTone } from '@/components/ui/Badge';

export const CERTAINTY_TONE: Record<Certainty, BadgeTone> = {
  confirmed: 'info',
  potential: 'warn',
  none: 'neutral',
};
