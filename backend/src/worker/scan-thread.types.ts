import type { ScanScope } from '@migrax/contracts';
import type { ScanReport } from '@migrax/scanner';
import type { CatalogueRuleSummary } from '../database/schema';

export interface ThreadInput {
  /** The export ZIP, transferred (not copied) to the thread. */
  zip: ArrayBuffer;
  extract?: string;
  catalogueDir: string;
  dictionary?: { sourceDir: string; targetDir: string };
  targetRelease: string;
  /** Null for scans started before scopes existed: everything is analysed. */
  scope: ScanScope | null;
}

export type ThreadMessage =
  | { ok: true; report: ScanReport; rules: CatalogueRuleSummary[]; rulesRun: string[] }
  /** `message` is shown to users; `detail` (technical, may name files or internals) only goes to the logs. */
  | { ok: false; code: string; message: string; detail?: string };
