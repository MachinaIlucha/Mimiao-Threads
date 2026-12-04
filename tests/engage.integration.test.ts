import { beforeAll,beforeEach,afterAll,describe,it,expect,vi } from 'vitest';
const fakePage=vi.hoisted(()=>({goto:vi.fn(async(..._a:any[])=>{}),locator:()=>({first:()=>({waitFor:async()=>{}})}),evaluate:vi.fn()}));
vi.mock('../server/providers/threads',()=>({connection:vi.fn(async()=>undefined),threads:vi.fn(),paged:vi.fn(async()=>[]),mediaFields:'id,text',refreshToken:vi.fn()}));
vi.mock('../server/providers/deepseek',()=>({generate:vi.fn(),search:vi.fn(async()=>[])}));
vi.mock('../server/browser/session',()=>({withBrowser:vi.fn(async(fn:any)=>fn(fakePage)),assertOwnAccount:vi.fn(),setBrowserStatus:vi.fn(),checkBrowser:vi.fn(),closeBrowser:vi.fn()}));
vi.mock('../server/browser/reader',async importOriginal=>({...await importOriginal<typeof import('../server/browser/reader')>(),readCards:vi.fn(async()=>[])}));
vi.mock('../server/browser/commenter',()=>({commentInBrowser:vi.fn()}));
vi.mock('../server/services/discovery',()=>({refreshObserved:vi.fn(async()=>{})}));
import { pool,sql,rows } from '../server/db';
import { migrate } from '../server/migrate';
import { config } from '../server/config';
import { readCards } from '../server/browser/reader';
import { commentInBrowser } from '../server/browser/commenter';
import { engage } from '../server/services/engage';
import { sendReply } from '../server/services/discussions';
import { timing } from '../server/domain/engagement';
beforeAll(async()=>{expect(new URL(config.databaseUrl).pathname).toBe('/studio_test');await migrate();});
const setSettings=(patch:Record<string,unknown>)=>pool.query(`UPDATE settings SET value=value||$1::jsonb`,[JSON.stringify(patch)]);
beforeEach(async()=>{
 vi.clearAllMocks();vi.mocked(readCards).mockResolvedValue([]);
 config.publishingMode='browser';config.livePublishing=true;timing.now=()=>new Date('2026-12-04T10:00:00Z');
 await pool.query('TRUNCATE replies,engagements,operations CASCADE');
 await setSettings({autoComment:true,commentsPerDay:5,paused:false});
});
afterAll(async()=>{await pool.end();});
const draft='Домовтеся про правило 24 годин ще на першому уроці. Тоді перенос стає частиною угоди.';
const opportunity=(code='P1',author='teacher.a')=>pool.query(`INSERT INTO replies(provider_id,username,text,draft,state,kind,source_url,created_at) VALUES($1,$2,'Репетитор питає про перенос уроків',$3,'draft','opportunity',$4,now())`,['web:'+code,author,draft,`https://www.threads.com/@${author}/post/${code}`]);
const sendOk=()=>vi.mocked(commentInBrowser).mockImplementation(async(_p,_u,_t,beforeSend)=>{await beforeSend(new Date().toISOString());return {code:'C1',url:'https://www.threads.com/@mimiao.crm/post/C1',timestamp:new Date().toISOString()};});
const state=async(code:string)=>(await rows(sql`SELECT * FROM replies WHERE provider_id=${'web:'+code}`))[0]!;
const engagement=(code:string,author:string,interval:string,source='observed')=>pool.query(`INSERT INTO engagements(code,author,replied_at,source) VALUES($1,$2,now()-interval '${interval}',$3)`,[code,author,source]);
describe('engage',()=>{
 it('sends one comment and records the engagement',async()=>{
  sendOk();await opportunity();await engage();
  expect(await state('P1')).toMatchObject({state:'sent',sent_id:'C1'});
  expect(await rows(sql`SELECT code,author,source FROM engagements`)).toEqual([{code:'P1',author:'teacher.a',source:'studio'}]);
  expect(commentInBrowser).toHaveBeenCalledTimes(1);
 });
 it('counts every account comment toward the daily limit',async()=>{
  await setSettings({commentsPerDay:2});
  await engagement('X1','a','2 hours');await engagement('X2','b','2 hours');await opportunity();
  await engage();
  expect(commentInBrowser).not.toHaveBeenCalled();expect((await state('P1')).state).toBe('draft');
 });
 it('keeps 45 minutes between comments',async()=>{
  await engagement('X1','a','10 minutes');await opportunity();await engage();
  expect(commentInBrowser).not.toHaveBeenCalled();
 });
 it('never comments twice for the same author within seven days',async()=>{
  await engagement('OLD','teacher.a','3 days');await opportunity('P1','teacher.a');await engage();
  expect(commentInBrowser).not.toHaveBeenCalled();
 });
 it('marks an unconfirmed send unknown and blocks the next comment',async()=>{
  vi.mocked(commentInBrowser).mockImplementation(async(_p,_u,_t,beforeSend)=>{await beforeSend(new Date().toISOString());return null;});
  await opportunity();await engage();
  expect((await state('P1')).state).toBe('unknown');
  await opportunity('P2','teacher.b');vi.mocked(readCards).mockResolvedValue([]);
  await engage();
  expect(commentInBrowser).toHaveBeenCalledTimes(1);expect((await state('P2')).state).toBe('draft');
 });
 it('gives up on an old unknown send without resending it',async()=>{
  await opportunity();
  await pool.query(`UPDATE replies SET state='unknown',sending_at=now()-interval '3 hours' WHERE provider_id='web:P1'`);
  await engage();
  const r=await state('P1');
  expect(r.state).toBe('skipped');expect(r.error).toContain('не подтверждена');
  expect(await rows(sql`SELECT code,source FROM engagements`)).toEqual([{code:'P1',source:'studio-unconfirmed'}]);
  expect(commentInBrowser).not.toHaveBeenCalled();
 });
 it('does nothing when automatic comments are off, paused or outside hours',async()=>{
  await opportunity();
  await setSettings({autoComment:false});await engage();
  await setSettings({autoComment:true,paused:true});await engage();
  await setSettings({paused:false});timing.now=()=>new Date('2026-12-04T20:30:00Z');await engage();
  expect(commentInBrowser).not.toHaveBeenCalled();
 });
 it('returns the claim to draft when pause wins at the click boundary',async()=>{
  vi.mocked(commentInBrowser).mockImplementation(async(_p,_u,_t,beforeSend)=>{
   await pool.query(`UPDATE settings SET value=jsonb_set(value,'{paused}','true')`);
   await beforeSend(new Date().toISOString());return null;
  });
  await opportunity();await engage();
  expect((await state('P1')).state).toBe('draft');
  expect(await rows(sql`SELECT code FROM engagements`)).toEqual([]);
 });
 it('refuses manual API reply sending in browser mode',async()=>{
  const r=(await pool.query(`INSERT INTO replies(provider_id,username,text,draft,state,created_at) VALUES('in1','someone','Дякую','Дякуємо!','draft',now()) RETURNING id`)).rows[0];
  await expect(sendReply(r.id)).rejects.toMatchObject({statusCode:409});
 });
});
