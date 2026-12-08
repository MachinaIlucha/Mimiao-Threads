-- The stored voice note and one owner note still told the writer to open every post with an address to the audience, to keep
-- questions to one template, to end every product post with the same discount line and to treat emoji as optional.
-- The owner decided otherwise on 2026-12-08, and code now picks the hook, the shape, the length and the emoji place of each post.
-- Only those sentences are removed or reworded; the rest of the notes stays. Accounts without these sentences are not touched.
UPDATE settings SET value=jsonb_set(jsonb_set(value,'{voice}',to_jsonb(
 replace(replace(replace(replace(value->>'voice',
  $s1$Кожен пост і альтернативний варіант починай з одного доречного звертання: «Репетитори,», «Вчителі,», «Викладачі,» або «Власники шкіл,». Після звертання одразу конкретна ситуація або коротке питання, без шаблонного «уявіть» і довгого вступу.$s1$,
  $r1$Без шаблонного «уявіть» і довгого вступу.$r1$),
  $s2$Емодзі необов’язковий, максимум один; у чутливих темах без нього. $s2$,
  ''),
  $s3$Знижка й адреса сайту стоять тільки в дописі формату Mimiao: останнім абзацом «Новим клієнтам до −20% на першу оплату.» і окремим рядком адреса: mimiao.online/th у дописі для репетиторів і викладачів, mimiao.online у дописі для власників шкіл.$s3$,
  $r3$Знижку й адресу сайту можна згадати тільки в дописі формату Mimiao, щоразу іншими словами й не в кожному такому дописі: mimiao.online/th для репетиторів і викладачів, mimiao.online для власників шкіл. У нотатці засновника їх немає.$r3$),
  $s4$Питання й дилема займають одне-два речення, зазвичай 60–160 знаків: одна ситуація й одне питання, без переліку обставин (день, година, клас і сума в одному дописі).$s4$,
  $r4$Без переліку обставин (день, година, клас і сума в одному дописі).$r4$))),
 '{preferred}',COALESCE((SELECT jsonb_agg(item) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(value->'preferred')='array' THEN value->'preferred' ELSE '[]'::jsonb END) AS item WHERE item #>> '{}' NOT LIKE 'Форма, що дає відповіді: звертання%'),'[]'::jsonb)),
 updated_at=now()
WHERE value->>'voice' LIKE '%починай з одного доречного звертання%'
   OR value->>'voice' LIKE '%останнім абзацом «Новим клієнтам%'
   OR value->>'voice' LIKE '%Емодзі необов’язковий, максимум один%'
   OR value::text LIKE '%Форма, що дає відповіді: звертання%';
