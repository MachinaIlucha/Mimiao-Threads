import { beforeAll,afterAll,describe,it,expect,vi } from 'vitest';
vi.mock('../server/jobs', async importOriginal => ({ ...(await importOriginal<typeof import('../server/jobs')>()), enqueue: vi.fn(async () => ({ jobId: 'test' })) }));
import { pool,closeAccountPools } from '../server/db';
import { migrate } from '../server/migrate';
import { createApp } from '../server/app';
import { config } from '../server/config';
import { enqueue } from '../server/jobs';
import { registerSupported } from '../server/supported';
import { PRIMARY,accountByKey,runWithAccount } from '../server/account';
import { activeHold,heldByOtherProfile,blockedByHold } from '../server/browser-hold';
let app:Awaited<ReturnType<typeof createApp>>;
async function reset(){await pool.query("UPDATE accounts SET handle='',enabled=false,provision_error=NULL WHERE key<>'mimiao-threads'");await pool.query('DELETE FROM browser_holds');await pool.query('DROP SCHEMA IF EXISTS acct_zibao_threads CASCADE');}
beforeAll(async()=>{
 expect(new URL(config.databaseUrl).pathname).toBe('/studio_test');
 registerSupported();
 await pool.query('DROP SCHEMA IF EXISTS acct_zibao_threads CASCADE');
 await migrate();
 await pool.query("UPDATE accounts SET handle='',enabled=false,provision_error=NULL WHERE key<>'mimiao-threads'");
 await pool.query('DELETE FROM browser_holds');
 app=await createApp();await app.ready();
});
afterAll(async()=>{await reset();await closeAccountPools();await app.close();await pool.end();});
let loginIp=0;
async function login(){const r=await app.inject({method:'POST',url:'/api/auth/login',remoteAddress:`127.0.1.${++loginIp}`,headers:{origin:config.publicUrl},payload:{password:'integration-password'}});expect(r.statusCode).toBe(200);return{cookie:r.headers['set-cookie']!.toString().split(';')[0],origin:config.publicUrl,'x-csrf-token':r.json().csrf};}
describe('accounts API',()=>{
 it('lists five accounts with labels and modules',async()=>{
  const headers=await login();
  const r=await app.inject({url:'/api/accounts',headers});expect(r.statusCode).toBe(200);
  const list=r.json();expect(list).toHaveLength(5);
  expect(list[0]).toMatchObject({primary:true,label:'Mimiao · Threads · UK'});expect(list[0].modules.growth).toBe(true);
  const z=list.find((a:{key:string})=>a.key==='zibao-threads');
  expect(z).toMatchObject({supported:true,enabled:false,label:'Zibao · Threads · EN'});expect(z.modules.growth).toBe(false);
  expect(list.find((a:{key:string})=>a.key==='zibao-x').supported).toBe(true);
 });
 it('refuses invalid changes',async()=>{
  const headers=await login();
  const put=(key:string,payload:object)=>app.inject({method:'PUT',url:`/api/accounts/${key}`,headers,payload});
  expect((await put('mimiao-threads',{handle:'x'})).statusCode).toBe(409);
  expect((await put('zibao-threads',{handle:'has space'})).statusCode).toBe(400);
  expect((await put('zibao-threads',{enabled:true})).statusCode).toBe(409);
 });
 it('enables a Zibao Threads account paused with its pack settings',async()=>{
  const headers=await login();
  const put=(payload:object)=>app.inject({method:'PUT',url:'/api/accounts/zibao-threads',headers,payload});
  const a=await put({handle:'@zibao.test'});expect(a.statusCode).toBe(200);expect(a.json().handle).toBe('zibao.test');
  const b=await put({enabled:true});expect(b.statusCode).toBe(200);expect(b.json().enabled).toBe(true);
  const h={...headers,'x-studio-account':'zibao-threads'};
  const s=await app.inject({url:'/api/settings',headers:h});expect(s.statusCode).toBe(200);
  expect(s.json().paused).toBe(true);expect(s.json().knowledge).toContain('zibao.app');
  const v=await app.inject({url:'/api/voice',headers:h});expect(v.statusCode).toBe(200);
  expect(v.json()).toMatchObject({product:'Zibao',sourcesShown:false});expect(v.json().formats).toHaveLength(6);
  expect((await put({handle:'other'})).statusCode).toBe(409);
 });
 it('holds and releases the server browser',async()=>{
  const headers=await login();
  const r=await app.inject({method:'POST',url:'/api/accounts/zibao-threads/login',headers});
  expect(r.statusCode).toBe(200);expect(r.json().until).toBeTruthy();
  expect(vi.mocked(enqueue)).toHaveBeenCalledWith('browser-check');
  const list=(await app.inject({url:'/api/accounts',headers})).json() as {key:string;loginHoldUntil:string|null}[];
  expect(list.filter(a=>a.loginHoldUntil).map(a=>a.key)).toEqual(['zibao-threads']);
  expect(await runWithAccount(PRIMARY,()=>heldByOtherProfile())).toBe(true);
  expect(await runWithAccount(accountByKey('zibao-threads')!,()=>heldByOtherProfile())).toBe(false);
  // During a login hold only explicit checks of accounts on the held profile run; scheduled jobs of that profile wait too.
  expect(await runWithAccount(accountByKey('zibao-threads')!,()=>blockedByHold('metrics'))).toBe(true);
  expect(await runWithAccount(accountByKey('zibao-x')!,()=>blockedByHold('browser-check'))).toBe(false);
  expect(await runWithAccount(accountByKey('zibao-x')!,()=>blockedByHold('browser-composer-check'))).toBe(false);
  expect(await runWithAccount(PRIMARY,()=>blockedByHold('browser-check'))).toBe(true);
  expect((await app.inject({method:'DELETE',url:'/api/accounts/login-hold',headers})).statusCode).toBe(200);
  expect(await activeHold()).toBeUndefined();
 });
 it('disables an account',async()=>{
  const headers=await login();
  const r=await app.inject({method:'PUT',url:'/api/accounts/zibao-threads',headers,payload:{enabled:false}});
  expect(r.statusCode).toBe(200);expect(r.json().enabled).toBe(false);
  expect((await app.inject({url:'/api/settings',headers:{...headers,'x-studio-account':'zibao-threads'}})).statusCode).toBe(409);
 });
});
