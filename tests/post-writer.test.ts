import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DateTime } from 'luxon';
import { PgDialect } from 'drizzle-orm/pg-core';

vi.mock('../server/providers/deepseek.js', () => ({ generate: vi.fn() }));
vi.mock('../server/db.js', async () => ({ sql: (await import('drizzle-orm')).sql, rows: vi.fn(async () => []), one: vi.fn() }));

import { generate } from '../server/providers/deepseek.js';
import { rows } from '../server/db.js';
import { defaults } from '../server/defaults.js';
import { AppError, ProviderError } from '../server/errors.js';
import { buildBriefs, OPENINGS_BY_FORMAT, ENDINGS_BY_FORMAT, type Brief } from '../server/domain/briefs';
import { orderFormats } from '../server/domain/post-formats';
import { openingOf, endingOf } from '../server/domain/patterns';
import { HOOK_RULES, shapeOf, QUIET_EMOJI_RULES } from '../server/domain/devices';
import { QUIET_EMOJI_MESSAGE } from '../server/domain/thread-layout';
import { pack } from '../server/packs/index';
import { formatLimitsFor } from '../shared/text-length';
import { FORMATS, formatMix } from '../shared/formats';
import {
  dayPostsFor, invitationAllowed, kyivDayOf, loadWriterData, themeUsage, toCandidate, variantErrors, writeBriefs, writerInput, recentSurface, onlyTooLong, lengthTarget, tidyVariant,
  type EvidenceRecord, type HistoryPost, type WriterContext, type WrittenPost,
} from '../server/services/post-writer';
import { briefSpec, textFor } from './helpers/brief-text';

const day = '2026-11-20';
const gen = vi.mocked(generate);
const spec = (b: Brief) => ({ format: b.format, hook: b.hook, opening: b.opening, ending: b.ending });
const calls = (kind: string) => gen.mock.calls.filter(call => call[0] === kind);
const input = (call: unknown[]): any => call[2];

function defaultWriter(inp: any, call: number) {
  return { variants: [{ text: textFor(briefSpec(inp), call, 'A') }, { text: textFor(briefSpec(inp), call, 'B') }], topic: 'Тема', reason: 'Причина' };
}
function defaultReview(inp: any, pick: (index: number) => 'A' | 'B' = () => 'A', mark: (index: number) => { blocking?: { variant: 'A' | 'B'; issue: string }[]; weak?: boolean } = () => ({})) {
  return { items: inp.items.map((item: any) => ({ index: item.index, pick: pick(item.index), blocking: mark(item.index).blocking ?? [], weak: mark(item.index).weak ?? false, note: 'ok' })) };
}
function mockGenerate(handlers: { writer?: (inp: any, call: number) => unknown; review?: (inp: any, call: number) => unknown; shorten?: (inp: any, call: number) => unknown } = {}) {
  let writerCalls = 0, reviewCalls = 0, shortenCalls = 0;
  gen.mockReset();
  gen.mockImplementation((async (kind: string, _instruction: string, inp: any) => {
    if (kind === 'post-writer') { const call = writerCalls++; return handlers.writer ? handlers.writer(inp, call) : defaultWriter(inp, call); }
    if (kind === 'post-shorten') { if (!handlers.shorten) throw new Error('unexpected post-shorten call'); return handlers.shorten(inp, shortenCalls++); }
    const call = reviewCalls++;
    return handlers.review ? handlers.review(inp, call) : defaultReview(inp);
  }) as never);
}
/** A valid text made too long by extra filler sentences in the paragraph before the ending (paragraphs stay within 220 characters). */
function overlong(text: string, max: number): string {
  const paragraphs = text.split('\n\n'), at = paragraphs.length - 2;
  const fillers = ['Годинник у вітальні відставав на десять хвилин.', 'Кошик із яблуками стояв просто біля дверей.', 'Над містом висів густий туман з самого ранку.', 'Лампа над столом блимала через стару проводку.'];
  for (const filler of fillers) {
    if ([...paragraphs.join('\n\n')].length > max) break;
    const next = at === 0 ? paragraphs[at].replace(/ (\S+)$/, ` ${filler} $1`) : `${paragraphs[at]} ${filler}`;
    if ([...next].length > 220) break;
    paragraphs[at] = next;
  }
  return paragraphs.join('\n\n');
}
function dilemmaBrief(): Brief { return buildBriefs({ day, formats: ['dilemma'], usage: [] })[0]; }
function context(over: Partial<WriterContext> = {}): WriterContext {
  return { day, settings: defaults, history: [], evidence: [], deadline: Date.now() + 60_000, ...over };
}
function defaultBriefs(): Brief[] { return buildBriefs({ day, formats: ['dilemma', 'question', 'story'], usage: [] }); }
function historyPost(over: Partial<HistoryPost> = {}): HistoryPost {
  return { id: '1', text: 'Текст', theme: null, angle: null, format: null, status: 'published', at: '2026-11-19T10:00:00Z', ...over };
}

beforeEach(() => {
  vi.mocked(rows).mockClear();
  mockGenerate();
});

describe('post writer helpers', () => {
  it('checks that the text helper satisfies every brief pattern', () => {
    for (const format of FORMATS) for (const opening of OPENINGS_BY_FORMAT[format]) for (const ending of ENDINGS_BY_FORMAT[format]) {
      const brief: Brief = { index: 0, format, theme: 'x', angle: 'y', audience: 'both', hook: 'scene', shape: 'x', band: 'medium', emojiPlace: 'inside', opening, ending, avoidOpenings: [], avoidEndings: [], evidenceId: null };
      for (let n = 0; n < 10; n++) for (const variant of ['A', 'B'] as const) {
        const text = textFor({ format, hook: brief.hook, opening, ending }, n, variant);
        expect(variantErrors(text, brief, defaults, []), `${format}/${opening}/${ending}/${n}/${variant}`).toEqual([]);
        expect(openingOf(text)).toBe(opening);
        expect(endingOf(text)).toBe(ending);
      }
    }
  });
});

describe('writeBriefs', () => {
  it('writes each brief with its own call and keeps the reviewed pick', async () => {
    const briefs = defaultBriefs();
    mockGenerate({ review: inp => defaultReview(inp, index => (index === 1 ? 'B' : 'A')) });
    const result = await writeBriefs(briefs, context());
    expect(result.posts.map(p => p.brief.index)).toEqual([0, 1, 2]);
    expect(result.posts[1].text).toBe(textFor(spec(briefs[1]), 1, 'B'));
    expect(result.posts[1].alternative).toBe(textFor(spec(briefs[1]), 1, 'A'));
    expect(result.posts[0].text).toBe(textFor(spec(briefs[0]), 0, 'A'));
    expect(result.posts[0].alternative).toBe(textFor(spec(briefs[0]), 0, 'B'));
    expect(calls('post-writer')).toHaveLength(3);
    expect(calls('post-review')).toHaveLength(1);
  });

  it('drops a variant that fails a check and keeps the other', async () => {
    const briefs = defaultBriefs();
    mockGenerate({
      writer: (inp, call) => {
        const out = defaultWriter(inp, call);
        if (call === 0) {
          const [first, ...rest] = out.variants[0].text.split(' ');
          out.variants[0].text = `${first} — ${rest.join(' ')}`;
        }
        return out;
      },
    });
    const result = await writeBriefs(briefs, context());
    const item = input(calls('post-review')[0]).items.find((i: any) => i.index === 0);
    expect(item.variants.map((v: any) => v.id)).toEqual(['B']);
    expect(result.posts[0].text).toBe(textFor(spec(briefs[0]), 0, 'B'));
    expect(result.posts[0].alternative).toBe('');
  });

  it('rejects a variant with a banned ending', async () => {
    const [b0, ...others] = defaultBriefs();
    expect(b0.ending).not.toBe('statement');
    const brief0: Brief = { ...b0, avoidEndings: ['statement'] };
    const banned = textFor({ ...spec(b0), ending: 'statement' }, 0, 'A');
    expect(banned.endsWith('\n\nТак і домовились.')).toBe(true);
    expect(variantErrors(banned, brief0, defaults, []).some(e => e.includes('Концовка'))).toBe(true);
    mockGenerate({
      writer: (inp, call) => {
        const out = defaultWriter(inp, call);
        if (call === 0) out.variants[0].text = banned;
        return out;
      },
    });
    const result = await writeBriefs([brief0, ...others], context());
    const item = input(calls('post-review')[0]).items.find((i: any) => i.index === 0);
    expect(item.variants.map((v: any) => v.id)).toEqual(['B']);
    expect(result.posts[0].text).toBe(textFor(spec(b0), 0, 'B'));
  });

  it('keeps non-product posts free of Mimiao', async () => {
    const briefs = defaultBriefs();
    mockGenerate({
      writer: (inp, call) => {
        const out = defaultWriter(inp, call);
        if (call === 0) {
          const text = out.variants[0].text, end = `\n\n${text.split('\n\n').pop()}`;
          out.variants[0].text = `${text.slice(0, -end.length)} Mimiao допоможе.${end}`;
        }
        return out;
      },
    });
    await writeBriefs(briefs, context());
    const item = input(calls('post-review')[0]).items.find((i: any) => i.index === 0);
    expect(item.variants.map((v: any) => v.id)).toEqual(['B']);
  });

  it('retries a blocked brief once with another angle', async () => {
    const briefs = defaultBriefs();
    mockGenerate({
      review: (inp, call) => defaultReview(inp, () => 'A', index => (call === 0 && index === 0
        ? { blocking: [{ variant: 'A', issue: 'x' }, { variant: 'B', issue: 'y' }] } : {})),
    });
    const result = await writeBriefs(briefs, context());
    const writers = calls('post-writer');
    expect(writers).toHaveLength(4);
    const first = input(writers[0]).brief, retry = input(writers[3]).brief;
    expect(retry.angle !== first.angle || retry.theme !== first.theme).toBe(true);
    expect(calls('post-review')).toHaveLength(2);
    expect(result.posts).toHaveLength(3);
    expect(result.posts[0].brief.angle !== briefs[0].angle || result.posts[0].brief.theme !== briefs[0].theme).toBe(true);
  });

  it('reports a brief that stays blocked', async () => {
    mockGenerate({
      review: inp => defaultReview(inp, () => 'A', index => (index === 0
        ? { blocking: [{ variant: 'A', issue: 'x' }, { variant: 'B', issue: 'y' }] } : {})),
    });
    const result = await writeBriefs(defaultBriefs(), context());
    expect(result.posts).toHaveLength(2);
    expect(result.failures.some(f => f.startsWith('posts[0]'))).toBe(true);
  });

  it('keeps a weak post when the retry is also weak', async () => {
    const briefs = defaultBriefs();
    mockGenerate({ review: inp => defaultReview(inp, () => 'A', index => ({ weak: index === 0 })) });
    const result = await writeBriefs(briefs, context());
    expect(calls('post-writer')).toHaveLength(4);
    expect(result.posts[0].text).toBe(textFor(spec(briefs[0]), 0, 'A'));
  });

  it('takes a stronger retry over a weak first draft', async () => {
    const briefs = defaultBriefs();
    mockGenerate({ review: (inp, call) => defaultReview(inp, () => 'A', index => ({ weak: call === 0 && index === 0 })) });
    const result = await writeBriefs(briefs, context());
    expect(calls('post-writer')).toHaveLength(4);
    expect(result.posts[0].text).toBe(textFor(briefSpec(input(calls('post-writer')[3])), 3, 'A'));
    expect(result.posts[0].text).not.toBe(textFor(spec(briefs[0]), 0, 'A'));
  });

  it('stops after three provider failures in a row', async () => {
    const briefs = buildBriefs({ day, formats: orderFormats(formatMix(10), day), usage: [] });
    mockGenerate({ writer: () => { throw new ProviderError(500, 'deepseek.generate'); } });
    const result = await writeBriefs(briefs, context());
    expect(calls('post-writer')).toHaveLength(3);
    expect(calls('post-review')).toHaveLength(0);
    expect(result.posts).toEqual([]);
    expect(result.failures).toHaveLength(10);
  });

  it('starts nothing after the deadline', async () => {
    const briefs = defaultBriefs();
    const result = await writeBriefs(briefs, context({ deadline: Date.now() - 1 }));
    expect(gen).not.toHaveBeenCalled();
    expect(result.failures).toHaveLength(briefs.length);
    expect(result.posts).toEqual([]);
  });

  it('returns nothing when the editor is unavailable', async () => {
    mockGenerate({ review: () => { throw new ProviderError(500, 'deepseek.generate'); } });
    const result = await writeBriefs(defaultBriefs(), context());
    expect(result.posts).toEqual([]);
    expect(result.failures.some(f => f.includes('Редактор недоступен'))).toBe(true);
  });

  it('rethrows a missing DeepSeek key', async () => {
    mockGenerate({ writer: () => { throw new AppError(409, 'x', 'DEEPSEEK_MISSING'); } });
    await expect(writeBriefs(defaultBriefs(), context())).rejects.toMatchObject({ code: 'DEEPSEEK_MISSING' });
  });

  it('never runs more than three writers at once', async () => {
    const briefs = buildBriefs({ day, formats: orderFormats(formatMix(10), day), usage: [] });
    let inFlight = 0, max = 0;
    mockGenerate({
      writer: async (inp, call) => {
        inFlight++;
        max = Math.max(max, inFlight);
        await new Promise(resolve => setTimeout(resolve, 5));
        inFlight--;
        return defaultWriter(inp, call);
      },
    });
    await writeBriefs(briefs, context());
    expect(max).toBeLessThanOrEqual(3);
    expect(max).toBeGreaterThanOrEqual(2);
  });

  it('records evidence only for a usable product source', async () => {
    const briefs = buildBriefs({ day, formats: ['product'], usage: [], evidenceIds: ['e1'] });
    const record: EvidenceRecord = { id: 'e1', title: 'Нотатка', text: 'Підтверджений матеріал', url: 'https://example.com/a', kind: 'founder', hypothesis: 'accounting', confirmed: true, permission: false };
    const usable = await writeBriefs(briefs, context({ evidence: [record] }));
    expect(usable.posts).toHaveLength(1);
    expect(usable.posts[0]).toMatchObject({ evidenceId: 'e1', hypothesis: 'accounting', sourceUrls: ['https://example.com/a'] });
    expect(gen.mock.calls[0][4]).toEqual(['https://example.com/a']);
    expect(input(gen.mock.calls[0]).evidence).toEqual({ title: 'Нотатка', text: 'Підтверджений матеріал', url: 'https://example.com/a', kind: 'founder' });

    mockGenerate();
    const unusable = await writeBriefs(briefs, context({ evidence: [{ ...record, kind: 'customer' }] }));
    expect(unusable.posts).toHaveLength(1);
    expect(unusable.posts[0]).toMatchObject({ evidenceId: null, hypothesis: null, sourceUrls: [] });
    expect(gen.mock.calls[0][4]).toEqual([]);
    expect(input(gen.mock.calls[0]).evidence).toBeNull();
  });

  it('replaces a post that repeats another post of the same day with its second variant', async () => {
    const [b0, b1] = buildBriefs({ day, formats: ['dilemma', 'dilemma'], usage: [] });
    const twin: Brief = { ...b1, hook: b0.hook, opening: b0.opening, ending: b0.ending, avoidOpenings: [], avoidEndings: [] };
    mockGenerate({ writer: inp => defaultWriter(inp, 0) });
    const result = await writeBriefs([b0, twin], context());
    expect(result.posts).toHaveLength(2);
    expect(result.posts[1].text).toBe(textFor(briefSpec(writerInput(twin, context())), 0, 'B'));
    expect(result.posts[1].alternative).toBe(result.posts[0].text);
  });

  it('drops a post when both of its variants repeat another post of the same day', async () => {
    const [b0, b1] = buildBriefs({ day, formats: ['dilemma', 'dilemma'], usage: [] });
    const twin: Brief = { ...b1, hook: b0.hook, opening: b0.opening, ending: b0.ending, avoidOpenings: [], avoidEndings: [] };
    mockGenerate({ writer: inp => { const text = textFor(briefSpec(inp), 0, 'A'); return { variants: [{ text }, { text }], topic: 'Тема', reason: 'Причина' }; } });
    const result = await writeBriefs([b0, twin], context());
    expect(result.posts).toHaveLength(1);
    expect(result.failures.some(f => f.includes('повторяет другой пост этого дня'))).toBe(true);
  });

  it('sends a small brief-based input', async () => {
    const briefs = defaultBriefs();
    const history: HistoryPost[] = Array.from({ length: 50 }, (_, i) => historyPost({
      id: String(i), text: textFor(spec(briefs[0]), 100 + i, 'A'), theme: i % 2 === 0 ? briefs[0].theme : null,
      at: DateTime.fromISO('2026-11-19T12:00:00Z').minus({ hours: i }).toISO()!,
    }));
    await writeBriefs(briefs, context({ history }));
    const inp = input(calls('post-writer')[0]);
    expect(Object.keys(inp)).toEqual(['brief', 'knowledge', 'voice', 'forbidden', 'preferences', 'evidence', 'sameThemeHistory', 'recentOpenings', 'examples']);
    expect(inp.recentOpenings).toHaveLength(30);
    expect(inp.examples.length).toBeLessThanOrEqual(1);
    expect(inp.sameThemeHistory.length).toBeLessThanOrEqual(6);
    expect(inp.sameThemeHistory.length).toBeGreaterThan(0);
    const themed = new Set(history.filter(p => p.theme === briefs[0].theme).map(p => p.text));
    for (const text of inp.sameThemeHistory) expect(themed.has(text)).toBe(true);
    expect(Object.keys(inp.brief)).toEqual(['format', 'formatRules', 'shape', 'length', 'audience', 'theme', 'situation', 'angle', 'opening', 'ending', 'neverOpenWith', 'neverEndWith', 'neverStartWith', 'neverStartLastSentenceWith', 'emoji', 'neverUseEmoji', 'invitationAllowed']);
  });

  it('lists how recent posts start and end, and bans no emoji in a quiet pack', () => {
    const history = [historyPost({ text: 'Учень прийшов без зошита 🙂\n\nЯк ви це робите?' })];
    const brief = writerInput(defaultBriefs()[0], context({ history })).brief;
    expect(brief.neverStartWith).toContain('учень прийшов');
    expect(brief.neverStartLastSentenceWith).toContain('як ви');
    expect(brief.neverUseEmoji).toEqual([]);
  });

  it('rejects a variant that starts or ends like a recent post or carries another emoji', () => {
    const history = [historyPost({ text: 'Учень прийшов без зошита 🙂\n\nЯк ви це робите?' })];
    const recent = recentSurface(history);
    const text = 'Учень прийшов сьогодні без зошита і без ручки 🙂\n\nЯк ви це робите?';
    const brief = defaultBriefs()[0];
    const errors = variantErrors(text, brief, defaults, [], true, recent);
    expect(errors).toContain('Начало «учень прийшов» уже было в недавних постах');
    expect(errors).toContain('Последняя фраза снова начинается с «як ви»');
    expect(errors).toContain(QUIET_EMOJI_MESSAGE);
    expect(variantErrors(text, { ...brief, hook: 'address' }, defaults, [], true, recent)).not.toContain('Начало «учень прийшов» уже было в недавних постах');
  });

  it('tells the writer whether the post may close with a heart', () => {
    const b = defaultBriefs()[0];
    expect(writerInput({ ...b, emojiPlace: 'end' }, context()).brief.emoji).toBe(QUIET_EMOJI_RULES.end);
    expect(writerInput({ ...b, emojiPlace: 'none' }, context()).brief.emoji).toBe('No emoji in this post.');
  });

  it('keeps a closing heart only where the brief allows it', () => {
    expect(tidyVariant('Тиха думка. 🤍', { emojiPlace: 'end' })).toBe('Тиха думка. 🤍');
    expect(tidyVariant('Тиха думка. 🤍', { emojiPlace: 'none' })).toBe('Тиха думка.');
    expect(tidyVariant('Думка 😅', { emojiPlace: 'none' })).toBe('Думка 😅');
  });

  it('saves a written post with its heart only on a heart brief', async () => {
    mockGenerate({ writer: (inp, call) => { const d = defaultWriter(inp, call) as any; return { ...d, variants: d.variants.map((v: any) => ({ text: v.text + ' 🤍' })) }; } });
    const briefs = buildBriefs({ day, formats: orderFormats(formatMix(10), day), usage: [] });
    const result = await writeBriefs(briefs, context());
    expect(result.posts.length).toBe(briefs.length);
    for (const post of result.posts) expect(post.text.endsWith('🤍'), post.text).toBe(post.brief.emojiPlace === 'end');
  });

  it('rejects a first sentence with more than two numbers', () => {
    const text = 'У вівторок о 17:00 англійська для 5 учнів за 300 гривень. Решта дня минула тихо.';
    expect(variantErrors(text, defaultBriefs()[0], defaults, [])).toContain('В первой фразе больше двух чисел');
  });

  it('takes the second variant when the first collides with another post of the batch', async () => {
    const [b0, b1] = buildBriefs({ day, formats: ['dilemma', 'dilemma'], usage: [] });
    const twin: Brief = { ...b1, hook: b0.hook, opening: b0.opening, ending: b0.ending, avoidOpenings: [], avoidEndings: [] };
    let head = '', variantA = '', variantB = '';
    mockGenerate({
      writer: (inp, call) => {
        const s = briefSpec(inp);
        if (call === 0) {
          const a = textFor(s, 0, 'A');
          head = a.split(/\s+/).slice(0, 2).join(' ');
          return { variants: [{ text: a }, { text: textFor(s, 0, 'B') }], topic: 'Тема', reason: 'Причина' };
        }
        variantA = textFor(s, 5, 'A').replace(/^\S+\s+\S+/, head);
        variantB = textFor(s, 5, 'B');
        return { variants: [{ text: variantA }, { text: variantB }], topic: 'Тема', reason: 'Причина' };
      },
    });
    const result = await writeBriefs([b0, twin], context());
    expect(result.posts).toHaveLength(2);
    expect(result.posts[1].text).toBe(variantB);
    expect(result.posts[1].alternative).toBe(variantA);
    expect(Array.isArray(result.rejections)).toBe(true);
  });

  it('sends the hook and shape rules and a band inside the format limits', () => {
    for (const brief of buildBriefs({ day, formats: orderFormats(formatMix(10), day), usage: [] })) {
      const inp = writerInput(brief, context());
      expect(inp.brief.shape).toBe(shapeOf(brief.format, brief.shape)!.rule);
      expect(inp.brief.opening).toBe(brief.hook === 'address' ? pack().openingRules.address : HOOK_RULES[brief.hook]);
      const limits = formatLimitsFor('threads', pack().formatLimits)[brief.format];
      expect(inp.brief.length.min).toBeGreaterThanOrEqual(limits.min);
      expect(inp.brief.length.max).toBeLessThanOrEqual(limits.max);
    }
  });

  it('a founder note carries no situation and no invitation', () => {
    const [brief] = buildBriefs({ day, formats: ['product'], usage: [], evidenceIds: ['e1'], founderEvidenceIds: ['e1'] });
    const record: EvidenceRecord = { id: 'e1', title: 'Нотатка', text: 'Підтверджений матеріал', url: 'https://example.com/a', kind: 'founder', hypothesis: 'accounting', confirmed: true, permission: false };
    const inp = writerInput(brief, context({ evidence: [record] }));
    expect(shapeOf('product', brief.shape)?.founder).toBe(true);
    expect(inp.brief.situation).toBe('');
    expect(inp.brief.angle).toBe('');
    expect(inp.brief.invitationAllowed).toBe(false);
    const text = textFor({ format: 'product', hook: brief.hook, opening: brief.opening, ending: brief.ending }, 0, 'A').replace(/\n\n/, ' Спробуйте Mimiao 14 днів.\n\n');
    expect(variantErrors(text, brief, defaults, [], true)).toContain('Заметка основателя пишется без призыва попробовать');
  });

  it('reports progress after every writer call', async () => {
    const onProgress = vi.fn(async () => {});
    await writeBriefs(defaultBriefs(), context({ onProgress }));
    expect(onProgress).toHaveBeenCalledTimes(calls('post-writer').length);
    expect(onProgress).toHaveBeenCalled();
  });
});

describe('shortening instead of rewriting', () => {
  const dilemmaMax = formatLimitsFor('threads', pack().formatLimits).dilemma.max;
  const tooLongOf = (brief: Brief, call: number, id: 'A' | 'B') => overlong(textFor(spec(brief), call, id), dilemmaMax);

  it('onlyTooLong accepts only variants over the limit with length problems alone', () => {
    expect(onlyTooLong(300, 280, ['Длина 300 знаков вне диапазона от 140 до 280 для формата story', 'Больше 280 знаков для X'])).toBe(true);
    expect(onlyTooLong(300, 280, ['Длина 300 знаков вне диапазона от 140 до 280 для формата story', 'Начало «address» запрещено для этого поста'])).toBe(false);
    expect(onlyTooLong(40, 220, ['Длина 40 знаков вне диапазона от 60 до 220 для формата dilemma'])).toBe(false);
    expect(onlyTooLong(300, 280, [])).toBe(false);
  });

  it('lengthTarget leaves Threads limits and trims the X target', () => {
    expect(lengthTarget('threads', { min: 60, max: 220 })).toEqual({ min: 60, max: 220 });
    expect(lengthTarget('x', { min: 140, max: 280 })).toEqual({ min: 140, max: 238 });
    expect(lengthTarget('x', { min: 60, max: 70 })).toEqual({ min: 60, max: 80 });
  });

  it('shortens variants that are only too long instead of failing the brief', async () => {
    const brief = dilemmaBrief();
    mockGenerate({
      writer: () => ({ variants: [{ text: tooLongOf(brief, 0, 'A') }, { text: tooLongOf(brief, 0, 'B') }], topic: 'Тема', reason: 'Причина' }),
      shorten: inp => ({ variants: inp.variants.map((v: any) => ({ id: v.id, text: textFor(spec(brief), 0, v.id) })) }),
    });
    const result = await writeBriefs([brief], context());
    expect(result.posts).toHaveLength(1);
    expect(calls('post-writer')).toHaveLength(1);
    expect(calls('post-shorten')).toHaveLength(1);
    const sent = input(calls('post-shorten')[0]);
    expect(sent.limit).toBe(220);
    expect(sent.target).toBe(198);
    expect(sent.variants).toHaveLength(2);
    for (const v of sent.variants) expect(v.length).toBeGreaterThan(220);
    expect(result.failures).toEqual([]);
    expect(result.rejections).toHaveLength(2);
  });

  it('does not shorten when one variant is already valid', async () => {
    const brief = dilemmaBrief();
    mockGenerate({ writer: () => ({ variants: [{ text: textFor(spec(brief), 0, 'A') }, { text: tooLongOf(brief, 0, 'B') }], topic: 'Тема', reason: 'Причина' }) });
    const result = await writeBriefs([brief], context());
    expect(calls('post-shorten')).toHaveLength(0);
    expect(result.posts).toHaveLength(1);
  });

  it('fails the brief as before when the shortened text is still invalid', async () => {
    const brief = dilemmaBrief();
    const long = [tooLongOf(brief, 0, 'A'), tooLongOf(brief, 0, 'B')];
    mockGenerate({
      writer: () => ({ variants: long.map(text => ({ text })), topic: 'Тема', reason: 'Причина' }),
      shorten: inp => ({ variants: inp.variants.map((v: any) => ({ id: v.id, text: v.text })) }),
    });
    const result = await writeBriefs([brief], context());
    expect(result.posts).toEqual([]);
    expect(result.failures.length).toBeGreaterThan(0);
    expect(result.rejections.some(r => r.includes('после сокращения'))).toBe(true);
  });

  it('survives a failing shorten call', async () => {
    const brief = dilemmaBrief();
    mockGenerate({
      writer: () => ({ variants: [{ text: tooLongOf(brief, 0, 'A') }, { text: tooLongOf(brief, 0, 'B') }], topic: 'Тема', reason: 'Причина' }),
      shorten: () => { throw new Error('boom'); },
    });
    const result = await writeBriefs([brief], context());
    expect(result.posts).toEqual([]);
    expect(result.rejections.some(r => r.includes('сокращение не удалось'))).toBe(true);
  });
});

describe('post writer data helpers', () => {
  it('maps legacy posts to themes and keeps angles of themed posts', () => {
    const history = [
      historyPost({ id: '1', theme: null, text: 'Мама попросила не списувати два заняття.', at: '2026-11-19T10:00:00Z' }),
      historyPost({ id: '2', theme: 'lateness', angle: 'group-waits', text: 'Текст', at: '2026-11-18T10:00:00Z' }),
      historyPost({ id: '3', theme: null, text: 'Яка книжка вам сподобалась?', at: '2026-11-17T10:00:00Z' }),
    ];
    expect(themeUsage(history)).toEqual([
      { theme: 'missed-lesson-charge', angle: null, at: '2026-11-19T10:00:00Z' },
      { theme: 'lateness', angle: 'group-waits', at: '2026-11-18T10:00:00Z' },
    ]);
  });

  it('selects posts of one Kyiv day', () => {
    const posts = [
      historyPost({ id: '3', at: '2026-11-20T23:00:00Z' }),
      historyPost({ id: '2', at: '2026-11-20T10:00:00Z' }),
      historyPost({ id: '1', at: '2026-11-19 22:30:00+00' }),
    ];
    expect(dayPostsFor(posts, day).map(p => p.id)).toEqual(['1', '2']);
    expect(dayPostsFor(posts, day, ['1']).map(p => p.id)).toEqual(['2']);
    expect(kyivDayOf('not a date')).toBe('');
  });

  it('maps a written post to the stored candidate', () => {
    const brief = buildBriefs({ day, formats: ['question'], usage: [] })[0];
    const post: WrittenPost = { brief, text: 'T', alternative: 'A', topic: 'Тема', reason: 'Причина', evidenceId: null, hypothesis: null, sourceUrls: [] };
    expect(toCandidate(post)).toEqual({
      evidenceId: null, hypothesis: null, text: 'T', alternative: 'A', category: 'life', sourceUrls: [], topic: 'Тема', reason: 'Причина',
      trendId: null, format: 'question', theme: brief.theme, angle: brief.angle,
    });
  });

  it('loads history and confirmed sources', async () => {
    await loadWriterData();
    const mocked = vi.mocked(rows);
    expect(mocked).toHaveBeenCalledTimes(2);
    const dialect = new PgDialect();
    const first = dialect.sqlToQuery(mocked.mock.calls[0][0]).sql, second = dialect.sqlToQuery(mocked.mock.calls[1][0]).sql;
    expect(first).toContain('FROM posts');
    expect(first).toContain("interval '120 days'");
    expect(second).toContain('FROM growth_sources');
  });

  it('limits direct invitations to two a week', () => {
    const now = Date.parse('2026-11-20T12:00:00Z');
    const post = (text: string, at: string): HistoryPost => ({ id: at, text, theme: null, angle: null, format: 'product', status: 'published', at });
    const invite = 'Спробуйте Mimiao 14 днів, посилання в профілі.';
    expect(invitationAllowed([post(invite, '2026-11-19T10:00:00Z')], now)).toBe(true);
    expect(invitationAllowed([post(invite, '2026-11-19T10:00:00Z'), post(invite, '2026-11-15T10:00:00Z')], now)).toBe(false);
    expect(invitationAllowed([post(invite, '2026-11-19T10:00:00Z'), post(invite, '2026-11-10T10:00:00Z')], now)).toBe(true);
    const [product] = buildBriefs({ day: '2026-11-20', formats: ['product'], usage: [] });
    const text = textFor({ format: 'product', hook: product.hook, opening: product.opening, ending: product.ending }, 0, 'A').replace(/\n\n/, ' Спробуйте Mimiao 14 днів.\n\n');
    expect(variantErrors(text, product, defaults, [], true).join(' ')).not.toContain('лимит');
    expect(variantErrors(text, product, defaults, [], false).join(' ')).toContain('лимит прямых приглашений');
  });
});
