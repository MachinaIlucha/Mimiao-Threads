import { beforeAll,beforeEach,afterEach,afterAll,describe,it,expect,vi } from 'vitest';
vi.mock('../server/providers/threads',()=>({connection:vi.fn(async()=>null),threads:vi.fn(),paged:vi.fn(async()=>[]),mediaFields:'id,text',refreshToken:vi.fn()}));
vi.mock('../server/providers/deepseek',()=>({generate:vi.fn(),search:vi.fn(async()=>[])}));
vi.mock('../server/browser/insights-list',()=>({readInsightsList:vi.fn(),readFollowerCount:vi.fn()}));
vi.mock('../server/browser/comments',()=>({readComments:vi.fn()}));
import { pool,sql,rows,one } from '../server/db';
import { migrate } from '../server/migrate';
import { defaults } from '../server/defaults';
import { config } from '../server/config';
import { collectMetrics } from '../server/services/analytics';
import { collectReplies } from '../server/services/discussions';
import { generate } from '../server/providers/deepseek';
import { readInsightsList,readFollowerCount } from '../server/browser/insights-list';
import { readComments } from '../server/browser/comments';
const originalKey=config.deepseekKey,originalMode=config.publishingMode;
const link=(code:string)=>`https://www.threads.com/@mimiao.crm/post/${code}`;
async function published(code:string,hoursAgo:number){return (await one(sql`INSERT INTO posts(text,status,permalink,published_at) VALUES(${'Допис '+code},'published',${link(code)},now()-${hoursAgo}::numeric*interval '1 hour') RETURNING *`))!;}
const item=(shortcode:string,over:Record<string,number>={})=>({shortcode,views:120,likes:3,replies:2,reposts:0,shares:1,...over});
beforeAll(async()=>{expect(new URL(config.databaseUrl).pathname).toBe('/studio_test');await migrate();});
beforeEach(async()=>{
 vi.clearAllMocks();
 await pool.query('TRUNCATE posts,metrics,account_metrics,replies,operations CASCADE');
 await rows(sql`UPDATE settings SET value=${JSON.stringify(defaults)}::jsonb WHERE id=1`);
 config.publishingMode='browser';config.deepseekKey='';
 vi.mocked(readFollowerCount).mockResolvedValue(84);
});
afterEach(()=>{config.deepseekKey=originalKey;config.publishingMode=originalMode;});
afterAll(async()=>{await pool.end();});
describe('browser metrics from the insights list',()=>{
 it('stores views, likes and replies from the insights list',async()=>{
  const a=await published('AAA111',25),b=await published('BBB222',49);
  vi.mocked(readInsightsList).mockResolvedValue([item('AAA111'),item('ZZZ999',{views:5,likes:0,replies:0,shares:0})]);
  await collectMetrics();
  const current=await one(sql`SELECT * FROM metrics WHERE post_id=${a.id}::uuid AND checkpoint='current' AND source='browser'`);
  expect(current).toMatchObject({views:120,likes:3,replies:2,shares:1});
  expect(await one(sql`SELECT id FROM metrics WHERE post_id=${a.id}::uuid AND checkpoint='24h'`)).toBeTruthy();
  expect(await rows(sql`SELECT id FROM metrics WHERE post_id=${b.id}::uuid`)).toHaveLength(0);
  expect(await rows(sql`SELECT id FROM metrics`)).toHaveLength(2);
  expect(await rows(sql`SELECT id FROM operations WHERE kind='metrics' AND status='success'`)).toHaveLength(1);
 });
 it('keeps earlier profile visits when updating a current row',async()=>{
  const a=await published('AAA111',25);
  await rows(sql`INSERT INTO metrics(post_id,checkpoint,source,age_hours,views,profile_visits,follows) VALUES(${a.id}::uuid,'current','browser',20,10,5,1)`);
  vi.mocked(readInsightsList).mockResolvedValue([item('AAA111')]);
  await collectMetrics();
  expect(await one(sql`SELECT views,profile_visits,follows FROM metrics WHERE post_id=${a.id}::uuid AND checkpoint='current'`)).toMatchObject({views:120,profile_visits:5,follows:1});
 });
 it('records the follower count once a day',async()=>{
  await published('AAA111',25);
  vi.mocked(readInsightsList).mockResolvedValue([item('AAA111')]);
  await collectMetrics();
  expect(await one(sql`SELECT followers FROM account_metrics WHERE day=(now() AT TIME ZONE 'Europe/Kyiv')::date`)).toMatchObject({followers:84});
  await collectMetrics();
  expect(readFollowerCount).toHaveBeenCalledTimes(1);
 });
 it('warns without writing when the insights list is unavailable',async()=>{
  await published('AAA111',25);
  vi.mocked(readInsightsList).mockRejectedValue(new Error('layout'));
  await collectMetrics();
  expect(await rows(sql`SELECT id FROM metrics`)).toHaveLength(0);
  expect(await rows(sql`SELECT id FROM operations WHERE kind='metrics' AND status='warning'`)).toHaveLength(1);
 });
});
describe('browser comments',()=>{
 it('reads comments of posts with new replies at most every two hours',async()=>{
  const post=await published('CCC333',5);
  await rows(sql`INSERT INTO metrics(post_id,checkpoint,source,age_hours,replies) VALUES(${post.id}::uuid,'current','browser',5,2)`);
  vi.mocked(readComments).mockResolvedValue([{url:link('RRR111').replace('@mimiao.crm','@tutor.one'),username:'tutor.one',text:'Питання до вас',publishedAt:new Date().toISOString()}]);
  await collectReplies();
  expect(readComments).toHaveBeenCalledTimes(1);
  expect(readComments).toHaveBeenCalledWith(link('CCC333'));
  expect(await one(sql`SELECT * FROM replies`)).toMatchObject({kind:'incoming',provider_id:'browser:RRR111',post_id:post.id});
  expect((await one(sql`SELECT replies_checked_at FROM posts WHERE id=${post.id}::uuid`))!.replies_checked_at).not.toBeNull();
  await collectReplies();
  expect(readComments).toHaveBeenCalledTimes(1);
 });
 it('drafts at most twenty replies a Kyiv day',async()=>{
  config.deepseekKey='integration-only';
  for(let i=0;i<19;i++)await rows(sql`INSERT INTO replies(provider_id,username,text,draft,drafted_at,created_at) VALUES(${'prepared-'+i},'school','Question','Відповідь',now(),now())`);
  for(let i=0;i<3;i++)await rows(sql`INSERT INTO replies(provider_id,username,text,draft,created_at) VALUES(${'pending-'+i},'school','Question','',now())`);
  vi.mocked(generate).mockResolvedValue({draft:'Дякую за питання.',reason:'r',classification:'question',meaningful:true});
  await collectReplies();await collectReplies();
  expect(generate).toHaveBeenCalledTimes(1);
 });
});
