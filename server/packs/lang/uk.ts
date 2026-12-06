import type { Opening, Ending } from '../../domain/patterns.js';
import { firstSentence, lastSentence } from '../../domain/patterns.js';
import { countEmojis } from '../../domain/thread-layout.js';

const LEADING = /^[\s\p{Extended_Pictographic}\u{FE0F}\u{200D}]+/u;
const TELL = /(розповіл|розповів|розповіда|розказал|розказав|розказує|пише|написал|написав|поділил|поділився|ділиться)/iu;

export function ukrainianLanguageErrors(text: string): string[] { return /[ыэъё]/i.test(text) ? ['Проверьте украинский язык'] : []; }
export function isUkrainianText(text: string): boolean { return /[іїєґ]/iu.test(text) && !/[ыэъё]/iu.test(text); }
export function ukrainianDash(text: string | undefined): boolean {
  if (!text) return false;
  const prose = text.replace(/https?:\/\/\S+/g, '');
  return /[‒-―⸺⸻]|(?:^|\s)[-‐‑](?=\s|$)|\d[-‐‑]\d/u.test(prose);
}

export function ukrainianPatterns(addressNouns: readonly string[], tellers: RegExp): { openingOf(text: string): Opening; endingOf(text: string): Ending; retellsNarrator(text: string): boolean } {
  const address = new RegExp(`^(?:${addressNouns.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\s*[,!]`, 'iu');
  return {
    openingOf(text) {
      const t = text.replace(/\r\n?/g, '\n').replace(LEADING, '').trim();
      if (address.test(t)) return 'address';
      const head = t.split(/\s+/).slice(0, 6).join(' ');
      if (tellers.test(head) && TELL.test(head)) return 'retold';
      if (/^[«"„“]/u.test(t)) return 'quote';
      if (/^\d/u.test(t)) return 'number';
      if (firstSentence(t).endsWith('?')) return 'question';
      return 'statement';
    },
    endingOf(text) {
      const last = lastSentence(text);
      if (!last.endsWith('?')) return 'statement';
      if (/згодн|згоден|згодна/iu.test(last) && [...last].length <= 40) return 'agree';
      if (/^чи\s/iu.test(last) || /[^,\s]\s+чи\s/iu.test(last)) return 'binary';
      return 'question';
    },
    retellsNarrator(text) {
      const sentences = text.replace(/\r\n?/g, '\n').split(/(?<=[.!?…])\s+|\n+/u).map(s => s.trim()).filter(Boolean).slice(0, 3);
      return sentences.some(s => tellers.test(s) && TELL.test(s));
    },
  };
}

export function ukrainianCommentErrors(draft: string, mentionsProduct: (t: string) => boolean): string[] {
  const errors: string[] = [], sentences = draft.split(/[.!?…]+(?:\s+|$)/u).map(s => s.trim()).filter(Boolean).length;
  if (sentences === 0) errors.push('Комментарий пустой.'); else if (sentences > 4) errors.push('Комментарий: максимум четыре предложения.');
  if ([...draft].length > 300) errors.push('Комментарий: максимум 300 знаков.');
  if (countEmojis(draft) > 1) errors.push('Комментарий: максимум один эмодзи.');
  if (/https?:\/\/|www\.|[a-z0-9-]\s*(?:\.|\[\.\]|\(\.\)|\s+dot\s+)\s*[a-z]{2,}\b|[\p{L}\d-]\.(?:укр|рф)(?![\p{L}\d])/iu.test(draft)) errors.push('Комментарий: без ссылок.');
  if (/(?:^|[^\p{L}\d_])@[\p{L}\d._]+/u.test(draft)) errors.push('Комментарий: без упоминаний аккаунтов.');
  if (!/[іїєґ]/i.test(draft)) errors.push('Комментарий: пишите по-украински.');
  if (/дірект|директ|direct|\bdm\b|в особист|у особист|пишіть мені|напишіть мені/iu.test(draft)) errors.push('Комментарий: без приглашений в личные сообщения.');
  if (mentionsProduct(draft)) errors.push('Комментарий: без упоминания продукта.');
  if (/#[\p{L}\d_]+/u.test(draft)) errors.push('Комментарий: без хештегов.');
  return errors;
}
