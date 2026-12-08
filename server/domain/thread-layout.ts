const segmenter = new Intl.Segmenter('uk', { granularity: 'grapheme' });
const emoji = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;

export function countEmojis(text: string): number {
  return Array.from(segmenter.segment(text)).filter(({ segment }) => emoji.test(segment)).length;
}

/** The text with every emoji grapheme and all whitespace removed: equal results mean only emoji and layout differ. */
export function decorFree(text: string): string {
  return Array.from(segmenter.segment(text)).filter(({ segment }) => !emoji.test(segment)).map(({ segment }) => segment).join('').replace(/[\s\u200d\ufe0f]+/gu, '');
}

export function threadBatchLayoutErrors(posts: readonly { text: string; alternative: string }[]): string[] {
  return [];
}

/** Inspect layout without changing the generated text or its line endings. */
export function threadLayoutErrors(text: string): string[] {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  const paragraphs = normalized.split(/\n[\t ]*\n+/).map(p => p.trim()).filter(Boolean);
  const errors: string[] = [];
  if (text.includes('\\n')) errors.push('Используйте настоящие переносы строк вместо буквальных символов \\n.');
  if (countEmojis(text) > 2) errors.push('Оставьте максимум два уместных эмодзи.');
  return errors;
}

/** One or more emoji in a row, with variation selectors and joiners. */
const EMOJI_RUN = String.raw`(?:\p{Extended_Pictographic}(?:\u{FE0F}|\u{200D}\p{Extended_Pictographic})*)+`;
const EMOJI_BEFORE_MARK = new RegExp(String.raw`[ \t]*(${EMOJI_RUN})[ \t]*([.!?…]+)`, 'gu');
const EMOJI_GLUED = new RegExp(String.raw`([^\s\p{Extended_Pictographic}\u{FE0F}\u{200D}])(${EMOJI_RUN})`, 'gu');
/**
 * Mechanical emoji placement, applied to writer output before validation: an emoji that stands before the sentence mark
 * moves behind it («крок ☕?» becomes «крок? ☕») and an emoji glued to a word gets a space. Words never change.
 */
export function tidyEmoji(text: string): string {
  return text.replace(EMOJI_BEFORE_MARK, '$2 $1').replace(EMOJI_GLUED, '$1 $2');
}

const codepoints = (text: string) => Array.from(text).length;
const sentenceSegmenter = new Intl.Segmenter('uk', { granularity: 'sentence' });
const PARAGRAPH_FROM = 160, PARAGRAPH_MAX = 220, PARAGRAPHS_MAX = 4;

/** Packs sentences into `parts` paragraphs of similar length, never longer than the paragraph limit when a break is possible. */
function packSentences(sentences: readonly string[], parts: number): string[] {
  const target = codepoints(sentences.join(' ')) / parts;
  const out: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    const joined = current ? `${current} ${sentence}` : sentence;
    const overshoot = codepoints(joined) - target, undershoot = target - codepoints(current);
    if (current && (codepoints(joined) > PARAGRAPH_MAX || (out.length < parts - 1 && overshoot > undershoot))) {
      out.push(current);
      current = sentence;
    } else current = joined;
  }
  if (current) out.push(current);
  return out;
}

function splitParagraph(paragraph: string, minParts: number): string[] {
  const sentences = Array.from(sentenceSegmenter.segment(paragraph), s => s.segment.trim()).filter(Boolean);
  if (sentences.length < 2) return [paragraph];
  return packSentences(sentences, Math.min(sentences.length, Math.max(minParts, Math.ceil(codepoints(paragraph) / PARAGRAPH_MAX))));
}

/**
 * Mechanical layout for writer output, applied before validation: single line breaks become blank-line
 * paragraph breaks, a long single block or an over-long paragraph is split at sentence ends, and surplus
 * short paragraphs are merged down to four. Words and their order never change; what cannot be fixed
 * this way (one sentence over the limit) is left for postLayoutErrors to reject.
 */
export function autoParagraphs(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  let paragraphs = normalized.split(/[\t ]*\n[\t \n]*/).map(p => p.trim()).filter(Boolean);
  if (paragraphs.length === 1 && codepoints(normalized) >= PARAGRAPH_FROM) paragraphs = splitParagraph(paragraphs[0], 2);
  else paragraphs = paragraphs.flatMap(p => (codepoints(p) > PARAGRAPH_MAX ? splitParagraph(p, 2) : [p]));
  while (paragraphs.length > PARAGRAPHS_MAX) {
    let best = -1;
    for (let i = 0; i < paragraphs.length - 1; i++) {
      const size = codepoints(paragraphs[i]) + 1 + codepoints(paragraphs[i + 1]);
      if (size <= PARAGRAPH_MAX && (best < 0 || size < codepoints(paragraphs[best]) + 1 + codepoints(paragraphs[best + 1]))) best = i;
    }
    if (best < 0) break;
    paragraphs.splice(best, 2, `${paragraphs[best]} ${paragraphs[best + 1]}`);
  }
  return paragraphs.join('\n\n');
}

/** Layout rules for a published post written by the post writer (not for replies). */
export function postLayoutErrors(text: string): string[] {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  const paragraphs = normalized.split(/\n[\t ]*\n+/).map(p => p.trim()).filter(Boolean);
  const errors: string[] = [];
  if (codepoints(normalized) >= 160 && paragraphs.length < 2) errors.push('Разделите текст от 160 знаков минимум на два абзаца пустой строкой.');
  if (paragraphs.length > 4) errors.push('Сократите текст до четырёх абзацев максимум.');
  if (paragraphs.some(p => codepoints(p) > 220)) errors.push('Разделите длинный абзац: максимум 220 знаков в каждом.');
  if (countEmojis(normalized) < 1) errors.push('Добавьте один уместный эмодзи по смыслу.');
  const first = Array.from(segmenter.segment(normalized))[0]?.segment || '';
  if (emoji.test(first)) errors.push('Не начинайте пост с эмодзи.');
  return errors;
}
