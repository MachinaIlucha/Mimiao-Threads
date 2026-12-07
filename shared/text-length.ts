import { FORMAT_LIMITS, X_FORMAT_LIMITS, type Format } from './formats.js';
export type PostPlatform = 'threads' | 'x';
export const X_MAX_LENGTH = 280;
export const THREADS_MAX_LENGTH = 500;
/** The writer's length sentence: on X it states the weighted count the length check uses. */
export function lengthRule(platform: PostPlatform): string {
 return platform === 'x'
  ? 'Each variant has between brief.length.min and brief.length.max characters counted the way X counts them: letters, digits, spaces, line breaks and punctuation count 1, each Chinese character and each emoji counts 2. Aim for the middle of the range.'
  : 'Each variant has between brief.length.min and brief.length.max characters, counting spaces and line breaks.';
}
/** Code point ranges X counts as one; everything else counts two (twitter-text v3 weights). */
const LIGHT: readonly (readonly [number, number])[] = [[0, 4351], [8192, 8205], [8208, 8223], [8242, 8247]];
const URL = /https?:\/\/\S+/giu;
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });
/** X weighted length: each URL counts 23, each emoji (with modifiers and joiners) 2, other code points 1 or 2 by range. */
export function xLength(text: string): number {
 let total = 0;
 const rest = text.normalize('NFC').replace(URL, () => { total += 23; return ''; });
 for (const { segment } of graphemes.segment(rest)) {
  if (EMOJI.test(segment)) { total += 2; continue; }
  for (const char of segment) { const cp = char.codePointAt(0)!; total += LIGHT.some(([a, b]) => cp >= a && cp <= b) ? 1 : 2; }
 }
 return total;
}
/** Length of a public post as the platform counts it. */
export function postLength(platform: PostPlatform, text: string): number { return platform === 'x' ? xLength(text) : [...text].length; }
/** Platform problems of a public post text: over-length and, on X, links (confirmation compares the exact rendered text). */
export function postLengthErrors(platform: PostPlatform, text: string): string[] {
 if (platform === 'x') return [
  ...(xLength(text) > X_MAX_LENGTH ? ['Больше 280 знаков для X'] : []),
  ...(/https?:\/\/|www\./iu.test(text) ? ['В постах X не используются ссылки'] : []),
 ];
 return [...text].length > THREADS_MAX_LENGTH ? ['Больше 500 символов'] : [];
}
/** Per-format limits on the platform: X has its own, Threads uses the pack's. */
export function formatLimitsFor(platform: PostPlatform, threadsLimits: Readonly<Record<Format, { min: number; max: number }>> = FORMAT_LIMITS): Readonly<Record<Format, { min: number; max: number }>> {
 return platform === 'x' ? X_FORMAT_LIMITS : threadsLimits;
}
