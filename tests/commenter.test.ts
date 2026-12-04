import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
const fake=vi.hoisted(()=>({
 editor:{count:vi.fn(),fill:vi.fn(),innerText:vi.fn()},
 send:{count:vi.fn(),isEnabled:vi.fn(),click:vi.fn()},
 openReply:vi.fn(),dialogWait:vi.fn(),goto:vi.fn(),identity:vi.fn(),discard:vi.fn(),textWait:vi.fn()
}));
vi.mock('../server/services/state',()=>({event:vi.fn()}));
vi.mock('../server/browser/session',()=>{
 const build=()=>({
  goto:fake.goto,locator:()=>({first:()=>({waitFor:async()=>{}})}),
  getByRole:(role:string,o?:{name:RegExp})=>role==='dialog'?{
   waitFor:fake.dialogWait,getByText:(t:string)=>({waitFor:async()=>fake.textWait(t),first:()=>({waitFor:async()=>fake.textWait(t)})}),getByRole:(r:string)=>r==='textbox'?fake.editor:fake.send
  }:{first:()=>({click:fake.openReply}),name:o?.name}
 });
 return {withBrowser:async(fn:any)=>fn(build()),assertOwnAccount:fake.identity,setBrowserStatus:vi.fn()};
});
vi.mock('../server/browser/reader',async importOriginal=>({...await importOriginal<typeof import('../server/browser/reader')>(),readCards:vi.fn()}));
vi.mock('../server/browser/publisher',()=>({discardComposer:fake.discard,composerCheck:vi.fn(),openOwnProfile:vi.fn(async()=>{})}));
import {readCards} from '../server/browser/reader';
import {commentInBrowser,replyComposerDryRun,REPLY_SAMPLE} from '../server/browser/commenter';
const URL_='https://www.threads.com/@teacher.a/post/P1';
const card=(author:string,code:string,text:string,timestamp=new Date().toISOString())=>({url:`https://www.threads.com/@${author}/post/${code}`,author,code,text,timestamp,likes:0,replies:0,reposts:0,shares:0,images:0});
const target=card('teacher.a','P1','Питання від репетитора');
const text='Домовтеся про правило 24 годин.\n\nТоді перенос стає частиною угоди.';
afterEach(()=>vi.useRealTimers());
beforeEach(()=>{
 vi.resetAllMocks();
 fake.editor.count.mockResolvedValue(1);fake.send.count.mockResolvedValue(1);fake.send.isEnabled.mockResolvedValue(true);
});
describe('browser commenter',()=>{
 it('refuses a reply inside someone else\'s thread before opening the composer',async()=>{
  vi.mocked(readCards).mockResolvedValue([card('parent.author','P0','Батьківський пост'),target]);
  await expect(commentInBrowser({goto:fake.goto,locator:()=>({first:()=>({waitFor:async()=>{}})})} as never,URL_,text,vi.fn())).rejects.toThrow('ответом в чужой ветке');
  expect(fake.openReply).not.toHaveBeenCalled();expect(fake.send.click).not.toHaveBeenCalled();
 });
 it('does not send when the reply window does not quote the intended author',async()=>{
  vi.mocked(readCards).mockResolvedValue([target]);fake.editor.innerText.mockResolvedValue(text);
  fake.textWait.mockImplementation(async(t:string)=>{if(t==='teacher.a')throw new Error('timeout');});
  await expect(withPage(page=>commentInBrowser(page,URL_,text,vi.fn()))).rejects.toThrow('не под тем постом');
  expect(fake.editor.fill).not.toHaveBeenCalled();expect(fake.send.click).not.toHaveBeenCalled();expect(fake.discard).toHaveBeenCalledOnce();
 });
 it('refuses before opening the composer when the account already replied',async()=>{
  vi.mocked(readCards).mockResolvedValue([target,card('mimiao.crm','R9','Раніше')]);
  await expect(commentInBrowser({goto:fake.goto,locator:()=>({first:()=>({waitFor:async()=>{}})})} as never,URL_,text,vi.fn())).rejects.toThrow('уже есть ответ');
  expect(fake.openReply).not.toHaveBeenCalled();expect(fake.send.click).not.toHaveBeenCalled();
 });
 it('does not click and discards when the typed text differs',async()=>{
  vi.mocked(readCards).mockResolvedValue([target]);fake.editor.innerText.mockResolvedValue('інший текст');
  await expect(withPage(page=>commentInBrowser(page,URL_,text,vi.fn()))).rejects.toThrow('не совпадает');
  expect(fake.send.click).not.toHaveBeenCalled();expect(fake.discard).toHaveBeenCalledOnce();
 });
 it('calls beforeSend exactly once before the single click and confirms by a new own reply',async()=>{
  vi.useFakeTimers();
  const reply=card('mimiao.crm','C1',text.replace(/\n+/g,'\n'));
  vi.mocked(readCards).mockResolvedValueOnce([target]).mockResolvedValue([target,reply]);
  fake.editor.innerText.mockResolvedValue(text);
  const before=vi.fn(async()=>{expect(fake.send.click).not.toHaveBeenCalled();});
  const result=withPage(page=>commentInBrowser(page,URL_,text,before));
  await vi.runAllTimersAsync();
  expect(await result).toMatchObject({code:'C1'});
  expect(before).toHaveBeenCalledOnce();expect(fake.send.click).toHaveBeenCalledOnce();expect(fake.discard).not.toHaveBeenCalled();
 });
 it('returns null without clicking again when confirmation never appears',async()=>{
  vi.useFakeTimers();
  vi.mocked(readCards).mockResolvedValue([target]);fake.editor.innerText.mockResolvedValue(text);
  const result=withPage(page=>commentInBrowser(page,URL_,text,vi.fn()));
  await vi.runAllTimersAsync();
  expect(await result).toBeNull();expect(fake.send.click).toHaveBeenCalledOnce();
 });
 it('does not click when beforeSend throws',async()=>{
  vi.mocked(readCards).mockResolvedValue([target]);fake.editor.innerText.mockResolvedValue(text);
  await expect(withPage(page=>commentInBrowser(page,URL_,text,async()=>{throw new Error('stopped');}))).rejects.toThrow('stopped');
  expect(fake.send.click).not.toHaveBeenCalled();expect(fake.discard).toHaveBeenCalledOnce();
 });
 it('reply dry run never clicks Post and discards',async()=>{
  vi.mocked(readCards).mockResolvedValue([card('mimiao.crm','OWN','Мій пост')]);fake.editor.innerText.mockResolvedValue(REPLY_SAMPLE);
  expect(await replyComposerDryRun()).toEqual({ok:true,typed:REPLY_SAMPLE});
  expect(fake.send.click).not.toHaveBeenCalled();expect(fake.discard).toHaveBeenCalledOnce();
 });
});
async function withPage<T>(fn:(page:never)=>Promise<T>):Promise<T>{
 const {withBrowser}=await import('../server/browser/session');
 return (await withBrowser(async page=>fn(page as never)))as T;
}
