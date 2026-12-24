import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['catalogue/**/*.test.ts', 'packages/*/src/**/*.test.ts', 'samples/**/*.test.ts'],
    environment: 'node',
  },
});
