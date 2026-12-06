import { DateTime } from 'luxon';
import { sql, rows, one } from '../db.js';
import { config } from '../config.js';
import { AppError } from '../errors.js';
import { pack } from '../packs/index.js';
import { settings, event, heartbeat } from './state.js';
import type { FoundPost } from '../browser/discovery.js';
import { platform } from '../platforms/index.js';
import { draftThreadReply } from './discussions.js';
import { ZONE } from '../domain/schedule.js';
export const DISCOVERY_DAILY_LIMIT=10, KEYWORDS_PER_RUN=3, MAX_AGE_HOURS=24, MAX_REPLIES=15, MIN_TEXT=40;
export function looksUkrainian(text:string):boolean { return /[іїєґ]/iu.test(text)&&!/[ыэъё]/iu.test(text); }
/** Fresh Ukrainian posts by others that still have room for a visible reply, newest first, without known or repeated URLs. */
export function selectOpportunities(found:readonly FoundPost[],known:ReadonlySet<string>,now=Date.now()):FoundPost[] {
 const self=platform().self();
 const seen=new Set<string>();
 return found.filter(p=>{
  if(p.username===self||known.has(p.url)||seen.has(p.url))return false;
  seen.add(p.url);
  const at=Date.parse(p.publishedAt);
  return Number.isFinite(at)&&at<=now+60_000&&now-at<=MAX_AGE_HOURS*3600_000&&p.replies!==null&&p.replies<=MAX_REPLIES&&[...p.text].length>=MIN_TEXT&&pack().isTargetLanguage(p.text);
 }).sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
}
/** Three keywords per run; the start moves with the Kyiv day and the run (before 12:00, before 17:00, later). */
export function keywordsForRun(keywords:readonly string[],now=new Date()):string[] {
 if(!keywords.length)return [];
 const local=DateTime.fromJSDate(now,{zone:ZONE}),run=local.hour<12?0:local.hour<17?1:2;
 const start=((local.ordinal*3+run)*KEYWORDS_PER_RUN)%keywords.length;
 return Array.from({length:Math.min(KEYWORDS_PER_RUN,keywords.length)},(_,i)=>keywords[(start+i)%keywords.length]);
}
export async function discoverThreads(now=new Date()):Promise<{searched:number;found:number;stored:number}> {
 if(config.publishingMode!=='browser')return {searched:0,found:0,stored:0};
 const s=await settings();
 const used=await one<{count:number}>(sql`SELECT count(*)::int AS count FROM replies WHERE kind='opportunity' AND discovered_at>=(date_trunc('day',now() AT TIME ZONE 'Europe/Kyiv') AT TIME ZONE 'Europe/Kyiv')`);
 const remaining=DISCOVERY_DAILY_LIMIT-Number(used?.count??0);
 if(remaining<=0)return {searched:0,found:0,stored:0};
 const keywords=keywordsForRun(s.replyKeywords?.length?s.replyKeywords:pack().settingsDefaults().replyKeywords??[],now);
 const found:FoundPost[]=[];let searched=0;
 for(const keyword of keywords){
  try{found.push(...await platform().searchRecent(keyword));searched++;}
  catch(error){if(error instanceof AppError&&error.code==='BROWSER_LOGIN_REQUIRED')throw error;await event('discovery','warning','Поиск Threads недоступен',{keyword});}
 }
 const known=new Set((await rows<{source_url:string}>(sql`SELECT source_url FROM replies WHERE kind='opportunity' AND source_url IS NOT NULL`)).map(r=>r.source_url));
 const picked=selectOpportunities(found,known,now.getTime()).slice(0,remaining);
 let stored=0;
 for(const post of picked){
  const code=platform().postCode(post.url);if(!code)continue;
  const row=await one<{id:string;username:string;text:string}>(sql`INSERT INTO replies(provider_id,username,text,source_url,created_at,kind) VALUES(${'browser:'+code},${post.username},${post.text.slice(0,3000)},${post.url},${post.publishedAt}::timestamptz,'opportunity') ON CONFLICT(provider_id) DO NOTHING RETURNING id,username,text`);
  if(!row)continue;
  stored++;
  try{await draftThreadReply(row);}catch{await event('replies.draft','warning','Не удалось подготовить черновик ответа',{replyId:row.id});}
 }
 await heartbeat('discovery');
 await event('discovery','success',`Найдено постов: ${found.length}, добавлено веток: ${stored}`,{searched,found:found.length,stored});
 return {searched,found:found.length,stored};
}
