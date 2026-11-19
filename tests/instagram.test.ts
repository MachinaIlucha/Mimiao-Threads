import { describe, it, expect } from 'vitest';
import { briefErrors, toPostJson, toPostMd, type InstagramBrief, type InstagramSource } from '../shared/instagram';
const caption = 'Коли батьки просять знижку, важко не поступитися. Ми зібрали кілька думок власників шкіл про те, як тримати ціну й не втрачати довіру. Розкажіть, як вирішуєте це ви: тримаєте ціну чи даєте знижку? Нам цікаво почути різні історії, бо кожна школа має свій досвід розмови з батьками про гроші. Пишіть у коментарях, а ми зберемо найкращі поради. #crmдляшколи #приватнашкола';
const valid = (): InstagramBrief => ({
  type: 'mini-carousel',
  rubric: 'Розмова з власниками',
  slides: [
    { headline: 'Батьки просять [[знижку]]', body: 'Що робити, коли родина просить менше платити за навчання.', visual: 'Власниця школи говорить з батьками при денному світлі' },
    { headline: 'Ціна це [[повага]] до вчителів', body: 'Знижка для одних означає менше для всіх.', visual: 'Вчителька за столом з зошитами' },
    { headline: 'Є [[розстрочка]] замість знижки', body: 'Розділіть оплату на частини й збережіть ціну.', visual: 'Мімі біла кішка біля ноутбука' },
    { headline: 'А як [[вирішуєте]] ви?', body: 'Розкажіть у коментарях.', visual: 'Людина пише відповідь на телефоні' },
  ],
  caption,
  stories: [
    { headline: 'Просять [[знижку]]', body: 'Що б ви зробили?', sticker: 'none', options: [] },
    { headline: 'Що [[обираєте]]', body: 'Проголосуйте.', sticker: 'poll', options: ['Тримаю ціну', 'Даю знижку'] },
  ],
  alt: ['Слайд 1', 'Слайд 2', 'Слайд 3', 'Слайд 4'],
  facts: [],
});
const source: InstagramSource = { text: 'Батьки просять знижку\nДругий рядок', format: 'story', theme: 'payment-delay', permalink: 'https://www.threads.com/@mimiao.crm/post/ABC', published_at: '2026-11-18T10:00:00Z', views: 300, likes: 12, replies: 4 };
describe('instagram brief rules', () => {
  it('accepts a brief that follows the copy rules', () => {
    expect(briefErrors(valid())).toEqual([]);
  });
  it('reports headline, accent, poll, dash and hashtag problems', () => {
    const brief = valid();
    brief.slides[0]!.headline = 'Батьки часто просять у школи знижку на навчання';
    brief.stories[1]!.sticker = 'none';
    brief.caption = 'Знижка — це складно. #crmдляшколи';
    const errors = briefErrors(brief);
    expect(errors).toContain('slides[0].headline: 8 слов, нужно от 2 до 6');
    expect(errors).toContain('slides[0].headline: нужно ровно одно выделение [[...]]');
    expect(errors).toContain('stories: последний кадр опрос с двумя вариантами');
    expect(errors).toContain('Тексты без тире: перепишите фразы');
    expect(errors).toContain('caption: два или три хештега');
  });
  it('rejects links and account mentions outside an allowed caption link', () => {
    const slideMessage = 'Без ссылок и упоминаний аккаунтов в слайдах, Stories и фактах';
    const captionMessage = 'caption: ссылки только на mimiao.online, без упоминаний аккаунтов';
    const slide = valid();
    slide.slides[0]!.body = 'Дивіться https://example.com';
    expect(briefErrors(slide)).toContain(slideMessage);
    const bad = valid();
    bad.caption = 'Деталі https://example.com #crmдляшколи #приватнашкола';
    expect(briefErrors(bad)).toContain(captionMessage);
    const ok = valid();
    ok.caption = 'Деталі https://mimiao.online/th #crmдляшколи #приватнашкола';
    const errors = briefErrors(ok);
    expect(errors).not.toContain(slideMessage);
    expect(errors).not.toContain(captionMessage);
  });
  it('checks the slide count of each type', () => {
    const one = valid();
    one.type = 'one-thought';
    one.slides = one.slides.slice(0, 2);
    one.alt = one.alt.slice(0, 2);
    expect(briefErrors(one)).toContain('slides: нужно 1 слайд');
    const carousel = valid();
    carousel.slides = carousel.slides.slice(0, 3);
    carousel.alt = carousel.alt.slice(0, 3);
    expect(briefErrors(carousel)).toContain('slides: нужно 4 или 5 слайдов');
  });
  it('builds a renderer skeleton', () => {
    const brief = valid();
    const post = toPostJson(brief, source) as any;
    expect(post.slug).toBe('2026-11-18-payment-delay');
    expect(post).not.toHaveProperty('goal');
    expect(post.slides).toHaveLength(4);
    brief.slides.forEach((s, i) => expect(post.slides[i]).toEqual({ template: 'compose', layout: 'top-text', headline: s.headline, body: s.body, dominant: { kind: 'type-only' } }));
    expect(post.stories.at(-1)).toMatchObject({ template: 'sticker-space' });
    expect(post.poll.options).toEqual(['Тримаю ціну', 'Даю знижку']);
    expect(post.visualNotes).toHaveLength(4);
    expect((toPostJson(brief, { ...source, format: 'product' }) as any).goal).toBe('ad');
  });
  it('writes a POST.md draft', () => {
    const brief = valid();
    const md = toPostMd(brief, source);
    expect(md).toContain('## Слайды');
    expect(md).toContain('| 1 | Батьки просять [[знижку]] |');
    expect(md).toContain('```\n' + caption + '\n```');
    expect(md).toContain('## Факты для проверки\n\nУтверждений о продукте нет.');
    brief.slides[0]!.body = 'Ціна | знижка';
    expect(toPostMd(brief, source)).toContain('Ціна \\| знижка');
    brief.caption = 'Код ```js``` у підписі';
    expect(toPostMd(brief, source)).toContain("Код '''js''' у підписі");
  });
});
