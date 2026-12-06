import { useData } from '../api';
import { Busy } from '../components';
import type { VoiceInfo } from '../../shared/types';
import { CLIENT_COMMUNICATION_SOURCES } from '../../shared/client-communication-sources';

export function VoiceGuide() {
  const voice = useData<VoiceInfo>('/voice');
  const total = CLIENT_COMMUNICATION_SOURCES.reduce((sum, source) => sum + [...source.text].length, 0);
  if (!voice.data) return <Busy />;
  return <section className="panel form-panel voice-guide">
    <span className="eyebrow">ГОЛОС И ФОРМАТЫ</span>
    <h2>Как пишутся посты</h2>
    <p className="muted">Каждый пост пишется по брифу: формат, ситуация из матрицы тем, угол, начало и концовка. Тему и угол выбирает студия, а не модель, поэтому одна ситуация не возвращается через пару дней. DeepSeek пишет два варианта, редактор выбирает лучший, второй остаётся альтернативой.</p>
    <h3>Форматы</h3>
    {voice.data.formats.map(format => <details key={format.key} className="voice-source">
      <summary>{format.label} <span className="muted">· от {format.min} до {format.max} знаков</span></summary>
      <p className="hint">{format.rule}</p>
    </details>)}
    <details className="voice-source">
      <summary>Голос {voice.data.product} для постов и ответов</summary>
      <p className="voice-adaptation">{voice.data.voice}</p>
    </details>
    {voice.data.sourcesShown && <>
    <h3>Исходники для ответов в обсуждениях</h3>
    <div className="inline voice-source-count"><span className="badge scheduled">{CLIENT_COMMUNICATION_SOURCES.length} полных документа</span><span className="muted">{total.toLocaleString('ru-RU')} символов</span></div>
    <p className="muted">Эти документы получает только черновик ответа в обсуждениях. Посты их не получают: длинные материалы о кампаниях и продажах уводили посты в сторону.</p>
    {CLIENT_COMMUNICATION_SOURCES.map(source => <details key={source.id} className="voice-source">
      <summary>{source.title} <span className="muted">· {[...source.text].length.toLocaleString('ru-RU')} символов</span></summary>
      <p className="hint">{source.source} · снимок от {source.capturedAt}. Текст сохранён без сокращений и перевода.</p>
      <pre className="voice-source-text" tabIndex={0} aria-label={source.title}>{source.text}</pre>
    </details>)}
    </>}
    <p className="hint">Изменения матрицы тем и правил форматов подключаются обновлением студии.</p>
  </section>;
}
