import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parse } from 'yaml';
import { type Rule, ruleSchema } from './rule';

export interface CatalogueLoadResult {
  rules: Rule[];
  /** Stable hash of all rule files: identifies the catalogue release a scan used. */
  hash: string;
  errors: { file: string; message: string }[];
  /** Rule file path (relative to the catalogue root) by rule id. */
  files: Map<string, string>;
}

function walk(dir: string): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const full = join(dir, name);
      return statSync(full).isDirectory() ? walk(full) : /\.ya?ml$/.test(name) ? [full] : [];
    });
}

/** Loads and validates every rule file under `<root>/rules`. Invalid files are reported, never silently skipped. */
export function loadCatalogue(root: string): CatalogueLoadResult {
  const rules: Rule[] = [];
  const errors: CatalogueLoadResult['errors'] = [];
  const files = new Map<string, string>();
  const hash = createHash('sha256');

  for (const file of walk(join(root, 'rules'))) {
    const rel = relative(root, file);
    const text = readFileSync(file, 'utf8');
    hash.update(rel).update('\0').update(text);
    let raw: unknown;
    try {
      raw = parse(text);
    } catch (err) {
      errors.push({ file: rel, message: `YAML: ${(err as Error).message}` });
      continue;
    }
    const result = ruleSchema.safeParse(raw);
    if (!result.success) {
      for (const issue of result.error.issues)
        errors.push({ file: rel, message: `${issue.path.join('.')}: ${issue.message}` });
      continue;
    }
    if (files.has(result.data.id)) {
      errors.push({
        file: rel,
        message: `Duplicate rule id ${result.data.id} (also in ${files.get(result.data.id)})`,
      });
      continue;
    }
    files.set(result.data.id, rel);
    rules.push(result.data);
  }
  return { rules, hash: hash.digest('hex').slice(0, 16), errors, files };
}
