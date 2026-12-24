import type { Certainty, Disposition, ScanStage, ScanStatus, Severity } from '@migrax/contracts';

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

export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};
export const CERTAINTY_LABEL: Record<Certainty, string> = {
  confirmed: 'Confirmed',
  potential: 'Needs review',
  none: 'No action',
};
export const DISPOSITION_LABEL: Record<Disposition, string> = {
  fix: 'Fix (suggestion available)',
  manual: 'Fix manually',
  retire: 'Retire (never used)',
  none: 'No action',
};
/** Short form for tables and charts where the full label would be cut off. */
export const DISPOSITION_SHORT: Record<Disposition, string> = {
  fix: 'Fix · suggestion',
  manual: 'Fix manually',
  retire: 'Retire',
  none: 'No action',
};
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
export const OBJECT_TYPE_LABEL: Record<string, string> = {
  PROG: 'Program',
  CLAS: 'Class',
  INTF: 'Interface',
  FUGR: 'Function group',
  TABL: 'Table / structure',
  DTEL: 'Data element',
  DOMA: 'Domain',
  DDLS: 'CDS view',
  VIEW: 'Dictionary view',
  TTYP: 'Table type',
  ENHO: 'Enhancement',
  TRAN: 'Transaction',
  OTHER: 'Other',
};
