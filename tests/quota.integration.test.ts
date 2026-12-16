import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { DateTime } from 'luxon';
vi.mock('../server/providers/deepseek',()=>({generate:vi.fn(),search:vi.fn()}));
vi.mock('../server/providers/threads',()=>({connection:vi.fn(async()=>({username:'mimiao.crm'})),threads:vi.fn(),paged:vi.fn(async()=>[]),mediaFields:'id,text',refreshToken:vi.fn()}));
import { pool, sql, rows, one } from '../server/db';
import { config } from '../server/config';
import { migrate } from '../server/migrate';
import { defaults } from '../server/defaults';
import { ensureDailyQuota } from '../server/services/quota';
import { generate } from '../server/providers/deepseek';
import { AppError, ProviderError } from '../server/errors';
import { textFor, briefSpec } from './helpers/brief-text';
const NOW=new Date('2026-11-10T10:05:00Z'),DAY='2026-11-10';
const kyiv=(values:string[])=>values.map(v=>DateTime.fromJSDate(new Date(v)).setZone('Europe/Kyiv').toFormat('HH:mm'));
let call=0;
const writer=(input:any)=>{const k=call++;const spec=briefSpec(input);return {variants:[{text:textFor(spec,k,'A')},{text:textFor(spec,k,'B')}],topic:`Тема ${k}`,reason:'Причина'};};
const editor=(input:any)=>({items:input.items.map((item:any)=>({index:item.index,pick:'A',blocking:[],weak:false,note:'ok'}))});
const callsOf=(kind:string)=>vi.mocked(generate).mock.calls.filter(c=>c[0]===kind);
async function insertPost(f:{text:string;status:string;at:string;published?:boolean;generated?:boolean;planDay?:string;slot?:number;format?:string}) {
 return (await one(sql`INSERT INTO posts(text,status,scheduled_at,published_at,generated,plan_day,slot,format) VALUES(${f.text},${f.status},${f.at}::timestamptz,${f.published?f.at:null}::timestamptz,${!!f.generated},${f.planDay??null}::date,${f.slot??null}::integer,${f.format??null}) RETURNING *`))!;
}
beforeAll(async()=>{expect(new URL(config.databaseUrl).pathname).toBe('/studio_test');await migrate();});
beforeEach(async()=>{
 vi.clearAllMocks();
 await pool.query('TRUNCATE posts,revisions,publish_attempts,daily_plans,operations,growth_sources CASCADE');
 await rows(sql`UPDATE settings SET value=${JSON.stringify({...defaults,paused:false})}::jsonb WHERE id=1`);
 config.livePublishing=true;config.publishingMode='api';call=0;
 vi.mocked(generate).mockImplementation(async(kind,_instruction,input:any)=>(kind==='post-review'?editor(input):writer(input)) as any);
});
afterAll(async()=>{await pool.end();});
describe('daily quota',()=>{
 it("promotes today's generated drafts and fills the rest to seven",async()=>{
  await insertPost({text:'Наявний допис номер 1',status:'published',at:'2026-11-10T07:00:00Z',published:true});
  await insertPost({text:'Наявний допис номер 2',status:'published',at:'2026-11-10T09:00:00Z',published:true});
  const drafts=[];
  for(const [i,at] of ['2026-11-10T11:00:00Z','2026-11-10T13:00:00Z','2026-11-10T15:00:00Z'].entries())drafts.push(await insertPost({text:`Наявний допис номер ${i+3}`,status:'draft',at,generated:true,planDay:DAY,slot:i}));
  const manual=await insertPost({text:'Наявний допис номер 6',status:'draft',at:'2026-11-10T17:00:00Z'});
  const cancelled=await insertPost({text:'Наявний допис номер 7',status:'cancelled',at:'2026-11-10T19:00:00Z',generated:true});
  expect(await ensureDailyQuota(NOW)).toEqual({day:DAY,target:7,before:2,recycled:3,generated:2,after:7});
  for(const [i,d] of drafts.entries()){
   const row=(await one(sql`SELECT status,scheduled_at,revision FROM posts WHERE id=${d.id}::uuid`))!;
   expect(row.status).toBe('scheduled');
   expect(new Date(row.scheduled_at).toISOString()).toBe(['2026-11-10T12:00:00.000Z','2026-11-10T14:00:00.000Z','2026-11-10T16:00:00.000Z'][i]);
   expect(row.revision).toBe(d.revision+1);
   expect(await rows(sql`SELECT id FROM revisions WHERE post_id=${d.id}::uuid`)).toHaveLength(1);
  }
  const fresh=await rows(sql`SELECT * FROM posts WHERE generated AND format IS NOT NULL ORDER BY slot`);
  expect(fresh).toHaveLength(2);
  expect(fresh.every(p=>p.status==='scheduled'&&p.evidence_id===null&&p.plan_day===DAY)).toBe(true);
  expect(fresh.map(p=>p.sources)).toEqual([[],[]]);
  expect(fresh.every(p=>!!p.alternative&&p.theme!==null&&p.angle!==null)).toBe(true);
  expect(kyiv(fresh.map(p=>p.scheduled_at))).toEqual(['20:00','21:30']);
  expect(fresh.map(p=>p.slot)).toEqual([3,4]);
  expect((await one(sql`SELECT status FROM posts WHERE id=${manual.id}::uuid`))!.status).toBe('draft');
  expect((await one(sql`SELECT status FROM posts WHERE id=${cancelled.id}::uuid`))!.status).toBe('cancelled');
  expect(await one(sql`SELECT status,count FROM daily_plans WHERE day=${DAY}::date`)).toMatchObject({status:'ready',count:7});
  expect(callsOf('post-writer')).toHaveLength(2);
  expect(callsOf('post-review')).toHaveLength(1);
  expect(vi.mocked(generate)).toHaveBeenCalledTimes(3);
  const ops=await rows(sql`SELECT status FROM operations WHERE kind='quota'`);
  expect(ops).toHaveLength(1);expect(ops[0].status).toBe('success');
 });
 it('does nothing when seven posts are already published or scheduled',async()=>{
  for(const [i,at] of ['06:00','07:00','08:00','09:00'].entries())await insertPost({text:`Наявний допис номер ${i+1}`,status:'published',at:`2026-11-10T${at}:00Z`,published:true});
  for(const [i,at] of ['12:00','13:00','14:00'].entries())await insertPost({text:`Наявний допис номер ${i+5}`,status:'scheduled',at:`2026-11-10T${at}:00Z`});
  expect(await ensureDailyQuota(NOW)).toMatchObject({before:7,recycled:0,generated:0,after:7});
  expect(generate).not.toHaveBeenCalled();
  expect(await rows(sql`SELECT id FROM operations WHERE kind='quota'`)).toHaveLength(0);
 });
 it('recycles missed posts and retries a blocked post only once',async()=>{
  const missed=await insertPost({text:'Наявний допис номер 1',status:'missed',at:'2026-11-10T07:00:00Z',generated:true});
  const a=await insertPost({text:'Наявний допис номер 2',status:'blocked',at:'2026-11-10T08:00:00Z',generated:true});
  const b=await insertPost({text:'Наявний допис номер 3',status:'blocked',at:'2026-11-10T08:30:00Z',generated:true});
  const c=await insertPost({text:'Найкраща CRM для вашої школи',status:'blocked',at:'2026-11-10T09:00:00Z',generated:true});
  const attempt=(post:Record<string,any>)=>rows(sql`INSERT INTO publish_attempts(post_id,revision,phase,transport) VALUES(${post.id}::uuid,${post.revision},'failed','api')`);
  await attempt(a);await attempt(b);await attempt(b);
  expect(await ensureDailyQuota(NOW)).toMatchObject({before:0,recycled:2,generated:5,after:7});
  const status=async(id:string)=>(await one(sql`SELECT status,scheduled_at FROM posts WHERE id=${id}::uuid`))!;
  const m=await status(missed.id),ar=await status(a.id);
  expect(m.status).toBe('scheduled');expect(kyiv([m.scheduled_at])).toEqual(['14:00']);
  expect(ar.status).toBe('scheduled');expect(kyiv([ar.scheduled_at])).toEqual(['16:00']);
  expect((await status(b.id)).status).toBe('blocked');
  expect((await status(c.id)).status).toBe('blocked');
  const scheduled=(await rows(sql`SELECT scheduled_at FROM posts WHERE status='scheduled' AND (scheduled_at AT TIME ZONE 'Europe/Kyiv')::date=${DAY}::date ORDER BY scheduled_at`)).map(r=>Date.parse(r.scheduled_at));
  expect(scheduled).toHaveLength(7);
  for(let i=0;i<scheduled.length;i++){
   expect(scheduled[i]).toBeGreaterThanOrEqual(Date.parse('2026-11-10T10:10:00Z'));
   if(i)expect(scheduled[i]-scheduled[i-1]).toBeGreaterThanOrEqual(10*60_000);
  }
 });
 it('retries a brief whose first draft is rejected',async()=>{
  for(const [i,h] of [11,12,13,14,15].entries())await insertPost({text:`Наявний допис номер ${i+1}`,status:'scheduled',at:`2026-11-10T${h}:00:00Z`});
  let failed=false;
  vi.mocked(generate).mockImplementation(async(kind,_instruction,input:any)=>{
   if(kind==='post-review')return editor(input) as any;
   if(!failed){failed=true;throw new AppError(502,'Стиль','GENERATION_STYLE_INVALID');}
   return writer(input) as any;
  });
  expect(await ensureDailyQuota(NOW)).toMatchObject({before:5,generated:2,after:7});
  expect(callsOf('post-writer')).toHaveLength(3);
  expect(callsOf('post-review')).toHaveLength(2);
 });
 it('reports a shortfall without throwing when the provider keeps failing',async()=>{
  vi.mocked(generate).mockReset();
  vi.mocked(generate).mockRejectedValue(new ProviderError(500,'deepseek.generate'));
  expect(await ensureDailyQuota(NOW)).toEqual({day:DAY,target:7,before:0,recycled:0,generated:0,after:0});
  expect(generate).toHaveBeenCalledTimes(3);
  const ops=await rows(sql`SELECT status,message FROM operations WHERE kind='quota'`);
  expect(ops).toHaveLength(1);expect(ops[0].status).toBe('warning');expect(ops[0].message).toContain('0 из 7');
 });
 it('counts unknown and publishing posts as delivered and leaves them untouched',async()=>{
  const u=await insertPost({text:'Наявний допис номер 1',status:'unknown',at:'2026-11-10T07:00:00Z'});
  const p=await insertPost({text:'Наявний допис номер 2',status:'publishing',at:'2026-11-10T09:00:00Z'});
  expect(await ensureDailyQuota(NOW)).toMatchObject({before:2,generated:5,after:7});
  for(const post of [u,p]){
   const row=(await one(sql`SELECT status,revision FROM posts WHERE id=${post.id}::uuid`))!;
   expect(row.status).toBe(post.status);expect(row.revision).toBe(post.revision);
  }
 });
 it('skips a day whose plan is being generated',async()=>{
  await rows(sql`INSERT INTO daily_plans(day,status,count,slots) VALUES('2026-11-10','generating',8,'[]')`);
  expect(await ensureDailyQuota(NOW)).toMatchObject({skipped:'generating',recycled:0,generated:0});
  expect(generate).not.toHaveBeenCalled();
  expect(await rows(sql`SELECT id FROM posts`)).toHaveLength(0);
 });
 it('gives the product slot a confirmed source',async()=>{
  const source=(await one(sql`INSERT INTO growth_sources(title,text,kind,hypothesis,confirmed) VALUES('Нотатка','Підтверджений матеріал про облік','public','accounting',true) RETURNING id`))!;
  const formats=['product','product','question','dilemma','story','opinion'];
  for(const [i,h] of [11,12,13,14,15,16].entries())await insertPost({text:`Наявний допис номер ${i+1}`,status:'scheduled',at:`2026-11-10T${h}:00:00Z`,format:formats[i]});
  expect(await ensureDailyQuota(NOW)).toMatchObject({generated:1,after:7});
  const fresh=(await one(sql`SELECT evidence_id,hypothesis,sources FROM posts WHERE generated AND format='product'`))!;
  expect(fresh.evidence_id).toBe(source.id);expect(fresh.hypothesis).toBe('accounting');expect(fresh.sources).toEqual([]);
  const writers=callsOf('post-writer');
  expect(writers).toHaveLength(1);
  expect((writers[0][2] as any).evidence).not.toBeNull();
 });
 it('writes nothing new for a paused account',async()=>{
  await rows(sql`UPDATE settings SET value=jsonb_set(value,'{paused}','true'::jsonb) WHERE id=1`);
  expect(await ensureDailyQuota(NOW)).toMatchObject({generated:0,after:0});
  expect(generate).not.toHaveBeenCalled();
 });
 it('migration 010 clears the stored pause',async()=>{
  await rows(sql`UPDATE settings SET value=jsonb_set(value,'{paused}','true'::jsonb) WHERE id=1`);
  await pool.query(await readFile(new URL('../server/migrations/010_always_publish.sql',import.meta.url),'utf8'));
  expect((await one(sql`SELECT value FROM settings WHERE id=1`))!.value.paused).toBe(false);
 });
 it('migration 011 sets ten posts a day',async()=>{
  await rows(sql`UPDATE settings SET value=value||'{"dailyCount":8}'::jsonb WHERE id=1`);
  await pool.query(await readFile(new URL('../server/migrations/011_ten_posts_daily.sql',import.meta.url),'utf8'));
  expect((await one(sql`SELECT value FROM settings WHERE id=1`))!.value).toMatchObject({dailyCount:10,weeklyCount:7,adaptive:false});
 });
 it('migration 023 sets seven posts a day',async()=>{
  await rows(sql`UPDATE settings SET value=value||'{"dailyCount":10}'::jsonb WHERE id=1`);
  await pool.query(await readFile(new URL('../server/migrations/023_seven_posts.sql',import.meta.url),'utf8'));
  expect((await one(sql`SELECT value FROM settings WHERE id=1`))!.value.dailyCount).toBe(7);
 });
 it('migration 012 backfills formats of reach-format posts only',async()=>{
  const life=(await one(sql`INSERT INTO posts(text,category,status,generated,created_at) VALUES('Наявний допис номер 1','life','published',true,'2026-11-12T10:00:00Z') RETURNING id`))!;
  const teaching=(await one(sql`INSERT INTO posts(text,category,status,generated,created_at) VALUES('Наявний допис номер 2','teaching','published',true,'2026-11-01T10:00:00Z') RETURNING id`))!;
  await pool.query(await readFile(new URL('../server/migrations/012_post_formats.sql',import.meta.url),'utf8'));
  expect((await one(sql`SELECT format FROM posts WHERE id=${life.id}::uuid`))!.format).toBe('dilemma');
  expect((await one(sql`SELECT format FROM posts WHERE id=${teaching.id}::uuid`))!.format).toBeNull();
 });
});
