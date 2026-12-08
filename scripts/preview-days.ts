// Dry run of the brief pipeline on a scratch database: nothing is published and production is never touched.
// It writes three consecutive days of posts and asks the editor to judge known duplicates, then prints a Markdown report.
//
//   set -a && . /f/Mimiao/tmp/threads-studio/test-db.env && set +a
//   DEEPSEEK_API_KEY=... npx tsx scripts/preview-days.ts <seed-history.json> [settings.json] [report.md]
//
// seed-history.json: {"posts":[{"hoursAgo":9,"text":"...","format":"product"?}],"duplicates":["...","..."]}
// settings.json (optional): {"voice":"...","preferred":["..."],"knowledge":"..."} applied over the defaults.
import { readFile, writeFile } from 'node:fs/promises';
import pg from 'pg';

const [seedPath, settingsPath, reportPath = 'test-results/preview-days.md'] = process.argv.slice(2);
if (!seedPath) throw new Error('Usage: npx tsx scripts/preview-days.ts <seed-history.json> [settings.json] [report.md]');
if (!process.env.DEEPSEEK_API_KEY) throw new Error('Set DEEPSEEK_API_KEY for the live writer and editor calls.');
const base = new URL(process.env.DATABASE_URL || 'postgres://invalid');
if (!['127.0.0.1', 'localhost'].includes(base.hostname)) throw new Error('preview-days only runs against a local database.');
const admin = new pg.Client({ connectionString: base.toString() });
await admin.connect();
if (!(await admin.query("SELECT 1 FROM pg_database WHERE datname='studio_preview'")).rowCount) await admin.query('CREATE DATABASE studio_preview');
await admin.end();
base.pathname = '/studio_preview';
process.env.DATABASE_URL = base.toString();

// Server modules read DATABASE_URL when they load, so they are imported only now.
const { DateTime } = await import('luxon');
const { z } = await import('zod');
const { migrate } = await import('../server/migrate.js');
const { pool, sql, rows } = await import('../server/db.js');
const { defaults } = await import('../server/defaults.js');
const { formatMix, FORMAT_RULES, FORMAT_LABELS } = await import('../shared/formats.js');
const { orderFormats } = await import('../server/domain/post-formats.js');
const { buildBriefs } = await import('../server/domain/briefs.js');
const { openingOf, endingOf } = await import('../server/domain/patterns.js');
const { themeByKey } = await import('../server/domain/themes.js');
const { loadWriterData, themeUsage, dayPostsFor, writeBriefs, REVIEW_INSTRUCTION } = await import('../server/services/post-writer.js');
const { generate } = await import('../server/providers/deepseek.js');
const { scorecard } = await import('../server/domain/sameness.js');

interface Seed { posts: { hoursAgo: number; text: string; format?: string }[]; duplicates?: string[] }
const seed: Seed = JSON.parse(await readFile(seedPath, 'utf8'));
const overrides = settingsPath ? JSON.parse(await readFile(settingsPath, 'utf8')) : {};

await migrate();
await pool.query('TRUNCATE posts,revisions,generation_runs,growth_sources,daily_plans,metrics,replies CASCADE');
const settings = { ...defaults, ...('voice' in overrides ? { voice: overrides.voice } : {}), ...('preferred' in overrides ? { preferred: overrides.preferred } : {}), ...('knowledge' in overrides ? { knowledge: overrides.knowledge } : {}), paused: true };
await rows(sql`UPDATE settings SET value=${JSON.stringify(settings)}::jsonb WHERE id=1`);
for (const post of seed.posts) {
  const at = new Date(Date.now() - post.hoursAgo * 3600_000).toISOString();
  await rows(sql`INSERT INTO posts(text,status,published_at,scheduled_at,created_at,generated,format,category) VALUES(${post.text},'published',${at}::timestamptz,${at}::timestamptz,${at}::timestamptz,true,${post.format ?? null},${post.format === 'product' ? 'product' : 'teaching'})`);
}

const out: string[] = [`# Preview of the brief pipeline`, '', `Generated ${new Date().toISOString()} on database studio_preview. Nothing was published.`, ''];
const card = (title: string, texts: readonly string[]) => {
  const c = scorecard(texts, { openingOf, endingOf });
  out.push(`### Scorecard: ${title}`, '', '| Posts | Address share | Repeated first words | Repeated ending starts | Repeated emoji | Binary endings | Under 180 chars | Trailing emoji share | Stacked numbers | Median length |', '|---|---|---|---|---|---|---|---|---|---|',
    `| ${c.posts} | ${c.addressShare} | ${c.repeatedFirstWords} | ${c.repeatedEndingStarts} | ${c.repeatedEmoji} | ${c.binaryEndings} | ${c.shortPosts} | ${c.trailingEmojiShare} | ${c.stackedNumbers} | ${c.medianLength} |`, '');
};

// 1. Does the editor block retellings of a scenario that is already in history?
if (seed.duplicates && seed.duplicates.length > 1) {
  const theme = themeByKey('missed-lesson-charge')!;
  const [first, ...rest] = seed.duplicates;
  const reviewSchema = z.object({ items: z.array(z.object({ index: z.number().int(), pick: z.enum(['A', 'B']), blocking: z.array(z.object({ variant: z.enum(['A', 'B']), issue: z.string() })), weak: z.boolean(), note: z.string() })) });
  const review = await generate('post-review', REVIEW_INSTRUCTION, {
    knowledge: settings.knowledge,
    items: rest.map((text, index) => ({ index, format: 'story', formatRules: FORMAT_RULES.story, theme: theme.label, situation: theme.seed, angle: theme.angles[0].seed, variants: [{ id: 'A', text }], sameThemeHistory: [first] })),
    recentPosts: [first],
  }, reviewSchema);
  const blocked = review.items.filter(item => item.blocking.some(b => b.variant === 'A'));
  out.push('## Known duplicates', '', `The editor blocked ${blocked.length} of ${rest.length} retellings of the first missed-lesson story.`, '');
  for (const item of review.items) out.push(`- #${item.index}: ${item.blocking.length ? 'blocked: ' + item.blocking.map(b => b.issue).join('; ') : 'not blocked'}`);
  out.push('');
}

// 2. Three days of posts; each day sees the previous days as history.
const first = DateTime.now().setZone('Europe/Kyiv').plus({ days: 1 }).startOf('day');
const seenThemes = new Map<string, string>();
if (seed.posts.length) card('seed history', [...seed.posts].sort((a, b) => b.hoursAgo - a.hoursAgo).map(post => post.text));
const generated: string[] = [];
for (let d = 0; d < 3; d++) {
  const date = first.plus({ days: d }), day = date.toISODate()!;
  const { history, evidence, examples } = await loadWriterData();
  const briefs = buildBriefs({ day, formats: orderFormats(formatMix(10), day), usage: themeUsage(history), dayPosts: dayPostsFor(history, day), evidenceIds: evidence.map(e => e.id), founderEvidenceIds: evidence.filter(e => e.kind === 'founder').map(e => e.id) });
  const started = Date.now();
  const result = await writeBriefs(briefs, { day, settings, history, evidence, examples, deadline: Date.now() + 15 * 60_000 });
  out.push(`## ${day}`, '', `${result.posts.length} of ${briefs.length} posts in ${Math.round((Date.now() - started) / 1000)} s.`, '');
  const openings = new Map<string, number>(), endings = new Map<string, number>();
  for (const post of result.posts) {
    const at = date.set({ hour: 9 }).plus({ minutes: 90 * post.brief.index }).toUTC().toISO()!;
    await rows(sql`INSERT INTO posts(text,alternative,status,published_at,scheduled_at,created_at,generated,format,theme,angle,category,topic,reason) VALUES(${post.text},${post.alternative},'published',${at}::timestamptz,${at}::timestamptz,now(),true,${post.brief.format},${post.brief.theme},${post.brief.angle},'teaching',${post.topic},${post.reason})`);
    const opening = openingOf(post.text), ending = endingOf(post.text);
    openings.set(opening, (openings.get(opening) ?? 0) + 1); endings.set(ending, (endings.get(ending) ?? 0) + 1);
    const repeat = seenThemes.get(post.brief.theme);
    seenThemes.set(post.brief.theme, day);
    const theme = themeByKey(post.brief.theme);
    out.push(`### ${post.brief.index + 1}. ${FORMAT_LABELS[post.brief.format]} · ${theme?.label ?? post.brief.theme}${repeat ? ` · REPEATS THEME FROM ${repeat}` : ''}`, '',
      `Angle: ${theme?.angles.find(a => a.key === post.brief.angle)?.seed ?? post.brief.angle}. Hook ${post.brief.hook} (got ${opening}), shape ${post.brief.shape}, band ${post.brief.band}, emoji ${post.brief.emojiPlace}, ${[...post.text].length} characters; ending asked ${post.brief.ending}, got ${ending}.`, '',
      '```', post.text, '```', '', post.alternative ? `Alternative:\n\n\`\`\`\n${post.alternative}\n\`\`\`\n` : 'No usable alternative.', '', `Reason: ${post.reason}`, '');
  }
  out.push(`Openings: ${[...openings].map(([k, v]) => `${k} ${v}`).join(', ')}. Endings: ${[...endings].map(([k, v]) => `${k} ${v}`).join(', ')}.`, '');
  generated.push(...result.posts.map(post => post.text));
  card(day, result.posts.map(post => post.text));
  out.push(`Hooks: ${result.posts.map(post => post.brief.hook).join(', ')}. Shapes: ${result.posts.map(post => `${post.brief.format}/${post.brief.shape}`).join(', ')}.`, '');
  if (result.rejections.length) out.push(`Rejected variants (${result.rejections.length}):`, '', ...result.rejections.map(r => `- ${r}`), '');
  if (result.failures.length) out.push('Failures:', '', ...result.failures.map(f => `- ${f}`), '');
}
card('all generated days', generated);

// 3. What the calls cost in tokens and whether reasoning mode worked.
const usage = await rows<{ kind: string; model: string; calls: number; input: number; output: number; fallback: number; invalid: number }>(sql`SELECT kind,model,count(*)::int AS calls,sum(input_tokens)::bigint AS input,sum(output_tokens)::bigint AS output,
  sum(CASE WHEN (checks->>'fallback')::boolean THEN 1 ELSE 0 END)::int AS fallback,sum(CASE WHEN (checks->>'valid')::boolean THEN 0 ELSE 1 END)::int AS invalid FROM generation_runs GROUP BY kind,model ORDER BY kind`);
out.push('## Calls', '', '| Kind | Model | Calls | Input tokens | Output tokens | Fallback | Invalid |', '|---|---|---|---|---|---|---|', ...usage.map(u => `| ${u.kind} | ${u.model} | ${u.calls} | ${u.input} | ${u.output} | ${u.fallback} | ${u.invalid} |`), '');
await writeFile(reportPath, out.join('\n'));
console.log(`Report written to ${reportPath}`);
await pool.end();
