-- Owner decision of 2026-12-14: the Mimiao pages speak in the new voice (docs/client-voice.md, voice version aesthetic-2026-12-14).
-- The stored voice note is replaced as a whole: the old notes asked for a chatty tone and one or two emoji, in wordings that
-- differ between installations, so single sentences cannot be matched. Facts, forbidden phrases and preferences are not changed.
-- The previous text is kept in the journal, in an operations row of kind 'voice' (details.previousVoice). To restore it:
--   UPDATE settings SET value=jsonb_set(value,'{voice}',(SELECT details->'previousVoice' FROM operations
--     WHERE kind='voice' AND details ? 'previousVoice' ORDER BY created_at DESC LIMIT 1)),updated_at=now() WHERE id=1;
-- The file runs in every account schema and touches only Mimiao accounts: the primary schema (public, @mimiao.crm) always,
-- and another schema only when its note still equals the old default of the English Mimiao pack. A schema without a
-- settings row (a new installation) is left alone: it starts from the new defaults.
WITH target AS (
 SELECT value->>'voice' AS previous,
  CASE WHEN current_schema()='public' THEN $uk$Українська мова. Спокійний, уважний і точний голос Іллі, з повагою на «ви». Повні, плавні речення; настрій показано через деталь, а не названо. Один допис: одна думка. Теми з щоденної роботи репетиторів і приватних шкіл: учні, батьки, уроки, розклад, гроші, команда, власний час. Про якість продукту говорити через деталь і відчуття, без переліку функцій і без найвищих ступенів. Без сленгу, без тиску, без клікбейту. Не повчати викладачів, як правильно навчати, і не обіцяти педагогічних результатів. Особистий досвід і розмови з клієнтами лише з підтвердженим фактом. Не приклеювати CRM до кожного допису. Ілюстративні ситуації можна вигадувати, але без імен, міст і назв шкіл. Не писати від імені викладача: Ілля засновник і розробник. Не вигадувати функції, ціни, статистику, клієнтів і відгуки Mimiao. Без заголовків, Markdown і хештегів. Без емодзі або одне 🤍 наприкінці. До 500 знаків.$uk$
       WHEN value->>'voice'=$old$Natural, direct English on equal terms, like a chat with a colleague. For tutors and owners of small private schools. The author is Illia, the founder of Mimiao, not a teacher. Mostly about the product; a rare founder post from Illia, a Ukrainian developer. One everyday situation per post, short paragraphs, one or two emoji. Never invent product features, prices or results.$old$ THEN $en$Calm, exact English in complete sentences, written by someone with taste who is in no hurry. For tutors and owners of small private schools. The author is Illia, the founder of Mimiao, not a teacher. Mostly about the product; a rare founder post from Illia, a Ukrainian developer. One everyday situation per post. Quality is shown through one detail and the feeling of using the product, never through a feature list or a superlative. No slang, no hype, no pressure. No emoji, or one 🤍 at the very end. Never invent product features, prices or results.$en$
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
