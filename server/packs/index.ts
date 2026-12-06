import { currentAccount } from '../account.js';
import type { ContentPack } from './types.js';
import { mimiaoUkPack } from './mimiao-uk.js';
import { mimiaoEnPack } from './mimiao-en.js';
import { zibaoEnPack, zibaoUkPack } from './zibao.js';
export type { ContentPack } from './types.js';
/** Pack of a key; throws for an unknown key. */
export function packFor(key: string): ContentPack {
  switch (key) {
    case 'mimiao-uk': return mimiaoUkPack();
    case 'mimiao-en': return mimiaoEnPack();
    case 'zibao-en': return zibaoEnPack();
    case 'zibao-uk': return zibaoUkPack();
    default: throw new Error(`Unknown content pack: ${key}`);
  }
}
/** Pack of the current account (the primary's outside a context, except in strict mode). Never call at module top level. */
export function pack(): ContentPack { return packFor(currentAccount().pack); }
