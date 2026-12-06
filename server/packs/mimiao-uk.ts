import type { ContentPack } from './types.js';
import { defaults } from '../defaults.js';
import { CLIENT_VOICE, CLIENT_VOICE_VERSION } from '../../shared/client-voice.js';
import { FORMAT_LABELS, FORMAT_LIMITS, FORMAT_RULES, FORMAT_SEQUENCE } from '../../shared/formats.js';
import { clientVoiceInstruction, clientVoiceErrors, postTextErrors } from '../domain/client-voice.js';
import { THEMES, themeByKey, legacyThemeOf } from '../domain/themes.js';
import { OPENING_RULES, ENDING_RULES, openingOf, endingOf, retellsNarrator } from '../domain/patterns.js';
import { SEED_EXAMPLES } from '../domain/examples.js';
import { TOPIC_BY_AUDIENCE, PRODUCT_TOPIC, DEFAULT_TOPIC } from '../domain/topics.js';
import { isProductCta, mentionsProduct } from '../domain/product-cta.js';
import { commentErrors } from '../domain/engagement.js';
import { WRITER_INSTRUCTION, REVIEW_INSTRUCTION, LAYOUT_INSTRUCTION, REPLY_INSTRUCTION, THREAD_REPLY_INSTRUCTION, SEED_REPLY_EXAMPLES, COMPOSER_SAMPLE, REPLY_SAMPLE, variantInstruction } from './mimiao-text.js';

/** Audience hints sent to the writer (moved verbatim from post-writer.ts AUDIENCE_HINT). */
export const MIMIAO_AUDIENCE_HINTS = {
  tutor: 'Репетиторы и частные преподаватели; обращение, если оно есть: «Репетитори,» или «Викладачі,»',
  school: 'Владельцы частных школ и учебных центров; обращение, если оно есть: «Власники шкіл,»',
  both: 'Репетиторы и владельцы школ; обращение, если оно есть, по ситуации',
} as const;
let built: ContentPack | undefined;
export function mimiaoUkPack(): ContentPack {
  return built ??= {
    key: 'mimiao-uk', locale: 'uk', product: 'Mimiao', usesGrowthSources: true,
    modules: { growth: true, instagram: true, research: true },
    settingsDefaults: () => ({ ...defaults }),
    voiceVersion: CLIENT_VOICE_VERSION, voice: CLIENT_VOICE,
    voiceInstruction: clientVoiceInstruction, clientVoiceErrors, postTextErrors,
    languageErrors: text => /[ыэъё]/i.test(text) ? ['Проверьте украинский язык'] : [],
    instructions: { writer: () => WRITER_INSTRUCTION, review: () => REVIEW_INSTRUCTION, layout: () => LAYOUT_INSTRUCTION, variant: maxChars => variantInstruction(maxChars), reply: () => REPLY_INSTRUCTION, threadReply: () => THREAD_REPLY_INSTRUCTION },
    seedReplyExamples: SEED_REPLY_EXAMPLES,
    themes: THEMES, themeByKey, legacyThemeOf,
    audienceHints: MIMIAO_AUDIENCE_HINTS, topicByAudience: TOPIC_BY_AUDIENCE, productTopic: PRODUCT_TOPIC, defaultTopic: DEFAULT_TOPIC,
    seedExamples: SEED_EXAMPLES, formatRules: FORMAT_RULES, formatLimits: FORMAT_LIMITS, formatLabels: FORMAT_LABELS, formatSequence: FORMAT_SEQUENCE,
    openingRules: OPENING_RULES, endingRules: ENDING_RULES, openingOf, endingOf, retellsNarrator,
    mentionsProduct, isProductCta, commentErrors,
    isTargetLanguage: text => /[іїєґ]/iu.test(text) && !/[ыэъё]/iu.test(text),
    samples: { composer: COMPOSER_SAMPLE, reply: REPLY_SAMPLE },
  };
}
