import { lnRmssdAtPercentile, normForAge } from '../services/vagalAgeNorms.ts';

/**
 * Where the four zones of the autonomic compass meet, shared by its canvases (zone dividers) and by
 * the state label (`classifyClassicAutonomic`), so the two can never disagree.
 *
 * Zones (HR on X, RMSSD on Y):
 *   VENTRAL      low HR  + RMSSD within the usual range   (calm, socially engaged)
 *   PLAY         high HR + preserved RMSSD                (sympathetic + vagal co-activation)
 *   SYMPATHETIC  high HR + low RMSSD                      (mobilization / vagal withdrawal)
 *   DORSAL       low HR  + RMSSD far below the usual      (conservation / low reserve)
 */
export type AutonomicState = 'VENTRAL' | 'PLAY' | 'SYMPATHETIC' | 'DORSAL' | 'CALIBRATING';

export const ACTIVE_STATES: Exclude<AutonomicState, 'CALIBRATING'>[] = ['VENTRAL', 'PLAY', 'SYMPATHETIC', 'DORSAL'];

export interface AutonomicThresholds {
  /** Heart-rate divider (BPM). Above = mobilized. */
  hrSplit: number;
  /** RMSSD divider (ms) while the heart runs fast. Below = the vagal brake has let go. */
  rmssdSplit: number;
  /** RMSSD divider (ms) while the heart is slow. Lower: healthy people differ widely here at rest. */
  rmssdLow: number;
  source: 'POPULATION' | 'PERSONAL';
}

export interface PersonalBaseline {
  bpm: number;
  bpmSd: number;
  rmssd: number;
  rmssdSd: number;
  lnRmssd?: number;
  lnRmssdSd?: number;
  samples: number;
  capturedAt: number;
}

/** Shared normative median RMSSD vs age (exact same curve as VagalAgeModule / vagalAgeNorms.ts). */
export const expectedRmssdForAge = (age: number): number => normForAge(age || 30, 'pooled');

export const populationThresholds = (age: number): AutonomicThresholds => ({
  hrSplit: 80,
  rmssdSplit: Math.max(12, expectedRmssdForAge(age) * 0.75),
  // Only one healthy adult in twenty rests below this. At 0.75 of the median it was more than one in four.
  rmssdLow: Math.max(6, Math.exp(lnRmssdAtPercentile(age || 30, 5))),
  source: 'POPULATION'
});

export const personalThresholds = (b: PersonalBaseline): AutonomicThresholds => {
  const rmssdSplit =
    typeof b.lnRmssd === 'number' && typeof b.lnRmssdSd === 'number' && b.lnRmssd > 0
      ? Math.max(8, Math.exp(b.lnRmssd - Math.max(0.35, b.lnRmssdSd)))
      : Math.max(8, b.rmssd - Math.max(0.3 * b.rmssd, b.rmssdSd));
  const rmssdLow =
    typeof b.lnRmssd === 'number' && typeof b.lnRmssdSd === 'number' && b.lnRmssd > 0
      ? Math.exp(b.lnRmssd - Math.max(0.7, 2 * b.lnRmssdSd))
      : b.rmssd - Math.max(0.5 * b.rmssd, 2 * b.rmssdSd);
  return {
    hrSplit: b.bpm + Math.max(10, 1.5 * b.bpmSd),
    rmssdSplit,
    rmssdLow: Math.max(6, rmssdLow),
    source: 'PERSONAL'
  };
};
