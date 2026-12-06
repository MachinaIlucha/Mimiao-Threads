import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { PRIMARY, currentAccount, registerSupportedPack, registerSupportedPlatform, setAccounts, setStrictAccountContext, type Account } from '../server/account';
import { accountContextHook } from '../server/account-http';

const Z: Account = { ...PRIMARY, key: 'zibao-threads', handle: 'zibao.test', pack: 'zibao-en', schema: 'acct_zibao_threads', browserProfile: 'zibao', lockSlot: 2, cronOffset: 5, slotOffsetMinutes: 30, enabled: true, provisionError: null };
const D: Account = { ...Z, key: 'zibao-x', platform: 'x', schema: 'acct_zibao_x', lockSlot: 3, enabled: false };
const N: Account = { ...Z, key: 'mimiao-x', platform: 'x', pack: 'mimiao-en', schema: 'acct_mimiao_x', lockSlot: 1, enabled: true };
let app: FastifyInstance;

beforeAll(async () => {
 registerSupportedPack('zibao-en'); registerSupportedPlatform('threads'); setAccounts([PRIMARY, Z, D, N]);
 app = Fastify();
 app.addHook('preHandler', accountContextHook);
 app.get('/api/probe', async () => ({ key: currentAccount().key }));
 app.post('/api/probe', async req => { await new Promise(r => setTimeout(r, 5)); return { key: currentAccount().key, body: req.body }; });
 app.get('/api/auth/session', async () => ({ key: currentAccount().key }));
 app.get('/api/accounts', async () => ({ key: currentAccount().key }));
 await app.ready();
});
afterAll(async () => { setStrictAccountContext(false); await app.close(); });

describe('account http context', () => {
 it('requests without the header run as the primary account', async () => {
  const res = await app.inject({ method: 'GET', url: '/api/probe' });
  expect(res.statusCode).toBe(200);
  expect(res.json().key).toBe('mimiao-threads');
 });
 it('a POST with a JSON body keeps the requested account in the handler', async () => {
  const res = await app.inject({ method: 'POST', url: '/api/probe', headers: { 'x-studio-account': 'zibao-threads' }, payload: { a: 1 } });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ key: 'zibao-threads', body: { a: 1 } });
 });
 it('an unknown or malformed account is rejected with 400', async () => {
  expect((await app.inject({ method: 'GET', url: '/api/probe', headers: { 'x-studio-account': 'nope' } })).statusCode).toBe(400);
  expect((await app.inject({ method: 'GET', url: '/api/probe', headers: { 'x-studio-account': 'Bad Key!' } })).statusCode).toBe(400);
 });
 it('a disabled account is rejected with 409', async () => {
  expect((await app.inject({ method: 'GET', url: '/api/probe', headers: { 'x-studio-account': 'zibao-x' } })).statusCode).toBe(409);
 });
 it('an account without a registered platform is rejected with 409', async () => {
  expect((await app.inject({ method: 'GET', url: '/api/probe', headers: { 'x-studio-account': 'mimiao-x' } })).statusCode).toBe(409);
 });
 it('session and registry endpoints ignore a stale header', async () => {
  for (const url of ['/api/auth/session', '/api/accounts']) {
   const res = await app.inject({ method: 'GET', url, headers: { 'x-studio-account': 'nope' } });
   expect(res.statusCode).toBe(200);
   expect(res.json().key).toBe('mimiao-threads');
  }
 });
 it('GET may pass the account in the query, POST may not', async () => {
  expect((await app.inject({ method: 'GET', url: '/api/probe?account=zibao-threads' })).json().key).toBe('zibao-threads');
  expect((await app.inject({ method: 'POST', url: '/api/probe?account=zibao-threads', payload: {} })).json().key).toBe('mimiao-threads');
 });
 it('handlers run inside a context in strict mode', async () => {
  setStrictAccountContext(true);
  const get = await app.inject({ method: 'GET', url: '/api/probe' });
  expect(get.statusCode).toBe(200);
  expect(get.json().key).toBe('mimiao-threads');
  const post = await app.inject({ method: 'POST', url: '/api/probe', headers: { 'x-studio-account': 'zibao-threads' }, payload: { a: 1 } });
  expect(post.json().key).toBe('zibao-threads');
 });
});
