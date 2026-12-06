import { it, expect } from 'vitest';
import { runWithAccount, PRIMARY } from '../server/account';
import { xStatusId, xStatusUrl, matchingXPublication } from '../server/browser/x/evidence';

const account = { ...PRIMARY, key: 'zibao-x', platform: 'x' as const, handle: 'Zibao_App', schema: 'acct_zibao_x', browserProfile: 'zibao', lockSlot: 2 };
const sentAt = '2026-12-07T10:00:00.000Z';
const item = (id: string, text: string, timestamp = '2026-12-07T10:00:05.000Z') => ({ url: `https://x.com/Zibao_App/status/${id}`, text, timestamp, images: 0 });
it('normalizes own status urls', () => runWithAccount(account, () => {
  expect(xStatusUrl('https://x.com/zibao_app/status/123')).toBe('https://x.com/Zibao_App/status/123');
  expect(xStatusUrl('https://x.com/other/status/123')).toBeNull();
  expect(xStatusUrl('https://evil.com/Zibao_App/status/1')).toBeNull();
  expect(xStatusId('https://twitter.com/a/status/42')).toBe('42');
}));
it('matches a publication only when exactly one new exact-text post is in the window', () => runWithAccount(account, () => {
  const one = item('5', 'Hello');
  expect(matchingXPublication([one], 'Hello', [], sentAt, 0)?.url).toBe('https://x.com/Zibao_App/status/5');
  expect(matchingXPublication([one], 'Hello', [one.url], sentAt, 0)).toBeNull();
  expect(matchingXPublication([one], 'Other', [], sentAt, 0)).toBeNull();
  expect(matchingXPublication([item('5', 'Hello', '2026-12-07T10:10:00.000Z')], 'Hello', [], sentAt, 0)).toBeNull();
  expect(matchingXPublication([one, item('6', 'Hello')], 'Hello', [], sentAt, 0)).toBeNull();
}));
