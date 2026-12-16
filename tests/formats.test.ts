import { expect, it } from 'vitest';
import { FORMATS, FORMAT_CATEGORY, FORMAT_LIMITS, FORMAT_RULES, formatMix, formatsNeeded } from '../shared/formats';
import { POSTS_PER_DAY } from '../shared/cadence';
import { MIMIAO_UK_FORMAT_SEQUENCE, MIMIAO_UK_FORMAT_LIMITS } from '../server/packs/mimiao-uk';

it('gives the ten-post mix', () => {
  const counts: Record<string, number> = {};
  for (const format of formatMix(10)) counts[format] = (counts[format] ?? 0) + 1;
  expect(counts).toEqual({ dilemma: 2, question: 2, story: 2, opinion: 2, useful: 1, product: 1 });
});

it('mixes three product posts into a seven-post Mimiao day', () => {
  expect(POSTS_PER_DAY).toBe(7);
  const mix = formatMix(POSTS_PER_DAY, MIMIAO_UK_FORMAT_SEQUENCE);
  expect(mix).toHaveLength(7);
  expect(mix.filter(f => f === 'product')).toHaveLength(3);
  for (const format of ['question', 'dilemma', 'story', 'opinion']) expect(mix.filter(f => f === format), format).toHaveLength(1);
  expect(MIMIAO_UK_FORMAT_LIMITS.product).toEqual({ min: 100, max: 320 });
});

it('uses prefixes of the sequence for smaller days', () => {
  expect(formatMix(4)).toEqual(['dilemma', 'question', 'story', 'product']);
  expect(formatMix(0)).toEqual([]);
  expect(formatMix(-1)).toEqual([]);
  const twelve = formatMix(12);
  expect(twelve).toHaveLength(12);
  expect(twelve.slice(10, 12)).toEqual(twelve.slice(0, 2));
});

it('reports formats still missing', () => {
  const needed = formatsNeeded(['dilemma', 'story', null, 'legacy'], 10);
  expect(needed).toHaveLength(8);
  expect(needed.filter(f => f === 'dilemma')).toHaveLength(1);
  expect(needed.filter(f => f === 'story')).toHaveLength(1);
  expect(formatsNeeded([], 3)).toEqual(formatMix(3));
});

it('maps every format to a legacy category', () => {
  expect(FORMAT_CATEGORY).toEqual({ dilemma: 'life', question: 'life', story: 'teaching', opinion: 'founder', useful: 'teaching', product: 'product' });
  for (const f of FORMATS) {
    expect(FORMAT_LIMITS[f].max).toBeLessThanOrEqual(500);
    expect(FORMAT_LIMITS[f].min).toBeLessThan(FORMAT_LIMITS[f].max);
  }
});

it('keeps prompt rules free of dashes', () => {
  for (const rule of Object.values(FORMAT_RULES)) expect(rule).not.toMatch(/[‒-―]|\s-\s/u);
});
