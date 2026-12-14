import { z } from 'zod';
import { sql, rows, transaction } from '../db.js';
import { lockKey, currentAccount } from '../account.js';
import { generate } from '../providers/deepseek.js';
import { settings, event } from './state.js';
import { safeMessage } from '../errors.js';
import { today } from '../domain/schedule.js';
import { checkText } from '../domain/editorial.js';
import { pack } from '../packs/index.js';
export { LAYOUT_INSTRUCTION } from '../packs/mimiao-text.js';
import { autoParagraphs, decorFree, postLayoutErrors } from '../domain/thread-layout.js';
import type { Settings } from '../../shared/types.js';

const layoutSchema = z.object({ text: z.string().min(1).max(4000) });

/** Reasons a laid-out version may not replace `original`; empty means it may. */
export function layoutChangeErrors(original: string, laidOut: string, s: Pick<Settings, 'forbidden'>): string[] {
  const errors: string[] = [];
  if (decorFree(laidOut) !== decorFree(original)) errors.push('Изменены слова или знаки');
  errors.push(...postLayoutErrors(laidOut, pack().layout), ...pack().postTextErrors(laidOut), ...checkText(laidOut, s));
  return errors;
}

type LayoutPost = { id: string; text: string; revision: number; status: string };

/** Fixes the layout of generated draft/scheduled root posts of `day` that break the pack's layout rules (paragraphs; emoji only for an expressive pack), never changing their words. */
export async function refreshPostLayout(day = today()): Promise<{ day: string; updated: number; skipped: number }> {
  const layout = pack().layout;
  const s = await settings();
  const posts = await rows<LayoutPost>(sql`SELECT id::text AS id,text,revision,status FROM posts WHERE root_id IS NULL AND generated AND status IN ('draft','scheduled') AND COALESCE((scheduled_at AT TIME ZONE 'Europe/Kyiv')::date,plan_day)=${day}::date AND (scheduled_at IS NULL OR scheduled_at>now()+interval '5 minutes') ORDER BY scheduled_at NULLS LAST,id`);
  let updated = 0, skipped = 0;
  for (const post of posts) {
    if (!postLayoutErrors(post.text, layout).length) continue;
    let text: string;
    try {
      text = autoParagraphs((await generate('post-layout', pack().instructions.layout(currentAccount().platform), { text: post.text }, layoutSchema)).text, layout.paragraphMax);
    } catch (error) {
      skipped++;
      await event('layout', 'warning', `Оформление поста не обновлено: ${safeMessage(error)}`, { postId: post.id });
      continue;
    }
    const errors = layoutChangeErrors(post.text, text, s);
    if (errors.length) {
      skipped++;
      await event('layout', 'warning', `Оформление поста не обновлено: ${errors.join('; ')}`, { postId: post.id });
      continue;
    }
    const saved = await transaction(async tx => {
      await tx(sql`SELECT pg_advisory_xact_lock(${lockKey(7319402)}::bigint)`);
      const [current] = await tx(sql`SELECT * FROM posts WHERE id=${post.id}::uuid AND revision=${post.revision} AND status=${post.status} FOR UPDATE`);
      if (!current) return false;
      await tx(sql`INSERT INTO revisions(post_id,revision,snapshot,reason) VALUES(${post.id}::uuid,${current.revision},${JSON.stringify(current)}::jsonb,${layout.emoji === 'quiet' ? 'Оформление: абзацы' : 'Оформление: абзацы и эмодзи'}) ON CONFLICT(post_id,revision) DO NOTHING`);
      await tx(sql`UPDATE posts SET text=${text},revision=revision+1,updated_at=now() WHERE id=${post.id}::uuid`);
      return true;
    });
    if (saved) updated++; else skipped++;
  }
  await event('layout', 'success', `Оформление постов на ${day}: обновлено ${updated}, пропущено ${skipped}`, { day, updated, skipped });
  return { day, updated, skipped };
}
