import { mkdir,chmod } from 'node:fs/promises';
import { chromium,type BrowserContext,type Page } from 'playwright';
import { config } from '../config.js';
import { sql,one,rows } from '../db.js';
import { asRoot,currentAccount,isPrimary } from '../account.js';
import { AppError } from '../errors.js';
import { releaseBrowserHold } from '../browser-hold.js';
import { threadsHome,threadsHandle,THREADS_HOSTS } from './evidence.js';
import {camoufoxPage} from './camoufox.js';

import { serializeBrowser } from './serial.js';
let context:BrowserContext|undefined,page:Page|undefined,busy=false;
export async function browserStatus(){
 const status=await one(sql`SELECT state,message,checked_at FROM browser_status WHERE id=1`);
 const worker=await asRoot(()=>one(sql`SELECT at FROM heartbeats WHERE name='worker'`));
 const online=!!worker&&Date.now()-Date.parse(worker.at)<120000;
 return {...status,state:online?(status?.state||'starting'):'offline',online,engine:config.browserEngine};
}
export async function setBrowserStatus(state:string,message:string){
 await rows(sql`INSERT INTO browser_status(id,state,message) VALUES(1,${state},${message}) ON CONFLICT(id) DO UPDATE SET state=EXCLUDED.state,message=EXCLUDED.message,checked_at=now()`);
}
export async function browserPage(){
 if(config.browserEngine==='camoufox'){
  const managed=await camoufoxPage(currentAccount().browserProfile);
  if(managed.url()==='about:blank')await managed.goto(threadsHome,{waitUntil:'domcontentloaded'});
  return managed;
 }
 if(!isPrimary())throw new AppError(409,'Для этого аккаунта нужен браузер Camoufox','BROWSER_ENGINE_UNSUPPORTED');
 if(!context){
  await mkdir(config.browserProfileDir,{recursive:true,mode:0o700});
  await chmod(config.browserProfileDir,0o700);
  context=await chromium.launchPersistentContext(config.browserProfileDir,{
   headless:config.browserHeadless,locale:'en-US',viewport:{width:1280,height:900},
   acceptDownloads:false,timeout:45000
  });
  context.on('close',()=>{context=undefined;page=undefined;});
 }
 if(!page||page.isClosed()){
  page=context.pages()[0]||await context.newPage();
  page.setDefaultTimeout(15000);page.setDefaultNavigationTimeout(45000);
  await page.goto(threadsHome,{waitUntil:'domcontentloaded'});
 }
 return page;
}
/** Hosts of the other platform that shares a browser profile with Threads. */
const OTHER_PLATFORM_HOSTS=['x.com','www.x.com','mobile.x.com','twitter.com','www.twitter.com'];
/** Moves the tab to Threads only from a blank page or another platform's page; login and checkpoint pages (instagram.com, threads.com) are left alone. */
export async function ensureThreadsPage(p:Page){
 let host='';try{host=new URL(p.url()).hostname;}catch{host='';}
 if(p.url()==='about:blank'||OTHER_PLATFORM_HOSTS.includes(host))await p.goto(threadsHome,{waitUntil:'domcontentloaded'});
}
export async function withBrowser<T>(task:(page:Page)=>Promise<T>):Promise<T>{
 return serializeBrowser(async()=>{
  busy=true;try{return await task(await browserPage());}finally{busy=false;}
 });
}
export async function assertOwnAccount(p:Page){
 const handle=threadsHandle();
 const url=new URL(p.url());
 if(url.protocol!=='https:'||!THREADS_HOSTS.includes(url.hostname)){
  await setBrowserStatus('login_required','Завершите вход и вернитесь на страницу Threads в браузере сервера.');
  throw new AppError(409,'Браузер ожидает входа или проверки аккаунта на странице Threads.','BROWSER_LOGIN_REQUIRED');
 }
 const profile=p.getByRole('link',{name:/^Profile(?: Profile)?$|^Профиль(?: Профиль)?$|^Профіль(?: Профіль)?$/}).first();
 const href=await profile.getAttribute('href',{timeout:12000}).catch(()=>null);
 if(!handle||(href!==`/@${handle}`&&href!==`https://www.threads.com/@${handle}`)){
  await setBrowserStatus('login_required',`Откройте браузер сервера и войдите в @${handle}. Проверки Meta выполняются вручную.`);
  throw new AppError(409,`Нет подтверждённой сессии @${handle}. Нужен вход в браузере сервера.`,'BROWSER_LOGIN_REQUIRED');
 }
 await setBrowserStatus('ready',`Вход в @${handle} подтверждён. Публикации подчиняются расписанию и общей паузе.`);
}
export async function checkBrowser(){
 if(config.publishingMode!=='browser'||busy)return;
 try{await withBrowser(async page=>{await ensureThreadsPage(page);await assertOwnAccount(page);});await releaseBrowserHold(currentAccount().browserProfile);}
 catch(error){
  if(!(error instanceof AppError)||error.code!=='BROWSER_LOGIN_REQUIRED')await setBrowserStatus('error','Не удалось проверить браузер. Проверьте менеджер профилей, окно входа и журнал worker.');
 }
}
export async function closeBrowser(){await context?.close();}
