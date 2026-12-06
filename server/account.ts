import { AsyncLocalStorage } from 'node:async_hooks';

export type PlatformKey = 'threads' | 'x';
export interface Account {
 key: string;
 platform: PlatformKey;
 handle: string;
 pack: string;
 schema: string;
 browserProfile: string;
 lockSlot: number;
 cronOffset: number;
 slotOffsetMinutes: number;
 enabled: boolean;
 provisionError: string | null;
}
export const ACCOUNT_KEY = /^[a-z0-9-]{1,40}$/;
export const SCHEMA_NAME = /^(public|acct_[a-z0-9_]{1,40})$/;
export const PRIMARY: Readonly<Account> = Object.freeze({
 key: 'mimiao-threads', platform: 'threads', handle: 'mimiao.crm', pack: 'mimiao-uk', schema: 'public',
 browserProfile: 'mimiao', lockSlot: 0, cronOffset: 0, slotOffsetMinutes: 0, enabled: true, provisionError: null,
});

interface Store { account: Account; root: boolean }
const storage = new AsyncLocalStorage<Store>();
let strict = false;
/** The API and worker processes call this with true at startup. Tests and scripts keep the primary fallback. */
export function setStrictAccountContext(value: boolean) { strict = value; }
export function runWithAccount<T>(account: Account, fn: () => T): T { return storage.run({ account, root: false }, fn); }
/** Shared tables (sessions, oauth_attempts, media, the worker heartbeat, accounts) live only in public. */
export function asRoot<T>(fn: () => T): T { return storage.run({ account: storage.getStore()?.account ?? PRIMARY, root: true }, fn); }
export function inRootContext(): boolean { return storage.getStore()?.root === true; }
export function currentAccount(): Account {
 const store = storage.getStore();
 if (store) return store.account;
 if (strict) throw new Error('ACCOUNT_CONTEXT_MISSING');
 return PRIMARY;
}
export function isPrimary(account: Account = currentAccount()): boolean { return account.key === PRIMARY.key; }
/** Advisory lock keys are database-wide: every account gets its own range, the primary keeps the historic keys. */
export function lockKey(base: number): number { return base + 100 * currentAccount().lockSlot; }
/** pg-boss queue of a job: unchanged for the primary, `<job>.<accountKey>` for other accounts. */
export function queueName(job: string, account: Account = currentAccount()): string { return isPrimary(account) ? job : `${job}.${account.key}`; }

let registry: readonly Account[] = [PRIMARY];
export function setAccounts(list: readonly Account[]) { registry = list.some(account => isPrimary(account)) ? list : [PRIMARY, ...list]; }
export function accounts(): readonly Account[] { return registry; }
export function accountByKey(key: string): Account | undefined { return registry.find(account => account.key === key); }

const supportedPacks = new Set<string>();
const supportedPlatforms = new Set<PlatformKey>();
/** Later stages register a content pack or a platform adapter once its code exists. */
export function registerSupportedPack(pack: string) { supportedPacks.add(pack); }
export function registerSupportedPlatform(platform: PlatformKey) { supportedPlatforms.add(platform); }
/** May the worker run this account and the API serve it? Always for the primary; others need a registered pack and platform. */
export function accountRunnable(account: Account): boolean {
 return isPrimary(account) || (supportedPacks.has(account.pack) && supportedPlatforms.has(account.platform));
}

/** Should this account run (worker) and be served (API)? The primary always; others when enabled and runnable. */
export function accountActive(account: Account): boolean { return isPrimary(account) || (account.enabled && accountRunnable(account)); }
