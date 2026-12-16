# Client communication voice

## Voice of 2026-12-14 (version `aesthetic-2026-12-14`)

On 2026-12-14 the owner approved a new voice for the Mimiao pages. It replaces the chatty voice with one emoji or two per post. The voice is the voice of someone with taste who is in no hurry. It has eight points:

1. Calm, attentive, exact. Complete, flowing sentences and a polite «ви».
2. The mood is shown, never named. The posts do not call Mimiao or themselves «стильні», «преміальні» or «естетичні», and a post about homework stays a post about homework.
3. Cosiness, calm and a light melancholy come from the subject and the rhythm: one precise detail and a quiet last line.
4. Quality is conveyed through detail and sensation, never through a feature list or superlatives.
5. Confidence comes from understatement: no pride, no hype, no hooks, no pressure. At most one quiet line about other systems, and no competitor is named.
6. No slang and no joking emoji. A post has no emoji, or one 🤍 as its very last character.
7. «Я» is used for the founder's taste, decisions and origin story. The product is described impersonally.
8. A reply or a mini thread is at most three posts of up to 500 characters each.

The voice lives in these places:

- `shared/client-voice.ts`: `CLIENT_VOICE_RULES` (the rules) and `CLIENT_VOICE_REFERENCES` (two texts the owner approved, used as references for the manner and never as sources of sentences or facts). `CLIENT_VOICE` joins the two, and `CLIENT_VOICE_VERSION` is `aesthetic-2026-12-14`.
- `server/packs/mimiao-craft.ts`: the writer and editor wording shared by the Mimiao packs (`MIMIAO_WRITER_CRAFT`, `MIMIAO_WRITER_FORM`, `MIMIAO_VOICE_PRECEDENCE`, `mimiaoReviewPick`, `MIMIAO_REVIEW_VOICE`).
- `server/packs/mimiao-text.ts`: the Ukrainian prompts of the writer, the editor, thread replies, the layout job and the variant rewrite, and the seed reply examples.
- `server/packs/mimiao-en.ts`: the English pack's voice (`MIMIAO_VOICE_EN`) and its prompts, built on `mimiao-craft.ts`.
- `server/domain/examples.ts`: the seed example posts.
- `server/defaults.ts`: the default voice note of the primary account.

The voice covers the packs `mimiao-uk` and `mimiao-en`. The Zibao packs (`zibao-en`, `zibao-uk`) are unchanged: they keep their texts and their old emoji and paragraph rules, and the behaviour of their checks is the same as before. The mechanics follow a per pack layout: `QUIET_LAYOUT` for the Mimiao packs and `EXPRESSIVE_LAYOUT` for Zibao, both in `server/domain/thread-layout.ts` and exposed as `layout` on each content pack.

## Checks

The table shows what changes for the Mimiao packs.

| Check | Before | Now (Mimiao packs) | Why |
|---|---|---|---|
| Emoji required in every post | at least one, at most two, never first | none required; none, or one 🤍 as the last character | the voice allows one 🤍 at the very end or no emoji |
| Emoji of the last ten posts may not repeat | enforced | not applied | the only emoji left is 🤍 |
| Emoji place in the brief | inside / end, alternating | none, or "may close with 🤍" on about one post in three; a heart on a "none" brief is removed mechanically | every post ending with 🤍 would be a tic |
| Paragraph length | 220 code points | 280 code points | approved texts have paragraphs of 226 and 235 |
| Tone | not checked by code | slang («блін», «кайф…», «прикольно», «прикол») and any other emoji reject the text; applies to posts, variants, reply drafts and comments | owner's list of what the voice never does |
| Editor | picked the variant a reader "stops on" | picks the variant truer to the voice; blocks a variant that breaks the voice | no hooks, no hype, no feature lists |
| Paragraph count, 160 code point split, literal `\n`, dash ban, format lengths, address opening once a day | unchanged | unchanged | they do not block the voice |

The tone check is `voiceToneErrors` in `server/domain/client-voice.ts`, and the emoji part of it is `quietEmojiErrors` in `server/domain/thread-layout.ts`. The English Mimiao pack applies the quiet emoji rule through the `tone` option of `makeVoice` in `server/packs/lang/en.ts`. The slang list is Ukrainian and is part of `server/domain/client-voice.ts`.

## Stored voice note

Migration `server/migrations/022_owner_voice.sql` changes a stored voice note narrowly. The production note of `@mimiao.crm`, read on 2026-12-14, holds rules that are not about tone and must stay: where the discount and the site address may appear, the share of posts for tutors, the Solo plans. Only one of its sentences set the old tone. The migration therefore works in three steps:

1. A note that still equals an old pack default (Ukrainian or English Mimiao) becomes the new default.
2. Otherwise, in a note that holds the old tone sentence («Тепло, конкретно, з повагою на «ви». Одна думка, короткі абзаци.»), only that sentence is replaced by the new tone. Every other sentence stays as it is.
3. Any other note is not touched.

The file runs in every account schema and matches by text, so a Zibao note is never changed. A schema without a settings row is left alone and starts from the new defaults. The migration is idempotent.

The previous text is kept in the journal: an `operations` row of kind `voice` holds it in `details.previousVoice`, together with `voiceVersion`. To restore it, run:

```sql
UPDATE settings SET value=jsonb_set(value,'{voice}',(SELECT details->'previousVoice' FROM operations
  WHERE kind='voice' AND details ? 'previousVoice' ORDER BY created_at DESC LIMIT 1)),updated_at=now() WHERE id=1;
```

The migration does not change knowledge, forbidden phrases or preferences. The voice rules win over a stored note or preference that contradicts them: the prompts state this (`MIMIAO_VOICE_PRECEDENCE`, and the opening of `CLIENT_VOICE_RULES`), so an old note cannot bring back slang or extra emoji.

## Sources for reply drafts

Reply drafts use an adapted snapshot of the owner's `client-communication` skill. Three full verbatim snapshots are shipped in `shared/client-communication-sources.ts`, each with its source name, capture date and SHA-256 of its UTF-8 text:

- the skill file `SKILL.md`, captured on 2026-10-19;
- its `references/creative-communications-brief.md`, captured on 2026-10-19;
- `docs/marketing/OUTREACH_PLAYBOOK.md` from the CRM repository. This snapshot was refreshed on 2026-12-14 from CRM `origin/main` at `95e8ca3ea`, with LF line endings, SHA-256 `bf643b47a442e9c33e2348b96ffc106f1f08db6b34fd89444102bd2fe4c1685c`.

The studio has no runtime filesystem dependency on the skill or the CRM. Updating the skill or the playbook later requires updating the snapshots and the voice version deliberately.

Routing is done in `clientVoiceInstruction` (`server/domain/client-voice.ts`). The kinds `post-writer`, `variant` and `thread-reply` receive only the Threads voice (`CLIENT_VOICE`). The kind `reply` receives the three full sources plus the voice. Where the full sources or the owner's settings differ from the voice rules in tone, wording and emoji, the voice rules win, and the reply instruction says so. Research summaries and weekly analytics keep their Russian internal format and receive none of these sources. Prices, historical offers, example messages and product claims in the playbook are reference material, not current product facts or evidence of real client conversations. Full sources increase input tokens only for reply drafts.

## Open question

The audience line «не для соло-репетиторів, створено для великих шкіл» from one of the approved texts is unresolved. It is the owner's wording for one thread and is not a confirmed fact for new texts. It is left out of `CLIENT_VOICE_REFERENCES`, and the writer is told not to claim that Mimiao is only for large schools or not for tutors. The knowledge still names schools with two to five teachers. The line stays out until the owner decides what is true.

## What did not change

- Public text is in Ukrainian for the Ukrainian packs, and the English pack keeps its own language.
- The dash ban stays: no long or short dash, no hyphen used as a dash, no numeric range written with a hyphen. Ordinary spelling such as «будь-який» and hyphens in URLs remain valid.
- Every factual rule stays: no invented features, prices, results, statistics, reviews or client stories, and product facts only from confirmed knowledge.
- Format limits, hooks and shapes of the six formats, and the daily format mix, are the same.
- An address to the audience opens at most one post a day.
- The change publishes and sends nothing.
- Existing queued posts are not rewritten and publish as they are. The tone check runs only on newly generated text, in the layout job and when a stored comment draft is about to be sent.

## History

### Routing and style checks

Version `briefs-2026-11-19` introduced the routing described above: `post-writer` and `variant` receive only the Threads voice, and `reply` receives the three full sources plus the voice. Existing owner voice and preferences remain additional context. The adaptation keeps natural Ukrainian, respectful «ви», concise concrete phrasing, factual discipline and cultural sensitivity. It adapts correspondence to public Threads posts, without mandatory greetings, sales pitches or questions on every post.

After schema validation, generated public text is checked for dash punctuation. A violation records a failed style check and returns `GENERATION_STYLE_INVALID`, so the generated result is not saved as an alternative or reply. For `post-writer` the same check runs on each variant and drops only that variant. Words are never rewritten silently. Only layout is adjusted mechanically before the checks (`tidyVariant` in `server/services/post-writer.ts`): paragraph breaks, the place of an emoji next to a sentence mark and, in a Mimiao pack, the removal of a closing 🤍 that the brief did not allow. Tone and factuality still require model judgment and owner review. Generation logs include the prompt and style version for traceability. Provider tests intercept the actual outbound request, verify the routing, reject invalid alternatives and replies, and preserve internal reports, spelling and URLs. No live model call is needed for these checks.

### Readability and editorial experiments

The writer receives up to six earlier posts of the same theme, the first sentences of the last thirty posts, the first two words of the last thirty posts and the starts of the last sentences of the last ten. For the Zibao packs it also receives the emoji of the last ten posts, which a new post may not repeat. The editor receives the last forty post texts, and server side duplicate checks compare against two hundred recent texts.

Version `client-communication-2026-10-21-v3` added post checks. Response level checks run for `variant` and `reply`, and `post-writer` variants are checked one by one with `postTextErrors` plus format length, banned opening and ending and the product mention rule. Replies keep the dash check and do not receive post layout constraints. Internal reports remain exempt. Since 2026-12-08 an address to the audience opens at most one post a day, and the brief names the hook of the first sentence.

Layout rules that hold for every pack: two or three short paragraphs separated by a blank line; from 160 code points at least two paragraphs; at most four paragraphs; a single newline is not a paragraph; CRLF and CR are normalized only for inspection; a literal backslash and n is rejected. The paragraph length limit is a per pack choice: 220 code points for Zibao, 280 for the Mimiao packs. Emoji are counted as grapheme clusters, so a profession, family, flag or keycap counts as one.

The expressive layout of the Zibao packs keeps the older emoji policy: every post carries one or two emoji, never as its first character, and the brief says whether the emoji stands inside the text or at its end. The earlier batch rule (emoji in at least half of a daily plan) is no longer enforced for any pack: `threadBatchLayoutErrors` returns nothing. The Mimiao packs no longer use these emoji rules.

Daily plans allow each non null supplied trend ID and each exact source URL in at most two posts, and duplicate URLs within one post count once. Empty evidence is unlimited. Remaining posts explore distinct evergreen topics rather than paraphrase the same news. Source allowlists, factual checks and duplicate checks still apply. Layout errors return `GENERATION_STYLE_INVALID` and diversity errors `GENERATION_INVALID`. The existing maximum of three generation attempts repairs from feedback before the entire plan is saved atomically. Exhaustion preserves existing posts and revisions. There are no silent rewrites or retroactive bulk changes to queued posts, manual editor behavior, scheduling or publication transport.

The prompt rotates practical tips, explicitly hypothetical situations, real tradeoffs and confirmed product usefulness, with no mandatory question or sales ending. The Russian `reason` records `Приём: ... Гипотеза: ... Смотрим: ...`, including one concrete response metric. Profile visits or follows may be observed manually, and no automatic follower attribution or growth guarantee is implied.

The one product call limit does not count ordinary educator suggestions using «спробуйте». That word counts when the post is categorized as product or mentions Mimiao, Міміао or CRM, and the conservative URL, registration and profile link checks remain. Product promotion is optional when confirmed facts or the trial offer have already been covered in history. Editorial repair feedback identifies the offending post, public field and topic so the model can replace the duplicate without weakening the similarity check. The current task requirements follow the complete voice sources and adaptation, immediately before the JSON Schema contract.

[Meta's Threads educational insights](https://about.fb.com/news/2024/10/find-your-community-with-new-threads-educational-insights/) inform the focus on original content and conversation. [NN/g's web reading research](https://www.nngroup.com/articles/how-users-read-on-the-web/) supports concise writing with one idea per paragraph. The numeric layout limits are our editorial experiment, not Meta requirements or proven reach improvements.

### Formats: `reach-stories-2026-11-11`, replaced by `briefs-2026-11-19`

Since 2026-11-19 (version `briefs-2026-11-19`) Threads Studio writes ten posts a day in six formats: dilemma, question, story, opinion, useful and product (`shared/formats.ts`). The daily mix is 3 dilemmas, 2 questions, 2 stories, 1 opinion, 1 useful and 1 product, ordered so that no two neighbouring posts share a format, with the starting format rotating by day. This replaced the 2026-11-11 reach mix (4 stories, 2 dilemmas, 1 opinion, 1 product) because the same story was published repeatedly: one missed lesson scenario appeared at least seven times in three days, and views fell from 318 to 19.

Since 2026-12-15 the Mimiao Threads account writes seven posts a day: three product posts, one question, one dilemma, one story and one opinion (`MIMIAO_UK_FORMAT_SEQUENCE` in `server/packs/mimiao-uk.ts`). A product post opens with a question to the readers about one work situation, then names one confirmed Mimiao feature for it in one or two sentences, 100 to 320 characters. The offer (trial, first-payment discount, site address or link) appears in at most one post a day, the last product post. Founder notes are no longer written. The owner chose this after a 30-day review of insights: the median views of own posts fell from 50 to 5-10 while the account published 13-14 posts a day, ever more of them with an offer and ever fewer ending with a question.

The 2026-12-04 posts (version suffix `-emoji-2026-12-04`) carried one or two emoji at the owner's request. That rule applied until 2026-12-14 and now holds only for the Zibao packs. A post of 160 code points or more uses two to four paragraphs, and lists are not used. Thread replies keep their own rules. These are editorial experiments, not platform rules.

Generated draft or scheduled posts of a day can be refreshed with the manual `layout` job (`refreshPostLayout` in `server/services/post-layout.ts`). It checks the posts against the pack's layout, asks DeepSeek for paragraph breaks only in a Mimiao pack (paragraphs and emoji in an expressive pack), and saves the result as a new revision only when the text without emoji and whitespace is identical to the original and passes the post checks. The revision reason is «Оформление: абзацы» for the quiet layout and «Оформление: абзацы и эмодзи» for the expressive one. The owner's manual posts are never touched.
