import { POSTS_PER_DAY, DAYS_PER_WEEK } from '../../shared/cadence.js';
import { growthDay } from '../../shared/growth.js';
import { formatMix } from '../../shared/formats.js';
import { DateTime } from 'luxon';
import { sql, rows, one } from '../db.js';
import { settings, event, heartbeat } from './state.js';
import { availableSlotsFor, slotCapacity, tomorrow, ZONE } from '../domain/schedule.js';
import { AppError } from '../errors.js';
import { orderFormats } from '../domain/post-formats.js';
import { buildBriefs } from '../domain/briefs.js';
import { editableDayPosts, assertDayResolved, writeDayPlan, occupiedDayTimes } from './plan-write.js';
import { loadWriterData, themeUsage, dayPostsFor, writeBriefs, toCandidate } from './post-writer.js';
import { formatSequence } from './performance.js';
/** No new writer call starts after this; the hourly top-up fills whatever is still missing. */
export const PREPARE_DEADLINE_MS=15*60_000;
/** A same-day plan keeps time for writing before its first slot. */
const TODAY_MARGIN_MS=25*60_000;
export async function prepareDay(day=tomorrow(),options:{regenerate?:boolean;manual?:boolean;minIntervalMinutes?:60|90}={}) {
 const date=DateTime.fromISO(day,{zone:ZONE});
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!date.isValid||date.toISODate()!==day)throw new AppError(400,'Некорректная дата');
 const todayKyiv=DateTime.now().setZone(ZONE).toISODate()!;
 if(day<todayKyiv)throw new AppError(400,'Выберите сегодняшний или будущий день');
 if(options.minIntervalMinutes===60&&(!options.manual||day!==todayKyiv))throw new AppError(400,'Часовой интервал доступен только при ручной подготовке сегодняшнего плана');
 const s=await settings();
 if(!options.manual&&!growthDay(date.weekday,s.weeklyCount??DAYS_PER_WEEK)){
  await rows(sql`INSERT INTO daily_plans(day,status,count,slots) VALUES(${day}::date,'ready',0,'[]') ON CONFLICT(day) DO NOTHING`);
  return {day,count:0,skipped:true};
 }
 const replacing=options.regenerate?await editableDayPosts(rows,day):[];
 const replacedIds=replacing.map(p=>String(p.id));
 const occupied=await occupiedDayTimes(rows,day,replacedIds);
 const existing=await one<{count:number}>(sql`SELECT count(*)::int AS count FROM posts WHERE root_id IS NULL AND status IN ('published','publishing','unknown','scheduled') AND COALESCE(CASE WHEN status='published' THEN published_at END,scheduled_at)>=(${day}::date::timestamp AT TIME ZONE 'Europe/Kyiv') AND COALESCE(CASE WHEN status='published' THEN published_at END,scheduled_at)<((${day}::date+1)::timestamp AT TIME ZONE 'Europe/Kyiv') AND id::text NOT IN (SELECT jsonb_array_elements_text(${JSON.stringify(replacedIds)}::jsonb))`);
 const wanted=Math.max(0,(s.dailyCount??POSTS_PER_DAY)-Number(existing?.count??0));
 const horizon=day===todayKyiv?new Date(Date.now()+TODAY_MARGIN_MS):new Date();
 let minIntervalMinutes:60|90=options.minIntervalMinutes??90;
 let capacity=slotCapacity(day,occupied,horizon,minIntervalMinutes);
 if(capacity<wanted&&options.minIntervalMinutes===undefined){
  const compact=slotCapacity(day,occupied,horizon,60);
  if(compact>capacity){minIntervalMinutes=60;capacity=compact;}
 }
 const count=Math.min(wanted,capacity);
 if(count<1){
  if(options.manual)throw new AppError(409,'На этот день нет свободного времени для новых постов');
  await rows(sql`INSERT INTO daily_plans(day,status,count,slots) VALUES(${day}::date,'ready',0,'[]') ON CONFLICT(day) DO NOTHING`);
  return {day,count:0,skipped:true};
 }
 const slots=availableSlotsFor(day,count,occupied,horizon,[],minIntervalMinutes);
 const claimed=await one(sql`INSERT INTO daily_plans(day,status,count,slots,experiment_arm) VALUES(${day}::date,'generating',${count},${JSON.stringify(slots)}::jsonb,${null}) ON CONFLICT(day) DO UPDATE SET status='generating',count=EXCLUDED.count,slots=EXCLUDED.slots,experiment_arm=EXCLUDED.experiment_arm,attempts=daily_plans.attempts+1,updated_at=now() WHERE daily_plans.status='failed' OR (daily_plans.status='ready' AND (${!!options.regenerate} OR (${!!options.manual} AND daily_plans.count=0))) RETURNING *`);
 if(!claimed)return {day,existing:true};
 const attempts=Number(claimed.attempts);
 try {
  if(!options.regenerate&&await one(sql`SELECT id FROM posts WHERE plan_day=${day}::date LIMIT 1`))throw new AppError(409,'Предыдущий план сохранён. Используйте перегенерацию, чтобы заменить его.');
  await assertDayResolved(rows,day);
  const {history,evidence,examples}=await loadWriterData();
  const sequence=await formatSequence();
  const briefs=buildBriefs({day,formats:orderFormats(formatMix(count,sequence),day),usage:themeUsage(history),dayPosts:dayPostsFor(history,day,replacedIds),evidenceIds:evidence.map(e=>e.id),founderEvidenceIds:evidence.filter(e=>e.kind==='founder').map(e=>e.id)});
  const touch=async()=>{await rows(sql`UPDATE daily_plans SET updated_at=now() WHERE day=${day}::date AND status='generating' AND attempts=${attempts}`);};
  const result=await writeBriefs(briefs,{day,settings:s,history,evidence,examples,deadline:Date.now()+PREPARE_DEADLINE_MS,onProgress:touch});
  const approved=result.posts,partial=approved.length<count,failure=result.failures.join('; ').slice(0,3500);
  // A partial result is saved only when it keeps at least half the request and, on regeneration, at least as many posts as it archives; the hourly top-up fills the rest.
  if(partial&&(approved.length<replacing.length||approved.length<Math.ceil(count/2)))throw new AppError(502,`Подготовлено ${approved.length} из ${count}. ${failure}`.trim(),'GENERATION_INVALID');
  await writeDayPlan(day,approved.map(toCandidate),[],null,replacing,!!options.regenerate,[],minIntervalMinutes,attempts);
  if(partial)await event('generation','warning',`План на ${day}: подготовлено ${approved.length} из ${count}. ${failure}`.slice(0,4000),{day,count:approved.length,requested:count});
  await heartbeat('generation');await event('generation','success',`План на ${day} подготовлен`,{day,count:approved.length,replaced:replacing.length});
  return {day,count:approved.length,...(partial?{requested:count,partial:true}:{})};
 }catch(e){await rows(sql`UPDATE daily_plans SET status='failed',updated_at=now() WHERE day=${day}::date AND attempts=${attempts}`);throw e;}
}
export async function replaceExpired() {
 await rows(sql`UPDATE posts SET status='blocked',revision=revision+1,error='Источник устарел. Проверьте материал и согласуйте новую версию.',updated_at=now() WHERE status='scheduled' AND expires_at IS NOT NULL AND expires_at<=now()+interval '30 minutes' AND scheduled_at BETWEEN now() AND now()+interval '1 hour'`);
}
