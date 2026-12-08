import { describe, expect, it } from 'vitest';
import { ADJUST_MIN_POSTS, FORMAT_SEQUENCE, adjustedSequence, type Format } from '../shared/formats';
import { bestExamples, formatStats, type MeasuredPost } from '../server/services/performance';
import { examplesFor, SEED_EXAMPLES } from '../server/domain/examples';

const post = (format: string, views: number, at = '2026-11-10T08:00:00Z', over: Partial<MeasuredPost> = {}): MeasuredPost =>
  ({ format, theme: null, text: `${format} ${views}`, published_at: at, views, replies: null, ...over });
const count = (sequence: readonly Format[], format: Format) => sequence.filter(f => f === format).length;

describe('format statistics', () => {
  it('normalises views by time of day', () => {
    const stats = formatStats([
      post('dilemma', 100), post('dilemma', 300), post('question', 200), post('question', 200),
      post('story', 50, '2026-11-10T19:00:00Z'),
    ]);
    const by = (format: string) => stats.find(s => s.format === format)!;
    expect(stats).toHaveLength(6);
    expect(by('dilemma').score).toBe(1);
    expect(by('question').score).toBe(1);
    expect(by('story').score).toBe(1);
    expect(by('dilemma').medianViews).toBe(200);
    expect(by('product')).toMatchObject({ posts: 0, medianViews: null, medianReplies: null, score: null });
  });
});

describe('adjustedSequence', () => {
  it('leaves the mix alone until two formats are measured enough', () => {
    expect(adjustedSequence([{ format: 'dilemma', posts: 19, score: 2 }, { format: 'story', posts: 30, score: 0.5 }])).toEqual([...FORMAT_SEQUENCE]);
  });

  it('moves one slot from the weakest to the strongest format', () => {
    const result = adjustedSequence([{ format: 'dilemma', posts: 25, score: 0.6 }, { format: 'question', posts: 25, score: 1.5 }]);
    expect(result).toHaveLength(10);
    expect(count(result, 'dilemma')).toBe(1);
    expect(count(result, 'question')).toBe(3);
    expect(count(result, 'product')).toBe(1);
    expect(FORMAT_SEQUENCE.lastIndexOf('dilemma')).toBe(7);
    expect(result[7]).toBe('question');
  });

  it('never touches product and respects the slot bounds', () => {
    expect(adjustedSequence([{ format: 'product', posts: 40, score: 3 }, { format: 'dilemma', posts: 25, score: 0.5 }])).toEqual([...FORMAT_SEQUENCE]);
    const base: Format[] = ['question', 'question', 'question', 'question', 'dilemma', 'dilemma', 'story', 'product', 'opinion', 'useful'];
    expect(adjustedSequence([{ format: 'question', posts: ADJUST_MIN_POSTS, score: 1.5 }, { format: 'dilemma', posts: 25, score: 0.5 }], base)).toEqual(base);
  });

  it('needs a clear difference', () => {
    expect(adjustedSequence([{ format: 'dilemma', posts: 25, score: 0.7 }, { format: 'question', posts: 25, score: 1.1 }])).toEqual([...FORMAT_SEQUENCE]);
    expect(adjustedSequence([{ format: 'dilemma', posts: 25, score: 0.9 }, { format: 'question', posts: 25, score: 1.3 }])).toEqual([...FORMAT_SEQUENCE]);
  });
});

describe('measured examples', () => {
  it('picks the best measured posts as examples', () => {
    const posts = [
      ...Array.from({ length: 12 }, (_, i) => post('dilemma', i + 1)),
      ...Array.from({ length: 5 }, (_, i) => post('question', i + 1)),
      ...Array.from({ length: 12 }, (_, i) => post('product', i + 1)),
    ];
    const result = bestExamples(posts);
    expect(result.dilemma?.map(e => e.views)).toEqual([12, 11, 10]);
    expect(result.question).toBeUndefined();
    expect(result.product).toBeUndefined();
  });

  it('prefers measured examples outside the brief theme', () => {
    expect(examplesFor('dilemma', 'rescheduling', 2, { dilemma: [{ text: 'a', theme: 'rescheduling' }, { text: 'b', theme: 'lateness' }, { text: 'c', theme: null }] })).toEqual(['b', 'c']);
    expect(examplesFor('dilemma', 'rescheduling', 2, { dilemma: [{ text: 'a', theme: 'rescheduling' }, { text: 'b', theme: 'lateness' }] })).toEqual(examplesFor('dilemma', 'rescheduling'));
    expect(SEED_EXAMPLES.dilemma.length).toBeGreaterThan(0);
  });
});
