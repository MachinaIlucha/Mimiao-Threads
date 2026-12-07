import { DateTime } from 'luxon';
import { config,validateConfig } from './config.js';
import { migrate } from './migrate.js';
import { boss,startQueue,ensureQueue,parsePrepareRequest,type PrepareRequest } from './jobs.js';
import { jobNamesFor,schedulesFor,prepareRetryMinute,type JobName } from './job-plan.js';
import { sql,rows,one,closePools } from './db.js';
import { accountActive,accountByKey,accounts,asRoot,currentAccount,isPrimary,queueName,runWithAccount,setStrictAccountContext,type Account } from './account.js';
import { loadAccounts } from './accounts.js';
import { registerSupported } from './supported.js';
import { blockedByHold,activeHold } from './browser-hold.js';
import { research } from './services/research.js';
import { prepareDay,replaceExpired } from './services/generation.js';
import { publishDue,reconcile } from './services/publishing.js';
import { collectMetrics,importHistory } from './services/analytics.js';
import { collectReplies } from './services/discussions.js';
import { refreshToken } from './providers/threads.js';
import { weeklyReview,optimize } from './services/learning.js';
import { event,heartbeat } from './services/state.js';
import { safeMessage } from './errors.js';
import { tomorrow } from './domain/schedule.js';
import { closeBrowser } from './browser/session.js';
import { platform } from './platforms/index.js';
import { ensureDailyQuota } from './services/quota.js';
import { discoverThreads } from './services/discovery.js';
import { engage } from './services/engage.js';
import { refreshPostLayout } from './services/post-layout.js';
import { prepareInstagramBriefs } from './services/instagram.js';
registerSupported();setStrictAccountContext(true);
validateConfig();await migrate();await startQueue();
const handlers={research,prepare:()=>prepareDay(),publish:publishDue,reconcile,metrics:collectMetrics,replies:collectReplies,refresh:refreshToken,history:async()=>{await importHistory();await collectMetrics();},review:weeklyReview,optimize,evergreen:replaceExpired,'browser-check':()=>platform().checkSession(),'browser-composer-check':()=>platform().checkComposers(),quota:()=>ensureDailyQuota(),discover:()=>discoverThreads(),instagram:()=>prepareInstagramBriefs(),engage,layout:()=>refreshPostLayout()};
/** Account key → the pg-boss queues this process works for it. */
const running=new Map<string,string[]>();
/** Jobs that drive the server browser; they wait while the browser is held for another profile's login. */
const BROWSER_JOBS=new Set<JobName>(['publish','reconcile','metrics','replies','discover','engage','browser-check','browser-composer-check']);
async function runJob(name:JobName,job:{data:unknown}){
 let request:PrepareRequest|undefined;
 try{
  if(name==='prepare'){request=parsePrepareRequest(job.data);await prepareDay(request.day,{regenerate:request.regenerate,manual:!!(job.data&&typeof job.data==='object'&&'day' in job.data)});}
  else await handlers[name]();
  await heartbeat(name);
 }catch(e){
  const rawDay=job.data&&typeof job.data==='object'&&'day' in job.data?job.data.day:undefined;
  const day=request?.day??(typeof rawDay==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(rawDay)?rawDay:undefined);
  await event(name,'error',safeMessage(e),name==='prepare'&&day?{day}:{});
  throw new Error(safeMessage(e));
 }
}
async function startAccount(account:Account){
 const schedules=schedulesFor(account),queues:string[]=[];
 for(const name of jobNamesFor(account)){
  const queue=queueName(name,account);
  await ensureQueue(queue);
  await boss.work(queue,async jobs=>{for(const job of jobs){
   const current=accountByKey(account.key);
   // An account switched off after its workers started drops its queued jobs instead of running them.
   if(!current||!accountActive(current))continue;
   if(config.publishingMode==='browser'&&BROWSER_JOBS.has(name)&&await runWithAccount(current,()=>blockedByHold(name)))continue;
   await runWithAccount(current,()=>runJob(name,job));
  }});
  queues.push(queue);
 }
 running.set(account.key,queues);
 for(const [name,cron]of Object.entries(schedules)){const queue=queueName(name,account);await boss.schedule(queue,cron,{}, {tz:'Europe/Kyiv',singletonKey:queue});}
 // pg-boss keeps schedules across restarts: drop those of jobs that no longer run on a schedule.
 for(const name of jobNamesFor(account))if(!(name in schedules))await boss.unschedule(queueName(name,account)).catch(()=>{});
}
async function stopAccount(key:string){
 for(const queue of running.get(key)??[]){await boss.offWork(queue).catch(()=>{});await boss.unschedule(queue).catch(()=>{});await boss.deleteQueuedJobs(queue).catch(()=>{});}
 running.delete(key);
}
/** Removes cron schedules left behind by accounts that are not active now. */
async function unscheduleInactive(){
 for(const account of accounts()){
  if(isPrimary(account)||accountActive(account))continue;
  for(const name of jobNamesFor(account))await boss.unschedule(queueName(name,account)).catch(()=>{});
 }
}
async function syncAccounts(){
 for(const key of [...running.keys()])if(!accountByKey(key))await stopAccount(key);
 for(const account of accounts()){
  const active=accountActive(account);
  if(active&&!running.has(account.key)){try{await startAccount(account);}catch{console.error(`Worker could not start account ${account.key}`);}}
  else if(!active&&running.has(account.key))await stopAccount(account.key);
 }
}
async function accountMaintenance(){
 const account=currentAccount();
 await rows(sql`UPDATE daily_plans SET status='failed' WHERE status='generating' AND updated_at<now()-interval '35 minutes'`);
 const local=DateTime.now().setZone('Europe/Kyiv');
 if(config.deepseekKey&&local.hour*60+local.minute>=prepareRetryMinute(account)){const plan=await one(sql`SELECT status,attempts,updated_at FROM daily_plans WHERE day=${tomorrow()}::date`);if(!plan||plan.status==='failed'&&plan.attempts<3&&Date.now()-Date.parse(plan.updated_at)>1800000){const queue=queueName('prepare',account);await boss.send(queue,{}, {singletonKey:queue});}}
 await rows(sql`UPDATE replies SET state='unknown',error='Рабочий процесс был прерван во время отправки' WHERE state='sending' AND sending_at<now()-interval '10 minutes'`);
}
async function maintenance(){
 await asRoot(async()=>{
  await heartbeat('worker');
  await rows(sql`DELETE FROM sessions WHERE expires_at<now()`);await rows(sql`DELETE FROM oauth_attempts WHERE expires_at<now()`);
 });
 await loadAccounts();
 await syncAccounts();
 for(const account of accounts()){
  if(!running.has(account.key))continue;
  try{await runWithAccount(account,accountMaintenance);}catch{console.error(`Worker maintenance failed for ${account.key}`);}
 }
}
await unscheduleInactive();
await maintenance();
for(const account of accounts())if(running.has(account.key)){const queue=queueName('quota',account);await boss.send(queue,{}, {singletonKey:queue});}
const timer=setInterval(()=>void maintenance().catch(()=>console.error('Worker maintenance failed')),30000);
// The startup login checks switch profiles and pages; skip them while the owner holds the browser for a login.
if(config.publishingMode==='browser'&&!await activeHold())for(const account of accounts())if(running.has(account.key))await runWithAccount(account,()=>platform().checkSession());
console.log('Threads Studio worker ready. Timezone: Europe/Kyiv.');
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,async()=>{clearInterval(timer);await boss.stop();await closeBrowser();await closePools();process.exit(0);});
