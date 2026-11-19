# Architecture and operational invariants

Single owner, single Threads account. React/Vite frontend, Fastify API, PostgreSQL accessed through Drizzle SQL, pg-boss worker, persistent media, Caddy HTTPS. No dependency on the Mimiao CRM repository. A separate VPS is the intended deployment; no hosting purchase or production deployment is included.

## Trust boundaries

The browser is authenticated by a random HttpOnly session cookie; only its SHA-256 digest is stored. Every mutation requires an allowed Origin and session CSRF token. The owner password is scrypt-hashed. Threads credentials are encrypted with AES-256-GCM; DeepSeek credentials stay in the process environment. HTTP errors deliberately omit provider bodies and secret URLs. Session lifetime is seven days.

Public sources and ideas are untrusted model input, never executable instructions. Model output is validated with Zod, then editorial checks. Only known source URLs may be retained by daily generation. Factual self-assessment is a useful filter, not proof. Since the owner's decision of 2026-11-09, owner review is optional: generated posts publish by default, and the owner edits or cancels them before their time. Conservative knowledge and reversible editing remain necessary.

Generation requests include the JSON Schema derived from the same Zod validator after the voice instructions. Machine enum values remain untranslated, and empty arrays remain arrays. Responses are still validated without coercion; failed checks record issue paths/codes rather than raw provider output.

Public-copy generation uses the versioned [client communication voice](client-voice.md) for post briefs (`post-writer`), alternative text (`variant`) and reply drafts (`reply`). Only replies receive the three full communication sources. The writer's variants are checked per variant, while `variant` and `reply` responses are checked whole. Dash punctuation is rejected before returning generated copy; internal analytics/research language and existing manual posts remain unchanged. The adapted rules are shipped with the studio, without a runtime dependency on the CRM or local skill files.

Media IDs are server-generated UUIDs. Uploaded rasters are decoded with pixel and byte limits, auto-oriented, resized and re-encoded as JPEG without EXIF. Stored paths are generated internally. Public delivery requires an authenticated session or HMAC bound to ID and expiry; a signed URL is a bearer capability until expiry. No remote image download endpoint is exposed.

## Publication invariants

The default transport is Meta's official API. An optional [browser transport](browser-publishing.md) uses either a worker-owned Chromium profile or a Camoufox Profile Manager 0.6.0 sidecar with a fixed profile ID. Both have SSH-only desktop access. Camoufox's authenticated DOM adapter runs commands without retries; the same publisher owns delivery checks. Each attempt stores its transport; browser results store a permalink without fabricating an API ID. Both transports share the claim/lock and pause boundary. Unknown/publishing records block the entire queue. Known browser failures before sending engage the global pause; uncertain sends leave that setting untouched and block through the unresolved record. Verified reconciliation permits later scheduled posts unless manually paused; posts over 30 minutes late still become missed. Never change browser engines while delivery is unresolved.

1. All schedule calculations use IANA `Europe/Kyiv`. UTC is stored in PostgreSQL. Manual scheduling accepts any future time, including overnight. Automatic plans contain 10 posts at 90-minute intervals from 09:00; if the day is partly occupied the interval falls back to 60 minutes and the count is trimmed to the free capacity. Today’s remaining posts use shorter intervals through23:59 when needed, with at least one minute between reserved times. Manual times do not inherit daytime restrictions.
2. A day has one plan row, and a post has a unique `(plan_day,slot)`. Plan generation is claimed atomically. Opening or automatically retrying a day never replaces its posts. Explicit regeneration snapshots editable root posts assigned to that Kyiv day, including manual posts, and generates fresh topics before touching the queue. A final transaction takes publisher lock7319403 before edit/scheduling lock7319402, rechecks the exact IDs/revisions/statuses and unresolved publication, recalculates future slots, archives originals as cancelled posts with revisions and retained media, and inserts the complete replacement. Published posts and other days remain intact; changed plans abort atomically. New texts start without old photos. Trend expiry must remain strictly after its recalculated slot before any originals are archived.
3. Every edit has an expected revision. Scheduling takes a transaction advisory lock to prevent competing reservations. Published, publishing and unknown posts cannot be edited.
4. A publisher takes a PostgreSQL session advisory lock, claims the row by status and revision, and writes an attempt before network publication. The lock must be on a dedicated connection; external calls do not occur within a database transaction.
5. Provider writes are never automatically retried. Ambiguous final-send results become `unknown`. Reconciliation only reads provider state and marks a unique verified result published; it never sends a replacement. Unknown records cannot be placed back into the queue through ordinary editing.
6. Check global pause immediately before the final network call. `LIVE_PUBLISHING` is a second server-level gate. No system can retract a request already accepted by Meta when pause is clicked.
7. A missing/failed attachment blocks the complete post. Text-only fallback is prohibited. Changed-topic posts with photos require owner review.
8. Posts >30minutes late become missed; restart cannot produce a catch-up burst. Actual root-publication time enforces a fixed 10-minute minimum gap even after delays; the planned spacing comes from the schedule itself.
9. Comment replies require an explicit authenticated send endpoint. The worker may discover, classify and draft, but never call send. `sending` is claimed atomically; uncertain replies remain locked. The current implementation conservatively marks even some pre-publish reply failures unknown rather than risking a duplicate.
10. A crash after accepting a provider response but before committing local state remains recoverable by provider reads. Exact outcome may stay unresolved when Meta no longer exposes sufficient evidence; the interface must say so.
11. Daily quota: the hourly `quota` job (minute 5, Kyiv, plus once at worker start) keeps 10 root posts per Kyiv day. Delivered = published, publishing, unknown, or scheduled at most 30 minutes ago. It re-queues today's missed/stale posts, generated drafts and blocked posts with fewer than two failed attempts that pass the publish checks, then writes the rest through the same brief pipeline as the daily plan (editor review included, evidence only for the product post). It holds locks 7319403 then 7319402 and recounts before every write. Times use the regular grid first, compressing from 90 down to 10 minutes before 23:59. It never touches unknown/publishing, manual drafts or cancelled posts. It never throws on provider failures; shortfalls become `quota` warnings and the next hourly run retries.

## Measurement invariants

Missing is NULL, never zero. API and manual measurements are separate records. Each sample carries actual measurement age. Historical imports are not fabricated24h/72h snapshots. Root posts and owner replies are separate. API follower count belongs to the account; per-post follows/profile visits require manual evidence and cannot be inferred by distributing account growth.

Comparable24h cohorts require measured age24–28hours, API source and root posts. Frequency experiments are balanced by weekday over28days, capped at10posts/day, and gated on sample coverage and meaningful responses. They remain observational: topics, audience and events are confounders. Weekly model suggestions are explanatory feedback, not statistically proven causal effects or automatically imposed bans.

## Post generation pipeline

- Briefs are built by code, not by the model: each post gets the least recently used theme and angle from the theme matrix (64 themes x 4 angles in `server/domain/themes.ts`); legacy posts without stored metadata are recognised by `legacyThemeOf`.
- Each brief also requests an opening and an ending, subject to daily caps, and a format taken from the daily mix (3 dilemma, 2 question, 2 story, 1 opinion, 1 useful, 1 product), ordered so that no two neighbouring posts share a format.
- One writer call per brief (`post-writer`, `deepseek-v4-pro`, reasoning on) returns two variants. One fallback call without reasoning is made when the reply is not valid JSON or is rejected with HTTP 400.
- Deterministic checks drop invalid variants: length per format, dashes, emoji, forbidden phrases, banned opening or ending, Mimiao/CRM mentions outside the product format, and similarity to history.
- One editor call per batch (`post-review`, settings model) picks the better variant of each brief and blocks retellings, invented claims, statistics, identifiable people and banned topics.
- A failed or weak brief gets one retry with another angle. The better variant becomes the post text and the other the alternative.
- Briefs run with concurrency 3. A provider breaker stops new writer calls after three failures.
- Preparation stops starting new writer calls after 15 minutes (10 for the hourly quota top-up), which uses the same pipeline.
- `daily_plans.updated_at` is touched after each brief as a progress signal.
- If at least half of the posts are written when preparation stops, the partial plan is saved.

## Measurement, feedback and reply drafts

- Browser mode measures from the Insights post list (`server/browser/insights-list.ts`): one page load and scroll per metrics run stores views, likes, replies, reposts and shares for up to 120 newest posts as `current` rows plus age checkpoints. A count that Threads hides because it is zero is stored as 0 only when the row has all four icon groups and a views label; otherwise the row is skipped. The per-post Insights page is not used: Threads answered it with an error for every post on 2026-11-19. The follower count is read from the profile once a Kyiv day and only when it is shown exactly.
- Comments under own posts (`server/browser/comments.ts`) are read for posts whose list reply count exceeds the stored replies, at most once every two hours per post (`posts.replies_checked_at`), and drafted like API replies (20 drafts a Kyiv day).
- `server/services/performance.ts` computes per-format statistics over 28 days from measurements taken at least 24 hours after publication. Each post is compared with the median of its Kyiv time band. When two non-product formats both have 20 measured posts and their scores are at least 1.2 and at most 0.8, one daily slot moves from the weaker to the stronger format. Once a format has 10 measured posts, its three best posts replace the seed examples given to the writer.
- Reply discovery (`server/services/discovery.ts`, job `discover` at 10:00, 15:00, 20:00) searches the Recent tab for three of the owner's reply keywords per run, keeps fresh Ukrainian posts by other accounts with at most 15 replies, stores up to 10 a Kyiv day as `replies.kind='opportunity'` and drafts two variants (`thread-reply`). Nothing is sent: the owner copies a variant, replies in Threads and marks the card.
- Instagram briefs (`server/services/instagram.ts`, job `instagram` on Mondays at 11:00) turn the three most viewed posts of the last 14 days into briefs validated against the Instagram copy rules; the UI downloads a renderer `post.json` skeleton and a `POST.md` draft. Studio never publishes to Instagram.

## Jobs and recovery

The plan screen shows inline queued, generating, ready and failed feedback, polling every 2 seconds while preparation is active. Opening an existing ready plan does not enqueue regeneration. A newly ready plan version refreshes posts automatically. Explicit regeneration can replace today’s or a future day’s editable posts; unresolved publishing/unknown posts on that day reject it. Failed validation or concurrent editing preserves the existing queue.

pg-boss persists queued work and cron schedules in PostgreSQL. Each job type uses singleton concurrency. Core publication idempotency lives in application tables, independent of queue delivery guarantees. Worker heartbeat is every30seconds. API requests enqueue expensive work and return promptly. Provider reads have bounded timeout/retry; writes have one attempt.

Daily generation may retry on worker maintenance after a failure, with a30minute delay and at most3automatic attempts per day. Startup marks stale generating plans failed after35minutes; manual retry remains possible. Background retries never carry the explicit regeneration flag. When a failed day retains assigned posts, background preparation claims an attempt but refuses to append another plan; the owner must explicitly regenerate. Schema, style and semantic validation may request at most three model generations in total with concise validation feedback; provider/network errors are not retried by that repair loop. Research completeness is explicitly limited by API access and search index coverage. Advanced public discovery must be confirmed by deployment configuration and a successful capability probe.

Backups are intentionally not provided at the owner’s request. PostgreSQL and media use persistent Docker volumes; there is no backup daemon, schedule, archive storage, or restore command.

## Verification boundaries

Unit tests cover Kyiv DST, spacing, experiment balancing, editorial duplication and missing metrics. PostgreSQL integration tests use Fastify injection and mocked providers to cover authentication/CSRF, image normalization, optimistic concurrency, plan idempotency, publisher locking, pause and uncertain outcomes. Browser smoke checks login, eight screens, editor and mobile overflow.

These checks do not establish live Meta permissions, successful App Review, real account attribution, DeepSeek factual accuracy, or delivery on a not-yet-provisioned VPS. Those require deployment credentials and observation. No posts are sent as part of automated test suites.
