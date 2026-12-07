import { isPrimary, type Account } from './account.js';

export const jobNames = ['research','prepare','publish','reconcile','metrics','replies','refresh','history','review','optimize','evergreen','browser-check','browser-composer-check','quota','discover','instagram','engage','layout'] as const;
export type JobName = typeof jobNames[number];
/** Jobs that only the primary account runs. */
export const PRIMARY_ONLY_JOBS: ReadonlySet<JobName> = new Set<JobName>(['research','review','optimize','instagram','refresh','history','evergreen']);
export function jobNamesFor(account: Account): JobName[] { return isPrimary(account) ? [...jobNames] : jobNames.filter(name => !PRIMARY_ONLY_JOBS.has(name)); }
/**
 * Jobs that stay runnable by hand but never run on a schedule. The studio only writes and publishes posts:
 * research, reviews, metrics, reply drafts and searches of other people's posts spend DeepSeek money or browser time.
 */
export const UNSCHEDULED_JOBS: ReadonlySet<JobName> = new Set<JobName>(['research','metrics','replies','history','review','optimize','discover','instagram','engage']);
/** Minute of the Kyiv day when the account's daily plan job starts: 19:00 for the primary, 15 minutes later per lock slot. */
export function prepareRetryMinute(account: Account): number { return 19 * 60 + 15 * account.lockSlot; }
const every15 = (offset: number) => offset === 0 ? '*/15 * * * *' : `${offset}-59/15 * * * *`;
/** Cron expressions (Europe/Kyiv) per scheduled job: the historic production schedule without UNSCHEDULED_JOBS. */
export function schedulesFor(account: Account): Partial<Record<JobName, string>> {
 const all = fullSchedulesFor(account);
 return Object.fromEntries(Object.entries(all).filter(([name]) => !UNSCHEDULED_JOBS.has(name as JobName)));
}
function fullSchedulesFor(account: Account): Partial<Record<JobName, string>> {
 if (!Number.isInteger(account.lockSlot) || account.lockSlot < 0 || account.lockSlot > 4 || !Number.isInteger(account.cronOffset) || account.cronOffset < 0 || account.cronOffset > 14)
  throw new Error('Account schedule slot out of range');
 const prepare = prepareRetryMinute(account), offset = account.cronOffset;
 const shared: Partial<Record<JobName, string>> = {
  prepare: `${prepare % 60} ${Math.floor(prepare / 60)} * * *`,
  publish: '* * * * *',
  reconcile: '*/5 * * * *',
  metrics: every15(offset),
  replies: every15(offset),
  quota: `${5 + 11 * account.lockSlot} * * * *`,
  discover: `${offset} 10,15,20 * * *`,
  engage: every15(offset),
 };
 if (!isPrimary(account)) return shared;
 return { research: '0 18 * * *', ...shared, refresh: '0 7 * * *', history: '0 6 * * *', review: '0 10 * * 1', optimize: '30 17 * * *', evergreen: '*/10 * * * *', instagram: '0 11 * * 1' };
}
