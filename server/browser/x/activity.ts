import type { Page } from 'playwright';
import { AppError } from '../../errors.js';
import { pack } from '../../packs/index.js';
import { withBrowser } from '../session.js';
import { normalizeText, composerTextMatches } from '../evidence.js';
import type { ListedInsight } from '../insights-list.js';
import type { FoundComment } from '../comments.js';
import type { FoundPost } from '../discovery.js';
import type { CommentEvidence } from '../commenter.js';
import { xHome, xHandle, xProfileUrl, xStatusId, xStatusUrl } from './evidence.js';
import { readXCardsOn, collectXCards, type XCard } from './reader.js';
import { assertOwnXAccount } from './session.js';
import { openOwnXProfile } from './publisher.js';
const TWEET_TIME = 'article[data-testid="tweet"] a[href*="/status/"] time[datetime]';
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const self = () => xHandle().toLowerCase();
/** Up to maxRows newest own posts with every count visible; rows with a missing count are skipped (never zero-filled). */
export async function readXMetrics(maxRows = 120): Promise<ListedInsight[]> {
 return withBrowser(async page => {
  await openOwnXProfile(page, { allowEmpty: true });
  const ownCards = (cards: XCard[]) => cards.filter(c => c.author === self() && !c.repost);
  const cards = ownCards(await collectXCards(page, 30, all => ownCards(all).length >= maxRows));
  return cards.filter(c => c.views !== null && c.likes !== null && c.replies !== null && c.reposts !== null)
   .map(c => ({ shortcode: c.code, views: c.views!, likes: c.likes!, replies: c.replies!, reposts: c.reposts!, shares: null }))
   .slice(0, maxRows);
 });
}
/** Exact follower count from the profile ('1,234 Followers'), or null when abbreviated or missing. */
export function parseXFollowers(text: string | null): number | null {
 const m = /^(\d{1,3}(?:,\d{3})+|\d+)\s+Followers?$/i.exec((text || '').trim());
 return m ? Number(m[1].replace(/,/g, '')) : null;
}
export async function readXFollowerCount(): Promise<number | null> {
 return withBrowser(async page => {
  await page.goto(xProfileUrl(), { waitUntil: 'domcontentloaded' });
  await assertOwnXAccount(page);
  await page.locator('[data-testid="UserName"]').first().waitFor({ timeout: 20000 }).catch(() => undefined);
  const found: string | null = await page.evaluate((handle: string) => {
   for (const a of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
    const href = (a.getAttribute('href') || '').toLowerCase();
    if (href !== `/${handle}/verified_followers` && href !== `/${handle}/followers`) continue;
    const text = (a.innerText || '').replace(/\s+/g, ' ').trim();
    if (/followers?$/i.test(text)) return text;
   }
   return null;
  }, self());
  return parseXFollowers(found);
 });
}
async function openPost(page: Page, url: string) {
 await page.goto(url, { waitUntil: 'domcontentloaded' });
 await assertOwnXAccount(page);
 await page.locator(TWEET_TIME).first().waitFor({ timeout: 20000 });
}
/** Replies under one of the account's own posts: cards after the post, by other authors, above any «Discover more» block. */
export async function readXComments(permalink: string): Promise<FoundComment[]> {
 const url = xStatusUrl(permalink);
 if (!url) throw new Error('Invalid own post URL');
 const id = xStatusId(url)!;
 return withBrowser(async page => {
  await openPost(page, url);
  await pause(1500);
  const cards = (await collectXCards(page, 3)).filter(c => !c.afterDiscover);
  const at = cards.findIndex(c => c.code === id);
  return cards.slice(at + 1).filter(c => c.author !== self()).map(c => ({ url: c.url, username: c.author, text: c.text, publishedAt: c.timestamp }));
 });
}
/** Latest original posts in the pack's language for a keyword. */
export async function searchXRecent(keyword: string): Promise<FoundPost[]> {
 const query = `${keyword} lang:${pack().locale} -filter:replies`;
 return withBrowser(async page => {
  await page.goto(`${xHome}search?q=${encodeURIComponent(query)}&src=typed_query&f=live`, { waitUntil: 'domcontentloaded' });
  await assertOwnXAccount(page);
  await page.locator(TWEET_TIME).first().waitFor({ timeout: 20000 }).catch(() => undefined);
  return (await collectXCards(page, 3)).filter(c => !c.repost && !c.afterDiscover)
   .map(c => ({ url: c.url, username: c.author, text: c.text, publishedAt: c.timestamp, replies: c.replies, likes: c.likes }));
 });
}
export async function readOwnXReplies(): Promise<XCard[]> {
 return withBrowser(async page => {
  await page.goto(`${xProfileUrl()}/with_replies`, { waitUntil: 'domcontentloaded' });
  await assertOwnXAccount(page);
  try { await page.locator(TWEET_TIME).first().waitFor({ timeout: 20000 }); } catch { return []; }
  return (await collectXCards(page, 3)).filter(c => !c.afterDiscover);
 });
}
export async function readXPostPage(url: string): Promise<XCard[]> {
 if (!xStatusId(url)) throw new AppError(409, 'Некорректная ссылка на пост');
 return withBrowser(async page => { await openPost(page, url); return (await readXCardsOn(page)).filter(c => !c.afterDiscover); });
}
/** Replies once under an original post at url through the inline reply field. Never retries the click; null when not confirmed. */
export async function commentOnX(url: string, text: string, beforeSend: (sentAt: string) => Promise<void>): Promise<CommentEvidence | null> {
 const target = xStatusId(url);
 if (!target) throw new AppError(409, 'Некорректная ссылка на пост');
 return withBrowser(async page => {
  await openPost(page, url);
  const me = self();
  const before = (await readXCardsOn(page)).filter(c => !c.afterDiscover);
  if (!before.some(c => c.code === target)) throw new AppError(409, 'Пост недоступен');
  // A reply inside someone's thread renders its parents first; comment only original posts.
  if (before[0]?.code !== target) throw new AppError(409, 'Пост является ответом в чужой ветке. Комментируем только исходные посты.');
  if (before.some(c => c.author === me && c.code !== target)) throw new AppError(409, `Под этим постом уже есть ответ @${me}`);
  const editor = page.locator('[data-testid="tweetTextarea_0"]');
  if (await editor.count() !== 1) throw new AppError(409, 'Поле ответа X не найдено. Нужна проверка интерфейса.');
  let sent = false, sentAt = '';
  try {
   await editor.fill(text);
   if (!composerTextMatches(await editor.innerText(), text)) throw new AppError(409, 'Текст комментария в браузере X не совпадает');
   await assertOwnXAccount(page);
   const send = page.locator('[data-testid="tweetButtonInline"]');
   if (await send.count() !== 1 || !await send.isEnabled() || await send.getAttribute('aria-disabled') === 'true') throw new AppError(409, 'X пока не разрешает отправку комментария');
   sentAt = new Date().toISOString();
   await beforeSend(sentAt); sent = true;
   await send.click({ timeout: 15000 });
  } finally { if (!sent) await editor.fill('').catch(() => {}); }
  await pause(3000);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.locator(TWEET_TIME).first().waitFor({ timeout: 20000 });
  const deadline = Date.now() + 20000;
  for (;;) {
   const match = (await readXCardsOn(page)).find(c => !c.afterDiscover && c.author === me && c.code !== target && normalizeText(c.text) === normalizeText(text) && Date.parse(c.timestamp) >= Date.parse(sentAt) - 5000);
   if (match) return { code: match.code, url: match.url, timestamp: match.timestamp };
   if (Date.now() >= deadline) return null;
   await pause(1000);
  }
 });
}
