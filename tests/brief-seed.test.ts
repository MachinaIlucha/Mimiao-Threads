import { it, expect } from 'vitest';
import { buildBriefs } from '../server/domain/briefs';
import { orderFormats } from '../server/domain/post-formats';
import { formatMix } from '../shared/formats';
import { runWithAccount, PRIMARY, type Account } from '../server/account';

const day = '2026-12-10';
const input = () => ({ day, formats: orderFormats(formatMix(10), day), usage: [] });
const zibao = (key: string, platform: 'threads' | 'x', lockSlot: number): Account => ({ ...PRIMARY, key, platform, handle: 'zibaoapp', pack: 'zibao-en', schema: `acct_${key.replace(/-/g, '_')}`, browserProfile: 'zibao', lockSlot });

it('two accounts of one pack pick different themes on the same day', () => {
  const threads = runWithAccount(zibao('zibao-threads', 'threads', 2), () => buildBriefs(input()).map(b => b.theme));
  const x = runWithAccount(zibao('zibao-x', 'x', 3), () => buildBriefs(input()).map(b => b.theme));
  expect(threads).not.toEqual(x);
});

it('the primary account keeps its historic order', () => {
  const outside = buildBriefs(input()).map(b => `${b.theme}/${b.angle}/${b.opening}/${b.ending}`);
  const primary = runWithAccount(PRIMARY, () => buildBriefs(input()).map(b => `${b.theme}/${b.angle}/${b.opening}/${b.ending}`));
  expect(primary).toEqual(outside);
});
