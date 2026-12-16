import type { Format } from '../../shared/formats.js';
import type { Opening, Ending } from './patterns.js';
import { QUIET_EMOJI, type PostLayout } from './thread-layout.js';

/** Rhetorical device of a post's first sentence. Code picks one per brief; the writer never chooses it. */
export type Hook = 'scene' | 'quote' | 'number' | 'contrarian' | 'admission' | 'recognition' | 'contrast' | 'question' | 'observation' | 'address';
export const HOOKS: readonly Hook[] = ['scene', 'quote', 'number', 'contrarian', 'admission', 'recognition', 'contrast', 'question', 'observation', 'address'];

/** The opening class a hook produces on the page; openingOf() of the pack detects it in the written text. */
export const HOOK_SURFACE: Readonly<Record<Hook, Opening>> = {
  scene: 'statement', quote: 'quote', number: 'number', contrarian: 'statement', admission: 'statement',
  recognition: 'statement', contrast: 'statement', question: 'question', observation: 'statement', address: 'address',
};

/** Sent to the writer as brief.opening. The address hook uses the pack's own address rule, which names the vocatives of its language. */
export const HOOK_RULES: Readonly<Record<Exclude<Hook, 'address'>, string>> = {
  scene: 'Open in the middle of the action: something is already happening in the first words. No setup, no address to the audience and no question.',
  quote: 'Open with one line of direct speech in quotation marks: the exact words someone says or writes. The next sentence shows who says it and when.',
  number: 'Open with one concrete number that carries the point: a sum, a count, a time or a date. It is the only number in the first sentence.',
  contrarian: 'Open with a short claim that goes against what many readers believe, stated plainly and without hedging. The rest of the post backs it with one concrete reason.',
  admission: 'Open in the first person with something the author used to believe, got wrong or kept putting off. It must fit the author described in the instructions, who does not teach and does not study: never own lessons, students, homework or exams, and no invented biography, customers or results.',
  recognition: 'Open with a moment the reader recognises from their own week, told from the inside in a few words, so that the reader thinks: that is me. No address to the audience and no question.',
  contrast: 'Open with a short contrast in one sentence: before and after, or what was expected and what happened.',
  question: 'Open with one short pointed question that has a specific answer from experience. Not a yes or no survey and no address to the audience.',
  observation: 'Open with a small specific detail that people usually overlook, stated as a plain observation.',
};

/** No format uses the admission hook for now: it is first person, the author neither teaches nor runs a school, and in product notes it made the writer invent a past belief. Founder notes get their first person from their shape. */
export const HOOKS_BY_FORMAT: Readonly<Record<Format, readonly Hook[]>> = {
  dilemma: ['scene', 'number', 'quote', 'recognition', 'address'],
  question: ['question', 'recognition', 'scene', 'observation', 'address'],
  story: ['quote', 'scene', 'number', 'contrast'],
  opinion: ['contrarian', 'recognition', 'observation', 'contrast', 'address'],
  useful: ['recognition', 'number', 'contrast', 'scene', 'question'],
  // Owner decision 2026-12-15: every product post opens with a question to the readers.
  product: ['question'],
};

/** Skeleton of a post. `endings` are the only endings a brief with this shape may request. Founder shapes are used only for a product brief whose evidence record is of kind founder; since 2026-12-15 buildBriefs gives product briefs no founder records, so they stay unused. */
export interface Shape { key: string; rule: string; endings: readonly Ending[]; founder?: true }

export const SHAPES_BY_FORMAT: Readonly<Record<Format, readonly Shape[]>> = {
  dilemma: [
    { key: 'either-or', endings: ['binary'], rule: 'One everyday situation in one or two sentences, then one question that names both options and has two defensible answers. No hint which answer is right.' },
    { key: 'where-is-the-line', endings: ['question'], rule: 'One situation that grows a little each time: once, then again, then a third time. Ask where the reader draws the line. An open question, not a choice between two options.' },
    { key: 'in-their-place', endings: ['question'], rule: 'Show a person at the moment of decision and what pulls them each way. Ask what the reader would do in that place. An open question, not a choice between two options.' },
    { key: 'what-changes-it', endings: ['question'], rule: 'Give the situation and the answer most people reach for first. Ask what would make the reader decide the other way.' },
  ],
  question: [
    { key: 'habit-or-tool', endings: ['question'], rule: 'Ask how readers really do one specific thing: a tool, a habit or a rule. Add one short sentence on why the author is curious.' },
    { key: 'looking-back', endings: ['question'], rule: 'Ask what the reader would tell themselves at the very start about the one narrow thing named in the situation. Word it the way people talk, not like a survey item.' },
    { key: 'one-line-answer', endings: ['question'], rule: 'Ask a question the reader can answer in a few words: a number, the name of a tool or a single rule. Nothing comes after the question.' },
    { key: 'last-time', endings: ['question'], rule: 'Ask about the last time the situation happened to the reader and what they did. Concrete and about the past, not a general view.' },
  ],
  story: [
    { key: 'scene-and-turn', endings: ['statement', 'question'], rule: 'A short scene shown directly: what happens, then one turn the reader does not expect. No narrator and no lesson. When the ending is a statement, stop on the last beat of the scene: an action, a line of speech or an image, never a conclusion.' },
    { key: 'two-lines', endings: ['statement', 'question'], rule: 'A dialogue of two short lines of direct speech in quotation marks with at most one sentence of setting. The second line carries the point. When the ending is a statement, stop on the last beat of the scene: an action, a line of speech or an image, never a conclusion.' },
    { key: 'before-after', endings: ['statement'], rule: 'The same person or habit at two moments in time. Show the difference through one detail and do not explain it. Stop on that detail, never on a conclusion.' },
    { key: 'one-message', endings: ['question', 'binary', 'statement'], rule: 'Built around one message someone sends: quote it, then show what the person who received it does next. When the ending is a statement, stop on the last beat of the scene: an action, a line of speech or an image, never a conclusion.' },
  ],
  opinion: [
    { key: 'claim-and-reason', endings: ['agree', 'statement', 'question'], rule: 'One arguable claim and one concrete reason for it, in two or three sentences.' },
    { key: 'would-stop', endings: ['question', 'statement'], rule: 'Name one common practice that is better dropped, and what to do in its place.' },
    { key: 'unpopular', endings: ['statement', 'agree'], rule: 'An observation many readers would rather not hear, said kindly and plainly, with one example.' },
    { key: 'overrated', endings: ['question', 'statement'], rule: 'Name one thing that gets more attention than it deserves and one quiet thing that matters more.' },
  ],
  useful: [
    { key: 'ready-message', endings: ['statement', 'question'], rule: 'A ready message the reader can copy and send, in quotation marks, and one sentence on when to send it.' },
    { key: 'own-rule', endings: ['statement', 'question'], rule: 'One rule the reader can adopt for themselves, stated in a sentence, with one example of how it plays out.' },
    { key: 'mistake-and-fix', endings: ['statement', 'question'], rule: 'One common mistake and the small change that fixes it, shown in one concrete case.' },
    { key: 'three-steps', endings: ['statement'], rule: 'One opening sentence, then three short steps, each as its own paragraph, without numbers, bullets or markers.' },
  ],
  product: [
    { key: 'ask-how-now', endings: ['statement'], rule: 'After the opening question about how the reader handles one work situation today (a tool, a habit or a workaround), one or two sentences on what Mimiao has for exactly this: one confirmed feature, named once. No scene, no story and no list of features. The offer, discount or site address only when the brief allows an invitation, as the last short sentence.' },
    { key: 'ask-options', endings: ['statement'], rule: 'After the opening question that names two or three common ways readers do one thing (for example a chat, a spreadsheet or memory), one or two sentences on how it works in Mimiao: one confirmed feature, named once. No scene, no story and no list of features. The offer, discount or site address only when the brief allows an invitation, as the last short sentence.' },
    { key: 'ask-small-nuisance', endings: ['statement'], rule: 'After the opening question about one small recurring nuisance of the reader\'s week, one or two sentences on the one small confirmed Mimiao detail that removes it, named once. No scene, no story and no list of features. The offer, discount or site address only when the brief allows an invitation, as the last short sentence.' },
    { key: 'ask-steps', endings: ['statement'], rule: 'After the opening question about how many steps or messages one routine task takes the reader now, one or two sentences on how the same task goes in Mimiao: one confirmed feature, named once, and no invented numbers. No scene, no story and no list of features. The offer, discount or site address only when the brief allows an invitation, as the last short sentence.' },
    { key: 'build-note', founder: true, endings: ['statement', 'question'], rule: 'A founder note from the workbench: what the founder did or decided, taken only from the evidence record, told in the first person in plain words. Add no product detail, field name, screen or reason that the record does not give. No invitation to try.' },
    { key: 'was-wrong', founder: true, endings: ['statement', 'question'], rule: 'A founder note: something the founder believed and changed his mind about, taken only from the evidence record. First person. Add no product detail, field name, screen or reason that the record does not give. No invitation to try.' },
    { key: 'noticed', founder: true, endings: ['question', 'statement'], rule: 'A founder note: something the founder noticed while building the product, taken only from the evidence record, and what he makes of it. First person. Add no product detail, field name, screen or reason that the record does not give. No invitation to try.' },
  ],
};

/** Shapes a brief may use: for a product brief the founder shapes when its evidence is a founder record, otherwise the rest. */
export function shapesFor(format: Format, founder = false): readonly Shape[] {
  const own = SHAPES_BY_FORMAT[format].filter(shape => !!shape.founder === (format === 'product' && founder));
  return own.length ? own : SHAPES_BY_FORMAT[format];
}
export function shapeOf(format: Format, key: string): Shape | undefined { return SHAPES_BY_FORMAT[format].find(shape => shape.key === key); }

/** Soft length target inside the format limits, so a day mixes short and long posts. */
export type Band = 'short' | 'medium' | 'long';
/** X posts are capped at 280 weighted characters, so they get two bands instead of three. */
export function bandsFor(platform: 'threads' | 'x'): readonly Band[] { return platform === 'x' ? ['short', 'long'] : ['short', 'medium', 'long']; }
/** The slice of `limits` that belongs to `band`; the whole range when the band is not one of `bands`. */
export function bandRange(limits: { min: number; max: number }, band: Band, bands: readonly Band[]): { min: number; max: number } {
  const at = bands.indexOf(band);
  if (at < 0) return { min: limits.min, max: limits.max };
  const span = limits.max - limits.min;
  return { min: Math.round(limits.min + span * at / bands.length), max: Math.round(limits.min + span * (at + 1) / bands.length) };
}

export type EmojiPlace = 'inside' | 'end' | 'none';
export const EMOJI_RULES: Readonly<Record<EmojiPlace, string>> = {
  inside: 'Put the emoji inside the text, right after the phrase it belongs to. The post must not end with an emoji.',
  end: 'Put the emoji at the very end of the post, after the last sentence.',
  none: 'No emoji in this post.',
};
/** Emoji rules of a pack with the quiet layout: a post has no emoji, or one white heart as its very last character. */
export const QUIET_EMOJI_RULES: Readonly<Record<'end' | 'none', string>> = {
  end: `The post may end with one ${QUIET_EMOJI} as its very last character, after the last sentence. No other emoji anywhere. Leave it out when the subject is heavy.`,
  none: 'No emoji in this post.',
};
/** The emoji sentence of a brief (sent to the writer as brief.emoji). */
export function emojiRule(layout: PostLayout, place: EmojiPlace): string {
  return layout.emoji === 'quiet' ? QUIET_EMOJI_RULES[place === 'end' ? 'end' : 'none'] : EMOJI_RULES[place];
}
