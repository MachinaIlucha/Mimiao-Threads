import {it,expect,vi} from 'vitest';
import {JSDOM} from 'jsdom';
vi.mock('../server/browser/session',()=>({withBrowser:vi.fn(),assertOwnAccount:vi.fn()}));
import {readReplyCards} from '../server/browser/comments';

const header=(user:string,code:string,datetime:string)=>`<div><a href="/@${user}"><span dir="auto"><span>${user}</span></span></a><span dir="auto"><a href="/@${user}/post/${code}?xmt=abc"><time datetime="${datetime}">1h</time></a></span></div>`;
const card=(user:string,code:string,datetime:string,body:string)=>`<div data-pressable-container="true">${header(user,code,datetime)}${body}</div>`;
const root=card('mimiao.crm','ROOT01','2026-11-19T08:00:00.000Z','<span dir="auto"><span>Допис про розклад.</span></span>');
const reply=card('tutor.one','RRR111','2026-11-19T09:30:00.000Z','<span dir="auto"><span>Перший рядок<br>Другий рядок <div role="button"><span dir="auto"><span>Translate</span></span></div></span></span>');
const own=card('mimiao.crm','OWN222','2026-11-19T10:00:00.000Z','<span dir="auto"><span>Дякую за відповідь!</span></span>');

it('returns replies of other accounts without the post itself',()=>{
 const dom=new JSDOM(`<main>${root}${reply}${own}</main>`,{url:'https://www.threads.com/@mimiao.crm/post/ROOT01'});
 vi.stubGlobal('document',dom.window.document);
 try{
  expect(readReplyCards()).toEqual([{url:'https://www.threads.com/@tutor.one/post/RRR111',username:'tutor.one',text:'Перший рядок\nДругий рядок',publishedAt:'2026-11-19T09:30:00.000Z'}]);
 }finally{vi.unstubAllGlobals();dom.window.close();}
});
