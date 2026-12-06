import { useEffect, useState } from 'react';
import { Users, Power, LogIn, Unlock } from 'lucide-react';
import { useData, useAction, time } from '../api';
import { Busy, ErrorMessage } from '../components';
import type { AccountInfo } from '../../shared/types';

function AccountRow({ a }: { a: AccountInfo }) {
  const action = useAction();
  const [handle, setHandle] = useState(a.handle);
  // Follow the saved name when the list refreshes (another tab, a server change).
  useEffect(() => setHandle(a.handle), [a.handle]);
  const unchanged = handle.trim().replace(/^@/, '') === a.handle;
  const put = (body: { handle?: string; enabled?: boolean }) => action.mutate({ path: `/accounts/${a.key}`, method: 'PUT', body });
  return <div className="account-row">
    <strong>{a.label}</strong>
    {a.primary ? <span className="badge scheduled">Основной</span> : <span className={`badge ${a.enabled ? 'published' : 'draft'}`}>{a.enabled ? 'Включён' : 'Выключен'}</span>}
    {a.primary || a.enabled ? <span>@{a.handle}</span> : <form className="inline" onSubmit={e => { e.preventDefault(); put({ handle }); }}>
      <input aria-label={`Имя аккаунта ${a.label}`} placeholder={a.platform === 'x' ? 'имя в X без @' : 'имя в Threads без @'} value={handle} onChange={e => setHandle(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} />
      <button type="submit" disabled={action.isPending || unchanged}>Сохранить</button>
    </form>}
    {!a.primary && !a.enabled && <>
      <button type="button" disabled={action.isPending || !a.supported || !a.handle} onClick={() => put({ enabled: true })}><Power size={15} />Включить</button>
      {!a.supported && <p className="hint">Этот тип аккаунта появится в следующем обновлении студии.</p>}
      {a.supported && !a.handle && <p className="hint">Сначала сохраните имя аккаунта, потом включите его.</p>}
    </>}
    {!a.primary && a.enabled && <>
      <button disabled={action.isPending} onClick={() => put({ enabled: false })}><Power size={15} />Выключить</button>
      <button disabled={action.isPending} onClick={() => action.mutate({ path: `/accounts/${a.key}/login` })}><LogIn size={15} />Открыть окно входа</button>
    </>}
    {!a.primary && a.loginHoldUntil && <>
      <p className="hint" role="status">Браузер сервера закреплён за этим аккаунтом до {time(a.loginHoldUntil, { hour: '2-digit', minute: '2-digit' })}. Откройте окно браузера сервера и войдите в @{a.handle}.</p>
      <button disabled={action.isPending} onClick={() => action.mutate({ path: '/accounts/login-hold', method: 'DELETE' })}><Unlock size={15} />Отпустить браузер</button>
    </>}
    {a.provisionError && <p className="error-text">{a.provisionError}</p>}
    <ErrorMessage error={action.error} />
  </div>;
}

export function AccountsPanel() {
  const list = useData<AccountInfo[]>('/accounts');
  return <section className="panel accounts-panel">
    <span className="eyebrow"><Users size={14} /> АККАУНТЫ</span>
    <h2>Пять аккаунтов студии</h2>
    <p className="hint">Новый аккаунт включается на паузе. После входа в браузере сервера выберите аккаунт в боковом меню, нажмите «Проверить вход», затем снимите паузу.</p>
    {list.isPending ? <Busy /> : (list.data ?? []).map(a => <AccountRow key={a.key} a={a} />)}
    <ErrorMessage error={list.error} />
  </section>;
}
