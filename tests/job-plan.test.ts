import { it, expect } from 'vitest';
import { PRIMARY, type Account } from '../server/account';
import { jobNames, jobNamesFor, prepareRetryMinute, schedulesFor } from '../server/job-plan';

const Z: Account = { ...PRIMARY, key: 'zibao-threads', handle: 'zibao.test', pack: 'zibao-en', schema: 'acct_zibao_threads', browserProfile: 'zibao', lockSlot: 2, cronOffset: 5, slotOffsetMinutes: 30, enabled: true, provisionError: null };
const U: Account = { ...Z, key: 'zibao-threads-uk', lockSlot: 4, cronOffset: 10 };

it('primary schedules are exactly the historic production schedules', () => {
 expect(schedulesFor(PRIMARY)).toEqual({ research: '0 18 * * *', prepare: '0 19 * * *', publish: '* * * * *', reconcile: '*/5 * * * *', metrics: '*/15 * * * *', replies: '*/15 * * * *', refresh: '0 7 * * *', history: '0 6 * * *', review: '0 10 * * 1', optimize: '30 17 * * *', evergreen: '*/10 * * * *', quota: '5 * * * *', discover: '0 10,15,20 * * *', instagram: '0 11 * * 1', engage: '*/15 * * * *' });
});
it('the primary runs every job', () => { expect(jobNamesFor(PRIMARY)).toEqual([...jobNames]); expect(jobNames).toHaveLength(18); });
it('other accounts skip primary-only jobs', () => {
 const names = jobNamesFor(Z);
 for (const name of ['research', 'review', 'optimize', 'instagram', 'refresh', 'history', 'evergreen']) expect(names).not.toContain(name);
 for (const name of ['prepare', 'publish', 'reconcile', 'metrics', 'replies', 'quota', 'discover', 'engage', 'layout', 'browser-check', 'browser-composer-check']) expect(names).toContain(name);
});
it('other accounts get staggered schedules', () => {
 expect(schedulesFor(Z)).toEqual({ prepare: '30 19 * * *', publish: '* * * * *', reconcile: '*/5 * * * *', metrics: '5-59/15 * * * *', replies: '5-59/15 * * * *', quota: '27 * * * *', discover: '5 10,15,20 * * *', engage: '5-59/15 * * * *' });
 expect(schedulesFor(U).prepare).toBe('0 20 * * *');
 expect(schedulesFor(U).quota).toBe('49 * * * *');
 expect(schedulesFor(U).metrics).toBe('10-59/15 * * * *');
});
it("prepare retry waits for the account's prepare time", () => { expect(prepareRetryMinute(PRIMARY)).toBe(1140); expect(prepareRetryMinute(U)).toBe(1200); });
it('rejects schedule slots outside the supported range', () => {
 expect(() => schedulesFor({ ...Z, lockSlot: 5 })).toThrow();
 expect(() => schedulesFor({ ...Z, cronOffset: 15 })).toThrow();
});
