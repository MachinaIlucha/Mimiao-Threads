import { describe, it, expect } from 'vitest';
import { packFor } from '../server/packs/index';
import { FORMATS } from '../shared/formats';
import { isEnglishText } from '../server/packs/lang/en';
import { isUkrainianText } from '../server/packs/lang/uk';

const keys = ['zibao-en', 'zibao-uk'] as const;

describe('Zibao packs', () => {
  it('both Zibao packs satisfy the pack contract', () => {
    for (const key of keys) {
      const p = packFor(key);
      expect(p.themes).toHaveLength(31);
      expect(new Set(p.themes.map(t => t.key)).size).toBe(31);
      for (const t of p.themes) {
        expect(t.angles).toHaveLength(4);
        expect(new Set(t.angles.map(a => a.key)).size).toBe(4);
        expect(t.seed.trim()).not.toBe('');
        for (const a of t.angles) expect(a.seed.trim()).not.toBe('');
        expect(p.themeByKey(t.key)).toBe(t);
      }
      for (const f of FORMATS) expect(p.themes.some(t => t.formats.includes(f))).toBe(true);
      expect(p.themes.filter(t => t.formats.includes('product')).length).toBeGreaterThanOrEqual(8);
      for (const rule of Object.values(p.formatRules)) expect(rule).not.toMatch(/[‒-―]|\s-\s/u);
    }
  });
  it('English themes are English and Ukrainian themes are Ukrainian', () => {
    for (const t of packFor('zibao-en').themes) for (const s of [t.seed, ...t.angles.map(a => a.seed)]) expect(isEnglishText(s), s).toBe(true);
    for (const t of packFor('zibao-uk').themes) for (const s of [t.seed, ...t.angles.map(a => a.seed)]) expect(isUkrainianText(s), s).toBe(true);
  });
  it('English language rules', () => {
    const p = packFor('zibao-en');
    expect(p.languageErrors('Hello там')).not.toEqual([]);
    expect(p.languageErrors('HSK 3-4 is fine: 字 (zì)')).toEqual([]);
    expect(p.postTextErrors('HSK 3-4 is fine 🙂')).toEqual([]);
    expect(p.postTextErrors('A dash — here')).toContain('Стиль: перепишите текст без тире.');
  });
  it('Ukrainian Zibao rules', () => {
    const p = packFor('zibao-uk');
    expect(p.languageErrors('ы')).not.toEqual([]);
    // Like Mimiao, Ukrainian is recognised by і, ї, є or ґ.
    expect(p.isTargetLanguage('Вчу китайську щодня і пишу ієрогліфи')).toBe(true);
  });
  it('product detection', () => {
    const p = packFor('zibao-en');
    expect(p.mentionsProduct('Try Zibao')).toBe(true);
    expect(p.mentionsProduct('字宝')).toBe(true);
    expect(p.mentionsProduct('Mimiao')).toBe(false);
    expect(p.isProductCta('Download it from zibao.app', 'life')).toBe(true);
    expect(p.isProductCta('Try writing it twice', 'life')).toBe(false);
  });
  it('English patterns', () => {
    const p = packFor('zibao-en');
    expect(p.openingOf('Chinese learners, do you write by hand?')).toBe('address');
    expect(p.openingOf('"Ni hao" was all I could say.')).toBe('quote');
    expect(p.openingOf('3 months before the exam.')).toBe('number');
    expect(p.endingOf('Do you start with pinyin or characters?')).toBe('binary');
    expect(p.endingOf('Agree?')).toBe('agree');
    expect(p.endingOf('What helped you most?')).toBe('question');
    expect(p.retellsNarrator('A student told me she forgot every tone.')).toBe(true);
  });
  it('comment checks', () => {
    const en = packFor('zibao-en');
    expect(en.commentErrors('Nice point about tones 🙂')).toEqual([]);
    expect(en.commentErrors('DM me for tips')).toContain('Комментарий: без приглашений в личные сообщения.');
    expect(en.commentErrors('Zibao helps here')).toContain('Комментарий: без упоминания продукта.');
    expect(en.commentErrors('Привіт')).toContain('Комментарий: пишите по-английски.');
    expect(packFor('zibao-uk').commentErrors('Цікава думка про тони 🙂')).toEqual([]);
  });
  it('instructions name the account and the language', () => {
    const en = packFor('zibao-en').instructions.writer('zibao.app', 'threads');
    const uk = packFor('zibao-uk').instructions.writer('zibao.app', 'threads');
    expect(en).toContain('@zibao.app'); expect(en).toContain('in English');
    expect(uk).toContain('in Ukrainian');
    expect(en).not.toContain('Mimiao'); expect(uk).not.toContain('Mimiao');
  });
  it('the writer names the platform', () => {
    expect(packFor('zibao-en').instructions.writer('zibao_app', 'x')).toContain('X (Twitter) post for @zibao_app');
  });
  it('settings start paused with Zibao facts', () => {
    for (const key of keys) {
      const s = packFor(key).settingsDefaults();
      expect(s.paused).toBe(true);
      expect(s.knowledge).toContain('zibao.app');
      expect(s.researchEnabled).toBe(false);
      expect([...s.knowledge].length).toBeLessThanOrEqual(1500);
    }
  });
});
