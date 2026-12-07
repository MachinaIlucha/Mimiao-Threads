import { DateTime } from 'luxon';
import type { Format } from '../../shared/formats.js';
import { OPENINGS, ENDINGS, type Opening, type Ending } from './patterns.js';
import { pack } from '../packs/index.js';
import { type Theme, type ThemeAngle, type Audience } from './themes.js';
import { stableHash } from './stable-hash.js';
import { currentAccount, isPrimary } from '../account.js';

/** Hash seed of a day: the primary keeps the historic order; other accounts get their own, so two accounts of one pack do not pick the same themes on the same day. */
const seed = (day: string) => isPrimary() ? day : `${day}|${currentAccount().key}`;

export interface Brief {
  /** 0-based position in the batch; equals slot order. */
  index: number;
  format: Format;
  theme: string;
  angle: string;
  audience: Audience;
  /** Requested patterns, never contained in the matching avoid list. */
  opening: Opening;
  ending: Ending;
  /** Hard bans checked on the written text. */
  avoidOpenings: Opening[];
  avoidEndings: Ending[];
  /** Confirmed evidence record for product briefs, otherwise null. */
  evidenceId: string | null;
}
/** One earlier post: its theme, its angle (null for posts recognised by legacyThemeOf) and when it went out. `at` is ISO or SQL timestamp text. */
export interface ThemeUse { theme: string; angle: string | null; at: string }
export interface BriefInput { day: string; formats: readonly Format[]; usage: readonly ThemeUse[]; dayPosts?: readonly { text: string }[]; evidenceIds?: readonly string[] }

export const OPENINGS_BY_FORMAT: Readonly<Record<Format, readonly Opening[]>> = {
  dilemma: ['address', 'statement', 'number'],
  question: ['address', 'question'],
  story: ['quote', 'number', 'statement'],
  opinion: ['statement', 'address'],
  useful: ['address', 'statement', 'number'],
  product: ['statement', 'question', 'address'],
};
export const ENDINGS_BY_FORMAT: Readonly<Record<Format, readonly Ending[]>> = {
  dilemma: ['binary'],
  question: ['question'],
  story: ['question', 'statement', 'binary'],
  opinion: ['agree', 'question', 'statement'],
  useful: ['question', 'statement'],
  product: ['statement', 'question'],
};
/** Openings no brief may request. A retold opening invents a narrator: «Репетиторка розповіла:» (owner decision 2026-11-23). */
export const NEVER_OPENINGS: readonly Opening[] = ['retold'];
/** Caps for a ten-post day; capFor scales them to other day sizes. */
export const OPENING_CAP: Readonly<Record<Opening, number>> = { retold: 1, address: 4, quote: 2, number: 2, question: 3, statement: 4 };
export const ENDING_CAP: Readonly<Record<Ending, number>> = { agree: 1, binary: 4, question: 6, statement: 5 };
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
  const dayPosts = input.dayPosts ?? [], evidenceIds = input.evidenceIds ?? [];
  const p = pack();
  const { themes, angles } = lastUse(input.usage);
  const dayTotal = Math.max(input.formats.length + dayPosts.length, 1);
  const openCount = new Map<Opening, number>(), endCount = new Map<Ending, number>();
  for (const post of dayPosts) {
    const o = p.openingOf(post.text), e = p.endingOf(post.text);
    openCount.set(o, (openCount.get(o) ?? 0) + 1);
    endCount.set(e, (endCount.get(e) ?? 0) + 1);
  }
  let previousOpening: Opening | null = dayPosts.length ? p.openingOf(dayPosts[dayPosts.length - 1].text) : null;
  const chosen = new Set<string>();
  let productIndex = 0;
  const briefs: Brief[] = [];
  input.formats.forEach((format, index) => {
    const compatible = p.themes.filter(t => t.formats.includes(format));
    if (!compatible.length) throw new Error(`No theme supports the ${format} format`);
    const fresh = compatible.filter(t => !chosen.has(t.key));
    const theme = rankThemes(fresh.length ? fresh : compatible, input.day, themes)[0];
    chosen.add(theme.key);
    const angle = rankAngles(theme, input.day, angles, new Set())[0];
    const bannedOpenings = OPENINGS.filter(o => NEVER_OPENINGS.includes(o) || (openCount.get(o) ?? 0) >= capFor(OPENING_CAP[o], dayTotal) || o === previousOpening);
    const rotationO = stableHash(`${seed(input.day)}|opening|${index}`);
    const opening = pick(OPENINGS_BY_FORMAT[format], bannedOpenings, rotationO) ?? pick(OPENINGS, bannedOpenings, rotationO) ?? OPENINGS_BY_FORMAT[format][0];
    const bannedEndings = ENDINGS.filter(e => (endCount.get(e) ?? 0) >= capFor(ENDING_CAP[e], dayTotal));
    const rotationE = stableHash(`${seed(input.day)}|ending|${index}`);
    const ending = pick(ENDINGS_BY_FORMAT[format], bannedEndings, rotationE) ?? pick(ENDINGS, bannedEndings, rotationE) ?? ENDINGS_BY_FORMAT[format][0];
    openCount.set(opening, (openCount.get(opening) ?? 0) + 1);
    endCount.set(ending, (endCount.get(ending) ?? 0) + 1);
    previousOpening = opening;
    briefs.push({
      index, format, theme: theme.key, angle: angle.key, audience: theme.audience, opening, ending,
      avoidOpenings: bannedOpenings.filter(o => o !== opening), avoidEndings: bannedEndings.filter(e => e !== ending),
      evidenceId: format === 'product' ? (evidenceIds[productIndex++] ?? null) : null,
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
