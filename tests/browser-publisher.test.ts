import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import type {Post} from '../shared/types';
const fake=vi.hoisted(()=>({
 editor:{count:vi.fn(),fill:vi.fn(),innerText:vi.fn()},
 send:{isEnabled:vi.fn(),click:vi.fn()},
 topic:{count:vi.fn(),fill:vi.fn()},option:{waitFor:vi.fn(),click:vi.fn()},
 upload:{setInputFiles:vi.fn()},cancel:{click:vi.fn()},wait:vi.fn(),open:vi.fn(),mark:vi.fn(),
 evaluate:vi.fn(),preview:vi.fn(),identity:vi.fn(),one:vi.fn(),stat:vi.fn()
}));
vi.mock('../server/db',()=>({sql:vi.fn(),one:fake.one}));
vi.mock('node:fs/promises',()=>({stat:fake.stat}));
vi.mock('../server/browser/session',()=>({
 assertOwnAccount:fake.identity,setBrowserStatus:vi.fn(),
 withBrowser:async(fn:any)=>fn({
  goto:async()=>{},evaluate:fake.evaluate,
  // The composer button is chosen in the page (data-studio-target), then clicked through a locator.
  waitForFunction:(fn:Function,arg:unknown,options:unknown)=>String(fn).includes('data-studio-target')?fake.mark(fn):fake.preview(fn,arg,options),
  locator:(selector:string)=>selector==='[data-studio-target="new-thread"]'?{click:fake.open}:({evaluateAll:async()=>[],first:()=>({waitFor:fake.wait})}),
  getByRole:(role:string,options?:{name:RegExp|string})=>role==='dialog'?{
   waitFor:fake.wait,getByText:()=>({waitFor:fake.wait,first:()=>({waitFor:fake.wait})}),
   locator:(selector:string)=>selector==='input[type="search"]'?fake.topic:fake.upload,
   getByRole:(r:string,o?:{name:RegExp})=>r==='textbox'?fake.editor:o?.name.source.includes('Cancel')?fake.cancel:fake.send
  }:role==='option'?{first:()=>fake.option}:options?.name instanceof RegExp&&options.name.source.includes('Discard')?{first:()=>({click:async()=>{}})}:{waitFor:fake.wait}
 })
}));
import {publishInBrowser,composerDryRun,COMPOSER_SAMPLE} from '../server/browser/publisher';
const post={text:'Текст для перевірки',media_ids:[]} as unknown as Post;
afterEach(()=>vi.useRealTimers());
beforeEach(()=>{
 vi.resetAllMocks();fake.editor.count.mockResolvedValue(1);fake.editor.innerText.mockResolvedValue(post.text);
 fake.send.isEnabled.mockResolvedValue(true);fake.evaluate.mockResolvedValue([{url:'https://www.threads.com/@mimiao.crm/post/old',text:'Попередній допис',timestamp:'2025-01-01T00:00:00Z',images:0}]);
 fake.one.mockResolvedValue({storage_name:'photo.jpg'});fake.stat.mockResolvedValue({isFile:()=>true});
 fake.topic.count.mockResolvedValue(0);fake.mark.mockResolvedValue(true);fake.wait.mockResolvedValue(undefined);fake.cancel.click.mockResolvedValue(undefined);
});
describe('opening the composer',()=>{
 it('clicks the New thread button that is on top',async()=>{
  await expect(publishInBrowser(post,vi.fn(async()=>{throw new Error('stop at boundary');}))).rejects.toThrow('stop at boundary');
  expect(fake.mark).toHaveBeenCalledOnce();expect(fake.open).toHaveBeenCalledOnce();
  expect(fake.open).toHaveBeenCalledWith({force:true,timeout:15000});
  expect(fake.mark.mock.invocationCallOrder[0]).toBeLessThan(fake.open.mock.invocationCallOrder[0]);
 });
 it('stops before typing when no New thread button is on top',async()=>{
  fake.mark.mockRejectedValue(new Error('timeout'));const before=vi.fn();
  await expect(publishInBrowser(post,before)).rejects.toThrow('Кнопка нового поста');
  expect(fake.open).not.toHaveBeenCalled();expect(fake.editor.fill).not.toHaveBeenCalled();
  expect(before).not.toHaveBeenCalled();expect(fake.send.click).not.toHaveBeenCalled();
 });
});
describe('browser composer preflight and sending boundary',()=>{
 it('does not send if the known profile cannot be parsed or already contains the text',async()=>{
  fake.evaluate.mockResolvedValue([]);
  await expect(publishInBrowser(post,vi.fn())).rejects.toThrow('карточки');
  fake.evaluate.mockResolvedValue([{text:post.text}]);
  await expect(publishInBrowser(post,vi.fn())).rejects.toThrow('уже виден');
  expect(fake.send.click).not.toHaveBeenCalled();
 });
 it('publishes the first post of a new account without existing profile cards',async()=>{
  fake.one.mockResolvedValue(undefined);
  let reads=0;
  fake.evaluate.mockImplementation(async()=>reads++===0?[]:[{url:'https://www.threads.com/@mimiao.crm/post/first1',text:post.text,timestamp:new Date().toISOString(),images:0}]);
  const result=await publishInBrowser(post,vi.fn());
  expect(result.url).toBe('https://www.threads.com/@mimiao.crm/post/first1');
  expect(fake.send.click).toHaveBeenCalledOnce();
 });
 it('does not open the composer when the identity check fails',async()=>{
  fake.identity.mockRejectedValue(new Error('login required'));
  await expect(publishInBrowser(post,vi.fn())).rejects.toThrow();
  expect(fake.open).not.toHaveBeenCalled();expect(fake.send.click).not.toHaveBeenCalled();
 });
 it('blocks the entire post when an attachment is missing',async()=>{
  fake.one.mockResolvedValue(undefined);
  await expect(publishInBrowser({...post,media_ids:['missing']},vi.fn())).rejects.toThrow('фото');
  expect(fake.open).not.toHaveBeenCalled();
 });
 it('never sends a text-only fallback when image upload fails',async()=>{
  fake.upload.setInputFiles.mockRejectedValue(new Error('upload failed'));const before=vi.fn();
  await expect(publishInBrowser({...post,media_ids:['photo']},before)).rejects.toThrow();
  expect(before).not.toHaveBeenCalled();expect(fake.send.click).not.toHaveBeenCalled();
 });
 it('requires loaded previews and unchanged text',async()=>{
  fake.preview.mockRejectedValue(new Error('previews incomplete'));
  await expect(publishInBrowser({...post,media_ids:['photo']},vi.fn())).rejects.toThrow();
  expect(fake.send.click).not.toHaveBeenCalled();
  fake.editor.innerText.mockResolvedValue('different text');
  await expect(publishInBrowser(post,vi.fn())).rejects.toThrow('Текст');
  expect(fake.send.click).not.toHaveBeenCalled();
 });
 it('performs the durable boundary callback before exactly one click, and does not retry on missing evidence',async()=>{
  vi.useFakeTimers();
  const before=vi.fn(async()=>{expect(fake.send.click).not.toHaveBeenCalled();});
  const assertion=expect(publishInBrowser(post,before)).rejects.toThrow('результат');
  await vi.runAllTimersAsync();await assertion;
  expect(before).toHaveBeenCalledOnce();expect(fake.send.click).toHaveBeenCalledOnce();
 });
 it('does not click if pause or durable persistence blocks the boundary',async()=>{
  await expect(publishInBrowser(post,async()=>{throw new Error('paused');})).rejects.toThrow('paused');
  expect(fake.send.click).not.toHaveBeenCalled();
 });
});
describe('topic in the composer',()=>{
 const profile=[{url:'https://www.threads.com/@mimiao.crm/post/old',text:'Попередній допис',timestamp:'2025-01-01T00:00:00Z',images:0}];
 const stop=()=>vi.fn(async()=>{throw new Error('stop at boundary');});
 it('picks the post topic before typing the text',async()=>{
  fake.topic.count.mockResolvedValue(1);fake.option.waitFor.mockResolvedValue(undefined);fake.option.click.mockResolvedValue(undefined);
  fake.evaluate.mockResolvedValueOnce(profile).mockResolvedValueOnce({value:'Власники Шкіл',open:false});
  const before=stop();
  await expect(publishInBrowser(post,before)).rejects.toThrow('stop at boundary');
  expect(fake.topic.fill.mock.calls).toEqual([['Власники Шкіл']]);
  expect(fake.option.click).toHaveBeenCalledOnce();
  expect(fake.topic.fill.mock.invocationCallOrder[0]).toBeLessThan(fake.editor.fill.mock.invocationCallOrder[0]);
  expect(fake.send.click).not.toHaveBeenCalled();
 });
 it('clears the field and still reaches the send boundary when no suggestion appears',async()=>{
  fake.topic.count.mockResolvedValue(1);fake.option.waitFor.mockRejectedValue(new Error('timeout'));
  const before=stop();
  await expect(publishInBrowser(post,before)).rejects.toThrow('stop at boundary');
  expect(fake.topic.fill.mock.calls).toEqual([['Власники Шкіл'],['']]);
  expect(fake.editor.fill).toHaveBeenCalledWith(post.text);
  expect(before).toHaveBeenCalledOnce();
 });
 it('starts over in a fresh composer when the topic search fails, so typing reaches the editor',async()=>{
  fake.topic.count.mockResolvedValue(1);fake.option.waitFor.mockRejectedValue(new Error('timeout'));
  const before=stop();
  await expect(publishInBrowser(post,before)).rejects.toThrow('stop at boundary');
  expect(fake.cancel.click).toHaveBeenCalledOnce();
  expect(fake.open).toHaveBeenCalledTimes(2);
  expect(fake.cancel.click.mock.invocationCallOrder[0]).toBeLessThan(fake.editor.fill.mock.invocationCallOrder[0]);
  expect(fake.open.mock.invocationCallOrder[1]).toBeLessThan(fake.editor.fill.mock.invocationCallOrder[0]);
  expect(fake.send.click).not.toHaveBeenCalled();
 });
 it('keeps the composer when the topic is chosen or there is no topic field',async()=>{
  await expect(publishInBrowser(post,stop())).rejects.toThrow('stop at boundary');
  expect(fake.cancel.click).not.toHaveBeenCalled();expect(fake.open).toHaveBeenCalledOnce();
 });
 it('clears a topic the field did not keep',async()=>{
  fake.topic.count.mockResolvedValue(1);fake.option.waitFor.mockResolvedValue(undefined);fake.option.click.mockResolvedValue(undefined);
  fake.evaluate.mockResolvedValueOnce(profile).mockResolvedValueOnce({value:'',open:true});
  await expect(publishInBrowser(post,stop())).rejects.toThrow('stop at boundary');
  expect(fake.topic.fill.mock.calls).toEqual([['Власники Шкіл'],['']]);
 });
 it('leaves a composer without a topic field alone',async()=>{
  const before=stop();
  await expect(publishInBrowser(post,before)).rejects.toThrow('stop at boundary');
  expect(fake.topic.fill).not.toHaveBeenCalled();expect(before).toHaveBeenCalledOnce();
 });
});
describe('composer dry run and text tolerance',()=>{
 it('composer dry run types, reads back and discards without ever clicking Post',async()=>{
  fake.editor.innerText.mockResolvedValue(COMPOSER_SAMPLE);fake.cancel.click.mockResolvedValue(undefined);
  expect(await composerDryRun()).toEqual({ok:true,typed:COMPOSER_SAMPLE});
  expect(fake.editor.fill).toHaveBeenCalledWith(COMPOSER_SAMPLE);
  expect(fake.send.click).not.toHaveBeenCalled();expect(fake.cancel.click).toHaveBeenCalledOnce();
 });
 it('composer dry run reports lost paragraphs and still discards',async()=>{
  fake.editor.innerText.mockResolvedValue(COMPOSER_SAMPLE.replace(/\n+/g,' '));fake.cancel.click.mockResolvedValue(undefined);
  expect((await composerDryRun()).ok).toBe(false);
  expect(fake.send.click).not.toHaveBeenCalled();expect(fake.cancel.click).toHaveBeenCalledOnce();
 });
 it('publishing accepts blank-line differences from the rich editor',async()=>{
  vi.useFakeTimers();
  const text='Перший абзац.\n\nДругий абзац.';
  fake.editor.innerText.mockResolvedValue('Перший абзац.\n\n\nДругий абзац.');
  const before=vi.fn(async()=>{});
  const assertion=expect(publishInBrowser({...post,text},before)).rejects.toThrow('результат');
  await vi.runAllTimersAsync();await assertion;
  expect(before).toHaveBeenCalledOnce();
 });
});
