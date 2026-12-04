import { beforeAll,beforeEach,afterAll,describe,it,expect,vi } from 'vitest';
const fakePage=vi.hoisted(()=>({goto:vi.fn(async(..._a:any[])=>{}),locator:()=>({first:()=>({waitFor:async()=>{}})}),evaluate:vi.fn()}));
vi.mock('../server/providers/threads',()=>({connection:vi.fn(async()=>undefined),threads:vi.fn(),paged:vi.fn(async()=>[]),mediaFields:'id,text',refreshToken:vi.fn()}));
vi.mock('../server/providers/deepseek',()=>({generate:vi.fn(),search:vi.fn(async()=>[])}));
vi.mock('../server/browser/session',()=>({withBrowser:vi.fn(async(fn:any)=>fn(fakePage)),assertOwnAccount:vi.fn(),setBrowserStatus:vi.fn(),checkBrowser:vi.fn(),closeBrowser:vi.fn()}));
vi.mock('../server/browser/reader',async importOriginal=>({...await importOriginal<typeof import('../server/browser/reader')>(),readCards:vi.fn(),loadMore:vi.fn(async()=>{})}));
import { pool,sql,rows } from '../server/db';
import { migrate } from '../server/migrate';
import { config } from '../server/config';
import { generate } from '../server/providers/deepseek';
import { withBrowser } from '../server/browser/session';
import { readCards } from '../server/browser/reader';
import { discoverOpportunities } from '../server/services/discovery';
import { timing } from '../server/domain/engagement';
beforeAll(async()=>{expect(new URL(config.databaseUrl).pathname).toBe('/studio_test');await migrate();});
beforeEach(async()=>{vi.clearAllMocks();config.publishingMode='browser';config.deepseekKey='test-key';timing.keywordPause=()=>0;timing.now=()=>new Date();await pool.query('TRUNCATE replies,engagements,research_sources,operations CASCADE');await pool.query(`UPDATE settings SET value=jsonb_set(value,'{keywords}','["репетитор"]')`);});
afterAll(async()=>{await pool.end();});
const card=(author:string,code:string,text:string,timestamp:string,extra:Record<string,unknown>={})=>({url:`https://www.threads.com/@${author}/post/${code}`,author,code,text,timestamp,likes:0,replies:1,reposts:0,shares:0,images:0,...extra});
const hoursAgo=(h:number)=>new Date(Date.now()-h*3600000).toISOString();
function mockCards(){
 vi.mocked(readCards).mockResolvedValueOnce([card('other.one','P0','Репетитор шукає поради щодо оплати занять з батьками учнів.',hoursAgo(0)),card('mimiao.crm','R0','Наша думка.',hoursAgo(0))])
  .mockResolvedValueOnce([
   card('teacher.a','P1','Репетитор питає: як ви домовляєтесь про перенос уроків з батьками учнів?',hoursAgo(1)),
   card('teacher.b','P2','Репетитор спрашивает: как вы договариваетесь о переносе уроков с родителями?',hoursAgo(1)),
   card('other.one','P3','Репетитор питає: як ви домовляєтесь про перенос уроків з батьками учнів?',hoursAgo(1)),
   card('teacher.c','P4','Репетитор питає: як ви домовляєтесь про перенос уроків з батьками учнів?',hoursAgo(48)),
  ]).mockResolvedValue([]);
}
const opportunities=()=>rows(sql`SELECT * FROM replies WHERE kind='opportunity' ORDER BY provider_id`);
describe('discovery',()=>{
 it('observes existing comments, filters cards and drafts one comment',async()=>{
  mockCards();
  const draft='Домовтеся про правило 24 годин ще на першому уроці. Тоді перенос стає частиною угоди.';
  vi.mocked(generate).mockResolvedValue({skip:false,skipReason:'',draft} as never);
  await discoverOpportunities();
  expect(await rows(sql`SELECT code,source FROM engagements`)).toEqual([{code:'P0',source:'observed'}]);
  const r=await opportunities();
  expect(r.map(x=>x.provider_id)).toEqual(['web:P1']);
  expect(r[0]).toMatchObject({state:'draft',draft});
  expect((await rows(sql`SELECT url FROM research_sources`)).map(x=>x.url)).toContain('https://www.threads.com/@teacher.a/post/P1');
  expect(generate).toHaveBeenCalledTimes(1);
  expect(vi.mocked(generate).mock.calls[0]![0]).toBe('comment');
 });
 it('records the model decision to skip',async()=>{
  mockCards();
  vi.mocked(generate).mockResolvedValue({skip:true,skipReason:'Политика',draft:''} as never);
  await discoverOpportunities();
  const r=await opportunities();
  expect(r[0]).toMatchObject({state:'skipped'});expect(r[0]!.error).toContain('Политика');
 });
 it('skips after two invalid drafts',async()=>{
  mockCards();
  vi.mocked(generate).mockResolvedValue({skip:false,skipReason:'',draft:'Пишіть мені в дірект.'} as never);
  await discoverOpportunities();
  const r=await opportunities();
  expect(r[0]).toMatchObject({state:'skipped'});expect(r[0]!.error).toMatch(/^Черновик не прошёл проверку/);
  expect(generate).toHaveBeenCalledTimes(2);
 });
 it('does nothing outside browser mode',async()=>{
  config.publishingMode='api';
  await discoverOpportunities();
  expect(withBrowser).not.toHaveBeenCalled();
 });
});
