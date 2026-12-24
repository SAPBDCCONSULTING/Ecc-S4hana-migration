// One-command local setup: env file, containers, packages build, migrations, seed.
// Run with `npm run setup` after `npm install`.
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';

const run = (cmd) => {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { stdio: 'inherit' });
};

if (!existsSync('.env')) {
  copyFileSync('.env.example', '.env');
  console.log('Created .env from .env.example');
}

run('npm run infra:up');
run('npm run build:packages');
run('npm run db:migrate');
run('npm run db:seed');

console.log('\nSetup complete. Start everything with: npm run dev');
console.log('Web: http://localhost:3000   API docs: http://localhost:4000/api/docs');
