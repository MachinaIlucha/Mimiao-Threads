import { currentAccount, type PlatformKey } from '../account.js';
import type { PlatformAdapter } from './types.js';
import { threadsPlatform } from './threads.js';
import { xPlatform } from './x.js';
export type { PlatformAdapter, PublishAttempt } from './types.js';
export function platformFor(key: PlatformKey): PlatformAdapter { return key === 'x' ? xPlatform() : threadsPlatform(); }
/** Adapter of the current account's platform. Never call at module top level. */
export function platform(): PlatformAdapter { return platformFor(currentAccount().platform); }
