import { browserPublishError } from '../browser/publisher.js';
import { xHandle, xStatusId } from '../browser/x/evidence.js';
import { checkXSession } from '../browser/x/session.js';
import { publishOnX, reconcileXBatch, xCheckComposers } from '../browser/x/publisher.js';
import { readXMetrics, readXFollowerCount, readXComments, searchXRecent, readOwnXReplies, readXPostPage, commentOnX } from '../browser/x/activity.js';
import type { PlatformAdapter } from './types.js';
let built: PlatformAdapter | undefined;
export function xPlatform(): PlatformAdapter {
 return built ??= {
  key: 'x',
  self: () => xHandle().toLowerCase(),
  postCode: url => xStatusId(url),
  checkSession: () => checkXSession(),
  publish: (post, beforeSend) => publishOnX(post, beforeSend),
  reconcileBatch: attempts => reconcileXBatch(attempts),
  publishError: () => browserPublishError(),
  checkComposers: () => xCheckComposers(),
  readMetrics: n => readXMetrics(n),
  readFollowerCount: () => readXFollowerCount(),
  readComments: url => readXComments(url),
  searchRecent: k => searchXRecent(k),
  readOwnReplies: () => readOwnXReplies(),
  readPostPage: url => readXPostPage(url),
  comment: (url, text, beforeSend) => commentOnX(url, text, beforeSend),
 };
}
