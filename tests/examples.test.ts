import { describe, expect, it } from 'vitest';
import { FORMATS, FORMAT_LIMITS } from '../shared/formats';
import { SEED_EXAMPLES, examplesFor } from '../server/domain/examples';
import { postLayoutErrors, QUIET_LAYOUT } from '../server/domain/thread-layout';
import { postTextErrors } from '../server/domain/client-voice';
import { openingOf, endingOf, retellsNarrator } from '../server/domain/patterns';
import { mentionsProduct } from '../server/domain/product-cta';
import { shapeOf } from '../server/domain/devices';
import { firstWords, endingStart, emojisOf } from '../server/domain/sameness';

describe('seed examples', () => {
  it('every seed example is a valid post of its format', () => {
    for (const format of FORMATS) for (const example of SEED_EXAMPLES[format]) {
      const { text } = example;
      const label = `${format}/${example.shape}`;
      const length = [...text].length;
      expect(length, label).toBeGreaterThanOrEqual(FORMAT_LIMITS[format].min);
      expect(length, label).toBeLessThanOrEqual(FORMAT_LIMITS[format].max);
      expect(postLayoutErrors(text, QUIET_LAYOUT), label).toEqual([]);
      expect(postTextErrors(text), label).toEqual([]);
      expect(openingOf(text), label).not.toBe('address');
      expect(openingOf(text), label).not.toBe('retold');
      expect(retellsNarrator(text), label).toBe(false);
      expect(mentionsProduct(text), label).toBe(false);
      const shape = shapeOf(format, example.shape!);
      expect(shape, label).toBeDefined();
      expect(shape!.endings, label).toContain(endingOf(text));
      expect(text, label).not.toMatch(/[ыэъё]/iu);
    }
  });

  it('no two seed examples start or end alike, and fewer than half close with a heart', () => {
    const all = FORMATS.flatMap(format => SEED_EXAMPLES[format]);
    const starts = all.map(example => firstWords(example.text));
    expect(new Set(starts).size).toBe(starts.length);
    for (const start of starts) expect(start).not.toBe('');
    const ends = all.map(example => endingStart(example.text)).filter(Boolean);
    expect(new Set(ends).size).toBe(ends.length);
    const withEmoji = all.filter(example => emojisOf(example.text).length > 0);
    for (const example of withEmoji) expect(emojisOf(example.text)).toEqual(['🤍']);
    expect(withEmoji.length).toBeLessThan(all.length / 2);
  });

  it('rotates seed examples and skips the brief\'s shape', () => {
    const at = (rotation: number, theme: string | null = null, shape: string | null = null) => examplesFor('dilemma', theme, 1, undefined, SEED_EXAMPLES, retellsNarrator, rotation, shape);
    expect(at(0)).not.toEqual(at(1));
    const where = SEED_EXAMPLES.dilemma.find(example => example.shape === 'where-is-the-line')!.text;
    expect(at(0, null, 'either-or')).toEqual([where]);
    expect(at(1, null, 'either-or')).toEqual([where]);
    const weekend = SEED_EXAMPLES.dilemma.find(example => example.shape === 'either-or')!.text;
    expect(at(0, 'lateness', 'either-or')).toEqual([weekend]);
    expect(examplesFor('product', null, 1)).toEqual([]);
  });
});
