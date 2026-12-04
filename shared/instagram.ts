import { z } from 'zod';
export const instagramBriefSchema = z.object({
  type: z.enum(['one-thought', 'mini-carousel']),
  rubric: z.string().min(1).max(60),
  slides: z.array(z.object({ headline: z.string().min(1).max(80), body: z.string().max(400), visual: z.string().max(300) })).min(1).max(5),
  caption: z.string().min(1).max(2200),
  stories: z.array(z.object({ headline: z.string().min(1).max(60), body: z.string().max(250), sticker: z.enum(['poll', 'question', 'link', 'none']), options: z.array(z.string().max(30)).max(2) })).min(2).max(3),
  alt: z.array(z.string().max(400)).min(1).max(5),
  facts: z.array(z.string().max(300)).max(10),
});
export type InstagramBrief = z.infer<typeof instagramBriefSchema>;
export interface InstagramSource { text: string; format: string | null; theme: string | null; permalink: string | null; published_at: string | null; views: number | null; likes: number | null; replies: number | null }

const ACCENT = /\[\[[^\]]+\]\]/g;
const DASH = /[‒-―⸺⸻]|(?:^|\s)[-‐‑](?=\s|$)|\d[-‐‑]\d/u;
const accents = (text: string) => (text.match(ACCENT) ?? []).length;

export function words(text: string): number {
  return text.replace(/\[\[|\]\]/g, '').trim().split(/\s+/).filter(Boolean).length;
}

export function plain(text: string): string {
  return text.replace(/\[\[|\]\]/g, '');
}

export function briefErrors(brief: InstagramBrief): string[] {
  const errors: string[] = [];
  if (brief.type === 'one-thought' && brief.slides.length !== 1) errors.push('slides: нужно 1 слайд');
  if (brief.type === 'mini-carousel' && ![4, 5].includes(brief.slides.length)) errors.push('slides: нужно 4 или 5 слайдов');
  brief.slides.forEach((slide, i) => {
    const count = words(slide.headline);
    if (count < 2 || count > 6) errors.push(`slides[${i}].headline: ${count} слов, нужно от 2 до 6`);
    if (accents(slide.headline) !== 1) errors.push(`slides[${i}].headline: нужно ровно одно выделение [[...]]`);
    if (words(slide.body) > 45) errors.push(`slides[${i}].body: больше 45 слов`);
  });
  if (brief.alt.length !== brief.slides.length) errors.push('alt: по одному тексту на слайд');
  brief.stories.forEach((story, i) => {
    const count = words(story.headline);
    if (count < 2 || count > 5) errors.push(`stories[${i}].headline: ${count} слов, нужно от 2 до 5`);
    if (accents(story.headline) !== 1) errors.push(`stories[${i}].headline: нужно ровно одно выделение [[...]]`);
    if (words(story.body) > 25) errors.push(`stories[${i}].body: больше 25 слов`);
  });
  const last = brief.stories.at(-1);
  if (!last || last.sticker !== 'poll' || last.options.filter(option => option.trim()).length !== 2) errors.push('stories: последний кадр опрос с двумя вариантами');
  const copy = [brief.caption, ...brief.slides.flatMap(s => [s.headline, s.body]), ...brief.stories.flatMap(s => [s.headline, s.body])];
  if (copy.some(text => DASH.test(text.replace(/https?:\/\/\S+/g, '')))) errors.push('Тексты без тире: перепишите фразы');
  const hashtags = (brief.caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;
  if (hashtags !== 2 && hashtags !== 3) errors.push('caption: два или три хештега');
  const LINK_OR_HANDLE = /https?:\/\/|www\.|\bt\.me\b|(?:^|\s)@[\w.]+/iu;
  const slideAndStoryCopy = [...brief.slides.flatMap(s => [s.headline, s.body, s.visual]), ...brief.stories.flatMap(s => [s.headline, s.body]), ...brief.facts];
  if (slideAndStoryCopy.some(text => LINK_OR_HANDLE.test(text))) errors.push('Без ссылок и упоминаний аккаунтов в слайдах, Stories и фактах');
  const badUrl = (brief.caption.match(/https?:\/\/\S+|www\.\S+/giu) ?? []).some(url => !url.startsWith('https://mimiao.online'));
  if (badUrl || /(?:^|\s)@[\w.]+/u.test(brief.caption)) errors.push('caption: ссылки только на mimiao.online, без упоминаний аккаунтов');
  return errors;
}

export function slugFor(source: InstagramSource): string {
  return `${(source.published_at ?? '').slice(0, 10) || 'draft'}-${(source.theme ?? source.format ?? 'post').toLowerCase().replace(/[^a-z0-9-]/g, '')}`;
}

export function toPostJson(brief: InstagramBrief, source: InstagramSource): Record<string, unknown> {
  const lastStory = brief.stories.at(-1);
  return {
    slug: slugFor(source), format: '4x5', frame: 'poster', ...(source.format === 'product' ? { goal: 'ad' } : {}),
    recipe: `Threads → Instagram: ${brief.type === 'one-thought' ? 'одна мысль' : 'мини-карусель'}; источник ${source.permalink ?? 'без ссылки'}`,
    topic: source.text.split('\n')[0]!.slice(0, 140),
    rubric: brief.rubric,
    slides: brief.slides.map(s => ({ template: 'compose', layout: 'top-text', headline: s.headline, body: s.body, dominant: { kind: 'type-only' } })),
    stories: brief.stories.map((s, i) => i === brief.stories.length - 1 && s.sticker === 'poll'
      ? { template: 'sticker-space', label: 'Опитування', headline: s.headline, body: s.body }
      : { template: 'compose', layout: 'stack', headline: s.headline, body: s.body, dominant: { kind: 'type-only' } }),
    caption: brief.caption,
    alt: brief.alt,
    visualNotes: brief.slides.map(s => s.visual),
    poll: lastStory?.sticker === 'poll' ? { question: plain(lastStory.headline), options: lastStory.options } : null,
    facts: brief.facts,
    source: { permalink: source.permalink, views: source.views, likes: source.likes, replies: source.replies },
  };
}

const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\r?\n|\r/g, ' ');

export function toPostMd(brief: InstagramBrief, source: InstagramSource): string {
  const kind = brief.type === 'one-thought' ? 'одна мысль' : 'мини-карусель';
  return [
    `# ${plain(brief.slides[0]!.headline)}`,
    [
      `Источник: ${source.permalink ?? 'без ссылки'} · просмотров ${source.views ?? '—'}, лайков ${source.likes ?? '—'}, ответов ${source.replies ?? '—'}`,
      `Тип: ${kind} · рубрика «${brief.rubric}»`,
      'Статус: черновик из Threads Studio, не опубликовано. Фото подбирает навык Instagram.',
    ].join('\n'),
    '## Слайды',
    ['| # | Заголовок | Текст | Визуал |', '|---|---|---|---|', ...brief.slides.map((s, i) => `| ${i + 1} | ${cell(s.headline)} | ${cell(s.body)} | ${cell(s.visual)} |`)].join('\n'),
    '## Подпись',
    `\`\`\`\n${brief.caption.replace(/```/g, "'''")}\n\`\`\``,
    '## Alt-тексты',
    brief.alt.map((text, i) => `${i + 1}. ${text}`).join('\n'),
    '## Stories',
    brief.stories.map((s, i) => `${i + 1}. ${s.headline} · ${s.body} · стикер: ${s.sticker}${s.options.length ? ` (${s.options.join(' / ')})` : ''}`).join('\n'),
    '## Факты для проверки',
    brief.facts.length ? brief.facts.map(fact => `- ${fact}`).join('\n') : 'Утверждений о продукте нет.',
  ].join('\n\n');
}
