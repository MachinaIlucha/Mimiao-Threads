import { z } from 'zod';
import { DateTime } from 'luxon';
import { sql, rows } from '../db.js';
import { generate } from '../providers/deepseek.js';
import { AppError, safeMessage } from '../errors.js';
import type { Settings } from '../../shared/types.js';
import { FORMAT_CATEGORY, type Format } from '../../shared/formats.js';
import { withNextAngle, type Brief, type ThemeUse } from '../domain/briefs.js';
import { firstSentence } from '../domain/patterns.js';
import { checkText, similarity } from '../domain/editorial.js';
import { autoParagraphs, postLayoutErrors } from '../domain/thread-layout.js';
import { pack } from '../packs/index.js';
import { currentAccount } from '../account.js';
import { formatLimitsFor, postLength } from '../../shared/text-length.js';
import { examplesFor } from '../domain/examples.js';
import { ZONE } from '../domain/schedule.js';
import { bestExamples, measuredPosts } from './performance.js';
export { WRITER_INSTRUCTION, REVIEW_INSTRUCTION } from '../packs/mimiao-text.js';

export interface HistoryPost { id: string; text: string; theme: string | null; angle: string | null; format: string | null; status: string; at: string }
export interface EvidenceRecord { id: string; title: string; text: string; url: string | null; kind: string; hypothesis: 'transition' | 'accounting' | null; confirmed: boolean; permission: boolean }
export interface WriterContext {
  day: string;
  settings: Settings;
  /** Recent root posts, newest first. */
  history: readonly HistoryPost[];
  /** Confirmed sources, least recently used first. */
  evidence: readonly EvidenceRecord[];
  examples?: Partial<Record<Format, readonly { text: string; theme: string | null }[]>>;
  /** Epoch milliseconds after which no new writer call starts. */
  deadline: number;
  onProgress?: () => Promise<void>;
}
export interface WrittenPost { brief: Brief; text: string; alternative: string; topic: string; reason: string; evidenceId: string | null; hypothesis: 'transition' | 'accounting' | null; sourceUrls: string[] }
export interface WriteResult { posts: WrittenPost[]; failures: string[] }

export const WRITER_CONCURRENCY = 3;
export const PROVIDER_FAILURE_LIMIT = 3;
/** Owner rule in the stored voice: at most two direct commercial invitations a week. */
export const WEEKLY_INVITATION_LIMIT = 2;
const SAME_THEME_LIMIT = 6, RECENT_OPENINGS = 20, REVIEW_RECENT = 40, CHECK_HISTORY = 200;



const writerSchema = z.object({ variants: z.array(z.object({ text: z.string().min(1).max(600) })).length(2), topic: z.string().max(200), reason: z.string().max(1500) });
const reviewSchema = z.object({ items: z.array(z.object({ index: z.number().int().min(0), pick: z.enum(['A', 'B']), blocking: z.array(z.object({ variant: z.enum(['A', 'B']), issue: z.string().max(500) })).max(4), weak: z.boolean(), note: z.string().max(300) })).max(20) });
type ReviewItem = z.infer<typeof reviewSchema>['items'][number];
interface Variant { id: 'A' | 'B'; text: string }
interface Draft { brief: Brief; topic: string; reason: string; variants: Variant[] }
interface Chosen { brief: Brief; topic: string; reason: string; text: string; alternative: string; weak: boolean }

/** Kyiv calendar day of an ISO or SQL timestamp, or '' when unparseable. */
export function kyivDayOf(at: string): string {
  const iso = DateTime.fromISO(at, { setZone: true });
  const value = iso.isValid ? iso : DateTime.fromSQL(at, { setZone: true });
  return value.isValid ? value.setZone(ZONE).toISODate()! : '';
}

export async function loadWriterData(): Promise<{ history: HistoryPost[]; evidence: EvidenceRecord[]; examples: NonNullable<WriterContext['examples']> }> {
  const history = await rows<HistoryPost>(sql`SELECT id::text AS id,text,theme,angle,format,status,COALESCE(published_at,scheduled_at,created_at) AS at FROM posts WHERE root_id IS NULL AND status IN ('draft','scheduled','publishing','published','unknown') AND text<>'' AND created_at>now()-interval '120 days' ORDER BY COALESCE(published_at,scheduled_at,created_at) DESC LIMIT 400`);
  const evidence = pack().usesGrowthSources ? await rows<EvidenceRecord>(sql`SELECT s.id::text AS id,s.title,s.text,s.url,s.kind,s.hypothesis,s.confirmed,s.permission FROM growth_sources s LEFT JOIN LATERAL (
   SELECT max(COALESCE(p.published_at,p.scheduled_at,p.created_at)) AS last_used FROM posts p WHERE p.evidence_id=s.id
    AND p.status IN ('draft','scheduled','published','publishing','unknown','blocked','missed')
  ) usage ON true WHERE s.confirmed AND (s.kind<>'customer' OR s.permission)
   ORDER BY usage.last_used ASC NULLS FIRST,s.created_at DESC,s.id LIMIT 20`) : [];
  let examples: NonNullable<WriterContext['examples']>;
  try { examples = bestExamples(await measuredPosts()); } catch { examples = {}; }
  return { history, evidence, examples };
}

/** Theme use of earlier posts; posts written before themes existed are recognised by their text. */
export function themeUsage(history: readonly HistoryPost[]): ThemeUse[] {
  const usage: ThemeUse[] = [];
  for (const post of history) {
    const theme = post.theme ?? pack().legacyThemeOf(post.text);
    if (theme) usage.push({ theme, angle: post.theme ? post.angle : null, at: post.at });
  }
  return usage;
}

/** Posts on the given Kyiv day, oldest first, without the excluded ids. */
export function dayPostsFor(history: readonly HistoryPost[], day: string, excludeIds: readonly string[] = []): HistoryPost[] {
  const excluded = new Set(excludeIds.map(String));
  return history.filter(post => !excluded.has(String(post.id)) && kyivDayOf(post.at) === day)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** The shape writeDayPlan stores. */
export function toCandidate(post: WrittenPost) {
  return { evidenceId: post.evidenceId, hypothesis: post.hypothesis, text: post.text, alternative: post.alternative, category: FORMAT_CATEGORY[post.brief.format], sourceUrls: post.sourceUrls, topic: post.topic, reason: post.reason, trendId: null, format: post.brief.format, theme: post.brief.theme, angle: post.brief.angle };
}

/** Runs tasks with at most `limit` in flight; items after `canStart()` turns false stay undefined. */
export async function runLimited<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>, canStart: () => boolean): Promise<(R | undefined)[]> {
  const results: (R | undefined)[] = new Array(items.length).fill(undefined);
  let next = 0;
  const worker = async () => {
    while (next < items.length && canStart()) {
      const index = next++;
      results[index] = await task(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return results;
}

function usable(record: EvidenceRecord | undefined): record is EvidenceRecord {
  return !!record && record.confirmed && (record.kind !== 'customer' || record.permission);
}
function label(brief: Brief): string { return `posts[${brief.index}] ${brief.format}/${brief.theme}/${brief.angle}`; }
function sameThemeTexts(history: readonly HistoryPost[], theme: string): string[] {
  return history.filter(post => (post.theme ?? pack().legacyThemeOf(post.text)) === theme).slice(0, SAME_THEME_LIMIT).map(post => post.text);
}

/** False once the last seven days already hold the weekly number of direct invitations. */
export function invitationAllowed(history: readonly HistoryPost[], now = Date.now()): boolean {
  const since = now - 7 * 86_400_000;
  return history.filter(post => Date.parse(post.at) >= since && pack().isProductCta(post.text, post.format ?? '')).length < WEEKLY_INVITATION_LIMIT;
}

/** Deterministic problems of one written variant. */
export function variantErrors(text: string, brief: Brief, settings: Settings, history: readonly string[], invitation = true): string[] {
  const errors: string[] = [], p = pack();
  const platformKey = currentAccount().platform, length = postLength(platformKey, text), limits = formatLimitsFor(platformKey, p.formatLimits)[brief.format];
  if (length < limits.min || length > limits.max) errors.push(`Длина ${length} знаков вне диапазона от ${limits.min} до ${limits.max} для формата ${brief.format}`);
  errors.push(...checkText(text, settings, [...history]));
  errors.push(...p.postTextErrors(text));
  errors.push(...postLayoutErrors(text));
  const opening = p.openingOf(text), ending = p.endingOf(text);
  if (brief.avoidOpenings.includes(opening)) errors.push(`Начало «${opening}» запрещено для этого поста`);
  if (brief.avoidEndings.includes(ending)) errors.push(`Концовка «${ending}» запрещена для этого поста`);
  if (brief.format !== 'product' && p.mentionsProduct(text)) errors.push('Этот формат не упоминает Mimiao и CRM');
  if (brief.format !== 'product' && p.isProductCta(text, FORMAT_CATEGORY[brief.format])) errors.push('Призыв к действию допустим только в посте о продукте');
  if (brief.format === 'product' && !invitation && p.isProductCta(text, 'product')) errors.push('Недельный лимит прямых приглашений исчерпан: заметка без призыва');
  return errors;
}

/** The writer's user message: one brief and the little context it needs. */
export function writerInput(brief: Brief, ctx: WriterContext) {
  const p = pack();
  const theme = p.themeByKey(brief.theme), angle = theme?.angles.find(a => a.key === brief.angle);
  const record = brief.evidenceId ? ctx.evidence.find(e => e.id === brief.evidenceId) : undefined;
  return {
    brief: {
      format: brief.format, formatRules: p.formatRules[brief.format], length: formatLimitsFor(currentAccount().platform, p.formatLimits)[brief.format],
      audience: p.audienceHints[brief.audience] ?? '', theme: theme?.label ?? brief.theme, situation: theme?.seed ?? '', angle: angle?.seed ?? '',
      opening: p.openingRules[brief.opening], ending: p.endingRules[brief.ending],
      neverOpenWith: brief.avoidOpenings.map(o => p.openingRules[o]), neverEndWith: brief.avoidEndings.map(e => p.endingRules[e]),
      invitationAllowed: brief.format === 'product' && invitationAllowed(ctx.history),
    },
    knowledge: ctx.settings.knowledge, voice: ctx.settings.voice, forbidden: ctx.settings.forbidden, preferences: ctx.settings.preferred,
    evidence: usable(record) ? { title: record.title, text: record.text, url: record.url, kind: record.kind } : null,
    sameThemeHistory: sameThemeTexts(ctx.history, brief.theme),
    recentOpenings: ctx.history.slice(0, RECENT_OPENINGS).map(post => firstSentence(post.text)),
    examples: examplesFor(brief.format, brief.theme, 2, ctx.examples, p.seedExamples, p.retellsNarrator),
  };
}

function reviewInput(drafts: readonly Draft[], ctx: WriterContext) {
  const p = pack();
  return {
    knowledge: ctx.settings.knowledge,
    items: drafts.map(draft => {
      const theme = p.themeByKey(draft.brief.theme);
      return { index: draft.brief.index, format: draft.brief.format, formatRules: p.formatRules[draft.brief.format], theme: theme?.label ?? draft.brief.theme, situation: theme?.seed ?? '', angle: theme?.angles.find(a => a.key === draft.brief.angle)?.seed ?? '', variants: draft.variants, sameThemeHistory: sameThemeTexts(ctx.history, draft.brief.theme) };
    }),
    recentPosts: ctx.history.slice(0, REVIEW_RECENT).map(post => post.text),
  };
}

export async function writeBriefs(briefs: readonly Brief[], ctx: WriterContext): Promise<WriteResult> {
  const failures: string[] = [];
  const usage = themeUsage(ctx.history);
  const historyTexts = ctx.history.slice(0, CHECK_HISTORY).map(post => post.text);
  const invitation = invitationAllowed(ctx.history);
  let providerFailures = 0, stopped = false;
  const canStart = () => !stopped && Date.now() < ctx.deadline;

  const draft = async (brief: Brief): Promise<Draft | null> => {
    try {
      const record = brief.evidenceId ? ctx.evidence.find(e => e.id === brief.evidenceId) : undefined;
      const out = await generate('post-writer', pack().instructions.writer(currentAccount().handle, currentAccount().platform), writerInput(brief, ctx), writerSchema, usable(record) && record.url ? [record.url] : []);
      providerFailures = 0;
      const valid: Variant[] = [], problems: string[] = [];
      out.variants.forEach((variant, i) => {
        const text = autoParagraphs(variant.text), id: 'A' | 'B' = i === 0 ? 'A' : 'B';
        const errors = variantErrors(text, brief, ctx.settings, historyTexts, invitation);
        if (errors.length) problems.push(`${id}: ${errors.join('; ')}`); else valid.push({ id, text });
      });
      if (!valid.length) { failures.push(`${label(brief)}: ${problems.join(' | ')}`); return null; }
      return { brief, topic: out.topic.trim() || (pack().themeByKey(brief.theme)?.label ?? brief.theme), reason: out.reason.trim(), variants: valid };
    } catch (error) {
      if (error instanceof AppError && error.code === 'DEEPSEEK_MISSING') throw error;
      if (error instanceof AppError && ['GENERATION_INVALID', 'GENERATION_STYLE_INVALID'].includes(error.code)) providerFailures = 0;
      else if (++providerFailures >= PROVIDER_FAILURE_LIMIT) stopped = true;
      failures.push(`${label(brief)}: ${safeMessage(error)}`);
      return null;
    } finally { await ctx.onProgress?.(); }
  };

  const review = async (drafts: readonly Draft[]): Promise<Map<number, ReviewItem> | null> => {
    if (!drafts.length) return new Map();
    try {
      const out = await generate('post-review', pack().instructions.review(currentAccount().platform), reviewInput(drafts, ctx), reviewSchema);
      return new Map(out.items.map(item => [item.index, item]));
    } catch (error) {
      if (error instanceof AppError && error.code === 'DEEPSEEK_MISSING') throw error;
      failures.push(`Редактор недоступен: ${safeMessage(error)}`);
      return null;
    }
  };

  const decide = (d: Draft, item: ReviewItem | undefined): { chosen: Chosen | null; reason: string } => {
    if (!item) return { chosen: null, reason: 'редактор не вернул оценку' };
    const blocked = new Set(item.blocking.map(b => b.variant));
    const open = d.variants.filter(v => !blocked.has(v.id));
    if (!open.length) return { chosen: null, reason: item.blocking.map(b => `${b.variant}: ${b.issue}`).join('; ') };
    const pick = open.find(v => v.id === item.pick) ?? open[0];
    const other = open.find(v => v !== pick);
    return { chosen: { brief: d.brief, topic: d.topic, reason: d.reason, text: pick.text, alternative: other?.text ?? '', weak: item.weak }, reason: '' };
  };

  const first = await runLimited(briefs, WRITER_CONCURRENCY, draft, canStart);
  briefs.forEach((brief, i) => { if (first[i] === undefined) failures.push(`${label(brief)}: не начат, истёк срок или провайдер недоступен`); });
  const written = first.filter((d): d is Draft => !!d);
  const firstReview = await review(written);
  if (!firstReview) return { posts: [], failures };
  const results = new Map<number, Chosen>();
  const retry: Brief[] = [];
  briefs.forEach((brief, i) => {
    if (first[i] === undefined) return;
    const d = first[i];
    if (!d) { retry.push(brief); return; }
    const { chosen, reason } = decide(d, firstReview.get(brief.index));
    if (chosen) results.set(brief.index, chosen);
    else failures.push(`${label(brief)}: ${reason}`);
    if (!chosen || chosen.weak) retry.push(brief);
  });

  if (retry.length && canStart()) {
    const second = await runLimited(retry.map(b => withNextAngle(b, usage, ctx.day, [{ theme: b.theme, angle: b.angle }])), WRITER_CONCURRENCY, draft, canStart);
    const rewritten = second.filter((d): d is Draft => !!d);
    const secondReview = await review(rewritten);
    if (secondReview) for (const d of rewritten) {
      const { chosen, reason } = decide(d, secondReview.get(d.brief.index));
      const previous = results.get(d.brief.index);
      if (chosen && (!previous || (previous.weak && !chosen.weak))) results.set(d.brief.index, chosen);
      else if (!chosen && !previous) failures.push(`${label(d.brief)}: ${reason}`);
    }
  }

  const posts: WrittenPost[] = [];
  for (const brief of briefs) {
    const chosen = results.get(brief.index);
    if (!chosen) continue;
    if (posts.some(post => similarity(post.text, chosen.text) >= 0.6)) { failures.push(`${label(brief)}: повторяет другой пост этого дня`); continue; }
    const record = chosen.brief.evidenceId ? ctx.evidence.find(e => e.id === chosen.brief.evidenceId) : undefined;
    const source = usable(record) ? record : undefined;
    posts.push({ brief: chosen.brief, text: chosen.text, alternative: chosen.alternative, topic: chosen.topic.slice(0, 200), reason: chosen.reason.slice(0, 1500), evidenceId: source?.id ?? null, hypothesis: source?.hypothesis ?? null, sourceUrls: source?.url ? [source.url] : [] });
  }
  return { posts, failures };
}
