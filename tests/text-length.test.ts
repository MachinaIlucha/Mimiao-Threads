import { describe, expect, it } from 'vitest';
import { PRIMARY, runWithAccount } from '../server/account';
import { checkText } from '../server/domain/editorial';
import { defaults } from '../server/defaults';
import { FORMAT_LIMITS, X_FORMAT_LIMITS } from '../shared/formats';
import { formatLimitsFor, postLengthErrors, xLength } from '../shared/text-length';

const X_ACCOUNT = { ...PRIMARY, key: 'zibao-x', platform: 'x' as const, handle: 'Zibao_App', pack: 'zibao-en', schema: 'acct_zibao_x', browserProfile: 'zibao', lockSlot: 3 };

describe('text length', () => {
  it('weights X characters', () => {
    expect(xLength('hello')).toBe(5);
    expect(xLength('字')).toBe(2);
    expect(xLength('mǎi')).toBe(3);
    expect(xLength('Привіт')).toBe(6);
    expect(xLength('🙂')).toBe(2);
    expect(xLength('👍🏽')).toBe(2);
    expect(xLength('see https://zibao.app now')).toBe(31);
  });
  it('reports platform length problems', () => {
    expect(postLengthErrors('x', 'a'.repeat(281))).toContain('Больше 280 знаков для X');
    expect(postLengthErrors('x', 'a'.repeat(280))).toEqual([]);
    expect(postLengthErrors('x', 'read www.example.com')).toContain('В постах X не используются ссылки');
    expect(postLengthErrors('threads', 'a'.repeat(501))).toEqual(['Больше 500 символов']);
  });
  it('picks the format limits of the platform', () => {
    expect(formatLimitsFor('x')).toBe(X_FORMAT_LIMITS);
    expect(formatLimitsFor('threads')).toBe(FORMAT_LIMITS);
  });
  it('checkText applies the platform length rule', () => {
    runWithAccount(X_ACCOUNT, () => expect(checkText('a'.repeat(300), defaults)).toContain('Больше 280 знаков для X'));
    expect(checkText('a'.repeat(501), defaults)).toContain('Больше 500 символов');
  });
});

describe('writer length rule', () => {
  it('tells the X writer that Chinese characters and emoji count two', async () => {
    const { packFor } = await import('../server/packs/index');
    const { registerSupported } = await import('../server/supported');
    registerSupported();
    for (const key of ['zibao-en', 'zibao-uk', 'mimiao-en']) {
      expect(packFor(key).instructions.writer('acct', 'x')).toContain('each Chinese character and each emoji counts 2');
      expect(packFor(key).instructions.writer('acct', 'threads')).toContain('characters, counting spaces and line breaks.');
    }
  });
});
