import type { Audience } from './themes.js';
import { pack } from '../packs/index.js';

/** Threads topic for every new thread (owner decision 2026-11-23: a topic shows the post to readers who do not follow
 * the account). These names exist as Threads topics: checked in the composer on 2026-11-23. */
export const TOPIC_BY_AUDIENCE: Readonly<Partial<Record<Audience, string>>> = { tutor: 'Репетитори', school: 'Власники Шкіл', both: 'Репетитори' };
/** Product notes speak to the paying audience. */
export const PRODUCT_TOPIC = 'Власники Шкіл';
/** Manual posts and posts without a known theme. */
export const DEFAULT_TOPIC = 'Власники Шкіл';

export function topicFor(post: { format?: string | null; theme?: string | null }): string {
  const p = pack();
  if (post.format === 'product') return p.productTopic;
  const theme = post.theme ? p.themeByKey(post.theme) : undefined;
  return theme ? (p.topicByAudience[theme.audience] ?? p.defaultTopic) : p.defaultTopic;
}

/** Threads takes one topic per post: 1 to 50 characters, no periods or ampersands. */
export function isValidTopic(value: string): boolean {
  const length = [...value].length;
  return length >= 1 && length <= 50 && !/[.&]/u.test(value);
}

/** Post-level fields of an API container: the text and, when valid, the topic (`topic_tag`). */
export function postFields(post: { text: string; format?: string | null; theme?: string | null }): Record<string, string> {
  const topic = topicFor(post);
  return isValidTopic(topic) ? { text: post.text, topic_tag: topic } : { text: post.text };
}
