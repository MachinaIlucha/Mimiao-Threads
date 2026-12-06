import {beforeEach,describe,expect,it,vi} from 'vitest';
const fake=vi.hoisted(()=>({url:vi.fn(),goto:vi.fn(),camoufox:vi.fn()}));
vi.mock('../server/config',()=>({config:{browserEngine:'camoufox'}}));
vi.mock('../server/db',()=>({sql:vi.fn(),one:vi.fn(),rows:vi.fn()}));
vi.mock('../server/browser/camoufox',()=>({camoufoxPage:fake.camoufox}));
import {browserPage,ensureThreadsPage} from '../server/browser/session';
import {runWithAccount,PRIMARY} from '../server/account';
beforeEach(()=>{vi.resetAllMocks();fake.camoufox.mockResolvedValue(fake);});
describe('managed browser startup',()=>{
 it('opens Threads when a persistent profile restarts with a blank tab',async()=>{
  fake.url.mockReturnValue('about:blank');
  expect(await browserPage()).toBe(fake);
  expect(fake.goto).toHaveBeenCalledExactlyOnceWith('https://www.threads.com/',{waitUntil:'domcontentloaded'});
 });
 it.each(['https://www.threads.com/','https://www.threads.com/@mimiao.crm','https://www.instagram.com/accounts/login/','https://www.instagram.com/challenge/'])('preserves an existing page: %s',async url=>{
  fake.url.mockReturnValue(url);await browserPage();expect(fake.goto).not.toHaveBeenCalled();
 });
 it('does not retry a failed navigation',async()=>{
  fake.url.mockReturnValue('about:blank');fake.goto.mockRejectedValue(new Error('navigation failed'));
  await expect(browserPage()).rejects.toThrow('navigation failed');expect(fake.goto).toHaveBeenCalledTimes(1);
 });
});
describe('browser profile of the account',()=>{
 it("uses the account's browser profile",async()=>{
  fake.url.mockReturnValue('https://www.threads.com/');
  await runWithAccount({...PRIMARY,key:'zibao-threads',handle:'zibao.test',schema:'acct_zibao_threads',browserProfile:'zibao',lockSlot:2},()=>browserPage());
  expect(fake.camoufox).toHaveBeenLastCalledWith('zibao');
  await browserPage();
  expect(fake.camoufox).toHaveBeenLastCalledWith('mimiao');
 });
});
describe('ensureThreadsPage',()=>{
 it.each(['about:blank','https://x.com/home'])('moves to Threads from %s',async url=>{
  fake.url.mockReturnValue(url);await ensureThreadsPage(fake as any);
  expect(fake.goto).toHaveBeenCalledExactlyOnceWith('https://www.threads.com/',{waitUntil:'domcontentloaded'});
 });
 it.each(['https://www.instagram.com/accounts/login/','https://www.threads.com/@mimiao.crm'])('leaves %s alone',async url=>{
  fake.url.mockReturnValue(url);await ensureThreadsPage(fake as any);
  expect(fake.goto).not.toHaveBeenCalled();
 });
});
