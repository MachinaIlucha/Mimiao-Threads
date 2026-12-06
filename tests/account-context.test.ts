import { it, expect, afterEach } from 'vitest';
import { ACCOUNT_KEY, PRIMARY, accountByKey, accountRunnable, accounts, asRoot, currentAccount, inRootContext, lockKey, queueName, registerSupportedPack, registerSupportedPlatform, runWithAccount, setAccounts, setStrictAccountContext, type Account } from '../server/account';
import { serializeBrowser } from '../server/browser/serial';

const Z: Account = { ...PRIMARY, key: 'zibao-threads', handle: 'zibao.test', pack: 'zibao-en', schema: 'acct_zibao_threads', browserProfile: 'zibao', lockSlot: 2, cronOffset: 5, slotOffsetMinutes: 30, enabled: true, provisionError: null };
afterEach(() => setStrictAccountContext(false));

it('falls back to the primary account outside a context', () => { expect(currentAccount().key).toBe('mimiao-threads'); });
it('throws without a context in strict mode', () => { setStrictAccountContext(true); expect(() => currentAccount()).toThrow('ACCOUNT_CONTEXT_MISSING'); });
it('keeps the account across awaits and timers', async () => {
 await expect(runWithAccount(Z, async () => { await new Promise(r => setTimeout(r, 5)); return currentAccount().key; })).resolves.toBe('zibao-threads');
});
it('keeps each account inside the shared browser queue', async () => {
 const result = await Promise.all([
  runWithAccount(Z, () => serializeBrowser(async () => { await new Promise(r => setTimeout(r, 5)); return currentAccount().key; })),
  runWithAccount(PRIMARY, () => serializeBrowser(async () => currentAccount().key)),
 ]);
 expect(result).toEqual(['zibao-threads', 'mimiao-threads']);
});
it('asRoot marks the root context and keeps the account', () => {
 expect(runWithAccount(Z, () => asRoot(() => [inRootContext(), currentAccount().key]))).toEqual([true, 'zibao-threads']);
 expect(inRootContext()).toBe(false);
});
it('asRoot works without a context in strict mode', () => { setStrictAccountContext(true); expect(asRoot(() => currentAccount().key)).toBe('mimiao-threads'); });
it('lock keys stay unchanged for the primary account', () => {
 expect(lockKey(7319403)).toBe(7319403);
 expect(runWithAccount(Z, () => lockKey(7319403))).toBe(7319603);
});
it('queue names stay unchanged for the primary account', () => {
 expect(queueName('publish', PRIMARY)).toBe('publish');
 expect(queueName('publish', Z)).toBe('publish.zibao-threads');
 expect(queueName('publish', Z)).toMatch(/^[\w.\-/]+$/);
 expect(ACCOUNT_KEY.test(Z.key)).toBe(true);
});
it('the registry always contains the primary account', () => {
 setAccounts([Z]);
 expect(accounts().map(a => a.key)).toEqual(['mimiao-threads', 'zibao-threads']);
 expect(accountByKey('zibao-threads')?.handle).toBe('zibao.test');
 setAccounts([PRIMARY]);
});
it('only registered packs and platforms make an account runnable', () => {
 expect(accountRunnable(PRIMARY)).toBe(true);
 expect(accountRunnable(Z)).toBe(false);
 registerSupportedPack('zibao-en');
 expect(accountRunnable(Z)).toBe(false);
 registerSupportedPlatform('threads');
 expect(accountRunnable(Z)).toBe(true);
});
