import { currentAccount } from '../../account.js';
import { normalizeText, type BrowserPostEvidence } from '../evidence.js';
export const xHome = 'https://x.com/';
export const X_HOSTS: readonly string[] = ['x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com'];
/** X handle of the current account, without @. */
export function xHandle(): string { return currentAccount().handle; }
export function xProfileUrl(handle: string = xHandle()): string { return `${xHome}${handle}`; }
const STATUS = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,25})\/?$/;
function parse(value: string): { author: string; id: string } | null {
 try {
  const url = new URL(value, xHome);
  if (!X_HOSTS.includes(url.hostname) || url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const m = STATUS.exec(url.pathname);
  return m ? { author: m[1], id: m[2] } : null;
 } catch { return null; }
}
/** Status id of any X post URL, or null. */
export function xStatusId(value: string): string | null { return parse(value)?.id ?? null; }
/** Canonical URL of one of the account's own posts (handles compare case-insensitively), or null. */
export function xStatusUrl(value: string, handle: string = xHandle()): string | null {
 const found = parse(value);
 if (!found || !handle || found.author.toLowerCase() !== handle.toLowerCase()) return null;
 return `${xHome}${handle}/status/${found.id}`;
}
/** Same rules as matchingPublication for Threads: new own URL, exact text, time window, enough images, exactly one match. */
export function matchingXPublication(items: BrowserPostEvidence[], text: string, baseline: string[], sentAt: string, mediaCount: number): BrowserPostEvidence | null {
 const start = Date.parse(sentAt);
 if (!Number.isFinite(start)) return null;
 const matches = new Map<string, BrowserPostEvidence>();
 for (const item of items) {
  const url = xStatusUrl(item.url), time = Date.parse(item.timestamp);
  if (!url || baseline.includes(url) || normalizeText(item.text) !== normalizeText(text)) continue;
  if (!Number.isFinite(time) || time < start - 5000 || time > start + 300000 || item.images < mediaCount) continue;
  matches.set(url, { ...item, url });
 }
 return matches.size === 1 ? [...matches.values()][0] : null;
}
