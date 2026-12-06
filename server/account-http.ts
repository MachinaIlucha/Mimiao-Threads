import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from './errors.js';
import { ACCOUNT_KEY, PRIMARY, accountActive, accountByKey, runWithAccount, type Account } from './account.js';

/** These paths always run as the primary account and ignore the account header: login, session, the registry, health, media files, the OAuth callback. */
const PRIMARY_PATHS = [/^\/api\/auth\//, /^\/api\/accounts(?:\/|$)/, /^\/api\/health$/, /^\/media\//, /^\/api\/integrations\/threads\/callback$/];
export function resolveRequestAccount(req: FastifyRequest): Account {
 const primary = accountByKey(PRIMARY.key) ?? PRIMARY;
 // The matched route pattern, so percent-encoded spellings of a primary-only path cannot dodge the list.
 const pathname = req.routeOptions?.url ?? req.url.split('?')[0];
 if (PRIMARY_PATHS.some(pattern => pattern.test(pathname))) return primary;
 const header = req.headers['x-studio-account'];
 const query = req.method === 'GET' ? (req.query as Record<string, unknown> | undefined)?.account : undefined;
 const raw = typeof header === 'string' ? header : typeof query === 'string' ? query : '';
 if (!raw) return primary;
 const account = ACCOUNT_KEY.test(raw) ? accountByKey(raw) : undefined;
 if (!account) throw new AppError(400, 'Неизвестный аккаунт', 'UNKNOWN_ACCOUNT');
 if (!accountActive(account)) throw new AppError(409, 'Этот аккаунт выключен или ещё не поддерживается', 'ACCOUNT_INACTIVE');
 return account;
}
/** preHandler hook: the route handler runs inside the requested account context. */
export function accountContextHook(req: FastifyRequest, _reply: FastifyReply, done: (error?: Error) => void) {
 let account: Account;
 try { account = resolveRequestAccount(req); } catch (error) { done(error as Error); return; }
 runWithAccount(account, () => done());
}
