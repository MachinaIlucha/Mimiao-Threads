import { Monitor,CheckCircle2,AlertCircle,RefreshCw,Type } from 'lucide-react';
import { time,useAction } from '../api';
import { ErrorMessage } from '../components';
export function BrowserConnection({state,handle,platform='threads'}:{state:any;handle:string;platform?:'threads'|'x'}){
 const action=useAction();
 const site=platform==='x'?'X':'Threads';
 const labels:Record<string,string>={ready:'Готов к публикации',login_required:`Нужен вход в ${site}`,starting:'Браузер запускается',offline:'Worker недоступен',attention:'Нужна проверка',error:'Ошибка браузера'};
 return <section className="panel connection-card">
  <div className="section-label"><Monitor size={24}/>{state?.state==='ready'?<CheckCircle2 className="green-text"/>:<AlertCircle className="muted"/>}</div>
  <h2>{state?.engine==='camoufox'?`${site} через Camoufox`:`${site} через браузер`}</h2><p>{labels[state?.state]||'Ожидаем браузер'}</p>
  <p className="hint">{state?.message||`Worker откроет отдельный браузер для @${handle}.`}</p>
  {state?.checked_at&&<p className="hint">Проверено: {time(state.checked_at)}</p>}
  <button disabled={action.isPending} onClick={()=>action.mutate({path:'/jobs/browser-check'})}><RefreshCw size={15}/>Проверить вход</button>
  <button disabled={action.isPending} onClick={()=>action.mutate({path:'/jobs/browser-composer-check'})}><Type size={15}/>Проверить ввод текста</button>
  <p className="hint">Проверка ввода печатает пример с абзацами и эмодзи в окне нового поста и в окне ответа, затем закрывает их без публикации. Результат появится в журнале операций.</p>
  <ErrorMessage error={action.error}/>
  <p className="hint">Тексты и фотографии публикуются по расписанию. После входа проверьте состояние и снимите общую паузу. Ошибка отдельного поста не останавливает очередь; неизвестный результат проверяется без повторной отправки.</p>
  <details><summary>Войти в браузер сервера</summary>
   <p>Браузер доступен только через защищённый SSH-туннель. Запустите на своём компьютере:</p>
   <code>ssh -N -L 6080:127.0.0.1:6080{state?.engine==='camoufox'?' -L 8000:127.0.0.1:8000':''} threads@173.242.59.9</code>
   {state?.engine==='camoufox'&&<p><a href="http://127.0.0.1:8000" target="_blank" rel="noreferrer">Менеджер профилей Camoufox</a>: войдите под owner с отдельным паролем панели. Каждый аккаунт работает в своём профиле браузера; одновременно открыт один профиль, студия переключает их сама. Для входа в другой аккаунт нажмите «Открыть окно входа» в списке аккаунтов.</p>}
   <p>Откройте <a href="http://127.0.0.1:6080/vnc.html" target="_blank" rel="noreferrer">окно браузера</a>, нажмите Connect и введите пароль удалённого окна. Войдите в @{handle}, затем нажмите «Проверить вход» здесь.</p>
   <p className="hint">Пароль окна хранится отдельно на VPS. Пароль Threads и коды вводятся только на странице Threads. Сессия сохраняется после перезапуска.</p>
  </details>
  <p className="hint">Просмотры, посещения профиля и подписки постов собираются из видимой статистики Threads без API. Импорт истории и ответы требуют API. Недоступные показатели остаются пустыми. Изменения интерфейса Threads могут потребовать обновления бота.</p>
 </section>;
}
