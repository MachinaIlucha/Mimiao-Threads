import { FORMATS, type Format } from '../../shared/formats.js';
import { stableHash } from './stable-hash.js';

/** Orders a day's formats so no two neighbours share a format. The start rotates by day,
 * so every format reaches every time slot over a few days. */
export function orderFormats(formats: readonly Format[], day: string): Format[] {
  const remaining = new Map<Format, number>();
  for (const format of formats) remaining.set(format, (remaining.get(format) ?? 0) + 1);
  const result: Format[] = [];
  while (result.length < formats.length) {
    const previous = result[result.length - 1];
    const available = FORMATS.filter(format => (remaining.get(format) ?? 0) > 0);
    const options = available.filter(format => format !== previous);
    const pool = options.length ? options : available;
    let best = pool[0];
    for (const format of pool) if ((remaining.get(format) ?? 0) > (remaining.get(best) ?? 0)) best = format;
    result.push(best);
    remaining.set(best, (remaining.get(best) ?? 0) - 1);
  }
  if (result.length < 2 || result[0] === result[result.length - 1]) return result;
  const shift = stableHash(day) % result.length;
  return [...result.slice(shift), ...result.slice(0, shift)];
}
