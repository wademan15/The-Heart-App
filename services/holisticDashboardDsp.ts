/**
 * Pure DSP & Synthesis Helpers for the Primary Holistic Biofeedback Console.
 *
 * Computes the composite Holistic Biofeedback Index, DDFA arc gauge geometry,
 * resonance detuning guidance, and live suite status summaries from the unified
 * `DiagnosticsMetrics` stream without any side effects or synthetic data.
 */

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
}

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

  const cleanBeatCount = diagnostics.sanitizerReport?.validNnBeats ?? 0;
  const isEarlyWarmup =
    diagnostics.readinessContract
      ? !diagnostics.readinessContract.cardiacReady
      : diagnostics.vagalState === 'CALIBRATING' &&
        (diagnostics.meanRr <= 0 || (cleanBeatCount > 0 && cleanBeatCount < 12));
  if (isEarlyWarmup && !irregularRhythmFlag) {
    return {
      ready: false,
      holisticScore: 0,
      scoringMode,
      mayerLockPct: 0,
      mayerPeakHz: 0,
      detuningMHz: 0,
      stateLabel: 'WARMING UP',
      plainStateLabel: 'Warming Up',
      plainGuidance: 'Listening to your first few heartbeats — breathe naturally while readings settle.',
      empiricalGuidance: `Warming up (${cleanBeatCount}/16 clean NN intervals): autonomic rhythm settling.`,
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

  // Vagal reserve: prefer HR-corrected Sacha cRMSSD or PRSA DC alongside ln(RMSSD)
  const rawRmssd = Math.max(4, vagal?.rmssd || diagnostics.rmssd || 12);
  const effRmssd = diagnostics.hrCorrectedHrv?.ready
    ? Math.max(rawRmssd * 0.75, diagnostics.hrCorrectedHrv.correctedRmssd)
    : rawRmssd;
  const vagalLnNorm = clamp(
    ((Math.log(Math.max(5, effRmssd)) - Math.log(10)) / (Math.log(80) - Math.log(10))) * 100,
    0,
    100
  );
  const prsaDcNorm = diagnostics.shortTermPrsa?.ready
    ? clamp(((diagnostics.shortTermPrsa.dcMs - 4) / 22) * 100, 0, 100)
    : vagalLnNorm;
  const vagalReserve = 0.65 * vagalLnNorm + 0.35 * prsaDcNorm;

  // Beat-to-beat sinus smoothness (100 when PIP <= 35%, 0 when PIP >= 72% white-noise/AFib fragmentation)
  const pip = diagnostics.costaHrf?.ready ? diagnostics.costaHrf.pip : 42;
  const pas = diagnostics.costaHrf?.ready ? diagnostics.costaHrf.pas : 8;
  const smoothnessScore = clamp(100 - Math.max(0, pip - 34) * 2.4 - Math.max(0, pas - 12) * 1.4, 0, 100);

  // Adaptive 1/f pink richness (rewards physiological multi-scale variability; penalizes zero-noise rigid sines & white noise)
  const ddfaAlpha = diagnostics.ddfa?.ready ? diagnostics.ddfa.alphaT : 0.95;
  const distEnVal = diagnostics.distEntropy?.ready ? diagnostics.distEntropy.distEn : 0.76;
  const alphaHealth =
    ddfaAlpha >= 0.75 && ddfaAlpha <= 1.22
      ? 92
      : ddfaAlpha > 1.22
        ? clamp(92 - (ddfaAlpha - 1.22) * 95, 25, 92)
        : clamp(30 + ((ddfaAlpha - 0.35) / 0.4) * 60, 10, 80);
  const richnessHealth = clamp(((distEnVal - 0.35) / 0.5) * 100, 15, 100);
  const pinkComplexityScore = 0.55 * alphaHealth + 0.45 * richnessHealth;

  let rawHolistic = 0;
  if (scoringMode === 'RESONANCE_PACING') {
    // Paced Resonance Mode: score baroreflex 0.1 Hz lock, coherence, vagal swing & clean SQI;
    // penalize synthetic zero-variability rigidity if DistEn collapses.
    const rigidSinePenalty = distEnVal > 0 && distEnVal < 0.48 ? 18 : 0;
    rawHolistic =
      0.36 * mayerLockPct +
      0.17 * coh +
      0.20 * vagalReserve +
      0.15 * sqiValidPct +
      0.12 * smoothnessScore -
      rigidSinePenalty;
  } else {
    // Spontaneous Rest Mode: NEVER penalize calm 12-16 bpm breathing for lacking a 0.10 Hz Mayer peak!
    // Score on Vagal Reserve + Sinus Smoothness + Clean SQI + Pink 1/f Complexity.
    const spontaneousResonanceBonus = mayerLockPct >= 60 && smoothnessScore >= 65 ? 6 : 0;
    rawHolistic =
      0.38 * vagalReserve +
      0.27 * smoothnessScore +
      0.20 * sqiValidPct +
      0.15 * pinkComplexityScore +
      spontaneousResonanceBonus;
  }

  // Hard Clinical Safety Caps (<= 35 whenever SQI fails, HRF paradox fires, or rhythm irregularity is detected)
  const hasSafetyCap = sqiGated || irregularRhythmFlag || Boolean(diagnostics.costaHrf?.paradoxFlag);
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
  if (diagnostics.costaHrf?.paradoxFlag) {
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

  // 4. Resonance Pacing Mode States
  if (scoringMode === 'RESONANCE_PACING') {
    if (holisticScore >= 70 && mayerLockPct >= 55) {
      return {
        ready: true,
        holisticScore,
        scoringMode,
        mayerLockPct,
        mayerPeakHz,
        detuningMHz,
        stateLabel: 'RESONANT LOCK',
        plainStateLabel: 'Deep Resonance',
        plainGuidance: 'Your heart and breath are moving together in smooth harmony. Keep breathing effortlessly.',
        empiricalGuidance: `Baroreflex resonance lock ${mayerLockPct.toFixed(0)}% (peak ${(mayerPeakHz * 60).toFixed(1)}/min, Coherence ${coh.toFixed(0)}%, SQI ${sqiValidPct.toFixed(0)}%).`,
        frontierGuidance: `Cardiorespiratory phase-lock engaged (Syntropy ${syn.toFixed(0)}%).`,
        accentHex: '#2dd4bf',
        sqiValidPct,
        sqiGated: false,
        irregularRhythmFlag: false
      };
    }

    const nudge =
      Math.abs(detuningMHz) > 8 && mayerPeakHz > 0
        ? detuningMHz > 0
          ? `Try breathing a touch brisker, around ${Math.min(7.0, targetBreathBpm + 0.3).toFixed(1)} breaths/min.`
          : `Try breathing a touch slower, around ${Math.max(4.5, targetBreathBpm - 0.3).toFixed(1)} breaths/min.`
        : `Follow the ${targetBreathBpm.toFixed(1)} breaths/min wave with a soft, relaxed exhale.`;

    return {
      ready: true,
      holisticScore,
      scoringMode,
      mayerLockPct,
      mayerPeakHz,
      detuningMHz,
      stateLabel: 'TUNING RESONANCE',
      plainStateLabel: 'Finding Your Rhythm',
      plainGuidance: nudge,
      empiricalGuidance: `Pacing ${targetBreathBpm.toFixed(1)} bpm · Mayer lock ${mayerLockPct.toFixed(0)}% · RMSSD ${rawRmssd.toFixed(0)} ms. ${nudge}`,
      frontierGuidance: `Entraining 0.1 Hz baroreflex loop. ${nudge}`,
      accentHex: '#38bdf8',
      sqiValidPct,
      sqiGated: false,
      irregularRhythmFlag: false
    };
  }

  // 5. Spontaneous Rest Mode States (pacer OFF)
  if (diagnostics.ddfa?.ready && diagnostics.ddfa.pemOverexertionRisk && bpm >= 88) {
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

  if (mayerLockPct >= 62 && holisticScore >= 72) {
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
      empiricalGuidance: `Spontaneous Mayer entrainment (${mayerLockPct.toFixed(0)}%, RMSSD ${rawRmssd.toFixed(0)} ms, PIP ${pip.toFixed(0)}%).`,
      frontierGuidance: `Endogenous 0.1 Hz phase-locking active.`,
      accentHex: '#2dd4bf',
      sqiValidPct,
      sqiGated: false,
      irregularRhythmFlag: false
    };
  }

  if (holisticScore >= 62) {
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
