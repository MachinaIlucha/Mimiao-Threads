import type { Page } from 'playwright';
import type { BrowserCard } from '../reader.js';
export interface RawXCard { url: string; author: string; id: string; text: string; timestamp: string; counts: { reply: string | null; retweet: string | null; like: string | null; views: string | null }; images: number; repost: boolean; afterDiscover: boolean }
export interface XCard extends BrowserCard { views: number | null; repost: boolean; afterDiscover: boolean }
/** Runs inside the page: self-contained, no arguments. Reads every rendered post card (article[data-testid="tweet"]). */
export function readXCards(): RawXCard[] {
 const result: RawXCard[] = [];
 const seen = new Set<string>();
 const readText = (node: Node): string => {
  if (node.nodeType === 3) return node.textContent || '';
  if (node.nodeType !== 1) return '';
  const element = node as Element;
  if (element.tagName === 'IMG') return element.getAttribute('alt') || '';
  if (element.tagName === 'BR') return '\n';
  return Array.from(node.childNodes).map(readText).join('');
 };
 const outsideQuote = (element: Element) => !element.closest('div[role="link"]');
 const label = (article: Element, id: string): string | null => {
  const button = Array.from(article.querySelectorAll(`[data-testid="${id}"],[data-testid="un${id}"]`)).find(outsideQuote);
  return button ? (button.getAttribute('aria-label') || '') : null;
 };
 // Status pages append unrelated posts under a «Discover more» / «More posts» heading.
 const discover = Array.from(document.querySelectorAll('h2,[role="heading"]')).find(h => /^(Discover more|More posts)$/i.test((h.textContent || '').trim()));
 for (const article of Array.from(document.querySelectorAll('article[data-testid="tweet"]'))) {
  const time = Array.from(article.querySelectorAll('a[href*="/status/"] time[datetime]')).find(outsideQuote);
  if (!time) continue;
  const href = (time.closest('a')?.getAttribute('href') || '').split(/[?#]/)[0];
  const match = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,25})\/?$/.exec(href);
  if (!match || seen.has(match[2])) continue;
  seen.add(match[2]);
  const textNode = Array.from(article.querySelectorAll('[data-testid="tweetText"]')).find(outsideQuote);
  const views = Array.from(article.querySelectorAll('a[href$="/analytics"]')).find(outsideQuote);
  result.push({
   url: `https://x.com/${match[1]}/status/${match[2]}`, author: match[1], id: match[2],
   text: textNode ? readText(textNode).trim() : '', timestamp: time.getAttribute('datetime') || '',
   counts: { reply: label(article, 'reply'), retweet: label(article, 'retweet'), like: label(article, 'like'), views: views ? (views.getAttribute('aria-label') || '') : null },
   images: Array.from(article.querySelectorAll('[data-testid="tweetPhoto"] img')).filter(outsideQuote).length,
   repost: /reposted|retweeted/i.test(article.querySelector('[data-testid="socialContext"]')?.textContent || ''),
   afterDiscover: !!discover && !!(discover.compareDocumentPosition(article) & Node.DOCUMENT_POSITION_FOLLOWING),
  });
 }
 return result;
}
const number = (raw: string): number | null => {
 const m = /^([\d.,]+)\s*([KM])?$/i.exec(raw.trim());
 if (!m) return null;
 const n = Number(m[1].replace(/,/g, ''));
 return Number.isFinite(n) ? Math.round(n * (m[2]?.toUpperCase() === 'K' ? 1000 : m[2]?.toUpperCase() === 'M' ? 1000000 : 1)) : null;
};
/** Count of an action button label: '12 Likes. Like' → 12, '1.2K Replies. Reply' → 1200, 'Reply' (X hides zero) → 0, missing button → null. */
export function xCount(label: string | null): number | null {
 if (label === null) return null;
 const lead = /^\s*([\d.,]+\s*[KM]?)\b/i.exec(label);
 return lead ? number(lead[1]) : 0;
}
/** Views from the analytics link label ('1,234 views. View post analytics'); null when missing or without a number. */
export function xViews(label: string | null): number | null {
 if (label === null) return null;
 const lead = /^\s*([\d.,]+\s*[KM]?)\s+views?\b/i.exec(label);
 return lead ? number(lead[1]) : null;
}
export function toXCard(raw: RawXCard): XCard {
 return { url: raw.url, author: raw.author.toLowerCase(), code: raw.id, text: raw.text, timestamp: raw.timestamp, likes: xCount(raw.counts.like), replies: xCount(raw.counts.reply), reposts: xCount(raw.counts.retweet), shares: null, images: raw.images, views: xViews(raw.counts.views), repost: raw.repost, afterDiscover: raw.afterDiscover };
}
export async function readXCardsOn(page: Page): Promise<XCard[]> { return (await page.evaluate(readXCards)).map(toXCard); }
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
/** X keeps only nearby posts in the page, so cards are gathered while scrolling, in first-seen (page) order. */
export async function collectXCards(page: Page, rounds: number, enough?: (cards: XCard[]) => boolean): Promise<XCard[]> {
 const seen = new Map<string, XCard>();
 let stagnant = 0;
 for (let round = 0; round < rounds; round++) {
  const before = seen.size;
  for (const card of await readXCardsOn(page)) if (!seen.has(card.code)) seen.set(card.code, card);
  if (enough?.([...seen.values()])) break;
  stagnant = seen.size === before ? stagnant + 1 : 0;
  if (stagnant >= 3 || round === rounds - 1) break;
  await page.evaluate(() => { window.scrollBy(0, 2400); });
  await pause(2000);
 }
 return [...seen.values()];
}
