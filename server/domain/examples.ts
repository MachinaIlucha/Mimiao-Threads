import type { Format } from '../../shared/formats.js';
import { retellsNarrator } from './patterns.js';

export interface Example { text: string; views: number; theme: string | null; /** Key of the shape in SHAPES_BY_FORMAT the example is built on. */ shape?: string }

/**
 * Example posts per format, written for the hooks and shapes of devices.ts (2026-12-08). None opens with an address to
 * the audience: the old measured examples all did, and the writer copied it. `views` is 0: they are not measured posts.
 * Product notes have no example on purpose: a product example would cite features the writer must not reuse without confirmed knowledge.
 */
export const SEED_EXAMPLES: Readonly<Record<Format, readonly Example[]>> = {
  dilemma: [
    { theme: 'lateness', shape: 'where-is-the-line', views: 0, text: 'Запізнився на п\'ять хвилин. Наступного разу на десять, потім на двадцять ⏰\n\nЗаняття щоразу закінчується вчасно, бо далі інший учень. Де для вас межа, після якої про це вже треба говорити?' },
    { theme: 'weekend-boundaries', shape: 'either-or', views: 0, text: 'Субота, дев\'ята вечора. Мама учня повідомляє, що він може займатися тільки в неділю зранку 🙃\n\nВідмовити й ризикнути учнем чи раз на тиждень віддати свій вихідний?' },
  ],
  question: [
    { theme: 'lesson-materials', shape: 'habit-or-tool', views: 0, text: 'Мені цікаво, як це виглядає в житті, а не в ідеалі 🗂️\n\nДе насправді живуть ваші матеріали до уроків?' },
    { theme: 'messages-after-hours', shape: 'one-line-answer', views: 0, text: 'О котрій годині ви перестаєте відповідати батькам у месенджері? 🌙' },
  ],
  story: [
    { theme: 'homework-not-done', shape: 'two-lines', views: 0, text: '«Я все зробив, просто зошит лишився вдома».\n\n«Добре. Тоді розкажи своїми словами, що було в третьому завданні» 🙂\n\nПауза після цього тривала довше, ніж він витратив би на саме завдання.' },
    { theme: 'payment-delay', shape: 'one-message', views: 0, text: '«Зарплату затримали, заплатимо в п\'ятницю».\n\nП\'ятниця була три тижні тому. Заняття йдуть, дитина старається, і нагадувати про гроші вчетверте вже ніяково 💸\n\nА ви б після якого разу зупинили уроки?' },
  ],
  opinion: [
    { theme: 'hiring-teachers', shape: 'claim-and-reason', views: 0, text: 'Найкращий викладач для маленької школи не той, хто найсильніше знає предмет. А той, хто сам вчасно відповідає батькам, без нагадувань 📩\n\nЗгодні?' },
    { theme: 'price-raise', shape: 'would-stop', views: 0, text: 'Вибачатися за підвищення ціни не потрібно 🤝\n\nОдне спокійне повідомлення за місяць до зміни працює краще, ніж три абзаци пояснень і знижка «для своїх».' },
  ],
  useful: [
    { theme: 'rescheduling', shape: 'ready-message', views: 0, text: 'Коли урок просять перенести втретє за місяць, допомагає одне повідомлення 📝\n\n«Я переношу заняття, якщо знаю про це за добу. Цього разу перенесу, а надалі такий урок вважатиметься проведеним».\n\nКоротко, без докорів і без довгих пояснень.' },
    { theme: 'teacher-leaves', shape: 'three-steps', views: 0, text: 'Викладач іде зі школи. Перш ніж попрощатися, перевірте три речі 🔑\n\nДоступ до робочої пошти й спільних таблиць.\n\nПапки з матеріалами, якими ділилися особистим посиланням.\n\nЧати з батьками, де він досі адміністратор.' },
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
