import type { Finding, FindingListItem, FindingStatus, Scan, ScanObject, Workflow } from '@migrax/contracts';
import type { findings, scanObjects, scans } from '../../database/schema';

type ScanRow = typeof scans.$inferSelect;
type FindingRow = typeof findings.$inferSelect;
type ObjectRow = typeof scanObjects.$inferSelect;

export function scanToDto(
  row: ScanRow,
  extra: {
    creator?: { id: string; name: string } | null;
    catalogue?: { hash: string; rules: number } | null;
  } = {},
): Scan {
  return {
    id: row.id,
    projectId: row.projectId,
    number: row.number,
    status: row.status,
    stage: row.stage,
    progress: row.progress,
    cancelRequested: row.cancelRequested,
    sourceFileName: row.sourceFileName,
    sourceSizeBytes: row.sourceSizeBytes,
    sourceSha256: row.sourceSha256,
    hasSeparateExtract: row.extractKey !== null,
    uploadId: row.uploadId,
    targetRelease: row.targetRelease,
    rootPackage: row.rootPackage,
    scope: row.scope ?? null,
    system: (row.system as Scan['system']) ?? null,
    summary: row.summary ?? null,
    prechecks: row.prechecks,
    warnings: row.warnings,
    catalogue: extra.catalogue ?? null,
    dictionary: row.dictionary ?? null,
    error: row.errorCode ? { code: row.errorCode, message: row.errorMessage ?? '' } : null,
    createdBy: extra.creator ?? null,
    createdAt: row.createdAt.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}

/** The decision columns joined onto a finding (all null when nobody has acted on it yet). */
export interface DecisionJoin {
  status: FindingStatus | null;
  assigneeId: string | null;
  assigneeName: string | null;
}

export function findingToListItem(row: FindingRow, decision?: DecisionJoin | null): FindingListItem {
  const hasWorkflow = row.certainty !== 'none';
  return {
    id: row.id,
    ruleId: row.ruleId,
    title: row.title,
    area: row.area,
    objectId: row.objectId,
    objectKey: row.objectKey,
    objectName: row.objectName,
    objectType: row.objectType,
    package: row.package,
    certainty: row.certainty,
    severity: row.severity,
    disposition: row.disposition,
    score: row.score,
    effortHours: row.effortHours,
    occurrenceCount: row.occurrenceCount,
    targets: row.targets,
    status: hasWorkflow ? (decision?.status ?? 'open') : null,
    assignee:
      hasWorkflow && decision?.assigneeId
        ? { id: decision.assigneeId, name: decision.assigneeName ?? '' }
        : null,
  };
}

export function findingToDto(row: FindingRow, workflow: Workflow): Finding {
  return {
    ...findingToListItem(row, {
      status: workflow.status,
      assigneeId: workflow.assignee?.id ?? null,
      assigneeName: workflow.assignee?.name ?? null,
    }),
    scanId: row.scanId,
    fingerprint: row.fingerprint,
    ruleVersion: row.ruleVersion,
    origin: row.origin === 'dictionary' ? 'dictionary' : 'catalogue',
    description: row.description,
    occurrences: row.occurrences,
    dependents: row.dependents,
    usage: row.usage ?? null,
    fix: row.fix,
    source: row.source,
    workflow,
  };
}

export function objectToDto(row: ObjectRow): ScanObject {
  return {
    id: row.id,
    objectKey: row.objectKey,
    type: row.type,
    name: row.name,
    package: row.package,
    description: row.description,
    loc: row.loc,
    unreadable: row.unreadable,
    runs: row.runs,
    lastRun: row.lastRun,
    findingCount: row.findingCount,
    maxSeverity: row.maxSeverity,
    dependentsTotal: row.dependentsTotal,
  };
}
