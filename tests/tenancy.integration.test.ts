import { it, expect, beforeAll, afterAll } from 'vitest';
import { pool, sql, rows, one, transaction, closeAccountPools } from '../server/db';
import { migrate, provisionAccount, PRIMARY_ONLY_MIGRATIONS } from '../server/migrate';
import { runWithAccount, asRoot, lockKey, accounts, accountByKey, PRIMARY, type Account } from '../server/account';
import { settings, event } from '../server/services/state';
import { config } from '../server/config';

const T: Account = { ...PRIMARY, key: 'tenancy-test', handle: 'tenancy.test', pack: 'zibao-en', schema: 'acct_tenancy_test', browserProfile: 'zibao', lockSlot: 90, cronOffset: 0, slotOffsetMinutes: 0, enabled: true, provisionError: null };

beforeAll(async () => {
 expect(new URL(config.databaseUrl).pathname).toBe('/studio_test');
 await pool.query('DROP SCHEMA IF EXISTS acct_tenancy_test CASCADE');
 await migrate();
 await provisionAccount(T);
});
afterAll(async () => { await closeAccountPools(); await pool.query('DROP SCHEMA IF EXISTS acct_tenancy_test CASCADE'); });

it('migrate registers five accounts with only the primary enabled', async () => {
 const found = await asRoot(() => rows(sql`SELECT key,schema_name,enabled FROM accounts ORDER BY lock_slot`));
 expect(found.map(r => r.key)).toEqual(['mimiao-threads', 'mimiao-x', 'zibao-threads', 'zibao-x', 'zibao-threads-uk']);
 expect(found[0].schema_name === 'public' && found[0].enabled === true).toBe(true);
 expect(found.slice(1).every(r => r.enabled === false)).toBe(true);
 expect(accountByKey('mimiao-threads')?.handle).toBe('mimiao.crm');
 expect(accounts().length).toBe(5);
});
it('a new account schema starts empty and paused', async () => {
 await runWithAccount(T, async () => {
  expect((await settings()).paused).toBe(true);
  expect((await one(sql`SELECT count(*)::int AS n FROM growth_sources`))?.n).toBe(0);
  expect((await one(sql`SELECT count(*)::int AS n FROM posts`))?.n).toBe(0);
 });
});
it('seed migrations are recorded but not run in other schemas', async () => {
 const names = (await runWithAccount(T, () => rows(sql`SELECT name FROM schema_migrations`))).map(r => r.name);
 for (const name of PRIMARY_ONLY_MIGRATIONS) expect(names).toContain(name);
 expect(names).toContain('016_engagement.sql');
});
it('shared tables are not copied into the account schema', async () => {
 const found = await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='acct_tenancy_test' AND table_name IN ('sessions','oauth_attempts','media')");
 expect(found.rows).toHaveLength(0);
 await expect(runWithAccount(T, () => rows(sql`SELECT 1 FROM sessions`))).rejects.toThrow();
});
it('account queries use only the account schema', async () => {
 expect((await runWithAccount(T, () => one(sql`SELECT current_setting('search_path') AS p`)))?.p).toBe('acct_tenancy_test');
 const inTx = await runWithAccount(T, () => transaction(tx => tx(sql`SELECT current_schema() AS s`)));
 expect(inTx[0].s).toBe('acct_tenancy_test');
});
it('writes stay inside their own schema', async () => {
 await runWithAccount(T, () => event('tenancy', 'success', 'tenancy-probe'));
 expect((await runWithAccount(T, () => one(sql`SELECT count(*)::int AS n FROM operations WHERE message='tenancy-probe'`)))?.n).toBe(1);
 expect((await pool.query("SELECT count(*)::int AS n FROM operations WHERE message='tenancy-probe'")).rows[0].n).toBe(0);
});
it('root context reaches public tables from an account', async () => {
 expect((await runWithAccount(T, () => asRoot(() => one(sql`SELECT count(*)::int AS n FROM accounts`))))?.n).toBe(5);
});
it('publisher locks are independent per account', async () => {
 const holder = await pool.connect(), other = await pool.connect();
 try {
  await holder.query('SELECT pg_advisory_lock(7319403)');
  const key = runWithAccount(T, () => lockKey(7319403));
  expect(key).toBe(7328403);
  expect((await other.query('SELECT pg_try_advisory_lock(7319403) AS ok')).rows[0].ok).toBe(false);
  expect((await other.query('SELECT pg_try_advisory_lock($1::bigint) AS ok', [key])).rows[0].ok).toBe(true);
  await other.query('SELECT pg_advisory_unlock($1::bigint)', [key]);
 } finally { await holder.query('SELECT pg_advisory_unlock_all()'); holder.release(); other.release(); }
});
it('provisioning twice is idempotent', async () => {
 await expect(provisionAccount(T)).resolves.toBeUndefined();
 expect((await runWithAccount(T, () => one(sql`SELECT count(*)::int AS n FROM settings`)))?.n).toBe(1);
});
