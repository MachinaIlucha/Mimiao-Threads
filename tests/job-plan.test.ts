import { it, expect } from 'vitest';
import { PRIMARY, type Account } from '../server/account';
import { jobNames, jobNamesFor, prepareRetryMinute, schedulesFor, UNSCHEDULED_JOBS } from '../server/job-plan';

const Z: Account = { ...PRIMARY, key: 'zibao-threads', handle: 'zibao.test', pack: 'zibao-en', schema: 'acct_zibao_threads', browserProfile: 'zibao', lockSlot: 2, cronOffset: 5, slotOffsetMinutes: 30, enabled: true, provisionError: null };
const U: Account = { ...Z, key: 'zibao-threads-uk', lockSlot: 4, cronOffset: 10 };

it('primary schedules keep only writing, publishing and upkeep', () => {
 expect(schedulesFor(PRIMARY)).toEqual({ prepare: '0 19 * * *', publish: '* * * * *', reconcile: '*/5 * * * *', refresh: '0 7 * * *', evergreen: '*/10 * * * *', quota: '5 * * * *' });
});
it('analyses, metrics, reply drafts and searches never run on a schedule but stay runnable by hand', () => {
 expect([...UNSCHEDULED_JOBS].sort()).toEqual(['discover', 'engage', 'history', 'instagram', 'metrics', 'optimize', 'replies', 'research', 'review']);
 for (const account of [PRIMARY, Z, U]) for (const name of UNSCHEDULED_JOBS) expect(schedulesFor(account)).not.toHaveProperty(name);
 expect(jobNamesFor(PRIMARY)).toEqual(expect.arrayContaining([...UNSCHEDULED_JOBS]));
});
it('the primary runs every job', () => { expect(jobNamesFor(PRIMARY)).toEqual([...jobNames]); expect(jobNames).toHaveLength(18); });
it('other accounts skip primary-only jobs', () => {
 const names = jobNamesFor(Z);
 for (const name of ['research', 'review', 'optimize', 'instagram', 'refresh', 'history', 'evergreen']) expect(names).not.toContain(name);
 for (const name of ['prepare', 'publish', 'reconcile', 'metrics', 'replies', 'quota', 'discover', 'engage', 'layout', 'browser-check', 'browser-composer-check']) expect(names).toContain(name);
});
it('other accounts get staggered schedules', () => {
 expect(schedulesFor(Z)).toEqual({ prepare: '30 19 * * *', publish: '* * * * *', reconcile: '*/5 * * * *', quota: '27 * * * *' });
 expect(schedulesFor(U).prepare).toBe('0 20 * * *');
 expect(schedulesFor(U).quota).toBe('49 * * * *');
});
it("prepare retry waits for the account's prepare time", () => { expect(prepareRetryMinute(PRIMARY)).toBe(1140); expect(prepareRetryMinute(U)).toBe(1200); });
it('rejects schedule slots outside the supported range', () => {
 expect(() => schedulesFor({ ...Z, lockSlot: 5 })).toThrow();
 expect(() => schedulesFor({ ...Z, cronOffset: 15 })).toThrow();
});
