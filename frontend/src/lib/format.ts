import type { ScanStage, ScanStatus } from '@migrax/contracts';

const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const numberFmt = new Intl.NumberFormat('en-GB');

export const formatDate = (iso: string) => dateFmt.format(new Date(iso));
export const formatDateTime = (iso: string) => dateTimeFmt.format(new Date(iso));
export const formatNumber = (n: number) => numberFmt.format(n);
/** The source release as the export states it ("SAP ECC 6.0 EHP8" or just "6.0"), with "ECC" added only when missing. */
export const eccRelease = (release: string) => (/\bECC\b/i.test(release) ? release : `ECC ${release}`);
export const formatHours = (h: number) => `${numberFmt.format(Math.round(h * 10) / 10)} h`;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function formatDuration(fromIso: string, toIso: string): string {
  const s = Math.max(0, Math.round((new Date(toIso).getTime() - new Date(fromIso).getTime()) / 1000));
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min ${s % 60} s`;
}

export {
  CERTAINTY_LABEL,
  DISPOSITION_LABEL,
  DISPOSITION_SHORT,
  FINDING_STATUS_LABEL,
  OBJECT_TYPE_LABEL,
  SEVERITY_LABEL,
} from '@migrax/contracts';

export const STATUS_LABEL: Record<ScanStatus, string> = {
  queued: 'Queued',
  running: 'Running',
  succeeded: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};
export const STAGE_LABEL: Record<ScanStage, string> = {
  queued: 'Waiting for a worker',
  downloading: 'Reading the export',
  analysing: 'Analysing code and dictionary',
  saving: 'Saving results',
  done: 'Done',
};
