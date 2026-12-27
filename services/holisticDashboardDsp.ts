/**
 * Pure DSP & Synthesis Helpers for the Primary Holistic Biofeedback Console.
 *
 * Computes the composite Holistic Biofeedback Index, DDFA arc gauge geometry,
 * resonance detuning guidance, and live suite status summaries from the unified
 * `DiagnosticsMetrics` stream without any side effects or synthetic data.
 */

import { FOLLOWING, GUIDE_MIN_SEC, type GuideLock } from './guideLock.ts';
import { TASK_FORCE_LF_HF_BOUNDARY_BPM, turnsAreBreaths } from './rhythmSmoothness.ts';
import { vagalReservePct } from './vagalAgeNorms.ts';
import type {
  DiagnosticsMetrics,
  MayerWaveMetrics,
  SpectralMetrics,
  SyntropyMetrics,
  VagalMetrics
} from '../types';

export interface HolisticCompositeSummary {
  ready: boolean;
  holisticScore: number; // 0..100 mode-aware composite biofeedback balance
  scoringMode: 'REST_SPONTANEOUS' | 'RESONANCE_PACING';
  mayerLockPct: number;
  mayerPeakHz: number;
  detuningMHz: number;
  stateLabel: string;
  plainStateLabel: string;
  plainGuidance: string;
  empiricalGuidance: string;
  frontierGuidance: string;
  accentHex: string;
  sqiValidPct: number;
  sqiGated: boolean;
  irregularRhythmFlag?: boolean;
  /** Beats a minute the heart swings with each guided breath; only while it follows the guide. */
  guideSwingBpm?: number;
}

/** About one guided minute in ten swings less than this while on the wave (tests/fixtures/guided-breathing.json). */
const SMALL_SWING_BPM = 10;

const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

export function synthesizeHolisticState(args: {
  bpm: number;
  diagnostics: DiagnosticsMetrics;
  vagal: VagalMetrics;
  spectral: SpectralMetrics;
  mayer: MayerWaveMetrics;
  syntropy: SyntropyMetrics;
  targetBreathBpm: number;
  pacerActive?: boolean;
  /** How the heart moves with the running guide (services/guideLock.ts). */
  guideLock?: GuideLock | null;
  epochRejected: boolean;
  artifactRate: number;
  hasLiveSignal: boolean;
  heartRateOnly?: boolean;
}): HolisticCompositeSummary {
  const {
    bpm,
    diagnostics,
    vagal,
    spectral,
    mayer,
    syntropy,
    targetBreathBpm,
    pacerActive = false,
    guideLock = null,
    epochRejected,
    artifactRate,
    hasLiveSignal,
    heartRateOnly = false
  } = args;

  const scoringMode: HolisticCompositeSummary['scoringMode'] = pacerActive
    ? 'RESONANCE_PACING'
    : 'REST_SPONTANEOUS';
  const sqiValidPct = clamp(
    diagnostics.sanitizerReport?.validEpochPct ?? (1 - artifactRate) * 100,
    0,
    100
  );
  const irregularRhythmFlag = Boolean(diagnostics.sanitizerReport?.irregularRhythmDetected);
  const rhythmPattern = diagnostics.sanitizerReport?.rhythmPattern ?? 'NORMAL_SINUS';
  const ecgNoiseFlag = Boolean(diagnostics.sanitizerReport?.ecgHighFreqNoiseFlag);
  const sqiGated = (epochRejected || artifactRate > 0.2 || ecgNoiseFlag) && !irregularRhythmFlag;

  if (heartRateOnly || !hasLiveSignal || bpm <= 0) {
    return {
      ready: false,
      holisticScore: 0,
      scoringMode,
      mayerLockPct: 0,
      mayerPeakHz: 0,
      detuningMHz: 0,
      ...(heartRateOnly && bpm > 0
        ? {
            stateLabel: 'HEART RATE ONLY',
            plainStateLabel: 'Heart Rate Only',
            plainGuidance:
              'This sensor sends your heart rate but not the time between beats. A strap that sends both, such as the Polar H10, turns on everything else.',
            empiricalGuidance:
              'The sensor sends no RR intervals (heart rate only), so no HRV, spectral or nonlinear metric is computed.',
            frontierGuidance: 'Beat timing is missing, so phase-space and coupling channels stay idle.'
          }
        : {
            stateLabel: 'AWAITING SIGNAL',
            plainStateLabel: 'Ready to Connect',
            plainGuidance: 'Connect your heart sensor or tap Demo in the top bar to start live biofeedback.',
            empiricalGuidance: 'No active RR/ECG stream detected. Awaiting live sensor telemetry.',
            frontierGuidance: 'Phase-space and cardiorespiratory channels idle. Connect sensor to initiate coupling.'
          }),
      accentHex: '#64748b',
      sqiValidPct: 0,
      sqiGated: false,
      irregularRhythmFlag: false
    };
  }

  // With a guide running the score is how much of the heart's movement follows it, which takes 45 s to see
  const guided = pacerActive && guideLock?.ready ? guideLock : null;
  if (pacerActive && !guided && !irregularRhythmFlag && !sqiGated) {
    const seconds = Math.round(guideLock?.seconds ?? 0);
    return {
      ready: false,
      holisticScore: 0,
      scoringMode,
      mayerLockPct: 0,
      mayerPeakHz: 0,
      detuningMHz: 0,
      stateLabel: 'FINDING RHYTHM',
      plainStateLabel: 'Finding Your Rhythm',
      plainGuidance: 'Finding your rhythm. Breathe with the circle, and your score appears in under a minute.',
      empiricalGuidance: `Guide lock: ${seconds} of ${GUIDE_MIN_SEC} s of guided beats.`,
      frontierGuidance: 'Listening for the guide in the beat stream.',
      accentHex: '#38bdf8',
      sqiValidPct,
      sqiGated: false,
      irregularRhythmFlag: false
    };
  }

  // The score reads a rhythm, not a few beats: it waits for the first minute
  const cleanBeatCount = diagnostics.sanitizerReport?.validNnBeats ?? 0;
  const isWarmingUp = diagnostics.readinessContract
    ? !diagnostics.readinessContract.spectralReady
    : diagnostics.vagalState === 'CALIBRATING';
  if (isWarmingUp && !guided && !irregularRhythmFlag) {
    const secondsIn = Math.min(59, Math.round((cleanBeatCount * (diagnostics.meanRr || 0)) / 1000));
    return {
      ready: false,
      holisticScore: 0,
      scoringMode,
      mayerLockPct: 0,
      mayerPeakHz: 0,
      detuningMHz: 0,
      stateLabel: 'WARMING UP',
      plainStateLabel: 'Warming Up',
      plainGuidance: 'Listening to your first minute of heartbeats. Breathe naturally while your score settles.',
      empiricalGuidance: `Warming up: ${secondsIn} of 60 s of clean NN intervals.`,
      frontierGuidance: 'Collecting initial inter-beat trajectory before phase and spectral lock.',
      accentHex: '#38bdf8',
      sqiValidPct,
      sqiGated: false,
      irregularRhythmFlag: false
    };
  }

  const mayerLockPct = clamp(
    mayer?.lockScore ?? mayer?.resonanceScore ?? 0,
    0,
    100
  );
  const mayerPeakHz = (mayer?.peakFreq ?? 0) > 0 ? mayer.peakFreq : diagnostics.mayerPeak || 0;
  const targetHz = clamp(targetBreathBpm / 60, 0.06, 0.16);
  const detuningMHz = mayerPeakHz > 0 ? (mayerPeakHz - targetHz) * 1000 : 0;

  const coh = clamp(spectral?.coherenceScore || 0, 0, 100);
  const syn = clamp(syntropy?.syntropyIndex || 0, 0, 100);

  const rawRmssd = vagal?.rmssd || diagnostics.rmssd || 0;
  const vagalReserve = vagalReservePct(rawRmssd, vagal?.chronologicalAge || 35);

  // Beat-to-beat smoothness (100 when PIP <= 35%, 0 when PIP >= 72%)
  const pip = diagnostics.costaHrf?.ready ? diagnostics.costaHrf.pip : 42;
  const pas = diagnostics.costaHrf?.ready ? diagnostics.costaHrf.pas : 8;
  const pipCounts = irregularRhythmFlag || !turnsAreBreaths(bpm, diagnostics.respRate);
  const smoothnessScore = clamp(
    100 - (pipCounts ? Math.max(0, pip - 34) * 2.4 : 0) - Math.max(0, pas - 12) * 1.4,
    0,
    100
  );

  const ddfaAlpha = diagnostics.ddfa?.ready ? diagnostics.ddfa.alphaT : 0.95;
  const distEnVal = diagnostics.distEntropy?.ready ? diagnostics.distEntropy.distEn : 0.76;

  // Guided: the share of the heart's movement that follows the guide. Resting: reserve, held back when the rhythm is choppy.
  // Signal quality is a gate, never points.
  const rawHolistic =
    pacerActive
      ? 100 * (guided?.follow ?? 0)
      : vagalReserve * (0.75 + 0.0025 * smoothnessScore);

  // Hard Clinical Safety Caps (<= 35 whenever SQI fails, HRF paradox fires, or rhythm irregularity is detected)
  const choppy = Boolean(diagnostics.costaHrf?.paradoxFlag) && !pacerActive;
  const hasSafetyCap = sqiGated || irregularRhythmFlag || choppy;
  const holisticScore = Math.round(
    hasSafetyCap ? clamp(Math.min(35, rawHolistic * 0.45), 5, 35) : clamp(rawHolistic, 0, 100)
  );

  // 1. Pre-Sanitization Irregular Rhythm / Ectopy Pattern (Clean ECG, non-sinus timing)
  if (irregularRhythmFlag) {
    const isEctopy = rhythmPattern === 'ECTOPY_BIGEMINY';
    return {
      ready: true,
      holisticScore,
      scoringMode,
      mayerLockPct,
      mayerPeakHz,
      detuningMHz,
      stateLabel: isEctopy ? 'ECTOPIC RHYTHM PATTERN' : 'IRREGULAR RHYTHM PATTERN',
      plainStateLabel: isEctopy ? 'Skipped-Beat Pattern' : 'Irregular Beat Timing',
      plainGuidance: isEctopy
        ? 'Repeated early or skipped beats detected — rest quietly and check your strap fit.'
        : 'Irregular beat-to-beat timing detected — rest quietly while readings settle.',
      empiricalGuidance: isEctopy
        ? `Pre-sanitization ectopy/bigeminy pattern (PVC count ${diagnostics.sanitizerReport?.pvcCount ?? 0}, bigeminy ${(
            (diagnostics.sanitizerReport?.bigeminyScore ?? 0) * 100
          ).toFixed(0)}%). Composite capped <= 35.`
        : `High beat-to-beat inflection rate (TPR ${((diagnostics.sanitizerReport?.turningPointRatio ?? 0) * 100).toFixed(0)}%, PIP ${pip.toFixed(0)}%) on non-noisy stream. Sinus HRV interpretation suspended.`,
      frontierGuidance: 'Non-sinus point-process irregularity active; attractor & coherence scoring held below safety cap.',
      accentHex: '#f43f5e',
      sqiValidPct,
      sqiGated: false,
      irregularRhythmFlag: true
    };
  }

  // 2. Electrode Contact / Motion Artifact Gate
  if (sqiGated) {
    return {
      ready: true,
      holisticScore,
      scoringMode,
      mayerLockPct,
      mayerPeakHz,
      detuningMHz,
      stateLabel: 'SIGNAL SETTLING',
      plainStateLabel: 'Check Strap Contact',
      plainGuidance: 'Strap contact or movement noise is affecting the signal — adjust your strap and hold still for a few seconds.',
      empiricalGuidance: `Signal quality low (${sqiValidPct.toFixed(0)}% valid NN). Composite capped <= 35 & persistence paused.`,
      frontierGuidance: 'Signal integrity below threshold — attractor and coupling verdicts held.',
      accentHex: '#f59e0b',
      sqiValidPct,
      sqiGated: true,
      irregularRhythmFlag: false
    };
  }

  // 3. Costa HRF Paradox (Elevated RMSSD driven by fragmented alternation rather than smooth RSA)
  if (choppy && diagnostics.costaHrf) {
    return {
      ready: true,
      holisticScore,
      scoringMode,
      mayerLockPct,
      mayerPeakHz,
      detuningMHz,
      stateLabel: 'HRF PARADOX',
      plainStateLabel: 'Choppy Rhythm',
      plainGuidance: 'Your heartbeat is jumping back and forth rather than flowing in smooth waves — soften and lengthen your out-breaths.',
      empiricalGuidance: `Costa HRF Paradox: elevated RMSSD (${rawRmssd.toFixed(0)} ms) with fragmented alternation (PIP ${diagnostics.costaHrf.pip.toFixed(0)}%). Composite capped <= 35.`,
      frontierGuidance: 'Sinoatrial phase continuity fragmented; lengthen smooth exhalation to restore respiratory entrainment.',
      accentHex: '#f43f5e',
      sqiValidPct,
      sqiGated: false,
      irregularRhythmFlag: false
    };
  }

  // 4. Guided breathing: the words come from the same two numbers as the score
  if (guided) {
    const following = guided.follow >= FOLLOWING;
    const small = following && guided.swingBpm < SMALL_SWING_BPM;
    const nudge = !following
      ? 'Your heart is not on the wave yet. Let your belly move with the circle.'
      : small
        ? 'On the wave. Breathe a little deeper.'
        : 'Your heart moves with every breath. Stay here.';
    return {
      ready: true,
      holisticScore,
      scoringMode,
      mayerLockPct,
      mayerPeakHz,
      detuningMHz,
      stateLabel: following ? 'GUIDE LOCK' : 'BELOW GUIDE LOCK',
      plainStateLabel: following ? 'On the Wave' : 'Joining the Wave',
      plainGuidance: nudge,
      empiricalGuidance: `Guide lock ${(100 * guided.follow).toFixed(0)}% of heart-rate variance at ${targetBreathBpm.toFixed(1)}/min over ${Math.round(guided.seconds)} s · RSA ${guided.swingBpm.toFixed(1)} BPM peak to trough · RMSSD ${rawRmssd.toFixed(0)} ms.`,
      frontierGuidance: `Heart and guide share ${(100 * guided.follow).toFixed(0)}% of their motion (Syntropy ${syn.toFixed(0)}%).`,
      accentHex: following ? '#2dd4bf' : '#38bdf8',
      sqiValidPct,
      sqiGated: false,
      irregularRhythmFlag: false,
      ...(following ? { guideSwingBpm: guided.swingBpm } : {})
    };
  }

  // 5. Spontaneous Rest Mode States (pacer OFF)
  if (diagnostics.isExercising && !diagnostics.ddfa?.pemOverexertionRisk) {
    return {
      ready: false,
      holisticScore: 0,
      scoringMode,
      mayerLockPct,
      mayerPeakHz,
      detuningMHz,
      stateLabel: 'ACTIVE',
      plainStateLabel: 'Active',
      plainGuidance: 'Your heart is working. The balance score reads you at rest, so it comes back once you settle.',
      empiricalGuidance: `HR ${Math.round(bpm)} BPM is above resting range. The composite is a resting score and is held during effort.`,
      frontierGuidance: 'Resting reserve is held while the heart carries a load.',
      accentHex: '#38bdf8',
      sqiValidPct,
      sqiGated: false,
      irregularRhythmFlag: false
    };
  }

  if (diagnostics.isExercising && diagnostics.ddfa) {
    return {
      ready: true,
      holisticScore,
      scoringMode,
      mayerLockPct,
      mayerPeakHz,
      detuningMHz,
      stateLabel: 'EXERTION / ABOVE VT1',
      plainStateLabel: 'High Physical Strain',
      plainGuidance: 'Your body is working hard right now — slow down or start a couple minutes of recovery breathing.',
      empiricalGuidance: `DDFA alpha(t) = ${diagnostics.ddfa.alphaT.toFixed(2)} (< 0.75 HRVT1) at ${Math.round(bpm)} BPM.`,
      frontierGuidance: 'Short-scale fractal correlation compressed under sympathetic/metabolic load.',
      accentHex: '#fb7185',
      sqiValidPct,
      sqiGated: false,
      irregularRhythmFlag: false
    };
  }

  // Flow without a guide means the breath itself is slow and the heart follows it, not that a slow
  // blood-pressure wave is present while the person breathes at 15 a minute
  const breathRidesTheWave =
    diagnostics.respRate > 0 &&
    diagnostics.respRate < TASK_FORCE_LF_HF_BOUNDARY_BPM &&
    Math.abs(diagnostics.respRate - mayerPeakHz * 60) <= 1.2;
  if (breathRidesTheWave && coh >= 60) {
    return {
      ready: true,
      holisticScore,
      scoringMode,
      mayerLockPct,
      mayerPeakHz,
      detuningMHz,
      stateLabel: 'SPONTANEOUS COHERENCE',
      plainStateLabel: 'Natural Flow',
      plainGuidance: 'Your heart and breathing are naturally synced in a deep, restorative wave.',
      empiricalGuidance: `Unpaced coherence ${coh.toFixed(0)}% at ${diagnostics.respRate.toFixed(1)} breaths/min (Mayer lock ${mayerLockPct.toFixed(0)}%, RMSSD ${rawRmssd.toFixed(0)} ms).`,
      frontierGuidance: `Endogenous 0.1 Hz phase-locking active.`,
      accentHex: '#2dd4bf',
      sqiValidPct,
      sqiGated: false,
      irregularRhythmFlag: false
    };
  }

  if (holisticScore >= 55) {
    return {
      ready: true,
      holisticScore,
      scoringMode,
      mayerLockPct,
      mayerPeakHz,
      detuningMHz,
      stateLabel: holisticScore >= 78 ? 'STRONG VAGAL RESERVE' : 'CALM RESTING BALANCE',
      plainStateLabel: holisticScore >= 78 ? 'Deep Recovery' : 'Calm & Balanced',
      plainGuidance: 'Your heart rhythm looks smooth and well-recovered. Tap Breathe anytime to sync into deeper resonance.',
      empiricalGuidance: `Spontaneous rest: RMSSD ${rawRmssd.toFixed(0)} ms · PRSA DC ${
        diagnostics.shortTermPrsa?.ready ? `${diagnostics.shortTermPrsa.dcMs.toFixed(1)} ms` : '--'
      } · HRF PIP ${pip.toFixed(0)}% · SQI ${sqiValidPct.toFixed(0)}%.`,
      frontierGuidance: `Adaptive 1/f resting complexity (DDFA ${ddfaAlpha.toFixed(2)}, DistEn ${distEnVal.toFixed(2)}).`,
      accentHex: '#10b981',
      sqiValidPct,
      sqiGated: false,
      irregularRhythmFlag: false
    };
  }

  if (holisticScore >= 38) {
    return {
      ready: true,
      holisticScore,
      scoringMode,
      mayerLockPct,
      mayerPeakHz,
      detuningMHz,
      stateLabel: 'MODERATE VAGAL RESERVE',
      plainStateLabel: 'Steady',
      plainGuidance: 'Your heart rhythm is in the middle of its range. A few minutes of slow breathing can lift it.',
      empiricalGuidance: `Resting RMSSD ${rawRmssd.toFixed(0)} ms · HR ${Math.round(bpm)} BPM · PIP ${pip.toFixed(0)}% · SQI ${sqiValidPct.toFixed(0)}%.`,
      frontierGuidance: `Adaptive 1/f resting complexity (DDFA ${ddfaAlpha.toFixed(2)}, DistEn ${distEnVal.toFixed(2)}).`,
      accentHex: '#38bdf8',
      sqiValidPct,
      sqiGated: false,
      irregularRhythmFlag: false
    };
  }

  return {
    ready: true,
    holisticScore,
    scoringMode,
    mayerLockPct,
    mayerPeakHz,
    detuningMHz,
    stateLabel: 'SYMPATHETIC TILT',
    plainStateLabel: 'Elevated Tension',
    plainGuidance: 'Your nervous system is a little revved up — try two minutes of slow, gentle exhales with the breathing guide.',
    empiricalGuidance: `Resting RMSSD ${rawRmssd.toFixed(0)} ms · HR ${Math.round(bpm)} BPM · PIP ${pip.toFixed(0)}%. Start resonance pacing to recruit vagal gain.`,
    frontierGuidance: `Berntson ${diagnostics.bivariateAutonomic?.quadrant.replace(/_/g, ' ') || 'CALIBRATING'}.`,
    accentHex: '#f59e0b',
    sqiValidPct,
    sqiGated: false,
    irregularRhythmFlag: false
  };
}
