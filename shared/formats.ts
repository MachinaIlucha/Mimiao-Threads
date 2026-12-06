import type { Category } from './types.js';

/** Post formats chosen by code for every brief. The legacy `category` column is derived from them. */
export type Format = 'dilemma' | 'question' | 'story' | 'opinion' | 'useful' | 'product';
export const FORMATS: readonly Format[] = ['dilemma', 'question', 'story', 'opinion', 'useful', 'product'];

export const FORMAT_CATEGORY: Readonly<Record<Format, Category>> = {
  dilemma: 'life', question: 'life', story: 'teaching', opinion: 'founder', useful: 'teaching', product: 'product',
};

export const FORMAT_LABELS: Readonly<Record<Format, string>> = {
  dilemma: 'Дилемма', question: 'Вопрос', story: 'История', opinion: 'Мнение', useful: 'Польза', product: 'Mimiao',
};

/** Character limits per format, counted with spaces and line breaks. Threads allows 500. */
export const FORMAT_LIMITS: Readonly<Record<Format, { min: number; max: number }>> = {
  dilemma: { min: 60, max: 220 },
  question: { min: 60, max: 280 },
  story: { min: 250, max: 500 },
  opinion: { min: 80, max: 300 },
  useful: { min: 150, max: 500 },
  product: { min: 120, max: 450 },
};

/** Format rules sent to the writer and the editor, and shown on the voice page. */
export const FORMAT_RULES: Readonly<Record<Format, string>> = {
  dilemma: 'Дилемма: одна бытовая ситуация из работы репетитора или школы в одном или двух предложениях и один вопрос, на который есть два защитимых ответа. Без пересказа «мне рассказали», без морали и без подсказки, какой ответ правильный.',
  question: 'Вопрос: искренний открытый вопрос о том, как читатели делают что-то в своей работе: инструменты, привычки, правила, решения. Можно добавить одну короткую фразу о том, почему основатель спрашивает. Ответить можно своим опытом в одну строку. Не вопрос вида «X чи Y?» и не опрос с вариантами.',
  story: 'История: короткая сцена из работы репетитора, преподавателя или владельца школы, показанная сразу, как будто читатель видит её сам. Что произошло, одна реплика в кавычках «», поворот. Без рассказчика: не «мне рассказали», не «репетиторка розповіла», не «пише власниця школи» и без упоминания того, кто это рассказал. Концовка по брифу: вопрос коллегам или короткий вывод. Без морали и без советов.',
  opinion: 'Мнение: одно спорное, но защитимое утверждение о работе репетитора или школы в одном, двух или трёх предложениях, с конкретным основанием. Не банальность, с которой все согласны. Концовка по брифу.',
  useful: 'Польза: то, что читатель может взять и применить сегодня. Короткий шаблон сообщения родителям, чеклист из трёх, четырёх или пяти пунктов, формулировка для трудного разговора или правило для себя. Конкретно и без рекламы. Можно закончить вопросом, что бы читатели добавили.',
  product: 'Продукт: заметка основателя о Mimiao. Одна подтверждённая возможность или решение из knowledge или evidence и конкретная ситуация школы, которую оно закрывает. Не каталог функций, не ссылка на документацию, не придуманные цифры и отзывы. Не больше одного прямого приглашения попробовать.',
};

/** The first n entries give the daily mix for n posts. Ten posts: 3 dilemma, 2 question, 2 story, 1 opinion, 1 useful, 1 product. */
export const FORMAT_SEQUENCE: readonly Format[] = ['dilemma', 'question', 'story', 'product', 'dilemma', 'opinion', 'question', 'useful', 'dilemma', 'story'];

export function isFormat(value: unknown): value is Format {
  return typeof value === 'string' && (FORMATS as readonly string[]).includes(value);
}

/** The first `count` entries of `sequence`, repeating it when count is longer. */
export function formatMix(count: number, sequence: readonly Format[] = FORMAT_SEQUENCE): Format[] {
  if (!Number.isInteger(count) || count <= 0 || !sequence.length) return [];
  return Array.from({ length: count }, (_, i) => sequence[i % sequence.length]);
}

/** Formats still missing from the mix for `count` posts after the existing ones. Unknown values consume nothing. */
export function formatsNeeded(existing: readonly (string | null | undefined)[], count: number, sequence: readonly Format[] = FORMAT_SEQUENCE): Format[] {
  const target = formatMix(count, sequence);
  for (const value of existing) {
    if (!isFormat(value)) continue;
    const at = target.indexOf(value);
    if (at >= 0) target.splice(at, 1);
  }
  return target;
}

/** Measured posts each of two formats needs before a slot moves between them. */
export const ADJUST_MIN_POSTS = 20;
/** Moves one slot from the weakest to the strongest non-product format when both are measured enough and differ clearly
 * (score at least 1.2 against at most 0.8, where 1 is a typical post at the same time of day). Product keeps its slot. */
export function adjustedSequence(stats: readonly { format: Format; posts: number; score: number | null }[], base: readonly Format[] = FORMAT_SEQUENCE): Format[] {
  const eligible = stats.filter(s => s.format !== 'product' && s.posts >= ADJUST_MIN_POSTS && s.score !== null) as { format: Format; posts: number; score: number }[];
  if (eligible.length < 2) return [...base];
  const best = eligible.reduce((a, b) => (b.score > a.score ? b : a));
  const worst = eligible.reduce((a, b) => (b.score < a.score ? b : a));
  if (best.format === worst.format || best.score < 1.2 || worst.score > 0.8) return [...base];
  const countOf = (format: Format) => base.filter(f => f === format).length;
  if (countOf(best.format) >= 4 || countOf(worst.format) <= 1) return [...base];
  const next = [...base];
  next[next.lastIndexOf(worst.format)] = best.format;
  return next;
}
/** Limits for X posts in X weighted characters (X allows 280; a Chinese character counts two). */
export const X_FORMAT_LIMITS: Readonly<Record<Format, { min: number; max: number }>> = {
  dilemma: { min: 60, max: 220 },
  question: { min: 60, max: 240 },
  story: { min: 140, max: 280 },
  opinion: { min: 60, max: 240 },
  useful: { min: 120, max: 280 },
  product: { min: 100, max: 260 },
};
