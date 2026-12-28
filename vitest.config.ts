import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const db = (user: string) => `postgres://${user}@127.0.0.1:5433/retail_test`;

export default defineConfig({
  resolve: { alias: {
    '@': fileURLToPath(new URL('./src', import.meta.url)),
    'server-only': fileURLToPath(new URL('./tests/empty.ts', import.meta.url)),
  } },
  test: {
    // Every file applies the schema to the same database.
    fileParallelism: false, env: {
    DATABASE_ADMIN_URL: db('postgres'),
    DATABASE_URL: db('app_user:app_user_dev'),
    DATABASE_PLATFORM_URL: db('app_platform:app_platform_dev'),
  } },
});
