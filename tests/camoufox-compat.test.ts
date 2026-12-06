import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// Production drives the browser through server/browser/camoufox.ts, which implements only goto, evaluate,
// waitForFunction and locator calls. Page methods outside that adapter work in tests but fail on the server.
it.each(['server/browser/discovery.ts', 'server/browser/insights-list.ts', 'server/browser/comments.ts', 'server/browser/insights.ts', 'server/browser/publisher.ts', 'server/browser/x/publisher.ts', 'server/browser/x/activity.ts', 'server/browser/x/session.ts', 'server/browser/x/reader.ts'])('uses only page methods the Camoufox adapter provides: %s', file => {
  expect(readFileSync(file, 'utf8')).not.toMatch(/\bpage\.(mouse|keyboard|waitForTimeout|waitForSelector|screenshot|reload|\$)/);
});
