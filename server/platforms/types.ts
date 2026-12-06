import type { PlatformKey } from '../account.js';
import type { Post } from '../../shared/types.js';
import type { BrowserPostEvidence } from '../browser/evidence.js';
import type { ListedInsight } from '../browser/insights-list.js';
import type { FoundComment } from '../browser/comments.js';
import type { FoundPost } from '../browser/discovery.js';
import type { BrowserCard } from '../browser/reader.js';
import type { CommentEvidence } from '../browser/commenter.js';
export interface PublishAttempt { post: Post; baseline: string[] | null; sentAt: string | null }
export interface PlatformAdapter {
 key: PlatformKey;
 /** The account's own handle as post cards show it (X: lower case). */
 self(): string;
 /** Post code of a permalink (Threads post code, X status id), or null when it is not a post URL of this platform. */
 postCode(permalink: string): string | null;
 /** Login check of the current account (job browser-check). */
 checkSession(): Promise<void>;
 publish(post: Post, beforeSend: (baseline: string[], sentAt: string) => Promise<void>): Promise<BrowserPostEvidence & { topic?: string | null }>;
 reconcileBatch(attempts: PublishAttempt[]): Promise<Map<string, BrowserPostEvidence>>;
 publishError(): Promise<void>;
 /** Dry-run checks of the post and reply composers (job browser-composer-check). */
 checkComposers(): Promise<void>;
 readMetrics(maxRows: number): Promise<ListedInsight[]>;
 readFollowerCount(): Promise<number | null>;
 readComments(permalink: string): Promise<FoundComment[]>;
 searchRecent(keyword: string): Promise<FoundPost[]>;
 /** Cards of the account's own replies feed, in page order. */
 readOwnReplies(): Promise<BrowserCard[]>;
 /** Cards on a post page: the post, then its replies. */
 readPostPage(url: string): Promise<BrowserCard[]>;
 comment(url: string, text: string, beforeSend: (sentAt: string) => Promise<void>): Promise<CommentEvidence | null>;
}
