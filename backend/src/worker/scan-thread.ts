/**
 * Runs one assessment inside a worker thread. Parsing ABAP is synchronous and CPU-bound; keeping it off the
 * main thread lets BullMQ renew its job lock, and lets the parent enforce time and memory limits.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { ZipRejected } from '@migrax/abap-parser';
import { loadCatalogue, rulesInEffect } from '@migrax/rule-engine';
import { scan } from '@migrax/scanner';
import type { ThreadInput, ThreadMessage } from './scan-thread.types';

async function run(input: ThreadInput): Promise<ThreadMessage> {
  const catalogue = loadCatalogue(input.catalogueDir);
  if (catalogue.errors.length > 0) {
    return {
      ok: false,
      code: 'CATALOGUE_INVALID',
      message:
        'The rule catalogue on the server is invalid. Ask your administrator to check the worker logs.',
      detail: `${catalogue.errors.length} rule file(s) are invalid, first: ${catalogue.errors[0]!.file}`,
    };
  }
  try {
    const report = await scan({
      input: { zip: new Uint8Array(input.zip) },
      ...(input.extract !== undefined ? { extract: JSON.parse(input.extract) as unknown } : {}),
      catalogue,
      ...(input.dictionary ? { dictionary: input.dictionary } : {}),
      targetRelease: input.targetRelease,
      ...(input.scope ? { scope: input.scope } : {}),
    });
    const rules = catalogue.rules.map((r) => ({
      id: r.id,
      version: r.version,
      title: r.title,
      area: r.area,
      severity: r.severity,
      certainty: r.certainty,
      status: r.status,
    }));
    const rulesRun = rulesInEffect(catalogue.rules, {
      targetRelease: input.targetRelease,
      dictionary: report.meta.dictionary !== null,
    });
    return { ok: true, report, rules, rulesRun };
  } catch (err) {
    if (err instanceof ZipRejected) return { ok: false, code: 'INVALID_EXPORT', message: err.message };
    return {
      ok: false,
      code: 'SCAN_FAILED',
      message:
        'The analysis failed unexpectedly. Try again; if it fails again, contact support with the scan number.',
      detail: err instanceof Error ? (err.stack ?? err.message) : String(err),
    };
  }
}

void run(workerData as ThreadInput).then((message) => parentPort?.postMessage(message));
