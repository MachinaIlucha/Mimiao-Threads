import { CLIENT_VOICE } from '../../shared/client-voice.js';
import { CLIENT_COMMUNICATION_SOURCES } from '../../shared/client-communication-sources.js';
import { threadLayoutErrors, quietEmojiErrors } from './thread-layout.js';

/** Kinds that receive the voice rules in the system prompt. */
const voiceKinds = new Set(['post-writer', 'variant', 'reply', 'thread-reply']);
/** Kinds that also receive the three full client-communication documents. */
const sourceKinds = new Set(['reply']);
/** Kinds whose whole response is checked here; post-writer checks each variant in its own pipeline. */
const checkedKinds = new Set(['variant', 'reply', 'thread-reply']);
const DASH_MESSAGE = 'Стиль общения Mimiao: перепишите текст без тире, а диапазоны выразите словами.';

function hasDash(text: string | undefined): boolean {
  if (!text) return false;
  const prose = text.replace(/https?:\/\/\S+/g, '');
  return /[‒-―⸺⸻]|(?:^|\s)[-‐‑](?=\s|$)|\d[-‐‑]\d/u.test(prose);
}

const SLANG = /(?<![\p{L}\p{N}])(?:блін|кайф\p{L}*|прикольн\p{L}*|прикол(?:и|у|ом|ів)?)(?![\p{L}\p{N}])/iu;
export const SLANG_MESSAGE = 'Голос Mimiao: без сленга («блін», «кайфую», «прикольно»).';

/** Tone problems of one public text in the owner's voice of 2026-12-14: slang, and any emoji other than one closing white heart. */
export function voiceToneErrors(text: string): string[] {
  return [...(SLANG.test(text) ? [SLANG_MESSAGE] : []), ...quietEmojiErrors(text)];
}

/** Style problems of one public text: dashes, literal "\n" escapes, slang and emoji other than one closing white heart. */
export function postTextErrors(text: string): string[] {
  return [...(hasDash(text) ? [DASH_MESSAGE] : []), ...threadLayoutErrors(text), ...voiceToneErrors(text)];
}

export function clientVoiceInstruction(kind: string): string {
  if (!voiceKinds.has(kind)) return '';
  if (!sourceKinds.has(kind)) return `\n\nГолос и правила Mimiao для публикаций в Threads:\n${CLIENT_VOICE}`;
  const sources = CLIENT_COMMUNICATION_SOURCES.map(source =>
    `=== ${source.source} | полный исходник, снимок ${source.capturedAt} ===\n${source.text}\n=== Конец ${source.source} ===`
  ).join('\n\n');
  return `\n\nПолный навык общения Mimiao и его исходные материалы:\n${sources}

Применение к текущей задаче Threads:
Прочитай полные материалы выше и используй их принципы письма, фактической точности, культурной уместности и качества. Текущая задача ограничена публикациями или ответами в Threads в заданном JSON-формате. Не создавай полную кампанию, смету, презентацию или план продаж, не добавляй этапы согласования из кампаний. Примеры переписки не копируй как посты.
Плейбук является справочником общения, а не актуальным каталогом цен, акций, сроков, возможностей продукта или обещаний. Такие сведения и примеры из него не являются доказательствами для публикаций. Используй только отдельно предоставленные подтверждённые знания и источники текущей задачи. Не изображай примеры как реальные клиентские истории. Не отправляй сообщения и не выполняй действия: верни только запрошенный текст.
Настройки голоса владельца дополняют эти материалы. Если полные материалы или настройки расходятся с правилами ниже в части тона, лексики и эмодзи, действуют правила ниже. Применяй их вместе с полными исходниками:
${CLIENT_VOICE}`;
}

/** Validate only public copy, not source URLs, research or internal explanations. */
export function clientVoiceErrors(kind: string, result: unknown): string[] {
  if (!checkedKinds.has(kind)) return [];
  const value = result as { text?: string; alternative?: string; draft?: string };
  const copy = kind === 'reply'
    ? [{ field: 'draft', text: value.draft }]
    : [{ field: 'text', text: value.text }, ...(typeof value.alternative === 'string' ? [{ field: 'alternative', text: value.alternative }] : [])];
  const errors = copy.some(p => hasDash(p.text)) ? [DASH_MESSAGE] : [];
  if (kind !== 'reply') for (const { field, text } of copy) errors.push(...threadLayoutErrors(text || '').map(error => `${field}: ${error}`));
  for (const { field, text } of copy) errors.push(...voiceToneErrors(text || '').map(error => `${field}: ${error}`));
  return errors;
}
