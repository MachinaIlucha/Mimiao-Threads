import { it, expect, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { readXCards, toXCard, xCount, xViews } from '../server/browser/x/reader';

const html = `<main>
<article data-testid="tweet"><div data-testid="User-Name">Zibao</div>
<a href="/Zibao_App/status/111"><time datetime="2026-12-07T10:00:00.000Z">1h</time></a>
<div data-testid="tweetText">First line <img alt="🙂"><br>Second line</div>
<div data-testid="tweetPhoto"><img src="a.jpg"></div>
<div role="link"><a href="/other/status/999"><time datetime="2026-12-01T10:00:00.000Z">x</time></a><div data-testid="tweetText">Quoted</div><div data-testid="tweetPhoto"><img src="q.jpg"></div></div>
<button data-testid="reply" aria-label="3 Replies. Reply"></button><button data-testid="retweet" aria-label="Repost"></button><button data-testid="like" aria-label="1.2K Likes. Like"></button>
<a href="/Zibao_App/status/111/analytics" aria-label="1,234 views. View post analytics"></a></article>
<article data-testid="tweet"><div data-testid="socialContext">You reposted</div><a href="/someone/status/222"><time datetime="2026-12-07T09:00:00.000Z">2h</time></a><div data-testid="tweetText">Other</div></article>
<h2>Discover more</h2>
<article data-testid="tweet"><a href="/stranger/status/333"><time datetime="2026-12-07T08:00:00.000Z">3h</time></a><div data-testid="tweetText">Stranger</div></article>
</main>`;

it('reads rendered X cards and skips quoted posts', () => {
  const dom = new JSDOM(html, { url: 'https://x.com/Zibao_App' });
  vi.stubGlobal('document', dom.window.document);
  vi.stubGlobal('Node', dom.window.Node);
  try {
    const cards = readXCards();
    expect(cards.map(c => c.id)).toEqual(['111', '222', '333']);
    expect(cards[0]).toMatchObject({ author: 'Zibao_App', id: '111', text: 'First line 🙂\nSecond line', images: 1, repost: false, afterDiscover: false, counts: { reply: '3 Replies. Reply', retweet: 'Repost', like: '1.2K Likes. Like', views: '1,234 views. View post analytics' } });
    expect(cards[1].repost).toBe(true);
    expect(cards[2].afterDiscover).toBe(true);
    expect(toXCard(cards[0])).toMatchObject({ author: 'zibao_app', replies: 3, reposts: 0, likes: 1200, views: 1234, shares: null });
  } finally { vi.unstubAllGlobals(); dom.window.close(); }
});
it('parses counts and views', () => {
  expect(xCount(null)).toBeNull();
  expect(xCount('Like')).toBe(0);
  expect(xCount('12 Likes. Like')).toBe(12);
  expect(xViews(null)).toBeNull();
  expect(xViews('View post analytics')).toBeNull();
  expect(xViews('3 views')).toBe(3);
});
