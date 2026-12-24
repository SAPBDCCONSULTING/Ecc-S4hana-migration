import { Inject, Injectable } from '@nestjs/common';
import type {
  Finding,
  FindingFacets,
  FindingPage,
  Impact,
  ImpactNode,
  ListFindingsQuery,
  ListObjectsQuery,
  ObjectPage,
  ScanObjectDetail,
} from '@migrax/contracts';
import { and, asc, desc, eq, gt, ilike, inArray, lt, ne, or, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { Errors } from '../../common/errors';
import { decodeJsonCursor, encodeJsonCursor, escapeLike } from '../../common/json-cursor';
import { DB, type Database } from '../../database/database.module';
import { findings, scanObjects } from '../../database/schema';
import { findingToDto, findingToListItem, objectToDto } from './scan-dto';
import { ScansService } from './scans.service';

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
    private readonly scans: ScansService,
  ) {}

  private filters(scanId: string, q: Omit<ListFindingsQuery, 'sort' | 'limit' | 'cursor'>): SQL[] {
    const f: SQL[] = [eq(findings.scanId, scanId)];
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
    await this.scans.access(userId, scanId);
    const where = this.filters(scanId, query);
    // The total is only computed for the first page; later pages keep the number the client already has.
    const countTotal = query.cursor
      ? Promise.resolve(null)
      : this.db
          .select({ n: sql<number>`count(*)::int` })
          .from(findings)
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
      this.db
        .select()
        .from(findings)
        .where(and(...where))
        .orderBy(...order)
        .limit(query.limit + 1),
      countTotal,
    ]);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    let nextCursor: string | null = null;
    if (rows.length > query.limit && last) {
      nextCursor =
        query.sort === 'score'
          ? encodeJsonCursor({ s: last.score, id: last.id })
          : encodeJsonCursor({ t: query.sort === 'object' ? last.objectKey : last.ruleId, id: last.id });
    }
    return { items: page.map(findingToListItem), nextCursor, total };
  }

  /** Counts per filter value over the whole scan (one query with grouping sets). */
  async facets(userId: string, scanId: string, includeInfo: boolean): Promise<FindingFacets> {
    await this.scans.access(userId, scanId);
    const info = includeInfo ? sql`` : sql` and certainty <> 'none'`;
    const result = await this.db.execute<{
      severity: string | null;
      certainty: string | null;
      disposition: string | null;
      area: string | null;
      package: string | null;
      object_type: string | null;
      rule_id: string | null;
      title: string | null;
      count: string;
    }>(sql`
      select severity, certainty, disposition, area, package, object_type, rule_id,
             case when grouping(rule_id) = 0 then min(title) end as title, count(*) as count
      from findings
      where scan_id = ${scanId}${info}
      group by grouping sets ((severity), (certainty), (disposition), (area), (package), (object_type), (rule_id))
      order by count(*) desc`);
    const facets: FindingFacets = {
      severity: [],
      certainty: [],
      disposition: [],
      area: [],
      package: [],
      objectType: [],
      rule: [],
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
    }
    return facets;
  }

  async get(userId: string, findingId: string): Promise<Finding> {
    const [row] = await this.db.select().from(findings).where(eq(findings.id, findingId)).limit(1);
    if (!row) throw Errors.notFound('Finding');
    try {
      await this.scans.access(userId, row.scanId);
    } catch {
      throw Errors.notFound('Finding');
    }
    return findingToDto(row);
  }

  async listObjects(userId: string, scanId: string, query: ListObjectsQuery): Promise<ObjectPage> {
    await this.scans.access(userId, scanId);
    const where: SQL[] = [eq(scanObjects.scanId, scanId)];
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
    try {
      await this.scans.access(userId, row.scanId);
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
      this.db
        .select()
        .from(findings)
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
      findings: objectFindings.map(findingToListItem),
    };
  }

  /**
   * The objects one rule hits, then everything that uses them (breadth-first over used_by, one query per level),
   * capped so a central object cannot make the map unbounded.
   */
  async impact(userId: string, scanId: string, ruleId: string): Promise<Impact> {
    await this.scans.access(userId, scanId);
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
