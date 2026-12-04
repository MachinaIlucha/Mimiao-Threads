const segmenter = new Intl.Segmenter('uk', { granularity: 'grapheme' });
const emoji = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;

export function countEmojis(text: string): number {
  return Array.from(segmenter.segment(text)).filter(({ segment }) => emoji.test(segment)).length;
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

const codepoints = (text: string) => Array.from(text).length;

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
