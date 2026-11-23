import { describe, expect, it } from 'vitest';
import { FORMAT_RULES } from '../shared/formats';
import { OPENINGS_BY_FORMAT } from '../server/domain/briefs';
import { SEED_EXAMPLES, examplesFor } from '../server/domain/examples';
import { retellsNarrator } from '../server/domain/patterns';

describe('stories without a narrator', () => {
  it('never asks for a retold story', () => {
    expect(FORMAT_RULES.story).not.toMatch(/услышан/u);
    expect(FORMAT_RULES.story).toContain('Без рассказчика');
    for (const openings of Object.values(OPENINGS_BY_FORMAT)) expect(openings).not.toContain('retold');
  });
  it('keeps narrator stories out of the examples', () => {
    for (const example of SEED_EXAMPLES.story) expect(retellsNarrator(example.text)).toBe(false);
    const measured = { story: [
      { text: 'Репетиторка розповіла: учень пропустив два заняття.', theme: 'payment-delay' },
      { text: '«Ми ж попереджали» пише мама за годину до уроку.', theme: 'missed-lesson-charge' },
      { text: '300 гривень за заняття, а учень утретє без домашнього.', theme: 'homework' },
    ] };
    expect(examplesFor('story', null, 2, measured)).toEqual([measured.story[1].text, measured.story[2].text]);
  });
});
