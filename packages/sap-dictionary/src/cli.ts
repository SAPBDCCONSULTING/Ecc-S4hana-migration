#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { compareDictionaries } from './compare';
import { importDictionary } from './store';

const USAGE = `Usage:
  dictionary import  --system <name> --dir <folder with DD02L*/DD03L* files> [--release <text>] [--out data/dictionary]
  dictionary compare --source <name> --target <name> [--out data/dictionary]`;

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { values } = parseArgs({
    args: rest,
    options: {
      system: { type: 'string' },
      dir: { type: 'string' },
      release: { type: 'string' },
      source: { type: 'string' },
      target: { type: 'string' },
      out: { type: 'string', default: 'data/dictionary' },
    },
  });
  const outRoot = resolve(values.out!);
  const safeName = (n: string | undefined, flag: string) => {
    if (!n || !/^[a-z0-9_-]+$/i.test(n))
      throw new Error(`--${flag} is required (letters, digits, - and _ only)\n${USAGE}`);
    return n.toLowerCase();
  };

  if (command === 'import') {
    const system = safeName(values.system, 'system');
    if (!values.dir) throw new Error(`--dir is required\n${USAGE}`);
    const started = Date.now();
    const meta = await importDictionary({
      system,
      ...(values.release ? { release: values.release } : {}),
      sourceDir: resolve(values.dir),
      outDir: join(outRoot, system),
      onProgress: (m) => console.log(`  ${m}`),
    });
    console.log(
      `Imported ${system}: ${meta.tables} tables, ${meta.tablesWithFields} with fields, ${meta.fields} fields, ${meta.dataElements} data elements in ${Math.round((Date.now() - started) / 1000)}s → ${join(outRoot, system)}`,
    );
    return;
  }

  if (command === 'compare') {
    const source = safeName(values.source, 'source');
    const target = safeName(values.target, 'target');
    const report = await compareDictionaries(join(outRoot, source), join(outRoot, target));
    const file = join(outRoot, `compare-${source}-${target}.json.gz`);
    writeFileSync(file, gzipSync(JSON.stringify(report, null, 1)));
    console.log(JSON.stringify({ excluded: report.excluded, summary: report.summary }, null, 2));
    console.log(`Report → ${file}`);
    return;
  }

  console.log(USAGE);
  process.exitCode = command ? 1 : 0;
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
