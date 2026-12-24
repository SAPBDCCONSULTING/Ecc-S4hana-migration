import type { Access } from './facts';
import type { Certainty, Severity } from './rule';

export type Disposition = 'fix' | 'manual' | 'retire' | 'none';

export interface Occurrence {
  file: string;
  line: number;
  snippet: string;
  /** What matched: table/field/type name, pattern kind, etc. */
  target: string;
  access?: Access;
  /** The snippet with the rule's replacements applied, when the rule defines any. */
  suggestion?: string;
}

/** One rule hitting one custom object. Several occurrences of the same rule in one object merge into one finding. */
export interface Finding {
  fingerprint: string;
  ruleId: string;
  ruleVersion: number;
  origin: 'catalogue' | 'dictionary';
  objectKey: string;
  objectName: string;
  objectType: string;
  package: string;
  title: string;
  area: string;
  description: string;
  certainty: Certainty;
  severity: Severity;
  occurrences: Occurrence[];
  /** Distinct targets hit, e.g. ["VBUK-GBSTK"]. */
  targets: string[];
  effortHours: number;
  dependents: { direct: number; total: number };
  usage: { runs: number; lastRun?: string } | null;
  score: number;
  disposition: Disposition;
  fix: { summary: string; template: string | null; replacements: Record<string, string> };
  source: { type: string; title: string; note?: string; url?: string };
}

export interface ScanSummary {
  objectsScanned: number;
  objectsAffected: number;
  findings: number;
  byCertainty: Record<Certainty, number>;
  bySeverity: Record<Severity, number>;
  byDisposition: Record<Disposition, number>;
  effortHours: number;
  retireCandidates: number;
}
