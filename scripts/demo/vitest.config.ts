import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: here('../..'),
  resolve: { alias: { '@': here('../../src'), 'server-only': here('../../tests/empty.ts') } },
  test: { include: ['scripts/demo/seed.ts'], testTimeout: 0, disableConsoleIntercept: true },
});
