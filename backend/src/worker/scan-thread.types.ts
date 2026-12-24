import type { ScanReport } from '@migrax/scanner';
import type { CatalogueRuleSummary } from '../database/schema';

export interface ThreadInput {
  /** The export ZIP, transferred (not copied) to the thread. */
  zip: ArrayBuffer;
  extract?: string;
  catalogueDir: string;
  dictionary?: { sourceDir: string; targetDir: string };
  targetRelease: string;
}

export type ThreadMessage =
  | { ok: true; report: ScanReport; rules: CatalogueRuleSummary[] }
  /** `message` is shown to users; `detail` (technical, may name files or internals) only goes to the logs. */
  | { ok: false; code: string; message: string; detail?: string };
