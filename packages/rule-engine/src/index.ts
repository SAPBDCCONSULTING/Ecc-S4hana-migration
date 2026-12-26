export * from './facts';
export * from './rule';
export * from './finding';
export * from './scoring';
export * from './graph';
export { DICTIONARY_RULES } from './dictionary-rules';
export type { CustomHandler, Hit, MatchContext } from './matchers';
export {
  runScan,
  suggest,
  fingerprint,
  exportPrechecks,
  rulesInEffect,
  type EngineOptions,
  type ExportFacts,
  type Precheck,
  type ScanResult,
} from './engine';
export { loadCatalogue, type CatalogueLoadResult } from './catalogue';
