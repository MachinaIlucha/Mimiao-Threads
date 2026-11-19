import type { Format } from '../../shared/formats.js';

export interface Example { text: string; views: number; theme: string | null }

/**
 * The account's own strongest posts per format, read from Threads Insights on 2026-11-19 (last 30 days).
 * They show the writer the specificity readers respond to. Product notes have no example on purpose:
 * past product posts cite features the writer must not reuse without confirmed knowledge.
 */
export const SEED_EXAMPLES: Readonly<Record<Format, readonly Example[]>> = {
  dilemma: [
    { theme: 'rescheduling', views: 516, text: 'Репетитори, учень просить перенести заняття на неділю ввечері, а ви не працюєте у вихідні. Ви ставите його у виняток чи тримаєте свій графік?' },
    { theme: 'price-raise', views: 320, text: 'Репетитори, у вас бувало, що учень улітку йде на канікули, а восени повертається й просить стару ціну, бо «ви ж не працювали з ним ці три місяці»? Ви тримаєте ціну чи переглядаєте?' },
  ],
  question: [
    { theme: 'lesson-materials', views: 285, text: 'Репетитори, як ви готуєте матеріал до заняття: роздруковуєте, пишете від руки чи тримаєте все на екрані? 📝\n\nМені цікаво, що реально економить час, а що лише здається зручним.' },
    { theme: 'admin-role', views: 149, text: 'Власники шкіл, хто відповідає на нову заявку, коли адміністратор уже закінчив роботу?\n\nЧекаєте ранку чи маєте чергового? Цікаво, як це організовано в команді з кількох викладачів.' },
  ],
  story: [
    { theme: 'payment-delay', views: 318, text: 'Репетиторка розповіла: учень займається пів року, і мама попросила перенести оплату на тиждень пізніше, бо «зарплата затримується, але ми точно заплатимо».\n\nВона погодилася. Через тиждень тиша, через два теж, а учень спокійно ходить на заняття.\n\nВи б нагадали про борг чи чекали, поки заплатять самі?' },
  ],
  opinion: [
    { theme: 'hiring-teachers', views: 241, text: 'Власники шкіл, мені здається, що найкращий викладач для маленької школи не той, хто найсильніше знає предмет, а той, хто вчасно пише батькам сам, без нагадувань.\n\nЗгодні?' },
  ],
  useful: [
    { theme: 'new-leads', views: 190, text: 'Власники шкіл, ось короткий шаблон передачі заявки колезі:\n\nПредмет і мета: …\nЗручний час: …\nЩо вже обговорили: …\nНаступна дія та відповідальний: …\n\nМожна скопіювати в робочий чат і пристосувати до своєї школи.' },
    { theme: 'teacher-leaves', views: 165, text: 'Власники шкіл, до списку справ при завершенні співпраці з викладачем можна додати перевірку доступів.\n\nРобоча пошта, спільні таблиці, папки з матеріалами, кабінет школи. Перевірте кожен пункт окремо, включно з файлами, які колись надіслали особистим посиланням.' },
  ],
  product: [],
};

/** Up to `limit` example texts of `format`, never from the brief's own theme. Measured best posts win once there are enough of them. */
export function examplesFor(format: Format, theme: string | null, limit = 2, measured?: Partial<Record<Format, readonly { text: string; theme: string | null }[]>>): string[] {
  const pool = (measured?.[format] ?? []).filter(example => example.theme !== theme);
  if (pool.length >= limit) return pool.slice(0, limit).map(example => example.text);
  return SEED_EXAMPLES[format].filter(example => example.theme !== theme).slice(0, limit).map(example => example.text);
}
