import React, { useState, useEffect, useRef, useCallback, useContext, useMemo } from 'react';
import {
  AlertTriangle,
  Award,
  Music,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  Wind
} from 'lucide-react';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout, GlobalLensContext } from '../shared/DualLensCard';
import {
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import { audioArbiter } from '../../services/audioArbiter';
import { breathSessionBridge, type DockedBreathSnapshot } from '../../services/breathSessionBridge';
import { harmonicsAudio } from '../../services/harmonicsAudio';
import {
  HARMONICS_ARTIFACT_CENTS,
  HARMONICS_LOCK_CENTS,
  HARMONICS_MAX_BEATS,
  HARMONICS_MIN_RR_MS,
  HARMONICS_MAX_RR_MS,
  HARMONICS_REFERENCE_C_HZ,
  HARMONICS_WARMUP_BEATS,
  type CentHistogramModel,
  type HarmonicsOperationalState,
  type HarmonicsPersonalRecords,
  type RawBeat,
  clearHarmonicsRecords,
  computeCentHistogram,
  computeHarmonicStats,
  computeHysteresisTier,
  diffNewRrBeats,
  evaluateHarmonicsState,
  inspectHistogramBin,
  lissajousPair,
  loadHarmonicsRecords,
  mergeHarmonicsRecord,
  recoverHeartHzFromValue,
  recoverRrPairFromInterval,
  resolveHarmonicsProvenance,
  saveHarmonicsRecords,
  snapToTemperamentSafe
} from '../../services/harmonicsDsp';
import { SpectrumFluid, glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { BreathPhase, DiagnosticsMetrics, HarmonicMetrics, TuningSystem } from '../../types';
import { CgsaSeparationPanel } from './research/ResearchTelemetryStrips';

interface Props {
  metrics: HarmonicMetrics;
  diagnostics?: DiagnosticsMetrics;
  rrIntervals?: number[];
  onSetTuningSystem: (system: TuningSystem) => void;
  /** Optional SQI, hardware provenance, and unified central Breath Pacer props from App.tsx */
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  pacerState?: {
    phase: BreathPhase;
    progress: number;
    timeLeft: number;
    totalProgress: number;
  };
  isPacerRunning?: boolean;
  onSetPacerRate?: (rateBpm: number, startIfStopped?: boolean, inhaleFrac?: number) => void;
  onStopPacer?: () => void;
  onOpenBreathPacer?: () => void;
  chestRespBpm?: number;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
  id: string;
  index: number;
  isMinimized: boolean;
  isDragOver?: boolean;
  onToggleMinimize: (id: string) => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  onOpenInfo: () => void;
  onTogglePower?: (id: string) => void;
  isPowered?: boolean;
}

const TUNING_OPTIONS: { id: TuningSystem; label: string }[] = [
  { id: 'JUST_INTONATION', label: 'Just Intonation (Pure)' },
  { id: 'PYTHAGOREAN', label: 'Pythagorean (3:2 stack)' },
  { id: 'MEANTONE', label: 'Meantone (1/4 Comma)' },
  { id: 'WELL_TEMPERED', label: 'Werckmeister III' },
  { id: '12_TET', label: '12-TET (Modern)' },
  { id: '19_EDO', label: '19-EDO (Microtonal)' }
];

const GUIDED_BREATH_BPM = 6.0;
const GUIDED_INHALE_FRAC = 0.42;

const TIER_COLORS_DARK = [
  { hex: '#06b6d4', r: 6, g: 182, b: 212 },
  { hex: '#10b981', r: 16, g: 185, b: 129 },
  { hex: '#f59e0b', r: 245, g: 158, b: 11 }
] as const;

const TIER_COLORS_LIGHT = [
  { hex: '#0891b2', r: 8, g: 145, b: 178 },
  { hex: '#059669', r: 5, g: 150, b: 105 },
  { hex: '#d97706', r: 217, g: 119, b: 6 }
] as const;

interface HarmonicsLensCopy {
  subtitle: string;
  temperamentLabel: string;
  dominant: string;
  consonance: string;
  lock: string;
  balance: string;
  root: string;
  artifacts: string;
  histTitle: string;
  timeTitle: string;
  devPrefix: string;
  devFallback: string;
  devFlat: string;
  devPure: string;
  devSharp: string;
  inTuneBadge: string;
  artifactTag: string;
  standbyHint: string;
  staleHint: string;
  sqiBanner: string;
  rigidBanner: (rmssd: number, unisonPct: number) => string;
  audioOn: string;
  audioOff: string;
  pluckLabel: string;
  pacerStart: string;
  pacerStop: string;
  pacerStudio: string;
  statePrefix: Record<HarmonicsOperationalState, string>;
  tierLabel: [string, string, string];
  tooltips: {
    dominant: string;
    consonance: string;
    lock: string;
    balance: string;
    root: string;
    artifacts: string;
  };
  cue: (dominant: string, cons: number, slowPct: number) => string;
  rigidCue: (rmssd: number, unisonPct: number) => string;
  sqiCue: string;
  staleCue: string;
  warmupCue: (nValid: number) => string;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', HarmonicsLensCopy> = {
  INTUITIVE: {
    subtitle: 'How musically your heartbeats step',
    temperamentLabel: 'Musical scale',
    dominant: 'Main Note Step',
    consonance: 'Sweetness',
    lock: 'Right In Tune',
    balance: 'Slowing / Quickening',
    root: 'Your Heart Note',
    artifacts: 'Skipped Beats',
    histTitle: 'How big each beat-to-beat step was',
    timeTitle: 'Steps you played most',
    devPrefix: 'Last beat vs',
    devFallback: 'nearest note',
    devFlat: 'flat',
    devPure: 'in tune',
    devSharp: 'sharp',
    inTuneBadge: 'right in tune',
    artifactTag: 'Skipped beat',
    standbyHint: 'Waiting for a few heartbeats in a row...',
    staleHint: 'Heartbeat signal paused — waiting for fresh beats...',
    sqiBanner: 'Noisy heartbeat signal detected — adjust your chest strap and stay still briefly. Streaks and bests are paused until beats settle.',
    rigidBanner: (_rmssd, unisonPct) =>
      `Very stiff heartbeat timing with almost no natural beat-to-beat change. High Unison (${unisonPct.toFixed(0)}%) reflects stiffness rather than calm flow. Try gentle, longer exhales.`,
    audioOn: 'Sound on',
    audioOff: 'Sound off',
    pluckLabel: 'Pluck each beat',
    pacerStart: 'Pace Breath 6/m',
    pacerStop: 'Stop Breath Pace',
    pacerStudio: 'Breath Guide',
    statePrefix: {
      STANDBY: 'Waiting',
      WARMUP: 'Listening',
      STALE: 'Signal Paused',
      SQI_GATED: 'Signal Noise',
      RIGID_FLAT_RR: 'Flat Rhythm',
      PURE_LOCK: 'Very Sweet',
      CONSONANT: 'Sweet',
      OPEN: 'Open'
    },
    tierLabel: ['Rough', 'Sweet', 'Very sweet'],
    tooltips: {
      dominant: 'The musical note step your heartbeat lands on most often right now.',
      consonance: 'Exploratory smoothness score combining how pure and in-tune recent steps are.',
      lock: 'How often your heartbeat lands right on a pure scale note without drifting.',
      balance: 'Share of heartbeats slowing down (relaxing) versus speeding up.',
      root: 'Your heart rate raised into an audible musical note on the chosen scale.',
      artifacts: 'Sudden jumps from missed or extra beats left out of the musical score.'
    },
    cue: (d, c) =>
      c >= 75
        ? `Your heartbeat is stepping cleanly (${d}). Keep your breath slow and unforced.`
        : 'Soften the exhale and let each breath run a little longer. Smooth steps sound sweeter.',
    rigidCue: () =>
      'Your beats are nearly identical with almost no natural swing, which mimics Unison without relaxed flexibility. Slow exhales help restore natural ebb and flow.',
    sqiCue: 'Signal noise gate is active — adjust your sensor contact and relax until clean beats resume.',
    staleCue: 'No new heartbeats received in the last 8 seconds. Waiting for live rhythm to resume.',
    warmupCue: nValid =>
      `Listening to your first heartbeats (${nValid}/${HARMONICS_WARMUP_BEATS} clean steps) before settling the score.`
  },
  CLASSICAL: {
    subtitle: 'Beat-to-beat RR ratio in cents',
    temperamentLabel: 'Temperament',
    dominant: 'Dominant Interval',
    consonance: 'Consonance (16-beat)',
    lock: 'Lock +/-10 c',
    balance: 'Decel / Accel',
    root: 'Drone Root (HR x 256)',
    artifacts: 'Artifacts > 454 c',
    histTitle: 'Signed delta-cents distribution (RR_n / RR_{n-1})',
    timeTitle: 'Interval occupancy',
    devPrefix: 'Last beat vs',
    devFallback: 'nearest degree',
    devFlat: '-50 c',
    devPure: '0 c Pure',
    devSharp: '+50 c',
    inTuneBadge: 'In Tune',
    artifactTag: 'Artifact',
    standbyHint: 'Waiting for consecutive RR intervals...',
    staleHint: 'RR stream stalled (>8 s) — awaiting fresh beats...',
    sqiBanner: 'Signal quality gate active (>20% beat artifacts or rejected epoch) — lock streaks, beat plucks, and hardware PRs paused until clean NN returns.',
    rigidBanner: (rmssd, unisonPct) =>
      `Low-Variability Rigidity (Flat RR) — RMSSD ${rmssd.toFixed(1)} ms (< 15 ms). Elevated Unison occupancy (${unisonPct.toFixed(0)}%) reflects sympathetic rigidity, not healthy vagal resonance.`,
    audioOn: 'Drone On',
    audioOff: 'Drone Off',
    pluckLabel: 'Beat pluck',
    pacerStart: 'Pacer 6.0/m',
    pacerStop: 'Stop Pacer',
    pacerStudio: 'Breath Studio',
    statePrefix: {
      STANDBY: 'Standby',
      WARMUP: 'Warming Up',
      STALE: 'Stream Stalled',
      SQI_GATED: 'SQI Gate',
      RIGID_FLAT_RR: 'Flat RR (Rigid)',
      PURE_LOCK: 'Pure Lock',
      CONSONANT: 'Consonant',
      OPEN: 'Open'
    },
    tierLabel: ['Open', 'Consonant', 'Pure Lock'],
    tooltips: {
      dominant: 'Modal scale degree over the last 16 artifact-free RR ratios mapped to the active temperament.',
      consonance: 'Exploratory 16-beat EMA of temperament degree consonance weight multiplied by cent tuning precision.',
      lock: 'Share of clean beat pairs falling within +/-10 cents of a degree in the selected temperament.',
      balance: 'Percentage of clean consecutive RR transitions that lengthened (vagal deceleration) vs shortened (acceleration).',
      root: 'Smoothed instantaneous heart frequency transposed up 8 octaves (x256) and snapped to C4 = 256 Hz temperament.',
      artifacts: 'Beat pairs exceeding +/-454 cents (~1.30:1 ratio) or physiological RR bounds (280-2200 ms), excluded from scoring.'
    },
    cue: (d, c, s) =>
      `Dominant ${d}, consonance ${c.toFixed(0)}%. ${s.toFixed(0)}% of moved beats lengthened (vagal deceleration).`,
    rigidCue: (rmssd, unisonPct) =>
      `Low-Variability Rigidity (Flat RR): RMSSD ${rmssd.toFixed(1)} ms (< 15 ms) elevates Unison (${unisonPct.toFixed(0)}%) via autonomic rigidity rather than healthy vagal resonance.`,
    sqiCue: 'Epoch SQI gate engaged (>20% artifacts or contact drop). Consonance streaks and PR recording paused.',
    staleCue: 'No new RR intervals arrived in >8 s. Session metrics held until live beats return.',
    warmupCue: nValid =>
      `Collecting clean beat pairs (${nValid}/${HARMONICS_WARMUP_BEATS}) before reporting settled consonance and lock.`
  }
};

export const HarmonicsModule: React.FC<Props> = ({
  metrics,
  diagnostics,
  rrIntervals,
  onSetTuningSystem,
  epochRejected,
  artifactRate,
  isConnected,
  isSimulating,
  pacerState,
  isPacerRunning = false,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer,
  chestRespBpm,
  isDarkMode = true,
  isPowered = true,
  ...wrapperProps
}) => {
  const { id, isMinimized } = wrapperProps;
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = isMinimized && focusedModuleId !== id;

  const isIntuitive = globalLens === 'INTUITIVE';
  const copy = LENS_COPY[isIntuitive ? 'INTUITIVE' : 'CLASSICAL'];
  const tuning = metrics.tuningSystem;

  // ---------- Freeze & freshness clock (paused cleanly when isHidden || !isPowered) ----------
  const [isFrozen, setIsFrozen] = useState(false);
  const isFrozenRef = useRef(isFrozen);
  isFrozenRef.current = isFrozen;
  const [nowWallMs, setNowWallMs] = useState<number>(() => performance.now());

  const handleToggleFreeze = useCallback(() => {
    setIsFrozen(prev => {
      if (prev && rawBeatsRef.current.length > 0) {
        const now = performance.now();
        lastBeatWallMsRef.current = now;
        setNowWallMs(now);
      }
      return !prev;
    });
  }, []);

  useEffect(() => {
    if (isHidden || !isPowered || isFrozen) return;
    setNowWallMs(performance.now());
    const timer = window.setInterval(() => setNowWallMs(performance.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isHidden, isPowered, isFrozen]);

  // ---------- Unified central Breath Pacer linkage (zero duplicate internal pacer) ----------
  const [bridgeSnap, setBridgeSnap] = useState<DockedBreathSnapshot | null>(() =>
    breathSessionBridge.getSnapshot()
  );
  useEffect(() => {
    return breathSessionBridge.subscribe(setBridgeSnap);
  }, []);

  const linkedPacerActive = Boolean(isPacerRunning || bridgeSnap?.isRunning);
  const canControlPacer = Boolean(
    onSetPacerRate || onStopPacer || bridgeSnap?.onSetRateBpm || bridgeSnap?.onToggleRun
  );

  const linkedBreathScale = useMemo<number | null>(() => {
    if (bridgeSnap?.isRunning && Number.isFinite(bridgeSnap.orbScale)) {
      return Math.max(0, Math.min(1, (bridgeSnap.orbScale - 0.3) / 0.7));
    }
    if (isPacerRunning && pacerState) {
      const prog = Math.max(0, Math.min(1, pacerState.progress));
      if (pacerState.phase === 'Inhale') return 0.5 - 0.5 * Math.cos(Math.PI * prog);
      if (pacerState.phase === 'Hold (Full)') return 1.0;
      if (pacerState.phase === 'Exhale') return 0.5 + 0.5 * Math.cos(Math.PI * prog);
      return 0.0;
    }
    return null;
  }, [bridgeSnap, isPacerRunning, pacerState]);

  const linkedBreathRateBpm = useMemo<number | null>(() => {
    if (bridgeSnap?.isRunning && typeof bridgeSnap.rateBpm === 'number' && bridgeSnap.rateBpm > 0) {
      return bridgeSnap.rateBpm;
    }
    if (typeof chestRespBpm === 'number' && Number.isFinite(chestRespBpm) && chestRespBpm >= 3 && chestRespBpm <= 30) {
      return chestRespBpm;
    }
    const mech = diagnostics?.mechRespRate;
    if (typeof mech === 'number' && Number.isFinite(mech) && mech >= 3 && mech <= 30) {
      return mech;
    }
    return null;
  }, [bridgeSnap, chestRespBpm, diagnostics?.mechRespRate]);

  const handleToggleLinkedPacer = useCallback(() => {
    if (linkedPacerActive) {
      if (onStopPacer) onStopPacer();
      else bridgeSnap?.onToggleRun?.();
      return;
    }
    if (onSetPacerRate) {
      onSetPacerRate(GUIDED_BREATH_BPM, true, GUIDED_INHALE_FRAC);
    } else if (bridgeSnap?.onSetRateBpm) {
      bridgeSnap.onSetRateBpm(GUIDED_BREATH_BPM, true, GUIDED_INHALE_FRAC);
    } else {
      bridgeSnap?.onToggleRun?.();
    }
  }, [linkedPacerActive, onStopPacer, onSetPacerRate, bridgeSnap]);

  // ---------- Beat ingestion via monotonic index (empty-buffer reset + 0 c Unison preservation) ----------
  const rawBeatsRef = useRef<RawBeat[]>([]);
  const beatIndexRef = useRef(0);
  const lastCiObjRef = useRef<HarmonicMetrics['currentInterval']>(null);
  const prevRrTailRef = useRef<number[]>([]);
  const prevRrLenRef = useRef(0);
  const prevRrAtRef = useRef(0);
  const lastBeatWallMsRef = useRef(0);
  const hasRrPropRef = useRef(false);
  const hrHzRef = useRef<number | null>(null);
  const tierRef = useRef<0 | 1 | 2>(0);
  const pendingCleanBeatsRef = useRef(0);
  const [beatVersion, setBeatVersion] = useState(0);

  // Superfluid histogram state refs (declared early so resetSession/empty-buffer clears cleanly)
  const histFluidRef = useRef({
    bins: new SpectrumFluid({ omega: 5.6, floor: 0 }),
    xs: new Float32Array(0),
    ys: new Float32Array(0)
  });
  const animRef = useRef({
    phase: 0,
    fromP: 1,
    fromQ: 1,
    toP: 1,
    toQ: 1,
    mix: 1,
    r: 6,
    g: 182,
    b: 212,
    alpha: 0.18,
    breathOrb: 0.5
  });
  const hoverBinRef = useRef<number | null>(null);

  const clearInternalBuffers = useCallback((syncRrTail: boolean, currentRr?: number[]) => {
    rawBeatsRef.current = [];
    beatIndexRef.current = 0;
    lastCiObjRef.current = null;
    hrHzRef.current = null;
    tierRef.current = 0;
    pendingCleanBeatsRef.current = 0;
    lastBeatWallMsRef.current = 0;
    hoverBinRef.current = null;
    histFluidRef.current.bins.reset();
    animRef.current.fromP = 1;
    animRef.current.fromQ = 1;
    animRef.current.toP = 1;
    animRef.current.toQ = 1;
    animRef.current.mix = 1;
    if (syncRrTail && currentRr) {
      prevRrTailRef.current = currentRr.slice(-16);
      prevRrLenRef.current = currentRr.length;
      prevRrAtRef.current = performance.now();
    } else {
      prevRrTailRef.current = [];
      prevRrLenRef.current = 0;
      prevRrAtRef.current = 0;
    }
    setBeatVersion(v => v + 1);
  }, []);

  // Primary path: consume all beats from multi-RR BLE packets with empty-buffer / shrink reset
  useEffect(() => {
    if (isFrozenRef.current) return;
    if (rrIntervals === undefined) return;
    hasRrPropRef.current = true;
    const now = performance.now();
    const diff = diffNewRrBeats(
      prevRrTailRef.current,
      prevRrLenRef.current,
      rrIntervals,
      Math.max(0, now - prevRrAtRef.current),
      HARMONICS_MAX_BEATS
    );

    if (rrIntervals.length < 2) {
      if (diff.shouldReset || rawBeatsRef.current.length > 0 || hrHzRef.current !== null) {
        clearInternalBuffers(false);
      } else {
        prevRrTailRef.current = rrIntervals.slice(-16);
        prevRrLenRef.current = rrIntervals.length;
        prevRrAtRef.current = now;
      }
      return;
    }

    prevRrTailRef.current = rrIntervals.slice(-16);
    prevRrLenRef.current = rrIntervals.length;
    prevRrAtRef.current = now;

    if (diff.shouldReset) {
      rawBeatsRef.current = [];
      beatIndexRef.current = 0;
      hrHzRef.current = null;
      tierRef.current = 0;
      pendingCleanBeatsRef.current = 0;
      histFluidRef.current.bins.reset();
    }

    if (diff.added <= 0) {
      if (diff.shouldReset) setBeatVersion(v => v + 1);
      return;
    }

    const buf = rawBeatsRef.current;
    const startIdx = Math.max(1, rrIntervals.length - diff.added);
    let pushed = 0;
    let cleanPushed = 0;
    for (let i = startIdx; i < rrIntervals.length; i++) {
      const prevRr = rrIntervals[i - 1];
      const rr = rrIntervals[i];
      if (!Number.isFinite(prevRr) || !Number.isFinite(rr) || prevRr <= 0 || rr <= 0) continue;
      beatIndexRef.current += 1;
      buf.push({ beatIndex: beatIndexRef.current, prevRr, rr });
      pushed += 1;
      const magCents = Math.abs(1200 * Math.log2(rr / prevRr));
      if (
        magCents <= HARMONICS_ARTIFACT_CENTS &&
        prevRr >= HARMONICS_MIN_RR_MS &&
        prevRr <= HARMONICS_MAX_RR_MS &&
        rr >= HARMONICS_MIN_RR_MS &&
        rr <= HARMONICS_MAX_RR_MS
      ) {
        cleanPushed += 1;
      }
    }

    if (pushed > 0) {
      if (buf.length > HARMONICS_MAX_BEATS) {
        buf.splice(0, buf.length - HARMONICS_MAX_BEATS);
      }
      pendingCleanBeatsRef.current += cleanPushed;
      lastBeatWallMsRef.current = now;
      setNowWallMs(now);
      setBeatVersion(v => v + 1);
    } else if (diff.shouldReset) {
      setBeatVersion(v => v + 1);
    }
  }, [rrIntervals, clearInternalBuffers]);

  // Fallback path when rrIntervals prop is absent: unit-safe Hz/BPM recovery from metrics.currentInterval
  useEffect(() => {
    if (hasRrPropRef.current || isFrozenRef.current) return;
    const ci = metrics.currentInterval;
    if (!ci) {
      if (rawBeatsRef.current.length > 0 || hrHzRef.current !== null) {
        clearInternalBuffers(false);
      }
      return;
    }
    if (ci === lastCiObjRef.current) return;
    lastCiObjRef.current = ci;

    const pair = recoverRrPairFromInterval(ci.baseHz, ci.targetHz);
    if (!pair) return;

    const now = performance.now();
    const buf = rawBeatsRef.current;
    beatIndexRef.current += 1;
    buf.push({ beatIndex: beatIndexRef.current, prevRr: pair.prevRr, rr: pair.rr });
    if (buf.length > HARMONICS_MAX_BEATS) {
      buf.splice(0, buf.length - HARMONICS_MAX_BEATS);
    }
    const magCents = Math.abs(1200 * Math.log2(pair.rr / pair.prevRr));
    if (magCents <= HARMONICS_ARTIFACT_CENTS) {
      pendingCleanBeatsRef.current += 1;
    }
    lastBeatWallMsRef.current = now;
    setNowWallMs(now);
    setBeatVersion(v => v + 1);
  }, [metrics.currentInterval, clearInternalBuffers]);

  const resetSession = useCallback(() => {
    clearInternalBuffers(true, rrIntervals);
  }, [clearInternalBuffers, rrIntervals]);

  // ---------- Pure DSP memoization (strictly outside 60 fps draw loops) ----------
  const stats = useMemo(
    () => computeHarmonicStats(rawBeatsRef.current, tuning, diagnostics?.rmssd),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [beatVersion, tuning, diagnostics?.rmssd]
  );

  const centHist = useMemo<CentHistogramModel>(
    () => computeCentHistogram(stats.beats, tuning),
    [stats.beats, tuning]
  );

  const effectiveNowMs = Math.max(nowWallMs, lastBeatWallMsRef.current);
  const provenance = useMemo(
    () =>
      resolveHarmonicsProvenance({
        isConnected,
        isSimulating,
        telemetrySource: diagnostics?.telemetry?.source,
        epochRejected: epochRejected ?? Boolean(diagnostics?.sanitizerReport?.epochRejected),
        artifactRate,
        sanitizerValidPct: diagnostics?.sanitizerReport?.validEpochPct,
        localArtifactRate: stats.localArtifactRate,
        hasData: stats.n > 0,
        lastBeatWallMs: lastBeatWallMsRef.current,
        nowWallMs: effectiveNowMs,
        isFrozen
      }),
    [
      isConnected,
      isSimulating,
      diagnostics?.telemetry?.source,
      diagnostics?.sanitizerReport?.epochRejected,
      diagnostics?.sanitizerReport?.validEpochPct,
      epochRejected,
      artifactRate,
      stats.localArtifactRate,
      stats.n,
      effectiveNowMs,
      isFrozen
    ]
  );

  const tier = useMemo<0 | 1 | 2>(() => {
    const resetTier = !stats.isWarmedUp || !provenance.isFresh || provenance.signalNoisy;
    const next = computeHysteresisTier(tierRef.current, stats.consonance, resetTier);
    tierRef.current = next;
    return next;
  }, [stats.consonance, stats.isWarmedUp, provenance.isFresh, provenance.signalNoisy]);

  const opState: HarmonicsOperationalState = useMemo(
    () => evaluateHarmonicsState(stats, provenance, tier),
    [stats, provenance, tier]
  );

  const palette = isDarkMode ? TIER_COLORS_DARK : TIER_COLORS_LIGHT;
  const accentColor =
    opState === 'STANDBY'
      ? '#64748b'
      : opState === 'WARMUP'
        ? isDarkMode
          ? '#38bdf8'
          : '#0284c7'
        : opState === 'STALE' || opState === 'SQI_GATED' || opState === 'RIGID_FLAT_RR'
          ? isDarkMode
            ? '#f59e0b'
            : '#d97706'
          : palette[tier].hex;

  const accentRgb =
    opState === 'STALE' || opState === 'SQI_GATED' || opState === 'RIGID_FLAT_RR'
      ? isDarkMode
        ? { r: 245, g: 158, b: 11 }
        : { r: 217, g: 119, b: 6 }
      : opState === 'WARMUP'
        ? isDarkMode
          ? { r: 56, g: 189, b: 248 }
          : { r: 2, g: 132, b: 199 }
        : palette[tier];

  // Smoothed heart-rate-derived drone root (never displays fabricated 256 Hz while in standby)
  const rootInfo = useMemo(() => {
    if (!isFrozenRef.current) {
      const rawBuf = rawBeatsRef.current;
      const latestBeatRr = rawBuf.length > 0 ? rawBuf[rawBuf.length - 1].rr : null;
      const latestRr =
        latestBeatRr && latestBeatRr >= HARMONICS_MIN_RR_MS && latestBeatRr <= HARMONICS_MAX_RR_MS
          ? latestBeatRr
          : rrIntervals && rrIntervals.length > 0
            ? rrIntervals[rrIntervals.length - 1]
            : null;

      if (latestRr && latestRr >= HARMONICS_MIN_RR_MS && latestRr <= HARMONICS_MAX_RR_MS) {
        const hz = 1000 / latestRr;
        hrHzRef.current = hrHzRef.current === null ? hz : hrHzRef.current + 0.1 * (hz - hrHzRef.current);
      } else if (metrics.currentInterval) {
        const hz = recoverHeartHzFromValue(metrics.currentInterval.targetHz);
        if (hz !== null) {
          hrHzRef.current = hrHzRef.current === null ? hz : hrHzRef.current + 0.1 * (hz - hrHzRef.current);
        }
      }
    }

    if (hrHzRef.current === null) {
      return {
        ready: false,
        raw: HARMONICS_REFERENCE_C_HZ,
        hz: HARMONICS_REFERENCE_C_HZ,
        note: '--'
      };
    }
    const raw = hrHzRef.current * 256;
    const snapped = snapToTemperamentSafe(raw, tuning);
    return { ready: true, raw, ...snapped };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beatVersion, metrics.currentInterval, rrIntervals, tuning]);

  const intervalCents = stats.dominant?.cents ?? 0;
  const harmonicHz = rootInfo.hz * Math.pow(2, intervalCents / 1200);

  // ---------- Hardware-Only Personal Records (strictly blocked during demo/disconnected/SQI/flat-RR) ----------
  const [records, setRecords] = useState<HarmonicsPersonalRecords>(() => loadHarmonicsRecords());
  const recordsRef = useRef(records);
  recordsRef.current = records;

  useEffect(() => {
    const newClean = pendingCleanBeatsRef.current;
    pendingCleanBeatsRef.current = 0;
    if (!provenance.canPersistRecords || isFrozen || !stats.isWarmedUp || stats.isRigidFlatRr) {
      return;
    }
    const { records: next, changed } = mergeHarmonicsRecord(
      recordsRef.current,
      {
        nValid: stats.nValid,
        newCleanBeats: newClean,
        consonance: stats.consonance,
        lockPct: stats.lockPct,
        currentPureLockStreakBeats: stats.currentPureLockStreakBeats,
        isRigidFlatRr: stats.isRigidFlatRr
      },
      provenance.canPersistRecords
    );
    if (changed) {
      recordsRef.current = next;
      saveHarmonicsRecords(next);
      setRecords(next);
    }
  }, [
    beatVersion,
    provenance.canPersistRecords,
    isFrozen,
    stats.isWarmedUp,
    stats.isRigidFlatRr,
    stats.nValid,
    stats.consonance,
    stats.lockPct,
    stats.currentPureLockStreakBeats
  ]);

  const handleClearRecords = useCallback(() => {
    clearHarmonicsRecords();
    const empty = loadHarmonicsRecords();
    recordsRef.current = empty;
    setRecords(empty);
  }, []);

  // ---------- Opt-in Native Audio (strict audioArbiter mute sync & idle AudioContext suspend) ----------
  const [isAudioActive, setIsAudioActive] = useState<boolean>(false);
  const [isMasterMuted, setIsMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());
  const [volume, setVolume] = useState(0.35);
  const [pluckOn, setPluckOn] = useState(false);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const audioNoticeTimerRef = useRef<number | null>(null);

  const freqRef = useRef({ root: rootInfo.hz, harmonic: harmonicHz });
  freqRef.current = { root: rootInfo.hz, harmonic: harmonicHz };
  const volumeRef = useRef(volume);
  volumeRef.current = volume;

  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current !== null) window.clearTimeout(audioNoticeTimerRef.current);
    audioNoticeTimerRef.current = window.setTimeout(() => {
      audioNoticeTimerRef.current = null;
      setAudioNotice(null);
    }, 4500);
  }, []);

  useEffect(() => {
    const unsubAudio = harmonicsAudio.subscribe(setIsAudioActive);
    const unsubMute = audioArbiter.subscribeMute(muted => {
      setIsMasterMuted(muted);
      if (!muted) setAudioNotice(null);
    });
    return () => {
      unsubAudio();
      unsubMute();
      if (audioNoticeTimerRef.current !== null) {
        window.clearTimeout(audioNoticeTimerRef.current);
        audioNoticeTimerRef.current = null;
      }
    };
  }, []);

  // Pause & suspend AudioContext cleanly on hide, power-off, or unmount
  useEffect(() => {
    if (isHidden || !isPowered) {
      harmonicsAudio.stop();
    }
    return () => {
      harmonicsAudio.stop();
    };
  }, [isHidden, isPowered]);

  const shutdownAudio = useCallback(() => {
    harmonicsAudio.stop();
    setAudioNotice(null);
  }, []);

  const toggleAudio = useCallback(() => {
    if (harmonicsAudio.isActive()) {
      harmonicsAudio.stop();
      setAudioNotice(null);
      return;
    }
    const started = harmonicsAudio.start(
      freqRef.current.root,
      freqRef.current.harmonic,
      volumeRef.current
    );
    if (!started) {
      flashAudioNotice(
        audioArbiter.isMuted()
          ? 'Master audio is muted — unmute global app audio to enable the Harmonic Drone.'
          : 'Web Audio output is unavailable in this browser context.'
      );
    } else {
      setAudioNotice(null);
    }
  }, [flashAudioNotice]);

  useEffect(() => {
    if (!isAudioActive) return;
    harmonicsAudio.setTuning(rootInfo.hz, harmonicHz);
  }, [rootInfo.hz, harmonicHz, isAudioActive]);

  useEffect(() => {
    harmonicsAudio.setLocalVolume(volume);
  }, [volume]);

  // Optional per-beat pluck (strictly off by default, silenced during SQI gate / pause / hide)
  useEffect(() => {
    if (
      !pluckOn ||
      !isAudioActive ||
      isHidden ||
      !isPowered ||
      isFrozen ||
      provenance.signalNoisy ||
      !stats.last ||
      stats.last.isArtifact
    ) {
      return;
    }
    harmonicsAudio.triggerPluck(
      freqRef.current.root * Math.pow(2, stats.last.degree.cents / 1200) * 2
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beatVersion]);

  // ---------- Refs for zero-allocation 60 fps CanvasStage loops ----------
  const orbitRef = useRef({
    pair: lissajousPair(intervalCents),
    r: accentRgb.r,
    g: accentRgb.g,
    b: accentRgb.b,
    isDarkMode,
    isIntuitive,
    opState,
    linkedBreathScale,
    linkedBreathRateBpm
  });
  orbitRef.current = {
    pair: stats.dominant?.ratioPair ?? lissajousPair(intervalCents),
    r: accentRgb.r,
    g: accentRgb.g,
    b: accentRgb.b,
    isDarkMode,
    isIntuitive,
    opState,
    linkedBreathScale,
    linkedBreathRateBpm
  };

  // ---------- 60 fps Fluid Lissajous Phase Orbit ----------
  const drawInterferometer = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const snap = orbitRef.current;
    const dark = snap.isDarkMode;
    ctx.fillStyle = dark ? '#050811' : '#f8fafc';
    ctx.fillRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.min(width, height) * 0.36;

    // Crosshair & reference circle
    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.10)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.moveTo(cx - radius - 8, cy);
    ctx.lineTo(cx + radius + 8, cy);
    ctx.moveTo(cx, cy - radius - 8);
    ctx.lineTo(cx, cy + radius + 8);
    ctx.stroke();

    const a = animRef.current;
    const targetP = snap.pair[0];
    const targetQ = snap.pair[1];
    if (targetP !== a.toP || targetQ !== a.toQ) {
      if (a.mix >= 0.5) {
        a.fromP = a.toP;
        a.fromQ = a.toQ;
      }
      a.toP = targetP;
      a.toQ = targetQ;
      a.mix = 0;
    }
    a.mix = Math.min(1, a.mix + dt / 1.8);
    const rotSpeed =
      snap.opState === 'STANDBY' || snap.opState === 'STALE' ? 0.04 : 0.14;
    a.phase += dt * rotSpeed;

    a.r = glide(a.r, snap.r, 2.2, dt);
    a.g = glide(a.g, snap.g, 2.2, dt);
    a.b = glide(a.b, snap.b, 2.2, dt);
    const targetAlpha =
      snap.opState === 'STANDBY'
        ? 0.16
        : snap.opState === 'STALE' || snap.opState === 'SQI_GATED'
          ? 0.28
          : snap.opState === 'WARMUP'
            ? 0.45
            : 0.82;
    a.alpha = glide(a.alpha, targetAlpha, 3.0, dt);

    // Optional subtle linked central Breath Pacer ring
    if (snap.linkedBreathScale !== null) {
      a.breathOrb = glide(a.breathOrb, snap.linkedBreathScale, 6.0, dt);
      const breathR = radius * (0.86 + 0.22 * a.breathOrb);
      ctx.strokeStyle = dark ? 'rgba(167,139,250,0.34)' : 'rgba(124,58,237,0.32)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, breathR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const rr = Math.round(a.r);
    const gg = Math.round(a.g);
    const bb = Math.round(a.b);

    const drawFigure = (p: number, q: number, alpha: number) => {
      if (alpha < 0.01) return;
      const steps = 360 + (p + q) * 24;
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * Math.PI * 2;
        const x = cx + Math.sin(p * t + a.phase) * radius;
        const y = cy + Math.sin(q * t) * radius;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      // Soft optical bloom
      ctx.strokeStyle = `rgba(${rr},${gg},${bb},${(alpha * (dark ? 0.22 : 0.14)).toFixed(3)})`;
      ctx.lineWidth = 5;
      ctx.stroke();
      // Crisp core orbit
      ctx.strokeStyle = `rgba(${rr},${gg},${bb},${alpha.toFixed(3)})`;
      ctx.lineWidth = 1.75;
      ctx.stroke();
    };

    const ease = a.mix * a.mix * (3 - 2 * a.mix);
    drawFigure(a.fromP, a.fromQ, a.alpha * (1 - ease));
    drawFigure(a.toP, a.toQ, a.alpha * ease);

    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = dark ? 'rgba(148,163,184,0.82)' : 'rgba(51,65,85,0.88)';
    ctx.fillText(
      snap.opState === 'STANDBY' ? '1:1' : `${a.toP}:${a.toQ}`,
      10,
      height - 10
    );

    if (snap.linkedBreathScale !== null) {
      ctx.textAlign = 'right';
      ctx.fillStyle = dark ? 'rgba(196,181,253,0.85)' : 'rgba(109,40,217,0.85)';
      const rateLabel =
        snap.linkedBreathRateBpm !== null ? ` · ${snap.linkedBreathRateBpm.toFixed(1)}/m` : '';
      ctx.fillText(
        `${snap.isIntuitive ? 'Breath Guide' : 'Breath Pacer'}${rateLabel}`,
        width - 10,
        height - 10
      );
      ctx.textAlign = 'left';
    }
  }, []);

  // ---------- 60 fps Superfluid Signed Cent Histogram (DSP cached outside draw loop!) ----------
  const histRenderRef = useRef({
    centHist,
    tuning,
    isDarkMode,
    nValid: stats.nValid,
    isIntuitive,
    rangeCents: centHist.rangeCents
  });
  histRenderRef.current = {
    centHist,
    tuning,
    isDarkMode,
    nValid: stats.nValid,
    isIntuitive,
    rangeCents: centHist.rangeCents
  };

  const handleHistPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const padL = 8;
    const padR = 8;
    const w = Math.max(1, rect.width - padL - padR);
    const relX = e.clientX - rect.left - padL;
    if (relX < 0 || relX > w) {
      hoverBinRef.current = null;
      return;
    }
    const nBins = histRenderRef.current.centHist.nBins;
    hoverBinRef.current = Math.max(0, Math.min(nBins - 1, Math.floor((relX / w) * nBins)));
  }, []);

  const handleHistPointerLeave = useCallback(() => {
    hoverBinRef.current = null;
  }, []);

  const drawHistogram = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const {
      centHist: hist,
      tuning: curTuning,
      isDarkMode: dark,
      nValid,
      isIntuitive: intu
    } = histRenderRef.current;
    const fl = histFluidRef.current;
    const range = hist.rangeCents;

    ctx.fillStyle = dark ? '#050811' : '#f8fafc';
    ctx.fillRect(0, 0, width, height);

    const padL = 8;
    const padR = 8;
    const padT = 16;
    const padB = 20;
    const w = Math.max(1, width - padL - padR);
    const h = Math.max(1, height - padT - padB);
    const baseY = padT + h;
    const xOf = (c: number) => padL + ((c + range) / (2 * range)) * w;

    // Cached scale degree guides (mirrored for slowing/speeding)
    ctx.font = '9px ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i < hist.degreesInRange.length; i++) {
      const d = hist.degreesInRange[i];
      const signs = d.cents === 0 ? [1] : [-1, 1];
      for (let sIdx = 0; sIdx < signs.length; sIdx++) {
        const x = xOf(signs[sIdx] * d.cents);
        ctx.strokeStyle = dark ? 'rgba(245,158,11,0.30)' : 'rgba(180,83,9,0.34)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, baseY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = dark ? 'rgba(251,191,36,0.82)' : 'rgba(146,64,14,0.92)';
        ctx.fillText(d.short, x, padT - 4);
      }
    }

    const nBins = hist.nBins;
    if (hist.totalPlotted === 0) {
      fl.bins.reset();
    } else {
      if (fl.xs.length < nBins) {
        fl.xs = new Float32Array(nBins);
        fl.ys = new Float32Array(nBins);
      }
      fl.bins.step(hist.grid, hist.counts, dt);
      const drawnMax = Math.max(hist.maxCount, fl.bins.maxIn(-Infinity, Infinity));
      const ceil = Math.max(1, fl.bins.stepCeiling(drawnMax * 1.1, dt, 5.5, 1.3));
      const bw = w / nBins;

      // Subtle translucent smoothed bars underneath
      for (let i = 0; i < nBins; i++) {
        const v = fl.bins.values[i] ?? 0;
        if (v <= 0.01) continue;
        const bh = (v / ceil) * h;
        const center = hist.grid[i];
        const isHovered = hoverBinRef.current === i;
        ctx.fillStyle = center >= 0
          ? isHovered
            ? dark
              ? 'rgba(52,211,153,0.45)'
              : 'rgba(5,150,105,0.38)'
            : dark
              ? 'rgba(16,185,129,0.22)'
              : 'rgba(5,150,105,0.20)'
          : isHovered
            ? dark
              ? 'rgba(34,211,238,0.45)'
              : 'rgba(8,145,178,0.38)'
            : dark
              ? 'rgba(6,182,212,0.22)'
              : 'rgba(8,145,178,0.20)';
        ctx.fillRect(padL + i * bw + 0.5, baseY - bh, Math.max(1, bw - 1), bh);
      }

      // Superfluid monotone spline envelope clipped cleanly at 0 c (cyan left / emerald right)
      for (let i = 0; i < nBins; i++) {
        fl.xs[i] = xOf(hist.grid[i]);
        fl.ys[i] = baseY - (Math.max(0, fl.bins.values[i] ?? 0) / ceil) * h;
      }
      const xZero = xOf(0);
      const drawHalf = (
        clipX: number,
        clipW: number,
        strokeHex: string,
        fillTop: string,
        fillMid: string
      ) => {
        ctx.save();
        ctx.beginPath();
        ctx.rect(clipX, padT - 2, clipW, h + 4);
        ctx.clip();

        const grad = ctx.createLinearGradient(0, padT, 0, baseY);
        grad.addColorStop(0, fillTop);
        grad.addColorStop(0.75, fillMid);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.beginPath();
        ctx.moveTo(fl.xs[0], baseY);
        traceMonotoneSpline(ctx, fl.xs, fl.ys, nBins, true);
        ctx.lineTo(fl.xs[nBins - 1], baseY);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.beginPath();
        traceMonotoneSpline(ctx, fl.xs, fl.ys, nBins);
        ctx.strokeStyle = strokeHex;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.globalAlpha = dark ? 0.22 : 0.14;
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 1.9;
        ctx.stroke();
        ctx.restore();
      };

      drawHalf(
        padL,
        Math.max(0, xZero - padL),
        dark ? '#22d3ee' : '#0891b2',
        dark ? 'rgba(34,211,238,0.30)' : 'rgba(8,145,178,0.22)',
        dark ? 'rgba(34,211,238,0.08)' : 'rgba(8,145,178,0.06)'
      );
      drawHalf(
        xZero,
        Math.max(0, padL + w - xZero),
        dark ? '#34d399' : '#059669',
        dark ? 'rgba(52,211,153,0.30)' : 'rgba(5,150,105,0.22)',
        dark ? 'rgba(52,211,153,0.08)' : 'rgba(5,150,105,0.06)'
      );

      // Interactive hover inspection badge
      if (hoverBinRef.current !== null) {
        const info = inspectHistogramBin(hoverBinRef.current, hist, curTuning);
        if (info) {
          const hx = xOf(info.centerCents);
          ctx.strokeStyle = dark ? 'rgba(226,232,240,0.45)' : 'rgba(30,41,59,0.45)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(hx, padT);
          ctx.lineTo(hx, baseY);
          ctx.stroke();

          const sign = info.centerCents >= 0 ? '+' : '';
          const label = `${sign}${info.loCents}..${sign}${info.hiCents}c · ${info.count} (${info.pct.toFixed(0)}%) · ${info.nearestDegree.short}`;
          ctx.font = '10px ui-monospace, monospace';
          const tw = ctx.measureText(label).width + 12;
          const bx = Math.max(padL + 2, Math.min(width - padR - tw - 2, hx - tw / 2));
          const by = padT + 2;
          ctx.fillStyle = dark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.94)';
          ctx.strokeStyle = dark ? 'rgba(100,116,139,0.5)' : 'rgba(148,163,184,0.7)';
          ctx.lineWidth = 1;
          ctx.fillRect(bx, by, tw, 17);
          ctx.strokeRect(bx, by, tw, 17);
          ctx.fillStyle = dark ? '#f1f5f9' : '#0f172a';
          ctx.textAlign = 'left';
          ctx.fillText(label, bx + 6, by + 12);
        }
      }
    }

    // Bottom axis & labels
    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.30)' : 'rgba(71,85,105,0.32)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, baseY + 0.5);
    ctx.lineTo(padL + w, baseY + 0.5);
    ctx.stroke();

    ctx.font = '9px ui-monospace, monospace';
    ctx.fillStyle = dark ? 'rgba(148,163,184,0.82)' : 'rgba(51,65,85,0.88)';
    ctx.textAlign = 'left';
    ctx.fillText(intu ? '<- quicker' : `-${range}c quicker`, padL, height - 6);
    ctx.textAlign = 'right';
    ctx.fillText(intu ? 'slower ->' : `slower +${range}c`, padL + w, height - 6);
    ctx.textAlign = 'center';
    ctx.fillText(intu ? `${nValid} beats` : `n=${nValid}`, padL + w / 2, height - 6);

    if (hist.totalPlotted === 0) {
      ctx.fillStyle = dark ? 'rgba(148,163,184,0.7)' : 'rgba(71,85,105,0.75)';
      ctx.fillText(intu ? 'Waiting for beats' : 'No valid beats yet', padL + w / 2, padT + h / 2);
    }
  }, []);

  // ---------- Derived view state ----------
  const isSettled = stats.isWarmedUp && provenance.isFresh;
  const last = stats.last;
  const dev = last && !last.isArtifact ? last.deviation : 0;
  const clampedDev = Math.max(-50, Math.min(50, dev));
  const devPct = ((clampedDev + 50) / 100) * 100;
  const dominantName =
    opState === 'STANDBY'
      ? copy.statePrefix.STANDBY
      : opState === 'WARMUP'
        ? copy.statePrefix.WARMUP
        : stats.dominant?.name ?? copy.statePrefix.STANDBY;
  const tuningLabel = TUNING_OPTIONS.find(t => t.id === tuning)?.label ?? tuning;

  const coachingCue =
    opState === 'STANDBY'
      ? undefined
      : opState === 'STALE'
        ? copy.staleCue
        : opState === 'SQI_GATED'
          ? copy.sqiCue
          : opState === 'WARMUP'
            ? copy.warmupCue(stats.nValid)
            : opState === 'RIGID_FLAT_RR'
              ? copy.rigidCue(stats.effectiveRmssd ?? 0, stats.unisonPct)
              : copy.cue(dominantName, stats.consonance, stats.slowPct);

  const subtleText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const strongText = isDarkMode ? 'text-slate-200' : 'text-slate-800';
  const cardSurface = isDarkMode
    ? 'bg-slate-900/45 border-slate-800'
    : 'bg-slate-50/90 border-slate-200';
  const hasAnyRecord =
    records.bestConsonancePct > 0 ||
    records.bestLockPct > 0 ||
    records.longestPureLockBeats > 0 ||
    records.totalCleanBeats > 0;

  return (
    <ModuleWrapper
      {...wrapperProps}
      isPowered={isPowered}
      isDarkMode={isDarkMode}
      title={{
        intuitive: 'Heartbeat Music',
        empirical: 'Bio-Harmonics'
      }}
      subtitle={copy.subtitle}
      icon={<Music style={{ color: accentColor }} size={18} />}
      coachingPrefix={copy.statePrefix[opState]}
      coachingCue={coachingCue}
      coachingAccentColor={accentColor}
      headerContent={
        <div className="flex items-center gap-2">
          <HeaderStatusReadout
            value={
              opState === 'WARMUP'
                ? `${Math.round(stats.warmupPct)}`
                : opState === 'RIGID_FLAT_RR' || opState === 'SQI_GATED' || opState === 'STALE'
                  ? copy.statePrefix[opState]
                  : dominantName
            }
            unit={opState === 'WARMUP' ? '% cal' : rootInfo.ready && isSettled ? `· ${rootInfo.note}` : undefined}
            accentColor={accentColor}
          />
        </div>
      }
      audioOverride={{
        active: isAudioActive,
        onToggle: toggleAudio,
        onStop: shutdownAudio,
        onPreempt: shutdownAudio,
        profileLabel: isIntuitive ? `Heart drone · ${tuningLabel}` : `Bio-Harmonic Drone · ${tuningLabel}`,
        tuningSummary: !rootInfo.ready
          ? copy.statePrefix.STANDBY
          : isIntuitive
            ? `Note ${rootInfo.note} + ${dominantName}`
            : `${rootInfo.note} ${rootInfo.hz.toFixed(1)} Hz + ${dominantName}`
      }}
    >
      <div className="space-y-4 min-w-0">
        {/* Signal Quality Gate Notice (>20% beat artifacts or rejected epoch) */}
        {provenance.signalNoisy && stats.n > 0 && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/35 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1 font-medium leading-snug break-words">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span>{copy.sqiBanner}</span>
            </span>
            <span className="font-mono text-[10px] shrink-0">
              {provenance.effectiveArtifactRate > 0
                ? isIntuitive
                  ? `${Math.round(provenance.effectiveArtifactRate * 100)}% noise`
                  : `${Math.round(provenance.effectiveArtifactRate * 100)}% artifacts`
                : isIntuitive
                  ? 'Signal paused'
                  : 'Epoch gated'}
            </span>
          </div>
        )}

        {/* Audio Arbiter Mute / Output Notice (prevents UI desync when master muted) */}
        {audioNotice && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="leading-snug break-words">{audioNotice}</span>
            <button
              type="button"
              onClick={() => setAudioNotice(null)}
              className={`text-[10px] font-mono shrink-0 hover:underline ${subtleText}`}
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Layer 2 Action Strip: Temperament, Freeze, Central Breath Pacer Link, and Opt-in Audio */}
        <ModuleActionStrip
          left={
            <>
              <label className={`text-xs shrink-0 ${subtleText}`} htmlFor={`${id}-tuning`}>
                {copy.temperamentLabel}
              </label>
              <select
                id={`${id}-tuning`}
                value={tuning}
                onChange={e => onSetTuningSystem(e.target.value as TuningSystem)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-mono max-w-full min-w-0 ${
                  isDarkMode
                    ? 'bg-slate-900 border-slate-700 text-slate-100'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
              >
                {TUNING_OPTIONS.map(opt => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <ActionToggleButton
                active={isFrozen}
                onClick={handleToggleFreeze}
                icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
                label={isFrozen ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="amber"
                isDarkMode={isDarkMode}
              />
            </>
          }
          right={
            <>
              {canControlPacer && (
                <ActionToggleButton
                  active={linkedPacerActive}
                  onClick={handleToggleLinkedPacer}
                  icon={<Wind size={12} />}
                  label={linkedPacerActive ? copy.pacerStop : copy.pacerStart}
                  accent="violet"
                  isDarkMode={isDarkMode}
                  title="Links directly to the app's single central Breath Pacer"
                />
              )}
              {onOpenBreathPacer && (
                <ActionToggleButton
                  active={false}
                  onClick={onOpenBreathPacer}
                  label={copy.pacerStudio}
                  accent="violet"
                  isDarkMode={isDarkMode}
                />
              )}
              <ActionToggleButton
                active={isAudioActive}
                onClick={toggleAudio}
                icon={isAudioActive ? <Volume2 size={12} /> : <VolumeX size={12} />}
                label={isAudioActive ? copy.audioOn : copy.audioOff}
                accent="emerald"
                isDarkMode={isDarkMode}
                title={
                  isMasterMuted
                    ? 'Global app audio is muted — unmute master audio first'
                    : isAudioActive
                      ? 'Stop harmonic drone and suspend audio'
                      : 'Opt-in harmonic drone tuned to your heartbeat'
                }
              />
            </>
          }
        />

        {/* Inline Drone Volume & Opt-in Beat Pluck controls (visible only when drone is active) */}
        {isAudioActive && (
          <div
            className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${cardSurface}`}
          >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className={subtleText}>
                {isIntuitive ? 'Drone level' : 'Drone gain (x master)'}
              </span>
              <input
                type="range"
                min={0}
                max={0.8}
                step={0.01}
                value={volume}
                onChange={e => setVolume(parseFloat(e.target.value))}
                aria-label={isIntuitive ? 'Sound volume' : 'Drone volume'}
                className="w-24 accent-emerald-500 cursor-pointer"
              />
              <span className={`tabular-nums ${strongText}`}>{Math.round((volume / 0.8) * 100)}%</span>
            </div>
            <label className={`flex items-center gap-1.5 cursor-pointer select-none ${strongText}`}>
              <input
                type="checkbox"
                checked={pluckOn}
                onChange={e => setPluckOn(e.target.checked)}
                className="accent-emerald-500"
              />
              <span>{copy.pluckLabel}</span>
            </label>
          </div>
        )}

        {/* Explicit Warmup Progress Strip (avoids misleading scores before 8 clean beat pairs) */}
        {opState === 'WARMUP' && (
          <div className={`rounded-lg border px-3 py-2 space-y-1.5 ${cardSurface}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className={`font-medium leading-snug break-words ${strongText}`}>
                {copy.warmupCue(stats.nValid)}
              </span>
              <span className={`font-mono tabular-nums text-[10px] shrink-0 ${subtleText}`}>
                {stats.nValid} / {HARMONICS_WARMUP_BEATS} beats
              </span>
            </div>
            <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className="h-full bg-sky-500 transition-all duration-500"
                style={{ width: `${Math.max(8, stats.warmupPct)}%` }}
              />
            </div>
          </div>
        )}

        {/* 60 fps Fluid Lissajous Phase Orbit */}
        <div
          className={`h-56 w-full rounded-lg border overflow-hidden relative ${
            isDarkMode ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <CanvasStage
            onDraw={drawInterferometer}
            mode="continuous"
            isMinimized={isHidden}
            isPowered={isPowered}
            maxFps={60}
            ariaLabel={
              isIntuitive
                ? 'Looping shape drawn by your main heartbeat step'
                : 'Lissajous phase orbit of the dominant heartbeat interval'
            }
          />
          {(opState === 'STANDBY' || opState === 'STALE') && (
            <div className="absolute inset-0 flex items-center justify-center px-4 text-center pointer-events-none">
              <span
                className={`text-xs font-mono px-2.5 py-1 rounded-md border ${
                  isDarkMode
                    ? 'bg-slate-950/80 border-slate-800 text-slate-400'
                    : 'bg-white/90 border-slate-200 text-slate-600'
                }`}
              >
                {opState === 'STALE' ? copy.staleHint : copy.standbyHint}
              </span>
            </div>
          )}
          {isFrozen && (
            <div className="absolute top-2 right-2 pointer-events-none">
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                  isDarkMode
                    ? 'bg-amber-950/80 border-amber-500/40 text-amber-300'
                    : 'bg-amber-50 border-amber-400 text-amber-800'
                }`}
              >
                Paused
              </span>
            </div>
          )}
        </div>

        {/* Psychophysiological Consonance Paradox Warning (Flat RR / Low HRV) */}
        {stats.isRigidFlatRr && provenance.isFresh && !provenance.signalNoisy && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-2 text-[11px] font-mono leading-relaxed break-words ${
              isDarkMode
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            {copy.rigidBanner(stats.effectiveRmssd ?? 0, stats.unisonPct)}
          </div>
        )}

        {/* Deviation from nearest scale degree */}
        <div className={`rounded-lg border p-3 ${cardSurface}`}>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] font-mono mb-2 min-w-0">
            <span className={`leading-snug break-words ${subtleText}`}>
              {copy.devPrefix}{' '}
              {last && !last.isArtifact ? last.degree.name : copy.devFallback}
            </span>
            <span className={`font-semibold tabular-nums shrink-0 ${strongText}`}>
              {!last || !provenance.isFresh
                ? '--'
                : last.isArtifact
                  ? copy.artifactTag
                  : isIntuitive
                    ? dev >= 0
                      ? 'a bit sharp'
                      : 'a bit flat'
                    : `${dev >= 0 ? '+' : ''}${dev.toFixed(1)} c`}
              {last && !last.isArtifact && provenance.isFresh && Math.abs(dev) <= HARMONICS_LOCK_CENTS
                ? ` · ${copy.inTuneBadge}`
                : ''}
            </span>
          </div>
          <div className={`relative h-2 rounded-full ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div className="absolute top-0 bottom-0 bg-emerald-500/25 rounded" style={{ left: '40%', width: '20%' }} />
            <div className={`absolute top-0 bottom-0 left-1/2 w-px ${isDarkMode ? 'bg-slate-400/70' : 'bg-slate-500/70'}`} />
            {last && !last.isArtifact && provenance.isFresh && (
              <div
                className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full border-2 ${
                  isDarkMode ? 'border-white' : 'border-slate-900'
                }`}
                style={{
                  left: `${devPct}%`,
                  backgroundColor: accentColor,
                  transition: 'left 550ms ease-out, background-color 800ms ease'
                }}
              />
            )}
          </div>
          <div className={`flex justify-between text-[10px] font-mono mt-1 ${subtleText}`}>
            <span>{copy.devFlat}</span>
            <span>{copy.devPure}</span>
            <span>{copy.devSharp}</span>
          </div>
        </div>

        {/* KPIs with explicit MEASURED / MODEL / EXPLORATORY provenance */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label={copy.dominant}
            value={isSettled && stats.dominant ? stats.dominant.name : '--'}
            sublabel={
              isSettled && stats.dominant
                ? isIntuitive
                  ? 'the step you play most'
                  : `${stats.dominant.cents.toFixed(0)} c · ${stats.dominant.ratioPair[0]}:${stats.dominant.ratioPair[1]}`
                : opState === 'WARMUP'
                  ? `Warming up (${stats.nValid}/${HARMONICS_WARMUP_BEATS})`
                  : copy.statePrefix[opState]
            }
            provenance={provenance.temperamentProvenance}
            tooltip={copy.tooltips.dominant}
            accentColor={isSettled ? accentColor : undefined}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.consonance}
            value={isSettled && !provenance.signalNoisy ? stats.consonance.toFixed(0) : '--'}
            unit={isSettled && !provenance.signalNoisy ? '%' : undefined}
            sublabel={
              !isSettled
                ? opState === 'WARMUP'
                  ? `Calibrating (${stats.nValid}/${HARMONICS_WARMUP_BEATS})`
                  : copy.statePrefix[opState]
                : provenance.signalNoisy
                  ? isIntuitive
                    ? 'Paused (noisy signal)'
                    : 'Paused (SQI gate)'
                  : stats.isRigidFlatRr
                    ? copy.statePrefix.RIGID_FLAT_RR
                    : copy.tierLabel[tier]
            }
            provenance={provenance.consonanceProvenance}
            tooltip={copy.tooltips.consonance}
            accentColor={isSettled ? accentColor : undefined}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.lock}
            value={isSettled && !provenance.signalNoisy ? stats.lockPct.toFixed(0) : '--'}
            unit={isSettled && !provenance.signalNoisy ? '%' : undefined}
            sublabel={
              !isSettled
                ? opState === 'WARMUP'
                  ? `${stats.nValid} clean beats`
                  : copy.statePrefix[opState]
                : provenance.signalNoisy
                  ? isIntuitive
                    ? 'Paused (noisy signal)'
                    : 'Paused (SQI gate)'
                  : stats.isRigidFlatRr
                    ? isIntuitive
                      ? 'Very stiff beat timing'
                      : `Flat RR (RMSSD ${(stats.effectiveRmssd ?? 0).toFixed(0)} ms)`
                    : `${stats.nValid} beats · streak ${stats.currentPureLockStreakBeats}`
            }
            provenance={provenance.consonanceProvenance}
            tooltip={copy.tooltips.lock}
            accentColor={stats.isRigidFlatRr ? (isDarkMode ? '#f59e0b' : '#d97706') : undefined}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.balance}
            value={
              isSettled && stats.movedCount > 0
                ? `${stats.slowPct.toFixed(0)} / ${stats.speedPct.toFixed(0)}`
                : '--'
            }
            unit={isSettled && stats.movedCount > 0 ? '%' : undefined}
            sublabel={
              isIntuitive
                ? 'beats slowing / speeding'
                : 'lengthened / shortened'
            }
            provenance={provenance.rrProvenance}
            tooltip={copy.tooltips.balance}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.root}
            value={
              !rootInfo.ready || !provenance.isFresh
                ? '--'
                : isIntuitive
                  ? rootInfo.note
                  : rootInfo.hz.toFixed(1)
            }
            unit={!rootInfo.ready || !provenance.isFresh || isIntuitive ? undefined : 'Hz'}
            sublabel={
              isIntuitive
                ? 'your heart rate raised to a musical note'
                : !rootInfo.ready
                  ? `C4 = ${HARMONICS_REFERENCE_C_HZ} Hz reference`
                  : `${rootInfo.note} · raw ${rootInfo.raw.toFixed(1)} Hz`
            }
            provenance={provenance.temperamentProvenance}
            tooltip={copy.tooltips.root}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.artifacts}
            value={stats.n === 0 ? '--' : String(stats.artifacts)}
            sublabel={
              isIntuitive
                ? 'missed or extra beats left out'
                : `ratio > 1.3 (${HARMONICS_ARTIFACT_CENTS} c) excluded`
            }
            provenance={provenance.rrProvenance}
            tooltip={copy.tooltips.artifacts}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Session Distribution + Occupancy + Hardware-Only Records */}
        <div className={`rounded-lg border p-3 space-y-3 ${cardSurface}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <span className={`text-[11px] font-mono leading-snug break-words ${subtleText}`}>
              {copy.histTitle}
            </span>
            <button
              type="button"
              onClick={resetSession}
              className={`inline-flex items-center gap-1 text-[11px] font-mono shrink-0 transition-colors ${
                isDarkMode ? 'text-slate-400 hover:text-slate-100' : 'text-slate-600 hover:text-slate-950'
              }`}
              title={isIntuitive ? 'Start the count over' : 'Clear session history'}
            >
              <RotateCcw size={12} /> Reset
            </button>
          </div>

          <div
            className={`h-32 w-full rounded border overflow-hidden cursor-crosshair ${
              isDarkMode ? 'border-slate-800' : 'border-slate-200'
            }`}
            onPointerMove={handleHistPointerMove}
            onPointerLeave={handleHistPointerLeave}
          >
            <CanvasStage
              onDraw={drawHistogram}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={
                isIntuitive
                  ? 'How big each heartbeat step was, with musical notes marked'
                  : 'Distribution of beat-to-beat intervals in cents with temperament degrees'
              }
            />
          </div>

          <div>
            <div className={`text-[11px] font-mono mb-1.5 ${subtleText}`}>{copy.timeTitle}</div>
            {stats.occupancyList.length === 0 ? (
              <div className={`text-[11px] font-mono ${subtleText}`}>--</div>
            ) : (
              <div className="space-y-1.5">
                {stats.occupancyList.map(o => (
                  <div
                    key={o.name}
                    className="flex flex-wrap sm:flex-nowrap items-center gap-2 text-[11px] font-mono min-w-0"
                  >
                    <span className={`min-w-[8rem] leading-snug break-words ${strongText}`}>
                      {o.name}
                    </span>
                    <div
                      className={`flex-1 min-w-[4rem] h-1.5 rounded-full ${
                        isDarkMode ? 'bg-slate-800' : 'bg-slate-200'
                      }`}
                    >
                      <div
                        className={`h-full rounded-full ${
                          isDarkMode ? 'bg-emerald-500/75' : 'bg-emerald-600/80'
                        }`}
                        style={{ width: `${o.pct}%`, transition: 'width 650ms ease-out' }}
                      />
                    </div>
                    <span className={`w-10 text-right tabular-nums shrink-0 ${subtleText}`}>
                      {o.pct.toFixed(0)}%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Real-Hardware-Only Personal Harmonic Records Strip */}
          <div
            className={`pt-2.5 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono ${
              isDarkMode ? 'border-slate-800/80' : 'border-slate-200/90'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
              <span className={`inline-flex items-center gap-1 font-medium ${strongText}`}>
                <Award size={12} className={isDarkMode ? 'text-amber-400' : 'text-amber-600'} />
                <span>{isIntuitive ? 'Personal Bests' : 'Hardware Records'}</span>
              </span>
              {hasAnyRecord ? (
                <>
                  <span className={subtleText}>
                    Best {isIntuitive ? 'Sweetness' : 'Consonance'}:{' '}
                    <strong className={`tabular-nums ${strongText}`}>{records.bestConsonancePct}%</strong>
                  </span>
                  <span className={subtleText}>
                    Lock Streak:{' '}
                    <strong className={`tabular-nums ${strongText}`}>
                      {records.longestPureLockBeats} beats
                    </strong>
                  </span>
                  <span className={subtleText}>
                    Clean Total:{' '}
                    <strong className={`tabular-nums ${strongText}`}>{records.totalCleanBeats}</strong>
                  </span>
                </>
              ) : (
                <span className={subtleText}>
                  {provenance.isHardwareVerified
                    ? isIntuitive
                      ? 'Saves after 16 steady, relaxed beats'
                      : 'Recording after 16 clean non-rigid beats'
                    : isIntuitive
                      ? 'Connect a live heart strap to save personal bests'
                      : 'Connect live sensor to record hardware bests'}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded border ${
                  provenance.isHardwareVerified
                    ? isDarkMode
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                      : 'border-emerald-500/50 bg-emerald-50 text-emerald-800'
                    : isDarkMode
                      ? 'border-slate-700 bg-slate-900 text-slate-400'
                      : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                {provenance.isSimulating
                  ? 'Demo · Unsaved'
                  : provenance.isHardwareVerified
                    ? 'Live Hardware'
                    : 'Hardware Only'}
              </span>
              {hasAnyRecord && (
                <button
                  type="button"
                  onClick={handleClearRecords}
                  className={`text-[10px] hover:underline ${subtleText}`}
                  title="Clear stored hardware-only personal harmonic records"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Track 4: Coarse-Graining Spectral Analysis (CGSA) — separates 1/f^beta fractal floor from true harmonic peaks */}
        {diagnostics && <CgsaSeparationPanel metrics={diagnostics} />}

        <DualLensPanel
          laymanTitle="Is your heart stepping in tune?"
          laymanBody="Each heartbeat is a little longer or shorter than the one before. We treat that step like a musical interval. Small, smooth steps land close to pure notes; jerky steps land between notes."
          laymanTakeaway="Slow, even breathing usually makes the steps smoother and the sound sweeter."
          classicalTitle="Beat-to-Beat RR Ratio in Cents"
          classicalBody="Each pair of consecutive artifact-cleaned RR intervals gives a signed ratio RR_n/RR_{n-1} in cents (+ = deceleration). Its magnitude is mapped to the nearest degree of the selected temperament. At rest the ratio lives within about +/-150 c, so unison, minor and major seconds dominate. Ratios above 1.3:1 are flagged as missed or ectopic beats instead of being scored as perfect intervals. Consonance is a 16-beat EMA of degree weight x tuning precision, and personal records persist strictly on live verified hardware during non-rigid, clean-SQI epochs."
          classicalFormula="delta_c = 1200 * log2(RR_n / RR_{n-1})  |  f_root = 256 * HR(Hz), snapped to C4 = 256 Hz temperament"
          frontierTitle="Autonomic Phase-Ratio Consonance"
          frontierBody="Treats the cardiac cycle as an oscillator whose successive periods trace closed, low-integer Lissajous orbits when autonomic coupling is stable, and open, drifting orbits when it is not. The temperament acts as the lattice of attractors, while the rigidity guard distinguishes collapsed 1:1 sympathetic lock from healthy harmonic phase coupling."
          frontierCitation="Harmonic ratio analysis · Just intonation, Pythagorean, meantone, Werckmeister III, 12-TET and 19-EDO lattices"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
