import { beforeAll, beforeEach, afterAll, describe, it, expect, vi } from 'vitest';
import { DateTime } from 'luxon';
vi.mock('../server/providers/deepseek', () => ({ generate: vi.fn(), search: vi.fn() }));
import { pool } from '../server/db';
import { migrate } from '../server/migrate';
import { config } from '../server/config';
import { generate } from '../server/providers/deepseek';
import { refreshPostLayout } from '../server/services/post-layout';

beforeAll(async () => { expect(new URL(config.databaseUrl).pathname).toBe('/studio_test'); await migrate(); });
beforeEach(async () => { vi.clearAllMocks(); await pool.query('TRUNCATE posts,revisions,operations CASCADE'); });
afterAll(async () => { await pool.end(); });

const DAY = DateTime.now().setZone('Europe/Kyiv').plus({ days: 1 }).toISODate()!;
const original = 'Мама семикласника пише о 23:10 і просить перенести англійську на понеділок. Ви відповідаєте зранку, а вона вже домовилась з іншим репетитором. Чи пишете ви години відповіді у профілі?';
const laidOut = 'Мама семикласника пише о 23:10 і просить перенести англійську на понеділок. Ви відповідаєте зранку, а вона вже домовилась з іншим репетитором. 😅\n\nЧи пишете ви години відповіді у профілі? 🕙';
const insert = async (text: string, status: string, generated: boolean) => (await pool.query(`INSERT INTO posts(text,status,scheduled_at,published_at,generated) VALUES($1,$2,now()+interval '1 day',CASE WHEN $2='published' THEN now() ELSE NULL END,$3) RETURNING id::text AS id, revision`, [text, status, generated])).rows[0] as { id: string; revision: number };
const post = async (id: string) => (await pool.query('SELECT text,revision FROM posts WHERE id=$1', [id])).rows[0];

describe('refreshPostLayout', () => {
  it('adds emoji and paragraphs as a new revision', async () => {
    const p = await insert(original, 'scheduled', true);
    vi.mocked(generate).mockResolvedValue({ text: laidOut } as any);
    expect(await refreshPostLayout(DAY)).toEqual({ day: DAY, updated: 1, skipped: 0 });
    const row = await post(p.id);
    expect(row.text).toBe(laidOut);
    expect(row.revision).toBe(p.revision + 1);
    const revs = (await pool.query(`SELECT reason, (snapshot->>'text') AS text FROM revisions WHERE post_id=$1`, [p.id])).rows;
    expect(revs).toEqual([{ reason: 'Оформление: абзацы и эмодзи', text: original }]);
    expect(generate).toHaveBeenCalledTimes(1);
    const call = vi.mocked(generate).mock.calls[0];
    expect(call[0]).toBe('post-layout');
    expect(call[2]).toEqual({ text: original });
  });
  it('leaves a post untouched when a word changes', async () => {
    const p = await insert(original, 'scheduled', true);
    vi.mocked(generate).mockResolvedValue({ text: laidOut.replace('зранку', 'вранці') } as any);
    expect(await refreshPostLayout(DAY)).toMatchObject({ updated: 0, skipped: 1 });
    expect(await post(p.id)).toEqual({ text: original, revision: p.revision });
    expect((await pool.query(`SELECT count(*)::int AS n FROM operations WHERE kind='layout' AND status='warning'`)).rows[0].n).toBe(1);
  });
  it('skips posts that already have emoji and paragraphs', async () => {
    await insert(laidOut, 'scheduled', true);
    expect(await refreshPostLayout(DAY)).toMatchObject({ updated: 0, skipped: 0 });
    expect(generate).not.toHaveBeenCalled();
  });
  it('never touches manual or published posts', async () => {
    await insert(original, 'scheduled', false);
    await insert(original, 'published', true);
    expect(await refreshPostLayout(DAY)).toMatchObject({ updated: 0, skipped: 0 });
    expect(generate).not.toHaveBeenCalled();
  });
  it('continues after a DeepSeek failure', async () => {
    await insert(original, 'scheduled', true);
    await insert(original, 'scheduled', true);
    vi.mocked(generate).mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({ text: laidOut } as any);
    expect(await refreshPostLayout(DAY)).toMatchObject({ updated: 1, skipped: 1 });
  });
});
