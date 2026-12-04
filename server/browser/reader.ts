import type { Page } from 'playwright';

export interface BrowserCard { url:string; author:string; code:string; text:string; timestamp:string; likes:number|null; replies:number|null; reposts:number|null; shares:number|null; images:number }

/** '' → 0 (Threads hides zero on an existing button); '7'→7; '1,234'→1234; '1.2K'→1200; '3M'→3000000; anything else → null. */
export function parseCount(text:string):number|null{
 const t=text.trim();
 if(t==='')return 0;
 const m=/^([\d.,]+)([KM])?$/.exec(t);
 if(!m)return null;
 const n=Number(m[1]!.replace(/,/g,''));
 if(!Number.isFinite(n))return null;
 return Math.round(n*(m[2]==='K'?1000:m[2]==='M'?1000000:1));
}
export function parseFollowers(found:{text:string;title:string|null}|null):number|null{
 if(!found)return null;
 const exact=found.title===null?null:parseCount(found.title.trim());
 if(exact!==null&&found.title!==null&&found.title.trim()!=='')return exact;
 const m=/^([\d.,]+[KM]?)\s+followers$/i.exec(found.text.trim());
 return m?parseCount(m[1]!):null;
}
export function postCode(permalink:string):string|null{
 try{
  const url=new URL(permalink);
  if(!['www.threads.com','threads.com','www.threads.net','threads.net'].includes(url.hostname))return null;
  const parts=url.pathname.split('/').filter(Boolean);
  return parts.length>=3&&parts[0]!.startsWith('@')&&parts[parts.length-2]==='post'?parts[parts.length-1]!:null;
 }catch{return null;}
}
interface RawCard { url:string; author:string; code:string; text:string; timestamp:string; counts:{like:string|null;reply:string|null;repost:string|null;share:string|null}; images:number }
// Read only rendered DOM. The callback must stay self-contained: the page proxy passes no arguments.
export async function readCards(page:Page):Promise<BrowserCard[]>{
 const raw:RawCard[]=await page.evaluate(()=>{
  const result:RawCard[]=[];
  const seen=new Set<string>();
  const readText=(node:Node):string=>{
   if(node.nodeType===3)return node.textContent||'';
   if(node.nodeType!==1)return '';
   const element=node as Element;
   if(/^(BUTTON|SVG|IMG|TIME)$/.test(element.tagName)||element.getAttribute('role')==='button')return '';
   if(element.tagName==='BR')return '\n';
   return Array.from(node.childNodes).map(readText).join('');
  };
  const postLinks=(root:Element)=>Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href*="/post/"]')).filter(a=>a.querySelector('time'));
  for(const link of document.querySelectorAll<HTMLAnchorElement>('a[href*="/post/"]')){
   const time=link.querySelector('time[datetime]');if(!time)continue;
   const match=/^\/@([A-Za-z0-9._]+)\/post\/([A-Za-z0-9_-]+)\/?$/.exec(link.pathname);if(!match)continue;
   const code=match[2]!;if(seen.has(code))continue;
   let card:HTMLElement=link.parentElement||link;
   for(let depth=0;depth<14;depth++){
    const parent:HTMLElement|null=card.parentElement;if(!parent)break;
    if(new Set(postLinks(parent).map(a=>a.pathname)).size>1)break;
    card=parent;
   }
   seen.add(code);
   const counts:{like:string|null;reply:string|null;repost:string|null;share:string|null}={like:null,reply:null,repost:null,share:null};
   for(const button of Array.from(card.querySelectorAll<HTMLElement>('[role="button"]'))){
    const title=button.querySelector('svg > title')?.textContent?.trim()||'';
    const key=title==='Like'||title==='Unlike'?'like':title==='Reply'?'reply':title==='Repost'?'repost':title==='Share'?'share':null;
    if(key&&counts[key]===null)counts[key]=button.innerText.trim();
   }
   const textBlocks=Array.from(card.querySelectorAll<HTMLElement>('[dir="auto"]'))
    .filter(e=>e.getClientRects().length>0&&!e.closest('a,button,[role="button"],time')&&!e.querySelector('time')&&!e.parentElement?.closest('[dir="auto"]'))
    .map(e=>readText(e).trim()).filter(Boolean);
   result.push({url:link.href,author:match[1]!,code,text:textBlocks.join('\n'),timestamp:time.getAttribute('datetime')||'',counts,images:Array.from(card.querySelectorAll('img')).filter(i=>!i.alt.includes('profile picture')).length});
  }
  return result;
 });
 const count=(value:string|null)=>value===null?null:parseCount(value);
 return raw.map(c=>({url:c.url,author:c.author,code:c.code,text:c.text,timestamp:c.timestamp,likes:count(c.counts.like),replies:count(c.counts.reply),reposts:count(c.counts.repost),shares:count(c.counts.share),images:c.images}));
}
export async function readFollowers(page:Page):Promise<number|null>{
 const found:{text:string;title:string|null}|null=await page.evaluate(()=>{
  for(const element of Array.from(document.querySelectorAll<HTMLElement>('body *'))){
   const text=element.innerText?.trim()||'';
   if(!/^[\d.,]+[KM]?\s+followers$/i.test(text))continue;
   const titled=element.querySelector('[title]');
   return {text,title:titled?titled.getAttribute('title'):null};
  }
  return null;
 });
 return parseFollowers(found);
}
export async function loadMore(page:Page):Promise<void>{
 await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
 await new Promise(r=>setTimeout(r,2000));
}
