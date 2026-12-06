import { describe, expect, it } from 'vitest';
import { clientVoiceInstruction, postTextErrors } from '../server/domain/client-voice';
import { WRITER_INSTRUCTION, REVIEW_INSTRUCTION, writerInput, variantErrors } from '../server/services/post-writer';
import { THREAD_REPLY_INSTRUCTION, SEED_REPLY_EXAMPLES } from '../server/services/discussions';
import { LAYOUT_INSTRUCTION } from '../server/services/post-layout';
import { COMPOSER_SAMPLE } from '../server/browser/publisher';
import { REPLY_SAMPLE } from '../server/browser/commenter';
import { PROMPT_VERSION } from '../server/providers/deepseek';
import { buildBriefs } from '../server/domain/briefs';
import { orderFormats } from '../server/domain/post-formats';
import { formatMix } from '../shared/formats';
import { defaults } from '../server/defaults';
import { topicFor } from '../server/domain/topics';
import { checkText } from '../server/domain/editorial';
import { commentErrors } from '../server/domain/engagement';
import { examplesFor } from '../server/domain/examples';
import { openingOf, endingOf, retellsNarrator } from '../server/domain/patterns';

const briefs = buildBriefs({ day: '2026-12-10', formats: orderFormats(formatMix(10), '2026-12-10'), usage: [] });
const ctx = { day: '2026-12-10', settings: defaults, history: [], evidence: [], examples: {}, deadline: 0 };

describe('pack golden', () => {
  it('clientVoiceInstruction', () => {
    for (const kind of ['post-writer', 'variant', 'reply', 'thread-reply', 'post-review', 'post-layout', 'research']) expect(clientVoiceInstruction(kind)).toMatchSnapshot(kind);
  });
  it('constants', () => {
    expect(WRITER_INSTRUCTION).toMatchSnapshot('WRITER_INSTRUCTION');
    expect(REVIEW_INSTRUCTION).toMatchSnapshot('REVIEW_INSTRUCTION');
    expect(THREAD_REPLY_INSTRUCTION).toMatchSnapshot('THREAD_REPLY_INSTRUCTION');
    expect(SEED_REPLY_EXAMPLES).toMatchSnapshot('SEED_REPLY_EXAMPLES');
    expect(LAYOUT_INSTRUCTION).toMatchSnapshot('LAYOUT_INSTRUCTION');
    expect(COMPOSER_SAMPLE).toMatchSnapshot('COMPOSER_SAMPLE');
    expect(REPLY_SAMPLE).toMatchSnapshot('REPLY_SAMPLE');
    expect(PROMPT_VERSION).toMatchSnapshot('PROMPT_VERSION');
  });
  it('buildBriefs', () => { expect(briefs).toMatchSnapshot(); });
  it('writerInput', () => { briefs.forEach((b, i) => expect(writerInput(b, ctx)).toMatchSnapshot(`brief ${i}`)); });
  it('variantErrors', () => {
    for (const t of ['Короткий текст', 'Репетитори, учень просить перенести заняття на неділю ввечері 😅 Ви ставите його у виняток чи тримаєте свій графік?']) expect(variantErrors(t, briefs[0], defaults, [])).toMatchSnapshot(t);
  });
  it('topicFor', () => {
    for (const p of [{ format: 'product' }, { theme: 'missed-lesson-charge' }, { theme: 'payment-delay' }, { theme: null }, { theme: 'no-such-theme' }]) expect(topicFor(p)).toMatchSnapshot(JSON.stringify(p));
  });
  it('checkText', () => {
    for (const t of ['Текст ы', '', '**Жирний**', 'Нормальний текст про заняття.']) expect(checkText(t, defaults, [])).toMatchSnapshot(t);
  });
  it('commentErrors', () => {
    for (const d of ['Класна думка 😄', 'Nice idea', 'Пишіть мені в директ, Mimiao допоможе']) expect(commentErrors(d)).toMatchSnapshot(d);
  });
  it('postTextErrors', () => {
    for (const t of ['Текст — з тире', 'Текст 😀😀😀 з трьома', 'Звичайний текст']) expect(postTextErrors(t)).toMatchSnapshot(t);
  });
  it('examplesFor', () => {
    expect(examplesFor('dilemma', null)).toMatchSnapshot('dilemma');
    expect(examplesFor('question', 'lesson-materials')).toMatchSnapshot('question');
    expect(examplesFor('story', null)).toMatchSnapshot('story');
  });
  it('patterns', () => {
    for (const x of ['Репетитори, ви берете передоплату? Згодні?', 'Репетиторка розповіла: учень знову переніс урок. Ви переносите чи ні?']) expect([openingOf(x), endingOf(x), retellsNarrator(x)]).toMatchSnapshot(x);
  });
});
