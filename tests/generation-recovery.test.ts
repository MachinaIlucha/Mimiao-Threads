import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { rows, one } from '../server/db.js';
import { generate } from '../server/providers/deepseek.js';
import { prepareDay } from '../server/services/generation.js';
import { writeDayPlan, editableDayPosts, occupiedDayTimes } from '../server/services/plan-write.js';
import { settings, event } from '../server/services/state.js';
import { defaults } from '../server/defaults.js';
import { FORMAT_CATEGORY, formatMix } from '../shared/formats.js';
import { MIMIAO_UK_FORMAT_SEQUENCE } from '../server/packs/mimiao-uk.js';
import { textFor, briefSpec } from './helpers/brief-text';

vi.mock('../server/db.js', async () => ({ sql: (await import('drizzle-orm')).sql, rows: vi.fn(), one: vi.fn() }));
vi.mock('../server/providers/deepseek.js', () => ({ generate: vi.fn() }));
vi.mock('../server/services/state.js', async () => ({
  settings: vi.fn(async () => (await import('../server/defaults.js')).defaults), event: vi.fn(), heartbeat: vi.fn(),
}));
vi.mock('../server/services/plan-write.js', () => ({
  assertDayResolved: vi.fn(), editableDayPosts: vi.fn(async () => []), writeDayPlan: vi.fn(), occupiedDayTimes: vi.fn(async () => []),
}));

const dialect = new PgDialect();
const sourceId = '11111111-1111-4111-8111-111111111111';
let call = 0, existing = 0, evidence: any[] = [], blocked = new Set<number>();
const writer = (input: any) => { const k = call++; const spec = briefSpec(input); return { variants: [{ text: textFor(spec, k, 'A') }, { text: textFor(spec, k, 'B') }], topic: `Тема ${k}`, reason: 'Причина' }; };
const editor = (input: any) => ({ items: input.items.map((item: any) => ({ index: item.index, pick: 'A', blocking: blocked.has(item.index) ? [{ variant: 'A', issue: 'Повтор' }, { variant: 'B', issue: 'Повтор' }] : [], weak: false, note: 'ok' })) });
const sqlOf = (query: any) => dialect.sqlToQuery(query);
const candidates = (index: number) => vi.mocked(writeDayPlan).mock.calls[index][1] as any[];
const writerCalls = () => vi.mocked(generate).mock.calls.filter(([kind]) => kind === 'post-writer');

beforeEach(() => {
  vi.clearAllMocks();
  call = 0; existing = 0; evidence = []; blocked = new Set();
  vi.mocked(settings).mockResolvedValue({ ...defaults });
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-31T12:00:00Z'));
  vi.mocked(rows).mockImplementation(async query => sqlOf(query).sql.includes('FROM growth_sources') ? evidence as any : []);
  vi.mocked(one).mockImplementation(async query => {
    const text = sqlOf(query).sql;
    if (text.includes('INSERT INTO daily_plans')) return { day: '2026-10-31', attempts: 1 } as any;
    if (text.includes('SELECT count(*)::int AS count FROM posts')) return { count: existing } as any;
    return undefined;
  });
  vi.mocked(generate).mockImplementation(async (kind, _instruction, input: any) => (kind === 'post-review' ? editor(input) : writer(input)) as any);
});
afterEach(() => vi.useRealTimers());

it('keeps automatic weekend preparation off but lets an explicit request produce a draft', async () => {
  vi.mocked(settings).mockResolvedValue({ ...defaults, dailyCount: 1, weeklyCount: 5 });
  expect(await prepareDay('2026-10-31')).toMatchObject({ count: 0, skipped: true });
  expect(generate).not.toHaveBeenCalled();
  expect(await prepareDay('2026-10-31', { manual: true })).toMatchObject({ count: 1 });
  expect(writeDayPlan).toHaveBeenCalledOnce();
  const claim = vi.mocked(one).mock.calls.map(([query]) => sqlOf(query)).filter(q => q.sql.includes('INSERT INTO daily_plans') && q.sql.includes('daily_plans.count=0'))[0];
  expect(claim.sql).toContain('daily_plans.count=0');
  expect(claim.params).toContain(true);
});

it('prepares seven posts on both Sunday and Monday with the permanent settings', async () => {
  for (const day of ['2026-11-01', '2026-11-02']) expect(await prepareDay(day)).toMatchObject({ day, count: 7 });
  expect(writeDayPlan).toHaveBeenCalledTimes(2);
  for (const index of [0, 1]) {
    const posts = candidates(index);
    expect(posts).toHaveLength(7);
    expect(posts.map(p => p.format).sort()).toEqual([...formatMix(7, MIMIAO_UK_FORMAT_SEQUENCE)].sort());
    for (let i = 1; i < posts.length; i++) expect(posts[i].format).not.toBe(posts[i - 1].format);
    for (const post of posts) expect(post.category).toBe(FORMAT_CATEGORY[post.format as keyof typeof FORMAT_CATEGORY]);
    expect(new Set(posts.map(p => p.theme)).size).toBe(7);
    const args = vi.mocked(writeDayPlan).mock.calls[index];
    expect(args[7]).toBe(90);
    expect(args[8]).toBe(1);
  }
});

it('subtracts posts already scheduled for the day', async () => {
  existing = 4;
  expect(await prepareDay('2026-11-02')).toMatchObject({ count: 3 });
  expect(candidates(0)).toHaveLength(3);
});

it('skips a full day automatically and refuses a manual request', async () => {
  existing = 7;
  expect(await prepareDay('2026-11-02')).toMatchObject({ count: 0, skipped: true });
  expect(generate).not.toHaveBeenCalled();
  expect(writeDayPlan).not.toHaveBeenCalled();
  await expect(prepareDay('2026-11-02', { manual: true })).rejects.toMatchObject({ statusCode: 409 });
});

it('falls back to sixty minutes when ninety does not fit today', async () => {
  vi.setSystemTime(new Date('2026-11-02T19:00:00Z'));
  vi.mocked(settings).mockResolvedValue({ ...defaults });
  expect(await prepareDay('2026-11-02', { manual: true })).toMatchObject({ count: 3 });
  expect(vi.mocked(writeDayPlan).mock.calls[0][7]).toBe(60);
  expect(candidates(0)).toHaveLength(3);
});

it('saves a partial plan with a warning when at least half is ready', async () => {
  vi.mocked(settings).mockResolvedValue({ ...defaults, dailyCount: 4 });
  blocked = new Set([3]);
  expect(await prepareDay('2026-11-02')).toMatchObject({ count: 3, requested: 4, partial: true });
  expect(event).toHaveBeenCalledWith('generation', 'warning', expect.stringContaining('3 из 4'), expect.anything());
});

it('fails instead of saving less than half', async () => {
  vi.mocked(settings).mockResolvedValue({ ...defaults, dailyCount: 4 });
  blocked = new Set([1, 2, 3]);
  await expect(prepareDay('2026-11-02')).rejects.toMatchObject({ code: 'GENERATION_INVALID' });
  expect(writeDayPlan).not.toHaveBeenCalled();
  expect(vi.mocked(rows).mock.calls.map(([query]) => sqlOf(query)).some(q => q.sql.includes("status='failed'") && q.params.includes(1))).toBe(true);
});

it('saves a partial regeneration that keeps at least as many posts as it replaces', async () => {
  vi.mocked(settings).mockResolvedValue({ ...defaults, dailyCount: 4 });
  const old = [{ id: 'p1', text: 'Старий пост', status: 'draft' }];
  vi.mocked(editableDayPosts).mockResolvedValueOnce(old);
  blocked = new Set([3]);
  expect(await prepareDay('2026-11-02', { regenerate: true, manual: true })).toMatchObject({ count: 3, requested: 4, partial: true });
  expect(writeDayPlan).toHaveBeenCalledOnce();
  expect(vi.mocked(writeDayPlan).mock.calls[0][4]).toEqual(old);
  expect(vi.mocked(writeDayPlan).mock.calls[0][5]).toBe(true);
  expect(occupiedDayTimes).toHaveBeenCalledWith(rows, '2026-11-02', ['p1']);
});

it('never shrinks a day when regenerating', async () => {
  vi.mocked(settings).mockResolvedValue({ ...defaults, dailyCount: 4 });
  vi.mocked(editableDayPosts).mockResolvedValueOnce(['p1', 'p2', 'p3', 'p4'].map(id => ({ id, text: 'Старий пост', status: 'scheduled' })));
  blocked = new Set([3]);
  await expect(prepareDay('2026-11-02', { regenerate: true, manual: true })).rejects.toMatchObject({ code: 'GENERATION_INVALID' });
  expect(writeDayPlan).not.toHaveBeenCalled();
});

it('touches the claimed plan after every writer call', async () => {
  vi.mocked(settings).mockResolvedValue({ ...defaults, dailyCount: 3 });
  await prepareDay('2026-11-02');
  const touches = vi.mocked(rows).mock.calls.map(([query]) => sqlOf(query)).filter(q => q.sql.includes('UPDATE daily_plans SET updated_at=now()'));
  expect(touches.length).toBe(writerCalls().length);
  expect(touches.length).toBeGreaterThan(0);
  for (const touch of touches) expect(touch.params).toContain(1);
});

it('gives the confirmed source to the product brief', async () => {
  vi.mocked(settings).mockResolvedValue({ ...defaults, dailyCount: 4 });
  evidence = [{ id: sourceId, title: 'Нотатка', text: 'Підтверджений матеріал', url: null, kind: 'public', hypothesis: 'transition', confirmed: true, permission: false }];
  await prepareDay('2026-11-02');
  const posts = candidates(0);
  expect(posts).toHaveLength(4);
  const products = posts.filter(p => p.format === 'product');
  expect(products[0]).toMatchObject({ evidenceId: sourceId, hypothesis: 'transition' });
  for (const post of posts.filter(p => p !== products[0])) expect(post.evidenceId).toBeNull();
  expect(posts.some(p => p.format === 'product')).toBe(true);
});

it('rejects compact spacing for automatic or future generation', async () => {
  await expect(prepareDay('2026-10-31', { minIntervalMinutes: 60 })).rejects.toMatchObject({ statusCode: 400 });
  await expect(prepareDay('2026-11-01', { manual: true, minIntervalMinutes: 60 })).rejects.toMatchObject({ statusCode: 400 });
  expect(generate).not.toHaveBeenCalled();
});
