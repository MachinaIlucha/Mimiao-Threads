import type { Theme, Audience } from '../domain/themes.js';
import type { Format } from '../../shared/formats.js';

const D: Format = 'dilemma', Q: Format = 'question', S: Format = 'story', O: Format = 'opinion', U: Format = 'useful', P: Format = 'product';
type Angle = readonly [key: string, seed: string];
const t = (key: string, label: string, audience: Audience, formats: readonly Format[], seed: string, angles: readonly [Angle, Angle, Angle, Angle]): Theme =>
  ({ key, label, audience, formats, seed, angles: angles.map(([k, s]) => ({ key: k, seed: s })) });

/** The scenario matrix of the English Mimiao account: tutors and small private schools in English-speaking countries. */
export const MIMIAO_EN_THEMES: readonly Theme[] = [
  t('missed-lesson-charge', 'Списывать ли пропущенное занятие', 'both', [D, S, O, U, P], 'A student misses a lesson and the parent asks not to be charged for it.', [
    ['last-minute-text', 'The parent texts an hour before the lesson that the child is too tired to come and asks to skip the charge.'],
    ['third-miss', 'It is the third missed lesson this term and the parent still expects the slot to stay free.'],
    ['goodwill-once', 'You waive the charge once as goodwill and the parent starts to expect it every time.'],
    ['written-rule', 'A short written rule about missed lessons ends the awkward conversation before it starts.'],
  ]),
  t('payment-delay', 'Отложенная оплата', 'tutor', [D, S, O, U], 'A parent asks to pay later while the lessons continue as usual.', [
    ['next-friday', 'The parent promises to pay next Friday, and you have heard that date before.'],
    ['three-weeks', 'Three weeks of lessons are unpaid and you still have not found the right words to ask.'],
    ['teach-or-pause', 'You wonder whether to keep teaching or pause the lessons until the payment arrives.'],
    ['upfront-rule', 'A new rule to pay before the first lesson of the month changes how the conversation feels.'],
  ]),
  t('rescheduling', 'Переносы занятий', 'tutor', [D, S, U, P], 'A parent asks to move the lesson to another time on the same day.', [
    ['two-hours-before', 'The request arrives two hours before the lesson, when your next slot is already full.'],
    ['third-move', 'The same student has moved the lesson for the third week in a row.'],
    ['free-slot-hunt', 'You scroll through your week to find a free hour that suits both of you.'],
    ['one-move-rule', 'You allow one free move per month and charge for any other.'],
  ]),
  t('price-raise', 'Повышение цены', 'tutor', [D, O, U], 'You want to raise your rate for students who have been with you for years.', [
    ['old-rate', 'A student still pays the rate from four years ago, which is now $20 below your new one.'],
    ['how-to-tell', 'You wonder how to announce the new rate without it sounding like an apology.'],
    ['lose-one', 'You are afraid one family will leave if you raise the price by $5.'],
    ['new-students-only', 'You raise the price for new students only and keep the old rate for everyone else.'],
  ]),
  t('prepaid-packages', 'Пакеты с предоплатой', 'tutor', [D, O, U, P], 'A tutor weighs a monthly package paid upfront against paying lesson by lesson.', [
    ['eight-lessons', 'A package of eight lessons for $240 paid on the first day of the month.'],
    ['unused-lessons', 'A parent paid for a package and two lessons are still unused when the month ends.'],
    ['simple-for-parents', 'Parents like paying once, but you worry that a package feels like a big commitment.'],
    ['tracking-balance', 'Keeping track of how many lessons are left in each package gets harder with every student.'],
  ]),
  t('trial-lesson', 'Пробное занятие', 'both', [D, Q, O], 'A tutor decides between offering a free trial lesson and charging a small fee for it.', [
    ['free-no-show', 'Three students booked a free trial this week and none of them showed up.'],
    ['half-price', 'A trial lesson at half price attracts families who actually plan to stay.'],
    ['trial-plan', 'You use the trial lesson to build a short plan for the student rather than to impress them.'],
    ['trial-follow-up', 'You wonder what to send a parent after a trial lesson, and how soon.'],
  ]),
  t('late-night-messages', 'Сообщения родителей ночью', 'both', [D, S, U], 'A parent writes at 11 pm and expects an answer before morning.', [
    ['read-receipt', 'The parent sees that you read the message and gets worried when there is no reply.'],
    ['office-hours', 'You tell parents you answer messages between 9 am and 7 pm, and see how they take it.'],
    ['auto-answer', 'You write one calm answer in the morning that covers three late messages at once.'],
    ['phone-off', 'You turn your phone off at 9 pm for the first time and wonder what you missed.'],
  ]),
  t('progress-report', 'Отчёт о прогрессе', 'both', [U, Q, P], 'A parent asks what the child has actually learned this month.', [
    ['vague-answer', 'You answer that the child is doing fine and the parent wants more than that.'],
    ['three-lines', 'A monthly report of three lines: what we covered, what was hard, what is next.'],
    ['before-the-question', 'You send the update before the parent has to ask for it.'],
    ['remembering-details', 'By the end of the month you cannot remember what you covered in the first week.'],
  ]),
  t('homework-not-done', 'Домашка не сделана', 'tutor', [S, D, Q], 'It is the third week in a row without homework, and the lesson turns into a repeat of the last one.', [
    ['kitchen-table', 'The student says the homework was on the kitchen table and nobody had time to do it.'],
    ['ask-parent', 'You wonder whether to bring it up with the parent or leave it between you and the student.'],
    ['shorter-task', 'You cut the homework to ten minutes and see if that is the real obstacle.'],
    ['lesson-time', 'You start doing the homework during the lesson because there is no other time for it.'],
  ]),
  t('student-quits', 'Ученик уходит без предупреждения', 'both', [S, O, U], 'A student stops coming to lessons without a word.', [
    ['no-reply', 'You send two messages and get no reply from the parent.'],
    ['after-two-years', 'The student leaves after two years and you only find out from an empty slot.'],
    ['exit-question', 'You ask one short question at the end: what could we have done better?'],
    ['empty-calendar', 'Two students leave in the same month and your Tuesday calendar looks half empty.'],
  ]),
  t('lesson-materials', 'Материалы к занятию', 'tutor', [Q, U], 'A tutor spends an hour before each lesson preparing and finding materials.', [
    ['folder-chaos', 'Worksheets are spread over a laptop, a phone, an email inbox and a paper folder.'],
    ['reuse', 'You write a good worksheet once and cannot find it when the next student needs it.'],
    ['prep-time', 'You spend 45 minutes preparing a 60 minute lesson and wonder if that is normal.'],
    ['share-with-parents', 'You send materials to the parent after the lesson, and everyone has a different way to do it.'],
  ]),
  t('online-or-in-person', 'Онлайн или очно', 'tutor', [D, Q, O], 'A tutor thinks about moving students online or keeping the lessons in person.', [
    ['commute-time', 'You spend two hours a day travelling between students and only teach four.'],
    ['screen-fatigue', 'After five online lessons in a row, your eyes and your patience are gone.'],
    ['parents-prefer', 'Some parents prefer online for convenience while others insist on a real table and a pencil.'],
    ['rate-gap', 'You wonder whether an online lesson should cost the same as an in-person one.'],
  ]),
  t('group-or-individual', 'Группа или индивидуально', 'both', [D, O, Q], 'A tutor or school decides between a group class and one-to-one lessons.', [
    ['four-students', 'A group of four pays $25 each, while one student alone pays $50 for the same hour.'],
    ['uneven-levels', 'In a group of five, one student is far ahead and another is lost.'],
    ['group-fills-late', 'A group needs six students to run and you have four so far.'],
    ['switch-format', 'A student asks to move from a group to one-to-one lessons mid-term.'],
  ]),
  t('room-double-booked', 'Двойное бронирование кабинета', 'school', [S, U, P], 'Two teachers are booked into the same room at the same hour.', [
    ['parents-waiting', 'Two families arrive at 4 pm and find the door of the same room occupied.'],
    ['whiteboard-schedule', 'The room schedule lives on a whiteboard and someone has wiped half of it.'],
    ['swap-in-minutes', 'The administrator has five minutes to find another free room.'],
    ['one-calendar', 'Teachers keep their own calendars, and nobody has the full picture of the rooms.'],
  ]),
  t('teacher-absent', 'Преподаватель заболел', 'school', [S, U, P], 'A teacher drops out an hour before the lesson and the students are already on the way.', [
    ['message-families', 'You need to message eight families in thirty minutes.'],
    ['cover-teacher', 'Another teacher could cover the lesson, but you do not know who is free.'],
    ['makeup-slots', 'Every cancelled lesson needs a makeup slot that suits the teacher, the room and the family.'],
    ['fair-pay', 'You wonder how the teacher is paid for a lesson that never happened.'],
  ]),
  t('hiring-teachers', 'Найм преподавателей', 'school', [O, Q, D], 'A small school owner decides what matters most when hiring a new teacher.', [
    ['demo-lesson', 'A candidate with great reviews gives a flat demo lesson.'],
    ['experience-or-warmth', 'Ten years of experience against a young teacher the kids immediately like.'],
    ['trial-month', 'You offer a paid trial month before a permanent contract.'],
    ['parents-feedback', 'You ask parents for feedback about a new teacher after three weeks.'],
  ]),
  t('teacher-pay', 'Оплата преподавателям', 'school', [D, O, U, P], 'A school owner thinks about paying teachers per lesson versus a fixed salary, and about counting it right.', [
    ['per-lesson-rate', 'A teacher earns $18 per lesson and at the end of the month nobody agrees on the lesson count.'],
    ['salary-slow-month', 'A fixed salary feels safe for the teacher but hurts in a slow month.'],
    ['cancelled-lessons', 'A lesson cancelled by the parent at the last minute is still paid to the teacher.'],
    ['month-end-math', 'On the last day of the month you spend two evenings counting lessons for every teacher.'],
  ]),
  t('new-inquiries', 'Новые заявки', 'school', [U, Q, P], 'An inquiry arrives at 10 pm and nobody answers until the next morning.', [
    ['first-hour', 'The parent has already messaged two other schools by the time you reply.'],
    ['where-do-they-write', 'Inquiries come in by phone, email, Instagram and a contact form, and nobody keeps a list.'],
    ['quick-template', 'A short first reply with two questions gets more answers than a long one with a price list.'],
    ['follow-up-gap', 'A parent asked about prices a month ago and no one ever followed up.'],
  ]),
  t('front-desk', 'Администратор', 'school', [Q, O, D], 'A small school owner wonders when to hire the first administrator.', [
    ['owner-answers-phone', 'The owner answers calls between lessons and teaches with a phone in the pocket.'],
    ['part-time-hire', 'A part-time administrator for four hours a day costs about as much as one extra student group earns.'],
    ['what-to-hand-over', 'You are not sure which tasks to hand over first: calls, payments or schedules.'],
    ['without-admin', 'A school with three teachers manages without an administrator, and you want to know how.'],
  ]),
  t('spreadsheet-chaos', 'Таблицы вместо системы', 'school', [S, O, P], 'Three spreadsheets show three different balances for the same student.', [
    ['two-versions', 'Two teachers keep their own attendance sheets and the numbers do not match at the end of the month.'],
    ['broken-formula', 'One accidentally deleted formula changes every balance in the file.'],
    ['sheet-in-chat', 'The latest version of the spreadsheet is somewhere in a chat from last spring.'],
    ['only-one-person', 'Only one person understands the spreadsheet and she is going on holiday.'],
  ]),
  t('switching-systems', 'Переход на CRM', 'school', [D, O, P], 'A school owner worries about moving years of history out of spreadsheets.', [
    ['old-data', 'There are four years of attendance in old files and you wonder if any of it is worth moving.'],
    ['start-fresh', 'Starting fresh in September feels easier than cleaning up the old data.'],
    ['teachers-resist', 'The teachers are used to their notebooks and see a new system as extra work.'],
    ['one-weekend', 'You set aside one weekend to move everything over and it takes a week.'],
  ]),
  t('unpaid-balances', 'Долги учеников', 'both', [U, S, P], 'You need to know who still owes for last month, and how you find out.', [
    ['memory-based', 'You rely on memory to know who paid, and you forget one family for two months.'],
    ['awkward-reminder', 'A short and polite payment reminder sounds easier to send than you thought.'],
    ['monthly-check', 'You check balances on the first of every month before anything else.'],
    ['small-amounts', 'Five small unpaid amounts of $30 add up to a full week of lessons.'],
  ]),
  t('cancellation-policy', 'Правила отмены', 'tutor', [U, D, O], 'A tutor writes down a 24-hour cancellation rule for all families.', [
    ['first-enforcement', 'The first time you charge for a late cancellation feels worse than expected.'],
    ['exceptions', 'You are not sure whether illness should be an exception to the rule.'],
    ['send-it-once', 'You send the rule to every parent once, in writing, at the start of the term.'],
    ['rule-for-friends', 'A family you like breaks the rule and you hesitate to apply it.'],
  ]),
  t('summer-break', 'Летний перерыв', 'tutor', [D, O, Q], 'Students vanish for the summer and come back in September.', [
    ['income-dip', 'Your income drops by half in July and August while the bills stay the same.'],
    ['hold-the-slot', 'Some parents ask you to hold the Tuesday slot for them until autumn.'],
    ['summer-intensive', 'You run a two-week intensive in August for students who want a head start.'],
    ['september-calendar', 'In September everyone wants the same afternoon slots again.'],
  ]),
  t('exam-season', 'Сезон экзаменов', 'tutor', [S, Q, U], 'Every student wants extra lessons in the same two weeks before the exams.', [
    ['one-evening-left', 'You have one free evening left and six requests for it.'],
    ['raise-the-rate', 'You wonder if it is fair to charge more for exam week lessons.'],
    ['sunday-lessons', 'You say yes to a Sunday lesson and regret it by Saturday.'],
    ['waiting-list', 'You keep a short waiting list and tell families early who can be fitted in.'],
  ]),
  t('sibling-discounts', 'Скидки для братьев и сестёр', 'both', [D, O], 'A parent asks for a discount for the second child in the family.', [
    ['ten-percent', 'The parent asks for 10 percent off the second child and says other schools do it.'],
    ['same-slot', 'Two siblings take lessons back to back, which actually saves you a trip.'],
    ['fairness', 'Other families notice that one family pays less and ask why.'],
    ['alternative-perk', 'You offer a free extra lesson in the month instead of a lower price.'],
  ]),
  t('tutor-burnout', 'Выгорание', 'tutor', [O, Q, S], 'A tutor teaches forty lessons a week and has no free evenings.', [
    ['sunday-evening', 'On Sunday evening you already feel tired about the week that has not started yet.'],
    ['one-free-day', 'You block one weekday as a day off and defend it against every request.'],
    ['fewer-students', 'You consider dropping the three lowest paying students to get an evening back.'],
    ['admin-at-night', 'You teach until 8 pm and then spend an hour on messages, invoices and schedules.'],
  ]),
  t('first-employee', 'Первый сотрудник', 'school', [D, O, Q], 'A solo tutor reaches the moment of becoming a small school.', [
    ['too-many-students', 'You have turned down three new students this month because there are no hours left.'],
    ['trust-a-teacher', 'You are not sure you can trust another teacher with students you built up for years.'],
    ['who-pays-what', 'You wonder how much of the lesson fee a new teacher should receive.'],
    ['brand-or-you', 'Parents ask for you by name, not for the school you are trying to build.'],
  ]),
  t('referrals', 'Рекомендации', 'both', [Q, U, O], 'Most new students come from word of mouth, and nobody knows how to make it happen on purpose.', [
    ['ask-after-results', 'You ask for a recommendation right after a student passes an important test.'],
    ['thank-you-note', 'A short thank you message to a family who sent a friend feels better than a discount.'],
    ['no-ads', 'You have never paid for an ad and still have a waiting list.'],
    ['quiet-months', 'In a quiet month you wish you knew where the next student would come from.'],
  ]),
  t('colleagues', 'Коллеги и обмен опытом', 'both', [Q, O, D], 'A tutor wonders how to relate to other tutors and competitors in the same town.', [
    ['share-materials', 'Another tutor offers to swap worksheets and you hesitate.'],
    ['refer-students', 'You send a student to a colleague because their subject is outside your own.'],
    ['price-talk', 'A colleague asks what you charge and you are not sure whether to say.'],
    ['lonely-job', 'Tutoring is lonely work, and you rarely talk to anyone who does the same thing.'],
  ]),
];
