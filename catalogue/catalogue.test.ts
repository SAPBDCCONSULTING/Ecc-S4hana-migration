/**
 * Catalogue governance: every rule file is valid, and every rule hits its positive fixtures and stays silent on
 * its negative fixtures. Run with `npm run catalogue:test`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseFiles } from '@migrax/abap-parser';
import { loadCatalogue, type Rule, runScan } from '@migrax/rule-engine';
import { describe, expect, it } from 'vitest';

const ROOT = __dirname;
const catalogue = loadCatalogue(ROOT);

function collect(path: string): string[] {
  return statSync(path).isDirectory()
    ? readdirSync(path)
        .sort()
        .flatMap((n) => collect(join(path, n)))
    : [path];
}

/**
 * Runs one rule against one fixture (a file or a folder of files) and counts actionable hits.
 * "No action" findings (certainty none, e.g. a field typed with SAP's own data element) do not count.
 */
function hits(rule: Rule, fixture: string): number {
  const full = join(ROOT, 'fixtures', rule.id, fixture);
  const files = new Map<string, string>();
  let extract: unknown;
  for (const file of collect(full)) {
    if (basename(file) === 'extract.json') extract = JSON.parse(readFileSync(file, 'utf8'));
    else files.set(`src/${basename(file)}`, readFileSync(file, 'utf8'));
  }
  const parsed = parseFiles(files, { extract });
  const result = runScan(parsed, [rule]);
  if (rule.matcher.kind === 'system') return result.prechecks.filter((p) => p.id === rule.id).length;
  return result.findings.filter((f) => f.ruleId === rule.id && f.certainty !== 'none').length;
}

describe('catalogue', () => {
  it('loads without errors', () => {
    expect(catalogue.errors).toEqual([]);
    expect(catalogue.rules.length).toBeGreaterThan(0);
  });

  for (const rule of catalogue.rules) {
    describe(rule.id, () => {
      for (const fixture of rule.tests.positive) {
        it(`hits ${fixture}`, () => expect(hits(rule, fixture)).toBeGreaterThan(0));
      }
      for (const fixture of rule.tests.negative) {
        it(`does not hit ${fixture}`, () => expect(hits(rule, fixture)).toBe(0));
      }
    });
  }
});
