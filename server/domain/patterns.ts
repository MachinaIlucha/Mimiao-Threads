export type Opening = 'retold' | 'address' | 'quote' | 'number' | 'question' | 'statement';
export type Ending = 'agree' | 'binary' | 'question' | 'statement';
export const OPENINGS: readonly Opening[] = ['retold', 'address', 'quote', 'number', 'question', 'statement'];
export const ENDINGS: readonly Ending[] = ['agree', 'binary', 'question', 'statement'];

/** Descriptions sent to the writer for requested and banned patterns. */
export const OPENING_RULES: Readonly<Record<Opening, string>> = {
  retold: 'Пересказ от того, кто рассказал: «Репетиторка розповіла:», «Пише власниця школи:»',
  address: 'Обращение к аудитории с запятой: «Репетитори,», «Викладачі,», «Власники шкіл,»',
  quote: 'Сразу с реплики в кавычках «…»',
  number: 'С конкретного числа: сумма в гривнах, количество, время или дата',
  question: 'С короткого прямого вопроса без обращения',
  statement: 'С короткого утверждения о ситуации, без обращения, без пересказа и без вопроса',
};
export const ENDING_RULES: Readonly<Record<Ending, string>> = {
  agree: 'Короткое приглашение возразить, например «Згодні?»',
  binary: 'Вопрос с двумя вариантами ответа: «… чи …?»',
  question: 'Открытый вопрос об опыте или практике читателя, не вида «… чи …?»',
  statement: 'Короткий вывод или наблюдение без вопроса',
};

const LEADING = /^[\s\p{Extended_Pictographic}\u{FE0F}\u{200D}]+/u;
const TRAILING = /[\s\p{Extended_Pictographic}\u{FE0F}\u{200D}]+$/u;
const ADDRESS = /^(репетитори|репетиторки|вчителі|викладачі|колеги|власники шкіл|власниці шкіл|власники навчальних центрів|власники студій|адміністратори|батьки)\s*[,!]/iu;
const TELLER = /(репетитор|власник|власниц|викладач|вчител|знайом|колег|адміністратор|методист)/iu;
const TELL = /(розповіл|розповів|розповіда|розказал|розказав|розказує|пише|написал|написав|поділил|поділився|ділиться)/iu;

/** Text up to and including the first sentence terminator or line break. */
export function firstSentence(text: string): string {
  const t = text.replace(/\r\n?/g, '\n').replace(LEADING, '');
  const match = t.match(/^[\s\S]*?(?:[.!?…](?=\s|$)|\n|$)/u);
  return (match ? match[0] : t).trim();
}

/** The last sentence of the last non-empty line, ignoring trailing emoji and whitespace. */
export function lastSentence(text: string): string {
  const t = text.replace(/\r\n?/g, '\n').replace(TRAILING, '').trim();
  const lines = t.split('\n').map(line => line.trim()).filter(Boolean);
  const lastLine = lines.length ? lines[lines.length - 1] : '';
  const parts = lastLine.split(/(?<=[.!?…])\s+/u).map(part => part.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : lastLine;
}

export function openingOf(text: string): Opening {
  const t = text.replace(/\r\n?/g, '\n').replace(LEADING, '').trim();
  if (ADDRESS.test(t)) return 'address';
  const head = t.split(/\s+/).slice(0, 6).join(' ');
  if (TELLER.test(head) && TELL.test(head)) return 'retold';
  if (/^[«"„“]/u.test(t)) return 'quote';
  if (/^\d/u.test(t)) return 'number';
  if (firstSentence(t).endsWith('?')) return 'question';
  return 'statement';
}

export function endingOf(text: string): Ending {
  const last = lastSentence(text);
  if (!last.endsWith('?')) return 'statement';
  if (/згодн|згоден|згодна/iu.test(last) && [...last].length <= 40) return 'agree';
  if (/^чи\s/iu.test(last) || /[^,\s]\s+чи\s/iu.test(last)) return 'binary';
  return 'question';
}

/** True when one of the first three sentences names a teller together with a telling verb, as in
 * «Викладачка англійської розповіла про перше заняття». Stories must not invent a narrator (owner, 2026-11-23). */
export function retellsNarrator(text: string): boolean {
  const sentences = text.replace(/\r\n?/g, '\n').split(/(?<=[.!?…])\s+|\n+/u).map(s => s.trim()).filter(Boolean).slice(0, 3);
  return sentences.some(sentence => TELLER.test(sentence) && TELL.test(sentence));
}
