import type { Format } from '../../shared/formats.js';
import { retellsNarrator } from './patterns.js';

export interface Example { text: string; views: number; theme: string | null; /** Key of the shape in SHAPES_BY_FORMAT the example is built on. */ shape?: string }

/**
 * Example posts per format, written for the hooks and shapes of devices.ts and rewritten on 2026-12-14 in the owner's voice:
 * calm, exact, complete sentences, no joking emoji; two of them close with a white heart. None opens with an address to
 * the audience. `views` is 0: they are not measured posts.
 * Product notes have no example on purpose: a product example would cite features the writer must not reuse without confirmed knowledge.
 */
export const SEED_EXAMPLES: Readonly<Record<Format, readonly Example[]>> = {
  dilemma: [
    { theme: 'lateness', shape: 'where-is-the-line', views: 0, text: 'Спершу п\'ять хвилин запізнення, наступного разу десять, згодом двадцять.\n\nЗаняття щоразу закінчується вчасно, бо далі чекає інший учень. Де для вас проходить межа, після якої про це вже варто поговорити?' },
    { theme: 'weekend-boundaries', shape: 'either-or', views: 0, text: 'Суботній вечір, дев\'ята година. Мама учня пише, що відтепер він може займатися лише в неділю зранку.\n\nВідмовити й, можливо, втратити учня чи щотижня віддавати свій єдиний вихідний?' },
  ],
  question: [
    { theme: 'lesson-materials', shape: 'habit-or-tool', views: 0, text: 'Матеріали до уроків рідко лежать там, де їм належить бути за задумом.\n\nМені справді цікаво: де вони живуть у вас насправді?' },
    { theme: 'messages-after-hours', shape: 'one-line-answer', views: 0, text: 'О котрій годині ваш робочий день закінчується і для повідомлень від батьків?' },
  ],
  story: [
    { theme: 'homework-not-done', shape: 'two-lines', views: 0, text: '«Я все зробив, просто зошит залишився вдома».\n\n«Гаразд. Тоді розкажи своїми словами, про що було третє завдання».\n\nПауза після цих слів тривала довше, ніж забрало б саме завдання.' },
    { theme: 'payment-delay', shape: 'one-message', views: 0, text: '«Зарплату затримали, розрахуємося в п\'ятницю».\n\nТа п\'ятниця минула три тижні тому. Заняття тривають, дитина старається, а нагадувати про гроші вчетверте стає дедалі ніяковіше.\n\nПісля якого нагадування ви зупинили б уроки?' },
  ],
  opinion: [
    { theme: 'hiring-teachers', shape: 'claim-and-reason', views: 0, text: 'Маленькій школі потрібен не той викладач, який найглибше знає предмет, а той, хто сам і вчасно відповідає батькам.\n\nЗнання можна наростити за рік. Уважність до людей або є, або її немає 🤍' },
    { theme: 'price-raise', shape: 'would-stop', views: 0, text: 'За підвищення ціни не потрібно вибачатися.\n\nОдне спокійне повідомлення за місяць до зміни говорить про повагу більше, ніж три абзаци пояснень і знижка «для своїх».' },
  ],
  useful: [
    { theme: 'rescheduling', shape: 'ready-message', views: 0, text: 'Коли заняття просять перенести втретє за місяць, достатньо одного повідомлення.\n\n«Я переношу заняття, якщо знаю про це за добу. Цього разу перенесу, а надалі такий урок вважатиметься проведеним».\n\nВоно коротке, без докорів і без довгих пояснень. Саме тому його чують 🤍' },
    { theme: 'teacher-leaves', shape: 'three-steps', views: 0, text: 'Перш ніж попрощатися з викладачем, який іде зі школи, варто спокійно перевірити три речі.\n\nДоступ до робочої пошти та спільних таблиць.\n\nПапки з матеріалами, якими ділилися за особистим посиланням.\n\nЧати з батьками, де він досі лишається адміністратором.' },
  ],
  product: [],
};

/**
 * Up to `limit` example texts of `format`, never from the brief's own theme and never retelling a narrator.
 * Measured posts win when there are at least `limit` of them (callers no longer pass any). Seed examples are rotated by
 * `rotation`, and examples built on the brief's own `shape` are left out when others exist, so the writer does not trace the example.
 */
export function examplesFor(format: Format, theme: string | null, limit = 2, measured?: Partial<Record<Format, readonly { text: string; theme: string | null }[]>>, seeds: Readonly<Record<Format, readonly Example[]>> = SEED_EXAMPLES, retells: (text: string) => boolean = retellsNarrator, rotation = 0, shape: string | null = null): string[] {
  const pool = (measured?.[format] ?? []).filter(example => example.theme !== theme && !retells(example.text));
  if (pool.length >= limit) return pool.slice(0, limit).map(example => example.text);
  const own = seeds[format].filter(example => example.theme !== theme && !retells(example.text));
  const other = own.filter(example => !shape || example.shape !== shape);
  const list = other.length ? other : own;
  if (!list.length) return [];
  const start = rotation % list.length;
  return [...list.slice(start), ...list.slice(0, start)].slice(0, limit).map(example => example.text);
}
