import type { Opening, Ending } from '../../domain/patterns.js';
import { firstSentence, lastSentence } from '../../domain/patterns.js';
import { countEmojis, threadLayoutErrors } from '../../domain/thread-layout.js';

export const CYRILLIC = /[\u0400-\u04FF]/u;
const LEADING = /^[\s\p{Extended_Pictographic}\u{FE0F}\u{200D}]+/u;
const TELLER = /\b(tutor|teacher|student|learner|friend|classmate|colleague|someone)\b/i;
const TELL = /\b(told|tells|said|says|wrote|writes|shared|shares|asked)\b/i;
const DASH_MESSAGE = 'Стиль: перепишите текст без тире.';

export function englishLanguageErrors(text: string): string[] { return CYRILLIC.test(text) ? ['Проверьте английский язык: в тексте кириллица'] : []; }
export function isEnglishText(text: string): boolean { return /[A-Za-z]{3}/.test(text) && !CYRILLIC.test(text); }
/** Dashes in English prose: em/en dashes and a lone hyphen between spaces. Digit ranges and hyphenated words are fine. */
export function englishDash(text: string | undefined): boolean {
  if (!text) return false;
  const prose = text.replace(/https?:\/\/\S+/g, '');
  return /[‒–—―⸺⸻]/u.test(prose) || /(?:^|\s)[-‐‑](?=\s|$)/u.test(prose);
}

export function englishPatterns(addressNouns: readonly string[]): { openingOf(text: string): Opening; endingOf(text: string): Ending; retellsNarrator(text: string): boolean } {
  const address = new RegExp(`^(?:${addressNouns.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\s*[,!]`, 'iu');
  return {
    openingOf(text) {
      const t = text.replace(/\r\n?/g, '\n').replace(LEADING, '').trim();
      if (address.test(t)) return 'address';
      const head = t.split(/\s+/).slice(0, 6).join(' ');
      if (TELLER.test(head) && TELL.test(head)) return 'retold';
      if (/^["“«‘]/u.test(t)) return 'quote';
      if (/^\d/u.test(t)) return 'number';
      if (firstSentence(t).endsWith('?')) return 'question';
      return 'statement';
    },
    endingOf(text) {
      const last = lastSentence(text);
      if (!last.endsWith('?')) return 'statement';
      if (/\b(agree|right|thoughts)\b/i.test(last) && [...last].length <= 40) return 'agree';
      if (/\bor\b/i.test(last)) return 'binary';
      return 'question';
    },
    retellsNarrator(text) {
      const sentences = text.replace(/\r\n?/g, '\n').split(/(?<=[.!?…])\s+|\n+/u).map(s => s.trim()).filter(Boolean).slice(0, 3);
      return sentences.some(s => TELLER.test(s) && TELL.test(s));
    },
  };
}

export function englishCommentErrors(draft: string, mentionsProduct: (t: string) => boolean): string[] {
  const errors: string[] = [], sentences = draft.split(/[.!?…]+(?:\s+|$)/u).map(s => s.trim()).filter(Boolean).length;
  if (sentences === 0) errors.push('Комментарий пустой.'); else if (sentences > 4) errors.push('Комментарий: максимум четыре предложения.');
  if ([...draft].length > 300) errors.push('Комментарий: максимум 300 знаков.');
  if (countEmojis(draft) > 1) errors.push('Комментарий: максимум один эмодзи.');
  if (/https?:\/\/|www\.|[a-z0-9-]\s*(?:\.|\[\.\]|\(\.\)|\s+dot\s+)\s*[a-z]{2,}\b/iu.test(draft)) errors.push('Комментарий: без ссылок.');
  if (/(?:^|[^\p{L}\d_])@[\p{L}\d._]+/u.test(draft)) errors.push('Комментарий: без упоминаний аккаунтов.');
  if (!isEnglishText(draft)) errors.push('Комментарий: пишите по-английски.');
  if (/\b(dm|direct message|message me|text me|inbox)\b/i.test(draft)) errors.push('Комментарий: без приглашений в личные сообщения.');
  if (mentionsProduct(draft)) errors.push('Комментарий: без упоминания продукта.');
  if (/#[\p{L}\d_]+/u.test(draft)) errors.push('Комментарий: без хештегов.');
  return errors;
}

const voiceKinds = new Set(['post-writer', 'variant', 'reply', 'thread-reply']);
const checkedKinds = new Set(['variant', 'reply', 'thread-reply']);
/** Voice helpers for packs without Mimiao's communication documents. */
export function makeVoice({ heading, voice, dash, tone }: { heading: string; voice: string; dash: (text: string | undefined) => boolean; tone?: (text: string) => string[] }): { voiceInstruction(kind: string): string; clientVoiceErrors(kind: string, result: unknown): string[]; postTextErrors(text: string): string[] } {
  return {
    voiceInstruction: kind => voiceKinds.has(kind) ? `\n\n${heading}\n${voice}` : '',
    postTextErrors: text => [...(dash(text) ? [DASH_MESSAGE] : []), ...threadLayoutErrors(text), ...(tone?.(text) ?? [])],
    clientVoiceErrors(kind, result) {
      if (!checkedKinds.has(kind)) return [];
      const value = result as { text?: string; alternative?: string; draft?: string };
      const copy = kind === 'reply'
        ? [{ field: 'draft', text: value.draft }]
        : [{ field: 'text', text: value.text }, ...(typeof value.alternative === 'string' ? [{ field: 'alternative', text: value.alternative }] : [])];
      const errors = copy.some(p => dash(p.text)) ? [DASH_MESSAGE] : [];
      if (kind !== 'reply') for (const { field, text } of copy) errors.push(...threadLayoutErrors(text || '').map(error => `${field}: ${error}`));
      if (tone) for (const { field, text } of copy) errors.push(...tone(text || '').map(error => `${field}: ${error}`));
      return errors;
    },
  };
}
