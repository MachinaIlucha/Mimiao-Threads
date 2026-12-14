import { describe, expect, it } from 'vitest';
import { PRIMARY, runWithAccount } from '../server/account';
import { pack, packFor } from '../server/packs/index';
import { WRITER_INSTRUCTION, REVIEW_INSTRUCTION } from '../server/services/post-writer';
import { shortenInstruction } from '../server/packs/craft-text';
import { LAYOUT_INSTRUCTION } from '../server/services/post-layout';
import { THREAD_REPLY_INSTRUCTION } from '../server/services/discussions';
import { initialSettings } from '../server/migrate';
import { defaults } from '../server/defaults';
import { EXPRESSIVE_LAYOUT, QUIET_LAYOUT, QUIET_EMOJI_MESSAGE } from '../server/domain/thread-layout';

describe('content packs', () => {
  it('the primary account uses the mimiao-uk pack', () => {
    expect(pack().key).toBe('mimiao-uk');
  });
  it('mimiao-uk returns the historic instructions', () => {
    const i = pack().instructions;
    expect(i.writer('mimiao.crm', 'threads')).toBe(WRITER_INSTRUCTION);
    expect(i.review('threads')).toBe(REVIEW_INSTRUCTION);
    expect(i.layout('threads')).toBe(LAYOUT_INSTRUCTION);
    expect(i.threadReply('mimiao.crm', 'threads')).toBe(THREAD_REPLY_INSTRUCTION);
    expect(i.variant(500, 'threads')).toContain('Max 500 characters.');
  });
  it('an unknown pack is refused', () => {
    expect(() => runWithAccount({ ...PRIMARY, key: 'x-test', pack: 'nope', schema: 'acct_x_test', lockSlot: 9 }, () => pack())).toThrow('Unknown content pack: nope');
  });
  it('mimiao-uk keeps the Ukrainian language rules', () => {
    expect(pack().languageErrors('ы')).toEqual(['Проверьте украинский язык']);
    expect(pack().isTargetLanguage('Привіт, як справи')).toBe(true);
    expect(pack().isTargetLanguage('Hello')).toBe(false);
  });
  it('new account settings come from the pack and start paused', () => {
    const s = initialSettings({ ...PRIMARY, key: 'zibao-threads', pack: 'mimiao-uk', schema: 'acct_zibao_threads', lockSlot: 2 });
    expect(s.paused).toBe(true);
    expect(s.knowledge).toBe(defaults.knowledge);
  });
  it.each(['mimiao-uk', 'mimiao-en', 'zibao-en', 'zibao-uk'])('%s prompts name the brief shape and keep the review rules', key => {
    const p = packFor(key);
    const writer = p.instructions.writer('acct', 'threads');
    expect(writer).toContain('brief.shape');
    expect(writer).toContain('brief.neverStartWith');
    expect(writer).not.toContain('Make the situation concrete');
    expect(p.instructions.review('threads')).toContain('Practical advice in a useful post is not weak');
    for (const hint of Object.values(p.audienceHints)) expect(hint).not.toContain('обращение');
  });

  it('shortenInstruction names the X counting only for X', () => {
    expect(shortenInstruction('x')).toContain('each Chinese character and each emoji counts 2');
    expect(shortenInstruction('threads')).not.toContain('Chinese character and each emoji');
    expect(shortenInstruction('threads')).toContain('counting spaces and line breaks');
  });

  it('the Mimiao packs use the quiet layout and Zibao keeps the expressive one', () => {
    expect(packFor('mimiao-uk').layout).toEqual(QUIET_LAYOUT);
    expect(packFor('mimiao-en').layout).toEqual(QUIET_LAYOUT);
    expect(packFor('zibao-en').layout).toEqual(EXPRESSIVE_LAYOUT);
    expect(packFor('zibao-uk').layout).toEqual(EXPRESSIVE_LAYOUT);
  });
  it('the Mimiao writers ask for no emoji or one white heart; Zibao still asks for one or two', () => {
    for (const key of ['mimiao-uk', 'mimiao-en']) {
      const { instructions } = packFor(key);
      expect(instructions.writer('acct', 'threads'), key).toContain('a single 🤍 as the very last character');
      expect(instructions.writer('acct', 'threads'), key).not.toContain('one or two fitting emoji');
      expect(instructions.review('threads'), key).toContain('breaks the voice');
    }
    for (const key of ['zibao-en', 'zibao-uk']) expect(packFor(key).instructions.writer('acct', 'threads'), key).toContain('one or two fitting emoji');
  });
  it('the English Mimiao pack checks the quiet emoji rule', () => {
    expect(packFor('mimiao-en').postTextErrors('A quiet thought 🙂')).toContain(QUIET_EMOJI_MESSAGE);
    expect(packFor('mimiao-en').postTextErrors('A quiet thought 🤍')).toEqual([]);
    expect(packFor('zibao-en').postTextErrors('A thought 🙂')).toEqual([]);
  });
});
