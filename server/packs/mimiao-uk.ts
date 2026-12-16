import type { ContentPack } from './types.js';
import { defaults } from '../defaults.js';
import { CLIENT_VOICE, CLIENT_VOICE_VERSION } from '../../shared/client-voice.js';
import { FORMAT_LABELS, FORMAT_LIMITS, FORMAT_RULES, type Format } from '../../shared/formats.js';
import { clientVoiceInstruction, clientVoiceErrors, postTextErrors } from '../domain/client-voice.js';
import { THEMES, themeByKey, legacyThemeOf } from '../domain/themes.js';
import { OPENING_RULES, ENDING_RULES, openingOf, endingOf, retellsNarrator } from '../domain/patterns.js';
import { SEED_EXAMPLES } from '../domain/examples.js';
import { TOPIC_BY_AUDIENCE, PRODUCT_TOPIC, DEFAULT_TOPIC } from '../domain/topics.js';
import { isProductCta, mentionsProduct } from '../domain/product-cta.js';
import { commentErrors } from '../domain/engagement.js';
import { QUIET_LAYOUT } from '../domain/thread-layout.js';
import { WRITER_INSTRUCTION, REVIEW_INSTRUCTION, LAYOUT_INSTRUCTION, REPLY_INSTRUCTION, THREAD_REPLY_INSTRUCTION, SEED_REPLY_EXAMPLES, COMPOSER_SAMPLE, REPLY_SAMPLE, variantInstruction } from './mimiao-text.js';

/** Audience hints sent to the writer. */
export const MIMIAO_AUDIENCE_HINTS = {
  tutor: 'Репетиторы и частные преподаватели',
  school: 'Владельцы частных школ и учебных центров',
  both: 'Репетиторы и владельцы школ',
} as const;
/** Daily mix of the Mimiao Threads pack, owner decision 2026-12-15: seven posts, three of them about the product. */
export const MIMIAO_UK_FORMAT_SEQUENCE: readonly Format[] = ['product', 'question', 'dilemma', 'product', 'story', 'opinion', 'product'];
/** Product posts are short: a question, one or two sentences about Mimiao and at most one short offer. */
export const MIMIAO_UK_FORMAT_LIMITS: Readonly<Record<Format, { min: number; max: number }>> = { ...FORMAT_LIMITS, product: { min: 100, max: 320 } };
let built: ContentPack | undefined;
export function mimiaoUkPack(): ContentPack {
  return built ??= {
    key: 'mimiao-uk', locale: 'uk', product: 'Mimiao', usesGrowthSources: true,
    modules: { growth: true, instagram: true, research: true },
    settingsDefaults: () => ({ ...defaults }),
    voiceVersion: CLIENT_VOICE_VERSION, voice: CLIENT_VOICE,
    voiceInstruction: clientVoiceInstruction, clientVoiceErrors, postTextErrors,
    layout: QUIET_LAYOUT,
    languageErrors: text => /[ыэъё]/i.test(text) ? ['Проверьте украинский язык'] : [],
    instructions: { writer: () => WRITER_INSTRUCTION, review: () => REVIEW_INSTRUCTION, layout: () => LAYOUT_INSTRUCTION, variant: maxChars => variantInstruction(maxChars), reply: () => REPLY_INSTRUCTION, threadReply: () => THREAD_REPLY_INSTRUCTION },
    seedReplyExamples: SEED_REPLY_EXAMPLES,
    themes: THEMES, themeByKey, legacyThemeOf,
    audienceHints: MIMIAO_AUDIENCE_HINTS, topicByAudience: TOPIC_BY_AUDIENCE, productTopic: PRODUCT_TOPIC, defaultTopic: DEFAULT_TOPIC,
    seedExamples: SEED_EXAMPLES, formatRules: FORMAT_RULES, formatLimits: MIMIAO_UK_FORMAT_LIMITS, formatLabels: FORMAT_LABELS, formatSequence: MIMIAO_UK_FORMAT_SEQUENCE,
    openingRules: OPENING_RULES, endingRules: ENDING_RULES, openingOf, endingOf, retellsNarrator,
    mentionsProduct, isProductCta, commentErrors,
    isTargetLanguage: text => /[іїєґ]/iu.test(text) && !/[ыэъё]/iu.test(text),
    samples: { composer: COMPOSER_SAMPLE, reply: REPLY_SAMPLE },
  };
}
