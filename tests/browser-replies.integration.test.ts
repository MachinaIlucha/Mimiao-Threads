import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
const fakePage=vi.hoisted(()=>({goto:vi.fn(async(..._a:any[])=>{}),locator:()=>({first:()=>({waitFor:async()=>{}})})}));
vi.mock('../server/providers/threads',()=>({connection:vi.fn(async()=>undefined),threads:vi.fn(),paged:vi.fn(async()=>[]),mediaFields:'id,text',refreshToken:vi.fn()}));
vi.mock('../server/providers/deepseek',()=>({generate:vi.fn(),search:vi.fn(async()=>[])}));
vi.mock('../server/browser/session',()=>({withBrowser:vi.fn(async(fn:any)=>fn(fakePage)),assertOwnAccount:vi.fn(),setBrowserStatus:vi.fn(),checkBrowser:vi.fn(),closeBrowser:vi.fn()}));
vi.mock('../server/browser/publisher',async importOriginal=>({...(await importOriginal<any>()),openOwnProfile:vi.fn(async()=>{})}));
vi.mock('../server/browser/reader',async importOriginal=>({...(await importOriginal<any>()),readCards:vi.fn(),readFollowers:vi.fn(),loadMore:vi.fn(async()=>{})}));
import { pool, sql, rows, one } from '../server/db';
import { config } from '../server/config';
import { migrate } from '../server/migrate';
import { today } from '../server/domain/schedule';
import { collectReplies } from '../server/services/discussions';
import { readCards,readFollowers } from '../server/browser/reader';
const URL_='https://www.threads.com/@mimiao.crm/post/CODE2';
const card=(author:string,code:string,replies:number|null,timestamp:string)=>({url:`https://www.threads.com/@${author}/post/${code}`,author,code,text:'Текст '+code,timestamp,likes:0,replies,reposts:0,shares:0,images:0});
beforeAll(async()=>{expect(new URL(config.databaseUrl).pathname).toBe('/studio_test');await migrate();});
beforeEach(async()=>{
 vi.clearAllMocks();
 await pool.query('TRUNCATE posts,replies,account_metrics,operations CASCADE');
 config.publishingMode='browser';config.deepseekKey='';
});
afterAll(async()=>{await pool.end();});
describe('browser reply collection',()=>{
 it('stores incoming replies once, remembers the seen count and records followers',async()=>{
  const post=(await one(sql`INSERT INTO posts(text,status,scheduled_at,published_at,permalink) VALUES('Пост','published',now()-interval '2 hours',now()-interval '2 hours',${URL_}) RETURNING id`))!;
  const now=new Date().toISOString();
  vi.mocked(readFollowers).mockResolvedValue(79);
  vi.mocked(readCards).mockResolvedValueOnce([card('mimiao.crm','CODE2',2,now)]).mockResolvedValueOnce([card('mimiao.crm','CODE2',2,now),card('teacher.one','R1',null,now),card('teacher.two','R2',null,now),card('mimiao.crm','R3',null,now)]);
  await collectReplies();
  expect((await rows(sql`SELECT provider_id FROM replies ORDER BY provider_id`)).map(r=>r.provider_id)).toEqual(['web:R1','web:R2']);
  expect((await one(sql`SELECT browser_replies_seen FROM posts WHERE id=${post.id}::uuid`))!.browser_replies_seen).toBe(2);
  expect(Number((await one(sql`SELECT followers FROM account_metrics WHERE day=${today()}`))!.followers)).toBe(79);
  fakePage.goto.mockClear();
  vi.mocked(readCards).mockReset();
  vi.mocked(readCards).mockResolvedValue([card('mimiao.crm','CODE2',2,now)]);
  await collectReplies();
  expect(fakePage.goto).not.toHaveBeenCalledWith(URL_,expect.anything());
  expect((await rows(sql`SELECT provider_id FROM replies`)).length).toBe(2);
 });
 it('does nothing in api mode without a connection',async()=>{
  config.publishingMode='api';
  await collectReplies();
  expect(readCards).not.toHaveBeenCalled();
 });
});
