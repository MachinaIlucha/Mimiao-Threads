import { beforeAll,beforeEach,afterAll,describe,it,expect,vi } from 'vitest';
vi.mock('../server/providers/threads',()=>({connection:vi.fn(async()=>({username:'mimiao.crm'})),threads:vi.fn(),paged:vi.fn(async()=>[]),mediaFields:'id,text',refreshToken:vi.fn()}));
vi.mock('../server/providers/deepseek',()=>({generate:vi.fn(),search:vi.fn(async()=>[])}));
vi.mock('../server/browser/discovery',()=>({searchRecent:vi.fn()}));
import { pool,sql,rows,one } from '../server/db';
import { migrate } from '../server/migrate';
import { defaults } from '../server/defaults';
import { createApp } from '../server/app';
import { config } from '../server/config';
import { generate } from '../server/providers/deepseek';
import { searchRecent } from '../server/browser/discovery';
import { discoverThreads } from '../server/services/discovery';
let app:Awaited<ReturnType<typeof createApp>>;
const fresh=(count:number)=>Array.from({length:count},(_,i)=>({url:`https://www.threads.com/@tutor${i}/post/CODE${i}`,username:`tutor${i}`,text:`Учні знову питають, чи можна перенести урок на інший день, номер ${i}`,publishedAt:new Date(Date.now()-i*60_000).toISOString(),replies:2,likes:1}));
beforeAll(async()=>{expect(new URL(config.databaseUrl).pathname).toBe('/studio_test');await migrate();app=await createApp();await app.ready();});
beforeEach(async()=>{
 vi.clearAllMocks();
 vi.mocked(generate).mockResolvedValue({text:'Коротко й тепло.',alternative:'Цікаво, як ви це вирішуєте з батьками учнів?',reason:'Причина'} as never);
 await pool.query('TRUNCATE replies,operations CASCADE');
 await rows(sql`UPDATE settings SET value=${JSON.stringify(defaults)}::jsonb WHERE id=1`);
 config.publishingMode='browser';
});
afterAll(async()=>{await app.close();await pool.end();});
let loginIp=100;
async function login(){const r=await app.inject({method:'POST',url:'/api/auth/login',remoteAddress:`127.0.0.${++loginIp}`,headers:{origin:config.publicUrl},payload:{password:'integration-password'}});expect(r.statusCode).toBe(200);return {cookie:r.headers['set-cookie']!.toString().split(';')[0],origin:config.publicUrl,'x-csrf-token':r.json().csrf};}
describe('reply opportunities from Threads search',()=>{
 it('stores at most ten fresh threads a day and drafts each',async()=>{
  vi.mocked(searchRecent).mockResolvedValue(fresh(12));
  await expect(discoverThreads()).resolves.toMatchObject({stored:10});
  const stored=await rows(sql`SELECT * FROM replies ORDER BY created_at DESC`);
  expect(stored).toHaveLength(10);
  for(const r of stored)expect(r).toMatchObject({kind:'opportunity',draft:'Коротко й тепло.',draft_alt:'Цікаво, як ви це вирішуєте з батьками учнів?'}),expect(r.provider_id).toMatch(/^browser:/);
 });
 it('never stores the same thread twice',async()=>{
  vi.mocked(searchRecent).mockResolvedValue(fresh(4));
  await expect(discoverThreads()).resolves.toMatchObject({stored:4});
  await expect(discoverThreads()).resolves.toMatchObject({stored:0});
  expect(await rows(sql`SELECT id FROM replies`)).toHaveLength(4);
 });
 it('respects the daily limit across runs',async()=>{
  for(let i=0;i<9;i++)await rows(sql`INSERT INTO replies(provider_id,username,text,kind,created_at,discovered_at) VALUES(${'seed:'+i},'seed','Старий пост','opportunity',now(),now())`);
  vi.mocked(searchRecent).mockResolvedValue(fresh(12));
  await expect(discoverThreads()).resolves.toMatchObject({stored:1});
 });
 it('does nothing in API publishing mode',async()=>{
  config.publishingMode='api';
  await expect(discoverThreads()).resolves.toEqual({searched:0,found:0,stored:0});
  expect(searchRecent).not.toHaveBeenCalled();
 });
 it('lets the owner mark a thread as replied and undo it',async()=>{
  const headers=await login();
  const reply=(await one(sql`INSERT INTO replies(provider_id,username,text,kind,draft,created_at) VALUES('browser:X1','tutor','Пост','opportunity','Чернетка',now()) RETURNING id`))!;
  const done=await app.inject({method:'POST',url:`/api/replies/${reply.id}/replied`,headers,payload:{replied:true}});
  expect(done.statusCode).toBe(200);
  expect(await one(sql`SELECT state,replied_at FROM replies WHERE id=${reply.id}::uuid`)).toMatchObject({state:'replied',replied_at:expect.any(String)});
  const undone=await app.inject({method:'POST',url:`/api/replies/${reply.id}/replied`,headers,payload:{replied:false}});
  expect(undone.statusCode).toBe(200);
  expect(await one(sql`SELECT state,replied_at FROM replies WHERE id=${reply.id}::uuid`)).toMatchObject({state:'draft',replied_at:null});
 });
});
