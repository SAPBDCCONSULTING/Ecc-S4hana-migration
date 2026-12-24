import { defineConfig } from 'drizzle-kit';
import { loadEnvFiles } from './src/config/load-env';

loadEnvFiles();

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/schema/index.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_URL ?? '' },
  strict: true,
  verbose: true,
});
