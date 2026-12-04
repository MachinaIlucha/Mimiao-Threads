import { Download, ImagePlus, Check, EyeOff } from 'lucide-react';
import { useData, useAction, number, time } from '../api';
import { PageHeading, Empty, Busy, ErrorMessage, External, Badge, CopyButton } from '../components';
import { toPostJson, toPostMd, slugFor, plain, type InstagramBrief, type InstagramSource } from '../../shared/instagram';
function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
export function Instagram() {
  const { data, error, isPending } = useData<any[]>('/instagram'), action = useAction();
  return <>
    <PageHeading eyebrow="INSTAGRAM ИЗ ЛУЧШИХ ПОСТОВ" title="Что взять в Instagram" description="Каждый понедельник студия берёт три самых просматриваемых поста Threads за две недели и готовит бриф для Instagram. Публикуете вы сами через навык Instagram.">
      <button onClick={() => action.mutate({ path: '/jobs/instagram' })} disabled={action.isPending}><ImagePlus size={16} /> Подготовить из лучших постов</button>
    </PageHeading>
    <ErrorMessage error={error || action.error} />
    {action.isSuccess && <p className="success-note">Задача поставлена. Брифы появятся через несколько минут.</p>}
    {isPending ? <Busy /> : error ? null : !data?.length
      ? <Empty title="Брифов пока нет">Брифы появятся, когда у постов будут замеры старше суток.</Empty>
      : <div className="discussion-list">{data.map(b => <BriefCard key={b.id} item={b} />)}</div>}
  </>;
}
function BriefCard({ item }: { item: any }) {
  const brief = item.content as InstagramBrief;
  const source: InstagramSource = { text: item.text, format: item.format, theme: item.theme, permalink: item.permalink, published_at: item.published_at, views: item.views, likes: item.likes, replies: item.replies };
  const action = useAction();
  const setStatus = (status: string) => action.mutate({ path: `/instagram/${item.id}`, method: 'PATCH', body: { status } });
  return <article className="panel reply-card">
    <div className="inline">
      <Badge value={item.status} />
      <strong>{brief.type === 'one-thought' ? 'Одна мысль' : 'Мини-карусель'}</strong>
      <span className="muted">{brief.rubric} · {time(item.published_at)} · просмотров {number(item.views)}, ответов {number(item.replies)}</span>
      {item.permalink && <External href={item.permalink}>Пост в Threads</External>}
    </div>
    <blockquote>{item.text}</blockquote>
    <ol className="brief-slides">{brief.slides.map((s, i) => <li key={i}><strong>{plain(s.headline)}</strong> {s.body}<br /><small className="muted">Визуал: {s.visual}</small></li>)}</ol>
    <p className="hint">Stories</p>
    <ol className="brief-slides">{brief.stories.map((s, i) => <li key={i}><strong>{plain(s.headline)}</strong> {s.body}{s.sticker !== 'none' && <small className="muted"> · стикер: {s.sticker}{s.options.length ? ` (${s.options.join(' / ')})` : ''}</small>}</li>)}</ol>
    <p className="hint">Подпись</p>
    <pre className="voice-source-text" tabIndex={0} aria-label="Подпись">{brief.caption}</pre>
    {brief.facts.length > 0 && <div className="info-note"><span>Проверьте факты перед публикацией: {brief.facts.join('; ')}</span></div>}
    <div className="card-actions">
      <CopyButton text={brief.caption} label="Копировать подпись" />
      <button aria-label={`Скачать post.json: ${slugFor(source)}`} onClick={() => download(slugFor(source) + '.post.json', JSON.stringify(toPostJson(brief, source), null, 2), 'application/json')}><Download size={15} /> post.json</button>
      <button aria-label={`Скачать POST.md: ${slugFor(source)}`} onClick={() => download(slugFor(source) + '.POST.md', toPostMd(brief, source), 'text/markdown')}><Download size={15} /> POST.md</button>
      <button disabled={item.status === 'used'} onClick={() => setStatus('used')}><Check size={15} /> Использован</button>
      <button onClick={() => setStatus('dismissed')}><EyeOff size={15} /> Скрыть</button>
    </div>
    <ErrorMessage error={action.error} />
  </article>;
}
