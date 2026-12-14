import { z } from 'zod';
import { DateTime } from 'luxon';
import { sql, rows } from '../db.js';
import { generate } from '../providers/deepseek.js';
import { AppError, safeMessage } from '../errors.js';
import type { Settings } from '../../shared/types.js';
import { FORMAT_CATEGORY, type Format } from '../../shared/formats.js';
import { withNextAngle, type Brief, type ThemeUse } from '../domain/briefs.js';
import { firstSentence } from '../domain/patterns.js';
import { firstWords, endingStart, emojisOf, numericTokens } from '../domain/sameness.js';
import { checkText, similarity } from '../domain/editorial.js';
import { autoParagraphs, postLayoutErrors, tidyEmoji, dropTrailingHeart } from '../domain/thread-layout.js';
import { pack } from '../packs/index.js';
import { currentAccount } from '../account.js';
import { formatLimitsFor, postLength } from '../../shared/text-length.js';
import { examplesFor } from '../domain/examples.js';
import { HOOK_RULES, emojiRule, shapeOf, bandRange, bandsFor } from '../domain/devices.js';
import { ZONE } from '../domain/schedule.js';
import { stableHash } from '../domain/stable-hash.js';
import { shortenInstruction } from '../packs/craft-text.js';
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
export interface WriteResult { posts: WrittenPost[]; failures: string[]; /** Every variant rejected by the deterministic checks, with its reasons. */ rejections: string[] }

export const WRITER_CONCURRENCY = 3;
export const PROVIDER_FAILURE_LIMIT = 3;
/** Owner rule in the stored voice: at most two direct commercial invitations a week. */
export const WEEKLY_INVITATION_LIMIT = 2;
const SAME_THEME_LIMIT = 6, RECENT_OPENINGS = 30, REVIEW_RECENT = 40, CHECK_HISTORY = 200;
/** How far back a new post may not repeat a start, an ending start or an emoji. */
const RECENT_FIRST_WORDS = 30, RECENT_ENDING_STARTS = 10, RECENT_EMOJI = 10;



const writerSchema = z.object({ variants: z.array(z.object({ text: z.string().min(1).max(600) })).length(2), topic: z.string().max(200), reason: z.string().max(1500) });
const shortenSchema = z.object({ variants: z.array(z.object({ id: z.enum(['A', 'B']), text: z.string().min(1).max(600) })).max(2) });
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
  // Measured best posts are not used as examples: the metrics job is not scheduled, so the same frozen posts would be shown for weeks.
  const examples: NonNullable<WriterContext['examples']> = {};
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

export interface RecentSurface { firstWords: string[]; endingStarts: string[]; emoji: string[] }
/** How the newest posts look on the surface: how they start, how their last sentence starts and which emoji they use. `history` is newest first. */
export function recentSurface(history: readonly { text: string }[]): RecentSurface {
  const unique = (values: string[]) => [...new Set(values.filter(Boolean))];
  return {
    firstWords: unique(history.slice(0, RECENT_FIRST_WORDS).map(post => firstWords(post.text))),
    endingStarts: unique(history.slice(0, RECENT_ENDING_STARTS).map(post => endingStart(post.text))),
    emoji: unique(history.slice(0, RECENT_EMOJI).flatMap(post => emojisOf(post.text))),
  };
}

/** Deterministic problems of one written variant. */
export function variantErrors(text: string, brief: Brief, settings: Settings, history: readonly string[], invitation = true, recent: RecentSurface = { firstWords: [], endingStarts: [], emoji: [] }): string[] {
  const errors: string[] = [], p = pack();
  const platformKey = currentAccount().platform, length = postLength(platformKey, text), limits = formatLimitsFor(platformKey, p.formatLimits)[brief.format];
  if (length < limits.min || length > limits.max) errors.push(`Длина ${length} знаков вне диапазона от ${limits.min} до ${limits.max} для формата ${brief.format}`);
  errors.push(...checkText(text, settings, [...history]));
  errors.push(...p.postTextErrors(text));
  errors.push(...postLayoutErrors(text, p.layout));
  const opening = p.openingOf(text), ending = p.endingOf(text);
  if (brief.avoidOpenings.includes(opening)) errors.push(`Начало «${opening}» запрещено для этого поста`);
  if (brief.avoidEndings.includes(ending)) errors.push(`Концовка «${ending}» запрещена для этого поста`);
  if (brief.format !== 'product' && p.mentionsProduct(text)) errors.push('Этот формат не упоминает Mimiao и CRM');
  if (brief.format !== 'product' && p.isProductCta(text, FORMAT_CATEGORY[brief.format])) errors.push('Призыв к действию допустим только в посте о продукте');
  const founder = !!shapeOf(brief.format, brief.shape)?.founder;
  if (brief.format === 'product' && founder && p.isProductCta(text, 'product')) errors.push('Заметка основателя пишется без призыва попробовать');
  else if (brief.format === 'product' && !invitation && p.isProductCta(text, 'product')) errors.push('Недельный лимит прямых приглашений исчерпан: заметка без призыва');
  const start = firstWords(text), endStart = endingStart(text);
  // The address hook is capped at one post a day and has few vocatives to choose from, so its first words are not compared.
  if (brief.hook !== 'address' && start && recent.firstWords.includes(start)) errors.push(`Начало «${start}» уже было в недавних постах`);
  if (endStart && recent.endingStarts.includes(endStart)) errors.push(`Последняя фраза снова начинается с «${endStart}»`);
  const reused = p.layout.emoji === 'quiet' ? [] : emojisOf(text).filter(e => recent.emoji.includes(e));
  if (reused.length) errors.push(`Эмодзи ${reused.join(' ')} уже были в недавних постах`);
  if (numericTokens(firstSentence(text)) > 2) errors.push('В первой фразе больше двух чисел');
  return errors;
}

/** True when a variant is over the format's upper limit and every one of its problems is about length. */
export function onlyTooLong(length: number, max: number, errors: readonly string[]): boolean {
  return length > max && errors.length > 0 && errors.every(error => /^Длина \d+ знаков вне диапазона/.test(error) || /^Больше \d+ /.test(error));
}

/** The range the writer aims for. X counts Chinese characters and emoji double and the writer cannot count that exactly, so its target ends 15% under the hard limit; the hard check still uses the full limit. */
export function lengthTarget(platform: 'threads' | 'x', limits: { min: number; max: number }): { min: number; max: number } {
  return platform === 'x' ? { min: limits.min, max: Math.max(limits.min + 20, Math.round(limits.max * 0.85)) } : limits;
}

/** Mechanical layout of a written variant before validation: emoji placement and paragraphs by the pack's layout; in a quiet pack a closing white heart stays only when the brief allows it. Words never change. */
export function tidyVariant(raw: string, brief: Pick<Brief, 'emojiPlace'>): string {
  const layout = pack().layout;
  const text = autoParagraphs(tidyEmoji(raw), layout.paragraphMax);
  return layout.emoji === 'quiet' && brief.emojiPlace !== 'end' ? dropTrailingHeart(text) : text;
}

/** The writer's user message: one brief and the little context it needs. */
export function writerInput(brief: Brief, ctx: WriterContext) {
  const p = pack();
  const theme = p.themeByKey(brief.theme), angle = theme?.angles.find(a => a.key === brief.angle);
  const record = brief.evidenceId ? ctx.evidence.find(e => e.id === brief.evidenceId) : undefined;
  const platformKey = currentAccount().platform;
  const shape = shapeOf(brief.format, brief.shape), founder = !!shape?.founder;
  const surface = recentSurface(ctx.history);
  return {
    brief: {
      format: brief.format, formatRules: p.formatRules[brief.format], shape: shape?.rule ?? '',
      length: bandRange(lengthTarget(platformKey, formatLimitsFor(platformKey, p.formatLimits)[brief.format]), brief.band, bandsFor(platformKey)),
      audience: p.audienceHints[brief.audience] ?? '', theme: theme?.label ?? brief.theme,
      situation: founder ? '' : theme?.seed ?? '', angle: founder ? '' : angle?.seed ?? '',
      opening: brief.hook === 'address' ? p.openingRules.address : HOOK_RULES[brief.hook], ending: p.endingRules[brief.ending],
      neverOpenWith: brief.avoidOpenings.map(o => p.openingRules[o]), neverEndWith: brief.avoidEndings.map(e => p.endingRules[e]),
      neverStartWith: surface.firstWords, neverStartLastSentenceWith: surface.endingStarts,
      emoji: emojiRule(p.layout, brief.emojiPlace),
      neverUseEmoji: p.layout.emoji === 'quiet' ? [] : surface.emoji,
      invitationAllowed: brief.format === 'product' && !founder && invitationAllowed(ctx.history),
    },
    knowledge: ctx.settings.knowledge, voice: ctx.settings.voice, forbidden: ctx.settings.forbidden, preferences: ctx.settings.preferred,
    evidence: usable(record) ? { title: record.title, text: record.text, url: record.url, kind: record.kind } : null,
    sameThemeHistory: sameThemeTexts(ctx.history, brief.theme),
    recentOpenings: ctx.history.slice(0, RECENT_OPENINGS).map(post => firstSentence(post.text)),
    examples: examplesFor(brief.format, brief.theme, 1, ctx.examples, p.seedExamples, p.retellsNarrator, stableHash(`${ctx.day}|example|${brief.index}`), brief.shape),
  };
}

function reviewInput(drafts: readonly Draft[], ctx: WriterContext) {
  const p = pack();
  return {
    knowledge: ctx.settings.knowledge,
    items: drafts.map(draft => {
      const theme = p.themeByKey(draft.brief.theme);
      const record = draft.brief.evidenceId ? ctx.evidence.find(e => e.id === draft.brief.evidenceId) : undefined;
      return { index: draft.brief.index, format: draft.brief.format, formatRules: p.formatRules[draft.brief.format], shape: shapeOf(draft.brief.format, draft.brief.shape)?.rule ?? '', theme: theme?.label ?? draft.brief.theme, situation: theme?.seed ?? '', angle: theme?.angles.find(a => a.key === draft.brief.angle)?.seed ?? '', variants: draft.variants, evidence: usable(record) ? record.text : null, sameThemeHistory: sameThemeTexts(ctx.history, draft.brief.theme) };
    }),
    recentPosts: ctx.history.slice(0, REVIEW_RECENT).map(post => post.text),
  };
}

export async function writeBriefs(briefs: readonly Brief[], ctx: WriterContext): Promise<WriteResult> {
  const failures: string[] = [];
  const usage = themeUsage(ctx.history);
  const historyTexts = ctx.history.slice(0, CHECK_HISTORY).map(post => post.text);
  const invitation = invitationAllowed(ctx.history);
  const surface = recentSurface(ctx.history);
  const rejections: string[] = [];
  let providerFailures = 0, stopped = false;
  const canStart = () => !stopped && Date.now() < ctx.deadline;

  /** One cheap call shortens variants that failed only on length; each result goes through the same checks as a written variant. */
  const shorten = async (brief: Brief, variants: readonly Variant[]): Promise<Variant[]> => {
    const platformKey = currentAccount().platform, max = formatLimitsFor(platformKey, pack().formatLimits)[brief.format].max;
    try {
      const out = await generate('post-shorten', shortenInstruction(platformKey), { limit: max, target: Math.round(max * 0.9), variants: variants.map(v => ({ id: v.id, text: v.text, length: postLength(platformKey, v.text) })) }, shortenSchema);
      const fixed: Variant[] = [];
      for (const v of out.variants) {
        if (!variants.some(original => original.id === v.id) || fixed.some(done => done.id === v.id)) continue;
        const text = tidyVariant(v.text, brief), errors = variantErrors(text, brief, ctx.settings, historyTexts, invitation, surface);
        if (errors.length) rejections.push(`${label(brief)} ${v.id} после сокращения: ${errors.join('; ')}`); else fixed.push({ id: v.id, text });
      }
      return fixed;
    } catch (error) {
      if (error instanceof AppError && error.code === 'DEEPSEEK_MISSING') throw error;
      rejections.push(`${label(brief)}: сокращение не удалось: ${safeMessage(error)}`);
      return [];
    }
  };

  const draft = async (brief: Brief): Promise<Draft | null> => {
    try {
      const record = brief.evidenceId ? ctx.evidence.find(e => e.id === brief.evidenceId) : undefined;
      const out = await generate('post-writer', pack().instructions.writer(currentAccount().handle, currentAccount().platform), writerInput(brief, ctx), writerSchema, usable(record) && record.url ? [record.url] : []);
      providerFailures = 0;
      const valid: Variant[] = [], tooLong: Variant[] = [], problems: string[] = [];
      const platformKey = currentAccount().platform, max = formatLimitsFor(platformKey, pack().formatLimits)[brief.format].max;
      out.variants.forEach((variant, i) => {
        const text = tidyVariant(variant.text, brief), id: 'A' | 'B' = i === 0 ? 'A' : 'B';
        const errors = variantErrors(text, brief, ctx.settings, historyTexts, invitation, surface);
        if (!errors.length) { valid.push({ id, text }); return; }
        problems.push(`${id}: ${errors.join('; ')}`); rejections.push(`${label(brief)} ${id}: ${errors.join('; ')}`);
        if (onlyTooLong(postLength(platformKey, text), max, errors)) tooLong.push({ id, text });
      });
      // No usable variant, but at least one failed only on length: shorten it cheaply before giving the brief up.
      if (!valid.length && tooLong.length && canStart()) valid.push(...await shorten(brief, tooLong));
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
  if (!firstReview) return { posts: [], failures, rejections };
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
  // Posts of one batch are written at the same time and cannot see each other: compare them here.
  const collides = (text: string) => {
    const start = firstWords(text), endStart = endingStart(text), emoji = emojisOf(text);
    return posts.some(post => (!!start && firstWords(post.text) === start) || (!!endStart && endingStart(post.text) === endStart) || (pack().layout.emoji !== 'quiet' && emojisOf(post.text).some(e => emoji.includes(e))));
  };
  for (const brief of briefs) {
    const chosen = results.get(brief.index);
    if (!chosen) continue;
    let text = chosen.text, alternative = chosen.alternative;
    // Another post of this batch starts, ends or decorates the same way: take the second variant when it does not. A post is never dropped for this.
    if (alternative && collides(text) && !collides(alternative)) [text, alternative] = [alternative, text];
    if (posts.some(post => similarity(post.text, text) >= 0.6)) { failures.push(`${label(brief)}: повторяет другой пост этого дня`); continue; }
    const record = chosen.brief.evidenceId ? ctx.evidence.find(e => e.id === chosen.brief.evidenceId) : undefined;
    const source = usable(record) ? record : undefined;
    posts.push({ brief: chosen.brief, text, alternative, topic: chosen.topic.slice(0, 200), reason: chosen.reason.slice(0, 1500), evidenceId: source?.id ?? null, hypothesis: source?.hypothesis ?? null, sourceUrls: source?.url ? [source.url] : [] });
  }
  return { posts, failures, rejections };
}
