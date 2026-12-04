import { DateTime } from 'luxon';
import { config } from '../config.js';
import { sql,rows,one } from '../db.js';
import { AppError,safeMessage } from '../errors.js';
import { settings,event } from './state.js';
import { checkText } from '../domain/editorial.js';
import { postTextErrors } from '../domain/client-voice.js';
import { withBrowser,assertOwnAccount } from '../browser/session.js';
import { threadsUsername,threadsProfile,normalizeText } from '../browser/evidence.js';
import { readCards,postCode } from '../browser/reader.js';
import { commentInBrowser } from '../browser/commenter.js';
import { observedEngagements,commentErrors,timing } from '../domain/engagement.js';
import { ZONE } from '../domain/schedule.js';

const POST_TIME='a[href*="/post/"] time[datetime]';
export async function refreshObserved():Promise<void>{
 const cards=await withBrowser(async page=>{
  await page.goto(`${threadsProfile}/replies`,{waitUntil:'domcontentloaded'});
  await assertOwnAccount(page);
  try{await page.locator(POST_TIME).first().waitFor({timeout:20000});}catch{return [];}
  return readCards(page);
 });
 for(const e of observedEngagements(cards,threadsUsername))await rows(sql`INSERT INTO engagements(code,author,reply_code,replied_at,source) VALUES(${e.code},${e.author},${e.replyCode},${e.repliedAt},'observed') ON CONFLICT(code) DO NOTHING`);
}
const loginRequired=(e:unknown)=>e instanceof AppError&&e.code==='BROWSER_LOGIN_REQUIRED';
const stopped=()=>new AppError(409,'Автокомментарии остановлены до отправки','AUTO_COMMENT_STOPPED');
export async function engage(){
 if(config.publishingMode!=='browser'||!config.livePublishing)return;
 const s=await settings();if(!s.autoComment||s.paused)return;
 const hour=DateTime.fromJSDate(timing.now()).setZone(ZONE).hour;if(hour<9||hour>20)return;
 for(const r of await rows(sql`SELECT * FROM replies WHERE kind='opportunity' AND state='unknown' ORDER BY sending_at`)){
  let cards:Awaited<ReturnType<typeof readCards>>=[];
  try{cards=await withBrowser(async page=>{if(!postCode(r.source_url))throw new AppError(409,'Некорректная ссылка на пост');await page.goto(r.source_url,{waitUntil:'domcontentloaded'});await page.locator(POST_TIME).first().waitFor({timeout:20000});return readCards(page);});}catch{cards=[];}
  const match=cards.find(c=>c.author===threadsUsername&&normalizeText(c.text)===normalizeText(r.draft)&&Date.parse(c.timestamp)>=Date.parse(r.sending_at)-5000);
  const parent=postCode(r.source_url);
  if(match){
   await rows(sql`UPDATE replies SET state='sent',sent_id=${match.code},error=NULL WHERE id=${r.id}::uuid AND state='unknown'`);
   if(parent)await rows(sql`INSERT INTO engagements(code,author,reply_code,replied_at,source) VALUES(${parent},${r.username},${match.code},${match.timestamp},'studio') ON CONFLICT(code) DO UPDATE SET reply_code=EXCLUDED.reply_code,replied_at=EXCLUDED.replied_at,source='studio'`);
   await event('engage','success','Комментарий подтверждён после сверки',{replyId:r.id});
  }else if(Date.parse(r.sending_at)<Date.now()-2*3600000){
   await rows(sql`UPDATE replies SET state='skipped',error='Отправка не подтверждена за 2 часа. Повторная отправка запрещена.' WHERE id=${r.id}::uuid AND state='unknown'`);
   if(parent)await rows(sql`INSERT INTO engagements(code,author,reply_code,replied_at,source) VALUES(${parent},${r.username},NULL,${r.sending_at},'studio-unconfirmed') ON CONFLICT(code) DO NOTHING`);
   await event('engage','warning','Комментарий не подтверждён и больше не отправляется',{replyId:r.id});
  }else return;
 }
 if(await one(sql`SELECT id FROM replies WHERE kind='opportunity' AND state IN ('sending','unknown') LIMIT 1`))return;
 await refreshObserved();
 const today=await one(sql`SELECT count(*)::int AS n FROM (
  SELECT code FROM engagements WHERE (replied_at AT TIME ZONE 'Europe/Kyiv')::date=(now() AT TIME ZONE 'Europe/Kyiv')::date
  UNION
  SELECT substring(provider_id from 9) FROM replies WHERE kind='opportunity' AND state IN ('replied','sent') AND replied_at IS NOT NULL AND (replied_at AT TIME ZONE 'Europe/Kyiv')::date=(now() AT TIME ZONE 'Europe/Kyiv')::date
 ) t`);
 if(today!.n>=(s.commentsPerDay??5))return;
 const last=await one(sql`SELECT GREATEST((SELECT max(replied_at) FROM engagements),(SELECT max(replied_at) FROM replies WHERE kind='opportunity' AND state IN ('replied','sent'))) AS at`);if(last?.at&&Date.now()-new Date(last.at).getTime()<45*60000)return;
 const r=await one(sql`SELECT r.* FROM replies r WHERE r.kind='opportunity' AND r.state IN ('new','draft') AND length(r.draft)>0 AND r.provider_id LIKE 'browser:%' AND r.discovered_at>now()-interval '24 hours'
  AND NOT EXISTS(SELECT 1 FROM engagements e WHERE e.code=substring(r.provider_id from 9) OR (e.author=r.username AND e.replied_at>now()-interval '7 days'))
  AND NOT EXISTS(SELECT 1 FROM replies x WHERE x.kind='opportunity' AND x.id<>r.id AND x.username=r.username AND x.state IN ('replied','sent') AND x.replied_at>now()-interval '7 days')
  ORDER BY r.discovered_at DESC LIMIT 1`);if(!r)return;
 const options=[r.draft,r.draft_alt].filter((t:string|null)=>t&&t.trim()).map((t:string)=>t.trim());
 const problemsOf=(t:string)=>[...commentErrors(t),...checkText(t,s,[]),...postTextErrors(t)];
 const text=options.find((t:string)=>!problemsOf(t).length);
 if(!text){await rows(sql`UPDATE replies SET state='skipped',error=${'Черновик не прошёл проверку: '+problemsOf(options[0]??'').join('; ')} WHERE id=${r.id}::uuid AND state IN ('new','draft')`);return;}
 // Store the chosen text with the claim so reconciliation of an unconfirmed send compares the text actually typed.
 const claimed=await one(sql`UPDATE replies SET state='sending',sending_at=now(),error=NULL,draft=${text} WHERE id=${r.id}::uuid AND state IN ('new','draft') RETURNING id`);if(!claimed)return;
 let sendStarted=false;
 try{
  const evidence=await withBrowser(page=>commentInBrowser(page,r.source_url,text,async sentAt=>{
   const current=await settings();
   if(!config.livePublishing||current.paused||!current.autoComment)throw stopped();
   await rows(sql`UPDATE replies SET sending_at=${sentAt}::timestamptz WHERE id=${r.id}::uuid`);
   sendStarted=true;
  }));
  if(evidence){
   await rows(sql`UPDATE replies SET state='sent',sent_id=${evidence.code},replied_at=${evidence.timestamp}::timestamptz,draft=${text},error=NULL WHERE id=${r.id}::uuid`);
   await rows(sql`INSERT INTO engagements(code,author,reply_code,replied_at,source) VALUES(${r.provider_id.slice(8)},${r.username},${evidence.code},${evidence.timestamp},'studio') ON CONFLICT(code) DO UPDATE SET reply_code=EXCLUDED.reply_code,replied_at=EXCLUDED.replied_at,source='studio'`);
   await event('engage','success','Комментарий опубликован',{replyId:r.id,url:evidence.url});
  }else{
   await rows(sql`UPDATE replies SET state='unknown',error='Комментарий отправлен, но ещё не подтверждён. Повторная отправка запрещена.' WHERE id=${r.id}::uuid`);
   await event('engage','unknown','Комментарий отправлен, но ещё не подтверждён',{replyId:r.id});
  }
 }catch(error){
  if(sendStarted){await rows(sql`UPDATE replies SET state='unknown',error=${safeMessage(error)} WHERE id=${r.id}::uuid`);await event('engage','unknown',safeMessage(error),{replyId:r.id});return;}
  if(loginRequired(error)||(error instanceof AppError&&error.code==='AUTO_COMMENT_STOPPED')){await rows(sql`UPDATE replies SET state='draft' WHERE id=${r.id}::uuid AND state='sending'`);if(loginRequired(error))throw error;return;}
  await rows(sql`UPDATE replies SET state='skipped',error=${safeMessage(error)} WHERE id=${r.id}::uuid AND state='sending'`);
  await event('engage','error',safeMessage(error),{replyId:r.id});
 }
}
