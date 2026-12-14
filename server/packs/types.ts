import type { Settings } from '../../shared/types.js';
import type { Format } from '../../shared/formats.js';
import type { Theme, Audience } from '../domain/themes.js';
import type { Opening, Ending } from '../domain/patterns.js';
import type { Example } from '../domain/examples.js';
import type { PlatformKey } from '../account.js';
import type { PostLayout } from '../domain/thread-layout.js';

export interface PackInstructions {
  /** Post writer task: JSON with two variants. */
  writer(handle: string, platform: PlatformKey): string;
  /** Independent editor of written variants. */
  review(platform: PlatformKey): string;
  /** Layout-only rewrite (paragraphs; emoji only where the pack's layout wants them). */
  layout(platform: PlatformKey): string;
  /** Rewrite of one post with another opening; maxChars is the platform limit. */
  variant(maxChars: number, platform: PlatformKey): string;
  /** Draft reply under the account's own post. */
  reply(platform: PlatformKey): string;
  /** Two candidate comments under someone else's post. */
  threadReply(handle: string, platform: PlatformKey): string;
}
export interface ContentPack {
  key: string;
  /** Language of published text. */
  locale: 'uk' | 'en';
  /** Product name shown to the owner. */
  product: string;
  /** Product posts cite confirmed records from growth_sources (Mimiao only); other packs use settings.knowledge. */
  usesGrowthSources: boolean;
  /** Studio pages that apply to accounts of this pack. */
  modules: { growth: boolean; instagram: boolean; research: boolean };
  /** Settings row of a new account of this pack (it starts paused). */
  settingsDefaults(): Settings;
  voiceVersion: string;
  /** Voice rules shown on the voice page. */
  voice: string;
  /** Voice block appended to the system prompt of a generation kind; '' when the kind gets none. */
  voiceInstruction(kind: string): string;
  /** Style problems of a whole generation result of `kind` (checked inside generate()). */
  clientVoiceErrors(kind: string, result: unknown): string[];
  /** Style problems of one public text: dashes, literal \n, too many emoji, and for the Mimiao packs slang and the quiet emoji rule. */
  postTextErrors(text: string): string[];
  /** Emoji and paragraph rules of published posts (thread-layout.ts). */
  layout: PostLayout;
  /** Wrong-language problems of one public text. */
  languageErrors(text: string): string[];
  instructions: PackInstructions;
  seedReplyExamples: readonly string[];
  themes: readonly Theme[];
  themeByKey(key: string): Theme | undefined;
  legacyThemeOf(text: string): string | null;
  audienceHints: Readonly<Partial<Record<Audience, string>>>;
  topicByAudience: Readonly<Partial<Record<Audience, string>>>;
  productTopic: string;
  defaultTopic: string;
  seedExamples: Readonly<Record<Format, readonly Example[]>>;
  formatRules: Readonly<Record<Format, string>>;
  formatLimits: Readonly<Record<Format, { min: number; max: number }>>;
  formatLabels: Readonly<Record<Format, string>>;
  formatSequence: readonly Format[];
  openingRules: Readonly<Record<Opening, string>>;
  endingRules: Readonly<Record<Ending, string>>;
  openingOf(text: string): Opening;
  endingOf(text: string): Ending;
  retellsNarrator(text: string): boolean;
  mentionsProduct(text: string): boolean;
  isProductCta(text: string, category: string): boolean;
  commentErrors(draft: string): string[];
  /** Posts in this language are discovery candidates. */
  isTargetLanguage(text: string): boolean;
  /** Texts typed into composers by the dry-run checks (never published). */
  samples: { composer: string; reply: string };
}
