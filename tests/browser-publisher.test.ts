import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import type {Post} from '../shared/types';
const fake=vi.hoisted(()=>({
 editor:{count:vi.fn(),fill:vi.fn(),innerText:vi.fn()},
 send:{isEnabled:vi.fn(),click:vi.fn()},
 upload:{setInputFiles:vi.fn()},cancel:{click:vi.fn()},wait:vi.fn(),open:vi.fn(),
 evaluate:vi.fn(),preview:vi.fn(),identity:vi.fn(),one:vi.fn(),stat:vi.fn()
}));
vi.mock('../server/db',()=>({sql:vi.fn(),one:fake.one}));
vi.mock('node:fs/promises',()=>({stat:fake.stat}));
vi.mock('../server/browser/session',()=>({
 assertOwnAccount:fake.identity,setBrowserStatus:vi.fn(),
 withBrowser:async(fn:any)=>fn({
  goto:async()=>{},evaluate:fake.evaluate,waitForFunction:fake.preview,
  locator:()=>({evaluateAll:async()=>[],first:()=>({waitFor:fake.wait})}),
  getByRole:(role:string,options?:{name:RegExp})=>role==='dialog'?{
   waitFor:fake.wait,getByText:()=>({waitFor:fake.wait,first:()=>({waitFor:fake.wait})}),locator:()=>fake.upload,
   getByRole:(r:string,o?:{name:RegExp})=>r==='textbox'?fake.editor:o?.name.source.includes('Cancel')?fake.cancel:fake.send
  }:options?.name.source.includes('New thread')?{click:fake.open}:options?.name.source.includes('Discard')?{first:()=>({click:async()=>{}})}:{waitFor:fake.wait}
 })
}));
import {publishInBrowser,composerDryRun,COMPOSER_SAMPLE} from '../server/browser/publisher';
const post={text:'Текст для перевірки',media_ids:[]} as unknown as Post;
afterEach(()=>vi.useRealTimers());
beforeEach(()=>{
 vi.resetAllMocks();fake.editor.count.mockResolvedValue(1);fake.editor.innerText.mockResolvedValue(post.text);
 fake.send.isEnabled.mockResolvedValue(true);fake.evaluate.mockResolvedValue([{url:'https://www.threads.com/@mimiao.crm/post/old',text:'Попередній допис',timestamp:'2025-01-01T00:00:00Z',images:0}]);
 fake.one.mockResolvedValue({storage_name:'photo.jpg'});fake.stat.mockResolvedValue({isFile:()=>true});
});
describe('browser composer preflight and sending boundary',()=>{
 it('does not send if the known profile cannot be parsed or already contains the text',async()=>{
  fake.evaluate.mockResolvedValue([]);
  await expect(publishInBrowser(post,vi.fn())).rejects.toThrow('карточки');
  fake.evaluate.mockResolvedValue([{text:post.text}]);
  await expect(publishInBrowser(post,vi.fn())).rejects.toThrow('уже виден');
  expect(fake.send.click).not.toHaveBeenCalled();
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
