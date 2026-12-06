import { DateTime } from 'luxon';
import { sql, rows } from '../db.js';
import { FORMATS, adjustedSequence, type Format } from '../../shared/formats.js';
import { pack } from '../packs/index.js';
import { median } from '../domain/editorial.js';
import { ZONE } from '../domain/schedule.js';
export interface MeasuredPost { format: string; theme: string | null; text: string; published_at: string; views: number; replies: number | null }
export interface FormatStat { format: Format; posts: number; medianViews: number | null; medianReplies: number | null; score: number | null }
export interface MeasuredExample { text: string; theme: string | null; views: number }
export const PERFORMANCE_DAYS = 28;
/** Measured posts a format needs before its own best posts replace the seed examples. */
export const EXAMPLE_MIN_POSTS = 10;
function band(at: string): number {
  const iso = DateTime.fromISO(at, { setZone: true });
  const hour = (iso.isValid ? iso : DateTime.fromSQL(at, { setZone: true })).setZone(ZONE).hour;
  return hour < 12 ? 0 : hour < 17 ? 1 : hour < 20 ? 2 : 3;
}
/** Per-format medians; score is the median of each post's views divided by the median views of its time band. */
export function formatStats(posts: readonly MeasuredPost[]): FormatStat[] {
  const bands = new Map<number, number[]>();
  for (const post of posts) { const b = band(post.published_at); bands.set(b, [...(bands.get(b) ?? []), post.views]); }
  const bandMedian = new Map([...bands].map(([b, views]) => [b, median(views)]));
  return FORMATS.map(format => {
    const own = posts.filter(post => post.format === format);
    const ratios = own.map(post => { const m = bandMedian.get(band(post.published_at)); return m && m > 0 ? post.views / m : null; }).filter((r): r is number => r !== null);
    const replies = own.map(post => post.replies).filter((r): r is number => r !== null);
    return { format, posts: own.length, medianViews: median(own.map(post => post.views)), medianReplies: median(replies), score: ratios.length ? median(ratios) : null };
  });
}
/** Up to three best posts per non-product format that has at least EXAMPLE_MIN_POSTS measured posts. */
export function bestExamples(posts: readonly MeasuredPost[]): Partial<Record<Format, MeasuredExample[]>> {
  const result: Partial<Record<Format, MeasuredExample[]>> = {};
  for (const format of FORMATS) {
    if (format === 'product') continue;
    const own = posts.filter(post => post.format === format).sort((a, b) => b.views - a.views);
    if (own.length >= EXAMPLE_MIN_POSTS) result[format] = own.slice(0, 3).map(post => ({ text: post.text, theme: post.theme, views: post.views }));
  }
  return result;
}
/** Published root posts with a format and a browser measurement taken at least 24 hours after publication, most viewed first. */
export async function measuredPosts(days = PERFORMANCE_DAYS): Promise<MeasuredPost[]> {
  return rows<MeasuredPost>(sql`SELECT p.format,p.theme,p.text,p.published_at,m.views,m.replies FROM posts p JOIN metrics m ON m.post_id=p.id AND m.source='browser' AND m.checkpoint='current'
   WHERE p.format IS NOT NULL AND p.root_id IS NULL AND p.status='published' AND m.views IS NOT NULL AND m.age_hours>=24 AND p.published_at>now()-make_interval(days=>${days}) ORDER BY m.views DESC`);
}
export async function formatPerformance(days = PERFORMANCE_DAYS): Promise<FormatStat[]> { return formatStats(await measuredPosts(days)); }
/** The daily format mix adjusted by measured performance; the base mix on any error. */
export async function formatSequence(): Promise<Format[]> {
  try { return adjustedSequence(await formatPerformance(), pack().formatSequence); } catch { return [...pack().formatSequence]; }
}
