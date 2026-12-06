import { AppError } from '../errors.js';
import { threadsHandle, threadsProfileUrl } from '../browser/evidence.js';
import { postCode, readCards } from '../browser/reader.js';
import { withBrowser, assertOwnAccount, checkBrowser } from '../browser/session.js';
import { publishInBrowser, reconcileBrowserBatch, browserPublishError } from '../browser/publisher.js';
import { commentInBrowser, checkComposers } from '../browser/commenter.js';
import { readInsightsList, readFollowerCount } from '../browser/insights-list.js';
import { readComments } from '../browser/comments.js';
import { searchRecent } from '../browser/discovery.js';
import type { PlatformAdapter } from './types.js';
const POST_TIME = 'a[href*="/post/"] time[datetime]';
let built: PlatformAdapter | undefined;
export function threadsPlatform(): PlatformAdapter {
 return built ??= {
  key: 'threads',
  self: () => threadsHandle(),
  postCode: url => postCode(url),
  checkSession: () => checkBrowser(),
  publish: (post, beforeSend) => publishInBrowser(post, beforeSend),
  reconcileBatch: attempts => reconcileBrowserBatch(attempts),
  publishError: () => browserPublishError(),
  checkComposers: () => checkComposers(),
  readMetrics: n => readInsightsList(n),
  readFollowerCount: () => readFollowerCount(),
  readComments: url => readComments(url),
  searchRecent: k => searchRecent(k),
  readOwnReplies: () => withBrowser(async page => {
   await page.goto(`${threadsProfileUrl()}/replies`, { waitUntil: 'domcontentloaded' });
   await assertOwnAccount(page);
   try { await page.locator(POST_TIME).first().waitFor({ timeout: 20000 }); } catch { return []; }
   return readCards(page);
  }),
  readPostPage: url => withBrowser(async page => {
   if (!postCode(url)) throw new AppError(409, 'Некорректная ссылка на пост');
   await page.goto(url, { waitUntil: 'domcontentloaded' });
   await page.locator(POST_TIME).first().waitFor({ timeout: 20000 });
   return readCards(page);
  }),
  comment: (url, text, beforeSend) => withBrowser(page => commentInBrowser(page, url, text, beforeSend)),
 };
}
