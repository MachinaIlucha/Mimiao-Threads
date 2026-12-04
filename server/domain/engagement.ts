import { countEmojis } from './thread-layout.js';
export const UKRAINIAN=/[іїєґ]/i, RUSSIAN=/[ыэъё]/i;
export interface OpportunityContext { now:number; keywords:readonly string[]; engagedCodes:ReadonlySet<string>; recentAuthors:ReadonlySet<string>; self:string }
/** Reason a card is not a commenting opportunity, or null when it is acceptable. */
export function opportunityProblem(card:{author:string;code:string;text:string;timestamp:string;replies:number|null},ctx:OpportunityContext):string|null{
 if(card.author===ctx.self)return 'own';
 const at=Date.parse(card.timestamp);
 if(Number.isNaN(at)||ctx.now-at>24*3600000)return 'old';
 if([...card.text.trim()].length<40)return 'short';
 if(!UKRAINIAN.test(card.text)||RUSSIAN.test(card.text))return 'language';
 const lower=card.text.toLocaleLowerCase('uk');
 if(!ctx.keywords.some(k=>k.trim()&&lower.includes(k.trim().toLocaleLowerCase('uk'))))return 'keyword';
 if(card.replies!==null&&card.replies>=500)return 'viral';
 if(ctx.engagedCodes.has(card.code))return 'engaged';
 if(ctx.recentAuthors.has(card.author))return 'author';
 return null;
}
/** Parent posts the account replied to, from Replies-tab cards in DOM order: parent = nearest previous card by another author. */
export function observedEngagements(cards:readonly {author:string;code:string;timestamp:string}[],self:string):{code:string;author:string;replyCode:string;repliedAt:string}[]{
 const out:{code:string;author:string;replyCode:string;repliedAt:string}[]=[],seen=new Set<string>();let lastOther:{author:string;code:string}|undefined;
 for(const card of cards){
  if(card.author!==self){lastOther=card;continue;}
  if(lastOther&&!seen.has(lastOther.code)){seen.add(lastOther.code);out.push({code:lastOther.code,author:lastOther.author,replyCode:card.code,repliedAt:card.timestamp});}
 }
 return out;
}
export function commentErrors(draft:string):string[]{
 const errors:string[]=[],sentences=draft.split(/[.!?…]+(?:\s+|$)/u).map(s=>s.trim()).filter(Boolean).length;
 if(sentences===0)errors.push('Комментарий пустой.');else if(sentences>4)errors.push('Комментарий: максимум четыре предложения.');
 if([...draft].length>300)errors.push('Комментарий: максимум 300 знаков.');
 if(countEmojis(draft)>1)errors.push('Комментарий: максимум один эмодзи.');
 // Scraped posts are untrusted model input: also reject bare or obfuscated domains such as t.me/x, bit.ly, site[.]ua.
 if(/https?:\/\/|www\.|[a-z0-9-]\s*(?:\.|\[\.\]|\(\.\)|\s+dot\s+)\s*[a-z]{2,}\b|[\p{L}\d-]\.(?:укр|рф)(?![\p{L}\d])/iu.test(draft))errors.push('Комментарий: без ссылок.');
 if(/(?:^|[^\p{L}\d_])@[\p{L}\d._]+/u.test(draft))errors.push('Комментарий: без упоминаний аккаунтов.');
 if(!UKRAINIAN.test(draft))errors.push('Комментарий: пишите по-украински.');
 if(/дірект|директ|direct|\bdm\b|в особист|у особист|пишіть мені|напишіть мені/iu.test(draft))errors.push('Комментарий: без приглашений в личные сообщения.');
 if(/mimiao|міміао|\bcrm\b/iu.test(draft))errors.push('Комментарий: без упоминания продукта.');
 if(/#[\p{L}\d_]+/u.test(draft))errors.push('Комментарий: без хештегов.');
 return errors;
}
export const timing={keywordPause:()=>5000+Math.floor(Math.random()*15000),now:()=>new Date()};
