import { withBrowser, assertOwnAccount } from './session.js';
import { threadsHome, threadsProfileUrl } from './evidence.js';
// The Camoufox adapter (camoufox.ts) has no timeout or mouse helpers: wait in Node and scroll inside the page.
const pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
export interface ListedInsight { shortcode: string; views: number; likes: number; replies: number; reposts: number; shares: number | null }
/** Runs inside the page through page.evaluate: it must not reference anything outside its own body. */
export function readInsightRows(): ListedInsight[] {
  const count = (raw: string): number | null => {
    const text = raw.replace(/\s+/g, '');
    if (!text) return 0;
    if (/^\d{1,3}(,\d{3})+$/.test(text)) return Number(text.replace(/,/g, ''));
    const short = /^(\d+(?:\.\d+)?)([KkMm]?)$/.exec(text);
    if (!short) return null;
    const unit = short[2].toLowerCase();
    return Math.round(Number(short[1]) * (unit === 'k' ? 1000 : unit === 'm' ? 1000000 : 1));
  };
  const result: ListedInsight[] = [];
  for (const row of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/insights/post/"]'))) {
    const path = (row.getAttribute('href') ?? '').split(/[?#]/)[0];
    const match = /\/insights\/post\/([A-Za-z0-9_-]+)\/?$/.exec(path);
    if (!match) continue;
    const group = Array.from(row.querySelectorAll('div')).find(div => div.children.length === 4 && Array.from(div.children).every(child => child.querySelector('svg')));
    if (!group) continue;
    const values = Array.from(group.children).map(child => count(Array.from(child.querySelectorAll('span')).filter(span => !span.querySelector('span') && !span.closest('svg')).map(span => span.textContent ?? '').join('').trim()));
    const label = Array.from(row.querySelectorAll('span')).find(span => (span.textContent ?? '').trim() === 'Views' && !span.querySelector('span'));
    const before = label?.previousElementSibling;
    if (!label || !before) continue;
    const views = count(before.textContent ?? '');
    if (views === null || values.some(value => value === null)) continue;
    result.push({ shortcode: match[1], views, likes: values[0]!, replies: values[1]!, reposts: values[2]!, shares: values[3]! });
  }
  return result;
}
/** Reads up to `maxRows` newest rows of the Insights post list. */
export async function readInsightsList(maxRows = 120): Promise<ListedInsight[]> {
  return withBrowser(async page => {
    await page.goto(`${threadsHome}insights`, { waitUntil: 'domcontentloaded' });
    await assertOwnAccount(page);
    const rows = page.locator('a[href*="/insights/post/"]');
    await rows.first().waitFor({ timeout: 20000 });
    let previous = -1, stagnant = 0;
    for (let round = 0; round < 30; round++) {
      const seen = await rows.count();
      if (seen >= maxRows) break;
      stagnant = seen === previous ? stagnant + 1 : 0;
      // Each scroll loads about ten more rows; the server browser needs more time than a desktop one.
      if (stagnant >= 3) break;
      previous = seen;
      await page.evaluate(() => {
        const listed = document.querySelectorAll<HTMLElement>('a[href*="/insights/post/"]');
        listed[listed.length - 1]?.scrollIntoView({ block: 'end' });
        let el: HTMLElement | null = listed[0]?.parentElement ?? null;
        while (el && el.scrollHeight <= el.clientHeight + 4) el = el.parentElement;
        (el ?? document.scrollingElement)?.scrollBy(0, 4000);
      });
      await pause(2500);
    }
    return (await page.evaluate(readInsightRows)).slice(0, maxRows);
  });
}
/** Exact follower count from the profile text, or null when it is abbreviated (1.2K) or missing. */
export function parseFollowers(text: string): number | null {
  const match = text.match(/(?:^|\n)\s*(\d{1,3}(?:,\d{3})+|\d+)\s+followers?\s*(?=\n|$)/i);
  return match ? Number(match[1].replace(/,/g, '')) : null;
}
export async function readFollowerCount(): Promise<number | null> {
  return withBrowser(async page => {
    await page.goto(threadsProfileUrl(), { waitUntil: 'domcontentloaded' });
    await assertOwnAccount(page);
    await page.getByText(/followers?$/i).first().waitFor({ timeout: 15000 }).catch(() => undefined);
    return parseFollowers(await page.evaluate(() => document.body.innerText));
  });
}
