import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { readFile } from 'node:fs/promises';
import { pool } from '../server/db';
import { migrate } from '../server/migrate';
import { config } from '../server/config';
import { settings } from '../server/services/state';
import { defaults } from '../server/defaults';
import { packFor } from '../server/packs/index';

const FILE = new URL('../server/migrations/022_owner_voice.sql', import.meta.url);
const RESTORE = `UPDATE settings SET value=jsonb_set(value,'{voice}',(SELECT details->'previousVoice' FROM operations WHERE kind='voice' AND details ? 'previousVoice' ORDER BY created_at DESC LIMIT 1)),updated_at=now() WHERE id=1;`;

let migration = '';
let before: unknown;
beforeAll(async () => {
  expect(new URL(config.databaseUrl).pathname).toBe('/studio_test');
  await migrate();
  migration = await readFile(FILE, 'utf8');
  before = (await pool.query('SELECT value FROM settings WHERE id=1')).rows[0]?.value;
});
afterAll(async () => {
  if (before) await pool.query('UPDATE settings SET value=$1::jsonb WHERE id=1', [JSON.stringify(before)]);
  await pool.query(`DELETE FROM operations WHERE kind='voice'`);
  await pool.end();
});

const voiceRows = async () => (await pool.query(`SELECT details FROM operations WHERE kind='voice'`)).rows;

describe('migration 022 owner voice', () => {
  it('replaces the primary note and keeps the old one in the journal', async () => {
    await pool.query(`UPDATE settings SET value=jsonb_set(value,'{voice}',to_jsonb($1::text)) WHERE id=1`, ['Старий голос']);
    await pool.query(`DELETE FROM operations WHERE kind='voice'`);
    await pool.query(migration);
    expect((await settings()).voice).toBe(defaults.voice);
    const logged = await voiceRows();
    expect(logged).toHaveLength(1);
    expect(logged[0].details.previousVoice).toBe('Старий голос');
  });

  it('is idempotent', async () => {
    await pool.query(migration);
    expect(await voiceRows()).toHaveLength(1);
    expect((await settings()).voice).toBe(defaults.voice);
  });

  it('the documented restore statement brings the old note back', async () => {
    await pool.query(RESTORE);
    expect((await settings()).voice).toBe('Старий голос');
    if (before) await pool.query('UPDATE settings SET value=$1::jsonb WHERE id=1', [JSON.stringify(before)]);
  });

  it('leaves another product\'s schema alone and updates an old English Mimiao default', async () => {
    const client = await pool.connect();
    try {
      await client.query('CREATE SCHEMA IF NOT EXISTS acct_voice_test');
      await client.query('SET search_path TO acct_voice_test');
      await client.query('CREATE TABLE settings (id integer PRIMARY KEY, value jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())');
      await client.query('CREATE TABLE operations (id bigserial PRIMARY KEY, kind text, status text, message text, details jsonb, created_at timestamptz DEFAULT now())');
      await client.query(`INSERT INTO settings(id,value) VALUES(1,'{"voice":"Zibao voice"}'::jsonb)`);
      await client.query(migration);
      expect((await client.query('SELECT value->>\'voice\' AS voice FROM settings WHERE id=1')).rows[0].voice).toBe('Zibao voice');
      expect((await client.query('SELECT count(*)::int AS n FROM operations')).rows[0].n).toBe(0);

      const oldDefault = /\$old\$([\s\S]*?)\$old\$/.exec(migration)![1];
      await client.query(`UPDATE settings SET value=jsonb_set(value,'{voice}',to_jsonb($1::text)) WHERE id=1`, [oldDefault]);
      await client.query(migration);
      expect((await client.query('SELECT value->>\'voice\' AS voice FROM settings WHERE id=1')).rows[0].voice).toBe(packFor('mimiao-en').settingsDefaults().voice);
      const ops = (await client.query('SELECT details FROM operations')).rows;
      expect(ops).toHaveLength(1);
      expect(ops[0].details.previousVoice).toBe(oldDefault);
    } finally {
      await client.query('DROP SCHEMA acct_voice_test CASCADE');
      await client.query('RESET search_path');
      client.release();
    }
  });
});
