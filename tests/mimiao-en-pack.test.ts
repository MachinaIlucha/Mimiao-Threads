import { describe, it, expect } from 'vitest';
import { packFor } from '../server/packs/index';
import { FORMATS } from '../shared/formats';
import { isEnglishText } from '../server/packs/lang/en';
import { PRIMARY, accountRunnable } from '../server/account';
import { registerSupported } from '../server/supported';

const p = () => packFor('mimiao-en');

describe('mimiao-en pack', () => {
  it('the pack satisfies the contract', () => {
    expect(p().themes).toHaveLength(39);
    expect(new Set(p().themes.map(t => t.key)).size).toBe(39);
    for (const t of p().themes) {
      expect(t.angles).toHaveLength(4);
      expect(new Set(t.angles.map(a => a.key)).size).toBe(4);
      expect(isEnglishText(t.seed)).toBe(true);
      for (const a of t.angles) expect(isEnglishText(a.seed)).toBe(true);
      expect(p().themeByKey(t.key)).toBe(t);
    }
    for (const f of FORMATS) expect(p().themes.some(t => t.formats.includes(f))).toBe(true);
    expect(p().themes.filter(t => t.formats.includes('product')).length).toBeGreaterThanOrEqual(16);
    expect(p().themeByKey('founder-story')?.formats).toEqual(['product', 'opinion']);
    for (const rule of Object.values(p().formatRules)) expect(rule).not.toMatch(/[‒-―]|\s-\s/u);
  });
  it('product and language rules', () => {
    expect(p().mentionsProduct('Mimiao helps')).toBe(true);
    expect(p().mentionsProduct('my crm')).toBe(true);
    expect(p().mentionsProduct('Zibao')).toBe(false);
    expect(p().isProductCta('Free trial, link in bio', 'life')).toBe(true);
    expect(p().isProductCta('Try a 24-hour rule', 'life')).toBe(false);
    expect(p().languageErrors('Hello там')).not.toHaveLength(0);
    expect(p().commentErrors('Mimiao fixes this').join(' ')).toMatch(/Mimiao|продукт|реклам/i);
  });
  it('instructions name the platform, account and language', () => {
    const i = p().instructions;
    const w = i.writer('mimiao_crm', 'x');
    expect(w).toContain('X (Twitter) post for @mimiao_crm');
    expect(w).toContain('in English');
    expect(w).toContain('No links');
    expect(i.review('x')).toContain('natural English');
    for (const s of [w, i.layout('x'), i.variant(280, 'x'), i.reply('x'), i.threadReply('mimiao_crm', 'x')]) expect(s).not.toContain('hryvnias');
  });
  it('settings start paused with Mimiao facts in English', () => {
    const s = p().settingsDefaults();
    expect(s.paused).toBe(true);
    expect(s.knowledge).toContain('mimiao.online');
    expect(s.knowledge).toContain('14 days');
    expect(s.researchEnabled).toBe(false);
  });
  it('writes mostly about the product with a rare founder post', () => {
    const seq = p().formatSequence;
    expect(seq).toHaveLength(10);
    expect(seq.filter(f => f === 'product')).toHaveLength(4);
    const k = p().settingsDefaults().knowledge;
    for (const s of ['Ukrainian developer', 'monthly', 'online payment', 'mimiao.online']) expect(k).toContain(s);
    expect(k.length).toBeLessThanOrEqual(2000);
    expect(k).toContain('inquiries');
    const w = p().instructions.writer('mimiao_crm', 'x');
    expect(w).toContain('founder-story');
    expect(w).toContain('Ukrainian developer');
  });
  it('X and mimiao-en are supported', () => {
    registerSupported();
    expect(accountRunnable({ ...PRIMARY, key: 'mimiao-x', platform: 'x', pack: 'mimiao-en', schema: 'acct_mimiao_x', lockSlot: 1 })).toBe(true);
    expect(accountRunnable({ ...PRIMARY, key: 'zibao-x', platform: 'x', pack: 'zibao-en', schema: 'acct_zibao_x', lockSlot: 3 })).toBe(true);
  });
});
