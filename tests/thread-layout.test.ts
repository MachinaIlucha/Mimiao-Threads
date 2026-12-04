import {describe,expect,it} from 'vitest';
import {countEmojis,postLayoutErrors,threadLayoutErrors,threadBatchLayoutErrors} from '../server/domain/thread-layout';
it('allows one complete paragraph and variable paragraph counts',()=>{
 expect(threadLayoutErrors('ї'.repeat(400))).toEqual([]);
 expect(threadLayoutErrors(Array(6).fill('Коротка думка.').join('\n\n'))).toEqual([]);
});
it('does not silently accept literal newline escapes',()=>expect(threadLayoutErrors('Думка.\\nДруга.')).toHaveLength(1));
it.each(['👩🏽‍🏫','👨‍👩‍👧‍👦','🇺🇦','1️⃣'])('counts compound emoji as one: %s',emoji=>{
 expect(countEmojis(emoji)).toBe(1);expect(threadLayoutErrors(emoji+' 💡')).toEqual([]);expect(threadLayoutErrors(emoji+' 💡 📚')).toHaveLength(1);
});
it('never forces decorative emoji to fill a quota',()=>expect(threadBatchLayoutErrors(Array(10).fill({text:'Питання.',alternative:'Думка.'}))).toEqual([]));
describe('postLayoutErrors',()=>{
 it('accepts a short single paragraph with an emoji',()=>expect(postLayoutErrors('ї'.repeat(100)+' 🙂')).toEqual([]));
 it('requires paragraphs from 160 characters',()=>expect(postLayoutErrors('ї'.repeat(170)+' 🙂')).toContain('Разделите текст от 160 знаков минимум на два абзаца пустой строкой.'));
 it('requires an emoji',()=>expect(postLayoutErrors('Перша думка.\n\nДруга думка.')).toContain('Добавьте один уместный эмодзи по смыслу.'));
 it('rejects a leading emoji',()=>expect(postLayoutErrors('😅 Учень переніс урок.')).toContain('Не начинайте пост с эмодзи.'));
 it('allows at most four paragraphs',()=>expect(postLayoutErrors(Array(5).fill('Коротка думка.').join('\n\n')+' 🙂')).toContain('Сократите текст до четырёх абзацев максимум.'));
 it('limits paragraph length',()=>expect(postLayoutErrors('ї'.repeat(221)+'\n\nКоротко 🙂')).toContain('Разделите длинный абзац: максимум 220 знаков в каждом.'));
});
