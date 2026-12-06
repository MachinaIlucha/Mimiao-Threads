import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { sql, rows } from '../db.js';
import { AppError } from '../errors.js';
import { accountByKey, accountRunnable, asRoot, isPrimary, runWithAccount, type Account } from '../account.js';
import { loadAccounts } from '../accounts.js';
import { packFor } from '../packs/index.js';
import { provisionAccount } from '../migrate.js';
import { enqueue } from '../jobs.js';
import { activeHold, holdBrowserFor, releaseBrowserHold, type BrowserHold } from '../browser-hold.js';
import type { AccountInfo } from '../../shared/types.js';

const HANDLE = { threads: /^[A-Za-z0-9._]{1,30}$/, x: /^[A-Za-z0-9_]{1,15}$/ } as const;
const NO_MODULES = { growth: false, instagram: false, research: false };
function info(account: Account, hold: BrowserHold | undefined): AccountInfo {
 const [productKey, locale = ''] = account.pack.split('-');
 const product = productKey.charAt(0).toUpperCase() + productKey.slice(1);
 let modules = NO_MODULES;
 try { modules = packFor(account.pack).modules; } catch { /* pack not built yet */ }
 return {
  key: account.key, platform: account.platform, handle: account.handle, pack: account.pack, browserProfile: account.browserProfile,
  enabled: isPrimary(account) || account.enabled, supported: accountRunnable(account), provisionError: account.provisionError,
  label: `${product} · ${account.platform === 'x' ? 'X' : 'Threads'} · ${locale.toUpperCase()}`, product, modules, primary: isPrimary(account),
  // Shown on the account the owner asked to log into; the hold itself covers its whole browser profile.
  loginHoldUntil: hold && hold.account_key === account.key ? hold.until : null,
 };
}
async function target(key: unknown): Promise<Account> {
 await loadAccounts();
 const account = typeof key === 'string' ? accountByKey(key) : undefined;
 if (!account) throw new AppError(404, 'Аккаунт не найден');
 return account;
}
export async function accountRoutes(app: FastifyInstance) {
 app.get('/api/accounts', async (): Promise<AccountInfo[]> => { const list = await loadAccounts(); const hold = await activeHold(); return list.map(account => info(account, hold)); });
 app.put('/api/accounts/:key', async req => {
  const account = await target((req.params as { key?: unknown }).key);
  if (isPrimary(account)) throw new AppError(409, 'Основной аккаунт настраивается только в коде студии');
  const body = z.object({ handle: z.string().trim().max(40).optional(), enabled: z.boolean().optional() }).strict().parse(req.body ?? {});
  let handle = account.handle, enabled = account.enabled;
  if (body.handle !== undefined) {
   const next = body.handle.replace(/^@/, '');
   if (account.enabled && next !== account.handle) throw new AppError(409, 'Сначала выключите аккаунт, затем меняйте имя');
   if (next && !HANDLE[account.platform].test(next)) throw new AppError(400, 'Некорректное имя аккаунта');
   handle = next;
  }
  if (body.enabled !== undefined) enabled = body.enabled;
  if (enabled && !account.enabled) {
   if (!handle) throw new AppError(409, 'Укажите имя аккаунта');
   if (!accountRunnable(account)) throw new AppError(409, 'Этот тип аккаунта пока не поддерживается');
   try { await provisionAccount({ ...account, handle }); }
   catch (error) { throw new AppError(409, `Не удалось подготовить базу аккаунта: ${(error instanceof Error ? error.message : String(error)).slice(0, 200)}`); }
  }
  await asRoot(() => rows(sql`UPDATE accounts SET handle=${handle},enabled=${enabled},provision_error=NULL,updated_at=now() WHERE key=${account.key}`));
  const updated = await target(account.key);
  return info(updated, await activeHold());
 });
 app.post('/api/accounts/:key/login', async req => {
  const account = await target((req.params as { key?: unknown }).key);
  if (!isPrimary(account) && (!account.enabled || !accountRunnable(account))) throw new AppError(409, 'Сначала включите аккаунт: он стартует на паузе');
  const until = await holdBrowserFor(account);
  await runWithAccount(account, () => enqueue('browser-check'));
  return { until };
 });
 app.delete('/api/accounts/login-hold', async () => { await releaseBrowserHold(); return { ok: true }; });
}
