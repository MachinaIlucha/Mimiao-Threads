import { withBrowser, assertOwnAccount } from './session.js';
import { postUrl,threadsHandle } from './evidence.js';
// The Camoufox adapter (camoufox.ts) has no timeout or mouse helpers: wait in Node and scroll inside the page.
const pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
export interface FoundComment { url: string; username: string; text: string; publishedAt: string }
/** Runs inside the page through page.evaluate: it must not reference anything outside its own body. The page passes the account handle as the only argument. */
export function readReplyCards(self: string): FoundComment[] {
  const result: FoundComment[] = [];
  // The first container is the post itself; every later one is a reply.
  for (const card of Array.from(document.querySelectorAll<HTMLElement>('div[data-pressable-container="true"]')).slice(1)) {
    const time = card.querySelector('a[href*="/post/"] time[datetime]');
    if (!time) continue;
    const path = (time.closest('a')?.getAttribute('href') ?? '').split(/[?#]/)[0];
    const match = /^\/@([\w.]+)\/post\/([A-Za-z0-9_-]+)\/?$/.exec(path);
    const publishedAt = time.getAttribute('datetime');
    if (!match || !publishedAt || match[1] === self) continue;
    const text = Array.from(card.querySelectorAll<HTMLElement>('span[dir="auto"]'))
      .filter(span => !span.closest('a') && !span.querySelector('a') && !span.closest('div[role="button"]') && !span.parentElement?.closest('span[dir="auto"]'))
      .map(span => {
        const copy = span.cloneNode(true) as HTMLElement;
        for (const button of Array.from(copy.querySelectorAll('div[role="button"]'))) button.remove();
        // textContent drops <br>; keep the author's line breaks.
        for (const br of Array.from(copy.querySelectorAll('br'))) br.replaceWith('\n');
        return (copy.textContent ?? '').trim();
      })
      .filter(Boolean)
      .join('\n');
    result.push({ url: 'https://www.threads.com' + path.replace(/\/$/, ''), username: match[1], text, publishedAt });
  }
  return result;
}
export async function readComments(permalink: string): Promise<FoundComment[]> {
  const url = postUrl(permalink);
  if (!url) throw new Error('Invalid own post URL');
  return withBrowser(async page => {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await assertOwnAccount(page);
    await page.locator('div[data-pressable-container="true"]').first().waitFor({ timeout: 20000 });
    await pause(1500);
    return page.evaluate(readReplyCards, threadsHandle());
  });
}
