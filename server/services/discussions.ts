import { z } from 'zod';
import { sql,rows,one } from '../db.js';
import { threads,paged,connection } from '../providers/threads.js';
import { generate } from '../providers/deepseek.js';
import { settings,heartbeat,event } from './state.js';
import { AppError,safeMessage } from '../errors.js';
import { config } from '../config.js';
import { checkText } from '../domain/editorial.js';
import { pack } from '../packs/index.js';
import { currentAccount } from '../account.js';
import { platform } from '../platforms/index.js';
export { THREAD_REPLY_INSTRUCTION,SEED_REPLY_EXAMPLES } from '../packs/mimiao-text.js';
export const DAILY_DRAFT_LIMIT=20;
const BROWSER_REPLY_POSTS=5;
export async function collectReplies(){
 const c=await connection();
 if(c){
 const posts=await rows(sql`SELECT id,provider_id FROM posts WHERE status='published' AND root_id IS NULL AND published_at>now()-interval '14 days' LIMIT 150`);
 for(const p of posts){try{const replies=await paged(`${p.provider_id}/replies`,{fields:'id,text,username,timestamp,permalink',reverse:'false'},5);
  for(const r of replies)if(r.id&&r.username!==c.username)await rows(sql`INSERT INTO replies(post_id,provider_id,username,text,source_url,created_at) VALUES(${p.id}::uuid,${r.id},${r.username||''},${r.text||''},${r.permalink||null},${r.timestamp}) ON CONFLICT(provider_id) DO NOTHING`);
 }catch{await event('replies','warning','Не удалось получить ответы',{postId:p.id});}}
 }else if(config.publishingMode==='browser')await collectBrowserReplies();
 if(config.deepseekKey){const used=await one(sql`SELECT count(*)::int AS count FROM replies WHERE drafted_at >= (date_trunc('day',now() AT TIME ZONE 'Europe/Kyiv') AT TIME ZONE 'Europe/Kyiv')`);const remaining=Math.max(0,DAILY_DRAFT_LIMIT-Number(used?.count||0));const pending=await rows(sql`SELECT id FROM replies WHERE state='new' AND draft='' AND created_at>now()-interval '7 days' ORDER BY created_at DESC LIMIT ${remaining}`);for(const r of pending){try{await draftReply(r.id);}catch{await event('replies.draft','warning','Не удалось подготовить черновик ответа',{replyId:r.id});}}}
 await heartbeat('replies');
}
export async function collectBrowserReplies(){
 const posts=await rows<{id:string;permalink:string;replies:number;stored:number}>(sql`SELECT p.id,p.permalink,m.replies,(SELECT count(*)::int FROM replies r WHERE r.post_id=p.id) AS stored FROM posts p JOIN metrics m ON m.post_id=p.id AND m.source='browser' AND m.checkpoint='current'
  WHERE p.status='published' AND p.root_id IS NULL AND p.permalink IS NOT NULL AND p.published_at>now()-interval '14 days' AND m.replies>0
   AND (p.replies_checked_at IS NULL OR p.replies_checked_at<now()-interval '2 hours') ORDER BY p.published_at DESC LIMIT 60`);
 for(const p of posts.filter(p=>Number(p.replies)>Number(p.stored)).slice(0,BROWSER_REPLY_POSTS)){
  try{
   for(const c of await platform().readComments(p.permalink)){
    const code=platform().postCode(c.url);if(!code)continue;
    await rows(sql`INSERT INTO replies(post_id,provider_id,username,text,source_url,created_at,kind) VALUES(${p.id}::uuid,${'browser:'+code},${c.username},${c.text.slice(0,3000)},${c.url},${c.publishedAt}::timestamptz,'incoming') ON CONFLICT(provider_id) DO NOTHING`);
   }
   await rows(sql`UPDATE posts SET replies_checked_at=now() WHERE id=${p.id}::uuid`);
  }catch(error){if(error instanceof AppError&&error.code==='BROWSER_LOGIN_REQUIRED')throw error;await event('replies','warning','Не удалось прочитать комментарии',{postId:p.id});}
 }
}
const threadReplySchema=z.object({text:z.string().min(1).max(160),alternative:z.string().min(1).max(300),reason:z.string().max(600)});
export async function draftThreadReply(reply:{id:string;username:string;text:string}){
 const out=await generate('thread-reply',pack().instructions.threadReply(currentAccount().handle,currentAccount().platform),{post:{username:reply.username,text:reply.text},examples:pack().seedReplyExamples},threadReplySchema);
 if([out.text,out.alternative].some(t=>pack().mentionsProduct(t)||pack().isProductCta(t,'life')))throw new AppError(502,'Черновик упоминает продукт или содержит призыв. Подготовьте заново.','GENERATION_INVALID');
 if([out.text,out.alternative].some(t=>/https?:\/\/|www\.|\bt\.me\b|(?:^|\s)@[\w.]+/i.test(t)))throw new AppError(502,'Черновик содержит ссылку или упоминание аккаунта. Подготовьте заново.','GENERATION_INVALID');
 await rows(sql`UPDATE replies SET drafted_at=now(),draft=${out.text},draft_alt=${out.alternative},draft_reason=${out.reason},classification=CASE WHEN manual THEN classification ELSE 'discussion' END WHERE id=${reply.id}::uuid AND state NOT IN ('sending','sent','unknown','replied')`);
 return out;
}
export async function draftReply(id:string){
 const reply=await one(sql`SELECT * FROM replies WHERE id=${id}::uuid`);if(!reply)throw new AppError(404,'Ответ не найден');
 if(reply.kind==='opportunity')return draftThreadReply({id:reply.id,username:reply.username,text:reply.text});
 const parent=reply.post_id?await one(sql`SELECT text,topic FROM posts WHERE id=${reply.post_id}::uuid`):null;
 const s=await settings();const output=await generate('reply',pack().instructions.reply(currentAccount().platform),{reply,parent,voice:s.voice,knowledge:s.knowledge},z.object({reason:z.string().max(1000),draft:z.string().max(500),classification:z.enum(['question','experience','discussion','spam','other']),meaningful:z.boolean()}));
 await rows(sql`UPDATE replies SET drafted_at=now(),draft_reason=${output.reason},draft=${output.draft},classification=CASE WHEN manual THEN classification ELSE ${output.classification} END,meaningful=CASE WHEN manual THEN meaningful ELSE ${output.meaningful} END WHERE id=${id}::uuid AND state NOT IN ('sending','sent','unknown')`);return output;
}
export async function sendReply(id:string){
 const target=await one(sql`SELECT provider_id FROM replies WHERE id=${id}::uuid`);
 if(target?.provider_id.startsWith('manual:'))throw new AppError(409,'Этот разговор добавлен по ссылке. Скопируйте проверенный ответ и откройте исходную ветку.');
 if(target?.provider_id.startsWith('browser:'))throw new AppError(409,'Этот разговор найден браузером. Скопируйте ответ и ответьте в Threads вручную.');
 if(!config.livePublishing)throw new AppError(409,'На сервере отключена отправка LIVE_PUBLISHING');
 const s=await settings();if(s.paused)throw new AppError(409,'Снимите общую паузу перед отправкой');
 const r=await one(sql`UPDATE replies SET state='sending',sending_at=now() WHERE id=${id}::uuid AND state IN ('new','draft') AND length(draft)>0 RETURNING *`);if(!r)throw new AppError(409,'Ответ уже отправлен, отправляется или требует проверки');
 try{const errors=checkText(r.draft,s,[]);if(errors.length)throw new AppError(400,errors.join('. '));
  const container=await threads('me/threads',{media_type:'TEXT',text:r.draft,reply_to_id:r.provider_id},'POST');
  if(!container.id)throw new AppError(502,'Нет идентификатора контейнера');
  let ready=false;for(let i=0;i<8;i++){const state=await threads(container.id,{fields:'status'});if(state.status==='FINISHED'){ready=true;break;}if(['ERROR','EXPIRED'].includes(state.status))break;await new Promise(r=>setTimeout(r,2000));}
  if(!ready)throw new AppError(502,'Контейнер ответа не готов. Проверьте состояние вручную.');
  if((await settings()).paused)throw new AppError(409,'Отправка приостановлена');
  const published=await threads('me/threads_publish',{creation_id:container.id},'POST');if(!published.id)throw new AppError(502,'Результат отправки неизвестен');
  await rows(sql`UPDATE replies SET state='sent',sent_id=${published.id} WHERE id=${id}::uuid`);await event('reply.sent','success','Ответ опубликован',{replyId:id});return{ok:true};
 }catch(error){await rows(sql`UPDATE replies SET state='unknown',error=${safeMessage(error)} WHERE id=${id}::uuid`);throw error;}
}
