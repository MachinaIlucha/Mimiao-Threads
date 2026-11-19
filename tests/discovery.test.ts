import {it,expect,vi} from 'vitest';
import {JSDOM} from 'jsdom';
vi.mock('../server/db',()=>({sql:vi.fn(),one:vi.fn(),rows:vi.fn()}));
vi.mock('../server/browser/session',()=>({withBrowser:vi.fn(),assertOwnAccount:vi.fn(),setBrowserStatus:vi.fn()}));
vi.mock('../server/services/state',()=>({settings:vi.fn(),event:vi.fn(),heartbeat:vi.fn()}));
vi.mock('../server/services/discussions',()=>({draftThreadReply:vi.fn()}));
import {readPostCards,type FoundPost} from '../server/browser/discovery';
import {selectOpportunities,keywordsForRun,looksUkrainian} from '../server/services/discovery';

const button=(name:string,count?:string)=>`<div role="button"><svg><title>${name}</title></svg>${count?`<span dir="auto"><span>${count}</span></span>`:''}</div>`;
const header=(user:string,code:string,datetime:string)=>`<div><a href="/@${user}"><span dir="auto"><span>${user}</span></span></a><span dir="auto"><a href="/@${user}/post/${code}?xmt=abc"><time datetime="${datetime}">18h</time></a></span></div>`;
const first=`<div data-pressable-container="true">${header('tutor.one','AAA111','2026-11-18T18:43:14.000Z')}<span dir="auto"><span>Учні знову забули зошити.</span></span><span dir="auto"><span>Хто ще проводить уроки без підручників? <div role="button"><span dir="auto"><span>Translate</span></span></div></span></span>${button('Like','77')}${button('Reply','149')}${button('Repost')}${button('Share')}</div>`;
const second=`<div data-pressable-container="true">${header('tutor.two','BBB222','2026-11-18T19:00:00.000Z')}<span dir="auto"><span>Репетиторка шукає нову методику.</span></span>${button('Like')}${button('Reply','1.2K')}</div>`;
const third=`<div data-pressable-container="true"><span dir="auto"><span>Картка без посилання на допис.</span></span>${button('Like','5')}</div>`;
async function read(html:string):Promise<FoundPost[]>{
 const dom=new JSDOM(`<main>${html}</main>`,{url:'https://www.threads.com/search'});
 // JSDOM has no layout engine, so innerText is stubbed like a browser would render it: icon titles are not text.
 Object.defineProperty(dom.window.HTMLElement.prototype,'innerText',{configurable:true,get(){const copy=(this as HTMLElement).cloneNode(true) as HTMLElement;copy.querySelectorAll('svg').forEach(s=>s.remove());return copy.textContent;}});
 vi.stubGlobal('document',dom.window.document);
 try{return readPostCards();}finally{vi.unstubAllGlobals();dom.window.close();}
}

it('reads permalinks, authors, times, text and counts from search cards',async()=>{
 const posts=await read(first+second+third);
 expect(posts).toHaveLength(2);
 expect(posts[0]).toEqual({url:'https://www.threads.com/@tutor.one/post/AAA111',username:'tutor.one',publishedAt:'2026-11-18T18:43:14.000Z',text:'Учні знову забули зошити.\nХто ще проводить уроки без підручників?',likes:77,replies:149});
 expect(posts[1]).toMatchObject({url:'https://www.threads.com/@tutor.two/post/BBB222',username:'tutor.two',likes:0,replies:1200});
});
it('skips cards without a permalink time',async()=>{
 const noPath=`<div data-pressable-container="true"><span dir="auto"><a href="/post/ZZZ"><time datetime="2026-11-18T18:43:14.000Z">1h</time></a></span></div>`;
 expect(await read(third+noPath)).toEqual([]);
});
it('selects fresh Ukrainian threads with room for a reply',()=>{
 const now=Date.parse('2026-11-19T12:00:00Z'),ago=(hours:number)=>new Date(now-hours*3600_000).toISOString();
 const post=(code:string,over:Partial<FoundPost>={}):FoundPost=>({url:`https://www.threads.com/@u${code}/post/${code}`,username:`u${code}`,text:'Учні часто питають, чи можна перенести урок на інший день',publishedAt:ago(1),replies:2,likes:1,...over});
 const found=[
  post('own',{username:'mimiao.crm'}),post('known'),post('old',{publishedAt:ago(25)}),post('busy',{replies:16}),post('unknown',{replies:null}),
  post('short',{text:'Коротко про урок'}),post('russian',{text:'Ищу репетитора, который объяснит ученикам эту сложную тему'}),post('english',{text:'Looking for a tutor who can explain this difficult topic to students'}),
  post('older',{publishedAt:ago(5)}),post('newest',{publishedAt:ago(0.5)}),post('older'),post('edge',{replies:15,publishedAt:ago(3)}),
 ];
 const picked=selectOpportunities(found,new Set([post('known').url]),now);
 expect(picked.map(p=>p.url.split('/post/')[1])).toEqual(['newest','edge','older']);
});
it('rotates three keywords between runs',()=>{
 const keywords=Array.from({length:10},(_,i)=>`слово${i}`);
 const runs=['2026-11-20T08:00:00Z','2026-11-20T13:00:00Z','2026-11-20T18:00:00Z'].map(t=>keywordsForRun(keywords,new Date(t)));
 for(const run of runs){expect(run).toHaveLength(3);expect(new Set(run).size).toBe(3);}
 expect(new Set(runs.map(run=>run[0])).size).toBe(3);
 expect(keywordsForRun(['а','б'],new Date('2026-11-20T08:00:00Z')).sort()).toEqual(['а','б']);
 expect(keywordsForRun([])).toEqual([]);
});
it('recognises Ukrainian text',()=>{
 expect(looksUkrainian('Учні часто питають, чи можна перенести урок')).toBe(true);
 expect(looksUkrainian('Ищу репетитора по английскому')).toBe(false);
 expect(looksUkrainian('Need a tutor')).toBe(false);
});
