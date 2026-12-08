import type { Page } from 'playwright';
import { sql, one } from '../../db.js';
import { AppError } from '../../errors.js';
import { config } from '../../config.js';
import { pack } from '../../packs/index.js';
import { event } from '../../services/state.js';
import type { Post } from '../../../shared/types.js';
import { withBrowser } from '../session.js';
import { attachments } from '../publisher.js';
import { composerTextMatches, normalizeText, type BrowserPostEvidence } from '../evidence.js';
import { xHome, xHandle, xProfileUrl, xStatusUrl, matchingXPublication } from './evidence.js';
import { readXCardsOn, collectXCards } from './reader.js';
import { assertOwnXAccount } from './session.js';
const TWEET_TIME = 'article[data-testid="tweet"] a[href*="/status/"] time[datetime]';
// The compose page nests two role=dialog elements; only the inner one is the modal composer.
const COMPOSER_DIALOG = '[role="dialog"][aria-modal="true"]';
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
export async function openOwnXProfile(page: Page, { allowEmpty = false }: { allowEmpty?: boolean } = {}) {
 await page.goto(xProfileUrl(), { waitUntil: 'domcontentloaded' });
 await assertOwnXAccount(page);
 await page.locator('[data-testid="UserName"]').first().waitFor({ timeout: 20000 });
 const firstPost = page.locator(TWEET_TIME).first();
 if (allowEmpty) await firstPost.waitFor({ timeout: 8000 }).catch(() => undefined);
 else await firstPost.waitFor({ timeout: 30000 });
}
function own(cards: { author: string; repost: boolean; url: string; text: string; timestamp: string; images: number }[]): BrowserPostEvidence[] {
 const self = xHandle().toLowerCase();
 return cards.filter(c => c.author === self && !c.repost).map(c => ({ url: xStatusUrl(c.url) ?? '', text: c.text, timestamp: c.timestamp, images: c.images })).filter(e => e.url);
}
export async function readOwnXPosts(page: Page): Promise<BrowserPostEvidence[]> { return own(await readXCardsOn(page)); }
async function waitForXPublication(page: Page, text: string, baseline: string[], sentAt: string, mediaCount: number): Promise<BrowserPostEvidence | null> {
 const deadline = Date.now() + 20000;
 for (;;) {
  const match = matchingXPublication(await readOwnXPosts(page), text, baseline, sentAt, mediaCount);
  if (match) return match;
  const remaining = deadline - Date.now();
  if (remaining <= 0) return null;
  await pause(Math.min(1000, remaining));
 }
}
async function sendButtonReady(button: { count(): Promise<number>; isEnabled(): Promise<boolean>; getAttribute(name: string): Promise<string | null> }) {
 return await button.count() === 1 && await button.isEnabled() && await button.getAttribute('aria-disabled') !== 'true';
}
/** On a loaded server the compose dialog shows about 20 s before its editor (seen 2026-12-08). */
async function waitForXEditor(editor: { first(): { waitFor(options: { timeout: number }): Promise<void> } }) {
 await editor.first().waitFor({ timeout: 60000 });
}
export async function publishOnX(post: Post, beforeSend: (baseline: string[], sentAt: string) => Promise<void>): Promise<BrowserPostEvidence & { topic?: string | null }> {
 const files = await attachments(post.media_ids);
 const fresh = !(await one(sql`SELECT 1 AS found FROM posts WHERE status='published' AND root_id IS NULL LIMIT 1`));
 return withBrowser(async page => {
  await openOwnXProfile(page, { allowEmpty: fresh });
  const before = await readOwnXPosts(page);
  if (!fresh && !before.length) throw new AppError(409, 'Не удалось прочитать посты профиля X. Публикация остановлена до проверки интерфейса X.');
  const baseline = before.map(p => p.url);
  if (before.some(p => normalizeText(p.text) === normalizeText(post.text))) throw new AppError(409, 'Такой текст уже виден в профиле X. Проверьте, не опубликован ли пост вручную.');
  await page.goto(`${xHome}compose/post`, { waitUntil: 'domcontentloaded' });
  const dialog = page.locator(COMPOSER_DIALOG);
  await dialog.waitFor();
  const editor = dialog.locator('[data-testid="tweetTextarea_0"]');
  await waitForXEditor(editor);
  if (await editor.count() !== 1) throw new AppError(409, 'В окне нового поста X несколько полей. Нужна ручная проверка.');
  await editor.fill(post.text);
  if (files.length) {
   await dialog.locator('input[data-testid="fileInput"]').setInputFiles(files);
   // All previews must load before the final click; never degrade to text only.
   await page.waitForFunction(({ count }) => {
    const d = document.querySelector('[role="dialog"]'); if (!d) return false;
    const images = Array.from(d.querySelectorAll<HTMLImageElement>('[data-testid="attachments"] img'));
    return images.length === count && images.every(i => i.complete && i.naturalWidth > 0) && !d.querySelector('[role="progressbar"]');
   }, { count: files.length }, { timeout: 60000 });
  }
  if (!composerTextMatches(await editor.innerText(), post.text)) throw new AppError(409, 'Текст в браузере X не совпадает с постом');
  await assertOwnXAccount(page);
  const send = dialog.locator('[data-testid="tweetButton"]');
  if (!await sendButtonReady(send)) throw new AppError(409, 'X пока не разрешает отправку поста');
  const sentAt = new Date().toISOString();
  await beforeSend(baseline, sentAt); // Durable sending state BEFORE the only final click.
  await send.click({ timeout: 15000 });
  await dialog.waitFor({ state: 'hidden', timeout: 60000 });
  await openOwnXProfile(page, { allowEmpty: true });
  const match = await waitForXPublication(page, post.text, baseline, sentAt, files.length);
  if (!match) throw new AppError(409, 'Отправка в X выполнена, но результат ещё не подтверждён. Повторная отправка заблокирована.');
  return { ...match, topic: null };
 });
}
export async function reconcileXBatch(attempts: { post: Post; baseline: string[] | null; sentAt: string | null }[]): Promise<Map<string, BrowserPostEvidence>> {
 return withBrowser(async page => {
  await openOwnXProfile(page, { allowEmpty: true });
  const seen = own(await collectXCards(page, 12));
  const results = new Map<string, BrowserPostEvidence>();
  for (const { post, baseline, sentAt } of attempts) {
   if (!baseline || !sentAt) continue;
   const match = matchingXPublication(seen, post.text, baseline, sentAt, post.media_ids.length);
   if (match) results.set(post.id, match);
  }
  return results;
 });
}
async function discardXComposer(page: Page) {
 // Never matches the post button: only Close and the Discard confirmation are clicked.
 await page.locator(COMPOSER_DIALOG).locator('[data-testid="app-bar-close"]').first().click({ timeout: 5000 }).catch(() => {});
 await page.locator('[data-testid="confirmationSheetConfirm"]').first().click({ timeout: 5000 }).catch(() => {});
 await page.goto(xProfileUrl(), { waitUntil: 'domcontentloaded' }).catch(() => {});
}
/** Types text into a new-post composer, reads it back and discards it. Never clicks Post. */
export async function xComposerDryRun(text = pack().samples.composer): Promise<{ ok: boolean; typed: string }> {
 return withBrowser(async page => {
  await openOwnXProfile(page, { allowEmpty: true });
  let opened = false;
  try {
   await page.goto(`${xHome}compose/post`, { waitUntil: 'domcontentloaded' });
   const dialog = page.locator(COMPOSER_DIALOG);
   await dialog.waitFor();
   opened = true;
   const editor = dialog.locator('[data-testid="tweetTextarea_0"]');
   await waitForXEditor(editor);
   if (await editor.count() !== 1) throw new AppError(409, 'В окне нового поста X несколько полей. Нужна ручная проверка.');
   await editor.fill(text);
   const typed = await editor.innerText();
   return { ok: composerTextMatches(typed, text), typed };
  } finally { if (opened) await discardXComposer(page); }
 });
}
/** Types the reply sample under the account's newest own post, checks the inline reply button, clears the field. Never clicks Reply. */
export async function xReplyComposerDryRun(): Promise<{ ok: boolean; typed: string }> {
 return withBrowser(async page => {
  await openOwnXProfile(page, { allowEmpty: true });
  const latest = own(await readXCardsOn(page)).sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[0];
  if (!latest) throw new AppError(409, 'Своих постов в X ещё нет: поле ответа проверим после первой публикации.', 'NO_OWN_POST');
  await page.goto(latest.url, { waitUntil: 'domcontentloaded' });
  await page.locator(TWEET_TIME).first().waitFor({ timeout: 20000 });
  const editor = page.locator('[data-testid="tweetTextarea_0"]').first();
  const sample = pack().samples.reply;
  try {
   await editor.fill(sample);
   const typed = await editor.innerText();
   const button = (await page.locator('[data-testid="tweetButtonInline"]').count()) === 1;
   return { ok: composerTextMatches(typed, sample) && button, typed };
  } finally { await editor.fill('').catch(() => {}); await page.goto(xProfileUrl(), { waitUntil: 'domcontentloaded' }).catch(() => {}); }
 });
}
export async function xCheckComposers() {
 if (config.publishingMode !== 'browser') { await event('browser.composer', 'warning', 'Проверка ввода доступна только в режиме публикации через браузер.'); return; }
 const post = await xComposerDryRun();
 await event('browser.composer', post.ok ? 'success' : 'error', post.ok ? 'Ввод текста в X проверен: абзацы и эмодзи сохраняются. Пост не публиковался.' : 'Ввод текста в X искажает абзацы или эмодзи. Публикации с оформлением будут блокироваться до исправления.', { typed: post.typed.slice(0, 500) });
 let reply: { ok: boolean; typed: string };
 try { reply = await xReplyComposerDryRun(); }
 catch (error) { if (error instanceof AppError && error.code === 'NO_OWN_POST') { await event('browser.reply-composer', 'warning', error.message); return; } throw error; }
 await event('browser.reply-composer', reply.ok ? 'success' : 'error', reply.ok ? 'Поле ответа в X проверено: текст сохраняется, кнопка ответа найдена. Комментарий не публиковался.' : 'Поле ответа в X работает не так, как ожидалось. Автокомментарии будут пропускаться до исправления.', { typed: reply.typed.slice(0, 300) });
}
