import { describe, expect, it } from 'vitest';
import { FORMATS } from '../shared/formats';
import { HOOKS, HOOKS_BY_FORMAT, HOOK_SURFACE, HOOK_RULES, EMOJI_RULES, QUIET_EMOJI_RULES, emojiRule, SHAPES_BY_FORMAT, shapesFor, bandsFor, bandRange } from '../server/domain/devices';
import { EXPRESSIVE_LAYOUT, QUIET_LAYOUT } from '../server/domain/thread-layout';

describe('devices', () => {
  it('every format has at least four ordinary shapes with unique keys', () => {
    for (const format of FORMATS) {
      const shapes = SHAPES_BY_FORMAT[format];
      expect(shapes.filter(s => !s.founder).length, format).toBeGreaterThanOrEqual(4);
      expect(new Set(shapes.map(s => s.key)).size, format).toBe(shapes.length);
      for (const shape of shapes) expect(shape.endings.length, `${format}/${shape.key}`).toBeGreaterThanOrEqual(1);
    }
  });

  it('product has founder shapes that never invite', () => {
    const founder = shapesFor('product', true);
    expect(founder.length).toBeGreaterThanOrEqual(3);
    for (const shape of founder) {
      expect(shape.founder).toBe(true);
      expect(shape.rule).toContain('No invitation to try');
    }
    expect(shapesFor('product', false).some(s => s.founder)).toBe(false);
    expect(shapesFor('story', true)).toEqual(shapesFor('story', false));
  });

  it('hooks never produce a retold opening and cover every format', () => {
    for (const format of FORMATS) {
      if (format === 'product') expect(HOOKS_BY_FORMAT.product).toEqual(['question']);
      else expect(HOOKS_BY_FORMAT[format].length, format).toBeGreaterThanOrEqual(4);
      for (const hook of HOOKS_BY_FORMAT[format]) expect(HOOKS).toContain(hook);
    }
    for (const surface of Object.values(HOOK_SURFACE)) expect(surface).not.toBe('retold');
  });

  it('opens product shapes after a question and ends them with a statement', () => {
    const ordinary = SHAPES_BY_FORMAT.product.filter(s => !s.founder);
    expect(ordinary.length).toBeGreaterThanOrEqual(4);
    for (const shape of ordinary) {
      expect(shape.endings, shape.key).toEqual(['statement']);
      expect(shape.rule.startsWith('After the opening question'), shape.key).toBe(true);
    }
  });

  it('rules contain no dashes', () => {
    const dash = /[‒-―]|\s-\s/u;
    for (const rule of Object.values(HOOK_RULES)) expect(rule).not.toMatch(dash);
    for (const rule of Object.values(EMOJI_RULES)) expect(rule).not.toMatch(dash);
    for (const format of FORMATS) for (const shape of SHAPES_BY_FORMAT[format]) expect(shape.rule, `${format}/${shape.key}`).not.toMatch(dash);
  });

  it('bands split the limits without gaps', () => {
    const limits = { min: 60, max: 220 }, bands = bandsFor('threads');
    const [short, medium, long] = bands.map(b => bandRange(limits, b, bands));
    expect(short.min).toBe(60);
    expect(long.max).toBe(220);
    expect(short.max).toBe(medium.min);
    expect(medium.max).toBe(long.min);
    expect(bandsFor('x')).toEqual(['short', 'long']);
    expect(bandRange(limits, 'medium', bandsFor('x'))).toEqual({ min: 60, max: 220 });
  });

  it('the quiet emoji rules name the white heart and nothing else', () => {
    const dash = /[‒-―]|\s-\s/u;
    expect(emojiRule(QUIET_LAYOUT, 'end')).toContain('🤍');
    expect(emojiRule(QUIET_LAYOUT, 'none')).toBe('No emoji in this post.');
    expect(emojiRule(QUIET_LAYOUT, 'inside')).toBe('No emoji in this post.');
    for (const rule of Object.values(QUIET_EMOJI_RULES)) expect(rule).not.toMatch(dash);
  });

  it('the expressive emoji rules are unchanged', () => {
    expect(emojiRule(EXPRESSIVE_LAYOUT, 'inside')).toBe(EMOJI_RULES.inside);
    expect(emojiRule(EXPRESSIVE_LAYOUT, 'end')).toBe(EMOJI_RULES.end);
  });
});
