-- Owner decision of 2026-12-14: the Mimiao pages speak in the new voice (docs/client-voice.md, voice version aesthetic-2026-12-14).
-- The change to a stored voice note is narrow, because the production note of @mimiao.crm holds rules that are not about
-- tone and must stay: where the discount and the site address may appear, the share of posts for tutors, the Solo plans.
--   1. A note that still equals an old pack default (Ukrainian or English Mimiao) becomes the new default.
--   2. Otherwise, in a note that holds the old tone sentence («Тепло, конкретно, ... короткі абзаци.»), only that sentence
--      is replaced by the new tone. Every other sentence stays as it is.
--   3. Any other note is not touched: the voice rules in code win over a stored note that contradicts them.
-- Facts, forbidden phrases and preferences are never changed. The file runs in every account schema and matches by text,
-- so a Zibao note is never touched. The previous text is kept in the journal, in an operations row of kind 'voice'
-- (details.previousVoice). To restore it:
--   UPDATE settings SET value=jsonb_set(value,'{voice}',(SELECT details->'previousVoice' FROM operations
--     WHERE kind='voice' AND details ? 'previousVoice' ORDER BY created_at DESC LIMIT 1)),updated_at=now() WHERE id=1;
WITH target AS (
 SELECT value->>'voice' AS previous,
  CASE
   WHEN value->>'voice'=$ukold$Українська мова. Живий розмовний голос Іллі, з повагою на «ви», як розмова з колегою в чаті. Один допис: одна думка. Теми з щоденної роботи репетиторів і приватних шкіл: учні, батьки, уроки, розклад, гроші, команда, власний час. Ілюстративні ситуації можна вигадувати, але без імен, міст і назв шкіл. Не писати від імені викладача: Ілля засновник і розробник. Не вигадувати функції, ціни, статистику, клієнтів і відгуки Mimiao. Без заголовків, Markdown і хештегів. Один або два емодзі. До 500 знаків.$ukold$ THEN $uk$Українська мова. Спокійний, уважний і точний голос Іллі, з повагою на «ви». Повні, плавні речення; настрій показано через деталь, а не названо. Один допис: одна думка. Теми з щоденної роботи репетиторів і приватних шкіл: учні, батьки, уроки, розклад, гроші, команда, власний час. Про якість продукту говорити через деталь і відчуття, без переліку функцій і без найвищих ступенів. Без сленгу, без тиску, без клікбейту. Не повчати викладачів, як правильно навчати, і не обіцяти педагогічних результатів. Особистий досвід і розмови з клієнтами лише з підтвердженим фактом. Не приклеювати CRM до кожного допису. Ілюстративні ситуації можна вигадувати, але без імен, міст і назв шкіл. Не писати від імені викладача: Ілля засновник і розробник. Не вигадувати функції, ціни, статистику, клієнтів і відгуки Mimiao. Без заголовків, Markdown і хештегів. Без емодзі або одне 🤍 наприкінці. До 500 знаків.$uk$
   WHEN value->>'voice'=$old$Natural, direct English on equal terms, like a chat with a colleague. For tutors and owners of small private schools. The author is Illia, the founder of Mimiao, not a teacher. Mostly about the product; a rare founder post from Illia, a Ukrainian developer. One everyday situation per post, short paragraphs, one or two emoji. Never invent product features, prices or results.$old$ THEN $en$Calm, exact English in complete sentences, written by someone with taste who is in no hurry. For tutors and owners of small private schools. The author is Illia, the founder of Mimiao, not a teacher. Mostly about the product; a rare founder post from Illia, a Ukrainian developer. One everyday situation per post. Quality is shown through one detail and the feeling of using the product, never through a feature list or a superlative. No slang, no hype, no pressure. No emoji, or one 🤍 at the very end. Never invent product features, prices or results.$en$
   WHEN position($toneold$Тепло, конкретно, з повагою на «ви». Одна думка, короткі абзаци.$toneold$ in value->>'voice')>0
    THEN replace(value->>'voice',$toneold$Тепло, конкретно, з повагою на «ви». Одна думка, короткі абзаци.$toneold$,$tonenew$Спокійний, уважний і точний голос, з повагою на «ви». Повні, плавні речення; настрій показано через деталь, а не названо. Про якість продукту говорити через деталь і відчуття, без переліку функцій і без найвищих ступенів. Без сленгу, без тиску, без клікбейту. Без емодзі або одне 🤍 наприкінці. Одна думка в дописі.$tonenew$)
  END AS next
 FROM settings WHERE id=1
), logged AS (
 INSERT INTO operations(kind,status,message,details)
 SELECT 'voice','success','Голос обновлён по решению владельца от 14.12.2026. Прежний текст сохранён в этой записи.',
  jsonb_build_object('previousVoice',previous,'voiceVersion','aesthetic-2026-12-14')
 FROM target WHERE next IS NOT NULL AND previous IS DISTINCT FROM next
 RETURNING 1
)
UPDATE settings SET value=jsonb_set(value,'{voice}',to_jsonb(target.next)),updated_at=now()
FROM target WHERE settings.id=1 AND target.next IS NOT NULL AND target.previous IS DISTINCT FROM target.next;
