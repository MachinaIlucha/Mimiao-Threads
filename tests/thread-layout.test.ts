import {expect,it} from 'vitest';
import {countEmojis,threadLayoutErrors,threadBatchLayoutErrors} from '../server/domain/thread-layout';
const split='Разделите текст от 160 знаков минимум на два абзаца пустой строкой.';
it('requires paragraphs from 160 codepoints, not 159',()=>{
 expect(threadLayoutErrors('ї'.repeat(159))).toEqual([]);
 expect(threadLayoutErrors('ї'.repeat(160))).toContain(split);
 expect(threadLayoutErrors('𐐀'.repeat(159))).toEqual([]);
});
it('keeps a one-line dilemma as one paragraph',()=>expect(threadLayoutErrors(`Репетитори, ${'ї'.repeat(130)}? 🤔`)).toEqual([]));
it.each(['\n\n','\r\n\r\n','\n \t\n'])('accepts actual blank lines: %j',sep=>{
 expect(threadLayoutErrors('ї'.repeat(100)+sep+'є'.repeat(100))).toEqual([]);
});
it('limits paragraph number and length',()=>{
 expect(threadLayoutErrors(Array(5).fill('Коротка думка.').join('\n\n'))).toContain('Сократите текст до четырёх абзацев максимум.');
 expect(threadLayoutErrors('ї'.repeat(221)+'\n\nКоротко.')).toContain('Разделите длинный абзац: максимум 220 знаков в каждом.');
});
it('rejects literal backslash n',()=>expect(threadLayoutErrors('Думка.\\nДруга.')).toContain('Используйте настоящие переносы строк вместо буквальных символов \\n.'));
it.each(['👩🏽‍🏫','👨‍👩‍👧‍👦','🇺🇦','1️⃣'])('counts compound emoji as one: %s',emoji=>{
 expect(countEmojis(emoji)).toBe(1);expect(threadLayoutErrors('Урок '+emoji+' 💡')).toEqual([]);expect(threadLayoutErrors('Урок '+emoji+' 💡 📚')).toContain('Оставьте максимум два уместных эмодзи.');
});
it('rejects an emoji as the first character',()=>{
 expect(threadLayoutErrors('😅 Учень знову переніс урок.')).toContain('Не начинайте пост с эмодзи.');
 expect(threadLayoutErrors('Учень знову переніс урок 😅')).toEqual([]);
});
const batch=(n:number,texts:number,alts:number)=>Array.from({length:n},(_,i)=>({text:i<texts?'Порада 💡':'Бережіть себе.',alternative:i<alts?'Ідея 📚':'Бережіть себе.'}));
it('requires emoji in 75% of each field, rounded down',()=>{
 expect(threadBatchLayoutErrors(batch(4,3,3))).toEqual([]);
 const t=threadBatchLayoutErrors(batch(4,2,3));expect(t).toHaveLength(1);expect(t[0]).toContain('3 из 4 полей text.');
 const a=threadBatchLayoutErrors(batch(4,3,2));expect(a).toHaveLength(1);expect(a[0]).toContain('3 из 4 полей alternative.');
 expect(threadBatchLayoutErrors(batch(1,0,0))).toEqual([]);
 expect(threadBatchLayoutErrors(batch(8,6,6))).toEqual([]);
});
