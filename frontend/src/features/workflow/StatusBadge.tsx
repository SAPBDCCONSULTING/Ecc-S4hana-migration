import type { FindingStatus } from '@migrax/contracts';
import { Badge } from '@/components/ui/Badge';
import { STATUS_SHORT, STATUS_TONE } from './status';

export function StatusBadge({ status }: { status: FindingStatus | null }) {
  if (!status) return <span aria-label="No status (no action needed)">—</span>;
  return <Badge tone={STATUS_TONE[status]}>{STATUS_SHORT[status]}</Badge>;
}
