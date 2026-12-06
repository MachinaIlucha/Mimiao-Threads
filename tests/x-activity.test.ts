import { beforeEach, describe, expect, it, vi } from 'vitest';
const fake = vi.hoisted(() => ({ page: undefined as never as Record<string, unknown>, cards: vi.fn(), click: vi.fn(), innerText: vi.fn() }));
vi.mock('../server/db', () => ({ sql: vi.fn(), one: vi.fn() }));
vi.mock('../server/services/state', () => ({ event: vi.fn() }));
vi.mock('../server/browser/session', () => ({ withBrowser: async (fn: (p: unknown) => unknown) => fn(fake.page), setBrowserStatus: vi.fn() }));
vi.mock('../server/browser/publisher', () => ({ attachments: vi.fn(async () => []), browserPublishError: vi.fn() }));
import { runWithAccount, PRIMARY } from '../server/account';
import { parseXFollowers, commentOnX } from '../server/browser/x/activity';

const account = { ...PRIMARY, key: 'zibao-x', platform: 'x' as const, handle: 'zibao_app', schema: 'acct_zibao_x', browserProfile: 'zibao', lockSlot: 2 };
const URL_ = 'https://x.com/teacher/status/10';
const raw = (author: string, id: string, text: string, timestamp: string) => ({ url: `https://x.com/${author}/status/${id}`, author, id, text, timestamp, counts: { reply: null, retweet: null, like: null, views: null }, images: 0, repost: false, afterDiscover: false });
function build() {
  const loc = (sel: string): Record<string, unknown> => ({
    first: () => loc(sel), waitFor: async () => {}, count: async () => 1, fill: async () => {}, isEnabled: async () => true,
    innerText: async () => fake.innerText(),
    getAttribute: async (name: string) => sel.includes('AppTabBar_Profile_Link') ? '/zibao_app' : null,
    click: async () => { await fake.click(); },
  });
  return { goto: async () => {}, url: () => 'https://x.com/teacher/status/10', locator: (s: string) => loc(s), evaluate: async () => fake.cards() };
}
beforeEach(() => { vi.resetAllMocks(); vi.useRealTimers(); fake.page = build(); fake.innerText.mockResolvedValue('Reply text'); });
describe('x activity', () => {
  it('parses exact followers only', () => {
    expect(parseXFollowers('1,234 Followers')).toBe(1234);
    expect(parseXFollowers('1.2K Followers')).toBeNull();
  });
  it('refuses a post that is not first on the page', async () => {
    fake.cards.mockReturnValue([raw('parent', '9', 'Parent', '2026-12-01T10:00:00.000Z'), raw('teacher', '10', 'Question', '2026-12-01T10:01:00.000Z')]);
    await expect(runWithAccount(account, () => commentOnX(URL_, 'Reply text', vi.fn()))).rejects.toThrow('ответом в чужой ветке');
    expect(fake.click).not.toHaveBeenCalled();
  });
  it('returns evidence when the reply appears after the click', async () => {
    const target = raw('teacher', '10', 'Question', '2026-12-01T10:00:00.000Z');
    let clicked = false;
    fake.click.mockImplementation(async () => { clicked = true; });
    fake.cards.mockImplementation(() => clicked ? [target, raw('zibao_app', '11', 'Reply text', new Date(Date.now() + 1000).toISOString())] : [target]);
    const beforeSend = vi.fn(async () => {});
    const result = await runWithAccount(account, () => commentOnX(URL_, 'Reply text', beforeSend));
    expect(result).toMatchObject({ code: '11', url: 'https://x.com/zibao_app/status/11' });
    expect(beforeSend).toHaveBeenCalledOnce(); expect(fake.click).toHaveBeenCalledOnce();
  }, 15000);
});
