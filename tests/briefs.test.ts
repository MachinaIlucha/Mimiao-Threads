import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { buildBriefs, withNextAngle, type Brief, type ThemeUse } from '../server/domain/briefs';
import { orderFormats } from '../server/domain/post-formats';
import { THEMES, themeByKey } from '../server/domain/themes';
import { formatMix } from '../shared/formats';

const day = '2026-11-20';

describe('buildBriefs', () => {
  it('is deterministic', () => {
    const formats = orderFormats(formatMix(10), day);
    expect(buildBriefs({ day, formats, usage: [] })).toEqual(buildBriefs({ day, formats, usage: [] }));
  });

  it('returns nothing for an empty day', () => {
    expect(buildBriefs({ day, formats: [], usage: [] })).toEqual([]);
  });

  it('never repeats a theme within a day', () => {
    const formats = orderFormats(formatMix(10), day);
    const briefs = buildBriefs({ day, formats, usage: [] });
    expect(new Set(briefs.map(b => b.theme)).size).toBe(10);
    briefs.forEach((brief, i) => {
      const theme = themeByKey(brief.theme);
      expect(theme).toBeDefined();
      expect(theme!.angles.some(a => a.key === brief.angle)).toBe(true);
      expect(brief.format).toBe(formats[i]);
      expect(brief.index).toBe(i);
    });
  });

  it('prefers themes and angles not used recently', () => {
    const dilemma = THEMES.filter(t => t.formats.includes('dilemma'));
    const x = dilemma[0];
    const usage: ThemeUse[] = dilemma.filter(t => t.key !== x.key).map(t => ({ theme: t.key, angle: null, at: '2026-11-01T10:00:00Z' }));
    expect(buildBriefs({ day, formats: ['dilemma'], usage })[0].theme).toBe(x.key);

    const missed = themeByKey('missed-lesson-charge')!;
    expect(missed.angles).toHaveLength(4);
    const unused = missed.angles[3];
    const angleUsage: ThemeUse[] = [
      ...missed.angles.slice(0, 3).map(a => ({ theme: missed.key, angle: a.key, at: '2026-11-10 09:00:00+00' })),
      ...dilemma.filter(t => t.key !== missed.key).map(t => ({ theme: t.key, angle: null, at: '2026-11-15T10:00:00Z' })),
    ];
    const brief = buildBriefs({ day, formats: ['dilemma'], usage: angleUsage })[0];
    expect(brief.theme).toBe('missed-lesson-charge');
    expect(brief.angle).toBe(unused.key);
  });

  it('keeps opening and ending caps over a full day', () => {
    const usage: ThemeUse[] = [];
    const themeDays = new Map<string, number[]>();
    for (let i = 0; i < 30; i++) {
      const date = DateTime.fromISO('2026-11-20').plus({ days: i }).toISODate()!;
      const briefs = buildBriefs({ day: date, formats: orderFormats(formatMix(10), date), usage });
      const count = <K extends string>(values: K[], key: K) => values.filter(v => v === key).length;
      const openings = briefs.map(b => b.opening), endings = briefs.map(b => b.ending);
      expect(count(openings, 'retold')).toBe(0);
      expect(count(endings, 'agree')).toBeLessThanOrEqual(1);
      expect(count(endings, 'binary')).toBeLessThanOrEqual(4);
      for (const o of new Set(openings)) expect(count(openings, o)).toBeLessThanOrEqual(4);
      briefs.forEach((b, j) => {
        expect(b.avoidOpenings).toContain('retold');
        if (j > 0) expect(b.opening).not.toBe(briefs[j - 1].opening);
        expect(b.avoidOpenings).not.toContain(b.opening);
        expect(b.avoidEndings).not.toContain(b.ending);
        usage.push({ theme: b.theme, angle: b.angle, at: `${date}T12:00:00Z` });
        themeDays.set(b.theme, [...(themeDays.get(b.theme) ?? []), i]);
      });
    }
    for (const [theme, days] of themeDays) {
      for (let k = 1; k < days.length; k++) expect(days[k] - days[k - 1], theme).toBeGreaterThanOrEqual(5);
    }
  });

  it('counts posts already on the day', () => {
    const dayPosts = Array.from({ length: 4 }, () => ({ text: 'Репетитори, ситуація. Ви б погодились чи відмовили?' }));
    const briefs = buildBriefs({ day, formats: ['story', 'story', 'opinion'], usage: [], dayPosts });
    for (const brief of briefs) expect(brief.avoidEndings).toContain('binary');
    expect(briefs[0].avoidOpenings).toContain('address');
  });

  it('gives product briefs the evidence ids in order', () => {
    const briefs = buildBriefs({ day, formats: ['product', 'dilemma', 'product'], usage: [], evidenceIds: ['e1'] });
    expect(briefs.map(b => b.evidenceId)).toEqual(['e1', null, null]);
  });
});

describe('withNextAngle', () => {
  it('picks another angle for a retry', () => {
    const b: Brief = buildBriefs({ day, formats: ['story'], usage: [] })[0];
    const next = withNextAngle(b, [], day, [{ theme: b.theme, angle: b.angle }]);
    expect(next.theme).toBe(b.theme);
    expect(next.angle).not.toBe(b.angle);
    expect({ ...next, angle: b.angle }).toEqual(b);

    const all = themeByKey(b.theme)!.angles.map(a => ({ theme: b.theme, angle: a.key }));
    const other = withNextAngle(b, [], day, all);
    expect(other.theme).not.toBe(b.theme);
    expect(themeByKey(other.theme)!.formats).toContain('story');
    expect(other.opening).toBe(b.opening);
    expect(other.ending).toBe(b.ending);
    expect(other.index).toBe(b.index);
    expect(other.evidenceId).toBe(b.evidenceId);
  });
});
