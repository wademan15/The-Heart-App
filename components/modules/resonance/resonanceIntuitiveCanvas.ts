/**
 * Pure telemetry transforms & 60 fps canvas helpers for the Resonance Tuner
 * Intuitive Bento Dashboard (`Personal Pace Finder`).
 *
 * Strictly zero DOM/window side effects at import time so Node unit tests import it cleanly.
 */

import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives.tsx';

export type ResonanceScanStateLike = 'IDLE' | 'SCANNING' | 'COMPLETE' | 'NO_SIGNAL';

export interface PaceFinderSummary {
  bestOrActivePaceBpm: number | null;
  matchScorePct: number | null;
  statusLabel: 'Best Found' | 'Testing Pace' | 'Settling' | 'Ready' | 'Saved Pace';
  breathCycleSec: number | null;
}

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
}

export function computePaceFinderSummary(params: {
  status: ResonanceScanStateLike;
  signalNoisy: boolean;
  isSignalFresh: boolean;
  settling: boolean;
  activeStepRateBpm: number;
  outcomeRateBpm: number | null;
  outcomeConfidence: number | null;
  savedProfileRateBpm: number | null;
  liveSmoothness: number | null;
}): PaceFinderSummary {
  const {
    status,
    signalNoisy,
    isSignalFresh,
    settling,
    activeStepRateBpm,
    outcomeRateBpm,
    outcomeConfidence,
    savedProfileRateBpm,
    liveSmoothness
  } = params;

  const bestOrActivePaceBpm =
    status === 'COMPLETE' && outcomeRateBpm !== null
      ? outcomeRateBpm
      : status === 'SCANNING'
        ? activeStepRateBpm
        : savedProfileRateBpm;

  const breathCycleSec =
    bestOrActivePaceBpm !== null && bestOrActivePaceBpm > 0
      ? Math.round((60 / bestOrActivePaceBpm) * 10) / 10
      : null;

  if (status === 'SCANNING') {
    if (signalNoisy || !isSignalFresh) {
      return {
        bestOrActivePaceBpm,
        matchScorePct: null,
        statusLabel: 'Settling',
        breathCycleSec
      };
    }
    return {
      bestOrActivePaceBpm,
      matchScorePct: !settling && liveSmoothness !== null ? Math.round(clamp(liveSmoothness * 100, 0, 100)) : null,
      statusLabel: settling ? 'Settling' : 'Testing Pace',
      breathCycleSec
    };
  }

  if (status === 'COMPLETE' && outcomeRateBpm !== null) {
    return {
      bestOrActivePaceBpm: outcomeRateBpm,
      matchScorePct: outcomeConfidence !== null ? Math.round(clamp(outcomeConfidence * 100, 0, 100)) : null,
      statusLabel: 'Best Found',
      breathCycleSec
    };
  }

  if (savedProfileRateBpm !== null) {
    return {
      bestOrActivePaceBpm: savedProfileRateBpm,
      matchScorePct: liveSmoothness !== null && isSignalFresh && !signalNoisy ? Math.round(clamp(liveSmoothness * 100, 0, 100)) : null,
      statusLabel: 'Saved Pace',
      breathCycleSec
    };
  }

  return {
    bestOrActivePaceBpm: null,
    matchScorePct: null,
    statusLabel: 'Ready',
    breathCycleSec: null
  };
}

export function buildResonanceIntuitiveCoachingLine(params: {
  status: ResonanceScanStateLike;
  signalNoisy: boolean;
  isSignalFresh: boolean;
  settling: boolean;
  settleLeftSec: number;
  stepNumber: number;
  plannedSteps: number;
  activeStepRateBpm: number;
  outcomeRateBpm: number | null;
  savedProfileRateBpm: number | null;
  isPracticeRunning: boolean;
}): IntuitiveLiveCoaching {
  const {
    status,
    signalNoisy,
    isSignalFresh,
    settling,
    settleLeftSec,
    stepNumber,
    plannedSteps,
    activeStepRateBpm,
    outcomeRateBpm,
    savedProfileRateBpm,
    isPracticeRunning
  } = params;

  if (signalNoisy) {
    return {
      tone: 'amber',
      text: 'Signal noise detected — adjust your chest strap and stay still briefly. Noisy beats are excluded from scoring.'
    };
  }
  if (status === 'SCANNING') {
    if (!isSignalFresh) {
      return {
        tone: 'neutral',
        text: 'Waiting for fresh heartbeats — keep breathing smoothly with the guide.'
      };
    }
    return settling
      ? {
          tone: 'sky',
          text: `Pace ${stepNumber} of ${plannedSteps} (${activeStepRateBpm.toFixed(1)}/min) — settling in for ${Math.ceil(settleLeftSec)} seconds.`
        }
      : {
          tone: 'teal',
          text: `Pace ${stepNumber} of ${plannedSteps} (${activeStepRateBpm.toFixed(1)}/min) — measuring how smoothly your heart follows your breath.`
        };
  }
  if (status === 'COMPLETE' && outcomeRateBpm !== null) {
    return {
      tone: 'teal',
      text: `Your calmest breathing pace is ${outcomeRateBpm.toFixed(2)} breaths per minute. Tap Use This Pace to sync it across the app.`
    };
  }
  if (status === 'NO_SIGNAL') {
    return {
      tone: 'amber',
      text: 'Signal was too noisy across the test paces. Check strap contact, sit comfortably, and try again.'
    };
  }
  if (savedProfileRateBpm !== null) {
    return isPracticeRunning
      ? {
          tone: 'teal',
          text: `Breathing at your saved pace (${savedProfileRateBpm.toFixed(1)}/min). Keep shoulders soft and exhales unhurried.`
        }
      : {
          tone: 'sky',
          text: `Saved best pace: ${savedProfileRateBpm.toFixed(1)} breaths per minute. Practice anytime or run a new check below.`
        };
  }
  return {
    tone: 'neutral',
    text: 'Start a guided pace check to discover which slow breathing speed gives your heart the smoothest calm wave.'
  };
}
