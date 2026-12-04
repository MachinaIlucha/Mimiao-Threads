import { beforeAll,beforeEach,afterAll,describe,it,expect,vi } from 'vitest';
const fakePage=vi.hoisted(()=>({goto:vi.fn(async(..._a:any[])=>{}),locator:()=>({first:()=>({waitFor:async()=>{}})}),evaluate:vi.fn()}));
vi.mock('../server/providers/threads',()=>({connection:vi.fn(async()=>undefined),threads:vi.fn(),paged:vi.fn(async()=>[]),mediaFields:'id,text',refreshToken:vi.fn()}));
vi.mock('../server/providers/deepseek',()=>({generate:vi.fn(),search:vi.fn(async()=>[])}));
vi.mock('../server/browser/session',()=>({withBrowser:vi.fn(async(fn:any)=>fn(fakePage)),assertOwnAccount:vi.fn(),setBrowserStatus:vi.fn(),checkBrowser:vi.fn(),closeBrowser:vi.fn()}));
vi.mock('../server/browser/reader',async importOriginal=>({...await importOriginal<typeof import('../server/browser/reader')>(),readCards:vi.fn(async()=>[])}));
vi.mock('../server/browser/commenter',()=>({commentInBrowser:vi.fn()}));
import { pool,sql,rows } from '../server/db';
import { migrate } from '../server/migrate';
import { config } from '../server/config';
import { readCards } from '../server/browser/reader';
import { commentInBrowser } from '../server/browser/commenter';
import { engage } from '../server/services/engage';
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
const opportunity=(code='P1',author='teacher.a',alt='',text=draft)=>pool.query(`INSERT INTO replies(provider_id,username,text,draft,draft_alt,state,kind,source_url,created_at,discovered_at) VALUES($1,$2,'Репетитор питає про перенос уроків',$3,$5,'new','opportunity',$4,now(),now())`,['browser:'+code,author,text,`https://www.threads.com/@${author}/post/${code}`,alt]);
const sendOk=()=>vi.mocked(commentInBrowser).mockImplementation(async(_p,_u,_t,beforeSend)=>{await beforeSend(new Date().toISOString());return {code:'C1',url:'https://www.threads.com/@mimiao.crm/post/C1',timestamp:new Date().toISOString()};});
const state=async(code:string)=>(await rows(sql`SELECT * FROM replies WHERE provider_id=${'browser:'+code}`))[0]!;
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
  expect(commentInBrowser).not.toHaveBeenCalled();expect((await state('P1')).state).toBe('new');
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
  expect(commentInBrowser).toHaveBeenCalledTimes(1);expect((await state('P2')).state).toBe('new');
 });
 it('gives up on an old unknown send without resending it',async()=>{
  await opportunity();
  await pool.query(`UPDATE replies SET state='unknown',sending_at=now()-interval '3 hours' WHERE provider_id='browser:P1'`);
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
 it('counts rows the owner marked replied toward the daily limit',async()=>{
  await setSettings({commentsPerDay:1});
  await opportunity('Z1','other.author');
  await pool.query(`UPDATE replies SET state='replied',replied_at=now()-interval '2 hours' WHERE provider_id='browser:Z1'`);
  await opportunity();await engage();
  expect(commentInBrowser).not.toHaveBeenCalled();
 });
 it('falls back to the longer draft when the short one fails validation',async()=>{
  const alt='Домовтеся про правило 24 годин на першому уроці. Тоді перенос стає частиною угоди, а не сюрпризом.';
  sendOk();await opportunity('P1','teacher.a',alt,'Пишіть мені в дірект.');await engage();
  expect(vi.mocked(commentInBrowser).mock.calls[0]![2]).toBe(alt);
  expect(await state('P1')).toMatchObject({state:'sent',draft:alt});
 });
 it('skips when no draft passes validation',async()=>{
  await opportunity('P1','teacher.a','Пишіть мені в дірект.','Пишіть мені в дірект.');await engage();
  const r=await state('P1');
  expect(r.state).toBe('skipped');expect(r.error).toMatch(/^Черновик не прошёл проверку/);
  expect(commentInBrowser).not.toHaveBeenCalled();
 });
 it('rejects an owner-edited draft with a dash',async()=>{
  await opportunity('P1','teacher.a','','Домовтеся про правило 24 годин — тоді перенос стає частиною угоди.');await engage();
  const r=await state('P1');
  expect(r.state).toBe('skipped');expect(r.error).toContain('тире');
  expect(commentInBrowser).not.toHaveBeenCalled();
 });
 it('reconciles an unconfirmed send against the text actually typed',async()=>{
  vi.mocked(commentInBrowser).mockImplementation(async(_page:any,_url:any,_text:any,beforeSend:any)=>{await beforeSend(new Date().toISOString());return null;});
  await opportunity('P1','teacher.a','Домовтеся про правило 24 годин ще на першому уроці. Тоді перенос стає частиною угоди.','Пишіть мені в дірект.');await engage();
  const r=await state('P1');
  expect(r.state).toBe('unknown');expect(r.draft).toBe('Домовтеся про правило 24 годин ще на першому уроці. Тоді перенос стає частиною угоди.');
 });
});
