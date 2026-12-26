import { Inject, Injectable } from '@nestjs/common';
import {
  type Changes,
  type ChangesQuery,
  FINDING_STATUSES,
  type Finding,
  type FindingFacets,
  type FindingPage,
  type FindingStatus,
  type StatusCounts,
  typesInGroups,
  type Impact,
  type ImpactNode,
  type ListFindingsQuery,
  type ListObjectsQuery,
  type ObjectPage,
  type ScanObjectDetail,
} from '@migrax/contracts';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNull,
  lt,
  ne,
  notExists,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { Errors } from '../../common/errors';
import { decodeJsonCursor, encodeJsonCursor, escapeLike } from '../../common/json-cursor';
import { DB, type Database } from '../../database/database.module';
import { findingDecisions, findings, scanObjects, scans, users } from '../../database/schema';
import { type DecisionJoin, findingToDto, findingToListItem, objectToDto } from './scan-dto';
import { AccessService } from './access.service';
import { WorkflowService } from './workflow.service';

const assignee = alias(users, 'assignee');
/** A finding with its project decision (null columns when nobody has acted on it). */
const withDecision = {
  finding: findings,
  status: findingDecisions.status,
  assigneeId: findingDecisions.assigneeId,
  assigneeName: assignee.name,
};
const decisionOn = (projectId: string) =>
  and(eq(findingDecisions.projectId, projectId), eq(findingDecisions.fingerprint, findings.fingerprint));
const toItem = (r: { finding: typeof findings.$inferSelect } & DecisionJoin) =>
  findingToListItem(r.finding, r);
const changeCursor = z.object({ k: z.string().max(200), id: z.uuid() });

const scoreCursor = z.object({ s: z.number().int(), id: z.uuid() });
const textCursor = z.object({ t: z.string().max(200), id: z.uuid() });
const objectCursor = z.object({ k: z.string().max(200) });

const RELATED_LIMIT = 500;
const FACET_LIMIT = 200;
/** The impact map stays readable and cheap: at most this many objects, this many steps from the change. */
const IMPACT_MAX_NODES = 300;
const IMPACT_MAX_AFFECTED = 150;
const IMPACT_MAX_DEPTH = 6;

@Injectable()
export class FindingsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly access: AccessService,
    private readonly workflow: WorkflowService,
  ) {}

  /** Findings of a scan joined to their project decisions and owners; add where, order and limit. */
  private joined(projectId: string) {
    return this.db
      .select(withDecision)
      .from(findings)
      .leftJoin(findingDecisions, decisionOn(projectId))
      .leftJoin(assignee, eq(assignee.id, findingDecisions.assigneeId));
  }

  private filters(
    userId: string,
    scanId: string,
    q: Omit<ListFindingsQuery, 'sort' | 'limit' | 'cursor'>,
  ): SQL[] {
    const f: SQL[] = [eq(findings.scanId, scanId)];
    if (q.status?.length || q.assignee) f.push(ne(findings.certainty, 'none'));
    if (q.status?.length) {
      f.push(inArray(sql`coalesce(${findingDecisions.status}, 'open'::finding_status)`, q.status));
    }
    if (q.assignee === 'none') f.push(isNull(findingDecisions.assigneeId));
    else if (q.assignee === 'me') f.push(eq(findingDecisions.assigneeId, userId));
    else if (q.assignee) f.push(eq(findingDecisions.assigneeId, q.assignee));
    if (q.certainty?.length) f.push(inArray(findings.certainty, q.certainty));
    else if (!q.includeInfo) f.push(ne(findings.certainty, 'none'));
    if (q.severity?.length) f.push(inArray(findings.severity, q.severity));
    if (q.disposition?.length) f.push(inArray(findings.disposition, q.disposition));
    if (q.area) f.push(eq(findings.area, q.area));
    if (q.ruleId) f.push(eq(findings.ruleId, q.ruleId.toUpperCase()));
    if (q.package) f.push(eq(findings.package, q.package.toUpperCase()));
    if (q.objectType) f.push(eq(findings.objectType, q.objectType.toUpperCase()));
    if (q.q) f.push(ilike(findings.searchText, `%${escapeLike(q.q.toLowerCase())}%`));
    return f;
  }

  async list(userId: string, scanId: string, query: ListFindingsQuery): Promise<FindingPage> {
    const scan = await this.access.scan(userId, scanId);
    const where = this.filters(userId, scanId, query);
    // The total is only computed for the first page; later pages keep the number the client already has.
    const countTotal = query.cursor
      ? Promise.resolve(null)
      : this.db
          .select({ n: sql<number>`count(*)::int` })
          .from(findings)
          .leftJoin(findingDecisions, decisionOn(scan.projectId))
          .where(and(...where))
          .then(([r]) => r?.n ?? 0);
    let order: SQL[];
    if (query.sort === 'score') {
      const c = decodeJsonCursor(query.cursor, scoreCursor);
      if (c) where.push(or(lt(findings.score, c.s), and(eq(findings.score, c.s), gt(findings.id, c.id)))!);
      order = [desc(findings.score), asc(findings.id)];
    } else {
      const column = query.sort === 'object' ? findings.objectKey : findings.ruleId;
      const c = decodeJsonCursor(query.cursor, textCursor);
      if (c) where.push(or(gt(column, c.t), and(eq(column, c.t), gt(findings.id, c.id)))!);
      order = [asc(column), asc(findings.id)];
    }
    const [rows, total] = await Promise.all([
      this.joined(scan.projectId)
        .where(and(...where))
        .orderBy(...order)
        .limit(query.limit + 1),
      countTotal,
    ]);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1)?.finding;
    let nextCursor: string | null = null;
    if (rows.length > query.limit && last) {
      nextCursor =
        query.sort === 'score'
          ? encodeJsonCursor({ s: last.score, id: last.id })
          : encodeJsonCursor({ t: query.sort === 'object' ? last.objectKey : last.ruleId, id: last.id });
    }
    return { items: page.map(toItem), nextCursor, total };
  }

  /** Counts per filter value over the whole scan (one query with grouping sets). */
  async facets(userId: string, scanId: string, includeInfo: boolean): Promise<FindingFacets> {
    const scan = await this.access.scan(userId, scanId);
    const info = includeInfo ? sql`` : sql` and f.certainty <> 'none'`;
    const result = await this.db.execute<{
      severity: string | null;
      certainty: string | null;
      disposition: string | null;
      area: string | null;
      package: string | null;
      object_type: string | null;
      rule_id: string | null;
      title: string | null;
      wf_status: string | null;
      owner: string | null;
      owner_name: string | null;
      count: string;
    }>(sql`
      select severity, certainty, disposition, area, package, object_type, rule_id, wf_status, owner,
             case when grouping(rule_id) = 0 then min(title) end as title,
             case when grouping(owner) = 0 then min(owner_name) end as owner_name,
             count(*) as count
      from (
        select f.severity, f.certainty, f.disposition, f.area, f.package, f.object_type, f.rule_id, f.title,
               case when f.certainty <> 'none' then coalesce(d.status::text, 'open') end as wf_status,
               case when f.certainty <> 'none' then coalesce(d.assignee_id::text, 'none') end as owner,
               u.name as owner_name
        from findings f
        left join finding_decisions d on d.project_id = ${scan.projectId} and d.fingerprint = f.fingerprint
        left join users u on u.id = d.assignee_id
        where f.scan_id = ${scanId}${info}
      ) x
      group by grouping sets ((severity), (certainty), (disposition), (area), (package), (object_type), (rule_id),
                              (wf_status), (owner))
      order by count(*) desc`);
    const facets: FindingFacets = {
      severity: [],
      certainty: [],
      disposition: [],
      area: [],
      package: [],
      objectType: [],
      rule: [],
      status: [],
      assignee: [],
    };
    for (const r of result.rows) {
      const count = Number(r.count);
      // Packages can number in the thousands; the UI only needs the busiest ones (rows arrive sorted by count).
      if (r.package && facets.package.length >= FACET_LIMIT) continue;
      if (r.severity) facets.severity.push({ value: r.severity, count });
      else if (r.certainty) facets.certainty.push({ value: r.certainty, count });
      else if (r.disposition) facets.disposition.push({ value: r.disposition, count });
      else if (r.area) facets.area.push({ value: r.area, count });
      else if (r.package) facets.package.push({ value: r.package, count });
      else if (r.object_type) facets.objectType.push({ value: r.object_type, count });
      else if (r.rule_id) facets.rule.push({ value: r.rule_id, title: r.title ?? '', count });
      else if (r.wf_status) facets.status.push({ value: r.wf_status, count });
      else if (r.owner && facets.assignee.length < FACET_LIMIT) {
        facets.assignee.push({ value: r.owner, name: r.owner === 'none' ? '' : (r.owner_name ?? ''), count });
      }
    }
    return facets;
  }

  /** Status counts only: cheaper than the facets, for the sidebar and the overview on every page view. */
  async statusCounts(userId: string, scanId: string): Promise<StatusCounts> {
    const scan = await this.access.scan(userId, scanId);
    const result = await this.db.execute<{ status: FindingStatus; count: string }>(sql`
      select coalesce(d.status, 'open'::finding_status) as status, count(*) as count
      from findings f
      left join finding_decisions d on d.project_id = ${scan.projectId} and d.fingerprint = f.fingerprint
      where f.scan_id = ${scanId} and f.certainty <> 'none'
      group by 1`);
    const byStatus = Object.fromEntries(FINDING_STATUSES.map((s) => [s, 0])) as Record<FindingStatus, number>;
    let actionable = 0;
    for (const r of result.rows) {
      byStatus[r.status] = Number(r.count);
      actionable += Number(r.count);
    }
    return { actionable, byStatus };
  }

  async get(userId: string, findingId: string): Promise<Finding> {
    const [row] = await this.db.select().from(findings).where(eq(findings.id, findingId)).limit(1);
    if (!row) throw Errors.notFound('Finding');
    let projectId: string;
    try {
      projectId = (await this.access.scan(userId, row.scanId)).projectId;
    } catch {
      throw Errors.notFound('Finding');
    }
    return findingToDto(row, await this.workflow.current(projectId, row));
  }

  /**
   * Findings for a report, in score order, a page at a time (keyset), with only the columns a report needs.
   * The caller has already checked access to the scan.
   */
  async *exportPages(
    userId: string,
    scan: { id: string; projectId: string },
    query: Omit<ListFindingsQuery, 'sort' | 'limit' | 'cursor'>,
    pageSize = 1000,
  ) {
    const where = this.filters(userId, scan.id, query);
    let after: { score: number; id: string } | null = null;
    for (;;) {
      const page = await this.exportPage(scan.projectId, where, after, pageSize);
      if (page.length === 0) return;
      yield page.map((r) => ({ ...r, status: r.certainty === 'none' ? null : (r.status ?? 'open') }));
      if (page.length < pageSize) return;
      const last = page[page.length - 1]!;
      after = { score: last.score, id: last.id };
    }
  }

  private exportPage(
    projectId: string,
    where: SQL[],
    after: { score: number; id: string } | null,
    size: number,
  ) {
    return this.db
      .select({
        id: findings.id,
        ruleId: findings.ruleId,
        title: findings.title,
        area: findings.area,
        severity: findings.severity,
        certainty: findings.certainty,
        disposition: findings.disposition,
        score: findings.score,
        effortHours: findings.effortHours,
        objectType: findings.objectType,
        objectName: findings.objectName,
        package: findings.package,
        occurrenceCount: findings.occurrenceCount,
        targets: findings.targets,
        status: findingDecisions.status,
        assigneeName: assignee.name,
        reason: findingDecisions.reason,
      })
      .from(findings)
      .leftJoin(findingDecisions, decisionOn(projectId))
      .leftJoin(assignee, eq(assignee.id, findingDecisions.assigneeId))
      .where(
        and(
          ...where,
          after
            ? or(
                lt(findings.score, after.score),
                and(eq(findings.score, after.score), gt(findings.id, after.id)),
              )
            : undefined,
        ),
      )
      .orderBy(desc(findings.score), asc(findings.id))
      .limit(size);
  }

  /**
   * New and resolved findings against the project's previous successful scan, by fingerprint. Only findings
   * that need action are listed; a finding whose certainty changed between scans counts as unchanged.
   */
  async changes(userId: string, scanId: string, query: ChangesQuery): Promise<Changes> {
    const scan = await this.access.scan(userId, scanId);
    const [previous] = await this.db
      .select({ id: scans.id, number: scans.number, scope: scans.scope })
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
    if (!previous || scan.status !== 'succeeded') {
      return {
        previousScan: previous ? { id: previous.id, number: previous.number } : null,
        scopeChanged: false,
        counts: { new: 0, resolved: 0, unchanged: 0 },
        items: [],
        nextCursor: null,
      };
    }
    // Scopes are stored normalised (sorted, deduplicated), so comparing their JSON is enough.
    const scopeChanged = JSON.stringify(previous.scope ?? null) !== JSON.stringify(scan.scope ?? null);
    const other = alias(findings, 'other');
    const presentIn = (otherScanId: string) =>
      this.db
        .select({ one: sql`1` })
        .from(other)
        .where(and(eq(other.scanId, otherScanId), eq(other.fingerprint, findings.fingerprint)));
    const only = (inScan: string, notIn: string): SQL[] => [
      eq(findings.scanId, inScan),
      ne(findings.certainty, 'none'),
      notExists(presentIn(notIn)),
    ];
    const count = (where: SQL[]) =>
      this.db
        .select({ n: sql<number>`count(*)::int` })
        .from(findings)
        .where(and(...where))
        .then(([r]) => r?.n ?? 0);

    const where = query.kind === 'new' ? only(scan.id, previous.id) : only(previous.id, scan.id);
    const c = decodeJsonCursor(query.cursor, changeCursor);
    const pageWhere = c
      ? [...where, or(gt(findings.objectKey, c.k), and(eq(findings.objectKey, c.k), gt(findings.id, c.id)))!]
      : where;
    const [created, resolved, total, rows] = await Promise.all([
      count(only(scan.id, previous.id)),
      count(only(previous.id, scan.id)),
      count([eq(findings.scanId, scan.id), ne(findings.certainty, 'none')]),
      this.joined(scan.projectId)
        .where(and(...pageWhere))
        .orderBy(asc(findings.objectKey), asc(findings.id))
        .limit(query.limit + 1),
    ]);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1)?.finding;
    return {
      previousScan: { id: previous.id, number: previous.number },
      scopeChanged,
      counts: { new: created, resolved, unchanged: total - created },
      items: page.map(toItem),
      nextCursor:
        rows.length > query.limit && last ? encodeJsonCursor({ k: last.objectKey, id: last.id }) : null,
    };
  }

  async listObjects(userId: string, scanId: string, query: ListObjectsQuery): Promise<ObjectPage> {
    await this.access.scan(userId, scanId);
    const where: SQL[] = [eq(scanObjects.scanId, scanId)];
    if (query.group?.length) where.push(inArray(scanObjects.type, typesInGroups(query.group)));
    if (query.type) where.push(eq(scanObjects.type, query.type.toUpperCase()));
    if (query.package) where.push(eq(scanObjects.package, query.package.toUpperCase()));
    if (query.q) where.push(ilike(scanObjects.name, `%${escapeLike(query.q)}%`));
    if (query.affected === 'true') where.push(gt(scanObjects.findingCount, 0));
    if (query.affected === 'false') where.push(eq(scanObjects.findingCount, 0));
    const countTotal = query.cursor
      ? Promise.resolve(null)
      : this.db
          .select({ n: sql<number>`count(*)::int` })
          .from(scanObjects)
          .where(and(...where))
          .then(([r]) => r?.n ?? 0);
    const c = decodeJsonCursor(query.cursor, objectCursor);
    if (c) where.push(gt(scanObjects.objectKey, c.k));
    const [rows, total] = await Promise.all([
      this.db
        .select()
        .from(scanObjects)
        .where(and(...where))
        .orderBy(asc(scanObjects.objectKey))
        .limit(query.limit + 1),
      countTotal,
    ]);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map(objectToDto),
      nextCursor: rows.length > query.limit && last ? encodeJsonCursor({ k: last.objectKey }) : null,
      total,
    };
  }

  async getObject(userId: string, objectId: string): Promise<ScanObjectDetail> {
    const [row] = await this.db.select().from(scanObjects).where(eq(scanObjects.id, objectId)).limit(1);
    if (!row) throw Errors.notFound('Object');
    let projectId: string;
    try {
      projectId = (await this.access.scan(userId, row.scanId)).projectId;
    } catch {
      throw Errors.notFound('Object');
    }
    // A widely used object (a shared utility class, a central table) can have thousands of neighbours;
    // return the first RELATED_LIMIT of each direction plus the totals.
    const uses = row.uses.slice(0, RELATED_LIMIT);
    const usedBy = row.usedBy.slice(0, RELATED_LIMIT);
    const related = [...new Set([...uses, ...usedBy])];
    const [ids, objectFindings] = await Promise.all([
      related.length
        ? this.db
            .select({ id: scanObjects.id, key: scanObjects.objectKey })
            .from(scanObjects)
            .where(and(eq(scanObjects.scanId, row.scanId), inArray(scanObjects.objectKey, related)))
        : Promise.resolve([]),
      this.joined(projectId)
        .where(eq(findings.objectId, row.id))
        .orderBy(desc(findings.score), asc(findings.id))
        .limit(500),
    ]);
    const idOf = new Map(ids.map((r) => [r.key, r.id]));
    const link = (objectKey: string) => ({ objectKey, id: idOf.get(objectKey) ?? null });
    return {
      ...objectToDto(row),
      scanId: row.scanId,
      files: row.files,
      tableClass: row.tableClass,
      fields: row.fields ?? null,
      uses: uses.map(link),
      usedBy: usedBy.map(link),
      usesTotal: row.uses.length,
      usedByTotal: row.usedBy.length,
      findings: objectFindings.map(toItem),
    };
  }

  /**
   * The objects one rule hits, then everything that uses them (breadth-first over used_by, one query per level),
   * capped so a central object cannot make the map unbounded.
   */
  async impact(userId: string, scanId: string, ruleId: string): Promise<Impact> {
    await this.access.scan(userId, scanId);
    const rule = ruleId.toUpperCase();
    const hit = await this.db
      .select({
        id: findings.id,
        objectKey: findings.objectKey,
        title: findings.title,
        targets: findings.targets,
      })
      .from(findings)
      .where(and(eq(findings.scanId, scanId), eq(findings.ruleId, rule), ne(findings.certainty, 'none')))
      .orderBy(desc(findings.score), asc(findings.id));
    if (hit.length === 0) throw Errors.notFound('Rule in this scan');

    const findingOf = new Map(hit.slice(0, IMPACT_MAX_AFFECTED).map((f) => [f.objectKey, f.id]));
    type Row = {
      id: string;
      objectKey: string;
      name: string;
      type: string;
      uses: string[];
      usedBy: string[];
    };
    const rows = new Map<string, Row>();
    const level = new Map<string, number>();
    let frontier = [...findingOf.keys()];
    let truncated = hit.length > IMPACT_MAX_AFFECTED;
    for (let depth = 1; frontier.length > 0; depth++) {
      const batch = await this.db
        .select({
          id: scanObjects.id,
          objectKey: scanObjects.objectKey,
          name: scanObjects.name,
          type: scanObjects.type,
          uses: scanObjects.uses,
          usedBy: scanObjects.usedBy,
        })
        .from(scanObjects)
        .where(and(eq(scanObjects.scanId, scanId), inArray(scanObjects.objectKey, frontier)));
      const next = new Set<string>();
      for (const r of batch) {
        if (rows.size >= IMPACT_MAX_NODES) {
          truncated = true;
          break;
        }
        rows.set(r.objectKey, r);
        level.set(r.objectKey, depth);
        if (depth >= IMPACT_MAX_DEPTH) {
          if (r.usedBy.some((k) => !level.has(k))) truncated = true;
          continue;
        }
        for (const k of r.usedBy) if (!level.has(k)) next.add(k);
      }
      if (rows.size >= IMPACT_MAX_NODES) {
        if (next.size > 0) truncated = true;
        break;
      }
      frontier = [...next].filter((k) => !level.has(k));
    }

    // Edges follow "uses" inside the map; an affected object nothing in the map leads to hangs off the change.
    const edges: Impact['edges'] = [];
    for (const r of rows.values()) {
      const parents = r.uses.filter((u) => rows.has(u) && u !== r.objectKey);
      if (findingOf.has(r.objectKey)) edges.push({ from: null, to: r.objectKey });
      for (const u of parents)
        if (!findingOf.has(r.objectKey) || findingOf.has(u)) edges.push({ from: u, to: r.objectKey });
    }
    // Column = longest chain from the change, so arrows point left to right; the pass limit stops cycles.
    const depthOf = new Map([...rows.keys()].map((k) => [k, findingOf.has(k) ? 1 : (level.get(k) ?? 1)]));
    for (let pass = 0; pass < IMPACT_MAX_DEPTH; pass++) {
      let changed = false;
      for (const e of edges) {
        if (!e.from) continue;
        const want = Math.min((depthOf.get(e.from) ?? 1) + 1, IMPACT_MAX_DEPTH + 1);
        if (!findingOf.has(e.to) && want > (depthOf.get(e.to) ?? 1)) {
          depthOf.set(e.to, want);
          changed = true;
        }
      }
      if (!changed) break;
    }

    const nodes: ImpactNode[] = [...rows.values()]
      .map((r) => ({
        id: r.id,
        objectKey: r.objectKey,
        name: r.name,
        type: r.type,
        depth: depthOf.get(r.objectKey) ?? 1,
        affected: findingOf.has(r.objectKey),
        findingId: findingOf.get(r.objectKey) ?? null,
      }))
      .sort((a, b) => a.depth - b.depth || a.name.localeCompare(b.name));
    return {
      ruleId: rule,
      title: hit[0]!.title,
      targets: [...new Set(hit.flatMap((f) => f.targets))].sort().slice(0, 50),
      nodes,
      edges,
      truncated,
      affectedTotal: hit.length,
    };
  }
}
