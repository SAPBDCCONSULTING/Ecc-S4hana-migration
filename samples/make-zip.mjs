// Packs samples/demo-export into samples/out/demo-export.zip (abapGit offline layout + extract.json) for upload tests.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, 'demo-export');
const files = {};
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else files[relative(root, full).split('\\').join('/')] = readFileSync(full);
  }
};
walk(root);
mkdirSync(join(here, 'out'), { recursive: true });
const target = join(here, 'out', 'demo-export.zip');
writeFileSync(target, zipSync(files, { level: 6 }));
console.log(`${Object.keys(files).length} files → ${relative(process.cwd(), target)}`);
