import { describe, expect, it } from 'vitest';
import { THEMES } from '../server/domain/themes';
import { topicFor, isValidTopic, postFields, TOPIC_BY_AUDIENCE } from '../server/domain/topics';

describe('topicFor', () => {
  it('follows the theme audience', () => {
    for (const audience of ['tutor', 'school', 'both'] as const) {
      const theme = THEMES.find(t => t.audience === audience)!;
      expect(theme, audience).toBeDefined();
      expect(topicFor({ format: 'dilemma', theme: theme.key })).toBe(TOPIC_BY_AUDIENCE[audience]);
    }
  });
  it('sends product notes and unknown themes to school owners', () => {
    const tutor = THEMES.find(t => t.audience === 'tutor')!;
    expect(topicFor({ format: 'product', theme: tutor.key })).toBe('Власники Шкіл');
    expect(topicFor({ format: 'dilemma', theme: 'no-such-theme' })).toBe('Власники Шкіл');
    expect(topicFor({})).toBe('Власники Шкіл');
  });
});

describe('isValidTopic and postFields', () => {
  it('accepts the configured topics and rejects what Threads refuses', () => {
    for (const topic of [...Object.values(TOPIC_BY_AUDIENCE), 'Власники Шкіл']) expect(isValidTopic(topic), topic).toBe(true);
    for (const bad of ['', 'a.b', 'a&b', 'x'.repeat(51)]) expect(isValidTopic(bad), bad).toBe(false);
  });
  it('adds topic_tag next to the text', () => {
    expect(postFields({ text: 'Текст', format: 'product', theme: null })).toEqual({ text: 'Текст', topic_tag: 'Власники Шкіл' });
  });
});
