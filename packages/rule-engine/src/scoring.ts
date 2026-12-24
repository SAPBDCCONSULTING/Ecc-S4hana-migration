import type { Disposition } from './finding';
import type { Certainty, Severity } from './rule';

/** Product policy, not detection: how findings are ranked. Weights are configurable per project later. */
export interface ScoringPolicy {
  severityWeight: Record<Severity, number>;
  perDependent: number;
  maxDependents: number;
  usagePoints: (runs: number | null) => number;
  certaintyFactor: Record<Certainty, number>;
}

export const DEFAULT_SCORING: ScoringPolicy = {
  severityWeight: { critical: 40, high: 25, medium: 12, low: 4 },
  perDependent: 4,
  maxDependents: 10,
  usagePoints: (runs) => (runs === null ? 5 : runs === 0 ? 0 : runs >= 1000 ? 15 : runs >= 100 ? 10 : 5),
  certaintyFactor: { confirmed: 1, potential: 0.7, none: 0 },
};

export function score(
  p: ScoringPolicy,
  input: { severity: Severity; certainty: Certainty; dependentsTotal: number; runs: number | null },
): number {
  const raw =
    p.severityWeight[input.severity] +
    p.perDependent * Math.min(input.dependentsTotal, p.maxDependents) +
    p.usagePoints(input.runs);
  return Math.round(raw * p.certaintyFactor[input.certainty]);
}

/**
 * none: nothing to do; retire: usage is known and the object never ran, so delete instead of fixing;
 * manual: no automatic suggestion; fix: a suggested change exists.
 */
export function disposition(input: {
  certainty: Certainty;
  runs: number | null;
  hasTemplate: boolean;
}): Disposition {
  if (input.certainty === 'none') return 'none';
  if (input.runs === 0) return 'retire';
  return input.hasTemplate ? 'fix' : 'manual';
}

export function effort(base: number, perOccurrence: number, occurrences: number): number {
  return Math.round((base + perOccurrence * Math.max(0, occurrences - 1)) * 10) / 10;
}
