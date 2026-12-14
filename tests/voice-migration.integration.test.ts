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
/** The production note of @mimiao.crm, shortened: the tone sentence stands between rules that must survive. */
const KEPT_BEFORE = 'Українська мова. Автор Ілля, засновник і розробник Mimiao, не викладач і не експерт з педагогіки.';
const KEPT_AFTER = 'Знижку й адресу сайту можна згадати тільки в дописі формату Mimiao: mimiao.online/th для репетиторів і викладачів, mimiao.online для власників шкіл. Щонайменше сім із десяти дописів дня звернені до репетиторів.';

let migration = '', toneOld = '', toneNew = '', ukOld = '', enOld = '';
let before: unknown;
const quoted = (tag: string) => new RegExp(`\\$${tag}\\$([\\s\\S]*?)\\$${tag}\\$`).exec(migration)![1];
const setVoice = (voice: string) => pool.query(`UPDATE settings SET value=jsonb_set(value,'{voice}',to_jsonb($1::text)) WHERE id=1`, [voice]);
const voiceRows = async () => (await pool.query(`SELECT details FROM operations WHERE kind='voice'`)).rows;
const clearJournal = () => pool.query(`DELETE FROM operations WHERE kind='voice'`);

beforeAll(async () => {
  expect(new URL(config.databaseUrl).pathname).toBe('/studio_test');
  await migrate();
  migration = await readFile(FILE, 'utf8');
  toneOld = quoted('toneold'); toneNew = quoted('tonenew'); ukOld = quoted('ukold'); enOld = quoted('old');
  before = (await pool.query('SELECT value FROM settings WHERE id=1')).rows[0]?.value;
});
afterAll(async () => {
  if (before) await pool.query('UPDATE settings SET value=$1::jsonb WHERE id=1', [JSON.stringify(before)]);
  await clearJournal();
  await pool.end();
});

describe('migration 022 owner voice', () => {
  it('replaces only the tone sentence of an edited note and keeps the old note in the journal', async () => {
    const production = `${KEPT_BEFORE} ${toneOld} ${KEPT_AFTER}`;
    await setVoice(production);
    await clearJournal();
    await pool.query(migration);
    const voice = (await settings()).voice;
    expect(voice).toBe(`${KEPT_BEFORE} ${toneNew} ${KEPT_AFTER}`);
    expect(voice).not.toContain('короткі абзаци');
    expect(voice).toContain('mimiao.online/th');
    const logged = await voiceRows();
    expect(logged).toHaveLength(1);
    expect(logged[0].details.previousVoice).toBe(production);
  });

  it('is idempotent', async () => {
    await pool.query(migration);
    expect(await voiceRows()).toHaveLength(1);
    expect((await settings()).voice).toBe(`${KEPT_BEFORE} ${toneNew} ${KEPT_AFTER}`);
  });

  it('the documented restore statement brings the old note back', async () => {
    await pool.query(RESTORE);
    expect((await settings()).voice).toBe(`${KEPT_BEFORE} ${toneOld} ${KEPT_AFTER}`);
  });

  it('turns the old Ukrainian default into the new default', async () => {
    await setVoice(ukOld);
    await clearJournal();
    await pool.query(migration);
    expect((await settings()).voice).toBe(defaults.voice);
    expect((await voiceRows())[0].details.previousVoice).toBe(ukOld);
  });

  it('does not touch a note it does not recognise', async () => {
    await setVoice('Власна нотатка без знайомих речень.');
    await clearJournal();
    await pool.query(migration);
    expect((await settings()).voice).toBe('Власна нотатка без знайомих речень.');
    expect(await voiceRows()).toHaveLength(0);
    if (before) await pool.query('UPDATE settings SET value=$1::jsonb WHERE id=1', [JSON.stringify(before)]);
  });

  it('leaves another product\'s schema alone and updates an old English Mimiao default', async () => {
    const client = await pool.connect();
    try {
      await client.query('DROP SCHEMA IF EXISTS acct_voice_test CASCADE');
      await client.query('CREATE SCHEMA acct_voice_test');
      await client.query('SET search_path TO acct_voice_test');
      await client.query('CREATE TABLE settings (id integer PRIMARY KEY, value jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())');
      await client.query('CREATE TABLE operations (id bigserial PRIMARY KEY, kind text, status text, message text, details jsonb, created_at timestamptz DEFAULT now())');
      await client.query(`INSERT INTO settings(id,value) VALUES(1,'{"voice":"Zibao voice"}'::jsonb)`);
      await client.query(migration);
      expect((await client.query(`SELECT value->>'voice' AS voice FROM settings WHERE id=1`)).rows[0].voice).toBe('Zibao voice');
      expect((await client.query('SELECT count(*)::int AS n FROM operations')).rows[0].n).toBe(0);

      await client.query(`UPDATE settings SET value=jsonb_set(value,'{voice}',to_jsonb($1::text)) WHERE id=1`, [enOld]);
      await client.query(migration);
      expect((await client.query(`SELECT value->>'voice' AS voice FROM settings WHERE id=1`)).rows[0].voice).toBe(packFor('mimiao-en').settingsDefaults().voice);
      const ops = (await client.query('SELECT details FROM operations')).rows;
      expect(ops).toHaveLength(1);
      expect(ops[0].details.previousVoice).toBe(enOld);
    } finally {
      await client.query('DROP SCHEMA IF EXISTS acct_voice_test CASCADE');
      await client.query('RESET search_path');
      client.release();
    }
  });
});
