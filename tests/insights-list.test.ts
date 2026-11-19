import {it,expect,vi} from 'vitest';
import {JSDOM} from 'jsdom';
vi.mock('../server/browser/session',()=>({withBrowser:vi.fn(),assertOwnAccount:vi.fn()}));
import {readInsightRows,parseFollowers} from '../server/browser/insights-list';

const icon=(count?:string)=>`<div><div><div><svg><title>icon</title></svg></div></div>${count?`<span>${count}</span>`:''}</div>`;
const row=(href:string,groups:string|null,views:string,label='Views')=>`<a href="${href}"><div><div><div><div><svg></svg></div></div></div><div><span><span><span>Текст допису</span></span></span>${groups===null?'':`<div>${groups}</div>`}</div><div><span>${views}</span><span>${label}</span></div></div></a>`;
const first=row('/insights/post/AAA111?without_navigation=false',icon('1')+icon()+icon()+icon(),'64');
const second=row('/insights/post/BBB222',icon('12')+icon('1.2K')+icon('3')+icon(),'1,204');
const third=row('/insights/post/CCC333',null,'7');
function read(html:string){
 const dom=new JSDOM(`<main>${html}</main>`,{url:'https://www.threads.com/insights'});
 vi.stubGlobal('document',dom.window.document);
 try{return readInsightRows();}finally{vi.unstubAllGlobals();dom.window.close();}
}

it('reads views and the four counters from each insights row',()=>{
 expect(read(first+second+third)).toEqual([
  {shortcode:'AAA111',views:64,likes:1,replies:0,reposts:0,shares:0},
  {shortcode:'BBB222',views:1204,likes:12,replies:1200,reposts:3,shares:0},
 ]);
});
it('skips a row without a views label',()=>{
 const localized=row('/insights/post/DDD444',icon('1')+icon()+icon()+icon(),'64','Переглядів');
 expect(read(localized+second).map(r=>r.shortcode)).toEqual(['BBB222']);
});
it('reads only exact follower counts',()=>{
 expect(parseFollowers('Mimiao\n83 followers\n·\n20.9K recent views')).toBe(83);
 expect(parseFollowers('1,204 followers')).toBe(1204);
 expect(parseFollowers('1.2K followers')).toBeNull();
 expect(parseFollowers('no data')).toBeNull();
});
