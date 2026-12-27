import type { BreathPhase } from '../types';

/**
 * The one breath clock. The header pacer, the docked snapshot and every instrument read the
 * same cycle from here, so no two of them can show a different point of the same breath.
 */
export interface PacerPattern {
  inhale: number;
  holdIn: number;
  exhale: number;
  holdOut: number;
}

export interface PacerState {
  phase: BreathPhase;
  /** 0..1 inside the current phase. */
  progress: number;
  /** Seconds left in the current phase. */
  timeLeft: number;
  /** 0..1 inside the whole breath. */
  totalProgress: number;
}

/** Orb size of an empty breath; a full breath is 1. */
export const PACER_ORB_MIN = 0.28;

export function orbScaleFromBreathVolume(volume01: number): number {
  return PACER_ORB_MIN + (1 - PACER_ORB_MIN) * Math.max(0, Math.min(1, volume01));
}

export function breathVolumeFromOrbScale(orbScale: number): number {
  return Math.max(0, Math.min(1, (orbScale - PACER_ORB_MIN) / (1 - PACER_ORB_MIN)));
}

/** Lung fullness 0..1 at a point of a phase, with the soft turn the orb uses. */
export function breathVolumeAtPhase(phase: BreathPhase, progress: number): number {
  const p = Math.max(0, Math.min(1, progress));
  if (phase === 'Inhale') return 0.5 - 0.5 * Math.cos(Math.PI * p);
  if (phase === 'Hold (Full)') return 1;
  if (phase === 'Exhale') return 0.5 + 0.5 * Math.cos(Math.PI * p);
  return 0;
}

export function pacerStateAt(elapsedMs: number, pattern: PacerPattern): PacerState {
  const steps: [BreathPhase, number][] = [
    ['Inhale', Math.max(0, pattern.inhale)],
    ['Hold (Full)', Math.max(0, pattern.holdIn)],
    ['Exhale', Math.max(0, pattern.exhale)],
    ['Hold (Empty)', Math.max(0, pattern.holdOut)]
  ];
  const cycle = steps.reduce((sum, [, dur]) => sum + dur, 0);
  if (!(cycle > 0) || !Number.isFinite(elapsedMs)) {
    return { phase: 'Inhale', progress: 0, timeLeft: 0, totalProgress: 0 };
  }
  const t = (((elapsedMs / 1000) % cycle) + cycle) % cycle;
  let start = 0;
  for (const [phase, dur] of steps) {
    if (dur > 0 && t < start + dur) {
      return {
        phase,
        progress: (t - start) / dur,
        timeLeft: start + dur - t,
        totalProgress: t / cycle
      };
    }
    start += dur;
  }
  return { phase: 'Inhale', progress: 0, timeLeft: steps[0][1], totalProgress: 0 };
}

/**
 * A pacer state whose fields are worked out at the moment they are read. App re-renders only
 * when the phase turns, so a plain object would hand instruments a progress stuck at the
 * start of the phase; this one is right whenever a drawing loop looks at it.
 */
export function createLivePacerState(read: () => PacerState): PacerState {
  return {
    get phase() {
      return read().phase;
    },
    get progress() {
      return read().progress;
    },
    get timeLeft() {
      return read().timeLeft;
    },
    get totalProgress() {
      return read().totalProgress;
    }
  };
}
