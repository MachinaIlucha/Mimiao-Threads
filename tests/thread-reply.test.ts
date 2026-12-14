import {beforeEach,expect,it,vi} from 'vitest';
import {PgDialect} from 'drizzle-orm/pg-core';
vi.mock('../server/providers/deepseek',()=>({generate:vi.fn()}));
vi.mock('../server/providers/threads',()=>({threads:vi.fn(),paged:vi.fn(),connection:vi.fn()}));
vi.mock('../server/db',async()=>({sql:(await import('drizzle-orm')).sql,rows:vi.fn(async()=>[]),one:vi.fn()}));
vi.mock('../server/services/state',()=>({settings:vi.fn(),event:vi.fn(),heartbeat:vi.fn()}));
import {generate} from '../server/providers/deepseek';
import {rows,one} from '../server/db';
import {draftThreadReply,draftReply,SEED_REPLY_EXAMPLES} from '../server/services/discussions';
import {clientVoiceInstruction,clientVoiceErrors} from '../server/domain/client-voice';
import {CLIENT_VOICE} from '../shared/client-voice';
import {commentErrors} from '../server/domain/engagement';
import {postTextErrors} from '../server/domain/client-voice';
import {CLIENT_COMMUNICATION_SOURCES} from '../shared/client-communication-sources';
const id='00000000-0000-4000-8000-000000000001';
const valid={text:'Коротко й тепло.',alternative:'Цікаво, як ви це вирішуєте з батьками учнів?',reason:'Причина'};
beforeEach(()=>{vi.clearAllMocks();vi.mocked(generate).mockResolvedValue(valid as never);});

it("drafts two variants for another person's thread",async()=>{
 await expect(draftThreadReply({id,username:'tutor.one',text:'Пост'})).resolves.toEqual(valid);
 expect(vi.mocked(generate).mock.calls[0][0]).toBe('thread-reply');
 expect(vi.mocked(generate).mock.calls[0][2]).toEqual({post:{username:'tutor.one',text:'Пост'},examples:SEED_REPLY_EXAMPLES});
 expect(rows).toHaveBeenCalledTimes(1);
 expect(new PgDialect().sqlToQuery(vi.mocked(rows).mock.calls[0][0]).sql).toContain('draft_alt=');
});
it('refuses a draft that mentions the product',async()=>{
 vi.mocked(generate).mockResolvedValue({...valid,alternative:'Спробуйте Mimiao для обліку.'} as never);
 await expect(draftThreadReply({id,username:'tutor.one',text:'Пост'})).rejects.toMatchObject({code:'GENERATION_INVALID'});
 expect(rows).not.toHaveBeenCalled();
});
it('refuses a draft with a link or an account mention',async()=>{
 vi.mocked(generate).mockResolvedValue({...valid,alternative:'Дивіться https://example.com'} as never);
 await expect(draftThreadReply({id,username:'tutor.one',text:'Пост'})).rejects.toMatchObject({code:'GENERATION_INVALID'});
 vi.mocked(generate).mockResolvedValue({...valid,text:'Привіт @someone'} as never);
 await expect(draftThreadReply({id,username:'tutor.one',text:'Пост'})).rejects.toMatchObject({code:'GENERATION_INVALID'});
 expect(rows).not.toHaveBeenCalled();
});
it('routes opportunities to the thread reply prompt',async()=>{
 vi.mocked(one).mockResolvedValue({id,kind:'opportunity',username:'tutor.one',text:'Пост',post_id:null});
 await draftReply(id);
 expect(vi.mocked(generate).mock.calls[0][0]).toBe('thread-reply');
});
it('gives the thread reply only the Threads voice and checks both variants',()=>{
 const instruction=clientVoiceInstruction('thread-reply');
 expect(instruction).toContain(CLIENT_VOICE);
 for(const source of CLIENT_COMMUNICATION_SOURCES)expect(instruction).not.toContain(source.text);
 expect(clientVoiceErrors('thread-reply',{text:'Урок — це розмова.',alternative:'Друга думка.'}).some(e=>e.includes('без тире'))).toBe(true);
 expect(clientVoiceErrors('thread-reply',{text:'Урок це розмова.',alternative:'Друга — думка.'}).some(e=>e.includes('без тире'))).toBe(true);
});
it('offers reply examples that pass the comment checks',()=>{for(const example of SEED_REPLY_EXAMPLES){expect(commentErrors(example)).toEqual([]);expect(postTextErrors(example)).toEqual([]);expect([...example].length).toBeLessThanOrEqual(120);}});
