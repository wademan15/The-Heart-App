/**
 * Pure chord-bounded caption formatter and geometry helper for SculptedBalanceDial.
 * Zero DOM/React imports so Node unit tests verify every dial state directly.
 */

export const DIAL_GEOMETRY = {
  cx: 70,
  cy: 70,
  ringR: 46,
  maxStrokeWidth: 7.5,
  safeMargin: 4.5,
  valueY: 65,
  captionY: 83,
  captionFontSize: 7.6,
  maxCaptionChars: 11
} as const;

const CAPTION_MAP: Record<string, string> = {
  // Empirical state labels from holisticDashboardDsp.ts
  'SPONTANEOUS COHERENCE': 'COHERENCE',
  'STRONG VAGAL RESERVE': 'HIGH VAGAL',
  'CALM RESTING BALANCE': 'BALANCED',
  'RESONANT LOCK': 'LOCKED',
  'TUNING RESONANCE': 'TUNING',
  'SYMPATHETIC TILT': 'ALERT',
  'EXERTION / ABOVE VT1': 'HIGH STRAIN',
  'HRF PARADOX': 'CHOPPY',
  'SIGNAL SETTLING': 'SETTLING',
  'ECTOPIC RHYTHM PATTERN': 'ECTOPIC',
  'IRREGULAR RHYTHM PATTERN': 'IRREGULAR',
  'AWAITING SIGNAL': 'STANDBY',
  'WARMING UP': 'WARMING UP',
  // Intuitive plainStateLabel values from holisticDashboardDsp.ts
  'READY TO CONNECT': 'STANDBY',
  'NATURAL FLOW': 'FLOW',
  'DEEP RESONANCE': 'RESONANCE',
  'FINDING YOUR RHYTHM': 'TUNING',
  'DEEP RECOVERY': 'RECOVERY',
  'CALM & BALANCED': 'BALANCED',
  'ELEVATED TENSION': 'TENSION',
  'HIGH PHYSICAL STRAIN': 'HIGH STRAIN',
  'SKIPPED-BEAT PATTERN': 'SKIPPED',
  'IRREGULAR BEAT TIMING': 'IRREGULAR',
  'CHECK STRAP CONTACT': 'CHECK STRAP',
  'CHOPPY RHYTHM': 'CHOPPY',
  // Breath phases
  'BREATHE IN': 'INHALE',
  'BREATHE OUT': 'EXHALE',
  'HOLD SOFTLY': 'HOLD',
  'HOLD (FULL)': 'HOLD',
  'HOLD (EMPTY)': 'REST',
  'HOLD FULL': 'HOLD',
  'HOLD EMPTY': 'REST'
};

export function computeSafeChordWidth(
  y: number = DIAL_GEOMETRY.captionY,
  fontSize: number = DIAL_GEOMETRY.captionFontSize
): number {
  const rIn = DIAL_GEOMETRY.ringR - DIAL_GEOMETRY.maxStrokeWidth / 2 - DIAL_GEOMETRY.safeMargin;
  const dy = Math.abs(y - DIAL_GEOMETRY.cy) + fontSize * 0.45;
  return 2 * Math.sqrt(Math.max(0, rIn * rIn - dy * dy));
}

export function estimateSvgCaptionWidth(
  text: string,
  fontSize: number = DIAL_GEOMETRY.captionFontSize,
  letterSpacingEm = 0.04
): number {
  let width = 0;
  for (const ch of text) {
    if (ch === ' ') width += 0.34 * fontSize;
    else if (ch === '-' || ch === '.' || ch === ':' || ch === '/') width += 0.38 * fontSize;
    else if (ch === '%' || ch === 'M' || ch === 'W') width += 0.85 * fontSize;
    else if (/[0-9A-Z]/.test(ch)) width += 0.66 * fontSize;
    else width += 0.56 * fontSize;
  }
  if (text.length > 1) {
    width += (text.length - 1) * letterSpacingEm * fontSize;
  }
  return width;
}

export function formatDialCaption(rawLabel: string): string {
  const cleaned = rawLabel.trim().replace(/\s+/g, ' ').replace(/\.+$/, '');
  if (!cleaned) return '';
  const upper = cleaned.toUpperCase();
  const mapped = CAPTION_MAP[upper];
  if (mapped) return mapped;
  if (upper.length <= DIAL_GEOMETRY.maxCaptionChars) return upper;

  // Fallback: keep complete words that fit within maxCaptionChars (never append ellipsis)
  const words = upper.split(' ');
  let out = '';
  for (const word of words) {
    const candidate = out ? `${out} ${word}` : word;
    if (candidate.length <= DIAL_GEOMETRY.maxCaptionChars) {
      out = candidate;
    } else {
      break;
    }
  }
  return out || upper.slice(0, DIAL_GEOMETRY.maxCaptionChars);
}
