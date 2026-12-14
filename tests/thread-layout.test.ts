import {describe,expect,it} from 'vitest';
import {autoParagraphs,countEmojis,decorFree,postLayoutErrors,threadLayoutErrors,threadBatchLayoutErrors, tidyEmoji, QUIET_LAYOUT, quietEmojiErrors, dropTrailingHeart, QUIET_EMOJI_MESSAGE } from '../server/domain/thread-layout';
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
describe('autoParagraphs',()=>{
 const words=(text:string)=>text.replace(/\s+/g,' ').trim();
 const story='Мама семикласника пише о 23:10 і просить перенести англійську на понеділок. Ви відповідаєте зранку, а вона вже домовилась з іншим репетитором. Наступного разу ви ставите години відповіді в описі профілю. Батьки бачать їх ще до першого повідомлення 🙂 Чи пишете ви години відповіді у профілі?';
 it('splits a long single block at sentence ends without changing words',()=>{
  const out=autoParagraphs(story);
  expect(out.split('\n\n').length).toBeGreaterThanOrEqual(2);
  expect(words(out)).toBe(words(story));
  expect(postLayoutErrors(out)).toEqual([]);
 });
 it('turns single line breaks into paragraphs',()=>expect(autoParagraphs('Перша думка.\nДруга думка 🙂')).toBe('Перша думка.\n\nДруга думка 🙂'));
 it('keeps a short single paragraph and existing paragraphs as they are',()=>{
  expect(autoParagraphs('  Коротка думка 🙂  ')).toBe('Коротка думка 🙂');
  expect(autoParagraphs('Перша думка.\n\n\nДруга думка 🙂')).toBe('Перша думка.\n\nДруга думка 🙂');
 });
 it('splits only the paragraph that is too long',()=>{
  const long='Перше речення про перенос уроку, яке триває досить довго, щоб заповнити рядок. '.repeat(3).trim();
  const out=autoParagraphs(`${long}\n\nКоротко 🙂`);
  expect(out.endsWith('\n\nКоротко 🙂')).toBe(true);
  expect(out.split('\n\n').every(p=>[...p].length<=220)).toBe(true);
  expect(words(out)).toBe(words(`${long} Коротко 🙂`));
 });
 it('merges surplus short lines down to four paragraphs',()=>{
  const out=autoParagraphs(['Один.','Два.','Три.','Чотири.','Пʼять 🙂'].join('\n'));
  expect(out.split('\n\n')).toHaveLength(4);
  expect(words(out)).toBe('Один. Два. Три. Чотири. Пʼять 🙂');
 });
 it('leaves an unsplittable sentence for validation to reject',()=>{
  const sentence='ї'.repeat(230)+' 🙂';
  expect(autoParagraphs(sentence)).toBe(sentence);
  expect(postLayoutErrors(autoParagraphs(sentence)).length).toBeGreaterThan(0);
 });
});

describe('decorFree',()=>{
 it('ignores emoji and layout',()=>expect(decorFree('Учень переніс урок 😅\n\nЩо робите? 👩🏽‍🏫')).toBe(decorFree('Учень переніс урок Що робите?')));
 it('notices a changed word',()=>expect(decorFree('Учень переніс урок 😅')).not.toBe(decorFree('Учень скасував урок')));
});

describe('tidyEmoji', () => {
  it('moves an emoji behind the sentence mark and separates it from the word', () => {
    expect(tidyEmoji('Що ви встигаєте між дзвінками ☕?')).toBe('Що ви встигаєте між дзвінками? ☕');
    expect(tidyEmoji('Важливіший за план 😀.\n\nНе згодні?')).toBe('Важливіший за план. 😀\n\nНе згодні?');
    expect(tidyEmoji('наприкінці тижня.🗒️')).toBe('наприкінці тижня. 🗒️');
    expect(tidyEmoji('Де ваша межа?☀️')).toBe('Де ваша межа? ☀️');
    expect(tidyEmoji('наступний крок 📝. Пишіть коротко.')).toBe('наступний крок. 📝 Пишіть коротко.');
  });
  it('leaves well placed emoji and plain text alone', () => {
    for (const text of ['Згодні? 🙂', 'Текст 🗂️ і далі.', 'Без емодзі, просто текст.', 'Родина 👨‍👩‍👧 поруч.', 'слово 😀, далі текст']) expect(tidyEmoji(text)).toBe(text);
  });
});

describe('quiet layout', () => {
  it('accepts a post without emoji', () => {
    expect(postLayoutErrors('Перша думка.\n\nДруга думка.', QUIET_LAYOUT)).toEqual([]);
  });
  it('does not judge emoji itself', () => {
    expect(postLayoutErrors('😅 Учень переніс урок.', QUIET_LAYOUT)).toEqual([]);
  });
  it('allows paragraphs of up to 280 code points', () => {
    expect(postLayoutErrors('ї'.repeat(280) + '\n\nКоротко.', QUIET_LAYOUT)).toEqual([]);
    expect(postLayoutErrors('ї'.repeat(281) + '\n\nКоротко.', QUIET_LAYOUT)).toContain('Разделите длинный абзац: максимум 280 знаков в каждом.');
  });
  it('still asks for two paragraphs from 160 code points', () => {
    expect(postLayoutErrors('ї'.repeat(160), QUIET_LAYOUT)).toContain('Разделите текст от 160 знаков минимум на два абзаца пустой строкой.');
  });
  it('quietEmojiErrors accepts no emoji or one closing white heart', () => {
    for (const text of ['', 'Текст без емодзі.', 'Тиха думка 🤍', 'Тиха думка 🤍\n', 'Тиха думка ' + String.fromCodePoint(0x1F90D, 0xFE0F)]) expect(quietEmojiErrors(text), text).toEqual([]);
  });
  it('quietEmojiErrors rejects every other use of emoji', () => {
    for (const text of ['Тиха 🤍 думка.', 'Думка 😅', 'Думка 🤍 🤍', '🤍 Думка', 'Думка 🙂 і ще 🤍']) expect(quietEmojiErrors(text), text).toEqual([QUIET_EMOJI_MESSAGE]);
  });
  it('dropTrailingHeart removes only a closing white heart', () => {
    expect(dropTrailingHeart('Тиха думка. 🤍')).toBe('Тиха думка.');
    expect(dropTrailingHeart('Питання?\n\nВідповідь 🤍\n')).toBe('Питання?\n\nВідповідь');
    for (const text of ['Думка 😅', 'Без емодзі.', 'Серце 🤍 всередині.']) expect(dropTrailingHeart(text)).toBe(text);
  });
  it('autoParagraphs keeps a paragraph that fits the wider limit', () => {
    const long = 'А'.repeat(120) + '. ' + 'Б'.repeat(120) + '.';
    const text = 'Коротко.\n\n' + long;
    expect(autoParagraphs(text, 280)).toBe(text);
    expect(autoParagraphs(text).split('\n\n').length).toBe(3);
  });
});
