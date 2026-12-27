/**
 * Pure spoken-guide data shared between services/sessionVoice.ts and services/voiceCatalog.ts
 * so the voice catalog imports the real source strings without circular dependencies.
 */

export type VoiceZone = 'low' | 'mid' | 'high';

export const DEFAULT_OPENING = 'Settle in, and follow the breath.';

export const DEFAULT_TIPS: readonly string[] = [
  'Let your shoulders drop and your jaw rest loose.',
  'Breathe in through your nose and let the belly stay soft.',
  'Keep each breath light and easy, with no need to fill up.',
  'When your mind drifts, gently bring it back to the breath.'
];

export const LOST_SIGNAL_LINE =
  'Your heart signal is faint. Check that the sensor sits snug on your skin.';

export const CLOSING_CUE_LINE = 'Three more breaths.';

export const SPOKEN_GUIDE_ON_LINE = 'Spoken guide on.';

export const PHASE_WORDS: readonly string[] = [
  'Breathe in',
  'Breathe out',
  'Hold',
  'Rest'
];

export const ZONE_LINES: Record<VoiceZone, readonly string[]> = {
  high: [
    'Your heart is moving with your breath. Stay right there.',
    'Heart and breath are moving together now. Keep it easy.',
    'Your heart is in step with your breathing. Nothing to change.',
    'Your heart is following the breath. Let it carry on.'
  ],
  low: [
    'Let the breath get smaller and softer. There is nothing to push.',
    'Ease your shoulders and let the exhale take its time.',
    'No need to force the rhythm. Just settle into a gentle breath.',
    'Soften your belly and let each breath stay light and unhurried.'
  ],
  mid: [
    'Part of your heart rhythm is following the breath. Keep going.',
    'Stay with the pace. Let the exhale stay smooth and even.',
    'Your heart is partly with the breath. Keep it relaxed.'
  ]
};

export const ALL_ZONE_LINES: readonly string[] = [
  ...ZONE_LINES.high,
  ...ZONE_LINES.low,
  ...ZONE_LINES.mid
];

const ONES_WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen'
];

const TENS_WORDS = ['', '', 'twenty', 'thirty', 'forty', 'fifty'];

export function numberToWords(n: number): string {
  const v = Math.max(0, Math.round(n));
  if (v < 20) return ONES_WORDS[v];
  if (v < 60) {
    const tens = Math.floor(v / 10);
    const ones = v % 10;
    return ones === 0 ? TENS_WORDS[tens] : `${TENS_WORDS[tens]}-${ONES_WORDS[ones]}`;
  }
  return String(v);
}
