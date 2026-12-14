import { beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

vi.mock('../server/config', () => ({ config: { deepseekKey: 'test-key' } }));
vi.mock('../server/services/state', () => ({ settings: vi.fn(async () => ({ model: 'deepseek-test' })) }));
vi.mock('../server/db', async () => ({ sql: (await import('drizzle-orm')).sql, rows: vi.fn(async () => []) }));
vi.mock('../server/providers/http', () => ({ requestJson: vi.fn() }));

import { generate } from '../server/providers/deepseek';
import { requestJson } from '../server/providers/http';
import { rows } from '../server/db';
import { ProviderError } from '../server/errors';
import { clientVoiceErrors, postTextErrors, voiceToneErrors, SLANG_MESSAGE, clientVoiceInstruction } from '../server/domain/client-voice';
import { QUIET_EMOJI_MESSAGE } from '../server/domain/thread-layout';
import { CLIENT_VOICE, CLIENT_VOICE_REFERENCES, CLIENT_VOICE_RULES, CLIENT_VOICE_VERSION } from '../shared/client-voice';
import { CLIENT_COMMUNICATION_SOURCES } from '../shared/client-communication-sources';

beforeEach(() => vi.clearAllMocks());
function respond(value: unknown) {
  vi.mocked(requestJson).mockResolvedValue({ choices: [{ message: { content: JSON.stringify(value) } }], usage: {} });
}

const planFormat=z.object({posts:z.array(z.object({text:z.string(),alternative:z.string(),category:z.enum(['teaching','life','founder','product']),sourceUrls:z.array(z.string().url())}))});

it('sends enum and array requirements after the full voice instructions', async () => {
  const plan={posts:[{text:'Вчителі, що допомагає учням?',alternative:'Репетитори, як ви це помічаєте?',category:'teaching',sourceUrls:[]}]};
  respond(plan);
  await expect(generate('variant','Write Ukrainian prose.',{},planFormat)).resolves.toEqual(plan);
  const body=JSON.parse(vi.mocked(requestJson).mock.calls[0][1]!.body as string);
  const prompt=body.messages[0].content as string;
  expect(prompt).toContain(CLIENT_VOICE);
  const contract=JSON.parse(prompt.split('\nJSON Schema:\n').at(-1)!);
  expect(contract.properties.posts.items.properties.category.enum).toEqual(['teaching','life','founder','product']);
  expect(contract.properties.posts.items.properties.sourceUrls.type).toBe('array');
  expect(prompt.indexOf('Response format contract:')).toBeGreaterThan(prompt.indexOf(CLIENT_VOICE));
  expect(prompt.indexOf('Current task requirements:')).toBeGreaterThan(prompt.indexOf(CLIENT_VOICE));
  expect(prompt.indexOf('Write Ukrainian prose.')).toBeGreaterThan(prompt.indexOf('Current task requirements:'));
  expect(prompt.indexOf('Response format contract:')).toBeGreaterThan(prompt.indexOf('Write Ukrainian prose.'));
});

it.each([
  {category:'навчання',sourceUrls:[]},
  {category:'teaching',sourceUrls:null},
])('rejects malformed provider fields instead of silently coercing them: %j', async fields => {
  respond({posts:[{text:'Вчителі, що допомагає учням?',alternative:'Репетитори, як ви це помічаєте?',...fields}]});
  await expect(generate('variant','Write Ukrainian prose.',{},planFormat)).rejects.toMatchObject({code:'GENERATION_INVALID'});
  expect(rows).toHaveBeenCalledOnce();
});

it.each(['post-writer', 'variant'])('sends only the Threads voice for %s', async kind => {
  respond({ text: 'Вчителі, як ви помічаєте прогрес учнів?', draft: 'Дякую.' });
  await generate(kind, 'Return JSON. Apply supplied voice.', { voice: 'Особисте уточнення' }, z.object({ text: z.string(), draft: z.string() }));
  const body = JSON.parse(vi.mocked(requestJson).mock.calls[0][1]!.body as string);
  expect(body.messages[0].content).toContain(CLIENT_VOICE);
  expect(body.messages[0].content).toContain('Голос и правила Mimiao для публикаций в Threads:');
  for (const source of CLIENT_COMMUNICATION_SOURCES) {
    expect(body.messages[0].content).not.toContain(source.text);
  }
  expect(JSON.parse(body.messages[1].content).voice).toBe('Особисте уточнення');
});

it('sends the full communication sources only for replies', async () => {
  respond({ text: 'Вчителі, як ви помічаєте прогрес учнів?', draft: 'Дякую, що поділилися.' });
  await generate('reply', 'Return JSON. Apply supplied voice.', { voice: 'Особисте уточнення' }, z.object({ text: z.string(), draft: z.string() }));
  const body = JSON.parse(vi.mocked(requestJson).mock.calls[0][1]!.body as string);
  expect(body.messages[0].content).toContain(CLIENT_VOICE);
  for (const source of CLIENT_COMMUNICATION_SOURCES) {
    expect(body.messages[0].content).toContain(source.text);
  }
  expect(body.messages[0].content).toContain('Плейбук является справочником общения, а не актуальным каталогом');
});

it('rejects a dash in a variant alternative and records the failed check', async () => {
  respond({ text: 'Вчителі, що допомагає учням?', alternative: 'Репетитори, увага — це важливо.' });
  await expect(generate('variant', 'Return JSON.', {}, z.object({ text: z.string(), alternative: z.string() })))
    .rejects.toMatchObject({ code: 'GENERATION_STYLE_INVALID' });
  expect(rows).toHaveBeenCalledOnce();
});

it.each(['Урок — це розмова.', 'Урок–це розмова.', 'Урок - це розмова.', 'Зустрічаємось 2-3 рази.'])('rejects dash punctuation or numeric ranges: %s', text => {
  expect(clientVoiceErrors('variant', { text: `Вчителі, ${text}` })).toContain('Стиль общения Mimiao: перепишите текст без тире, а диапазоны выразите словами.');
});

it('keeps correct Ukrainian word hyphens and URL hyphens', async () => {
  const text = 'Вчителі, будь-який досвід може стати у пригоді. https://example.com/2-3';
  respond({ text });
  await expect(generate('variant', 'Return JSON.', {}, z.object({ text: z.string() }))).resolves.toEqual({ text });
});

it('checks reply drafts without treating private reasoning or sources as public copy', () => {
  expect(clientVoiceErrors('reply', { draft: 'Дякую — це корисно.' })).not.toHaveLength(0);
  expect(clientVoiceErrors('variant', { text: 'Вчителі, що допомагає?', alternative: 'Репетитори, як ви це робите?', reason: 'Вопрос — для обсуждения' })).toEqual([]);
});

it.each(['research', 'weekly-review', 'post-review'])('preserves internal %s language and punctuation', async kind => {
  respond({ text: 'Вывод — данных недостаточно.' });
  const result = await generate(kind, 'Write explanations in Russian.', {}, z.object({ text: z.string() }));
  expect(result.text).toContain('—');
  const body = JSON.parse(vi.mocked(requestJson).mock.calls[0][1]!.body as string);
  expect(body.messages[0].content).not.toContain(CLIENT_VOICE);
  for (const source of CLIENT_COMMUNICATION_SOURCES) {
    expect(body.messages[0].content).not.toContain(source.text);
  }
});


it.each(['variant'])('accepts evidence-based prose without a compulsory address or paragraphs: %s',kind=>{
 const text='Я допомагаю школам почати з однієї групи. '+ 'Перевірте облік після проведеного заняття. '.repeat(4);
 const post={text,alternative:text};expect(clientVoiceErrors(kind,post)).toEqual([]);
 expect(postTextErrors(text)).toEqual([]);
});
it('does not require emoji in a batch',()=>{for(const text of Array.from({length:5},()=>'Перевірте облік.'))expect(postTextErrors(text)).toEqual([]);});
it('still reports literal newline escapes at the correct field',()=>{expect(clientVoiceErrors('variant',{text:'Перевірте облік.',alternative:'Перша думка.\\nДруга думка.'}).join(' ')).toContain('alternative:');});

const writerSchema=z.object({variants:z.array(z.object({text:z.string()}))});
const validWriter={variants:[{text:'Урок — це розмова.'},{text:'Друга думка.'}]};
const reply=(content:string,finish_reason='stop')=>({choices:[{message:{content},finish_reason}],usage:{}});
const bodyOf=(call:number)=>JSON.parse(vi.mocked(requestJson).mock.calls[call][1]!.body as string);

it('lets the post writer return dashes for its own per-variant check', async () => {
  respond(validWriter);
  await expect(generate('post-writer', 'Return JSON.', {}, writerSchema)).resolves.toEqual(validWriter);
  expect(requestJson).toHaveBeenCalledOnce();
});

it('runs the post writer on the reasoning model', async () => {
  respond(validWriter);
  await generate('post-writer', 'Return JSON.', {}, writerSchema);
  const body = bodyOf(0);
  expect(body).toMatchObject({ model: 'deepseek-v4-pro', thinking: { type: 'enabled' }, max_tokens: 16000 });
  expect(body).not.toHaveProperty('temperature');
  expect(vi.mocked(requestJson).mock.calls[0][4]).toBe(180000);
  expect(vi.mocked(requestJson).mock.calls[0][5]).toBe(2);
});

it('falls back once without reasoning when the writer returns no JSON', async () => {
  vi.mocked(requestJson).mockResolvedValueOnce(reply('', 'length')).mockResolvedValueOnce(reply(JSON.stringify(validWriter)));
  await expect(generate('post-writer', 'Return JSON.', {}, writerSchema)).resolves.toEqual(validWriter);
  expect(requestJson).toHaveBeenCalledTimes(2);
  expect(bodyOf(1)).toMatchObject({ thinking: { type: 'disabled' }, temperature: 0.9, max_tokens: 4000 });
  expect(rows).toHaveBeenCalledTimes(2);
});

it('falls back once when DeepSeek rejects the reasoning request', async () => {
  vi.mocked(requestJson).mockRejectedValueOnce(new ProviderError(400, 'deepseek.generate')).mockResolvedValueOnce(reply(JSON.stringify(validWriter)));
  await expect(generate('post-writer', 'Return JSON.', {}, writerSchema)).resolves.toEqual(validWriter);
  expect(requestJson).toHaveBeenCalledTimes(2);
});

it('does not fall back on other provider errors', async () => {
  const failure = new ProviderError(500, 'deepseek.generate');
  vi.mocked(requestJson).mockRejectedValueOnce(failure);
  await expect(generate('post-writer', 'Return JSON.', {}, writerSchema)).rejects.toBe(failure);
  expect(requestJson).toHaveBeenCalledOnce();
});

it('keeps other kinds on the stored model', async () => {
  respond({ text: 'Вчителі, як ви це робите?' });
  await generate('variant', 'Return JSON.', {}, z.object({ text: z.string() }));
  expect(bodyOf(0)).toMatchObject({ model: 'deepseek-test', thinking: { type: 'disabled' }, temperature: 0.8, max_tokens: 7000 });
  expect(vi.mocked(requestJson).mock.calls[0][4]).toBe(90000);
  expect(vi.mocked(requestJson).mock.calls[0][5]).toBe(3);
  respond({ text: 'Перевірка.' });
  await generate('post-review', 'Return JSON.', {}, z.object({ text: z.string() }));
  expect(bodyOf(1)).toMatchObject({ temperature: 0.2, max_tokens: 6000 });
  expect(vi.mocked(requestJson).mock.calls[1][4]).toBe(120000);
  expect(vi.mocked(requestJson).mock.calls[1][5]).toBe(2);
});

it.each(['Блін, знову перенесли.', 'Я кайфую від таких уроків.', 'Прикольно вийшло.', 'Оце прикол.'])('rejects slang: %s', text => {
  expect(voiceToneErrors(text)).toContain(SLANG_MESSAGE);
});

it('does not mistake ordinary words for slang', () => {
  for (const text of ['Приклад із уроку: учениця принесла зошит і приклеїла наліпку.', 'Приколоти оголошення до дошки.', 'Блінчики на сніданок.']) expect(voiceToneErrors(text), text).toEqual([]);
});

it('allows one closing white heart and no other emoji', () => {
  expect(postTextErrors('Тиха думка 🤍')).toEqual([]);
  expect(postTextErrors('Думка 😅')).toEqual([QUIET_EMOJI_MESSAGE]);
});

it('checks the tone of every public field, reply drafts included', () => {
  expect(clientVoiceErrors('reply', { draft: 'Дякую, прикольно 😅' })).toEqual([`draft: ${SLANG_MESSAGE}`, `draft: ${QUIET_EMOJI_MESSAGE}`]);
  expect(clientVoiceErrors('thread-reply', { text: 'Тепло й точно 🤍', alternative: 'Друга думка.' })).toEqual([]);
  expect(clientVoiceErrors('variant', { text: 'Перша думка.', alternative: 'Друга 😅 думка.' })).toEqual([`alternative: ${QUIET_EMOJI_MESSAGE}`]);
});

it('the voice carries the approved references without the unresolved audience line', () => {
  expect(CLIENT_VOICE).toContain(CLIENT_VOICE_RULES);
  expect(CLIENT_VOICE).toContain(CLIENT_VOICE_REFERENCES);
  expect(CLIENT_VOICE_VERSION).toBe('aesthetic-2026-12-14');
  expect(CLIENT_VOICE_REFERENCES).toContain('Складність, якої не видно, і легкість, яку відчуваєш одразу.');
  expect(CLIENT_VOICE_REFERENCES).toContain('Саме з них і складається відчуття по-справжньому якісного продукту 🤍');
  expect(CLIENT_VOICE).not.toContain('соло-репетиторів');
  expect(CLIENT_VOICE).not.toContain('для великих шкіл');
  expect(CLIENT_VOICE).not.toMatch(/[‒–—―]| - /u);
});

it('tells the reply prompt that the voice wins over the long sources', () => {
  expect(clientVoiceInstruction('reply')).toContain('действуют правила ниже');
});
