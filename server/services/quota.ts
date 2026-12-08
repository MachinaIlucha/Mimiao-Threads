import { DateTime } from 'luxon';
import type { SQL } from 'drizzle-orm';
import { sql, rows, one, transaction } from '../db.js';
import { lockKey } from '../account.js';
import { config } from '../config.js';
import { safeMessage } from '../errors.js';
import { connection } from '../providers/threads.js';
import { settings, event } from './state.js';
import { checkText } from '../domain/editorial.js';
import { quotaSlots, today, ZONE } from '../domain/schedule.js';
import { POSTS_PER_DAY } from '../../shared/cadence.js';
import { FORMAT_CATEGORY, formatsNeeded, type Format } from '../../shared/formats.js';
import type { Category, Settings } from '../../shared/types.js';
import { orderFormats } from '../domain/post-formats.js';
import { buildBriefs } from '../domain/briefs.js';
import { loadWriterData, themeUsage, dayPostsFor, writeBriefs } from './post-writer.js';
import { formatSequence } from './performance.js';
type Query=<R=Record<string,any>>(query:SQL)=>Promise<R[]>;
export interface QuotaPost {text:string;alternative:string;category:Category;format:Format;theme:string;angle:string;topic:string;reason:string;evidenceId:string|null;hypothesis:'transition'|'accounting'|null;sources:string[]}
export interface QuotaResult {day:string;target:number;before:number;recycled:number;generated:number;after:number;skipped?:'generating'}
function kyivDay(at:string):string { const iso=DateTime.fromISO(at,{setZone:true}); return (iso.isValid?iso:DateTime.fromSQL(at,{setZone:true})).setZone(ZONE).toISODate()!; }
async function dayLoad(query:Query,day:string,now:Date):Promise<{occupied:string[];delivered:number}> {
 const staleBefore=new Date(now.getTime()-30*60_000).toISOString();
 const found=await query<{at:string|null}>(sql`SELECT CASE WHEN status='published' THEN COALESCE(published_at,scheduled_at) ELSE scheduled_at END AS at FROM posts
 WHERE root_id IS NULL
  AND (status IN ('published','publishing','unknown') OR (status='scheduled' AND scheduled_at>${staleBefore}::timestamptz))
  AND CASE WHEN status='published' THEN COALESCE(published_at,scheduled_at) ELSE scheduled_at END
      BETWEEN ((${day}::date-interval '1 day') AT TIME ZONE 'Europe/Kyiv') AND ((${day}::date+interval '2 days') AT TIME ZONE 'Europe/Kyiv')`);
 const occupied=found.map(row=>row.at).filter((at):at is string=>!!at);
 return {occupied,delivered:occupied.filter(at=>kyivDay(at)===day).length};
}
async function publishingGate(s:Settings):Promise<string|null> {
 return !config.livePublishing?'LIVE_PUBLISHING выключен на сервере':s.paused?'автопубликация на паузе':config.publishingMode==='api'&&!await connection()?'Threads не подключён':null;
}
async function lockQuota(tx:Query):Promise<void> {
 await tx(sql`SELECT pg_advisory_xact_lock(${lockKey(7319403)}::bigint)`);await tx(sql`SELECT pg_advisory_xact_lock(${lockKey(7319402)}::bigint)`);
}
/** No new writer call starts after this within one hourly run. */
export const QUOTA_DEADLINE_MS=10*60_000;
const PAD_FORMATS:readonly Format[]=['dilemma','question','story','opinion','useful'];
export async function generateQuotaPosts(day:string,needed:number,s:Settings):Promise<{posts:QuotaPost[];error:string|null}> {
 if(needed<1)return {posts:[],error:null};
 const {history,evidence,examples}=await loadWriterData();
 const dayPosts=dayPostsFor(history,day);
 const formats=formatsNeeded(dayPosts.map(p=>p.format),POSTS_PER_DAY,await formatSequence()).slice(0,needed);
 for(let i=0;formats.length<needed;i++)formats.push(PAD_FORMATS[i%PAD_FORMATS.length]);
 const briefs=buildBriefs({day,formats:orderFormats(formats,day),usage:themeUsage(history),dayPosts,evidenceIds:evidence.map(e=>e.id),founderEvidenceIds:evidence.filter(e=>e.kind==='founder').map(e=>e.id)});
 const result=await writeBriefs(briefs,{day,settings:s,history,evidence,examples,deadline:Date.now()+QUOTA_DEADLINE_MS});
 const posts=result.posts.map(p=>({text:p.text,alternative:p.alternative,category:FORMAT_CATEGORY[p.brief.format],format:p.brief.format,theme:p.brief.theme,angle:p.brief.angle,topic:p.topic,reason:p.reason,evidenceId:p.evidenceId,hypothesis:p.hypothesis,sources:p.sourceUrls}));
 return {posts,error:posts.length<needed?(result.failures.join('; ').slice(0,1500)||'Не удалось подготовить посты'):null};
}
export async function ensureDailyQuota(now=new Date()):Promise<QuotaResult> {
 const day=today(now),target=POSTS_PER_DAY,s=await settings();
 const dayEnd=DateTime.fromISO(day,{zone:ZONE}).set({hour:23,minute:59}).toMillis();
 const staleBefore=new Date(now.getTime()-30*60_000).toISOString();
 const plan=await one(sql`SELECT status FROM daily_plans WHERE day=${day}::date`);
 if(plan?.status==='generating'){const d=(await dayLoad(rows,day,now)).delivered;return {day,target,before:d,recycled:0,generated:0,after:d,skipped:'generating'};}
 const {before,recycled}=await transaction(async tx=>{
  await lockQuota(tx);
  const load=await dayLoad(tx,day,now),before=load.delivered,deficit=target-before;
  if(deficit<=0)return {before,recycled:0};
  const candidates=await tx(sql`SELECT p.*,(SELECT count(*) FROM publish_attempts a WHERE a.post_id=p.id AND a.phase='failed')::int AS failed_attempts FROM posts p
 WHERE p.root_id IS NULL AND COALESCE((p.scheduled_at AT TIME ZONE 'Europe/Kyiv')::date,p.plan_day)=${day}::date
  AND (p.status='missed' OR (p.status='scheduled' AND p.scheduled_at<=${staleBefore}::timestamptz) OR (p.status='draft' AND p.generated) OR p.status='blocked')
 ORDER BY CASE WHEN p.status IN ('missed','scheduled') THEN 0 WHEN p.status='draft' THEN 1 ELSE 2 END,p.scheduled_at ASC NULLS LAST,p.id
 FOR UPDATE OF p`);
  const kept:Record<string,any>[]=[];
  for(const post of candidates){
   if(post.status==='blocked'&&post.failed_attempts>=2)continue;
   if(checkText(post.text,s).length)continue;
   if(post.evidence_id){
    const [source]=await tx(sql`SELECT confirmed,permission,kind FROM growth_sources WHERE id=${post.evidence_id}::uuid`);
    if(!source||!source.confirmed||(source.kind==='customer'&&!source.permission))continue;
   }
   if(post.expires_at&&!(Date.parse(post.expires_at)>dayEnd))continue;
   kept.push(post);
  }
  if(!kept.length)return {before,recycled:0};
  const slots=quotaSlots(day,Math.min(deficit,kept.length),load.occupied,now);
  for(let i=0;i<slots.length;i++){
   const p=kept[i],{failed_attempts,...snapshot}=p;
   await tx(sql`INSERT INTO revisions(post_id,revision,snapshot,reason) VALUES(${p.id}::uuid,${p.revision},${JSON.stringify(snapshot)}::jsonb,${'Ежедневная норма: автоматическая публикация'}) ON CONFLICT(post_id,revision) DO NOTHING`);
   await tx(sql`UPDATE posts SET status='scheduled',scheduled_at=${slots[i]}::timestamptz,error=NULL,revision=revision+1,updated_at=now() WHERE id=${p.id}::uuid AND status=${p.status}`);
  }
  return {before,recycled:slots.length};
 });
 let posts:QuotaPost[]=[],genError:string|null=null;
 const remaining=target-before-recycled;
 // A paused account cannot publish, so new posts written for today would only expire: recycle what exists, write nothing new.
 if(remaining>0&&!s.paused){try{({posts,error:genError}=await generateQuotaPosts(day,remaining,s));}catch(e){genError=safeMessage(e);}}
 let generated=0;
 if(posts.length)generated=await transaction(async tx=>{
  await lockQuota(tx);
  const load=await dayLoad(tx,day,now),need=target-load.delivered;
  if(need<=0)return 0;
  const usable:QuotaPost[]=[];
  for(const p of posts){
   if(p.evidenceId){
    const [source]=await tx(sql`SELECT * FROM growth_sources WHERE id=${p.evidenceId}::uuid FOR SHARE`);
    if(!source||!source.confirmed||(source.kind==='customer'&&!source.permission))continue;
    p.hypothesis=source.hypothesis;
   }
   usable.push(p);
  }
  const slots=quotaSlots(day,Math.min(need,usable.length),load.occupied,now);
  if(!slots.length)return 0;
  const [{next}]=await tx(sql`SELECT COALESCE(MAX(slot),-1)+1 AS next FROM posts WHERE plan_day=${day}::date`);
  for(let i=0;i<slots.length;i++){
   const p=usable[i];
   await tx(sql`INSERT INTO posts(text,alternative,category,status,scheduled_at,sources,topic,reason,generated,plan_day,slot,evidence_id,hypothesis,format,theme,angle)
 VALUES(${p.text},${p.alternative},${p.category},'scheduled',${slots[i]}::timestamptz,${JSON.stringify(p.sources)}::jsonb,${p.topic},${p.reason},true,${day}::date,${Number(next)+i},${p.evidenceId}::uuid,${p.hypothesis},${p.format},${p.theme},${p.angle})`);
  }
  return slots.length;
 });
 const after=(await dayLoad(rows,day,now)).delivered,changed=recycled+generated;
 if(changed>0)await rows(sql`INSERT INTO daily_plans(day,status,count,slots) VALUES(${day}::date,'ready',${after},'[]'::jsonb)
 ON CONFLICT(day) DO UPDATE SET status='ready',count=EXCLUDED.count,updated_at=now() WHERE daily_plans.status<>'generating'`);
 const gate=await publishingGate(s),details={day,target,before,recycled,generated,after};
 if(after<target)await event('quota','warning',(`Норма ${day}: ${after} из ${target}.`+(genError?' '+genError:'')+(gate?` Публикация сейчас невозможна: ${gate}.`:'')).slice(0,4000),details);
 else if(changed>0)await event('quota','success',`Норма ${day}: добавлено ${changed}, всего ${after} из ${target}.`+(gate?` Публикация сейчас невозможна: ${gate}.`:''),details);
 return {day,target,before,recycled,generated,after};
}
