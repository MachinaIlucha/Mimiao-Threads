import type { Page } from 'playwright';
import { config } from '../../config.js';
import { AppError } from '../../errors.js';
import { currentAccount } from '../../account.js';
import { releaseBrowserHold } from '../../browser-hold.js';
import { withBrowser, setBrowserStatus } from '../session.js';
import { THREADS_HOSTS } from '../evidence.js';
import { xHome, xHandle, X_HOSTS } from './evidence.js';
export async function assertOwnXAccount(page: Page) {
 const handle = xHandle();
 let host = ''; try { host = new URL(page.url()).hostname; } catch { host = ''; }
 if (!X_HOSTS.includes(host)) {
  await setBrowserStatus('login_required', `Откройте браузер сервера и войдите в X как @${handle}.`);
  throw new AppError(409, 'Браузер ожидает входа или проверки аккаунта на странице X.', 'BROWSER_LOGIN_REQUIRED');
 }
 const href = await page.locator('a[data-testid="AppTabBar_Profile_Link"]').first().getAttribute('href', { timeout: 12000 }).catch(() => null);
 const path = (href || '').split(/[?#]/)[0].replace(/^https:\/\/(?:www\.)?(?:x|twitter)\.com/i, '').toLowerCase();
 if (!handle || path !== `/${handle.toLowerCase()}`) {
  await setBrowserStatus('login_required', `Откройте браузер сервера и войдите в X как @${handle}. Проверки X выполняются вручную.`);
  throw new AppError(409, `Нет подтверждённой сессии X @${handle}. Нужен вход в браузере сервера.`, 'BROWSER_LOGIN_REQUIRED');
 }
 await setBrowserStatus('ready', `Вход в X @${handle} подтверждён. Публикации подчиняются расписанию и паузе аккаунта.`);
}
/** Moves the tab to X only from a blank page or a Threads page of the shared profile; login pages (x.com, instagram.com) are left alone. */
export async function ensureXPage(page: Page) {
 let host = ''; try { host = new URL(page.url()).hostname; } catch { host = ''; }
 if (page.url() === 'about:blank' || THREADS_HOSTS.includes(host)) await page.goto(xHome, { waitUntil: 'domcontentloaded' });
}
export async function checkXSession() {
 if (config.publishingMode !== 'browser') return;
 try {
  await withBrowser(async page => { await ensureXPage(page); await assertOwnXAccount(page); });
  await releaseBrowserHold(currentAccount().browserProfile);
 } catch (error) {
  if (!(error instanceof AppError) || error.code !== 'BROWSER_LOGIN_REQUIRED') await setBrowserStatus('error', 'Не удалось проверить браузер X. Проверьте менеджер профилей, окно входа и журнал worker.');
 }
}
