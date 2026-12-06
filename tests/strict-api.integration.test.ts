import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../server/config';
import { migrate } from '../server/migrate';
import { createApp } from '../server/app';
import { setStrictAccountContext } from '../server/account';

let app: Awaited<ReturnType<typeof createApp>>;
beforeAll(async () => { expect(new URL(config.databaseUrl).pathname).toBe('/studio_test'); await migrate(); app = await createApp(); await app.ready(); setStrictAccountContext(true); });
afterAll(async () => { setStrictAccountContext(false); await app.close(); });
let loginIp = 100;
async function login() { const r = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: `127.0.1.${++loginIp}`, headers: { origin: config.publicUrl }, payload: { password: 'integration-password' } }); expect(r.statusCode).toBe(200); return { cookie: r.headers['set-cookie']!.toString().split(';')[0], origin: config.publicUrl, 'x-csrf-token': r.json().csrf as string }; }

describe('strict account context over HTTP', () => {
 it('login, settings, pause and operations work in strict mode', async () => {
  const headers = await login();
  const settings = await app.inject({ method: 'GET', url: '/api/settings', headers });
  expect(settings.statusCode).toBe(200);
  expect(typeof settings.json().paused).toBe('boolean');
  expect((await app.inject({ method: 'POST', url: '/api/pause', headers, payload: { paused: settings.json().paused } })).statusCode).toBe(200);
  const ops = await app.inject({ method: 'GET', url: '/api/operations', headers });
  expect(ops.statusCode).toBe(200);
  expect(Array.isArray(ops.json().heartbeats)).toBe(true);
  const list = await app.inject({ method: 'GET', url: '/api/accounts', headers });
  expect(list.statusCode).toBe(200);
  expect(list.json()[0]).toMatchObject({ key: 'mimiao-threads', enabled: true, supported: true });
 });
 it('an inactive account header is refused', async () => {
  const headers = await login();
  expect((await app.inject({ method: 'GET', url: '/api/settings', headers: { ...headers, 'x-studio-account': 'zibao-threads' } })).statusCode).toBe(409);
  expect((await app.inject({ method: 'GET', url: '/api/settings', headers: { ...headers, 'x-studio-account': 'nope' } })).statusCode).toBe(400);
 });
 it('logout works in strict mode', async () => {
  const headers = await login();
  expect((await app.inject({ method: 'POST', url: '/api/auth/logout', headers })).statusCode).toBe(200);
 });
});
