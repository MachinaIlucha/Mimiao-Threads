import type { SQL } from 'drizzle-orm';
import { sql, transaction } from '../db.js';
import { lockKey } from '../account.js';
import { availableSlotsFor } from '../domain/schedule.js';
import { AppError } from '../errors.js';

type Query=<R=Record<string,any>>(query:SQL)=>Promise<R[]>;
type Post=Record<string,any>;
type Candidate={evidenceId:string|null;hypothesis:string|null;text:string;alternative:string;category:string;sourceUrls:string[];topic:string;reason:string;trendId:string|null;format?:string|null;theme?:string|null;angle?:string|null};
export async function editableDayPosts(query:Query,day:string,lock=false):Promise<Post[]> {
 return query(sql`SELECT * FROM posts WHERE root_id IS NULL AND status IN ('draft','scheduled','blocked','missed') AND COALESCE((scheduled_at AT TIME ZONE 'Europe/Kyiv')::date,plan_day)=${day}::date ORDER BY id ${lock?sql`FOR UPDATE`:sql``}`);
}
export async function assertDayResolved(query:Query,day:string) {
 const unresolved=await query(sql`SELECT id FROM posts WHERE root_id IS NULL AND status IN ('publishing','unknown') AND COALESCE((scheduled_at AT TIME ZONE 'Europe/Kyiv')::date,plan_day)=${day}::date LIMIT 1`);
 if(unresolved.length)throw new AppError(409,'Сначала разрешите незавершённую публикацию на выбранный день.');
}
/** Times of root posts from the day before to two days after `day` (Kyiv) that new slots must keep away from. */
export async function occupiedDayTimes(query:Query,day:string,excludeIds:readonly string[]=[]):Promise<string[]> {
 const found=await query<{at:string|null}>(sql`SELECT CASE WHEN status='published' THEN COALESCE(published_at,scheduled_at) ELSE scheduled_at END AS at FROM posts WHERE root_id IS NULL AND status IN ('draft','scheduled','publishing','published','unknown','blocked','missed') AND id::text NOT IN (SELECT jsonb_array_elements_text(${JSON.stringify(excludeIds)}::jsonb)) AND COALESCE(CASE WHEN status='published' THEN published_at END,scheduled_at) BETWEEN ((${day}::date-interval '1 day') AT TIME ZONE 'Europe/Kyiv') AND ((${day}::date+interval '2 days') AT TIME ZONE 'Europe/Kyiv')`);
 return found.map(p=>p.at).filter((at):at is string=>!!at);
}
export async function writeDayPlan(day:string,posts:Candidate[],trends:Post[],arm:string|null,snapshot:Post[],regenerate:boolean,rankedHours:number[]=[],minIntervalMinutes:60|90=90,claimedAttempts?:number) {
 await transaction(async tx=>{
  await tx(sql`SELECT pg_advisory_xact_lock(${lockKey(7319403)}::bigint)`);
  await tx(sql`SELECT pg_advisory_xact_lock(${lockKey(7319402)}::bigint)`);
  await assertDayResolved(tx,day);
  if(regenerate){
   const current=await editableDayPosts(tx,day,true);
   if(current.length!==snapshot.length||current.some((p,i)=>p.id!==snapshot[i].id||p.revision!==snapshot[i].revision||p.status!==snapshot[i].status))throw new AppError(409,'План изменился во время подготовки. Повторите перегенерацию.');
  }
  const occupied=await occupiedDayTimes(tx,day,snapshot.map(p=>String(p.id)));
  const slots=availableSlotsFor(day,posts.length,occupied,new Date(),rankedHours,minIntervalMinutes);
  for(let i=0;i<posts.length;i++){
   if(!posts[i].trendId)continue;
   const trend=trends.find(t=>t.id===posts[i].trendId);
   if(!trend||!(new Date(trend.expires_at).getTime()>new Date(slots[i]).getTime()))throw new AppError(409,'Тема устареет до публикации. Повторите подготовку.');
  }
  for(const old of snapshot){
   await tx(sql`INSERT INTO revisions(post_id,revision,snapshot,reason) VALUES(${old.id}::uuid,${old.revision},${JSON.stringify(old)}::jsonb,${'Перегенерация плана на '+day}) ON CONFLICT(post_id,revision) DO NOTHING`);
   await tx(sql`UPDATE posts SET status='cancelled',revision=revision+1,error=NULL,plan_day=NULL,slot=NULL,updated_at=now() WHERE id=${old.id}::uuid`);
  }
  const [{next}]=await tx(sql`SELECT COALESCE(MAX(slot),-1)+1 AS next FROM posts WHERE plan_day=${day}::date`);
  for(let i=0;i<posts.length;i++){
   const p=posts[i],trend=trends.find(t=>t.id===p.trendId);
   if(p.evidenceId){
    const [source]=await tx(sql`SELECT * FROM growth_sources WHERE id=${p.evidenceId}::uuid FOR SHARE`);
    if(!source?.confirmed||(source.kind==='customer'&&!source.permission)||source.hypothesis!==p.hypothesis)throw new AppError(409,'Источник изменился во время генерации. Проверьте его снова.');
   }
   await tx(sql`INSERT INTO posts(text,alternative,category,status,scheduled_at,sources,topic,reason,expires_at,generated,plan_day,slot,experiment_arm,evidence_id,hypothesis,format,theme,angle) VALUES(${p.text},${p.alternative},${p.category},'draft',${slots[i]},${JSON.stringify(p.sourceUrls)}::jsonb,${p.topic},${p.reason},${trend?.expires_at||null},true,${day}::date,${Number(next)+i},${arm},${p.evidenceId}::uuid,${p.hypothesis},${p.format??null},${p.theme??null},${p.angle??null})`);
  }
  if(claimedAttempts===undefined)await tx(sql`UPDATE daily_plans SET status='ready',count=${posts.length},slots=${JSON.stringify(slots)}::jsonb,min_interval_minutes=${minIntervalMinutes},updated_at=now() WHERE day=${day}::date`);
  else if(!(await tx(sql`UPDATE daily_plans SET status='ready',count=${posts.length},slots=${JSON.stringify(slots)}::jsonb,min_interval_minutes=${minIntervalMinutes},updated_at=now() WHERE day=${day}::date AND status='generating' AND attempts=${claimedAttempts} RETURNING day`)).length)throw new AppError(409,'Подготовка плана была перезапущена. Этот результат не сохранён.','PLAN_SUPERSEDED');
 });
}
