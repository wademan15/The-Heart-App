import { fillWrappedCentered } from '../../services/canvasText';
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Zap } from 'lucide-react';
import { BreathPhase, ZeroPointMetrics } from '../../types';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { CanvasDrawContext } from '../shared/CanvasStage';
import { GlobalLensContext, MetricProvenance } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import {
  ZeroPointAudioPrefs,
  ZeroPointIntuitiveBento
} from './zeropoint/ZeroPointIntuitiveBento';
import {
  ZeroPointEmpiricalBento,
  ZeroPointViewMode
} from './zeropoint/ZeroPointEmpiricalBento';
import { computeZeroPointIntuitiveSummary } from './zeropoint/zeropointIntuitiveCanvas';
import {
  AccSamplePoint,
  analyzeBentovStandingWave,
  BENTOV_BAND_MAX_HZ,
  BENTOV_BAND_MIN_HZ,
  BentovAnalysisResult
} from '../../services/bentovDsp';
import {
  SpectrumFluid,
  glide,
  smoothGaussian1D,
  traceMonotoneSpline
} from '../../services/superfluidSpectrum';
import { audioArbiter } from '../../services/audioArbiter';
import { breathSessionBridge } from '../../services/breathSessionBridge';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { zeroPointStillnessAudio } from '../../services/zeropointAudio';
import { useVisibilityPause } from '../../hooks/useVisibilityPause';
import {
  CachedEcgDiastoleTrace,
  EcgPointLike,
  EMPTY_ZEROPOINT_RECORDS,
  ZP_AFE_FLOOR_UV,
  ZP_HISTORY_SLOTS,
  ZP_LOCK_ENTER,
  ZP_WARMUP_BEATS,
  ZeroPointHistoryPoint,
  ZeroPointLockState,
  ZeroPointPersonalRecords,
  appendStillnessHistory,
  buildEcgDiastoleTrace,
  clearZeroPointRecords,
  evaluateZeroPointState,
  isInBentovRestBand,
  loadZeroPointRecords,
  mergeZeroPointRecord,
  resolveZeroPointProvenance,
  saveZeroPointRecords,
  summarizeStillnessHistory
} from '../../services/zeropointDsp';

interface ZeroPointModuleProps {
  id: string;
  index: number;
  metrics: ZeroPointMetrics;
  accBuffer?: React.MutableRefObject<AccSamplePoint[]>;
  ecgBuffer?: React.MutableRefObject<EcgPointLike[]>;
  bentovMetrics?: BentovAnalysisResult;
  /** True when Polar H10 130 Hz PMD raw ECG (or 130 Hz simulator ECG) is streaming; false on BLE HRS-only straps. */
  pmdEcgActive?: boolean;
  isAccActive?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  /** Linked central Breath Pacer state & controls (Zero-Point never spawns a duplicate pacer). */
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
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

const DEFAULT_AUDIO_PREFS: ZeroPointAudioPrefs = {
  stillnessDrone: false,
  lockChime: false,
  spokenCues: false
};

interface CueNotice {
  title: string;
  detail: string;
  tone: 'amber' | 'teal' | 'slate';
}

interface LensCopy {
  title: string;
  subtitle: (stateLabel: string) => string;
  headerLabel: string;
  coachingPrefix: string;
  wellTitle: string;
  wellRightElec: string;
  wellRightMech: string;
  wellRightWindow: string;
  trendTitle: string;
  spectrumTitle: string;
  ecgTitle: string;
  scoreLabel: string;
  floorLabel: string;
  mechLabel: string;
  windowLabel: string;
  streakLabel: string;
  badges: Record<ZeroPointLockState, string>;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', LensCopy> = {
  INTUITIVE: {
    title: 'Deep Stillness & Heart Rest',
    subtitle: () => 'Measures the quiet resting pause between every heartbeat',
    headerLabel: 'Stillness',
    coachingPrefix: 'Stillness Cue',
    wellTitle: 'STILLNESS POND · CENTER = CALM',
    wellRightElec: 'Muscle & Heart Quiet',
    wellRightMech: 'Body Stillness',
    wellRightWindow: 'Quiet Pause Between Beats',
    trendTitle: 'Stillness Over Last 90 Seconds',
    spectrumTitle: 'Subtle Chest Rhythm (4.5-9.5 Hz)',
    ecgTitle: 'Live Heartbeat & Quiet Rest Windows (3 s)',
    scoreLabel: 'Stillness',
    floorLabel: 'Muscle Noise',
    mechLabel: 'Chest Rest Pauses',
    windowLabel: 'Rest Pause',
    streakLabel: 'Calm Streak',
    badges: {
      DISCONNECTED: 'Waiting for Sensor',
      NO_ECG: 'Needs Raw Heart Signal',
      WARMUP: 'Settling Sensor',
      STALE: 'Signal Paused',
      SQI_GATED: 'Noisy Signal (Paused)',
      HIGH_BPM: 'Fast Pulse Gate',
      LOCKED: 'Golden Stillness',
      RIPPLES: 'Gentle Ripples',
      TURBULENCE: 'Body / Muscle Noise'
    }
  },
  CLASSICAL: {
    title: 'Diastolic TP-Segment Isoelectric Stability',
    subtitle: stateLabel => `Bazett-Gated TP RMS Floor · Thoracic ACC Stillness · ${stateLabel}`,
    headerLabel: 'ZP',
    coachingPrefix: 'TP Baseline Stability',
    wellTitle: 'DIASTOLIC TP STILLNESS WELL',
    wellRightElec: 'Electrical Quiet (TP RMS)',
    wellRightMech: 'Mechanical Quiet (ACC)',
    wellRightWindow: 'Bazett TP Rest Window',
    trendTitle: 'Diastolic Stillness & TP Floor History (90 s)',
    spectrumTitle: 'Thoracic ACC Narrowband Spectrum (4.5-9.5 Hz)',
    ecgTitle: '130 Hz PMD ECG & Shaded TP-Segment Gates (3 s)',
    scoreLabel: 'Composite Stillness',
    floorLabel: 'Diastolic Floor (TP RMS)',
    mechLabel: 'Thoracic Rest Points',
    windowLabel: 'Diastole TP Window',
    streakLabel: 'Lock Streak',
    badges: {
      DISCONNECTED: 'STANDBY',
      NO_ECG: 'PMD ECG REQUIRED',
      WARMUP: 'CALIBRATING',
      STALE: 'SIGNAL STALLED',
      SQI_GATED: 'SIGNAL SETTLING',
      HIGH_BPM: 'HIGH BPM GATE',
      LOCKED: 'STILLNESS LOCK',
      RIPPLES: 'MILD RIPPLES',
      TURBULENCE: 'EMG / MOTION NOISE'
    }
  }
};

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const ZeroPointModule: React.FC<ZeroPointModuleProps> = ({
  metrics,
  accBuffer,
  ecgBuffer,
  bentovMetrics,
  pmdEcgActive,
  isAccActive,
  epochRejected = false,
  artifactRate = 0,
  isConnected,
  isSimulating,
  pacerState,
  isPacerRunning = false,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer,
  isDarkMode = true,
  ...props
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = props.isMinimized && focusedModuleId !== props.id;
  const isIntuitive = globalLens === 'INTUITIVE';
  const copy = LENS_COPY[isIntuitive ? 'INTUITIVE' : 'CLASSICAL'];

  const [viewMode, setViewMode] = useState<ZeroPointViewMode>('FOCUS');
  const [isFrozen, setIsFrozen] = useState(false);
  const [manualRefraction, setManualRefraction] = useState<number | null>(null);
  const [showAudioDrawer, setShowAudioDrawer] = useState(false);
  const [audioPrefs, setAudioPrefs] = useState<ZeroPointAudioPrefs>({ ...DEFAULT_AUDIO_PREFS });
  const [isMasterMuted, setIsMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());
  const [cueNotice, setCueNotice] = useState<CueNotice | null>(null);

  const [nowWallMs, setNowWallMs] = useState<number>(() => Date.now());
  const [warmupBeats, setWarmupBeats] = useState<number>(0);
  const [streakSec, setStreakSec] = useState<number>(0);
  const [sessionBestStreakSec, setSessionBestStreakSec] = useState<number>(0);
  const [records, setRecords] = useState<ZeroPointPersonalRecords>(() => loadZeroPointRecords());
  const [bridgeSnap, setBridgeSnap] = useState(() => breathSessionBridge.getSnapshot());
  const [historyVersion, setHistoryVersion] = useState(0);

  const [fallbackBentov, setFallbackBentov] = useState<{
    restPointsPerSec: number;
    peakFreqHz: number;
    purity: number;
    qFactor: number;
    bandAmplitudeMg: number;
    hasAcc: boolean;
    spectrum: { f: number; p: number }[];
    verticalTrace: number[];
    turningPointIndices: number[];
  }>({
    restPointsPerSec: 0,
    peakFreqHz: 7.0,
    purity: 0,
    qFactor: 0,
    bandAmplitudeMg: 0,
    hasAcc: false,
    spectrum: [],
    verticalTrace: [],
    turningPointIndices: []
  });

  // Refs for 60 fps canvas access without triggering re-renders or tearing down rAF
  const containerRef = useRef<HTMLDivElement>(null);
  const isVisible = useVisibilityPause(containerRef, isHidden, props.isPowered, '160px 0px');
  const lastBeatTsRef = useRef<number>(0);
  const lastBeatWallMsRef = useRef<number>(0);
  const prevLockedRef = useRef<boolean>(false);
  const lastChimeMsRef = useRef<number>(0);
  const lastMilestoneSpokenRef = useRef<number>(0);
  const cueNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const historyRef = useRef<ZeroPointHistoryPoint[]>([]);
  const trendCacheRef = useRef<{
    len: number;
    lastT: number;
    smoothVac: Float64Array;
    smoothElec: Float64Array;
  }>({
    len: 0,
    lastT: 0,
    smoothVac: new Float64Array(0),
    smoothElec: new Float64Array(0)
  });
  const spectrumCacheRef = useRef<{
    src: { f: number; p: number }[] | null;
    freqs: Float32Array;
    vals: Float32Array;
    peakVal: number;
  }>({
    src: null,
    freqs: new Float32Array(0),
    vals: new Float32Array(0),
    peakVal: 0.5
  });
  const trendHoverRef = useRef<number | null>(null);
  const ecgTraceCacheRef = useRef<CachedEcgDiastoleTrace | null>(null);
  const spectrumFluidRef = useRef<SpectrumFluid>(new SpectrumFluid({ omega: 6.2, floor: 0 }));
  const audioPrefsRef = useRef<ZeroPointAudioPrefs>(audioPrefs);
  audioPrefsRef.current = audioPrefs;
  const isFrozenRef = useRef<boolean>(isFrozen);
  isFrozenRef.current = isFrozen;
  const pacerStateRef = useRef(pacerState);
  pacerStateRef.current = pacerState;

  // Superfluid 60 fps spring & incremental-angle animation state (zero orbit teleporting)
  const animRef = useRef({
    normRef: 0.3,
    normRefVel: 0,
    score: 0,
    elec: 0,
    mech: 0,
    orbitAngle: 0,
    wobblePhase: 0,
    breathOrb: 0.5,
    colorR: 148,
    colorG: 163,
    colorB: 184
  });

  const flashCueNotice = useCallback(
    (title: string, detail: string, tone: CueNotice['tone'] = 'amber') => {
      setCueNotice({ title, detail, tone });
      if (cueNoticeTimerRef.current) clearTimeout(cueNoticeTimerRef.current);
      cueNoticeTimerRef.current = setTimeout(() => setCueNotice(null), 4800);
    },
    []
  );

  // Sync unified Breath Pacer bridge snapshot
  useEffect(() => {
    return breathSessionBridge.subscribe(snap => setBridgeSnap(snap));
  }, []);

  // Sync audioArbiter mute & drone preemption state so UI never desyncs
  useEffect(() => {
    const unsubMute = audioArbiter.subscribeMute(muted => {
      setIsMasterMuted(muted);
      if (muted) {
        setAudioPrefs(prev =>
          prev.stillnessDrone ? { ...prev, stillnessDrone: false } : prev
        );
      }
    });
    const unsubDrone = zeroPointStillnessAudio.subscribe(active => {
      setAudioPrefs(prev =>
        prev.stillnessDrone === active ? prev : { ...prev, stillnessDrone: active }
      );
    });
    return () => {
      unsubMute();
      unsubDrone();
    };
  }, []);

  // Pause & suspend audio cleanly whenever module is hidden, powered off, or unmounted
  useEffect(() => {
    if (!props.isPowered) {
      setStreakSec(0);
      zeroPointStillnessAudio.stop();
      if (audioPrefsRef.current.spokenCues) {
        sensoryCueEngine.cancelSpeech();
      }
    } else if (isHidden) {
      zeroPointStillnessAudio.onUnmount();
      if (audioPrefsRef.current.spokenCues) {
        sensoryCueEngine.cancelSpeech();
      }
    }
    return () => {
      zeroPointStillnessAudio.onUnmount();
      if (cueNoticeTimerRef.current) clearTimeout(cueNoticeTimerRef.current);
    };
  }, [isHidden, props.isPowered]);

  // Active ACC mechanical stats (prefer worker bentovMetrics; fallback poll only when absent)
  const useFallbackAccPoll =
    !bentovMetrics && props.isPowered && !isHidden && isVisible && !isFrozen;

  useEffect(() => {
    if (!useFallbackAccPoll) return;
    const sampleAcc = () => {
      const samples = accBuffer?.current || [];
      if (samples.length < 40) {
        setFallbackBentov(prev =>
          prev.hasAcc
            ? {
                restPointsPerSec: 0,
                peakFreqHz: 7.0,
                purity: 0,
                qFactor: 0,
                bandAmplitudeMg: 0,
                hasAcc: false,
                spectrum: [],
                verticalTrace: [],
                turningPointIndices: []
              }
            : prev
        );
        return;
      }
      const res = analyzeBentovStandingWave(samples, 3.0);
      setFallbackBentov({
        restPointsPerSec: res.restPointsPerSec,
        peakFreqHz: res.peakFreqHz,
        purity: res.spectralPurity,
        qFactor: res.qFactor,
        bandAmplitudeMg: res.bandAmplitudeMg,
        hasAcc: res.hasData,
        spectrum: res.spectrum,
        verticalTrace: res.verticalTrace,
        turningPointIndices: res.turningPointIndices
      });
    };
    sampleAcc();
    const timer = window.setInterval(sampleAcc, 550);
    return () => window.clearInterval(timer);
  }, [accBuffer, useFallbackAccPoll]);

  const mechStats = useMemo(() => {
    if (bentovMetrics) {
      return {
        restPointsPerSec: bentovMetrics.restPointsPerSec,
        peakFreqHz: bentovMetrics.peakFreqHz,
        purity: bentovMetrics.spectralPurity,
        qFactor: bentovMetrics.qFactor,
        bandAmplitudeMg: bentovMetrics.bandAmplitudeMg,
        hasAcc: bentovMetrics.hasData,
        spectrum: bentovMetrics.spectrum,
        verticalTrace: bentovMetrics.verticalTrace,
        turningPointIndices: bentovMetrics.turningPointIndices
      };
    }
    return fallbackBentov;
  }, [bentovMetrics, fallbackBentov]);

  // Track clean beat arrivals & warmup; reset cleanly on empty/calibrating/disconnect/no-ECG
  useEffect(() => {
    const emptyOrReset =
      isConnected === false ||
      pmdEcgActive === false ||
      metrics.status === 'CALIBRATING' ||
      metrics.lastBeatTimestamp <= 0;

    if (emptyOrReset) {
      lastBeatTsRef.current = 0;
      lastBeatWallMsRef.current = 0;
      prevLockedRef.current = false;
      lastMilestoneSpokenRef.current = 0;
      setWarmupBeats(0);
      setStreakSec(0);
      if (isConnected === false || pmdEcgActive === false) {
        historyRef.current = [];
        ecgTraceCacheRef.current = null;
        spectrumFluidRef.current.reset();
        setHistoryVersion(v => v + 1);
      }
      return;
    }

    if (metrics.status === 'ACTIVE' && metrics.lastBeatTimestamp !== lastBeatTsRef.current) {
      lastBeatTsRef.current = metrics.lastBeatTimestamp;
      const now = Date.now();
      lastBeatWallMsRef.current = now;
      setNowWallMs(now);
      setWarmupBeats(prev => (prev < ZP_WARMUP_BEATS ? prev + 1 : prev));
    }
  }, [metrics.status, metrics.lastBeatTimestamp, isConnected, pmdEcgActive]);

  // Clear SpectrumFluid if ACC stream empties cleanly
  useEffect(() => {
    if (!mechStats.hasAcc || mechStats.spectrum.length < 2) {
      spectrumFluidRef.current.reset();
    }
  }, [mechStats.hasAcc, mechStats.spectrum.length]);

  // Resolve strict provenance, SQI gate, staleness, and evaluation state
  const effectiveManualRefraction = isIntuitive ? null : manualRefraction;
  const hasActiveEcg = metrics.status === 'ACTIVE' && metrics.lastBeatTimestamp > 0;
  const provenance = useMemo(
    () =>
      resolveZeroPointProvenance({
        pmdEcgActive,
        hasActiveEcg,
        isAccActive,
        hasAccData: mechStats.hasAcc,
        isConnected,
        isSimulating,
        isSandbox: effectiveManualRefraction !== null,
        epochRejected,
        artifactRate,
        lastBeatWallMs: lastBeatWallMsRef.current,
        nowWallMs
      }),
    [
      pmdEcgActive,
      hasActiveEcg,
      isAccActive,
      mechStats.hasAcc,
      isConnected,
      isSimulating,
      effectiveManualRefraction,
      epochRejected,
      artifactRate,
      nowWallMs
    ]
  );

  const evalState = useMemo(
    () =>
      evaluateZeroPointState({
        metrics,
        provenance,
        manualRefraction: effectiveManualRefraction,
        warmupBeatCount: warmupBeats,
        prevLocked: prevLockedRef.current
      }),
    [metrics, provenance, effectiveManualRefraction, warmupBeats]
  );

  useEffect(() => {
    prevLockedRef.current = evalState.isLocked;
  }, [evalState.isLocked]);

  // Cache live 3 s ECG trace + Bazett TP spans outside the 60 fps draw loop (Lab view only)
  useEffect(() => {
    if (
      !props.isPowered ||
      isHidden ||
      !isVisible ||
      isIntuitive ||
      viewMode !== 'LAB' ||
      isFrozen ||
      !ecgBuffer ||
      !provenance.canMeasureEcg
    ) {
      if (!provenance.canMeasureEcg) {
        ecgTraceCacheRef.current = null;
      }
      return;
    }

    const updateTrace = () => {
      const buf = ecgBuffer.current;
      if (!buf || buf.length < 32) {
        ecgTraceCacheRef.current = null;
        return;
      }
      ecgTraceCacheRef.current = buildEcgDiastoleTrace(buf, 3.0);
    };

    updateTrace();
    const timer = window.setInterval(updateTrace, 220);
    return () => window.clearInterval(timer);
  }, [props.isPowered, isHidden, isVisible, isIntuitive, viewMode, isFrozen, ecgBuffer, provenance.canMeasureEcg]);

  // Latest state snapshot ref for 1 Hz streak, history, audio, and record persistence loop
  const liveTickRef = useRef({
    evalState,
    provenance,
    isSandbox: effectiveManualRefraction !== null,
    isFrozen
  });
  liveTickRef.current = {
    evalState,
    provenance,
    isSandbox: effectiveManualRefraction !== null,
    isFrozen
  };

  // Unified 1 Hz tick: freshness clock, history buffer, stillness streak, audio updates, hardware-only PR persistence
  useEffect(() => {
    if (!props.isPowered || isHidden) {
      return;
    }

    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowWallMs(now);

      const { evalState: ev, provenance: prov, isSandbox: sandbox, isFrozen: frozen } = liveTickRef.current;

      // Feed stillness drone cleanly whenever active
      const audioGated =
        ev.lockState === 'DISCONNECTED' ||
        ev.lockState === 'NO_ECG' ||
        ev.lockState === 'WARMUP' ||
        ev.lockState === 'STALE' ||
        ev.lockState === 'SQI_GATED' ||
        ev.lockState === 'HIGH_BPM';

      if (audioPrefsRef.current.stillnessDrone) {
        zeroPointStillnessAudio.update(ev.vacuumScore, ev.isLocked, audioGated);
      }

      // Append live history point (skip while frozen, disconnected, no ECG, or warmup)
      if (
        !frozen &&
        !sandbox &&
        prov.canMeasureEcg &&
        ev.lockState !== 'DISCONNECTED' &&
        ev.lockState !== 'NO_ECG' &&
        ev.lockState !== 'WARMUP' &&
        ev.lockState !== 'STALE'
      ) {
        historyRef.current = appendStillnessHistory(
          historyRef.current,
          {
            t: now,
            vacuumScore: ev.vacuumScore,
            electricalStillness: ev.electricalStillness,
            mechanicalStillness: ev.mechanicalStillness,
            noiseUv: ev.noiseUv,
            diastoleMs: ev.diastoleMs,
            locked: ev.isLocked,
            sqiGated: prov.isSqiGated
          },
          ZP_HISTORY_SLOTS
        );
        setHistoryVersion(v => v + 1);
      }

      // Live Golden Stillness Streak & Hardware-Only Personal Records
      if (ev.streakEligible && !sandbox && !prov.isSqiGated && !prov.isStale) {
        setStreakSec(prev => {
          const next = prev + 1;
          setSessionBestStreakSec(best => (next > best ? next : best));

          // Spoken milestone callout (strictly opt-in, paused on mute)
          if (
            audioPrefsRef.current.spokenCues &&
            !audioArbiter.isMuted() &&
            (next === 30 || next === 60 || next === 120 || next === 300) &&
            lastMilestoneSpokenRef.current !== next
          ) {
            lastMilestoneSpokenRef.current = next;
            sensoryCueEngine.speak(
              isIntuitive
                ? `Stillness held for ${fmtDuration(next)}.`
                : `Zero point stillness held ${next} seconds.`,
              { interrupt: true, force: true }
            );
          }

          // Persist PRs strictly for verified live hardware sessions (NEVER demo/sim/disconnected/SQI-gated)
          if (prov.canPersistRecords) {
            setRecords(prevRec => {
              const { next: updated, changed } = mergeZeroPointRecord(
                prevRec,
                {
                  streakSec: next,
                  lockedDeltaSec: 1,
                  noiseUv: ev.noiseUv,
                  diastoleMs: ev.diastoleMs,
                  nowMs: now
                },
                true
              );
              if (changed) {
                saveZeroPointRecords(updated, true);
                return updated;
              }
              return prevRec;
            });
          }

          return next;
        });
      } else {
        setStreakSec(prev => (prev === 0 ? 0 : 0));
        lastMilestoneSpokenRef.current = 0;
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [props.isPowered, isHidden, isIntuitive]);

  // Opt-in 528 Hz lock shimmer chime (respects audioArbiter mute, SQI gate, warmup, high BPM, isHidden)
  useEffect(() => {
    if (
      !audioPrefs.lockChime ||
      !props.isPowered ||
      isHidden ||
      audioArbiter.isMuted() ||
      !evalState.isLocked ||
      evalState.isWarmingUp ||
      evalState.isHighBpm ||
      provenance.isSqiGated ||
      provenance.isStale
    ) {
      return;
    }
    const now = Date.now();
    if (now - lastChimeMsRef.current > 9500) {
      lastChimeMsRef.current = now;
      sensoryCueEngine.playChime('crystal', { freqHz: 528, gainScale: 0.45, force: true });
      if (audioPrefs.spokenCues) {
        sensoryCueEngine.speak(
          isIntuitive ? 'Stillness locked.' : 'Zero point lock.',
          { interrupt: false, force: true }
        );
      }
    }
  }, [
    audioPrefs.lockChime,
    audioPrefs.spokenCues,
    props.isPowered,
    isHidden,
    evalState.isLocked,
    evalState.isWarmingUp,
    evalState.isHighBpm,
    provenance.isSqiGated,
    provenance.isStale,
    isIntuitive
  ]);

  const updateAudioPrefs = useCallback(
    (patch: Partial<ZeroPointAudioPrefs>) => {
      if (patch.stillnessDrone === true) {
        if (audioArbiter.isMuted()) {
          flashCueNotice(
            'Master audio muted',
            'Unmute global app audio to start the 108 Hz stillness drone.',
            'amber'
          );
          return;
        }
        const started = zeroPointStillnessAudio.start();
        if (!started) {
          flashCueNotice(
            'Audio unavailable',
            'Could not start Web Audio context right now.',
            'amber'
          );
          return;
        }
      } else if (patch.stillnessDrone === false) {
        zeroPointStillnessAudio.stop();
      }

      if ((patch.lockChime === true || patch.spokenCues === true) && audioArbiter.isMuted()) {
        flashCueNotice(
          'Master audio muted',
          'Global app audio is muted; cues will stay silent until you unmute.',
          'amber'
        );
      }

      setAudioPrefs(prev => {
        const next = { ...prev, ...patch };
        audioPrefsRef.current = next;
        return next;
      });
    },
    [flashCueNotice]
  );

  const silenceAllAudio = useCallback(() => {
    zeroPointStillnessAudio.stop();
    sensoryCueEngine.cancelSpeech();
    setAudioPrefs({ ...DEFAULT_AUDIO_PREFS });
    audioPrefsRef.current = { ...DEFAULT_AUDIO_PREFS };
  }, []);

  const activeAudioCount =
    (audioPrefs.stillnessDrone ? 1 : 0) +
    (audioPrefs.lockChime ? 1 : 0) +
    (audioPrefs.spokenCues ? 1 : 0);

  // Linked Breath Pacer helper (never creates an internal pacer)
  const linkedPacerRunning = Boolean(isPacerRunning || bridgeSnap?.isRunning);
  const canControlPacer = Boolean(onSetPacerRate || bridgeSnap?.onSetRateBpm);

  const handleToggleLinkedPacer = useCallback(() => {
    if (linkedPacerRunning) {
      if (onStopPacer) {
        onStopPacer();
      } else if (bridgeSnap?.onToggleRun) {
        bridgeSnap.onToggleRun();
      }
      return;
    }
    // Slow 5.5 BPM with 40/60 extended exhale widens diastole and lowers HR
    if (onSetPacerRate) {
      onSetPacerRate(5.5, true, 0.4);
    } else if (bridgeSnap?.onSetRateBpm) {
      bridgeSnap.onSetRateBpm(5.5, true, 0.4);
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  }, [linkedPacerRunning, onStopPacer, onSetPacerRate, onOpenBreathPacer, bridgeSnap]);

  const sessionSummary = useMemo(
    () => summarizeStillnessHistory(historyRef.current),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [historyVersion]
  );

  // Dark + Light mode compliant palette
  const pal = useMemo(
    () =>
      isDarkMode
        ? {
            bgCard: 'bg-slate-900/50 border-slate-800/90',
            bgCanvas: 'bg-[#070a11] border-slate-800/80',
            heading: 'text-slate-100',
            body: 'text-slate-300',
            muted: 'text-slate-400',
            divider: 'border-slate-800/70',
            canvasFg: '#e2e8f0',
            canvasMuted: '#94a3b8',
            canvasGrid: 'rgba(148, 163, 184, 0.14)',
            canvasTrack: 'rgba(148, 163, 184, 0.14)',
            gold: '#fbbf24',
            teal: '#2dd4bf',
            rose: '#f43f5e',
            orange: '#f97316',
            sky: '#38bdf8',
            violet: '#a78bfa',
            probeBg: 'rgba(15, 23, 42, 0.94)',
            probeBorder: 'rgba(148, 163, 184, 0.35)'
          }
        : {
            bgCard: 'bg-white border-slate-200',
            bgCanvas: 'bg-slate-50 border-slate-200',
            heading: 'text-slate-900',
            body: 'text-slate-700',
            muted: 'text-slate-600',
            divider: 'border-slate-200',
            canvasFg: '#0f172a',
            canvasMuted: '#475569',
            canvasGrid: 'rgba(15, 23, 42, 0.10)',
            canvasTrack: 'rgba(15, 23, 42, 0.10)',
            gold: '#d97706',
            teal: '#0d9488',
            rose: '#e11d48',
            orange: '#ea580c',
            sky: '#0284c7',
            violet: '#7c3aed',
            probeBg: 'rgba(255, 255, 255, 0.96)',
            probeBorder: 'rgba(15, 23, 42, 0.22)'
          },
    [isDarkMode]
  );

  // State badge with full Dark + Light mode contrast
  const stateBadge = useMemo(() => {
    const label = copy.badges[evalState.lockState];
    switch (evalState.lockState) {
      case 'LOCKED':
        return {
          label,
          cls: isDarkMode
            ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
            : 'bg-amber-50 text-amber-800 border-amber-400',
          accent: pal.gold
        };
      case 'RIPPLES':
        return {
          label,
          cls: isDarkMode
            ? 'bg-teal-500/15 text-teal-300 border-teal-500/40'
            : 'bg-teal-50 text-teal-800 border-teal-400',
          accent: pal.teal
        };
      case 'TURBULENCE':
        return {
          label,
          cls: isDarkMode
            ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
            : 'bg-rose-50 text-rose-800 border-rose-400',
          accent: pal.rose
        };
      case 'HIGH_BPM':
        return {
          label,
          cls: isDarkMode
            ? 'bg-orange-500/15 text-orange-300 border-orange-500/40'
            : 'bg-orange-50 text-orange-800 border-orange-400',
          accent: pal.orange
        };
      case 'SQI_GATED':
      case 'NO_ECG':
      case 'STALE':
        return {
          label,
          cls: isDarkMode
            ? 'bg-amber-950/50 text-amber-300 border-amber-500/45'
            : 'bg-amber-50 text-amber-900 border-amber-400',
          accent: pal.gold
        };
      case 'DISCONNECTED':
      case 'WARMUP':
      default:
        return {
          label,
          cls: isDarkMode
            ? 'bg-slate-800/80 text-slate-300 border-slate-700'
            : 'bg-slate-100 text-slate-700 border-slate-300',
          accent: isDarkMode ? '#94a3b8' : '#64748b'
        };
    }
  }, [copy.badges, evalState.lockState, isDarkMode, pal]);

  // Lens-calibrated actionable coaching cue
  const coachingText = useMemo(() => {
    const { lockState, vacuumScore, diastoleMs, diastoleDutyPct, noiseUv, liveBpm, electricalStillness, mechanicalStillness, limitingChannel, warmupBeatsRemaining } =
      evalState;

    if (lockState === 'DISCONNECTED') {
      return isIntuitive
        ? 'Connect your chest strap (or turn on Demo Mode) to watch the quiet rest pause between heartbeats.'
        : 'Awaiting live Polar H10 130 Hz PMD ECG + ACC stream (or simulator) to measure diastolic TP isoelectric stillness.';
    }
    if (lockState === 'NO_ECG') {
      return isIntuitive
        ? 'Your current heart sensor only sends beat timing. Measuring the quiet pause needs a Polar H10 chest strap.'
        : 'Standard BLE HRS streams omit raw 130 Hz ECG voltage; switch to Polar H10 PMD mode to compute Bazett TP-segment RMS.';
    }
    if (lockState === 'STALE') {
      return isIntuitive
        ? 'Heart signal paused briefly — check strap fit so your stillness tracking can resume.'
        : 'No fresh R-peak / TP-segment packet for > 8 s; lock streaks and acoustic cues are paused until live ECG resumes.';
    }
    if (lockState === 'SQI_GATED') {
      return isIntuitive
        ? 'Extra signal static detected — relax your torso and check strap moisture. Streaks are paused until beats settle.'
        : `SQI gate active (${provenance.artifactPct > 0 ? `${provenance.artifactPct}% artifacts` : 'epoch rejected'}) — stillness streaks and personal records are paused until clean NN intervals return.`;
    }
    if (lockState === 'WARMUP') {
      return isIntuitive
        ? `Waiting for ${warmupBeatsRemaining} more steady heartbeats to map the quiet pause between beats.`
        : `Calibrating rate-adapted TP baseline (${ZP_WARMUP_BEATS - warmupBeatsRemaining}/${ZP_WARMUP_BEATS} clean R-peaks acquired).`;
    }
    if (lockState === 'HIGH_BPM') {
      return isIntuitive
        ? `Heart rate is elevated (${Math.round(liveBpm)} BPM), shortening the rest gap — try a slow, unhurried out-breath to widen it.`
        : `High BPM gate active (${Math.round(liveBpm)} BPM > 95 BPM): shortened TP window compresses diastolic measurement; slow exhalations lower HR and reopen diastole.`;
    }
    if (lockState === 'LOCKED') {
      if (isIntuitive) {
        return `Deep stillness locked (${Math.round(vacuumScore)}%) with ${diastoleMs > 0 ? `${diastoleMs} ms` : 'wide'} rest between beats — stay soft and let the pause linger.`;
      }
      return `Isoelectric TP stability locked (${Math.round(vacuumScore)}% · ${noiseUv.toFixed(1)} uV RMS over ${diastoleMs} ms, ${diastoleDutyPct.toFixed(0)}% of cardiac cycle).`;
    }
    if (limitingChannel === 'MECHANICAL' && mechanicalStillness !== null) {
      return isIntuitive
        ? 'Your heart signal is quiet, but subtle torso sway is nudging the stillness pond — let your shoulders drop and settle.'
        : `Mechanical motion (${Math.round(mechanicalStillness)}%) is limiting stillness more than electrical TP floor (${Math.round(electricalStillness)}%) — reduce thoracic micro-sway.`;
    }
    return isIntuitive
      ? 'Soften your jaw, chest, and shoulders and check strap moisture — tiny muscle ripples or dry strap contact add electrical noise between beats.'
      : `TP-segment RMS floor is ${noiseUv.toFixed(1)} uV (Electrical ${Math.round(electricalStillness)}%; 50/60 Hz notch active, ~${ZP_AFE_FLOOR_UV.toFixed(0)} uV Polar H10 AFE floor). Residual variance reflects thoracic EMG and electrode contact impedance.`;
  }, [evalState, provenance.artifactPct, isIntuitive]);

  // Ref snapshot read by 60 fps Hero Canvas
  const drawRef = useRef({
    evalState,
    provenance,
    phase: metrics.phase,
    isDarkMode,
    isIntuitive,
    copy,
    pal,
    mechStats,
    linkedPacerRunning,
    bridgeOrbScale: bridgeSnap?.orbScale ?? null,
    bridgePhaseLabel: bridgeSnap?.phaseLabel ?? null
  });
  drawRef.current = {
    evalState,
    provenance,
    phase: metrics.phase,
    isDarkMode,
    isIntuitive,
    copy,
    pal,
    mechStats,
    linkedPacerRunning,
    bridgeOrbScale: bridgeSnap?.orbScale ?? null,
    bridgePhaseLabel: bridgeSnap?.phaseLabel ?? null
  };

  // =========================================================================
  // 60 FPS HERO CANVAS: Diastolic Zero-Point Stillness Well & Sub-Channel Bay
  // =========================================================================
  const handleDrawHero = useCallback(({ ctx, width, height, dt, calm }: CanvasDrawContext) => {
    const {
      evalState: ev,
      provenance: prov,
      phase,
      isDarkMode: dark,
      isIntuitive: intuitive,
      copy: lensCopy,
      pal: p,
      mechStats: mech,
      linkedPacerRunning: pacerOn,
      bridgeOrbScale
    } = drawRef.current;

    const anim = animRef.current;
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 1 / 60));
    const pausedVisual = isFrozenRef.current;

    const standby =
      ev.lockState === 'DISCONNECTED' ||
      ev.lockState === 'NO_ECG' ||
      ev.lockState === 'WARMUP' ||
      ev.lockState === 'STALE';

    const targetNorm = standby ? 0.42 : Math.max(0, Math.min(1, ev.refraction / 100));
    const targetScore = standby ? 0 : ev.vacuumScore;
    const targetElec = standby ? 0 : ev.electricalStillness;
    const targetMech = standby || ev.mechanicalStillness === null ? 0 : ev.mechanicalStillness;

    if (!pausedVisual) {
      // Critically damped spring on normalized refraction (0 = pure stillness, 1 = turbulent)
      const omegaSpring = 5.2;
      const acc =
        omegaSpring * omegaSpring * (targetNorm - anim.normRef) -
        2 * omegaSpring * anim.normRefVel;
      anim.normRefVel += acc * safeDt;
      anim.normRef = Math.max(0, Math.min(1, anim.normRef + anim.normRefVel * safeDt));

      anim.score = glide(anim.score, targetScore, 4.5, safeDt);
      anim.elec = glide(anim.elec, targetElec, 4.5, safeDt);
      anim.mech = glide(anim.mech, targetMech, 4.5, safeDt);

      // Smooth RGB accent morph
      let tr = dark ? 148 : 100;
      let tg = dark ? 163 : 116;
      let tb = dark ? 184 : 139;
      if (ev.lockState === 'HIGH_BPM') {
        tr = 249; tg = 115; tb = 22;
      } else if (ev.lockState === 'SQI_GATED') {
        tr = 245; tg = 158; tb = 11;
      } else if (ev.lockState === 'LOCKED') {
        tr = dark ? 251 : 217; tg = dark ? 191 : 119; tb = dark ? 36 : 6;
      } else if (ev.lockState === 'RIPPLES') {
        tr = dark ? 45 : 13; tg = dark ? 212 : 148; tb = dark ? 191 : 136;
      } else if (ev.lockState === 'TURBULENCE') {
        tr = dark ? 244 : 225; tg = dark ? 63 : 29; tb = dark ? 94 : 72;
      }
      anim.colorR = glide(anim.colorR, tr, 4.5, safeDt);
      anim.colorG = glide(anim.colorG, tg, 4.5, safeDt);
      anim.colorB = glide(anim.colorB, tb, 4.5, safeDt);

      // Incremental angular velocity integration — zero phase teleporting
      const speedMult = standby ? 0.35 : 1.0;
      anim.orbitAngle += safeDt * speedMult * (0.55 + anim.normRef * 2.0);
      anim.wobblePhase += safeDt * speedMult * (1.1 + anim.normRef * 2.6);

      // Optional linked Breath Pacer mirror scale (no duplicate internal pacer)
      let targetBreath = 0.5;
      if (pacerOn) {
        if (bridgeOrbScale !== null && Number.isFinite(bridgeOrbScale)) {
          targetBreath = (bridgeOrbScale - 0.28) / 0.72;
        } else if (pacerStateRef.current) {
          const ps = pacerStateRef.current;
          targetBreath =
            ps.phase === 'Inhale'
              ? ps.progress
              : ps.phase === 'Hold (Full)'
                ? 1
                : ps.phase === 'Exhale'
                  ? 1 - ps.progress
                  : 0;
        }
      }
      anim.breathOrb = glide(anim.breathOrb, Math.max(0, Math.min(1, targetBreath)), 6, safeDt);
    }

    const rC = Math.round(anim.colorR);
    const gC = Math.round(anim.colorG);
    const bC = Math.round(anim.colorB);
    const colRgb = `rgb(${rC}, ${gC}, ${bC})`;

    ctx.clearRect(0, 0, width, height);

    const hasSidePanel = width >= 460;
    const cx = hasSidePanel ? width * 0.28 : width * 0.5;
    const cy = hasSidePanel ? height * 0.53 : height * 0.50;
    const maxR = Math.min(
      hasSidePanel ? width * 0.20 : width * 0.33,
      hasSidePanel ? height * 0.37 : height * 0.33
    );
    const normRef = anim.normRef;
    const lockGlow = standby || prov.isSqiGated ? 0 : Math.max(0, Math.min(1, (anim.score - 72) / 22));

    // Golden Zero-Point core aura when holding lock
    if (lockGlow > 0.02) {
      const auraGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, maxR * 0.78);
      auraGrad.addColorStop(0, `rgba(${rC}, ${gC}, ${bC}, ${(0.25 * lockGlow).toFixed(3)})`);
      auraGrad.addColorStop(1, `rgba(${rC}, ${gC}, ${bC}, 0)`);
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * 0.78, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle linked Breath Pacer halo ring around the stillness well when central pacer runs
    if (pacerOn) {
      const breathR = maxR * (0.42 + anim.breathOrb * 0.56);
      ctx.save();
      ctx.strokeStyle = dark ? 'rgba(167, 139, 250, 0.34)' : 'rgba(124, 58, 237, 0.28)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, breathR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Concentric diastolic gravity well contours — flatten into pure circles as stillness rises
    for (let ring = 1; ring <= 5; ring++) {
      const frac = ring / 5;
      const r = maxR * frac;
      ctx.beginPath();
      const wobble = (standby ? 0.14 : normRef) * 5.2 * frac;
      for (let s = 0; s <= 72; s++) {
        const theta = (s / 72) * Math.PI * 2;
        const dr = Math.sin(theta * 5 + anim.wobblePhase) * wobble;
        const x = cx + Math.cos(theta) * (r + dr);
        const y = cy + Math.sin(theta) * (r + dr);
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      const ringAlpha = standby ? 0.14 : 0.26 - frac * 0.13;
      ctx.strokeStyle =
        ring === 1
          ? colRgb
          : dark
            ? `rgba(148, 163, 184, ${ringAlpha.toFixed(2)})`
            : `rgba(15, 23, 42, ${(ringAlpha * 0.85).toFixed(2)})`;
      ctx.lineWidth = ring === 1 ? 1.8 : 1;
      ctx.stroke();
    }

    // Bentov mechanical zero-velocity rest-point ticks around outer perimeter (~14/s at 7 Hz)
    const inBentovBand = mech.hasAcc && isInBentovRestBand(mech.restPointsPerSec);
    if (mech.hasAcc) {
      const tickCount = Math.max(6, Math.min(20, Math.round(mech.restPointsPerSec || 14)));
      const tickAlpha = 0.28 + (mech.purity / 100) * 0.52;
      for (let i = 0; i < tickCount; i++) {
        const a = (i / tickCount) * Math.PI * 2 - Math.PI / 2;
        const r0 = maxR * 1.05;
        const r1 = maxR * 1.13;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.strokeStyle = inBentovBand
          ? dark
            ? `rgba(251, 191, 36, ${tickAlpha.toFixed(2)})`
            : `rgba(217, 119, 6, ${tickAlpha.toFixed(2)})`
          : dark
            ? `rgba(148, 163, 184, ${tickAlpha.toFixed(2)})`
            : `rgba(71, 85, 105, ${tickAlpha.toFixed(2)})`;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    } else {
      // Honest dashed outer ring when ACC is absent
      ctx.save();
      ctx.setLineDash([2, 5]);
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(71, 85, 105, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * 1.08, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Orbiting diastolic phase particle — spirals gently into center as refraction -> 0
    if (!standby) {
      const orbitR = maxR * (0.05 + normRef * 0.82);
      const px = cx + Math.cos(anim.orbitAngle) * orbitR;
      const py = cy + Math.sin(anim.orbitAngle) * orbitR;

      ctx.beginPath();
      ctx.arc(cx, cy, orbitR, anim.orbitAngle - 1.15, anim.orbitAngle);
      ctx.strokeStyle = `rgba(${rC}, ${gC}, ${bC}, 0.50)`;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.lineCap = 'butt';

      ctx.beginPath();
      ctx.arc(px, py, 8.5, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${rC}, ${gC}, ${bC}, 0.24)`;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(px, py, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = colRgb;
      ctx.fill();
      ctx.strokeStyle = dark ? '#ffffff' : '#0f172a';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }

    // Central Zero-Point anchor
    ctx.beginPath();
    ctx.arc(cx, cy, !standby && normRef < 0.18 ? 4.8 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle =
      !standby && normRef < 0.18 ? p.gold : dark ? '#475569' : '#94a3b8';
    ctx.fill();

    // Centered standby/gate pill inside well when not actively measuring
    if (standby || prov.isSqiGated) {
      const pillText = intuitive
        ? ev.lockState === 'WARMUP'
          ? `Warming Up ${ZP_WARMUP_BEATS - ev.warmupBeatsRemaining}/${ZP_WARMUP_BEATS}`
          : ev.lockState === 'NO_ECG'
            ? 'Needs Heart Wave'
            : ev.lockState === 'SQI_GATED'
              ? 'Settling Signal'
              : ev.lockState === 'STALE'
                ? 'Signal Paused'
                : 'Ready'
        : ev.lockState === 'WARMUP'
          ? `WARMUP ${ZP_WARMUP_BEATS - ev.warmupBeatsRemaining}/${ZP_WARMUP_BEATS}`
          : ev.lockState === 'NO_ECG'
            ? 'NEEDS PMD ECG'
            : ev.lockState === 'SQI_GATED'
              ? 'SQI GATED'
              : ev.lockState === 'STALE'
                ? 'SIGNAL STALLED'
                : 'STANDBY';
      ctx.font = '600 10px JetBrains Mono, ui-monospace, monospace';
      const tw = ctx.measureText(pillText).width + 16;
      const bx = cx - tw / 2;
      const by = cy - 10;
      ctx.fillStyle = p.probeBg;
      ctx.strokeStyle = p.probeBorder;
      ctx.lineWidth = 1;
      ctx.fillRect(bx, by, tw, 20);
      ctx.strokeRect(bx, by, tw, 20);
      ctx.fillStyle = p.canvasFg;
      ctx.textAlign = 'center';
      ctx.fillText(pillText, cx, cy + 3.5);
    }

    // Top-left header label (never overlaps right-side text)
    ctx.fillStyle = p.canvasMuted;
    ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      intuitive ? lensCopy.wellTitle : `${lensCopy.wellTitle} · ${phase}`,
      12,
      16
    );

    if (hasSidePanel) {
      const rx = Math.max(cx + maxR + 34, width * 0.54);
      const barW = Math.max(108, Math.min(220, width - rx - 18));
      const topY = height * 0.22;

      const drawSubBar = (
        label: string,
        pct: number | null,
        y: number,
        barHex: string,
        absentNote?: string
      ) => {
        ctx.fillStyle = p.canvasMuted;
        ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(label, rx, y);
        ctx.fillStyle = pct === null ? p.canvasMuted : p.canvasFg;
        ctx.textAlign = 'right';
        ctx.fillText(calm(label, pct === null ? absentNote || '--' : `${Math.round(pct)}%`), rx + barW, y);

        const trackY = y + 6;
        ctx.fillStyle = p.canvasTrack;
        ctx.fillRect(rx, trackY, barW, 5);
        if (pct !== null) {
          ctx.fillStyle = barHex;
          ctx.fillRect(rx, trackY, (Math.max(0, Math.min(100, pct)) / 100) * barW, 5);
        }
      };

      drawSubBar(
        lensCopy.wellRightElec,
        standby ? null : anim.elec,
        topY,
        p.teal,
        ev.lockState === 'NO_ECG' ? (intuitive ? 'Needs Heart Wave' : 'No PMD ECG') : '--'
      );
      drawSubBar(
        lensCopy.wellRightMech,
        standby || ev.mechanicalStillness === null ? null : anim.mech,
        topY + 34,
        p.gold,
        intuitive ? 'Not Active' : 'No ACC'
      );

      // Diastolic TP Window + Duty Cycle
      ctx.textAlign = 'left';
      ctx.fillStyle = p.canvasMuted;
      ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
      ctx.fillText(lensCopy.wellRightWindow, rx, topY + 74);

      ctx.fillStyle = p.canvasFg;
      ctx.font = '600 13px JetBrains Mono, ui-monospace, monospace';
      const tpLabel =
        !standby && ev.diastoleMs > 0
          ? `${ev.diastoleMs} ms (${ev.diastoleDutyPct.toFixed(0)}% beat)`
          : '-- ms';
      ctx.fillText(calm('window', tpLabel), rx, topY + 92);

      // Bentov mechanical rest cadence summary
      ctx.fillStyle = inBentovBand ? p.gold : p.canvasMuted;
      ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
      ctx.fillText(
        calm(
          'restCadence',
          mech.hasAcc
            ? intuitive
              ? `Chest Rest Pauses: ${mech.restPointsPerSec.toFixed(1)}/s`
              : `Mech Rest: ${mech.restPointsPerSec.toFixed(1)}/s (target 11-17/s)`
            : intuitive
              ? 'Chest motion sensor not active'
              : 'Awaiting thoracic ACC stream'
        ),
        rx,
        topY + 112
      );

      // Bottom provenance tag inside wide canvas (Empirical mode only)
      if (!intuitive) {
        ctx.fillStyle = p.canvasMuted;
        ctx.font = '9px JetBrains Mono, ui-monospace, monospace';
        const provTag =
          prov.sourceMode === 'LIVE_PMD_FULL'
            ? 'POLAR H10 PMD · 130 Hz ECG + ACC'
            : prov.sourceMode === 'LIVE_PMD_ECG_ONLY'
              ? 'POLAR H10 PMD · 130 Hz ECG ONLY'
              : prov.sourceMode === 'DEMO_SIMULATOR'
                ? 'SIMULATOR · 130 Hz ODE MODEL'
                : prov.sourceMode === 'SANDBOX_PREVIEW'
                  ? 'SANDBOX PREVIEW · MANUAL SLIDER'
                  : prov.sourceMode === 'RR_ONLY_UNSUPPORTED'
                    ? 'BLE HRS RR-ONLY · NO TP VOLTAGE'
                    : 'SENSOR STANDBY';
        ctx.fillText(provTag, rx, height - 12);
      }
    } else {
      // Narrow mobile viewport: place compact non-overlapping footer along bottom edge
      ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
      ctx.fillStyle = p.canvasFg;
      ctx.textAlign = 'left';
      ctx.fillText(
        calm(
          'restMs',
          !standby && ev.diastoleMs > 0
            ? intuitive
              ? `Rest ${ev.diastoleMs} ms`
              : `TP ${ev.diastoleMs} ms`
            : intuitive
              ? 'Rest -- ms'
              : 'TP -- ms'
        ),
        12,
        height - 10
      );
      ctx.fillStyle = inBentovBand ? p.gold : p.canvasMuted;
      ctx.textAlign = 'right';
      ctx.fillText(
        calm(
          'restPoints',
          mech.hasAcc ? `Rest ${mech.restPointsPerSec.toFixed(1)}/s` : intuitive ? 'No Motion Sensor' : 'No ACC'
        ),
        width - 12,
        height - 10
      );
      ctx.textAlign = 'left';
    }
  }, []);

  // =========================================================================
  // 60 FPS STILLNESS TRAJECTORY CANVAS (Monotone Spline + Gaussian Smoother)
  // =========================================================================
  const handleDrawTrend = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const { pal: p, isDarkMode: dark, isIntuitive: intuitive } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const padL = 32;
    const padR = 10;
    const padT = 14;
    const padB = 18;
    const w = Math.max(40, width - padL - padR);
    const h = Math.max(24, height - padT - padB);

    const yOf = (val: number) => padT + h - (Math.max(0, Math.min(100, val)) / 100) * h;

    // Shaded Lock Zone (>= 82%)
    const yLock = yOf(ZP_LOCK_ENTER);
    ctx.fillStyle = dark ? 'rgba(251, 191, 36, 0.09)' : 'rgba(217, 119, 6, 0.08)';
    ctx.fillRect(padL, padT, w, Math.max(1, yLock - padT));

    // Horizontal gridlines (0, 50, 82, 100)
    ctx.strokeStyle = p.canvasGrid;
    ctx.lineWidth = 1;
    [0, 50, 100].forEach(tick => {
      const y = yOf(tick);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + w, y);
      ctx.stroke();
    });

    // Dashed lock threshold line at 82%
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = dark ? 'rgba(251, 191, 36, 0.55)' : 'rgba(217, 119, 6, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, yLock);
    ctx.lineTo(padL + w, yLock);
    ctx.stroke();
    ctx.restore();

    // Y-axis labels
    ctx.fillStyle = p.canvasMuted;
    ctx.font = '9px JetBrains Mono, ui-monospace, monospace';
    ctx.textAlign = 'right';
    ctx.fillText('100', padL - 4, padT + 4);
    ctx.fillText(`${ZP_LOCK_ENTER}`, padL - 4, yLock + 3);
    ctx.fillText('0', padL - 4, padT + h + 3);

    const hist = historyRef.current;
    if (hist.length < 2) {
      ctx.fillStyle = p.canvasMuted;
      ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
      fillWrappedCentered(
        ctx,
        intuitive
          ? 'Stillness timeline fills in as live heartbeats arrive...'
          : 'Accumulating 1 Hz diastolic stillness timeline...',
        padL + w / 2,
        padT + h / 2 + 3,
        w - 16
      );
      ctx.textAlign = 'left';
      return;
    }

    const n = hist.length;
    const lastT = hist[n - 1].t;
    const tCache = trendCacheRef.current;
    if (tCache.len !== n || tCache.lastT !== lastT) {
      const rawVac = new Float32Array(n);
      const rawElec = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        rawVac[i] = hist[i].vacuumScore;
        rawElec[i] = hist[i].electricalStillness;
      }
      tCache.len = n;
      tCache.lastT = lastT;
      tCache.smoothVac = smoothGaussian1D(rawVac, 1.0);
      tCache.smoothElec = smoothGaussian1D(rawElec, 1.0);
    }

    const xs = new Float32Array(n);
    const ysVac = new Float32Array(n);
    const ysElec = new Float32Array(n);
    const mechPtsX: number[] = [];
    const mechPtsY: number[] = [];

    const slotOffset = ZP_HISTORY_SLOTS - n;
    for (let i = 0; i < n; i++) {
      const x = padL + ((slotOffset + i) / Math.max(1, ZP_HISTORY_SLOTS - 1)) * w;
      xs[i] = x;
      ysVac[i] = yOf(tCache.smoothVac[i]);
      ysElec[i] = yOf(tCache.smoothElec[i]);

      if (hist[i].sqiGated) {
        ctx.fillStyle = dark ? 'rgba(245, 158, 11, 0.22)' : 'rgba(217, 119, 6, 0.20)';
        const bw = Math.max(2, w / ZP_HISTORY_SLOTS);
        ctx.fillRect(x - bw / 2, padT, bw, h);
      }
      if (hist[i].mechanicalStillness !== null) {
        mechPtsX.push(x);
        mechPtsY.push(yOf(hist[i].mechanicalStillness));
      }
    }

    // Subtle Electrical TP trace
    ctx.strokeStyle = dark ? 'rgba(45, 212, 191, 0.45)' : 'rgba(13, 148, 136, 0.45)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ysElec, n);
    ctx.stroke();

    // Subtle Mechanical ACC trace (only when ACC present)
    if (mechPtsX.length >= 2) {
      ctx.strokeStyle = dark ? 'rgba(251, 191, 36, 0.35)' : 'rgba(217, 119, 6, 0.35)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      traceMonotoneSpline(ctx, mechPtsX, mechPtsY, mechPtsX.length);
      ctx.stroke();
    }

    // Composite Stillness area fill + crisp monotone spline stroke
    const grad = ctx.createLinearGradient(0, padT, 0, padT + h);
    grad.addColorStop(0, dark ? 'rgba(251, 191, 36, 0.26)' : 'rgba(217, 119, 6, 0.22)');
    grad.addColorStop(1, 'rgba(251, 191, 36, 0.01)');
    ctx.beginPath();
    ctx.moveTo(xs[0], padT + h);
    traceMonotoneSpline(ctx, xs, ysVac, n, true);
    ctx.lineTo(xs[n - 1], padT + h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = p.gold;
    ctx.lineWidth = 2;
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ysVac, n);
    ctx.stroke();

    // Leading point marker
    const lastX = xs[n - 1];
    const lastY = ysVac[n - 1];
    ctx.fillStyle = hist[n - 1].locked ? p.gold : p.teal;
    ctx.beginPath();
    ctx.arc(lastX, lastY, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // Bottom time ticks
    ctx.fillStyle = p.canvasMuted;
    ctx.font = '9px JetBrains Mono, ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('-90s', padL, height - 4);
    ctx.textAlign = 'center';
    ctx.fillText('-45s', padL + w / 2, height - 4);
    ctx.textAlign = 'right';
    ctx.fillText('now', padL + w, height - 4);

    // Interactive hover probe
    const hx = trendHoverRef.current;
    if (hx !== null && hx >= 0 && hx <= 1) {
      const slot = Math.round(hx * (ZP_HISTORY_SLOTS - 1));
      const idx = slot - slotOffset;
      if (idx >= 0 && idx < n) {
        const pt = hist[idx];
        const px = xs[idx];
        const py = ysVac[idx];
        ctx.save();
        ctx.strokeStyle = p.canvasMuted;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(px, padT);
        ctx.lineTo(px, padT + h);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = p.canvasFg;
        ctx.beginPath();
        ctx.arc(px, py, 3, 0, Math.PI * 2);
        ctx.fill();

        const label = intuitive
          ? pt.sqiGated
            ? `Settling · ${Math.round(pt.vacuumScore)}%`
            : `${Math.round(pt.vacuumScore)}% calm stillness · ${pt.diastoleMs} ms pause`
          : pt.sqiGated
            ? `SQI gated · ${Math.round(pt.vacuumScore)}%`
            : `${Math.round(pt.vacuumScore)}% · ${pt.noiseUv.toFixed(1)} uV · TP ${pt.diastoleMs} ms`;
        ctx.font = '9.5px JetBrains Mono, ui-monospace, monospace';
        const tw = ctx.measureText(label).width + 12;
        const bx = Math.min(padL + w - tw - 2, Math.max(padL + 2, px + 8));
        const by = padT + 2;
        ctx.fillStyle = p.probeBg;
        ctx.strokeStyle = p.probeBorder;
        ctx.fillRect(bx, by, tw, 17);
        ctx.strokeRect(bx, by, tw, 17);
        ctx.fillStyle = p.canvasFg;
        ctx.textAlign = 'left';
        ctx.fillText(label, bx + 6, by + 11.5);
        ctx.restore();
      }
    }
  }, []);

  // =========================================================================
  // LAB CANVAS 1: 60 FPS Bentov 4.5-9.5 Hz Mechanical Standing-Wave Spectrum
  // Uses SpectrumFluid + traceMonotoneSpline from superfluidSpectrum.ts
  // =========================================================================
  const handleDrawSpectrum = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const { mechStats: mech, pal: p, isDarkMode: dark } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const padL = 34;
    const padR = 12;
    const padT = 16;
    const padB = 20;
    const w = Math.max(40, width - padL - padR);
    const h = Math.max(28, height - padT - padB);
    const fMin = 4.5;
    const fMax = 9.5;
    const xOf = (f: number) => padL + ((f - fMin) / (fMax - fMin)) * w;

    // Highlight 6.5-7.8 Hz standing-wave corridor
    const xBandL = xOf(BENTOV_BAND_MIN_HZ);
    const xBandR = xOf(BENTOV_BAND_MAX_HZ);
    ctx.fillStyle = dark ? 'rgba(251, 191, 36, 0.09)' : 'rgba(217, 119, 6, 0.08)';
    ctx.fillRect(xBandL, padT, xBandR - xBandL, h);

    ctx.strokeStyle = p.canvasGrid;
    ctx.lineWidth = 1;
    [5, 6, 7, 8, 9].forEach(f => {
      const x = xOf(f);
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + h);
      ctx.stroke();
      ctx.fillStyle = p.canvasMuted;
      ctx.font = '9px JetBrains Mono, ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${f} Hz`, x, height - 5);
    });

    const fluid = spectrumFluidRef.current;
    if (!mech.hasAcc || mech.spectrum.length < 2) {
      ctx.fillStyle = p.canvasMuted;
      ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Awaiting 3-axis thoracic ACC stream (4.5-9.5 Hz)', padL + w / 2, padT + h / 2 + 3);
      ctx.textAlign = 'left';
      return;
    }

    const sCache = spectrumCacheRef.current;
    if (sCache.src !== mech.spectrum) {
      const n = mech.spectrum.length;
      const freqs = new Float32Array(n);
      const vals = new Float32Array(n);
      let peakVal = 0.5;
      for (let i = 0; i < n; i++) {
        freqs[i] = mech.spectrum[i].f;
        vals[i] = mech.spectrum[i].p;
        if (vals[i] > peakVal) peakVal = vals[i];
      }
      sCache.src = mech.spectrum;
      sCache.freqs = freqs;
      sCache.vals = vals;
      sCache.peakVal = peakVal;
    }

    if (isFrozenRef.current) {
      if (!fluid.ready) fluid.snap(sCache.freqs, sCache.vals);
    } else {
      fluid.step(sCache.freqs, sCache.vals, dt);
    }

    const ceil = fluid.stepCeiling(Math.max(1.0, sCache.peakVal * 1.18), isFrozenRef.current ? 0 : dt);
    const xs = new Float32Array(fluid.values.length);
    const ys = new Float32Array(fluid.values.length);
    for (let i = 0; i < fluid.values.length; i++) {
      xs[i] = xOf(fluid.freqs[i]);
      ys[i] = padT + h - Math.min(1, fluid.values[i] / ceil) * h;
    }

    // Area + spline
    const grad = ctx.createLinearGradient(0, padT, 0, padT + h);
    grad.addColorStop(0, dark ? 'rgba(251, 191, 36, 0.30)' : 'rgba(217, 119, 6, 0.24)');
    grad.addColorStop(1, 'rgba(251, 191, 36, 0.01)');
    ctx.beginPath();
    ctx.moveTo(xs[0], padT + h);
    traceMonotoneSpline(ctx, xs, ys, xs.length, true);
    ctx.lineTo(xs[xs.length - 1], padT + h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = p.gold;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ys, xs.length);
    ctx.stroke();

    // Peak dot & label
    const pkF = Math.max(fMin, Math.min(fMax, mech.peakFreqHz));
    const pkX = xOf(pkF);
    const pkY = padT + h - Math.min(1, fluid.sampleAt(pkF) / ceil) * h;
    ctx.fillStyle = p.gold;
    ctx.beginPath();
    ctx.arc(pkX, pkY, 3.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = p.canvasFg;
    ctx.font = '9.5px JetBrains Mono, ui-monospace, monospace';
    ctx.textAlign = pkX > padL + w - 80 ? 'right' : 'left';
    ctx.fillText(
      `${mech.peakFreqHz.toFixed(2)} Hz · Q ${mech.qFactor.toFixed(1)}`,
      pkX + (ctx.textAlign === 'right' ? -6 : 6),
      Math.max(padT + 10, pkY - 4)
    );

    ctx.fillStyle = p.canvasMuted;
    ctx.textAlign = 'right';
    ctx.fillText(`${ceil.toFixed(1)}`, padL - 4, padT + 7);
    ctx.fillText('mG', padL - 4, padT + h);
    ctx.textAlign = 'left';
  }, []);

  // =========================================================================
  // LAB CANVAS 2: Cached 3 s Live ECG TP Gates (when ecgBuffer wired)
  // or 1.5 s Bentov Mechanical Rest-Point Acceleration Trace (when ACC active)
  // =========================================================================
  const handleDrawEcgGate = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const { pal: p, isDarkMode: dark, provenance: prov, mechStats: mech } = drawRef.current;
    ctx.clearRect(0, 0, width, height);

    const padL = 32;
    const padR = 10;
    const padT = 14;
    const padB = 18;
    const w = Math.max(40, width - padL - padR);
    const h = Math.max(28, height - padT - padB);

    const trace = ecgTraceCacheRef.current;
    if (prov.canMeasureEcg && trace && trace.mv.length >= 8) {
      const spanSec = 3.0;
      const xOf = (relSec: number) => padL + ((relSec + spanSec) / spanSec) * w;
      const minMv = trace.minMv - 0.1;
      const maxMv = trace.maxMv + 0.1;
      const mvSpan = Math.max(0.3, maxMv - minMv);
      const yOf = (mv: number) => padT + h - ((mv - minMv) / mvSpan) * h;

      // Shaded Bazett TP-segment rest intervals
      for (let i = 0; i < trace.tpSpans.length; i++) {
        const [s0, s1] = trace.tpSpans[i];
        const x0 = Math.max(padL, xOf(s0));
        const x1 = Math.min(padL + w, xOf(s1));
        if (x1 > x0) {
          ctx.fillStyle = dark ? 'rgba(45, 212, 191, 0.14)' : 'rgba(13, 148, 136, 0.13)';
          ctx.fillRect(x0, padT, x1 - x0, h);
          ctx.fillStyle = p.teal;
          ctx.font = '9px JetBrains Mono, ui-monospace, monospace';
          ctx.textAlign = 'center';
          if (x1 - x0 >= 18) {
            ctx.fillText('TP', (x0 + x1) / 2, padT + 9);
          }
        }
      }

      const yZero = yOf(0);
      if (yZero >= padT && yZero <= padT + h) {
        ctx.strokeStyle = p.canvasGrid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, yZero);
        ctx.lineTo(padL + w, yZero);
        ctx.stroke();
      }

      ctx.strokeStyle = p.sky;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i < trace.mv.length; i++) {
        const x = xOf(trace.relSec[i]);
        const y = yOf(trace.mv[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      ctx.fillStyle = p.canvasMuted;
      ctx.font = '9px JetBrains Mono, ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${trace.maxMv.toFixed(1)}`, padL - 4, padT + 8);
      ctx.fillText('mV', padL - 4, padT + h);
      ctx.textAlign = 'left';
      ctx.fillText('-3.0s', padL, height - 4);
      ctx.textAlign = 'right';
      ctx.fillText('Shaded = Bazett TP rest window · now', padL + w, height - 4);
      ctx.textAlign = 'left';
      return;
    }

    // Secondary real-data view: Bentov 4.5-9.5 Hz thoracic oscillation + zero-velocity turning points
    const vt = mech.verticalTrace;
    if (mech.hasAcc && vt && vt.length >= 8) {
      let maxAbs = 2.0;
      for (let i = 0; i < vt.length; i++) {
        const a = Math.abs(vt[i]);
        if (a > maxAbs) maxAbs = a;
      }
      const scaleY = maxAbs * 1.15;
      const midY = padT + h / 2;

      ctx.strokeStyle = p.canvasGrid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, midY);
      ctx.lineTo(padL + w, midY);
      ctx.stroke();

      const xs = new Float32Array(vt.length);
      const ys = new Float32Array(vt.length);
      for (let i = 0; i < vt.length; i++) {
        xs[i] = padL + (i / Math.max(1, vt.length - 1)) * w;
        ys[i] = midY - (vt[i] / scaleY) * (h * 0.46);
      }

      ctx.strokeStyle = p.teal;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, ys, vt.length);
      ctx.stroke();

      // Gold dots at zero-velocity mechanical rest points (v(t) = 0)
      const turns = mech.turningPointIndices || [];
      ctx.fillStyle = p.gold;
      for (let i = 0; i < turns.length; i++) {
        const idx = turns[i];
        if (idx >= 0 && idx < vt.length) {
          ctx.beginPath();
          ctx.arc(xs[idx], ys[idx], 2.7, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.fillStyle = p.canvasMuted;
      ctx.font = '9px JetBrains Mono, ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`+${scaleY.toFixed(0)}`, padL - 4, padT + 8);
      ctx.fillText('mG', padL - 4, padT + h);
      ctx.textAlign = 'left';
      ctx.fillText('-1.5s', padL, height - 4);
      ctx.textAlign = 'right';
      ctx.fillText(`Gold dots = zero-velocity rest points (${mech.restPointsPerSec.toFixed(1)}/s)`, padL + w, height - 4);
      ctx.textAlign = 'left';
      return;
    }

    ctx.fillStyle = p.canvasMuted;
    ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      !prov.canMeasureEcg
        ? 'Raw 130 Hz PMD ECG or thoracic ACC required for waveform gate inspection'
        : 'Awaiting live ECG / ACC waveform stream...',
      padL + w / 2,
      padT + h / 2 + 3
    );
    ctx.textAlign = 'left';
  }, []);

  const handleTrendPointer = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 1) return;
    const padL = 32;
    const padR = 10;
    const frac = (e.clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR);
    trendHoverRef.current = frac >= 0 && frac <= 1 ? frac : null;
  }, []);

  const displayNumericReady =
    evalState.lockState !== 'DISCONNECTED' &&
    evalState.lockState !== 'NO_ECG' &&
    evalState.lockState !== 'WARMUP';

  const ecgReadoutProvenance: MetricProvenance = provenance.ecgProvenance;
  const exploratoryOrModelProvenance: MetricProvenance =
    effectiveManualRefraction !== null || provenance.sourceMode === 'DEMO_SIMULATOR'
      ? 'MODEL'
      : 'EXPLORATORY';

  const bestDisplayStreak = Math.max(sessionBestStreakSec, records.bestStreakSec);

  const intuitiveSummary = useMemo(
    () =>
      computeZeroPointIntuitiveSummary({
        evalState,
        provenance,
        streakSec,
        bestDisplayStreak
      }),
    [evalState, provenance, streakSec, bestDisplayStreak]
  );

  const handlePreviewChime = useCallback(() => {
    if (audioArbiter.isMuted()) {
      flashCueNotice('Master audio muted', 'Unmute global app audio to preview.', 'amber');
      return;
    }
    sensoryCueEngine.playChime('crystal', { freqHz: 528, gainScale: 0.45, force: true });
  }, [flashCueNotice]);

  const handlePreviewVoice = useCallback(() => {
    if (audioArbiter.isMuted()) {
      flashCueNotice('Master audio muted', 'Unmute global app audio to preview.', 'amber');
      return;
    }
    sensoryCueEngine.speak(
      isIntuitive ? 'Deep stillness locked. Stay relaxed.' : 'Zero point stillness locked.',
      { interrupt: true, force: true }
    );
  }, [flashCueNotice, isIntuitive]);

  const handleResetRecords = useCallback(() => {
    clearZeroPointRecords();
    setRecords({ ...EMPTY_ZEROPOINT_RECORDS });
  }, []);

  const handleTrendPointerLeave = useCallback(() => {
    trendHoverRef.current = null;
  }, []);

  return (
    <ModuleWrapper
      {...props}
      title={isIntuitive ? 'Rest Stillness' : LENS_COPY.CLASSICAL.title}
      subtitle={
        isIntuitive
          ? 'Measures the quiet resting pause between every heartbeat'
          : LENS_COPY.CLASSICAL.subtitle(stateBadge.label)
      }
      icon={<Zap className="w-4 h-4 text-amber-700 dark:text-amber-400" />}
      isDarkMode={isDarkMode}
      headerContent={
        <HeaderStatusReadout
          label={isIntuitive ? 'Stillness' : LENS_COPY.CLASSICAL.headerLabel}
          value={
            isIntuitive
              ? intuitiveSummary.restStillnessPct !== null
                ? `${intuitiveSummary.restStillnessPct}%`
                : '--'
              : !displayNumericReady
                ? '--'
                : `${Math.round(evalState.vacuumScore)}%`
          }
          accentColor={stateBadge.accent}
        />
      }
      coachingPrefix={isIntuitive ? undefined : copy.coachingPrefix}
      coachingAccentColor={stateBadge.accent}
      coachingCue={isIntuitive ? undefined : coachingText}
      audioOverride={{
        active: audioPrefs.stillnessDrone,
        onToggle: () => updateAudioPrefs({ stillnessDrone: !audioPrefs.stillnessDrone }),
        onStop: () => updateAudioPrefs({ stillnessDrone: false }),
        onPreempt: () => setAudioPrefs(prev => ({ ...prev, stillnessDrone: false })),
        profileLabel: isIntuitive
          ? 'Stillness Hum'
          : 'Zero-Point Stillness Harmonic Drone (108 Hz)',
        tuningSummary: !displayNumericReady
          ? `Standby · Trigger >= ${ZP_LOCK_ENTER}%`
          : isIntuitive
            ? `Stillness ${Math.round(evalState.vacuumScore)}%`
            : `Stillness ${Math.round(evalState.vacuumScore)}% · TP ${evalState.noiseUv.toFixed(1)} uV`
      }}
    >
      <div ref={containerRef} className="flex flex-col gap-3.5 min-w-0">
        {isIntuitive ? (
          <ZeroPointIntuitiveBento
            evalState={evalState}
            provenance={provenance}
            streakSec={streakSec}
            bestDisplayStreak={bestDisplayStreak}
            isFrozen={isFrozen}
            pacerRunning={linkedPacerRunning}
            canDrivePacer={canControlPacer || linkedPacerRunning || Boolean(onOpenBreathPacer)}
            audioPrefs={audioPrefs}
            activeAudioCount={activeAudioCount}
            isMasterMuted={isMasterMuted}
            noticeText={cueNotice ? `${cueNotice.title}: ${cueNotice.detail}` : null}
            onTogglePacer={handleToggleLinkedPacer}
            onUpdateAudioPrefs={updateAudioPrefs}
            onSilenceAllAudio={silenceAllAudio}
            onPreviewChime={handlePreviewChime}
            onPreviewVoice={handlePreviewVoice}
            onToggleFreeze={() => setIsFrozen(v => !v)}
            onDismissNotice={() => setCueNotice(null)}
            onDrawHero={handleDrawHero}
            onDrawTrend={handleDrawTrend}
            onTrendPointerMove={handleTrendPointer}
            onTrendPointerLeave={handleTrendPointerLeave}
            isDarkMode={isDarkMode}
            isHidden={isHidden}
            isPowered={props.isPowered}
          />
        ) : (
          <ZeroPointEmpiricalBento
            isDarkMode={isDarkMode}
            isHidden={isHidden}
            isPowered={props.isPowered}
            viewMode={viewMode}
            onChangeViewMode={setViewMode}
            provenance={provenance}
            evalState={evalState}
            stateBadge={stateBadge}
            manualRefraction={manualRefraction}
            onChangeManualRefraction={setManualRefraction}
            streakSec={streakSec}
            bestDisplayStreak={bestDisplayStreak}
            fmtDuration={fmtDuration}
            canControlPacer={canControlPacer}
            linkedPacerRunning={linkedPacerRunning}
            bridgePhaseLabel={bridgeSnap?.phaseLabel}
            hasOpenBreathPacer={Boolean(onOpenBreathPacer)}
            onToggleLinkedPacer={handleToggleLinkedPacer}
            showAudioDrawer={showAudioDrawer}
            onToggleAudioDrawer={() => setShowAudioDrawer(v => !v)}
            audioPrefs={audioPrefs}
            activeAudioCount={activeAudioCount}
            isMasterMuted={isMasterMuted}
            onUpdateAudioPrefs={updateAudioPrefs}
            onSilenceAllAudio={silenceAllAudio}
            onPreviewChime={handlePreviewChime}
            onPreviewVoice={handlePreviewVoice}
            isFrozen={isFrozen}
            onToggleFreeze={() => setIsFrozen(v => !v)}
            cueNotice={cueNotice}
            onDismissCueNotice={() => setCueNotice(null)}
            onDrawHero={handleDrawHero}
            onDrawTrend={handleDrawTrend}
            onDrawSpectrum={handleDrawSpectrum}
            onDrawEcgGate={handleDrawEcgGate}
            onTrendPointerMove={handleTrendPointer}
            onTrendPointerLeave={handleTrendPointerLeave}
            mechStats={mechStats}
            sessionSummary={sessionSummary}
            displayNumericReady={displayNumericReady}
            ecgReadoutProvenance={ecgReadoutProvenance}
            exploratoryOrModelProvenance={exploratoryOrModelProvenance}
            hasEcgBuffer={Boolean(ecgBuffer)}
            phaseLabel={metrics.phase}
            records={records}
            onResetRecords={handleResetRecords}
            pal={pal}
          />
        )}
      </div>
    </ModuleWrapper>
  );
};
