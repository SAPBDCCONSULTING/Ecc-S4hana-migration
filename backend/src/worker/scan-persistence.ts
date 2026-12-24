import { Inject, Injectable } from '@nestjs/common';
import type { Severity } from '@migrax/contracts';
import type { ScanReport } from '@migrax/scanner';
import { and, eq, inArray } from 'drizzle-orm';
import { DB, type Database } from '../database/database.module';
import {
  type CatalogueRuleSummary,
  catalogueReleases,
  findings,
  scanObjects,
  scans,
} from '../database/schema';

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
