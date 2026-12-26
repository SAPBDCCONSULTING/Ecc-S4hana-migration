import type { ScanStatus } from '@migrax/contracts';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { STATUS_LABEL } from '@/lib/format';

const TONE: Record<ScanStatus, BadgeTone> = {
  queued: 'neutral',
  running: 'info',
  succeeded: 'good',
  failed: 'bad',
  cancelled: 'warn',
};

export function ScanStatusBadge({ status }: { status: ScanStatus }) {
  return <Badge tone={TONE[status]}>{STATUS_LABEL[status]}</Badge>;
}
