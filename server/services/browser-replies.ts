import { sql,rows } from '../db.js';
import { AppError } from '../errors.js';
import { event } from './state.js';
import { withBrowser } from '../browser/session.js';
import { openOwnProfile } from '../browser/publisher.js';
import { threadsUsername } from '../browser/evidence.js';
import { readCards,readFollowers,loadMore,postCode,type BrowserCard } from '../browser/reader.js';
import { today } from '../domain/schedule.js';
const POST_TIME='a[href*="/post/"] time[datetime]';
const loginRequired=(e:unknown)=>e instanceof AppError&&e.code==='BROWSER_LOGIN_REQUIRED';
export async function collectBrowserReplies(){
 const posts=await rows(sql`SELECT id,permalink,published_at,browser_replies_seen FROM posts WHERE status='published' AND root_id IS NULL AND permalink IS NOT NULL AND published_at>now()-interval '3 days' ORDER BY published_at DESC`);
 // One short browser task for the profile; publication may run between tasks.
 const profile=await withBrowser(async page=>{
  await openOwnProfile(page);
  const followers=await readFollowers(page);
  let cards=await readCards(page);
  for(let i=0;i<2;i++){
   if(posts.every(p=>{const code=postCode(p.permalink);return !code||cards.some(c=>c.code===code);}))break;
   await loadMore(page);
   const known=new Set(cards.map(c=>c.code));
   cards=[...cards,...(await readCards(page)).filter(c=>!known.has(c.code))];
  }
  return {followers,cards};
 });
 if(profile.followers!==null)await rows(sql`INSERT INTO account_metrics(day,followers) VALUES(${today()},${profile.followers}) ON CONFLICT(day) DO UPDATE SET followers=EXCLUDED.followers,measured_at=now()`);
 const own=profile.cards.filter(c=>c.author===threadsUsername);
 const candidates:{post:any;code:string;card:BrowserCard}[]=[];
 for(const post of posts){const code=postCode(post.permalink);const card=code?own.find(c=>c.code===code):undefined;if(code&&card&&card.replies!==null&&card.replies>post.browser_replies_seen)candidates.push({post,code,card});}
 for(const {post,code,card} of candidates.slice(0,5)){
  try{
   const found=await withBrowser(async page=>{
    await page.goto(post.permalink,{waitUntil:'domcontentloaded'});
    await page.locator(POST_TIME).first().waitFor({timeout:20000});
    return readCards(page);
   });
   const incoming=found.filter(c=>c.author!==threadsUsername&&c.code!==code&&Date.parse(c.timestamp)>=Date.parse(post.published_at)).slice(0,50);
   for(const c of incoming)await rows(sql`INSERT INTO replies(post_id,provider_id,username,text,source_url,created_at) VALUES(${post.id}::uuid,${'web:'+c.code},${c.author},${c.text},${c.url},${c.timestamp}) ON CONFLICT(provider_id) DO NOTHING`);
   await rows(sql`UPDATE posts SET browser_replies_seen=${card.replies} WHERE id=${post.id}::uuid`);
  }catch(error){
   if(loginRequired(error))throw error;
   await event('replies.browser','warning','Не удалось прочитать ответы через браузер',{postId:post.id});
  }
 }
}
