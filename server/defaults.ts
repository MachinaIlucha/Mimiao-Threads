import type { Settings } from '../shared/types.js';
import { POSTS_PER_DAY, DAYS_PER_WEEK } from '../shared/cadence.js';
export const defaults: Settings = {
 paused: true, model: 'deepseek-flash', timezone: 'Europe/Kyiv', dailyCount: POSTS_PER_DAY, weeklyCount: DAYS_PER_WEEK, adaptive: false, autoComment: false, commentsPerDay: 5,
 startedAt: new Date().toISOString(), researchEnabled: true,
 replyKeywords: ['репетитори','репетиторка','мої учні','батьки учнів','домашка','на уроці','викладачка','власниця школи','мовна школа','НМТ'],
 keywords: ['CRM для школи','СРМ для школи','власники шкіл','облік оплат','перенесення занять','заміна CRM','Optimate','Voopty'],
 profiles: ['optimate.online','voopty_erp','keycrmapp','oleh.hrytsyniak','_sstacie_','anastasiia.kinga'], forbidden: ['Найкраща CRM','гарантуємо результат','повністю автоматизує школу'], preferred: [],
 knowledge: 'Mimiao — CRM для приватних шкіл додаткової освіти, навчальних центрів і репетиторів різних предметів. Основна комерційна аудиторія — власники шкіл із 2–5 викладачами. Пробний період: 14 днів без картки. Сайт: https://mimiao.online. Автор Threads — Ілля, засновник і розробник, не викладач. Будь-які додаткові функції потребують підтвердження власника.',
 voice: 'Українська мова. Живий розмовний голос Іллі, з повагою на «ви», як розмова з колегою в чаті. Один допис: одна думка. Теми з щоденної роботи репетиторів і приватних шкіл: учні, батьки, уроки, розклад, гроші, команда, власний час. Ілюстративні ситуації можна вигадувати, але без імен, міст і назв шкіл. Не писати від імені викладача: Ілля засновник і розробник. Не вигадувати функції, ціни, статистику, клієнтів і відгуки Mimiao. Без заголовків, Markdown і хештегів. Один або два емодзі. До 500 знаків.'
};
