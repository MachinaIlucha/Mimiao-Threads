import { expect, it } from 'vitest';
import { orderFormats } from '../server/domain/post-formats.js';
import { formatMix } from '../shared/formats.js';
import { DateTime } from 'luxon';

it('orders the ten-post mix without equal neighbours and rotates the start', () => {
  const firsts = new Set<string>();
  for (let i = 0; i < 30; i++) {
    const day = DateTime.fromISO('2026-11-20').plus({ days: i }).toISODate()!;
    const ordered = orderFormats(formatMix(10), day);
    expect([...ordered].sort()).toEqual([...formatMix(10)].sort());
    for (let j = 1; j < ordered.length; j++) expect(ordered[j]).not.toBe(ordered[j - 1]);
    firsts.add(ordered[0]);
  }
  expect(firsts.size).toBeGreaterThanOrEqual(4);
});

it('handles empty and single inputs', () => {
  expect(orderFormats([], '2026-11-20')).toEqual([]);
  expect(orderFormats(['story'], '2026-11-20')).toEqual(['story']);
});
