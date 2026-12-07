import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { Page, Locator } from 'playwright';
import type { Post } from '../../shared/types.js';
import { config } from '../config.js';
import { sql,one } from '../db.js';
import { asRoot } from '../account.js';
import { AppError } from '../errors.js';
import { withBrowser,assertOwnAccount,setBrowserStatus } from './session.js';
import { threadsHandle,threadsProfileUrl,postUrl,matchingPublication,composerTextMatches,type BrowserPostEvidence } from './evidence.js';
import { topicFor, isValidTopic } from '../domain/topics.js';
import { waitForPublication } from './confirmation.js';
import { pack } from '../packs/index.js';
export { COMPOSER_SAMPLE } from '../packs/mimiao-text.js';
import { event } from '../services/state.js';

// Read only rendered DOM. No private endpoints, intercepted tokens or undocumented APIs.
export async function readProfilePosts(page:Page):Promise<BrowserPostEvidence[]>{
 return page.evaluate((handle:string)=>{
  const result:{url:string;text:string;timestamp:string;images:number}[]=[];
  const readText=(node:Node):string=>{
   if(node.nodeType===3)return node.textContent||'';
   if(node.nodeType!==1)return '';
   const element=node as Element;
   if(/^(BUTTON|SVG|IMG|TIME)$/.test(element.tagName)||element.getAttribute('role')==='button')return '';
   if(element.tagName==='BR')return '\n';
   return Array.from(node.childNodes).map(readText).join('');
  };
  for(const link of document.querySelectorAll<HTMLAnchorElement>(`a[href*="/@${handle}/post/"]`)){
   const time=link.querySelector('time[datetime]');if(!time)continue;
   let card:HTMLElement|null=link.parentElement;
   for(let depth=0;card&&depth<12;depth++,card=card.parentElement){
    // A photo's /media link belongs to the same post, not a quoted/adjacent post.
    const links=new Set(Array.from(card.querySelectorAll<HTMLAnchorElement>('a[href*="/post/"]')).map(a=>a.pathname.replace(/\/media\/?$/,'')));
    if(links.size>1)break;
    // The smallest post container with its actions excludes surrounding feed and quoted posts.
    if(!Array.from(card.querySelectorAll('[role="button"],button')).some(b=>/^(Like|Unlike|Нравится|Не нравится|Подобається|Не подобається)/.test(b.getAttribute('aria-label')||b.textContent||'')))continue;
    const textBlocks=Array.from(card.querySelectorAll<HTMLElement>('[dir="auto"]'))
     .filter(e=>e.getClientRects().length>0&&!e.closest('a,button,[role="button"],time')&&!e.querySelector('time')&&!e.parentElement?.closest('[dir="auto"]'))
     .map(e=>readText(e).trim()).filter(Boolean);
    result.push({url:link.href,text:textBlocks.join('\n'),timestamp:time.getAttribute('datetime')||'',images:Array.from(card.querySelectorAll('img')).filter(i=>!i.alt.includes('profile picture')&&!i.closest(`a[href="/@${handle}"]`)).length});
    break;
   }
  }
  return result;
 },threadsHandle());
}
export async function attachments(ids:string[]){
 const files:string[]=[];
 for(const id of ids){
  const media=await asRoot(()=>one(sql`SELECT storage_name FROM media WHERE id=${id}::uuid`));
  if(!media||path.basename(media.storage_name)!==media.storage_name)throw new AppError(409,'Прикреплённое фото отсутствует');
  const file=path.join(config.mediaDir,media.storage_name);
  if(!(await stat(file).catch(()=>null))?.isFile())throw new AppError(409,'Прикреплённое фото отсутствует на диске');
  files.push(file);
 }
 return files;
}
export async function openOwnProfile(page:Page,{allowEmpty=false}:{allowEmpty?:boolean}={}){
 const handle=threadsHandle();
 await page.goto(threadsProfileUrl(handle),{waitUntil:'domcontentloaded'});
 await assertOwnAccount(page);
 await page.getByRole('button',{name:/^Edit profile$|^Редактировать профиль$|^Редагувати профіль$/}).waitFor();
 // An established account has posts: do not mistake a loading feed for an empty baseline. A new account may have none yet.
 const firstPost=page.locator(`a[href*="/@${handle}/post/"] time[datetime]`).first();
 if(allowEmpty)await firstPost.waitFor({timeout:8000}).catch(()=>undefined);
 else await firstPost.waitFor({timeout:30000});
}
/** Best effort: picks the topic in the composer. A post without a topic still goes out, so every failure clears the
 * field and returns false. Uses only calls the Camoufox bridge supports: locator, first, count, fill, waitFor, click, evaluate. */
export async function chooseTopic(page:Page,dialog:Locator,topic:string):Promise<boolean>{
 if(!isValidTopic(topic))return false;
 const field=dialog.locator('input[type="search"]');
 try{
  if(await field.count()!==1)return false;
  await field.fill(topic);
  const option=page.getByRole('option',{name:topic,exact:true}).first();
  await option.waitFor({timeout:8000});
  await option.click({timeout:5000});
  const chosen=await page.evaluate(()=>{
   const input=document.querySelector<HTMLInputElement>('[role="dialog"] input[type="search"]');
   return {value:input?.value??'',open:!!document.querySelector('[role="listbox"]')};
  });
  if(chosen.value.trim()===topic&&!chosen.open)return true;
 }catch{ /* clear below and publish without a topic */ }
 try{if(await field.count()===1)await field.fill('');}catch{ /* the post still goes out */ }
 return false;
}
/** Since 2026-11-23 hovering the small «New thread» icon expands it into a wide «New thread» button that covers the
 * icon, so a normal click (which hovers first) sees its own target covered and waits until it times out. Right after
 * the page loads a transparent layer also covers the icon for a moment. So: wait until a «New thread» button is on
 * top, mark it, then click that spot without the hit-target check; the click lands on the expanded button, which
 * opens the same composer. Stops before typing when no such button comes on top. */
export async function openComposer(page:Page){
 try{
  await page.waitForFunction(()=>{
   const named=(el:Element)=>/^(New thread|Новая ветка|Новий допис)$/.test((el.getAttribute('aria-label')||(el as HTMLElement).innerText||'').trim());
   for(const el of Array.from(document.querySelectorAll('[data-studio-target]')))el.removeAttribute('data-studio-target');
   for(const el of Array.from(document.querySelectorAll('button,[role="button"]')).filter(named)){
    const box=el.getBoundingClientRect();
    if(!box.width||!box.height)continue;
    const top=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);
    if(top&&(top===el||el.contains(top))){el.setAttribute('data-studio-target','new-thread');return true;}
   }
   return false;
  },null,{timeout:10000});
 }catch{
  throw new AppError(409,'Кнопка нового поста в Threads не найдена или закрыта другим элементом. Публикация остановлена до проверки интерфейса.');
 }
 await page.locator('[data-studio-target="new-thread"]').click({force:true,timeout:15000});
}
export async function publishInBrowser(post:Post,beforeSend:(baseline:string[],sentAt:string)=>Promise<void>):Promise<BrowserPostEvidence&{topic?:string|null}>{
 const files=await attachments(post.media_ids);
 const fresh=!(await one(sql`SELECT 1 AS found FROM posts WHERE status='published' AND root_id IS NULL LIMIT 1`));
 return withBrowser(async page=>{
  await openOwnProfile(page,{allowEmpty:fresh});
  const before=await readProfilePosts(page);
  if(!fresh&&!before.some(p=>p.text.trim()))throw new AppError(409,'Не удалось прочитать карточки профиля. Публикация остановлена до проверки интерфейса Threads.');
  // Capture every visible permalink, including cards whose text structure has changed.
  const baseline=(await page.locator(`a[href*="/@${threadsHandle()}/post/"]`).evaluateAll(els=>els.map(e=>(e as HTMLAnchorElement).href))).map(u=>postUrl(u)).filter((x):x is string=>!!x);
  if(before.some(p=>p.text.replace(/\s+/gu,' ').trim()===post.text.replace(/\s+/gu,' ').trim()))throw new AppError(409,'Такой текст уже виден в профиле. Проверьте, не опубликован ли пост вручную.');
  await openComposer(page);
  const dialog=page.getByRole('dialog');
  await dialog.waitFor();
  await dialog.getByText(threadsHandle(),{exact:true}).waitFor();
  const topic=topicFor(post),topicSearched=isValidTopic(topic)&&await dialog.locator('input[type="search"]').count()===1;
  const topicChosen=await chooseTopic(page,dialog,topic);
  if(!topicChosen&&topicSearched){
   // A failed topic search can keep keyboard focus away from the editor (seen 2026-12-07: 482 typed characters
   // left an empty editor). Only the topic search was typed so far, so start over in a fresh composer without a topic.
   await discardComposer(page);
   await openComposer(page);
   await dialog.waitFor();
   await dialog.getByText(threadsHandle(),{exact:true}).waitFor();
  }
  const editor=dialog.getByRole('textbox');
  if(await editor.count()!==1)throw new AppError(409,'В редакторе несколько частей треда. Нужна ручная проверка.');
  await editor.fill(post.text);
  if(files.length){
   await dialog.locator('input[type="file"]').setInputFiles(files);
   // All previews must load before the final click; never degrade to text only.
   await page.waitForFunction(({count})=>{
    const d=document.querySelector('[role="dialog"]');if(!d)return false;
    const images=Array.from(d.querySelectorAll('img')).filter(i=>!i.alt.includes('profile picture'));
    return images.length===count&&images.every(i=>i.complete&&i.naturalWidth>0)&&!d.querySelector('[role="progressbar"]');
   },{count:files.length},{timeout:60000});
  }
  if(!composerTextMatches(await editor.innerText(),post.text))throw new AppError(409,'Текст в браузере не совпадает с постом');
  await assertOwnAccount(page);
  const send=dialog.getByRole('button',{name:/^Post$|^Опубликовать$|^Опублікувати$/});
  if(!await send.isEnabled())throw new AppError(409,'Threads пока не разрешает отправку поста');
  const sentAt=new Date().toISOString();
  await beforeSend(baseline,sentAt); // Durable sending state BEFORE the only final click.
  await send.click({timeout:15000});
  await dialog.waitFor({state:'hidden',timeout:60000});
  await openOwnProfile(page,{allowEmpty:fresh});
  const match=await waitForPublication(()=>readProfilePosts(page),post.text,baseline,sentAt,files.length);
  if(!match)throw new AppError(409,'Отправка выполнена, но результат ещё не подтверждён. Повторная отправка заблокирована.');
  return {...match,topic:topicChosen?topic:null};
 });
}
export async function reconcileBrowser(post:Post,baseline:string[]|null,sentAt:string|null){
 if(!baseline||!sentAt)return null;
 return withBrowser(async page=>{
  await openOwnProfile(page);
  return waitForPublication(()=>readProfilePosts(page),post.text,baseline,sentAt,post.media_ids.length);
 });
}
export async function reconcileBrowserBatch(attempts:{post:Post;baseline:string[]|null;sentAt:string|null}[]) {
 return withBrowser(async page=>{
  await openOwnProfile(page);
  const seen=new Map<string,BrowserPostEvidence>();
  // Older pending attempts may be below the initially hydrated profile cards.
  // Gather once for the entire batch; no composer or Post click is involved.
  for(let round=0;round<12;round++){
   for(const item of await readProfilePosts(page))seen.set(item.url,item);
   await page.evaluate((handle:string)=>{
    const links=Array.from(document.querySelectorAll(`a[href*="/@${handle}/post/"]`)).filter(a=>a.querySelector('time[datetime]'));
    links.at(-1)?.scrollIntoView({block:'end'});
   },threadsHandle());
   await new Promise(resolve=>setTimeout(resolve,750));
  }
  const results=new Map<string,BrowserPostEvidence>();
  for(const {post,baseline,sentAt} of attempts){
   if(!baseline||!sentAt)continue;
   const match=matchingPublication([...seen.values()],post.text,baseline,sentAt,post.media_ids.length);
   if(match)results.set(post.id,match);
  }
  return results;
 });
}
export async function browserPublishError(){
 await setBrowserStatus('attention','Операция остановлена. Проверьте журнал и браузер сервера; повторная отправка неизвестного результата запрещена.');
}
export async function discardComposer(page:Page){
 // Never matches Post: only Cancel and the discard confirmation are clicked.
 await page.getByRole('dialog').getByRole('button',{name:/^Cancel$|^Отмена$|^Скасувати$/}).click({timeout:5000}).catch(()=>{});
 await page.getByRole('button',{name:/^Discard$|^Don['’]t save$|^Удалить$|^Не сохранять$|^Видалити$|^Не зберігати$/}).first().click({timeout:5000}).catch(()=>{});
 await page.goto(threadsProfileUrl(),{waitUntil:'domcontentloaded'}).catch(()=>{});
}
/** Types text into a new-thread composer, reads it back and discards it. Never clicks Post. */
export async function composerDryRun(text=pack().samples.composer):Promise<{ok:boolean;typed:string}>{
 return withBrowser(async page=>{
  await openOwnProfile(page,{allowEmpty:true});
  let opened=false;
  try{
   await openComposer(page);
   opened=true;
   const dialog=page.getByRole('dialog');
   await dialog.waitFor();
   await dialog.getByText(threadsHandle(),{exact:true}).first().waitFor();
   const editor=dialog.getByRole('textbox');
   if(await editor.count()!==1)throw new AppError(409,'В редакторе несколько частей треда. Нужна ручная проверка.');
   await editor.fill(text);
   const typed=await editor.innerText();
   return {ok:composerTextMatches(typed,text),typed};
  }finally{if(opened)await discardComposer(page);}
 });
}
export async function composerCheck(){
 if(config.publishingMode!=='browser'){await event('browser.composer','warning','Проверка ввода доступна только в режиме публикации через браузер.');return;}
 const result=await composerDryRun();
 await event('browser.composer',result.ok?'success':'error',result.ok?'Ввод текста проверен: абзацы и эмодзи сохраняются. Пост не публиковался.':'Ввод текста искажает абзацы или эмодзи. Публикации с оформлением будут блокироваться до исправления.',{typed:result.typed.slice(0,500)});
}
