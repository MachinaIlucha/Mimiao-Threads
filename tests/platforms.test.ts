import { describe, expect, it } from 'vitest';
import { PRIMARY, runWithAccount } from '../server/account';
import { platform, platformFor } from '../server/platforms/index';

const X_ACCOUNT = { ...PRIMARY, key: 'zibao-x', platform: 'x' as const, handle: 'Zibao_App', pack: 'zibao-en', schema: 'acct_zibao_x', browserProfile: 'zibao', lockSlot: 3 };

describe('platform adapters', () => {
  it('defaults to Threads outside an account context', () => {
    expect(platform().key).toBe('threads');
  });
  it('Threads reads post codes from permalinks', () => {
    expect(platformFor('threads').postCode('https://www.threads.com/@mimiao.crm/post/ABC')).toBe('ABC');
  });
  it('X follows the account and reads status ids', async () => {
    await runWithAccount(X_ACCOUNT, async () => {
      expect(platform().key).toBe('x');
      expect(platform().self()).toBe('zibao_app');
      expect(platform().postCode('https://x.com/Zibao_App/status/1234567890')).toBe('1234567890');
      expect(platform().postCode('https://x.com/Zibao_App/status/abc')).toBeNull();
      expect(platform().postCode('https://www.threads.com/@a/post/ABC')).toBeNull();
    });
  });
});
