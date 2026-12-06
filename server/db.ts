import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql, type SQL } from 'drizzle-orm';
import { config } from './config.js';
import { currentAccount, inRootContext, SCHEMA_NAME } from './account.js';
export { sql };
pg.types.setTypeParser(1184, value => new Date(value).toISOString());
pg.types.setTypeParser(20, value => Number(value));
pg.types.setTypeParser(1082, value => value);
/** Root pool: schema public, which holds the primary account and the shared tables. */
export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 8 });
export const db = drizzle(pool);
const accountPools = new Map<string, pg.Pool>();
const databases = new WeakMap<pg.Pool, ReturnType<typeof drizzle>>([[pool, db]]);
function accountPool(schema: string): pg.Pool {
 if (schema === 'public' || !SCHEMA_NAME.test(schema)) throw new Error('Invalid account schema');
 let found = accountPools.get(schema);
 if (!found) {
  // search_path is the account schema only: a query on a shared table that forgot asRoot() fails instead of reading public.
  found = new pg.Pool({ connectionString: config.databaseUrl, max: 3, options: `-c search_path=${schema}` });
  accountPools.set(schema, found);
 }
 return found;
}
/** Pool of the current account context. Root pool inside asRoot() and for the primary account. Throws without a context in strict mode. */
export function activePool(): pg.Pool {
 if (inRootContext()) return pool;
 const { schema } = currentAccount();
 return schema === 'public' ? pool : accountPool(schema);
}
function database(target: pg.Pool) {
 let found = databases.get(target);
 if (!found) { found = drizzle(target); databases.set(target, found); }
 return found;
}
export async function rows<T = Record<string, any>>(query: SQL): Promise<T[]> { return (await database(activePool()).execute(query)).rows as T[]; }
export async function one<T = Record<string, any>>(query: SQL): Promise<T | undefined> { return (await rows<T>(query))[0]; }
export async function transaction<T>(fn: (query: <R = Record<string, any>>(s: SQL) => Promise<R[]>) => Promise<T>): Promise<T> {
 const client = await activePool().connect(); const tx = drizzle(client);
 try { await client.query('BEGIN'); const result = await fn(async <R>(s: SQL) => (await tx.execute(s)).rows as R[]); await client.query('COMMIT'); return result; }
 catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}
export async function closeAccountPools() { const all = [...accountPools.values()]; accountPools.clear(); await Promise.all(all.map(p => p.end())); }
export async function closePools() { await closeAccountPools(); await pool.end(); }
