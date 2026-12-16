import { DateTime } from 'luxon';
import { FORMATS, isFormat, formatMix, type Format } from '../../shared/formats.js';
import { POSTS_PER_DAY } from '../../shared/cadence.js';
import { OPENINGS, ENDINGS, type Opening, type Ending } from './patterns.js';
import { pack } from '../packs/index.js';
import { type Theme, type ThemeAngle, type Audience } from './themes.js';
import { stableHash } from './stable-hash.js';
import { currentAccount, isPrimary } from '../account.js';
import { HOOKS_BY_FORMAT, HOOK_SURFACE, SHAPES_BY_FORMAT, shapesFor, bandsFor, type Hook, type Band, type EmojiPlace } from './devices.js';

/** Hash seed of a day: the primary keeps the historic order; other accounts get their own, so two accounts of one pack do not pick the same themes on the same day. */
const seed = (day: string) => isPrimary() ? day : `${day}|${currentAccount().key}`;

export interface Brief {
  /** 0-based position in the batch; equals slot order. */
  index: number;
  format: Format;
  theme: string;
  angle: string;
  audience: Audience;
  /** Rhetorical device of the first sentence (devices.ts). */
  hook: Hook;
  /** Key of the post skeleton in SHAPES_BY_FORMAT[format]. */
  shape: string;
  /** Soft length target inside the format limits. */
  band: Band;
  /** Where the emoji goes; in a pack with the quiet layout, whether the post may close with a white heart ('end') or carries none ('none'). */
  emojiPlace: EmojiPlace;
  /** Opening class the hook produces (HOOK_SURFACE[hook]) and the requested ending; never contained in the matching avoid list. */
  opening: Opening;
  ending: Ending;
  /** Hard bans checked on the written text. */
  avoidOpenings: Opening[];
  avoidEndings: Ending[];
  /** Confirmed evidence record for product briefs, otherwise null. */
  evidenceId: string | null;
  /** True only for the product brief of a Kyiv day that may carry the offer: the last product brief of the batch, when no post already on the day carries one (owner decision 2026-12-15). */
  invitation: boolean;
}
/** One earlier post: its theme, its angle (null for posts recognised by legacyThemeOf) and when it went out. `at` is ISO or SQL timestamp text. */
export interface ThemeUse { theme: string; angle: string | null; at: string }
export interface BriefInput { day: string; formats: readonly Format[]; usage: readonly ThemeUse[]; dayPosts?: readonly { text: string; format?: string | null }[]; evidenceIds?: readonly string[]; /** Ids among evidenceIds whose record is of kind founder. */ founderEvidenceIds?: readonly string[] }

/** Opening classes and endings a format can be asked for, derived from its hooks and shapes. */
export const OPENINGS_BY_FORMAT: Readonly<Record<Format, readonly Opening[]>> = Object.fromEntries(FORMATS.map(f => [f, [...new Set(HOOKS_BY_FORMAT[f].map(h => HOOK_SURFACE[h]))]])) as unknown as Record<Format, readonly Opening[]>;
export const ENDINGS_BY_FORMAT: Readonly<Record<Format, readonly Ending[]>> = Object.fromEntries(FORMATS.map(f => [f, [...new Set(SHAPES_BY_FORMAT[f].flatMap(s => s.endings))]])) as unknown as Record<Format, readonly Ending[]>;
/** Openings no brief may request. A retold opening invents a narrator: «Репетиторка розповіла:» (owner decision 2026-11-23). */
export const NEVER_OPENINGS: readonly Opening[] = ['retold'];
/** Caps for a ten-post day; capFor scales them to other day sizes. Most hooks produce a statement opening, so it is not capped in practice. */
export const OPENING_CAP: Readonly<Record<Opening, number>> = { retold: 1, address: 1, quote: 2, number: 2, question: 3, statement: 10 };
export const ENDING_CAP: Readonly<Record<Ending, number>> = { agree: 1, binary: 2, question: 4, statement: 7 };
export function capFor(capForTen: number, dayTotal: number): number { return Math.max(1, Math.round(capForTen * dayTotal / 10)); }

function cmp(x: number, y: number): number { return x < y ? -1 : x > y ? 1 : 0; }

function toMillis(at: string): number {
  let parsed = DateTime.fromISO(at, { setZone: true });
  if (!parsed.isValid) parsed = DateTime.fromSQL(at, { setZone: true });
  return parsed.isValid ? parsed.toMillis() : Number.NEGATIVE_INFINITY;
}

function lastUse(usage: readonly ThemeUse[]): { themes: Map<string, number>; angles: Map<string, number> } {
  const themes = new Map<string, number>(), angles = new Map<string, number>();
  for (const use of usage) {
    const at = toMillis(use.at);
    themes.set(use.theme, Math.max(themes.get(use.theme) ?? Number.NEGATIVE_INFINITY, at));
    if (use.angle) {
      const key = `${use.theme}|${use.angle}`;
      angles.set(key, Math.max(angles.get(key) ?? Number.NEGATIVE_INFINITY, at));
    }
  }
  return { themes, angles };
}

function rankThemes(candidates: readonly Theme[], day: string, themes: Map<string, number>): Theme[] {
  return [...candidates].sort((a, b) =>
    cmp(themes.get(a.key) ?? Number.NEGATIVE_INFINITY, themes.get(b.key) ?? Number.NEGATIVE_INFINITY)
    || cmp(stableHash(`${seed(day)}|${a.key}`), stableHash(`${seed(day)}|${b.key}`))
    || a.key.localeCompare(b.key));
}

function rankAngles(theme: Theme, day: string, angles: Map<string, number>, exclude: ReadonlySet<string>): ThemeAngle[] {
  return theme.angles.filter(angle => !exclude.has(`${theme.key}|${angle.key}`)).sort((a, b) =>
    cmp(angles.get(`${theme.key}|${a.key}`) ?? Number.NEGATIVE_INFINITY, angles.get(`${theme.key}|${b.key}`) ?? Number.NEGATIVE_INFINITY)
    || cmp(stableHash(`${seed(day)}|${theme.key}|${a.key}`), stableHash(`${seed(day)}|${theme.key}|${b.key}`))
    || a.key.localeCompare(b.key));
}

function pick<T extends string>(options: readonly T[], banned: readonly T[], rotation: number): T | null {
  for (let i = 0; i < options.length; i++) {
    const option = options[(rotation + i) % options.length];
    if (!banned.includes(option)) return option;
  }
  return null;
}

export function buildBriefs(input: BriefInput): Brief[] {
  const dayPosts = input.dayPosts ?? [], evidenceIds = input.evidenceIds ?? [], founderIds = new Set(input.founderEvidenceIds ?? []);
  const p = pack();
  // Owner decision 2026-12-15: product posts open with a question and name a feature, so founder records are not given to them.
  const productEvidence = evidenceIds.filter(id => !founderIds.has(id));
  const offerOnDay = dayPosts.some(post => p.isProductCta(post.text, post.format ?? ''));
  const offerIndex = offerOnDay ? -1 : input.formats.lastIndexOf('product');
  const { themes, angles } = lastUse(input.usage);
  const dayTotal = Math.max(input.formats.length + dayPosts.length, 1);
  const openCount = new Map<Opening, number>(), endCount = new Map<Ending, number>(), ordinal = new Map<Format, number>();
  for (const post of dayPosts) {
    const o = p.openingOf(post.text), e = p.endingOf(post.text);
    openCount.set(o, (openCount.get(o) ?? 0) + 1);
    endCount.set(e, (endCount.get(e) ?? 0) + 1);
    if (isFormat(post.format)) ordinal.set(post.format, (ordinal.get(post.format) ?? 0) + 1);
  }
  // Rotation is a pure function of the day and the post's ordinal, so it needs no stored state and survives top-ups.
  const parsed = Date.parse(`${input.day}T00:00:00Z`);
  const dayNumber = Number.isFinite(parsed) ? Math.floor(parsed / 86_400_000) : 0;
  const offset = isPrimary() ? 0 : stableHash(currentAccount().key) % 997;
  const bands = bandsFor(currentAccount().platform);
  const usedHooks = new Set<Hook>();
  let previousHook: Hook | null = null;
  const chosen = new Set<string>();
  let productIndex = 0;
  const briefs: Brief[] = [];
  // Shapes follow the rotation alone, so they are known up front. An ending that a shape forces (it allows only one) is counted
  // before the other posts choose, so the free posts do not pile onto the same ending.
  const planned = input.formats.map(format => {
    const evidenceId = format === 'product' ? (productEvidence[productIndex++] ?? null) : null;
    const perDay = Math.max(1, formatMix(POSTS_PER_DAY, p.formatSequence).filter(f => f === format).length);
    const rotation = offset + dayNumber * perDay + (ordinal.get(format) ?? 0);
    ordinal.set(format, (ordinal.get(format) ?? 0) + 1);
    const shapes = shapesFor(format, !!evidenceId && founderIds.has(evidenceId));
    const shape = shapes[rotation % shapes.length];
    if (shape.endings.length === 1) endCount.set(shape.endings[0], (endCount.get(shape.endings[0]) ?? 0) + 1);
    return { evidenceId, rotation, shapes, shape };
  });
  input.formats.forEach((format, index) => {
    const compatible = p.themes.filter(t => t.formats.includes(format));
    if (!compatible.length) throw new Error(`No theme supports the ${format} format`);
    const fresh = compatible.filter(t => !chosen.has(t.key));
    const theme = rankThemes(fresh.length ? fresh : compatible, input.day, themes)[0];
    chosen.add(theme.key);
    const angle = rankAngles(theme, input.day, angles, new Set())[0];
    const { evidenceId, rotation, shapes, shape } = planned[index];

    const bannedEndings = ENDINGS.filter(e => (endCount.get(e) ?? 0) >= capFor(ENDING_CAP[e], dayTotal));
    const rotationE = stableHash(`${seed(input.day)}|ending|${index}`);
    // Ending caps only choose among the shape's own endings; a forced ending was counted above.
    const forced = shape.endings.length === 1;
    const ending = forced ? shape.endings[0] : pick(shape.endings, bannedEndings, rotationE) ?? shape.endings[rotationE % shape.endings.length];

    const cappedOpenings = OPENINGS.filter(o => NEVER_OPENINGS.includes(o) || (openCount.get(o) ?? 0) >= capFor(OPENING_CAP[o], dayTotal));
    const options = HOOKS_BY_FORMAT[format];
    const capped = (h: Hook) => cappedOpenings.includes(HOOK_SURFACE[h]);
    const rotationH = rotation + Math.floor(rotation / shapes.length);
    const hook: Hook = pick(options, options.filter(h => capped(h) || usedHooks.has(h) || h === previousHook), rotationH)
      ?? pick(options, options.filter(h => capped(h) || h === previousHook), rotationH)
      ?? pick(options, options.filter(capped), rotationH)
      ?? options.find(h => HOOK_SURFACE[h] === 'statement') ?? options[0];
    const opening = HOOK_SURFACE[hook];
    // A post opens with an address or a question only when its hook asks for it.
    const avoid = new Set<Opening>(cappedOpenings);
    if (hook !== 'address') avoid.add('address');
    if (hook !== 'question') avoid.add('question');
    avoid.delete(opening);

    openCount.set(opening, (openCount.get(opening) ?? 0) + 1);
    if (!forced) endCount.set(ending, (endCount.get(ending) ?? 0) + 1);
    usedHooks.add(hook);
    previousHook = hook;
    const turn = offset + dayNumber + dayPosts.length + index;
    briefs.push({
      index, format, theme: theme.key, angle: angle.key, audience: theme.audience,
      hook, shape: shape.key, band: bands[turn % bands.length], emojiPlace: p.layout.emoji === 'quiet' ? (turn % 3 === 0 ? 'end' : 'none') : (turn % 2 === 0 ? 'inside' : 'end'),
      opening, ending,
      avoidOpenings: OPENINGS.filter(o => avoid.has(o)), avoidEndings: bannedEndings.filter(e => e !== ending),
      evidenceId, invitation: index === offerIndex && !shape.founder,
    });
  });
  return briefs;
}

export function withNextAngle(brief: Brief, usage: readonly ThemeUse[], day: string, tried: readonly { theme: string; angle: string }[]): Brief {
  const { themes, angles } = lastUse(usage);
  const exclude = new Set(tried.map(t => `${t.theme}|${t.angle}`));
  const p = pack();
  const current = p.themeByKey(brief.theme);
  const same = current ? rankAngles(current, day, angles, exclude) : [];
  if (same.length) return { ...brief, angle: same[0].key };
  const triedThemes = new Set([brief.theme, ...tried.map(t => t.theme)]);
  for (const theme of rankThemes(p.themes.filter(t => t.formats.includes(brief.format) && !triedThemes.has(t.key)), day, themes)) {
    const angle = rankAngles(theme, day, angles, exclude)[0];
    if (angle) return { ...brief, theme: theme.key, angle: angle.key, audience: theme.audience };
  }
  return brief;
}
