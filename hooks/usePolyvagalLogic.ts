import { useMemo } from 'react';
import { computePorgesBohrerRsa } from '../services/advancedNeurocardiologyDsp';

/**
 * Polyvagal / autonomic-space classifier.
 *
 * A single source of truth shared by the compass canvas (zone dividers) and the
 * state label, so the plotted quadrant and the named state can never disagree.
 *
 * Quadrants (HR on X, RMSSD on Y):
 *   VENTRAL      low HR  + preserved RMSSD   (calm, socially engaged)
 *   PLAY         high HR + preserved RMSSD   (sympathetic + vagal co-activation)
 *   SYMPATHETIC  high HR + low RMSSD         (mobilization / vagal withdrawal)
 *   DORSAL       low HR  + low RMSSD         (conservation / low reserve)
 */
export type AutonomicState = 'VENTRAL' | 'PLAY' | 'SYMPATHETIC' | 'DORSAL' | 'CALIBRATING';

export const ACTIVE_STATES: Exclude<AutonomicState, 'CALIBRATING'>[] = ['VENTRAL', 'PLAY', 'SYMPATHETIC', 'DORSAL'];

export interface AutonomicThresholds {
  /** Heart-rate divider (BPM). Above = mobilized. */
  hrSplit: number;
  /** RMSSD divider (ms). Below = low vagal reserve. */
  rmssdSplit: number;
  source: 'POPULATION' | 'PERSONAL';
}

export interface PersonalBaseline {
  bpm: number;
  bpmSd: number;
  rmssd: number;
  rmssdSd: number;
  samples: number;
  capturedAt: number;
}

/** Umetani et al. (1998) normative median ln(RMSSD) vs age (same curve as the Vagal Age module). */
export const expectedRmssdForAge = (age: number): number => {
  const clamped = Math.max(15, Math.min(85, age || 30));
  return Math.exp(Math.max(2.3, 4.35 - 0.0235 * clamped));
};

export const populationThresholds = (age: number): AutonomicThresholds => ({
  hrSplit: 80,
  // ~0.75 x age-normative median keeps typical healthy adults out of "low reserve"
  rmssdSplit: Math.max(12, expectedRmssdForAge(age) * 0.75),
  source: 'POPULATION'
});

export const personalThresholds = (b: PersonalBaseline): AutonomicThresholds => ({
  hrSplit: b.bpm + Math.max(10, 1.5 * b.bpmSd),
  rmssdSplit: Math.max(8, b.rmssd - Math.max(0.3 * b.rmssd, b.rmssdSd)),
  source: 'PERSONAL'
});

export const classifyAutonomic = (bpm: number, rmssd: number, t: AutonomicThresholds): AutonomicState => {
  if (!(bpm > 0) || !(rmssd > 0)) return 'CALIBRATING';
  const mobilized = bpm >= t.hrSplit;
  const preserved = rmssd >= t.rmssdSplit;
  if (preserved) return mobilized ? 'PLAY' : 'VENTRAL';
  return mobilized ? 'SYMPATHETIC' : 'DORSAL';
};

/** Instantaneous (un-debounced) classification. The module adds smoothing + dwell hysteresis on top. */
export const usePolyvagalLogic = (
  bpm: number,
  rmssd: number,
  thresholds: AutonomicThresholds,
  rrBuffer?: number[]
) =>
  useMemo(() => {
    const pb = rrBuffer && rrBuffer.length >= 24 ? computePorgesBohrerRsa(rrBuffer) : null;
    return {
      state: classifyAutonomic(bpm, rmssd, thresholds),
      pbRsaLnMs2: pb?.ready ? pb.pbRsaLnMs2 : 0,
      p2tRsaMs: pb?.ready ? pb.p2tRsaMs : 0,
      driftRemovedPct: pb?.ready ? pb.driftRemovedPct : 0
    };
  }, [bpm, rmssd, thresholds, rrBuffer]);
