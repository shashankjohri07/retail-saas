import { readFileSync } from 'node:fs';
import postgres from 'postgres';

try { process.loadEnvFile('.env'); } catch {}

export async function migrate(url: string) {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql.begin((tx) => tx.unsafe(readFileSync(new URL('../src/db/schema.sql', import.meta.url), 'utf8')));
  } finally {
    await sql.end();
  }
}

if (process.argv[1]?.endsWith('migrate.ts')) {
  await migrate(process.env.DATABASE_ADMIN_URL!);
  console.log('Database is up to date.');
}
