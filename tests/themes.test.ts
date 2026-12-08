import { describe, expect, it } from 'vitest';
import { THEMES, legacyThemeOf, themeByKey } from '../server/domain/themes';
import { SEED_EXAMPLES, examplesFor } from '../server/domain/examples';
import type { Format } from '../shared/formats';

describe('theme matrix', () => {
  it('has unique theme keys and unique angle keys within a theme', () => {
    expect(new Set(THEMES.map(t => t.key)).size).toBe(THEMES.length);
    for (const theme of THEMES) {
      expect(new Set(theme.angles.map(a => a.key)).size, theme.key).toBe(theme.angles.length);
      expect(theme.angles.length, theme.key).toBeGreaterThanOrEqual(3);
    }
  });

  it('covers every format', () => {
    const count = (format: Format) => THEMES.filter(t => t.formats.includes(format)).length;
    for (const format of ['dilemma', 'question', 'story', 'opinion'] as const) expect(count(format), format).toBeGreaterThanOrEqual(20);
    expect(count('useful')).toBeGreaterThanOrEqual(15);
    expect(count('product')).toBeGreaterThanOrEqual(8);
  });

  it('keeps seeds clean', () => {
    for (const theme of THEMES) {
      expect(theme.key).toMatch(/^[a-z0-9-]+$/);
      for (const text of [theme.seed, ...theme.angles.map(a => a.seed)]) {
        expect(text).not.toMatch(/[‒-―]/u);
        expect(text).not.toMatch(/\s-\s/u);
        expect(text).not.toMatch(/[ыэъё]/iu);
      }
      for (const angle of theme.angles) expect(angle.key).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it('recognises legacy posts', () => {
    expect(legacyThemeOf('Репетиторка розповіла: мама попросила не списувати два заняття.')).toBe('missed-lesson-charge');
    expect(legacyThemeOf('Хто відповідає на нову заявку ввечері?')).toBe('new-leads');
    expect(legacyThemeOf('Яка книжка вам сподобалась?')).toBeNull();
  });

  it('examples never cite unknown themes', () => {
    for (const list of Object.values(SEED_EXAMPLES)) for (const example of list) {
      if (example.theme !== null) expect(themeByKey(example.theme), example.theme).toBeDefined();
    }
    const own = SEED_EXAMPLES.dilemma.find(e => e.theme === 'lateness'); expect(own).toBeDefined(); expect(examplesFor('dilemma', 'lateness')).not.toContain(own!.text);
  });

  it('has the themes outside money and conflict', () => {
    for (const key of ['first-five-minutes', 'explaining-again', 'silent-student', 'lesson-notes', 'back-to-back', 'small-wins', 'tools-that-stuck', 'time-off', 'lesson-space', 'student-feedback', 'new-teacher-first-week', 'owner-still-teaches']) {
      expect(themeByKey(key), key).toBeDefined();
      expect(themeByKey(key)!.angles, key).toHaveLength(4);
    }
  });
});
