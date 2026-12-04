import { beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

vi.mock('../server/config', () => ({ config: { deepseekKey: 'test-key' } }));
vi.mock('../server/services/state', () => ({ settings: vi.fn(async () => ({ model: 'deepseek-test' })) }));
vi.mock('../server/db', async () => ({ sql: (await import('drizzle-orm')).sql, rows: vi.fn(async () => []) }));
vi.mock('../server/providers/http', () => ({ requestJson: vi.fn() }));

import { generate } from '../server/providers/deepseek';
import { requestJson } from '../server/providers/http';
import { rows } from '../server/db';
import { clientVoiceErrors, clientVoiceInstruction } from '../server/domain/client-voice';
import { CLIENT_VOICE } from '../shared/client-voice';
import { CLIENT_COMMUNICATION_SOURCES } from '../shared/client-communication-sources';

beforeEach(() => vi.clearAllMocks());
function respond(value: unknown) {
  vi.mocked(requestJson).mockResolvedValue({ choices: [{ message: { content: JSON.stringify(value) } }], usage: {} });
}

const planFormat=z.object({posts:z.array(z.object({text:z.string(),alternative:z.string(),category:z.enum(['teaching','life','founder','product']),sourceUrls:z.array(z.string().url())}))});

it('sends enum and array requirements after the full voice instructions', async () => {
  const plan={posts:[{text:'Вчителі, що допомагає учням?',alternative:'Репетитори, як ви це помічаєте?',category:'teaching',sourceUrls:[]}]};
  respond(plan);
  await expect(generate('daily-plan','Write Ukrainian prose.',{},planFormat)).resolves.toEqual(plan);
  const body=JSON.parse(vi.mocked(requestJson).mock.calls[0][1]!.body as string);
  const prompt=body.messages[0].content as string;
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
  await expect(generate('daily-plan','Write Ukrainian prose.',{},planFormat)).rejects.toMatchObject({code:'GENERATION_INVALID'});
  expect(rows).toHaveBeenCalledOnce();
});

it.each(['daily-plan', 'variant', 'evergreen', 'reply'])('sends the client voice to DeepSeek for %s', async kind => {
  respond({ text: 'Вчителі, як ви помічаєте прогрес учнів?', draft: 'Дякую, що поділилися.' });
  await generate(kind, 'Return JSON. Apply supplied voice.', { voice: 'Особисте уточнення' }, z.object({ text: z.string(), draft: z.string() }));
  const body = JSON.parse(vi.mocked(requestJson).mock.calls[0][1]!.body as string);
  expect(body.messages[0].content).toContain(CLIENT_VOICE);
  for (const source of CLIENT_COMMUNICATION_SOURCES) {
    expect(body.messages[0].content).toContain(source.text);
  }
  expect(body.messages[0].content).toContain('Плейбук является справочником общения, а не актуальным каталогом');
  expect(JSON.parse(body.messages[1].content).voice).toBe('Особисте уточнення');
});

it('rejects a dash in the alternative before returning a daily plan and records the failed check', async () => {
  respond({ posts: [{ text: 'Вчителі, що допомагає учням?', alternative: 'Репетитори, увага — це важливо.' }] });
  await expect(generate('daily-plan', 'Return JSON.', {}, z.object({ posts: z.array(z.object({ text: z.string(), alternative: z.string() })) })))
    .rejects.toMatchObject({ code: 'GENERATION_STYLE_INVALID' });
  expect(rows).toHaveBeenCalledOnce();
});

it.each(['Урок — це розмова.', 'Урок–це розмова.', 'Урок - це розмова.', 'Зустрічаємось 2-3 рази.'])('rejects dash punctuation or numeric ranges: %s', text => {
  expect(clientVoiceErrors('variant', { text: `Вчителі, ${text}` })).toContain('Стиль общения Mimiao: перепишите текст без тире, а диапазоны выразите словами.');
});

it('keeps correct Ukrainian word hyphens and URL hyphens', async () => {
  const text = 'Вчителі, будь-який досвід може стати у пригоді. https://example.com/2-3';
  respond({ text });
  await expect(generate('evergreen', 'Return JSON.', {}, z.object({ text: z.string() }))).resolves.toEqual({ text });
});

it('checks reply drafts without treating private reasoning or sources as public copy', () => {
  expect(clientVoiceErrors('reply', { draft: 'Дякую — це корисно.' })).not.toHaveLength(0);
  expect(clientVoiceErrors('daily-plan', { posts: [{ text: 'Вчителі, що допомагає?', alternative: 'Репетитори, як ви це робите?', reason: 'Вопрос — для обсуждения' }] })).toEqual([]);
});

it.each(['research', 'weekly-review'])('preserves internal %s language and punctuation', async kind => {
  respond({ text: 'Вывод — данных недостаточно.' });
  const result = await generate(kind, 'Write explanations in Russian.', {}, z.object({ text: z.string() }));
  expect(result.text).toContain('—');
  const body = JSON.parse(vi.mocked(requestJson).mock.calls[0][1]!.body as string);
  expect(body.messages[0].content).not.toContain(CLIENT_VOICE);
  for (const source of CLIENT_COMMUNICATION_SOURCES) {
    expect(body.messages[0].content).not.toContain(source.text);
  }
});


it.each(['daily-plan','variant','evergreen'])('accepts evidence-based prose in short paragraphs with an emoji and without a compulsory address: %s',kind=>{
 const text='Я допомагаю школам почати з однієї групи.\n\n'+ 'Перевірте облік після проведеного заняття. '.repeat(4)+'🙂';
 const post={text,alternative:text};expect(clientVoiceErrors(kind,kind==='daily-plan'?{posts:[post]}:post)).toEqual([]);
 expect(clientVoiceInstruction(kind)).not.toContain('каждый публичный text и alternative');
});
it('requires emoji in most of a batch',()=>{const posts=Array.from({length:5},()=>({text:'Перевірте облік.',alternative:'Почніть з однієї групи.'}));expect(clientVoiceErrors('daily-plan',{posts})).toHaveLength(2);expect(clientVoiceErrors('daily-plan',{posts:posts.map(()=>({text:'Перевірте облік 🙂',alternative:'Почніть з однієї групи 📚'}))})).toEqual([]);});
it('still reports literal newline escapes at the correct field',()=>{expect(clientVoiceErrors('daily-plan',{posts:[{text:'Перевірте облік.',alternative:'Перша думка.\\nДруга думка.'}]}).join(' ')).toContain('posts[0].alternative');});
