import { Readable } from 'node:stream';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  CERTAINTY_LABEL,
  DISPOSITION_SHORT,
  type ExportFindingsQuery,
  FINDING_STATUS_LABEL,
  type FindingStatus,
  OBJECT_TYPE_LABEL,
  type Precheck,
  type ScanScope,
  SEVERITY_LABEL,
} from '@migrax/contracts';
import { eq } from 'drizzle-orm';
import { ENV, type Env } from '../../config/config.module';
import { Errors } from '../../common/errors';
import { DB, type Database } from '../../database/database.module';
import { catalogueReleases, projects } from '../../database/schema';
import { AuditService } from '../audit/audit.service';
import { AccessService } from '../scans/access.service';
import { FindingsService } from '../scans/findings.service';
import { type Cell, XlsxWriter } from './xlsx';

type ExportRow = Parameters<typeof findingColumns>[0];

const FINDING_HEADERS: { header: string; width: number }[] = [
  { header: 'Score', width: 8 },
  { header: 'Severity', width: 10 },
  { header: 'Certainty', width: 14 },
  { header: 'Action', width: 16 },
  { header: 'Rule', width: 16 },
  { header: 'Title', width: 50 },
  { header: 'Area', width: 16 },
  { header: 'Object type', width: 16 },
  { header: 'Object', width: 30 },
  { header: 'Package', width: 14 },
  { header: 'Occurrences', width: 12 },
  { header: 'Effort (hours)', width: 14 },
  { header: 'Affected SAP objects', width: 40 },
  { header: 'Status', width: 24 },
  { header: 'Owner', width: 20 },
  { header: 'Status reason', width: 40 },
  { header: 'Link', width: 40 },
];

function findingColumns(
  r: {
    id: string;
    ruleId: string;
    title: string;
    area: string;
    severity: keyof typeof SEVERITY_LABEL;
    certainty: keyof typeof CERTAINTY_LABEL;
    disposition: keyof typeof DISPOSITION_SHORT;
    score: number;
    effortHours: number;
    objectType: string;
    objectName: string;
    package: string;
    occurrenceCount: number;
    targets: string[];
    status: FindingStatus | null;
    assigneeName: string | null;
    reason: string | null;
  },
  link: (id: string) => string,
): Cell[] {
  return [
    r.score,
    SEVERITY_LABEL[r.severity],
    CERTAINTY_LABEL[r.certainty],
    DISPOSITION_SHORT[r.disposition],
    r.ruleId,
    r.title,
    r.area,
    OBJECT_TYPE_LABEL[r.objectType] ?? r.objectType,
    r.objectName,
    r.package,
    r.occurrenceCount,
    Math.round(r.effortHours * 10) / 10,
    r.targets.join(', '),
    r.status ? FINDING_STATUS_LABEL[r.status] : '',
    r.assigneeName ?? '',
    r.reason ?? '',
    link(r.id),
  ];
}

/**
 * A spreadsheet opens a cell that starts with = + - @ (or a tab or carriage return) as a formula, so a
 * crafted object name could run one. Such cells get a leading apostrophe (OWASP "CSV injection").
 */
export function csvCell(value: Cell): string {
  if (value === null || value === undefined) return '';
  let s = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const csvLine = (cells: Cell[]) => `${cells.map(csvCell).join(',')}\r\n`;

function scopeText(scope: ScanScope | null): string {
  if (!scope) return 'Whole export';
  const groups = scope.groups.join(', ');
  const packages =
    scope.packages === null
      ? 'all packages'
      : `${scope.packages.length} package(s): ${scope.packages.join(', ')}`;
  return `${groups}; ${packages}`;
}

const safeName = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .toLowerCase() || 'project';

export interface ReportFile {
  fileName: string;
  contentType: string;
  stream: Readable;
}

@Injectable()
export class ReportsService {
  private readonly log = new Logger(ReportsService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    private readonly access: AccessService,
    private readonly findings: FindingsService,
    private readonly audit: AuditService,
  ) {}

  async findingsReport(userId: string, scanId: string, query: ExportFindingsQuery): Promise<ReportFile> {
    const scan = await this.access.scan(userId, scanId);
    if (scan.status !== 'succeeded') {
      throw Errors.conflict('SCAN_NOT_FINISHED', 'Reports are available once the scan has finished.');
    }
    const [project] = await this.db
      .select({ name: projects.name })
      .from(projects)
      .where(eq(projects.id, scan.projectId))
      .limit(1);
    const { format, ...filters } = query;
    await this.audit.record({
      organizationId: scan.organizationId,
      actorId: userId,
      action: 'scan.exported',
      entityType: 'scan',
      entityId: scan.id,
      data: { format, filters },
    });
    const base = `migrax-${safeName(project?.name ?? 'project')}-scan-${scan.number}`;
    const link = (id: string) => `${this.env.WEB_ORIGIN}/findings/${id}`;
    const rows = async function* (pages: AsyncGenerator<ExportRow[]>) {
      for await (const page of pages) for (const r of page) yield findingColumns(r, link);
    };
    const pages = () => this.findings.exportPages(userId, scan, filters);

    if (format === 'csv') {
      const lines = async function* () {
        // The byte order mark makes Excel read the file as UTF-8.
        yield `\uFEFF${csvLine(FINDING_HEADERS.map((h) => h.header))}`;
        for await (const cells of rows(pages())) yield csvLine(cells);
      };
      return {
        fileName: `${base}.csv`,
        contentType: 'text/csv; charset=utf-8',
        stream: Readable.from(lines()),
      };
    }

    const writer = new XlsxWriter([
      {
        name: 'Summary',
        columns: [
          { header: 'Item', width: 28 },
          { header: 'Value', width: 70 },
        ],
      },
      { name: 'Findings', columns: FINDING_HEADERS, table: true },
      {
        name: 'Pre-checks',
        columns: [
          { header: 'Level', width: 10 },
          { header: 'Check', width: 18 },
          { header: 'Title', width: 50 },
          { header: 'Details', width: 90 },
        ],
        table: true,
      },
    ]);
    const release = scan.catalogueReleaseId
      ? (
          await this.db
            .select({ hash: catalogueReleases.hash, rules: catalogueReleases.ruleCount })
            .from(catalogueReleases)
            .where(eq(catalogueReleases.id, scan.catalogueReleaseId))
            .limit(1)
        )[0]
      : undefined;
    const facets = await this.findings.facets(userId, scanId, false);
    const summary = scan.summary;
    const summaryRows: Cell[][] = [
      ['Project', project?.name ?? ''],
      ['Scan', `#${scan.number}`],
      ['Export file', scan.sourceFileName],
      ['Scanned at', scan.finishedAt?.toISOString() ?? ''],
      ['Target release', `S/4HANA ${scan.targetRelease}`],
      ['Scope', scopeText(scan.scope ?? null)],
      ['Rule catalogue', release ? `${release.hash.slice(0, 12)} (${release.rules} rules)` : ''],
      [
        'Filters',
        Object.keys(filters).some((k) => k !== 'includeInfo')
          ? JSON.stringify(filters)
          : 'None (all findings that need action)',
      ],
      [],
      ['Objects scanned', summary?.objectsScanned ?? null],
      ['Objects affected', summary?.objectsAffected ?? null],
      [
        'Findings that need action',
        (summary?.byCertainty.confirmed ?? 0) + (summary?.byCertainty.potential ?? 0),
      ],
      ['Estimated effort (hours)', summary ? Math.round(summary.effortHours * 10) / 10 : null],
      ['Retire candidates', summary?.retireCandidates ?? null],
      [],
      ...(['critical', 'high', 'medium', 'low'] as const).map((s): Cell[] => [
        `Severity: ${SEVERITY_LABEL[s]}`,
        summary?.bySeverity[s] ?? 0,
      ]),
      [],
      ...facets.status.map((s): Cell[] => [
        `Status: ${FINDING_STATUS_LABEL[s.value as FindingStatus] ?? s.value}`,
        s.count,
      ]),
      [],
      ['Generated by', 'Migrax AI. Findings are an assessment aid; review them with an SAP expert.'],
    ];
    const prechecks = (scan.prechecks as Precheck[]).map((p): Cell[] => [
      p.level === 'blocker' ? 'Blocker' : p.level === 'warning' ? 'Warning' : 'Note',
      p.id,
      p.title,
      p.message,
    ]);
    void (async () => {
      try {
        await writer.sheet(summaryRows);
        await writer.sheet(rows(pages()));
        await writer.sheet(prechecks);
        writer.finish();
      } catch (err) {
        this.log.error({ scanId, err: (err as Error).message }, 'Excel report failed');
        writer.stream.destroy(err as Error);
      }
    })();
    return {
      fileName: `${base}.xlsx`,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      stream: writer.stream,
    };
  }
}
