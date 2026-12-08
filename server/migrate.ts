import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { pool, sql, rows, closePools } from './db.js';
import { config } from './config.js';
import { defaults } from './defaults.js';
import { packFor } from './packs/index.js';
import { assignMissingDraftTimes } from './services/draft-times.js';
import { PRIMARY, SCHEMA_NAME, accounts, asRoot, isPrimary, runWithAccount, type Account } from './account.js';
import { loadAccounts } from './accounts.js';

const ACCOUNT_DIR = new URL('./migrations/', import.meta.url);
const ROOT_DIR = new URL('./migrations/root/', import.meta.url);
/** Mimiao seed content (growth sources, Ukrainian drafts, founder facts). Other account schemas record them as applied without running them. */
export const PRIMARY_ONLY_MIGRATIONS: ReadonlySet<string> = new Set(['006_growth_research.sql', '007_growth_editorial_drafts.sql', '018_founder_facts.sql']);
type Querier = Pick<pg.ClientBase, 'query'>;
async function sqlFiles(dir: URL) { return (await readdir(dir, { withFileTypes: true })).filter(entry => entry.isFile() && entry.name.endsWith('.sql')).map(entry => entry.name).sort(); }
async function applyFiles(client: Querier, dir: URL, prefix: string, skip: ReadonlySet<string> = new Set()) {
 await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
 for (const file of await sqlFiles(dir)) {
  const name = prefix + file;
  if ((await client.query('SELECT name FROM schema_migrations WHERE name=$1', [name])).rowCount) continue;
  await client.query('BEGIN');
  try {
   if (!skip.has(file)) await client.query(await readFile(new URL(file, dir), 'utf8'));
   await client.query('INSERT INTO schema_migrations(name) VALUES($1)', [name]);
   await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK'); throw e; }
 }
}
/** Settings row of a new account schema. Starts paused; the defaults come from the account's content pack. */
export function initialSettings(account: Account): Record<string, unknown> { return { ...packFor(account.pack).settingsDefaults(), paused: true }; }
/** Creates or upgrades the schema of a non-primary account. Idempotent. */
export async function provisionAccount(account: Account, settingsValue: Record<string, unknown> = initialSettings(account)) {
 if (isPrimary(account) || account.schema === 'public' || !SCHEMA_NAME.test(account.schema)) throw new Error('Only a non-primary account with an acct_ schema can be provisioned');
 const client = new pg.Client({ connectionString: config.databaseUrl });
 await client.connect();
 try {
  await client.query('SELECT pg_advisory_lock(7319401)');
  try {
   await client.query(`CREATE SCHEMA IF NOT EXISTS ${account.schema}`);
   await client.query(`SET search_path TO ${account.schema}`);
   await applyFiles(client, ACCOUNT_DIR, '', PRIMARY_ONLY_MIGRATIONS);
   // Shared tables exist only in public, so a query that forgot asRoot() fails loudly.
   await client.query('DROP TABLE IF EXISTS sessions, oauth_attempts, media');
   await client.query('INSERT INTO settings(id,value) VALUES(1,$1::jsonb) ON CONFLICT DO NOTHING', [JSON.stringify(settingsValue)]);
  } finally { await client.query('SELECT pg_advisory_unlock(7319401)'); }
 } finally { await client.end(); }
 await runWithAccount(account, () => assignMissingDraftTimes());
}
export async function migrate() {
 const client = await pool.connect();
 try {
  await client.query('SELECT pg_advisory_lock(7319401)');
  await applyFiles(client, ACCOUNT_DIR, '');
  await applyFiles(client, ROOT_DIR, 'root/');
 } finally { await client.query('SELECT pg_advisory_unlock(7319401)'); client.release(); }
 await runWithAccount(PRIMARY, async () => {
  await rows(sql`INSERT INTO settings(id,value) VALUES(1,${JSON.stringify(defaults)}::jsonb) ON CONFLICT DO NOTHING`);
  await assignMissingDraftTimes();
 });
 await loadAccounts();
 for (const account of accounts()) {
  if (!account.enabled || isPrimary(account)) continue;
  try {
   await provisionAccount(account);
   await asRoot(() => rows(sql`UPDATE accounts SET provision_error=NULL,updated_at=now() WHERE key=${account.key} AND provision_error IS NOT NULL`));
  } catch (error) {
   console.error(`Account ${account.key} could not be provisioned; it stays disabled.`);
   const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
   await asRoot(() => rows(sql`UPDATE accounts SET enabled=false,provision_error=${message},updated_at=now() WHERE key=${account.key}`));
  }
 }
 await loadAccounts();
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) { await migrate(); console.log('Database migrations applied.'); await closePools(); }
