const segmenter = new Intl.Segmenter('uk', { granularity: 'grapheme' });
const emoji = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;
const codepoints = (text: string) => Array.from(text).length;

export function countEmojis(text: string): number {
  return Array.from(segmenter.segment(text)).filter(({ segment }) => emoji.test(segment)).length;
}

/** Most posts of a generated batch carry emoji; sensitive posts may stay without. */
export function threadBatchLayoutErrors(posts: readonly { text: string; alternative: string }[]): string[] {
  const minimum = Math.floor(posts.length * 0.75);
  return (['text', 'alternative'] as const)
    .filter(field => posts.filter(post => countEmojis(post[field]) > 0).length < minimum)
    .map(field => `План: добавьте один или два уместных эмодзи минимум в ${minimum} из ${posts.length} полей ${field}. Без эмодзи оставляйте только посты на чувствительные темы.`);
}

/** Inspect layout without changing the generated text or its line endings. */
export function threadLayoutErrors(text: string): string[] {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  const paragraphs = normalized.split(/\n[\t ]*\n+/).map(p => p.trim()).filter(Boolean);
  const errors: string[] = [];
  if (codepoints(normalized) >= 160 && paragraphs.length < 2) errors.push('Разделите текст от 160 знаков минимум на два абзаца пустой строкой.');
  if (paragraphs.length > 4) errors.push('Сократите текст до четырёх абзацев максимум.');
  if (paragraphs.some(p => codepoints(p) > 220)) errors.push('Разделите длинный абзац: максимум 220 знаков в каждом.');
  if (text.includes('\\n')) errors.push('Используйте настоящие переносы строк вместо буквальных символов \\n.');
  if (countEmojis(text) > 2) errors.push('Оставьте максимум два уместных эмодзи.');
  if (emoji.test(Array.from(segmenter.segment(normalized))[0]?.segment || '')) errors.push('Не начинайте пост с эмодзи.');
  return errors;
}
