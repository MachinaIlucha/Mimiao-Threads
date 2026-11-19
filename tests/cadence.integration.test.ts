import { beforeAll, afterAll, beforeEach, afterEach, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { DateTime } from 'luxon';
vi.mock('../server/providers/deepseek',()=>({generate:vi.fn(),search:vi.fn()}));
import { pool, sql, rows, one } from '../server/db';
import { config } from '../server/config';
import { migrate } from '../server/migrate';
import { defaults } from '../server/defaults';
import { createApp } from '../server/app';
import { prepareDay } from '../server/services/generation';
import { generate } from '../server/providers/deepseek';
import { FORMAT_CATEGORY } from '../shared/formats';
import { textFor, briefSpec } from './helpers/brief-text';
let app:Awaited<ReturnType<typeof createApp>>;
const sunday=DateTime.now().setZone('Europe/Kyiv').plus({weeks:1}).startOf('week').plus({days:6}).toISODate()!;
let call=0;
const writer=(input:any)=>{const k=call++;const spec=briefSpec(input);return {variants:[{text:textFor(spec,k,'A')},{text:textFor(spec,k,'B')}],topic:`Тема ${k}`,reason:'Причина'};};
const editor=(input:any)=>({items:input.items.map((item:any)=>({index:item.index,pick:'A',blocking:[],weak:false,note:'ok'}))});
beforeAll(async()=>{
 expect(new URL(config.databaseUrl).hostname).toBe('127.0.0.1');
 expect(new URL(config.databaseUrl).port).toBe('55449');
 expect(new URL(config.databaseUrl).pathname).toBe('/studio_test');
 await migrate();app=await createApp();await app.ready();
});
beforeEach(async()=>{
 vi.clearAllMocks();call=0;
 vi.mocked(generate).mockImplementation(async(kind,_instruction,input:any)=>(kind==='post-review'?editor(input):writer(input)) as any);
 await pool.query('TRUNCATE posts,revisions,daily_plans,operations,growth_sources CASCADE');
 await rows(sql`UPDATE settings SET value=${JSON.stringify(defaults)}::jsonb WHERE id=1`);
});
afterAll(async()=>{await app.close();await pool.end();});
afterEach(()=>vi.useRealTimers());

it('upgrades the stored cadence and keeps it through repeated startup migrations',async()=>{
 await rows(sql`UPDATE settings SET value=value||'{"dailyCount":1,"weeklyCount":5,"paused":false,"knowledge":"Keep owner facts"}'::jsonb WHERE id=1`);
 await rows(sql`INSERT INTO daily_plans(day,status,count,slots) VALUES(${sunday}::date,'ready',0,'[]')`);
 await pool.query(await readFile(new URL('../server/migrations/008_eight_posts_daily.sql',import.meta.url),'utf8'));
 await migrate();await migrate();
 expect((await one(sql`SELECT value FROM settings WHERE id=1`))!.value).toMatchObject({dailyCount:8,weeklyCount:7,adaptive:false,paused:false,knowledge:'Keep owner facts'});
 expect(await one(sql`SELECT status,attempts FROM daily_plans WHERE day=${sunday}::date`)).toMatchObject({status:'failed',attempts:0});
});

it('upgrades the stored cadence to ten through migration 011',async()=>{
 await rows(sql`UPDATE settings SET value=value||'{"dailyCount":8,"knowledge":"Keep owner facts"}'::jsonb WHERE id=1`);
 await pool.query(await readFile(new URL('../server/migrations/011_ten_posts_daily.sql',import.meta.url),'utf8'));
 await migrate();await migrate();
 expect((await one(sql`SELECT value FROM settings WHERE id=1`))!.value).toMatchObject({dailyCount:10,weeklyCount:7,adaptive:false,knowledge:'Keep owner facts'});
});

it('persists ten through settings saves and rejects the obsolete one-post mode',async()=>{
 const login=await app.inject({method:'POST',url:'/api/auth/login',headers:{origin:config.publicUrl},payload:{password:'integration-password'}});
 expect(login.statusCode).toBe(200);
 const headers={cookie:login.headers['set-cookie']!.toString().split(';')[0],origin:config.publicUrl,'x-csrf-token':login.json().csrf};
 expect((await app.inject({method:'PUT',url:'/api/settings',headers,payload:{...defaults,dailyCount:1,weeklyCount:5}})).statusCode).toBe(400);
 const saved=await app.inject({method:'PUT',url:'/api/settings',headers,payload:{...defaults,voice:'Updated owner voice'}});
 expect(saved.statusCode).toBe(200);expect(saved.json()).toMatchObject({dailyCount:10,weeklyCount:7,adaptive:false,voice:'Updated owner voice'});
});

it('saves exactly ten weekend drafts and does not regenerate a completed day',async()=>{
 await expect(prepareDay(sunday)).resolves.toMatchObject({count:10});
 const posts=await rows(sql`SELECT * FROM posts WHERE plan_day=${sunday}::date ORDER BY scheduled_at`);
 expect(posts).toHaveLength(10);expect(posts.every(p=>p.status==='draft')).toBe(true);
 expect(posts.map(p=>DateTime.fromJSDate(new Date(p.scheduled_at)).setZone('Europe/Kyiv').toFormat('HH:mm'))).toEqual(['09:00','10:30','12:00','13:30','15:00','16:30','18:00','19:30','21:00','22:30']);
 expect(posts.every(p=>!!p.format&&!!p.theme&&!!p.alternative&&p.category===FORMAT_CATEGORY[p.format as keyof typeof FORMAT_CATEGORY])).toBe(true);
 expect(await one(sql`SELECT status,count FROM daily_plans WHERE day=${sunday}::date`)).toEqual({status:'ready',count:10});
 await expect(prepareDay(sunday)).resolves.toMatchObject({existing:true});
 expect(generate).toHaveBeenCalledTimes(11);
 expect(vi.mocked(generate).mock.calls.filter(c=>c[0]==='post-writer')).toHaveLength(10);
 expect(vi.mocked(generate).mock.calls.filter(c=>c[0]==='post-review')).toHaveLength(1);
 expect(await rows(sql`SELECT id FROM posts WHERE plan_day=${sunday}::date`)).toHaveLength(10);
});

it('replaces today with the drafts that fit at hourly spacing while preserving tomorrow and the old revision',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-31T14:00:00Z'));
 await rows(sql`INSERT INTO daily_plans(day,status,count,slots) VALUES('2026-10-31','ready',1,'[]'),('2026-11-01','ready',8,'[]')`);
 const old=(await one(sql`INSERT INTO posts(text,status,plan_day,slot,scheduled_at) VALUES('Old draft','draft','2026-10-31',0,'2026-10-31T18:00:00+02:00') RETURNING *`))!;
 const tomorrow=(await one(sql`INSERT INTO posts(text,status,plan_day,slot,scheduled_at) VALUES('Tomorrow draft','draft','2026-11-01',0,'2026-11-01T09:00:00+02:00') RETURNING *`))!;
 await expect(prepareDay('2026-10-31',{manual:true,regenerate:true,minIntervalMinutes:60})).resolves.toMatchObject({count:8});
 const posts=await rows(sql`SELECT * FROM posts WHERE plan_day='2026-10-31' ORDER BY scheduled_at`);
 expect(posts).toHaveLength(8);expect(posts.every(p=>p.status==='draft')).toBe(true);
 expect(posts.map(p=>DateTime.fromJSDate(new Date(p.scheduled_at)).setZone('Europe/Kyiv').toFormat('HH:mm'))).toEqual(['16:05','17:05','18:05','19:05','20:05','21:05','22:05','23:05']);
 expect(await one(sql`SELECT status,count,min_interval_minutes FROM daily_plans WHERE day='2026-10-31'`)).toEqual({status:'ready',count:8,min_interval_minutes:60});
 expect(await one(sql`SELECT status,count,min_interval_minutes FROM daily_plans WHERE day='2026-11-01'`)).toEqual({status:'ready',count:8,min_interval_minutes:90});
 expect(await one(sql`SELECT * FROM posts WHERE id=${tomorrow.id}::uuid`)).toEqual(tomorrow);
 expect(await one(sql`SELECT status,plan_day FROM posts WHERE id=${old.id}::uuid`)).toEqual({status:'cancelled',plan_day:null});
 expect((await one(sql`SELECT snapshot FROM revisions WHERE post_id=${old.id}::uuid`))!.snapshot.text).toBe('Old draft');
});

it('rejects compact spacing for automatic or future generation',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-31T14:00:00Z'));
 await expect(prepareDay('2026-10-31',{minIntervalMinutes:60})).rejects.toMatchObject({statusCode:400});
 await expect(prepareDay('2026-11-01',{manual:true,minIntervalMinutes:60})).rejects.toMatchObject({statusCode:400});
 expect(generate).not.toHaveBeenCalled();
});
