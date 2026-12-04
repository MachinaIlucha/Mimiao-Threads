import { DateTime } from 'luxon';
import { config } from '../config.js';
import { sql,rows,one } from '../db.js';
import { AppError,safeMessage } from '../errors.js';
import { settings,event } from './state.js';
import { checkText } from '../domain/editorial.js';
import { withBrowser } from '../browser/session.js';
import { threadsUsername,normalizeText } from '../browser/evidence.js';
import { readCards,postCode } from '../browser/reader.js';
import { commentInBrowser } from '../browser/commenter.js';
import { refreshObserved } from './discovery.js';
import { commentErrors,timing } from '../domain/engagement.js';
import { ZONE } from '../domain/schedule.js';

const POST_TIME='a[href*="/post/"] time[datetime]';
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
 const today=await one(sql`SELECT count(*)::int AS n,max(replied_at) AS last FROM engagements WHERE (replied_at AT TIME ZONE 'Europe/Kyiv')::date=(now() AT TIME ZONE 'Europe/Kyiv')::date`);
 if(today!.n>=(s.commentsPerDay??5))return;
 const last=await one(sql`SELECT max(replied_at) AS at FROM engagements`);if(last?.at&&Date.now()-new Date(last.at).getTime()<45*60000)return;
 const r=await one(sql`SELECT r.* FROM replies r WHERE r.kind='opportunity' AND r.state='draft' AND length(r.draft)>0 AND r.created_at>now()-interval '24 hours' AND NOT EXISTS(SELECT 1 FROM engagements e WHERE e.code=substring(r.provider_id from 5) OR (e.author=r.username AND e.replied_at>now()-interval '7 days')) ORDER BY r.created_at DESC LIMIT 1`);if(!r)return;
 const problems=[...commentErrors(r.draft),...checkText(r.draft,s,[])];
 if(problems.length){await rows(sql`UPDATE replies SET state='skipped',error=${'Черновик не прошёл проверку: '+problems.join('; ')} WHERE id=${r.id}::uuid AND state='draft'`);return;}
 const claimed=await one(sql`UPDATE replies SET state='sending',sending_at=now(),error=NULL WHERE id=${r.id}::uuid AND state='draft' RETURNING id`);if(!claimed)return;
 let sendStarted=false;
 try{
  const evidence=await withBrowser(page=>commentInBrowser(page,r.source_url,r.draft,async sentAt=>{
   const current=await settings();
   if(!config.livePublishing||current.paused||!current.autoComment)throw stopped();
   await rows(sql`UPDATE replies SET sending_at=${sentAt}::timestamptz WHERE id=${r.id}::uuid`);
   sendStarted=true;
  }));
  if(evidence){
   await rows(sql`UPDATE replies SET state='sent',sent_id=${evidence.code},error=NULL WHERE id=${r.id}::uuid`);
   await rows(sql`INSERT INTO engagements(code,author,reply_code,replied_at,source) VALUES(${r.provider_id.slice(4)},${r.username},${evidence.code},${evidence.timestamp},'studio') ON CONFLICT(code) DO UPDATE SET reply_code=EXCLUDED.reply_code,replied_at=EXCLUDED.replied_at,source='studio'`);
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
