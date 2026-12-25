import { createHash } from 'node:crypto';
import { DICTIONARY_RULES, dictionaryHits } from './dictionary-rules';
import type { CustomObject, ScanInput, SystemInfo } from './facts';
import type { Finding, Occurrence, ScanSummary } from './finding';
import { buildGraph, dependents, type DependencyGraph } from './graph';
import {
  type CustomHandler,
  type Hit,
  type MatchContext,
  objectKeys,
  ruleTriggers,
  runMatcher,
} from './matchers';
import { CERTAINTIES, type Certainty, type Rule, SEVERITIES, type Severity } from './rule';
import { DEFAULT_SCORING, disposition, effort, score, type ScoringPolicy } from './scoring';

export interface Precheck {
  id: string;
  level: 'blocker' | 'warning' | 'info';
  title: string;
  message: string;
}

export interface EngineOptions {
  scoring?: ScoringPolicy;
  customHandlers?: Map<string, CustomHandler>;
  /** Target S/4HANA release (e.g. "2023"); rules outside their release window are skipped. */
  targetRelease?: string;
}

export interface ScanResult {
  findings: Finding[];
  prechecks: Precheck[];
  summary: ScanSummary;
  graph: DependencyGraph;
}

const CERTAINTY_RANK: Record<Certainty, number> = { none: 0, potential: 1, confirmed: 2 };
const SEVERITY_RANK: Record<Severity, number> = { low: 0, medium: 1, high: 2, critical: 3 };

/** Release ids like 1511, 1909, 2023 compare numerically. */
function inRelease(rule: Rule, target?: string): boolean {
  if (!target) return true;
  const t = Number(target);
  if (Number.isNaN(t)) return true;
  return Number(rule.releases.from) <= t && (!rule.releases.to || t <= Number(rule.releases.to));
}

/**
 * Applies the rule's old→new replacements to a snippet, case-preserving to upper/lower. A word-like edge of the
 * pattern must sit on a word boundary (VBUK does not match ZVBUK), while a punctuation edge may follow a word:
 * `+0(18)` matches in `iv_matnr+0(18)`. Longer patterns apply first.
 */
export function suggest(snippet: string, replacements: Record<string, string>): string | undefined {
  let out = snippet;
  // Longest first, so `+0(18)` is replaced as a whole before its part `(18)`.
  const ordered = Object.entries(replacements).sort(([a], [b]) => b.length - a.length);
  for (const [from, to] of ordered) {
    if (!from) continue;
    const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const before = /^\w/.test(from) ? '(?<![\\w/])' : '';
    const after = /\w$/.test(from) ? '(?![\\w])' : '';
    out = out.replace(new RegExp(`${before}${escaped}${after}`, 'gi'), (m) =>
      m === m.toLowerCase() ? to.toLowerCase() : to,
    );
  }
  return out === snippet ? undefined : out;
}

function applyOverrides(
  rule: Rule,
  hit: Hit,
  object: CustomObject,
): { certainty: Certainty; severity: Severity } {
  let certainty = hit.certainty ?? rule.certainty;
  let severity = hit.severity ?? rule.severity;
  if (!hit.certainty) {
    for (const o of rule.overrides) {
      if (o.when.access && o.when.access !== hit.access) continue;
      if (o.when.objectType && o.when.objectType !== object.type) continue;
      certainty = o.certainty ?? certainty;
      severity = o.severity ?? severity;
    }
  }
  return { certainty, severity };
}

export function fingerprint(ruleId: string, objectKey: string): string {
  return createHash('sha256').update(`${ruleId}|${objectKey}`).digest('hex').slice(0, 24);
}

/**
 * Ids of the rules a scan runs: active catalogue rules that apply to the target release, plus the generated
 * dictionary rules when reference dictionaries are present. A re-scan only concludes "fixed" for these.
 */
export function rulesInEffect(
  rules: Rule[],
  options: { targetRelease?: string; dictionary: boolean },
): string[] {
  const ids = rules
    .filter((r) => r.status === 'active' && inRelease(r, options.targetRelease))
    .map((r) => r.id);
  if (options.dictionary) ids.push(...Object.values(DICTIONARY_RULES).map((r) => r.id));
  return ids;
}

/**
 * Runs the catalogue against the facts. Pure and deterministic: same input, same output order.
 */
export function runScan(input: ScanInput, rules: Rule[], options: EngineOptions = {}): ScanResult {
  const policy = options.scoring ?? DEFAULT_SCORING;
  const custom = options.customHandlers ?? new Map<string, CustomHandler>();
  const active = rules.filter((r) => r.status === 'active' && inRelease(r, options.targetRelease));

  const objectsByName = new Map<string, CustomObject[]>();
  for (const o of input.objects)
    objectsByName.set(o.name.toUpperCase(), [...(objectsByName.get(o.name.toUpperCase()) ?? []), o]);
  const ctx: MatchContext = { input, objectsByName };

  // Index: trigger key → rules.
  const index = new Map<string, Rule[]>();
  for (const r of active) for (const t of ruleTriggers(r)) index.set(t, [...(index.get(t) ?? []), r]);

  const graph = buildGraph(input.objects);
  const findings: Finding[] = [];

  for (const object of input.objects) {
    const candidates = new Set<Rule>();
    for (const k of objectKeys(object)) for (const r of index.get(k) ?? []) candidates.add(r);

    const curated: { rule: Rule; hits: Hit[] }[] = [];
    for (const rule of [...candidates].sort((a, b) => a.id.localeCompare(b.id))) {
      const hits = runMatcher(rule, object, ctx, custom);
      if (hits.length) curated.push({ rule, hits });
    }

    const generated = input.dictionary
      ? dictionaryHits(object, input.dictionary.source, input.dictionary.target)
      : [];
    const coveredTables = new Set(
      curated.flatMap((c) => c.hits.map((h) => h.target.split(/[- ]/)[0]!.toUpperCase())),
    );
    const coveredTargets = new Set(curated.flatMap((c) => c.hits.map((h) => h.target.toUpperCase())));
    for (const g of generated) {
      g.hits = g.hits.filter(
        (h) =>
          !coveredTargets.has(h.target.toUpperCase()) &&
          !coveredTables.has(h.target.split('-')[0]!.toUpperCase()),
      );
    }

    for (const { rule, hits } of [...curated, ...generated.filter((g) => g.hits.length)]) {
      findings.push(
        toFinding(
          rule,
          hits,
          object,
          input,
          graph,
          policy,
          generated.some((g) => g.rule === rule),
        ),
      );
    }
  }

  findings.sort(
    (a, b) =>
      b.score - a.score || a.objectName.localeCompare(b.objectName) || a.ruleId.localeCompare(b.ruleId),
  );
  const prechecks = runPrechecks(input, active);
  return { findings, prechecks, summary: summarise(input, findings), graph };
}

function toFinding(
  rule: Rule,
  hits: Hit[],
  object: CustomObject,
  input: ScanInput,
  graph: DependencyGraph,
  policy: ScoringPolicy,
  isDictionary: boolean,
): Finding {
  let certainty: Certainty = 'none';
  let severity: Severity = 'low';
  const seen = new Set<string>();
  const occurrences: Occurrence[] = [];
  for (const hit of hits) {
    const resolved = applyOverrides(rule, hit, object);
    if (CERTAINTY_RANK[resolved.certainty] > CERTAINTY_RANK[certainty]) certainty = resolved.certainty;
    if (SEVERITY_RANK[resolved.severity] > SEVERITY_RANK[severity]) severity = resolved.severity;
    const key = `${hit.file}:${hit.line}:${hit.target}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const suggestion = suggest(hit.snippet, rule.fix.replacements);
    occurrences.push({
      file: hit.file,
      line: hit.line,
      snippet: hit.snippet,
      target: hit.target,
      ...(hit.access ? { access: hit.access } : {}),
      ...(suggestion ? { suggestion } : {}),
      ...(hit.comparison ? { comparison: hit.comparison } : {}),
    });
  }
  if (certainty === 'none') severity = 'low';
  occurrences.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);

  const deps = dependents(graph, object.key);
  const usage = input.usage ? (input.usage[object.key] ?? { runs: 0 }) : null;
  // Tables, types and views have no run statistics; only programs, classes and function groups do.
  const runsKnown = usage !== null && ['PROG', 'CLAS', 'FUGR', 'INTF'].includes(object.type);
  const runs = runsKnown ? usage.runs : null;

  return {
    fingerprint: fingerprint(rule.id, object.key),
    ruleId: rule.id,
    ruleVersion: rule.version,
    origin: isDictionary ? 'dictionary' : 'catalogue',
    objectKey: object.key,
    objectName: object.name,
    objectType: object.type,
    package: object.package,
    title: rule.title,
    area: rule.area,
    description: rule.description,
    certainty,
    severity,
    occurrences,
    targets: [...new Set(occurrences.map((o) => o.target))].sort(),
    effortHours:
      certainty === 'none'
        ? 0
        : effort(rule.effort.baseHours, rule.effort.perOccurrenceHours, occurrences.length),
    dependents: { direct: deps.direct, total: deps.total },
    usage: runsKnown ? usage : null,
    score: score(policy, { severity, certainty, dependentsTotal: deps.total, runs }),
    disposition: disposition({ certainty, runs, hasTemplate: rule.fix.template !== null }),
    fix: rule.fix,
    source: rule.source,
  };
}

/** What is known about an export before (or without) analysing its code. */
export interface ExportFacts {
  system: SystemInfo;
  hasUsage: boolean;
  objects: number;
  /** Objects the collector reported as unreadable (protected or generated source). */
  unreadable: number;
}

/**
 * Readiness checks that need only system facts and object counts. Shared by the quick inspection of an upload
 * (before the user picks a scope) and by the scan itself. `rules` should be the active rules.
 */
export function exportPrechecks(facts: ExportFacts, rules: Rule[]): Precheck[] {
  const out: Precheck[] = [];
  for (const r of rules) {
    if (r.matcher.kind !== 'system') continue;
    if (r.matcher.params.check === 'non-unicode' && facts.system.unicode === false) {
      out.push({ id: r.id, level: 'blocker', title: r.title, message: r.description });
    }
  }
  const db = facts.system.database?.trim();
  if (db && !/hana|hdb/i.test(db)) {
    out.push({
      id: 'PRE-DB-001',
      level: 'info',
      title: `Database is ${db}`,
      message:
        'SAP S/4HANA runs only on SAP HANA, so the conversion also migrates the database (for example with the Database Migration Option of SUM). Plan for it; it does not change the custom code findings.',
    });
  }
  if (!facts.hasUsage) {
    out.push({
      id: 'PRE-USAGE-001',
      level: 'warning',
      title: 'No usage data in the export',
      message:
        'Without usage statistics the tool cannot propose retiring unused objects, and ranking treats every object as used.',
    });
  }
  if (facts.unreadable > 0) {
    out.push({
      id: 'PRE-UNREADABLE-001',
      level: 'info',
      title: `${facts.unreadable} object(s) could not be read by the collector`,
      message: 'Their source is protected or generated. They are listed for manual review.',
    });
  }
  if (facts.objects === 0) {
    out.push({
      id: 'PRE-EMPTY-001',
      level: 'blocker',
      title: 'No custom objects found',
      message: 'There are no custom objects to assess in the export or the selected scope.',
    });
  }
  return out;
}

function runPrechecks(input: ScanInput, rules: Rule[]): Precheck[] {
  const out = exportPrechecks(
    {
      system: input.system,
      hasUsage: Boolean(input.usage),
      objects: input.objects.length,
      unreadable: input.objects.filter((o) => o.unreadable).length,
    },
    rules,
  );
  const unparsed = input.objects.filter((o) => o.patterns.some((p) => p.kind === 'unparsed')).length;
  if (unparsed > 0) {
    out.push({
      id: 'PRE-PARSE-001',
      level: 'info',
      title: `${unparsed} object(s) contain statements the parser could not read`,
      message: 'Those statements are listed as manual-review findings.',
    });
  }
  return out;
}

function summarise(input: ScanInput, findings: Finding[]): ScanSummary {
  const zero = <K extends string>(keys: readonly K[]) =>
    Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
  const byCertainty = zero(CERTAINTIES);
  const bySeverity = zero(SEVERITIES);
  const byDisposition = zero(['fix', 'manual', 'retire', 'none'] as const);
  for (const f of findings) {
    byCertainty[f.certainty]++;
    if (f.certainty !== 'none') bySeverity[f.severity]++;
    byDisposition[f.disposition]++;
  }
  const actionable = findings.filter((f) => f.certainty !== 'none');
  return {
    objectsScanned: input.objects.length,
    objectsAffected: new Set(actionable.map((f) => f.objectKey)).size,
    findings: findings.length,
    byCertainty,
    bySeverity,
    byDisposition,
    effortHours:
      Math.round(
        actionable.filter((f) => f.disposition !== 'retire').reduce((s, f) => s + f.effortHours, 0) * 10,
      ) / 10,
    retireCandidates: new Set(findings.filter((f) => f.disposition === 'retire').map((f) => f.objectKey))
      .size,
  };
}
