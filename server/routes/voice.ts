import type { FastifyInstance } from 'fastify';
import { FORMATS } from '../../shared/formats.js';
import { pack } from '../packs/index.js';
import type { VoiceInfo } from '../../shared/types.js';
export async function voiceRoutes(app: FastifyInstance) {
 app.get('/api/voice', async (): Promise<VoiceInfo> => {
  const p = pack();
  return { product: p.product, voice: p.voice, formats: FORMATS.map(key => ({ key, label: p.formatLabels[key], min: p.formatLimits[key].min, max: p.formatLimits[key].max, rule: p.formatRules[key] })), sourcesShown: p.key === 'mimiao-uk' };
 });
}
