import { withBrowser, assertOwnAccount } from './session.js';
import { threadsHome } from './evidence.js';
// The Camoufox adapter (camoufox.ts) has no timeout or mouse helpers: wait in Node and scroll inside the page.
const pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
export interface FoundPost { url: string; username: string; text: string; publishedAt: string; replies: number | null; likes: number | null }
export function searchUrl(keyword: string): string { return `${threadsHome}search?q=${encodeURIComponent(keyword)}&serp_type=default&filter=recent`; }
/** Runs inside the page through page.evaluate: it must not reference anything outside its own body. */
export function readPostCards(): FoundPost[] {
  const count = (raw: string): number | null => {
    const text = raw.replace(/\s+/g, '');
    if (!text) return 0;
    if (/^\d{1,3}(,\d{3})+$/.test(text)) return Number(text.replace(/,/g, ''));
    const short = /^(\d+(?:\.\d+)?)([KkMm]?)$/.exec(text);
    if (!short) return null;
    const unit = short[2].toLowerCase();
    return Math.round(Number(short[1]) * (unit === 'k' ? 1000 : unit === 'm' ? 1000000 : 1));
  };
  const label = (button: Element): string => {
    const svg = button.querySelector('svg');
    return (button.querySelector('svg title')?.textContent ?? svg?.getAttribute('aria-label') ?? '').trim();
  };
  const result: FoundPost[] = [];
  for (const card of Array.from(document.querySelectorAll<HTMLElement>('div[data-pressable-container="true"]'))) {
    const time = card.querySelector('a[href*="/post/"] time[datetime]');
    if (!time) continue;
    const path = (time.closest('a')?.getAttribute('href') ?? '').split(/[?#]/)[0];
    const match = /^\/@([\w.]+)\/post\/([A-Za-z0-9_-]+)\/?$/.exec(path);
    const publishedAt = time.getAttribute('datetime');
    if (!match || !publishedAt) continue;
    const buttons = Array.from(card.querySelectorAll<HTMLElement>('div[role="button"]'));
    const metric = (name: string): number | null => {
      const button = buttons.find(b => label(b) === name);
      return button ? count(button.innerText ?? button.textContent ?? '') : null;
    };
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
    result.push({ url: 'https://www.threads.com' + path.replace(/\/$/, ''), username: match[1], text, publishedAt, replies: metric('Reply'), likes: metric('Like') });
  }
  return result;
}
export async function searchRecent(keyword: string): Promise<FoundPost[]> {
  return withBrowser(async page => {
    await page.goto(searchUrl(keyword), { waitUntil: 'domcontentloaded' });
    await assertOwnAccount(page);
    await page.locator('div[data-pressable-container="true"]').first().waitFor({ timeout: 20000 }).catch(() => undefined);
    for (let i = 0; i < 2; i++) { await page.evaluate(() => { window.scrollBy(0, 2400); }); await pause(1200); }
    return page.evaluate(readPostCards);
  });
}
