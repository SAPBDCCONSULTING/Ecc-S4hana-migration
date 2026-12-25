import type { Role } from './identity';
import type { Certainty, Disposition, Severity } from './scans';
import type { FindingStatus } from './workflow';

/** Display labels shared by the web app and the server reports, so both use the same words. */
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
export const FINDING_STATUS_LABEL: Record<FindingStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  fixed: 'Fixed, waiting for re-scan',
  verified: 'Verified',
  retired: 'Retired, waiting for re-scan',
  dismissed: 'Dismissed',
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
export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Admin',
  lead: 'Project lead',
  developer: 'Developer',
  viewer: 'Viewer',
};
