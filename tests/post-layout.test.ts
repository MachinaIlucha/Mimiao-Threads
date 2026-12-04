import { describe, expect, it, vi } from 'vitest';
import { layoutChangeErrors } from '../server/services/post-layout.js';

vi.mock('../server/db.js', async () => ({ sql: (await import('drizzle-orm')).sql, rows: vi.fn(), one: vi.fn(), transaction: vi.fn() }));
vi.mock('../server/providers/deepseek.js', () => ({ generate: vi.fn() }));
vi.mock('../server/services/state.js', () => ({ settings: vi.fn(), event: vi.fn() }));

const s = { forbidden: [] };
const original = 'Мама семикласника пише о 23:10 і просить перенести англійську на понеділок. Ви відповідаєте зранку, а вона вже домовилась з іншим репетитором. Чи пишете ви години відповіді у профілі?';
const laidOut = 'Мама семикласника пише о 23:10 і просить перенести англійську на понеділок. Ви відповідаєте зранку, а вона вже домовилась з іншим репетитором. 😅\n\nЧи пишете ви години відповіді у профілі? 🕙';

describe('layoutChangeErrors', () => {
  it('accepts a version that only adds emoji and paragraphs', () => expect(layoutChangeErrors(original, laidOut, s)).toEqual([]));
  it('rejects a changed word', () => expect(layoutChangeErrors(original, laidOut.replace('зранку', 'вранці'), s)).toContain('Изменены слова или знаки'));
  it('rejects a version without emoji', () => expect(layoutChangeErrors(original, original.replace('понеділок. ', 'понеділок.\n\n'), s)).toContain('Добавьте один уместный эмодзи по смыслу.'));
  it('rejects a leading emoji', () => expect(layoutChangeErrors(original, '😅 ' + original.replace('понеділок. ', 'понеділок.\n\n'), s)).toContain('Не начинайте пост с эмодзи.'));
});
