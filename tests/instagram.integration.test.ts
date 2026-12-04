import { beforeAll, beforeEach, afterEach, afterAll, describe, it, expect, vi } from 'vitest';
vi.mock('../server/providers/threads', () => ({ connection: vi.fn(async () => ({ username: 'mimiao.crm' })), threads: vi.fn(), paged: vi.fn(async () => []), mediaFields: 'id,text', refreshToken: vi.fn() }));
vi.mock('../server/providers/deepseek', () => ({ generate: vi.fn(), search: vi.fn(async () => []) }));
import { pool, sql, rows, one } from '../server/db';
import { migrate } from '../server/migrate';
import { defaults } from '../server/defaults';
import { createApp } from '../server/app';
import { config } from '../server/config';
import { generate } from '../server/providers/deepseek';
import { prepareInstagramBriefs } from '../server/services/instagram';
import type { InstagramBrief } from '../shared/instagram';
let app: Awaited<ReturnType<typeof createApp>>;
const caption = 'Коли батьки просять знижку, важко не поступитися. Ми зібрали кілька думок власників шкіл про те, як тримати ціну й не втрачати довіру. Розкажіть, як вирішуєте це ви: тримаєте ціну чи даєте знижку? Нам цікаво почути різні історії. #crmдляшколи #приватнашкола';
const valid = (): InstagramBrief => ({
  type: 'mini-carousel',
  rubric: 'Розмова з власниками',
  slides: [
    { headline: 'Батьки просять [[знижку]]', body: 'Що робити, коли родина просить менше платити.', visual: 'Власниця школи говорить з батьками' },
    { headline: 'Ціна це [[повага]] до вчителів', body: 'Знижка для одних означає менше для всіх.', visual: 'Вчителька за столом' },
    { headline: 'Є [[розстрочка]] замість знижки', body: 'Розділіть оплату на частини.', visual: 'Мімі біла кішка біля ноутбука' },
    { headline: 'А як [[вирішуєте]] ви?', body: 'Розкажіть у коментарях.', visual: 'Людина пише відповідь' },
  ],
  caption,
  stories: [
    { headline: 'Просять [[знижку]]', body: 'Що б ви зробили?', sticker: 'none', options: [] },
    { headline: 'Що [[обираєте]]', body: 'Проголосуйте.', sticker: 'poll', options: ['Тримаю ціну', 'Даю знижку'] },
  ],
  alt: ['Слайд 1', 'Слайд 2', 'Слайд 3', 'Слайд 4'],
  facts: [],
});
const invalid = (): InstagramBrief => ({ ...valid(), slides: valid().slides.map((s, i) => i ? s : { ...s, headline: 'Батьки часто просять у школи знижку на навчання' }) });
async function measured(text: string, views: number, hoursAgo = 48) {
  const post = (await one(sql`INSERT INTO posts(text,status,published_at,format,permalink) VALUES(${text},'published',now()-interval '2 days','story',${'https://www.threads.com/@mimiao.crm/post/' + encodeURIComponent(text)}) RETURNING id`))!;
  await rows(sql`INSERT INTO metrics(post_id,checkpoint,source,age_hours,views,likes,replies) VALUES(${post.id}::uuid,'current','browser',${hoursAgo},${views},5,2)`);
  return post.id as string;
}
const originalKey = config.deepseekKey;
beforeAll(async () => { expect(new URL(config.databaseUrl).pathname).toBe('/studio_test'); await migrate(); app = await createApp(); await app.ready(); });
beforeEach(async () => {
  vi.clearAllMocks();
  await pool.query('TRUNCATE instagram_briefs,posts,metrics,replies,operations CASCADE');
  await rows(sql`UPDATE settings SET value=${JSON.stringify(defaults)}::jsonb WHERE id=1`);
  config.deepseekKey = 'integration-only';
  vi.mocked(generate).mockResolvedValue(valid() as never);
});
afterEach(() => { config.deepseekKey = originalKey; });
afterAll(async () => { await app.close(); await pool.end(); });
let loginIp = 200;
async function login() { const r = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: `127.0.0.${++loginIp}`, headers: { origin: config.publicUrl }, payload: { password: 'integration-password' } }); expect(r.statusCode).toBe(200); return { cookie: r.headers['set-cookie']!.toString().split(';')[0], origin: config.publicUrl, 'x-csrf-token': r.json().csrf }; }
describe('Instagram briefs from the best Threads posts', () => {
  it('briefs the three most viewed posts without a brief', async () => {
    await measured('Пост 50', 50);
    const p300 = await measured('Пост 300', 300);
    const p200 = await measured('Пост 200', 200);
    const p100 = await measured('Пост 100', 100);
    const done = await measured('Пост 999', 999);
    await rows(sql`INSERT INTO instagram_briefs(post_id,content) VALUES(${done}::uuid,${JSON.stringify(valid())}::jsonb)`);
    await expect(prepareInstagramBriefs()).resolves.toEqual({ created: 3, skipped: 0 });
    const briefed = await rows<{ post_id: string }>(sql`SELECT post_id FROM instagram_briefs WHERE post_id<>${done}::uuid`);
    expect(briefed.map(b => b.post_id).sort()).toEqual([p300, p200, p100].sort());
    expect(generate).toHaveBeenCalledTimes(3);
    for (const call of vi.mocked(generate).mock.calls) expect(call[0]).toBe('instagram-brief');
  });
  it('passes comment texts without author names', async () => {
    const top = await measured('Топ пост', 300);
    await rows(sql`INSERT INTO replies(post_id,provider_id,username,text,kind,created_at) VALUES(${top}::uuid,'comment:1','tutor.one','Я тримаю ціну','incoming',now())`);
    await prepareInstagramBriefs(1);
    const input = vi.mocked(generate).mock.calls[0]![2] as { comments: string[] };
    expect(input.comments).toEqual(['Я тримаю ціну']);
    expect(JSON.stringify(input)).not.toContain('tutor.one');
  });
  it('retries once with validation errors and skips after a second failure', async () => {
    await measured('Один пост', 300);
    vi.mocked(generate).mockResolvedValueOnce(invalid() as never).mockResolvedValueOnce(valid() as never);
    await expect(prepareInstagramBriefs(1)).resolves.toEqual({ created: 1, skipped: 0 });
    const retry = vi.mocked(generate).mock.calls[1]![2] as { validationErrors: string[] };
    expect(retry.validationErrors.length).toBeGreaterThan(0);
    await pool.query('TRUNCATE instagram_briefs,operations CASCADE');
    vi.mocked(generate).mockReset();
    vi.mocked(generate).mockResolvedValue(invalid() as never);
    await expect(prepareInstagramBriefs(1)).resolves.toEqual({ created: 0, skipped: 1 });
    expect(await rows(sql`SELECT id FROM instagram_briefs`)).toHaveLength(0);
    expect(await rows(sql`SELECT id FROM operations WHERE kind='instagram' AND status='warning'`)).toHaveLength(1);
  });
  it('ignores fresh posts without day-old measurements', async () => {
    await measured('Свіжий пост', 500, 10);
    await expect(prepareInstagramBriefs()).resolves.toEqual({ created: 0, skipped: 0 });
    expect(generate).not.toHaveBeenCalled();
  });
  it('lists briefs and lets the owner mark or hide them', async () => {
    const headers = await login();
    const post = await measured('Пост для списку', 300);
    const brief = (await one(sql`INSERT INTO instagram_briefs(post_id,content) VALUES(${post}::uuid,${JSON.stringify(valid())}::jsonb) RETURNING id`))!;
    const list = await app.inject({ method: 'GET', url: '/api/instagram', headers });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual([expect.objectContaining({ id: brief.id, text: 'Пост для списку', views: 300, status: 'new' })]);
    const used = await app.inject({ method: 'PATCH', url: `/api/instagram/${brief.id}`, headers, payload: { status: 'used' } });
    expect(used.statusCode).toBe(200);
    expect(used.json().status).toBe('used');
    const hidden = await app.inject({ method: 'PATCH', url: `/api/instagram/${brief.id}`, headers, payload: { status: 'dismissed' } });
    expect(hidden.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/instagram', headers })).json()).toEqual([]);
    const missing = await app.inject({ method: 'PATCH', url: '/api/instagram/00000000-0000-4000-8000-000000000000', headers, payload: { status: 'used' } });
    expect(missing.statusCode).toBe(404);
  });
});
