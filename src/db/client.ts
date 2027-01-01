import 'server-only';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

const open = (url: string | undefined) => {
  if (!url) throw new Error('Database URL is not set. Copy .env.example to .env.');
  return drizzle(postgres(url, { max: 10, onnotice: () => {} }), { schema });
};

type Db = ReturnType<typeof open>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

// Reuse the pool across dev reloads.
const cache = globalThis as { appDb?: Db };
export const appDb = () => (cache.appDb ??= open(process.env.DATABASE_URL));

/**
 * Runs fn in a transaction that can only see the given business (and the user's own
 * memberships). Drops to the app_user role so RLS policies apply — the Neon default
 * role has BYPASSRLS and would otherwise return rows across every tenant.
 */
export const scoped = <T>(scope: { userId?: string; businessId?: string }, fn: (tx: Tx) => Promise<T>) =>
  appDb().transaction(async (tx) => {
    // One statement, not two: every round trip to the database is felt on a hosted setup.
    // set_config('role', …, true) is `set local role`.
    await tx.execute(sql`select set_config('role', 'app_user', true),
      set_config('app.business_id', ${scope.businessId ?? ''}, true),
      set_config('app.user_id', ${scope.userId ?? ''}, true)`);
    return fn(tx);
  });
