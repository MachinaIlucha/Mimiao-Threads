import { currentAccount } from '../account.js';
export const threadsHome = 'https://www.threads.com/';
export const THREADS_HOSTS: readonly string[] = ['www.threads.com','threads.com','www.threads.net','threads.net'];
/** Threads handle of the current account, without @. */
export function threadsHandle(): string { return currentAccount().handle; }
/** Threads profile URL of an account (the current one by default). */
export function threadsProfileUrl(handle: string = threadsHandle()): string { return `${threadsHome}@${handle}`; }
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const normalizeText = (text:string) => text.replace(/\s+/gu,' ').trim();
export interface BrowserPostEvidence { url:string; text:string; timestamp:string; images:number }

export function postUrl(value:string, handle:string = threadsHandle()):string|null {
 try {
  const url=new URL(value,threadsHome);
  if(!THREADS_HOSTS.includes(url.hostname)||url.protocol!=='https:'||url.username||url.password||url.port)return null;
  if(!handle||!new RegExp(`^/@${escapeRegex(handle)}/post/[A-Za-z0-9_-]+/?$`).test(url.pathname))return null;
  return `${threadsHome}${url.pathname.slice(1).replace(/\/$/,'')}`;
 }catch{return null;}
}
export function matchingPublication(items:BrowserPostEvidence[],text:string,baseline:string[],sentAt:string,mediaCount:number) {
 const start=Date.parse(sentAt);
 if(!Number.isFinite(start))return null;
 const matches=new Map<string,BrowserPostEvidence>();
 for(const item of items){
  const url=postUrl(item.url),time=Date.parse(item.timestamp);
  if(!url||baseline.includes(url)||normalizeText(item.text)!==normalizeText(text))continue;
  // A bounded window prevents an unrelated later manual post resolving this attempt.
  if(!Number.isFinite(time)||time<start-5000||time>start+300000||item.images<mediaCount)continue;
  matches.set(url,{...item,url});
 }
 return matches.size===1?[...matches.values()][0]:null;
}
/** Composer text for comparison. Tolerates only CRLF, trailing spaces before a line break and runs of blank lines. */
export function composerText(text:string){return text.replace(/\r\n?/g,'\n').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();}
export function composerTextMatches(actual:string,expected:string){return composerText(actual)===composerText(expected);}
