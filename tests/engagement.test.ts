import { describe,it,expect } from 'vitest';
import { opportunityProblem,observedEngagements,commentErrors } from '../server/domain/engagement';
import { clientVoiceErrors } from '../server/domain/client-voice';
const ctx={now:Date.parse('2026-12-04T12:00:00Z'),keywords:['репетитор'],engagedCodes:new Set(['E1']),recentAuthors:new Set(['busy.author']),self:'mimiao.crm'};
const base={author:'teacher.a',code:'P1',text:'Репетитор питає: як ви домовляєтесь про перенос уроків з батьками учнів?',timestamp:'2026-12-04T11:00:00Z',replies:3};
describe('opportunityProblem',()=>{
 it('accepts a good card',()=>expect(opportunityProblem(base,ctx)).toBeNull());
 it.each([
  ['own',{author:'mimiao.crm'}],['old',{timestamp:'2026-12-02T11:00:00Z'}],['short',{text:'Репетитор? Так.'}],
  ['language',{text:'Репетитор спрашивает: как вы договариваетесь о переносе уроков с родителями?'}],
  ['keyword',{text:'Вчителі питають: як ви домовляєтесь про перенос уроків з батьками учнів?'}],
  ['viral',{replies:500}],['engaged',{code:'E1'}],['author',{author:'busy.author'}],
 ])('returns %s',(reason,patch)=>expect(opportunityProblem({...base,...patch},ctx)).toBe(reason));
});
describe('observedEngagements',()=>{
 it('pairs replies with the nearest previous foreign card',()=>{
  expect(observedEngagements([{author:'other',code:'P0',timestamp:'a'},{author:'mimiao.crm',code:'R0',timestamp:'t0'},{author:'mimiao.crm',code:'R1',timestamp:'t1'},{author:'x',code:'P2',timestamp:'b'},{author:'mimiao.crm',code:'R2',timestamp:'t2'}],'mimiao.crm')).toEqual([{code:'P0',author:'other',replyCode:'R0',repliedAt:'t0'},{code:'P2',author:'x',replyCode:'R2',repliedAt:'t2'}]);
  expect(observedEngagements([{author:'mimiao.crm',code:'R0',timestamp:'t0'}],'mimiao.crm')).toEqual([]);
 });
});
describe('commentErrors',()=>{
 it('accepts a valid comment',()=>expect(commentErrors('Домовтеся про правило 24 годин ще на першому уроці. Тоді перенос стає частиною угоди.')).toEqual([]));
 it.each([
  ['','Комментарий пустой.'],['Раз. Два. Три. Чотири. Пʼять.','максимум четыре предложения'],['Корисно 👍 🙂','максимум один эмодзи'],
  ['Дивіться https://x.ua','без ссылок'],['Пишіть мені в дірект','личные сообщения'],['У Mimiao це просто','упоминания продукта'],
  ['Корисно #освіта','хештегов'],['ї'.repeat(301),'максимум 300 знаков'],
  ['Дивіться t.me/promo, там усе є','без ссылок'],['Інструкція тут: bit.ly/abc','без ссылок'],['Деталі на site[.]ua, перевірте','без ссылок'],
  ['Дивіться school . com у профілі','без ссылок'],['Деталі на сайт.укр, перевірте','без ссылок'],
  ['Запитайте в @teacher.one, він знає','упоминаний аккаунтов'],['Great point, thanks for sharing','по-украински'],
 ])('flags %j',(draft,part)=>expect(commentErrors(draft).join('|')).toContain(part));
 it('does not treat ordinary Ukrainian punctuation, times or numbers as links',()=>{
  expect(commentErrors('Спробуйте о 9.30 нагадати батькам. Це працює краще, ніж о 21:00.')).toEqual([]);
  expect(commentErrors('Я б почав з Google Таблиць. Далі видно, чого бракує.')).toEqual([]);
 });
});
describe('comment client voice',()=>{
 it('checks dashes in comment drafts',()=>{
  expect(clientVoiceErrors('comment',{skip:false,skipReason:'',draft:'Думка — інша думка.'}).join('|')).toContain('без тире');
  expect(clientVoiceErrors('comment',{skip:false,skipReason:'',draft:'Нормальна думка.'})).toEqual([]);
 });
});
