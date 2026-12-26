import { Inject, Injectable } from '@nestjs/common';
import { OBJECT_GROUP } from '@migrax/abap-parser';
import { type FindingStatus, rescanOutcome, type RescanReason, type Severity } from '@migrax/contracts';
import type { ScanReport } from '@migrax/scanner';
import { and, desc, eq, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import { DB, type Database } from '../database/database.module';
import {
  type CatalogueRuleSummary,
  catalogueReleases,
  findingActivity,
  findingDecisions,
  findings,
  scanObjects,
  scans,
  uploads,
} from '../database/schema';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

const RESCAN_NOTE: Record<RescanReason, (n: number) => string> = {
  gone: (n) => `No longer found by scan #${n}.`,
  object_removed: (n) => `The object is no longer in scan #${n}.`,
  found_again: (n) => `Found again by scan #${n}.`,
  still_found: (n) => `Still found by scan #${n}, whose export was uploaded after it was marked fixed.`,
};

/** What one re-scan can conclude about a fingerprint it does or does not report. */
interface Coverage {
  found: Set<string>;
  objects: Set<string>;
  packages: Set<string>;
  rules: Set<string>;
  groups: Set<string> | null;
  scopePackages: Set<string> | null;
}

function covers(c: Coverage, d: { ruleId: string; objectType: string; package: string }): boolean {
  const group = (OBJECT_GROUP as Record<string, string | undefined>)[d.objectType];
  return (
    c.rules.has(d.ruleId) &&
    group !== undefined &&
    (c.groups === null || c.groups.has(group)) &&
    (c.scopePackages === null || c.scopePackages.has(d.package)) &&
    c.packages.has(d.package)
  );
}

/** Stored per finding; the true count is kept in occurrence_count. Keeps one finding row bounded. */
export const MAX_STORED_OCCURRENCES = 200;
/** Parse warnings kept on the scan row (the rest are counted). */
const MAX_STORED_WARNINGS = 500;
const CHUNK = 500;

const SEVERITY_RANK: Record<Severity, number> = { low: 0, medium: 1, high: 2, critical: 3 };

function chunks<T>(items: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

@Injectable()
export class ScanPersistence {
  constructor(@Inject(DB) private readonly db: Database) {}

  /**
   * Saves objects and findings and marks the scan succeeded, all in one transaction. Rows from an earlier
   * attempt are removed first, so a retried job never duplicates results.
   */
  async saveResult(
    scanId: string,
    report: ScanReport,
    rules: CatalogueRuleSummary[],
    rulesRun: string[],
    timings: Record<string, number>,
  ): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      // Lock the scan row; stop if someone cancelled or another attempt already finished it.
      const [current] = await tx
        .select({ status: scans.status, cancelRequested: scans.cancelRequested })
        .from(scans)
        .where(eq(scans.id, scanId))
        .for('update');
      if (!current || current.status !== 'running' || current.cancelRequested) return false;

      await tx.delete(findings).where(eq(findings.scanId, scanId));
      await tx.delete(scanObjects).where(eq(scanObjects.scanId, scanId));

      await tx
        .insert(catalogueReleases)
        .values({ hash: report.meta.catalogueHash, ruleCount: rules.length, rules })
        .onConflictDoNothing({ target: catalogueReleases.hash });
      const [release] = await tx
        .select({ id: catalogueReleases.id })
        .from(catalogueReleases)
        .where(eq(catalogueReleases.hash, report.meta.catalogueHash));

      // Per object: actionable finding count and worst severity.
      const perObject = new Map<string, { count: number; max: Severity | null }>();
      for (const f of report.findings) {
        if (f.certainty === 'none') continue;
        const agg = perObject.get(f.objectKey) ?? { count: 0, max: null };
        agg.count++;
        if (!agg.max || SEVERITY_RANK[f.severity] > SEVERITY_RANK[agg.max]) agg.max = f.severity;
        perObject.set(f.objectKey, agg);
      }

      const objectIds = new Map<string, string>();
      for (const batch of chunks(report.objects)) {
        const inserted = await tx
          .insert(scanObjects)
          .values(
            batch.map((o) => ({
              scanId,
              objectKey: o.key,
              type: o.type,
              name: o.name,
              package: o.package,
              description: o.description ?? null,
              loc: o.loc,
              unreadable: o.unreadable,
              runs: o.usage?.runs ?? null,
              lastRun: o.usage?.lastRun ?? null,
              files: o.files,
              sourceHash: o.sourceHash,
              tableClass: o.tableClass ?? null,
              fields: o.fields ?? null,
              uses: o.uses,
              usedBy: o.usedBy,
              dependentsTotal: o.dependentsTotal,
              findingCount: perObject.get(o.key)?.count ?? 0,
              maxSeverity: perObject.get(o.key)?.max ?? null,
            })),
          )
          .returning({ id: scanObjects.id, key: scanObjects.objectKey });
        for (const r of inserted) objectIds.set(r.key, r.id);
      }

      for (const batch of chunks(report.findings)) {
        await tx.insert(findings).values(
          batch.map((f) => ({
            scanId,
            objectId: objectIds.get(f.objectKey) ?? null,
            fingerprint: f.fingerprint,
            ruleId: f.ruleId,
            ruleVersion: f.ruleVersion,
            origin: f.origin,
            objectKey: f.objectKey,
            objectName: f.objectName,
            objectType: f.objectType,
            package: f.package,
            title: f.title,
            area: f.area,
            description: f.description,
            certainty: f.certainty,
            severity: f.severity,
            disposition: f.disposition,
            score: f.score,
            effortHours: f.effortHours,
            occurrenceCount: f.occurrences.length,
            targets: f.targets,
            occurrences: f.occurrences.slice(0, MAX_STORED_OCCURRENCES),
            dependents: f.dependents,
            usage: f.usage,
            fix: f.fix,
            source: f.source,
            searchText: [f.objectName, f.ruleId, f.title, ...f.targets].join(' ').toLowerCase(),
          })),
        );
      }

      await this.carryOver(tx, scanId, report, rulesRun);

      const warnings = report.warnings.slice(0, MAX_STORED_WARNINGS);
      if (report.warnings.length > MAX_STORED_WARNINGS) {
        warnings.push({
          message: `${report.warnings.length - MAX_STORED_WARNINGS} more warnings not shown.`,
        });
      }
      await tx
        .update(scans)
        .set({
          status: 'succeeded',
          stage: 'done',
          progress: 100,
          finishedAt: new Date(),
          catalogueReleaseId: release?.id ?? null,
          engineVersion: report.meta.engine,
          rootPackage: report.rootPackage,
          system: report.system as Record<string, unknown>,
          summary: report.summary,
          prechecks: report.prechecks,
          warnings,
          stats: report.stats as unknown as Record<string, unknown>,
          dictionary: report.meta.dictionary
            ? { source: report.meta.dictionary.source.system, target: report.meta.dictionary.target.system }
            : null,
          timings: { ...timings, ...report.meta.durationMs },
          errorCode: null,
          errorMessage: null,
        })
        .where(eq(scans.id, scanId));
      return true;
    });
  }

  /**
   * Applies this scan to the project's finding decisions (see rescanOutcome): findings that are gone become
   * verified, verified findings found again reopen, and so on. Only concludes for what the scan could have found
   * (rule ran, object type and package in scope, package in the export). Untouched findings of the previous
   * successful scan that are gone are recorded as verified too. Every change is logged as system activity.
   */
  private async carryOver(tx: Tx, scanId: string, report: ScanReport, rulesRun: string[]): Promise<void> {
    const [scan] = await tx
      .select({
        projectId: scans.projectId,
        organizationId: scans.organizationId,
        number: scans.number,
        scope: scans.scope,
        createdAt: scans.createdAt,
        uploadedAt: uploads.createdAt,
      })
      .from(scans)
      .leftJoin(uploads, eq(uploads.id, scans.uploadId))
      .where(eq(scans.id, scanId));
    if (!scan) return;
    const coverage: Coverage = {
      found: new Set(report.findings.map((f) => f.fingerprint)),
      objects: new Set(report.objects.map((o) => o.key)),
      packages: new Set(report.objects.map((o) => o.package)),
      rules: new Set(rulesRun),
      groups: scan.scope ? new Set(scan.scope.groups) : null,
      scopePackages: scan.scope?.packages ? new Set(scan.scope.packages) : null,
    };
    const uploadedAt = scan.uploadedAt ?? scan.createdAt;
    const now = new Date();

    // Point decisions that are still found at this scan's finding.
    await tx.execute(sql`
      update finding_decisions d set last_finding_id = f.id, last_seen_scan_id = f.scan_id
      from findings f
      where f.scan_id = ${scanId} and d.project_id = ${scan.projectId} and d.fingerprint = f.fingerprint`);

    const decisions = await tx
      .select()
      .from(findingDecisions)
      .where(and(eq(findingDecisions.projectId, scan.projectId), ne(findingDecisions.status, 'dismissed')))
      .orderBy(findingDecisions.fingerprint)
      .for('update');
    const changes = new Map<
      FindingStatus,
      { fingerprint: string; from: FindingStatus; reason: RescanReason }[]
    >();
    for (const d of decisions) {
      const outcome = rescanOutcome({
        status: d.status,
        found: coverage.found.has(d.fingerprint),
        covered: covers(coverage, d),
        objectPresent: coverage.objects.has(d.objectKey),
        setBeforeUpload: d.statusChangedAt < uploadedAt,
      });
      if (!outcome) continue;
      const list = changes.get(outcome.status) ?? [];
      list.push({ fingerprint: d.fingerprint, from: d.status, reason: outcome.reason });
      changes.set(outcome.status, list);
    }
    const activity: (typeof findingActivity.$inferInsert)[] = [];
    const base = { projectId: scan.projectId, organizationId: scan.organizationId, scanId, createdAt: now };
    for (const [status, list] of changes) {
      for (const batch of chunks(list)) {
        await tx
          .update(findingDecisions)
          .set({
            status,
            reason: null,
            statusChangedAt: now,
            version: sql`${findingDecisions.version} + 1`,
            updatedBy: null,
            updatedAt: now,
          })
          .where(
            and(
              eq(findingDecisions.projectId, scan.projectId),
              inArray(
                findingDecisions.fingerprint,
                batch.map((c) => c.fingerprint),
              ),
            ),
          );
      }
      for (const c of list) {
        activity.push({
          ...base,
          fingerprint: c.fingerprint,
          kind: 'status',
          fromStatus: c.from,
          toStatus: status,
          body: RESCAN_NOTE[c.reason](scan.number),
        });
      }
    }

    // Findings of the previous successful scan that nobody acted on and that this scan no longer reports.
    const [previous] = await tx
      .select({ id: scans.id })
      .from(scans)
      .where(
        and(
          eq(scans.projectId, scan.projectId),
          eq(scans.status, 'succeeded'),
          lt(scans.number, scan.number),
        ),
      )
      .orderBy(desc(scans.number))
      .limit(1);
    if (previous) {
      const untouched = await tx
        .select({
          id: findings.id,
          fingerprint: findings.fingerprint,
          ruleId: findings.ruleId,
          objectKey: findings.objectKey,
          objectType: findings.objectType,
          package: findings.package,
          title: findings.title,
          severity: findings.severity,
        })
        .from(findings)
        .leftJoin(
          findingDecisions,
          and(
            eq(findingDecisions.projectId, scan.projectId),
            eq(findingDecisions.fingerprint, findings.fingerprint),
          ),
        )
        .where(
          and(
            eq(findings.scanId, previous.id),
            ne(findings.certainty, 'none'),
            isNull(findingDecisions.fingerprint),
          ),
        );
      const gone = untouched.filter((f) => !coverage.found.has(f.fingerprint) && covers(coverage, f));
      for (const batch of chunks(gone)) {
        await tx
          .insert(findingDecisions)
          .values(
            batch.map((f) => ({
              projectId: scan.projectId,
              fingerprint: f.fingerprint,
              organizationId: scan.organizationId,
              status: 'verified' as const,
              ruleId: f.ruleId,
              objectKey: f.objectKey,
              objectType: f.objectType,
              package: f.package,
              title: f.title,
              severity: f.severity,
              lastFindingId: f.id,
              lastSeenScanId: previous.id,
              statusChangedAt: now,
              version: 1,
            })),
          )
          .onConflictDoNothing();
      }
      for (const f of gone) {
        activity.push({
          ...base,
          fingerprint: f.fingerprint,
          kind: 'status',
          fromStatus: 'open',
          toStatus: 'verified',
          body: RESCAN_NOTE.gone(scan.number),
        });
      }
    }
    for (const batch of chunks(activity)) await tx.insert(findingActivity).values(batch);
  }

  /** Records a terminal failure or cancellation (only while the scan is still active). */
  async finish(
    scanId: string,
    status: 'failed' | 'cancelled',
    error?: { code: string; message: string },
  ): Promise<void> {
    await this.db
      .update(scans)
      .set({
        status,
        stage: 'done',
        finishedAt: new Date(),
        errorCode: error?.code ?? null,
        errorMessage: error?.message.slice(0, 2000) ?? null,
      })
      .where(and(eq(scans.id, scanId), inArray(scans.status, ['queued', 'running'])));
  }
}
