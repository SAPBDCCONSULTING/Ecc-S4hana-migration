import { parseFiles } from '@migrax/abap-parser';
import type { AiFix, AiValidation } from '@migrax/contracts';
import type { CatalogueLoadResult, Rule } from '@migrax/rule-engine';
import { scan } from '@migrax/scanner';
import type { SourceFile } from './ai-context';

type Check = AiValidation['checks'][number];

export interface ValidationInput {
  fix: AiFix;
  objectKey: string;
  /** The object's files, plus .abapgit.xml when the export has one (it decides package folders). */
  files: Map<string, Uint8Array>;
  /** What the model was shown; changes outside it are refused. */
  sent: SourceFile[];
  extract?: unknown;
  rule: Rule | undefined;
  catalogueHash: string;
  dictionary?: { sourceDir: string; targetDir: string };
  targetRelease: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');
const splitLines = (text: string) => text.replace(/\r\n?/g, '\n').split('\n');
const normalise = (lines: string[]) =>
  lines
    .map((l) => l.replace(/\s+$/, ''))
    .join('\n')
    .trim();

/**
 * Checks a suggested fix without running anything: it must match the current code, the patched object must
 * parse at least as well as before, and the rule must no longer find the object. Only "checked" when all
 * three pass; the rule check is skipped when the rule does not fire on the object alone (it needs other
 * objects or data), which then needs a person to review.
 */
export async function validateFix(input: ValidationInput): Promise<AiValidation> {
  const checks: Check[] = [];
  const needsReview = (): AiValidation => ({ status: 'needs_review', checks });

  if (input.fix.manualOnly || input.fix.changes.length === 0) {
    checks.push({ id: 'applies', result: 'skipped', message: 'No code change was proposed.' });
    return needsReview();
  }

  const patched = applyChanges(input.fix, input.files, input.sent);
  if ('error' in patched) {
    checks.push({ id: 'applies', result: 'fail', message: patched.error });
    return needsReview();
  }
  checks.push({
    id: 'applies',
    result: 'pass',
    message:
      input.fix.changes.length === 1
        ? 'The change matches the current code.'
        : `All ${input.fix.changes.length} changes match the current code.`,
  });

  const parseOptions = input.extract === undefined ? {} : { extract: input.extract };
  const unparsed = (files: Map<string, Uint8Array>) =>
    parseFiles(files, parseOptions)
      .objects.filter((o) => o.key === input.objectKey)
      .flatMap((o) => o.patterns)
      .filter((p) => p.kind === 'unparsed').length;
  const before = unparsed(input.files);
  const after = unparsed(patched.files);
  checks.push(
    after > before
      ? {
          id: 'syntax',
          result: 'fail',
          message: `${after - before} statement${after - before === 1 ? '' : 's'} could not be parsed after the change.`,
        }
      : { id: 'syntax', result: 'pass', message: 'The changed code parses.' },
  );

  if (!input.rule) {
    checks.push({ id: 'rule', result: 'skipped', message: 'The rule is no longer in the catalogue.' });
    return needsReview();
  }
  const catalogue: CatalogueLoadResult = {
    rules: [input.rule],
    hash: input.catalogueHash,
    errors: [],
    files: new Map(),
  };
  const places = async (files: Map<string, Uint8Array>) => {
    const report = await scan({
      input: { files },
      ...(input.extract === undefined ? {} : { extract: input.extract }),
      catalogue,
      ...(input.dictionary ? { dictionary: input.dictionary } : {}),
      targetRelease: input.targetRelease,
    });
    return report.findings
      .filter((f) => f.ruleId === input.rule!.id && f.objectKey === input.objectKey)
      .reduce((n, f) => n + Math.max(1, f.occurrences.length), 0);
  };
  const found = await places(input.files);
  if (found === 0) {
    checks.push({
      id: 'rule',
      result: 'skipped',
      message: 'The rule cannot be re-checked on this object alone (it depends on other objects or data).',
    });
    return needsReview();
  }
  const remaining = await places(patched.files);
  checks.push(
    remaining > 0
      ? {
          id: 'rule',
          result: 'fail',
          message: `The rule still finds ${remaining} place${remaining === 1 ? '' : 's'} after the change.`,
        }
      : { id: 'rule', result: 'pass', message: 'The rule no longer finds this object.' },
  );
  return checks.every((c) => c.result === 'pass') ? { status: 'checked', checks } : needsReview();
}

/** Applies the changes to copies of the files, bottom-up per file so earlier line numbers stay valid. */
export function applyChanges(
  fix: AiFix,
  files: Map<string, Uint8Array>,
  sent: SourceFile[],
): { files: Map<string, Uint8Array> } | { error: string } {
  const byFile = new Map<string, AiFix['changes']>();
  for (const c of fix.changes) byFile.set(c.file, [...(byFile.get(c.file) ?? []), c]);

  const out = new Map(files);
  for (const [path, changes] of byFile) {
    const bytes = files.get(path);
    const shown = sent.find((f) => f.path === path);
    if (!bytes || !shown) return { error: `The change refers to ${path}, which is not part of this object.` };
    const lines = splitLines(decoder.decode(bytes).replace(/^\uFEFF/, ''));
    const sorted = [...changes].sort((a, b) => b.startLine - a.startLine);
    for (let i = 0; i < sorted.length; i++) {
      const c = sorted[i]!;
      if (c.startLine < 1 || c.endLine < c.startLine || c.endLine > lines.length) {
        return { error: `Lines ${c.startLine}-${c.endLine} are outside ${path} (${lines.length} lines).` };
      }
      const inside = shown.ranges.some((r) => c.startLine >= r.start && c.endLine < r.start + r.lines.length);
      if (!inside) return { error: `Lines ${c.startLine}-${c.endLine} of ${path} were not shown to the AI.` };
      const next = sorted[i - 1];
      if (next && c.endLine >= next.startLine) return { error: `Two changes overlap in ${path}.` };
      const current = lines.slice(c.startLine - 1, c.endLine);
      if (normalise(current) !== normalise(splitLines(c.original))) {
        return {
          error: `Lines ${c.startLine}-${c.endLine} of ${path} do not match the code the change expects.`,
        };
      }
      const replacement = c.replacement === '' ? [] : splitLines(c.replacement.replace(/\n$/, ''));
      lines.splice(c.startLine - 1, c.endLine - c.startLine + 1, ...replacement);
    }
    out.set(path, encoder.encode(lines.join('\n')));
  }
  return { files: out };
}
