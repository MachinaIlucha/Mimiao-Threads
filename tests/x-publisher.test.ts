import { beforeEach, describe, expect, it, vi } from 'vitest';
const fake = vi.hoisted(() => ({
  one: vi.fn(), page: undefined as never as Record<string, unknown>,
  innerText: vi.fn(), ariaDisabled: vi.fn(), click: vi.fn(), cards: vi.fn(), order: [] as string[], editorRendered: false,
}));
vi.mock('../server/db', () => ({ sql: vi.fn(), one: fake.one }));
vi.mock('../server/services/state', () => ({ event: vi.fn() }));
vi.mock('../server/browser/session', () => ({ withBrowser: async (fn: (p: unknown) => unknown) => fn(fake.page), setBrowserStatus: vi.fn() }));
vi.mock('../server/browser/publisher', () => ({ attachments: vi.fn(async () => []), browserPublishError: vi.fn() }));
import { runWithAccount, PRIMARY } from '../server/account';
import { publishOnX } from '../server/browser/x/publisher';

const account = { ...PRIMARY, key: 'zibao-x', platform: 'x' as const, handle: 'zibao_app', schema: 'acct_zibao_x', browserProfile: 'zibao', lockSlot: 2 };
const raw = (id: string, text: string, timestamp: string) => ({ url: `https://x.com/zibao_app/status/${id}`, author: 'zibao_app', id, text, timestamp, counts: { reply: null, retweet: null, like: null, views: null }, images: 0, repost: false, afterDiscover: false });
const post = { id: 'p1', text: 'Fresh post text', media_ids: [] } as never;
function build() {
  const loc = (sel: string): Record<string, unknown> => ({
    // The editor renders after the dialog: it counts as absent until something waits for it.
    first: () => loc(sel), waitFor: async () => { if (sel.includes('tweetTextarea_0')) fake.editorRendered = true; },
    count: async () => sel.includes('tweetTextarea_0') && !fake.editorRendered ? 0 : 1, fill: async () => {}, isEnabled: async () => true,
    innerText: () => fake.innerText(),
    getAttribute: async (name: string) => sel.includes('AppTabBar_Profile_Link') ? '/zibao_app' : name === 'aria-disabled' ? fake.ariaDisabled() : null,
    click: async () => { fake.order.push('click'); await fake.click(); },
    locator: (s: string) => loc(s),
  });
  return { goto: async () => {}, url: () => 'https://x.com/zibao_app', locator: (s: string) => loc(s), getByRole: () => loc('dialog'), evaluate: async () => fake.cards(), waitForFunction: async () => {} };
}
const run = (beforeSend: (b: string[], s: string) => Promise<void>) => runWithAccount(account, () => publishOnX(post, beforeSend));
beforeEach(() => {
  vi.resetAllMocks(); fake.order = []; fake.editorRendered = false; fake.page = build();
  fake.one.mockResolvedValue({ found: 1 }); fake.innerText.mockResolvedValue('Fresh post text'); fake.ariaDisabled.mockResolvedValue(null);
});
describe('publishOnX', () => {
  it('publishes once and confirms by exact text', async () => {
    const old = raw('1', 'Old post', '2026-12-01T10:00:00.000Z');
    let clicked = false;
    fake.click.mockImplementation(async () => { clicked = true; });
    fake.cards.mockImplementation(() => clicked ? [old, raw('2', 'Fresh post text', new Date(Date.now() + 1000).toISOString())] : [old]);
    const beforeSend = vi.fn(async () => { fake.order.push('beforeSend'); });
    const result = await run(beforeSend);
    expect(result.url).toBe('https://x.com/zibao_app/status/2');
    expect(beforeSend).toHaveBeenCalledOnce();
    expect(fake.click).toHaveBeenCalledOnce();
    expect(fake.order).toEqual(['beforeSend', 'click']);
  });
  it('stops before sending when the typed text differs', async () => {
    fake.cards.mockReturnValue([raw('1', 'Old post', '2026-12-01T10:00:00.000Z')]);
    fake.innerText.mockResolvedValue('Something else');
    const beforeSend = vi.fn();
    await expect(run(beforeSend)).rejects.toThrow();
    expect(beforeSend).not.toHaveBeenCalled(); expect(fake.click).not.toHaveBeenCalled();
  });
  it('waits for the editor to render before counting its fields', async () => {
    fake.cards.mockReturnValue([raw('1', 'Old post', '2026-12-01T10:00:00.000Z')]);
    fake.innerText.mockResolvedValue('Something else');
    await expect(run(vi.fn())).rejects.toThrow('Текст в браузере X не совпадает с постом');
    expect(fake.click).not.toHaveBeenCalled();
  });
  it('stops before sending when the button is disabled', async () => {
    fake.cards.mockReturnValue([raw('1', 'Old post', '2026-12-01T10:00:00.000Z')]);
    fake.ariaDisabled.mockResolvedValue('true');
    const beforeSend = vi.fn();
    await expect(run(beforeSend)).rejects.toThrow();
    expect(beforeSend).not.toHaveBeenCalled(); expect(fake.click).not.toHaveBeenCalled();
  });
});
