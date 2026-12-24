import type { CustomObject } from './facts';

export interface DependencyGraph {
  /** objectKey → keys of custom objects that use it directly. */
  usedBy: Map<string, Set<string>>;
  /** objectKey → keys of custom objects it uses directly. */
  uses: Map<string, Set<string>>;
}

/** Resolves references between custom objects (by name) into a who-uses-what graph. */
export function buildGraph(objects: CustomObject[]): DependencyGraph {
  const byName = new Map<string, CustomObject[]>();
  for (const o of objects) {
    for (const n of [o.name, ...(o.provides ?? [])]) {
      byName.set(n.toUpperCase(), [...(byName.get(n.toUpperCase()) ?? []), o]);
    }
  }

  const usedBy = new Map<string, Set<string>>();
  const uses = new Map<string, Set<string>>();
  for (const o of objects) {
    uses.set(o.key, new Set());
    usedBy.set(o.key, usedBy.get(o.key) ?? new Set());
  }
  for (const o of objects) {
    for (const r of o.references) {
      for (const t of byName.get(r.name) ?? []) {
        if (t.key === o.key) continue;
        uses.get(o.key)!.add(t.key);
        usedBy.get(t.key)!.add(o.key);
      }
    }
    // A custom field typed with a custom data element is also a dependency.
    for (const f of o.fields ?? []) {
      for (const t of byName.get((f.rollname ?? '').toUpperCase()) ?? []) {
        if (t.key === o.key) continue;
        uses.get(o.key)!.add(t.key);
        usedBy.get(t.key)!.add(o.key);
      }
    }
  }
  return { usedBy, uses };
}

/** Direct and transitive dependents (cycle-safe breadth-first walk). */
export function dependents(
  graph: DependencyGraph,
  key: string,
): { direct: number; total: number; keys: string[] } {
  const direct = graph.usedBy.get(key) ?? new Set<string>();
  const seen = new Set<string>();
  const queue = [...direct];
  // Index pointer instead of shift(): shift is O(n) per call and makes large graphs quadratic.
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i]!;
    if (seen.has(k) || k === key) continue;
    seen.add(k);
    for (const next of graph.usedBy.get(k) ?? []) queue.push(next);
  }
  return { direct: direct.size, total: seen.size, keys: [...seen] };
}
