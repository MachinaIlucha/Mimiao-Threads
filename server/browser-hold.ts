import { sql, rows, one } from './db.js';
import { asRoot, currentAccount, type Account } from './account.js';
export const LOGIN_HOLD_MINUTES = 20;
export interface BrowserHold { profile: string; account_key: string; until: string }
/** The hold that is active now, if any. */
export async function activeHold(): Promise<BrowserHold | undefined> {
 return asRoot(() => one<BrowserHold>(sql`SELECT profile,account_key,until FROM browser_holds WHERE until>now() ORDER BY until DESC LIMIT 1`));
}
/** True while the server browser is held for a different profile than the account's. */
export async function heldByOtherProfile(account: Account = currentAccount()): Promise<boolean> {
 const hold = await activeHold();
 return !!hold && hold.profile !== account.browserProfile;
}
/** While the owner logs in, only the explicit checks of accounts on the held profile may drive the browser; every
 * other browser job waits, including scheduled jobs of the same profile, so the login page stays where the owner is. */
export async function blockedByHold(job: string, account: Account = currentAccount()): Promise<boolean> {
 const hold = await activeHold();
 if (!hold) return false;
 return !(hold.profile === account.browserProfile && (job === 'browser-check' || job === 'browser-composer-check'));
}
/** Holds the browser for the account's profile (replacing any other hold) and returns the end time. */
export async function holdBrowserFor(account: Account, minutes = LOGIN_HOLD_MINUTES): Promise<string> {
 return asRoot(async () => {
  await rows(sql`DELETE FROM browser_holds`);
  const [row] = await rows<{ until: string }>(sql`INSERT INTO browser_holds(profile,account_key,until) VALUES(${account.browserProfile},${account.key},now()+make_interval(mins=>${minutes})) RETURNING until`);
  return row.until;
 });
}
/** Releases the hold of one profile, or every hold when no profile is given. */
export async function releaseBrowserHold(profile?: string): Promise<void> {
 await asRoot(() => profile ? rows(sql`DELETE FROM browser_holds WHERE profile=${profile}`) : rows(sql`DELETE FROM browser_holds`));
}
