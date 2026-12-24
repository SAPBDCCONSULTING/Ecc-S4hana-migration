#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadCatalogue } from '@migrax/rule-engine';
import { scan } from './scan';

const USAGE = `Usage: scan <export.zip | unpacked export folder> [options]
  --extract <file>        extract.json delivered next to the ZIP (default: the one inside the ZIP, if any)
  --catalogue <folder>    rule catalogue (default: catalogue)
  --dictionary <folder>   imported dictionaries (default: data/dictionary)
  --source <name>         source system dictionary (default: ecc)
  --target <name>         target system dictionary (default: s4hana)
  --no-dictionary         skip the dictionary comparison rules
  --release <id>          target S/4HANA release, e.g. 2023
  --out <file>            write the full report as JSON
  --top <n>               findings to print (default: 15)`;

/** Reads an unpacked abapGit export folder into memory (relative path → bytes). */
function readFolder(root: string): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) files.set(relative(root, full).split('\\').join('/'), readFileSync(full));
    }
  };
  walk(root);
  return files;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      extract: { type: 'string' },
      catalogue: { type: 'string', default: 'catalogue' },
      dictionary: { type: 'string', default: 'data/dictionary' },
      source: { type: 'string', default: 'ecc' },
      target: { type: 'string', default: 's4hana' },
      'no-dictionary': { type: 'boolean', default: false },
      release: { type: 'string' },
      out: { type: 'string' },
      top: { type: 'string', default: '15' },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help || positionals.length !== 1) {
    console.log(USAGE);
    process.exitCode = values.help ? 0 : 1;
    return;
  }

  const target = resolve(positionals[0]!);
  if (!existsSync(target)) throw new Error(`Not found: ${target}`);
  const catalogue = loadCatalogue(resolve(values.catalogue!));
  const sourceDir = resolve(values.dictionary!, values.source!);
  const targetDir = resolve(values.dictionary!, values.target!);
  const useDictionary =
    !values['no-dictionary'] &&
    existsSync(join(sourceDir, 'meta.json')) &&
    existsSync(join(targetDir, 'meta.json'));
  if (!values['no-dictionary'] && !useDictionary) {
    console.log(`Note: no imported dictionaries at ${sourceDir} and ${targetDir}; dictionary rules skipped.`);
  }

  const report = await scan({
    input: statSync(target).isDirectory() ? { files: readFolder(target) } : { zip: readFileSync(target) },
    ...(values.extract
      ? { extract: JSON.parse(readFileSync(resolve(values.extract), 'utf8')) as unknown }
      : {}),
    catalogue,
    ...(useDictionary ? { dictionary: { sourceDir, targetDir } } : {}),
    ...(values.release ? { targetRelease: values.release } : {}),
  });

  const s = report.summary;
  console.log(
    `Package ${report.rootPackage} · system ${report.system.sid ?? '?'} ${report.system.release ?? ''} · ${report.meta.rulesActive} rules · catalogue ${report.meta.catalogueHash.slice(0, 12)}`,
  );
  console.log(
    `Objects ${s.objectsScanned} scanned, ${s.objectsAffected} affected · findings ${s.findings} (confirmed ${s.byCertainty.confirmed}, potential ${s.byCertainty.potential}, info ${s.byCertainty.none})`,
  );
  console.log(
    `Severity critical ${s.bySeverity.critical} · high ${s.bySeverity.high} · medium ${s.bySeverity.medium} · low ${s.bySeverity.low} · effort ${s.effortHours} h · retire candidates ${s.retireCandidates}`,
  );
  for (const p of report.prechecks) console.log(`[${p.level}] ${p.title}: ${p.message}`);
  for (const w of report.warnings) console.log(`[parse] ${w.file ? `${w.file}: ` : ''}${w.message}`);
  const top = Math.max(0, Number(values.top) || 0);
  for (const f of report.findings.slice(0, top)) {
    console.log(
      `${String(f.score).padStart(4)}  ${f.severity.padEnd(8)} ${f.certainty.padEnd(9)} ${f.ruleId.padEnd(15)} ${f.objectKey.padEnd(30)} ${f.targets.slice(0, 3).join(', ')}`,
    );
  }
  console.log(
    `Timing ms: parse ${report.meta.durationMs.parse}, dictionary ${report.meta.durationMs.dictionary}, rules ${report.meta.durationMs.rules}`,
  );
  if (values.out) {
    writeFileSync(resolve(values.out), `${JSON.stringify(report, null, 2)}\n`);
    console.log(`Report → ${resolve(values.out)}`);
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
