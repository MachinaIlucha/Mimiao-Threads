import type { Page } from 'playwright';
import { AppError } from '../errors.js';
import { event } from '../services/state.js';
import { config } from '../config.js';
import { withBrowser,assertOwnAccount } from './session.js';
import { threadsHandle,composerTextMatches,normalizeText } from './evidence.js';
import { readCards,postCode } from './reader.js';
import { discardComposer,composerCheck,openOwnProfile } from './publisher.js';
import { pack } from '../packs/index.js';
export { REPLY_SAMPLE } from '../packs/mimiao-text.js';

const POST_TIME='a[href*="/post/"] time[datetime]';
export interface CommentEvidence { code:string; url:string; timestamp:string }
async function openReplyComposer(page:Page,parentAuthor?:string){
 const self=threadsHandle();
 await page.getByRole('button',{name:/^Reply$/}).first().click();
 const dialog=page.getByRole('dialog');
 await dialog.waitFor();
 await dialog.getByText(self,{exact:true}).first().waitFor();
 // The composer quotes the post being answered; refuse if it is not the intended author's post.
 if(parentAuthor&&parentAuthor!==self)await dialog.getByText(parentAuthor,{exact:true}).first().waitFor({timeout:5000}).catch(()=>{throw new AppError(409,'Окно ответа открыто не под тем постом. Комментарий не отправлен.');});
 const editor=dialog.getByRole('textbox');
 if(await editor.count()!==1)throw new AppError(409,'В окне ответа несколько полей. Нужна проверка интерфейса.');
 return {dialog,editor};
}
/** Types and sends one reply under the post at url. Never retries the click. Null when the send cannot be confirmed. */
export async function commentInBrowser(page:Page,url:string,text:string,beforeSend:(sentAt:string)=>Promise<void>):Promise<CommentEvidence|null>{
 const self=threadsHandle();
 const target=postCode(url);if(!target)throw new AppError(409,'Некорректная ссылка на пост');
 await page.goto(url,{waitUntil:'domcontentloaded'});
 await page.locator(POST_TIME).first().waitFor({timeout:20000});
 const before=await readCards(page);
 if(!before.some(c=>c.code===target))throw new AppError(409,'Пост недоступен');
 // A reply inside someone's thread renders its parents first; the first Reply button would then target a parent.
 if(before[0]?.code!==target)throw new AppError(409,'Пост является ответом в чужой ветке. Комментируем только исходные посты.');
 if(before.some(c=>c.author===self&&c.code!==target))throw new AppError(409,`Под этим постом уже есть ответ @${self}`);
 let opened=false,sent=false;
 let sentAt='';
 try{
  opened=true;
  const {dialog,editor}=await openReplyComposer(page,before[0]!.author);
  await editor.fill(text);
  if(!composerTextMatches(await editor.innerText(),text))throw new AppError(409,'Текст комментария в браузере не совпадает');
  await assertOwnAccount(page);
  const send=dialog.getByRole('button',{name:/^Post$/});
  if(await send.count()!==1||!await send.isEnabled())throw new AppError(409,'Threads пока не разрешает отправку комментария');
  sentAt=new Date().toISOString();
  await beforeSend(sentAt);sent=true;
  await send.click({timeout:15000});
  await dialog.waitFor({state:'hidden',timeout:60000});
 }finally{if(opened&&!sent)await discardComposer(page);}
 await new Promise(r=>setTimeout(r,3000));
 await page.goto(url,{waitUntil:'domcontentloaded'});
 await page.locator(POST_TIME).first().waitFor({timeout:20000});
 const deadline=Date.now()+20000;
 for(;;){
  const match=(await readCards(page)).find(c=>c.author===self&&c.code!==target&&normalizeText(c.text)===normalizeText(text)&&Date.parse(c.timestamp)>=Date.parse(sentAt)-5000);
  if(match)return {code:match.code,url:match.url,timestamp:match.timestamp};
  if(Date.now()>=deadline)return null;
  await new Promise(r=>setTimeout(r,1000));
 }
}
/** Opens the reply composer under the account's newest own post, types REPLY_SAMPLE, checks it and the Post button, then discards. Never clicks Post. */
export async function replyComposerDryRun():Promise<{ok:boolean;typed:string}>{
 return withBrowser(async page=>{
  const sample=pack().samples.reply;
  await openOwnProfile(page,{allowEmpty:true});
  const own=(await readCards(page)).filter(c=>c.author===threadsHandle()).sort((a,b)=>Date.parse(b.timestamp)-Date.parse(a.timestamp))[0];
  if(!own)throw new AppError(409,'Своих постов ещё нет: окно ответа проверим после первой публикации.','NO_OWN_POST');
  await page.goto(own.url,{waitUntil:'domcontentloaded'});
  await page.locator(POST_TIME).first().waitFor({timeout:20000});
  let opened=false;
  try{
   const {dialog,editor}=await openReplyComposer(page);opened=true;
   await editor.fill(sample);
   const typed=await editor.innerText();
   const postButton=(await dialog.getByRole('button',{name:/^Post$/}).count())===1;
   return {ok:composerTextMatches(typed,sample)&&postButton,typed};
  }finally{if(opened)await discardComposer(page);}
 });
}
export async function checkComposers(){
 await composerCheck();
 if(config.publishingMode!=='browser')return;
 let result:{ok:boolean;typed:string};
 try{result=await replyComposerDryRun();}
 catch(error){if(error instanceof AppError&&error.code==='NO_OWN_POST'){await event('browser.reply-composer','warning',error.message);return;}throw error;}
 await event('browser.reply-composer',result.ok?'success':'error',result.ok?'Окно ответа проверено: текст сохраняется, кнопка Post найдена. Комментарий не публиковался.':'Окно ответа работает не так, как ожидалось. Автокомментарии будут пропускаться до исправления.',{typed:result.typed.slice(0,300)});
}
