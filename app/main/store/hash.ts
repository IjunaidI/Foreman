import type { Criterion, CriterionStatus } from '../../shared/ticketSchema';

/**
 * FNV-1a over the criterion text, truncated to six hex chars. Not cryptographic
 * — it only has to notice that BA rewrote a criterion after QA verified it.
 */
export function criterionHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0').slice(0, 6);
}

/**
 * The status the board should trust. A criterion whose text changed since it was
 * verified has not been verified — same reasoning as NOT_VERIFIED itself.
 */
export function effectiveStatus(c: Criterion): CriterionStatus {
  if (c.status === 'not_verified') return 'not_verified';
  if (!c.verified_text_hash) return 'not_verified';
  return c.verified_text_hash === criterionHash(c.text) ? c.status : 'not_verified';
}
