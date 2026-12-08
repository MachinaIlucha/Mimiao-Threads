import { firstSentence, lastSentence } from './patterns.js';

const LEADING = /^[\s\p{Extended_Pictographic}\u{FE0F}\u{200D}]+/u;
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;
const graphemes = new Intl.Segmenter('uk', { granularity: 'grapheme' });

/** The first `count` whitespace-separated tokens, lowercased, without punctuation and apostrophes; '' when there are fewer tokens or a token has no letter or digit. */
function head(text: string, count: number): string {
  const tokens = text.trim().split(/\s+/u).filter(Boolean);
  if (tokens.length < count) return '';
  const clean = tokens.slice(0, count).map(token => token.toLocaleLowerCase('uk').replace(/[^\p{L}\p{N}]/gu, ''));
  return clean.every(Boolean) ? clean.join(' ') : '';
}

/** How a post starts: its first two words. Leading emoji and spaces are ignored. */
export function firstWords(text: string, count = 2): string { return head(text.replace(/\r\n?/g, '\n').replace(LEADING, ''), count); }

/** How the last sentence starts: its first two words; '' for a one-word ending such as «Згодні?» or a bare link. */
export function endingStart(text: string, count = 2): string { return head(lastSentence(text), count); }

/** Distinct emoji of the text, without the variation selector. */
export function emojisOf(text: string): string[] {
  const found = new Set<string>();
  for (const { segment } of graphemes.segment(text)) if (EMOJI.test(segment)) found.add(segment.replace(/\u{FE0F}/gu, ''));
  return [...found];
}

/** True when the last visible character of the text is an emoji. */
export function endsWithEmoji(text: string): boolean {
  const all = Array.from(graphemes.segment(text.trim()), part => part.segment);
  return all.length > 0 && EMOJI.test(all[all.length - 1]);
}

/** Digit groups in the text: «17:30», «2,5» and «1 200» count once each. */
export function numericTokens(text: string): number { return (text.match(/\d+(?:[.,:]\d+)*(?:[ \u00A0]\d{3}(?!\d))*/gu) ?? []).length; }

export interface Scorecard {
  posts: number;
  /** Share of posts that open with an address to the audience, 0 to 1. */
  addressShare: number;
  /** Posts whose first two words equal those of one of the 30 posts before them. */
  repeatedFirstWords: number;
  /** Posts whose last sentence starts like that of one of the 10 posts before them. */
  repeatedEndingStarts: number;
  /** Posts that share an emoji with one of the 10 posts before them. */
  repeatedEmoji: number;
  binaryEndings: number;
  /** Posts shorter than 180 characters. */
  shortPosts: number;
  /** Share of posts whose last character is an emoji, 0 to 1. */
  trailingEmojiShare: number;
  /** Posts whose first sentence holds more than two numbers. */
  stackedNumbers: number;
  medianLength: number;
}

/** Repetition figures of posts given oldest first. `classify` is the content pack's opening and ending detector. */
export function scorecard(texts: readonly string[], classify: { openingOf(text: string): string; endingOf(text: string): string }): Scorecard {
  const share = (n: number) => texts.length ? Math.round(n / texts.length * 100) / 100 : 0;
  const starts = texts.map(text => firstWords(text)), ends = texts.map(text => endingStart(text)), emoji = texts.map(text => emojisOf(text));
  const repeats = <T>(values: readonly T[], window: number, same: (a: T, b: T) => boolean) => values.filter((value, i) => values.slice(Math.max(0, i - window), i).some(earlier => same(earlier, value))).length;
  const lengths = texts.map(text => [...text].length).sort((a, b) => a - b);
  return {
    posts: texts.length,
    addressShare: share(texts.filter(text => classify.openingOf(text) === 'address').length),
    repeatedFirstWords: repeats(starts, 30, (a, b) => !!b && a === b),
    repeatedEndingStarts: repeats(ends, 10, (a, b) => !!b && a === b),
    repeatedEmoji: repeats(emoji, 10, (a, b) => b.some(e => a.includes(e))),
    binaryEndings: texts.filter(text => classify.endingOf(text) === 'binary').length,
    shortPosts: lengths.filter(length => length < 180).length,
    trailingEmojiShare: share(texts.filter(endsWithEmoji).length),
    stackedNumbers: texts.filter(text => numericTokens(firstSentence(text)) > 2).length,
    medianLength: lengths.length ? lengths[Math.floor(lengths.length / 2)] : 0,
  };
}
