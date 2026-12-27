import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Download,
  Headphones,
  Layers,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
  Waves,
  Wind,
  X
} from 'lucide-react';
import { BreathPhase, CarrierWaveMetrics } from '../../types';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { CanvasDrawContext, CanvasStage } from '../shared/CanvasStage';
import {
  DualLensPanel,
  GlobalLensContext,
  MetricProvenance,
  MetricReadout
} from '../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import {
  SpectrumFluid,
  WaveformFluid,
  glide,
  traceMonotoneSpline
} from '../../services/superfluidSpectrum';
import { audioArbiter } from '../../services/audioArbiter';
import { breathSessionBridge } from '../../services/breathSessionBridge';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { carrierEnvelopeAudio } from '../../services/carrierAudio';
import {
  CARRIER_MIN_EDR_BEATS,
  CARRIER_MIN_EDR_SPAN_SEC,
  CARRIER_MIN_ENVELOPE_BEATS,
  CARRIER_SPECTRUM_MAX_HZ,
  CARRIER_SPECTRUM_MIN_HZ,
  CARRIER_WINDOW_SEC,
  CarrierAmSpectrum,
  CarrierEnvelopeVisualModel,
  CarrierOperationalState,
  CarrierPersonalRecords,
  CarrierUiPrefs,
  clearCarrierRecords,
  computeCarrierAmSpectrum,
  evaluateCarrierState,
  formatCarrierCsv,
  loadCarrierRecords,
  loadCarrierUiPrefs,
  loadHardwareBaselineMv,
  mergeCarrierRecord,
  prepareCarrierEnvelopeModel,
  resolveCarrierProvenance,
  sampleEnvelopeAtAge,
  saveCarrierRecords,
  saveCarrierUiPrefs,
  saveHardwareBaselineMv
} from '../../services/carrierDsp';
import { CarrierEmpiricalBento } from './carrier/CarrierEmpiricalBento';
import { CarrierIntuitiveBento } from './carrier/CarrierIntuitiveBento';

interface CarrierWaveModuleProps {
  id: string;
  index: number;
  metrics: CarrierWaveMetrics;
  pmdEcgActive?: boolean;
  /** Optional SQI / hardware / cross-channel / central-pacer props wired from App.tsx */
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  chestRespBpm?: number;
  isAccActive?: boolean;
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
  onOpenPulse?: () => void;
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

type ViewMode = 'FOCUS' | 'LAB';

interface AudioPrefs {
  carrierTone: boolean;
  lockChime: boolean;
}

const DEFAULT_AUDIO_PREFS: AudioPrefs = {
  carrierTone: false,
  lockChime: false
};

interface NoticeBanner {
  title: string;
  detail: string;
  tone: 'teal' | 'amber' | 'violet';
}

const ENV_COLS = CARRIER_WINDOW_SEC * 4 + 1; // 181 screen-space columns (0.25 s spacing)
const GUIDED_EDR_PACER_BPM = 6.0;
const GUIDED_EDR_INHALE_FRAC = 0.42;

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

interface LensBadgeMap {
  labels: Record<CarrierOperationalState, string>;
  plotTitle: string;
  spectrumTitle: string;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', LensBadgeMap> = {
  INTUITIVE: {
    labels: {
      DISCONNECTED: 'Waiting for Sensor',
      NO_ECG: 'No Raw ECG',
      WARMUP_ENVELOPE: 'Listening',
      WARMUP_EDR: 'Finding Breath',
      STALE: 'Signal Paused',
      SQI_GATED: 'Noisy Signal',
      LOCKED: 'Steady',
      JITTER: 'A Little Shaky',
      FRACTURED: 'Noisy Contact'
    },
    plotTitle: 'Heartbeat Strength Over Time',
    spectrumTitle: 'Breath Rhythm Inside Your Heartbeat (3-27/min)'
  },
  CLASSICAL: {
    labels: {
      DISCONNECTED: 'STANDBY',
      NO_ECG: 'PMD ECG REQUIRED',
      WARMUP_ENVELOPE: 'WARMUP (ENV)',
      WARMUP_EDR: 'WARMUP (EDR)',
      STALE: 'STREAM STALLED',
      SQI_GATED: 'SIGNAL SETTLING',
      LOCKED: 'LOCKED',
      JITTER: 'JITTER',
      FRACTURED: 'FRACTURED'
    },
    plotTitle: 'R-Peak AM Envelope (mV)',
    spectrumTitle: 'Envelope AM Lomb-Scargle Spectrum (0.05-0.45 Hz)'
  }
};

const STATE_ACCENT_DARK: Record<CarrierOperationalState, string> = {
  DISCONNECTED: '#64748b',
  NO_ECG: '#64748b',
  WARMUP_ENVELOPE: '#94a3b8',
  WARMUP_EDR: '#38bdf8',
  STALE: '#f59e0b',
  SQI_GATED: '#f59e0b',
  LOCKED: '#2dd4bf',
  JITTER: '#fbbf24',
  FRACTURED: '#f43f5e'
};

const STATE_ACCENT_LIGHT: Record<CarrierOperationalState, string> = {
  DISCONNECTED: '#64748b',
  NO_ECG: '#64748b',
  WARMUP_ENVELOPE: '#475569',
  WARMUP_EDR: '#0284c7',
  STALE: '#d97706',
  SQI_GATED: '#d97706',
  LOCKED: '#0d9488',
  JITTER: '#d97706',
  FRACTURED: '#e11d48'
};

export const CarrierWaveModule: React.FC<CarrierWaveModuleProps> = ({
  id,
  index,
  metrics,
  pmdEcgActive,
  epochRejected = false,
  artifactRate = 0,
  isConnected,
  isSimulating,
  chestRespBpm,
  isAccActive,
  pacerState,
  isPacerRunning = false,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer,
  onOpenPulse,
  isMinimized,
  isPowered,
  onToggleMinimize,
  onTogglePower,
  onOpenInfo,
  onDragStart,
  onDragOver,
  onDrop,
  isDragOver,
  mode,
  theme,
  isDarkMode = true
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = isMinimized && focusedModuleId !== id;

  const isIntuitive = globalLens === 'INTUITIVE';
  const lensCopy = LENS_COPY[isIntuitive ? 'INTUITIVE' : 'CLASSICAL'];

  // UI & Mode state
  const [viewMode, setViewMode] = useState<ViewMode>('FOCUS');
  const [uiPrefs, setUiPrefs] = useState<CarrierUiPrefs>(loadCarrierUiPrefs);
  const [frozenMetrics, setFrozenMetrics] = useState<CarrierWaveMetrics | null>(null);
  const [hardwareBaselineMv, setHardwareBaselineMv] = useState<number | null>(loadHardwareBaselineMv);
  const [sessionBaselineMv, setSessionBaselineMv] = useState<number | null>(null);
  const [records, setRecords] = useState<CarrierPersonalRecords>(loadCarrierRecords);

  // Audio state (strictly OFF on mount)
  const [audioPrefs, setAudioPrefs] = useState<AudioPrefs>({ ...DEFAULT_AUDIO_PREFS });
  const [showAudioDrawer, setShowAudioDrawer] = useState(false);
  const [isMasterMuted, setIsMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());
  const [notice, setNotice] = useState<NoticeBanner | null>(null);

  // Live session & pacer sync state
  const [nowWallMs, setNowWallMs] = useState<number>(() => Date.now());
  const [streakSec, setStreakSec] = useState(0);
  const [sessionBestStreakSec, setSessionBestStreakSec] = useState(0);
  const [bridgeSnap, setBridgeSnap] = useState(() => breathSessionBridge.getSnapshot());

  // Refs for timers, audio, and 60 fps canvas pipeline
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioPrefsRef = useRef(audioPrefs);
  audioPrefsRef.current = audioPrefs;
  const pacerStateRef = useRef(pacerState);
  pacerStateRef.current = pacerState;
  const isPacerRunningRef = useRef(isPacerRunning);
  isPacerRunningRef.current = isPacerRunning;

  const lastBeatWallMsRef = useRef<number>(0);
  const lastBeatSigRef = useRef<string>('');
  const lastBeatTMsRef = useRef<number>(0);
  const anchorWallMsRef = useRef<number>(0);
  const pendingBeatShiftSecRef = useRef<number>(0);
  const lastConsumedSeqRef = useRef<number>(-1);
  const packetSeqRef = useRef<number>(0);
  const frozenWallMsRef = useRef<number | null>(null);
  const prevSourceModeRef = useRef<string>('');
  const prevLockedRef = useRef<boolean>(false);
  const lastChimeMsRef = useRef<number>(0);

  // Superfluid 60 fps canvas state refs
  const envFluidRef = useRef<WaveformFluid>(
    new WaveformFluid({ columns: ENV_COLS, windowSec: CARRIER_WINDOW_SEC, omega: 7.5 })
  );
  const specFluidRef = useRef<SpectrumFluid>(new SpectrumFluid({ omega: 6.2, floor: 0 }));
  const yBoundsGlideRef = useRef<{ min: number; max: number } | null>(null);
  const modGlideRef = useRef<number>(0);
  const cohGlideRef = useRef<number>(0);
  const peakHzGlideRef = useRef<number>(0);
  const envXsRef = useRef<Float32Array>(new Float32Array(ENV_COLS));
  const envYsRef = useRef<Float32Array>(new Float32Array(ENV_COLS));
  const edrXsRef = useRef<Float32Array>(new Float32Array(128));
  const edrYsRef = useRef<Float32Array>(new Float32Array(128));
  const pacerBufRef = useRef<{ t: number; v: number }[]>([]);
  const pacerXsRef = useRef<Float32Array>(new Float32Array(180));
  const pacerYsRef = useRef<Float32Array>(new Float32Array(180));
  const specXsRef = useRef<Float32Array>(new Float32Array(128));
  const specYsRef = useRef<Float32Array>(new Float32Array(128));
  const envHoverRef = useRef<number | null>(null);
  const specHoverRef = useRef<number | null>(null);

  const flashNotice = useCallback(
    (title: string, detail: string, tone: NoticeBanner['tone'] = 'teal') => {
      setNotice({ title, detail, tone });
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = setTimeout(() => setNotice(null), 4500);
    },
    []
  );

  // Persist pure UI display preferences (never physiological baselines)
  useEffect(() => {
    saveCarrierUiPrefs(uiPrefs);
  }, [uiPrefs]);

  // Subscribe to central BreathSessionBridge (zero duplicate pacer)
  useEffect(() => {
    return breathSessionBridge.subscribe(setBridgeSnap);
  }, []);

  // Subscribe to master mute & audio engine state so UI toggles never desync
  useEffect(() => {
    const unsubMute = audioArbiter.subscribeMute(muted => {
      setIsMasterMuted(muted);
      if (muted) {
        setAudioPrefs(prev =>
          prev.carrierTone ? { ...prev, carrierTone: false } : prev
        );
      }
    });
    const unsubTone = carrierEnvelopeAudio.subscribe(active => {
      setAudioPrefs(prev => (prev.carrierTone === active ? prev : { ...prev, carrierTone: active }));
    });
    return () => {
      unsubMute();
      unsubTone();
    };
  }, []);

  // Stop audio & clear timers when hidden, powered off, or unmounted
  useEffect(() => {
    if (!isPowered) {
      carrierEnvelopeAudio.stop();
    } else if (isHidden) {
      carrierEnvelopeAudio.onUnmount();
    }
    return () => {
      carrierEnvelopeAudio.onUnmount();
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, [isHidden, isPowered]);

  // Helper to read live central breath pacer volume (0..1) without owning any pacer
  const readLinkedPacer = useCallback((): {
    volume: number;
    phaseLabel: string;
    rateBpm: number;
  } | null => {
    const snap = breathSessionBridge.getSnapshot();
    if (snap && snap.isRunning && Number.isFinite(snap.orbScale)) {
      const volume = Math.max(0, Math.min(1, (snap.orbScale - 0.28) / 0.72));
      let rateBpm = 0;
      if (typeof snap.rateBpm === 'number' && Number.isFinite(snap.rateBpm) && snap.rateBpm > 0) {
        rateBpm = snap.rateBpm;
      } else {
        const m = /([\d.]+)\s*\/m/.exec(snap.metaText || '');
        rateBpm = m ? parseFloat(m[1]) : 0;
      }
      return {
        volume,
        phaseLabel: snap.phaseLabel || 'Breathing',
        rateBpm
      };
    }
    const pst = pacerStateRef.current;
    if (isPacerRunningRef.current && pst) {
      const p = Math.max(0, Math.min(1, pst.progress));
      let volume = 0.5;
      if (pst.phase === 'Inhale') volume = 0.5 - 0.5 * Math.cos(Math.PI * p);
      else if (pst.phase === 'Hold (Full)') volume = 1.0;
      else if (pst.phase === 'Exhale') volume = 0.5 + 0.5 * Math.cos(Math.PI * p);
      else volume = 0.0;
      return {
        volume,
        phaseLabel: pst.phase,
        rateBpm: 0
      };
    }
    return null;
  }, []);

  const activeMetrics = frozenMetrics || metrics;
  const rawEnvelope = activeMetrics?.envelopeBuffer || [];
  const rawEnvTimes = activeMetrics?.envelopeTimes || [];

  // Pre-cache beat-aligned visual model & exact OLS EDR fit outside the 60 fps draw loop
  const visualModel: CarrierEnvelopeVisualModel = useMemo(
    () => prepareCarrierEnvelopeModel(rawEnvelope, rawEnvTimes, activeMetrics?.edrBpm ?? 0),
    [rawEnvelope, rawEnvTimes, activeMetrics?.edrBpm]
  );

  // Pre-cache uneven-grid Lomb-Scargle AM spectrum outside the 60 fps draw loop
  const amSpectrum: CarrierAmSpectrum = useMemo(
    () =>
      visualModel.hasRealTimes && visualModel.count >= 12
        ? computeCarrierAmSpectrum(visualModel.timesMs, visualModel.rawAmps)
        : computeCarrierAmSpectrum([], []),
    [visualModel]
  );

  // Strict PMD ECG provenance & SQI gating
  const provenance = useMemo(
    () =>
      resolveCarrierProvenance({
        pmdEcgActive,
        hasEnvelopeData: rawEnvelope.length > 0,
        isConnected,
        isSimulating,
        isAccActive,
        epochRejected,
        artifactRate,
        lastBeatWallMs: frozenMetrics ? nowWallMs : lastBeatWallMsRef.current,
        nowWallMs
      }),
    [
      pmdEcgActive,
      rawEnvelope.length,
      isConnected,
      isSimulating,
      isAccActive,
      epochRejected,
      artifactRate,
      frozenMetrics,
      nowWallMs
    ]
  );

  // Active anchor: live hardware uses persisted hardwareBaselineMv; demo/unverified uses session-only anchor
  const isHardwareLive = provenance.sourceMode === 'LIVE_PMD_ECG';
  const activeBaselineMv = isHardwareLive ? hardwareBaselineMv : sessionBaselineMv;

  // Evaluate operational carrier state with explicit warmup & hysteresis
  const evalState = useMemo(
    () =>
      evaluateCarrierState({
        metrics: activeMetrics,
        provenance,
        model: visualModel,
        baselineMv: activeBaselineMv,
        chestRespBpm,
        prevLocked: prevLockedRef.current
      }),
    [activeMetrics, provenance, visualModel, activeBaselineMv, chestRespBpm]
  );

  // Track fresh beat arrivals, empty-buffer resets, and stream switches
  const liveEnvelope = metrics?.envelopeBuffer || [];
  const liveEnvTimes = metrics?.envelopeTimes || [];
  const liveLastTime = liveEnvTimes.length > 0 ? liveEnvTimes[liveEnvTimes.length - 1] : 0;
  const liveLastAmp = liveEnvelope.length > 0 ? liveEnvelope[liveEnvelope.length - 1] : 0;

  const resetVisualCaches = useCallback(() => {
    envFluidRef.current.reset();
    specFluidRef.current.reset();
    yBoundsGlideRef.current = null;
    modGlideRef.current = 0;
    cohGlideRef.current = 0;
    peakHzGlideRef.current = 0;
    lastBeatWallMsRef.current = 0;
    lastBeatSigRef.current = '';
    lastBeatTMsRef.current = 0;
    anchorWallMsRef.current = 0;
    pendingBeatShiftSecRef.current = 0;
    lastConsumedSeqRef.current = -1;
    pacerBufRef.current = [];
    prevLockedRef.current = false;
    setStreakSec(0);
  }, []);

  useEffect(() => {
    if (frozenMetrics) return;

    const sourceChanged =
      prevSourceModeRef.current !== '' && prevSourceModeRef.current !== provenance.sourceMode;
    prevSourceModeRef.current = provenance.sourceMode;

    // Clear all stale canvas & ref caches immediately when input buffer clears or mode switches
    if (liveEnvelope.length === 0 || !provenance.canMeasureEcg || sourceChanged) {
      resetVisualCaches();
      if (sourceChanged) {
        setSessionBaselineMv(null);
      }
      if (liveEnvelope.length === 0 || !provenance.canMeasureEcg) {
        return;
      }
    }

    const sig = `${liveEnvelope.length}:${liveLastTime}:${liveLastAmp.toFixed(4)}`;
    if (sig === lastBeatSigRef.current) return;
    lastBeatSigRef.current = sig;

    const nowPerf = performance.now();
    const nowEpoch = Date.now();
    lastBeatWallMsRef.current = nowEpoch;
    setNowWallMs(nowEpoch);

    // Detect backward clock jump (e.g., simulator restart or hardware switch)
    if (liveLastTime > 0 && lastBeatTMsRef.current > 0 && liveLastTime < lastBeatTMsRef.current - 2000) {
      envFluidRef.current.reset();
      specFluidRef.current.reset();
      yBoundsGlideRef.current = null;
      anchorWallMsRef.current = nowPerf;
      pendingBeatShiftSecRef.current = 0;
    } else if (liveLastTime > 0 && lastBeatTMsRef.current > 0 && anchorWallMsRef.current > 0) {
      const deltaBeatMs = liveLastTime - lastBeatTMsRef.current;
      if (deltaBeatMs > 0 && deltaBeatMs < 12000) {
        let nextAnchor = anchorWallMsRef.current + deltaBeatMs;
        const drift = nowPerf - nextAnchor;
        nextAnchor = Math.abs(drift) > 3500 ? nowPerf : nextAnchor + drift * 0.08;
        anchorWallMsRef.current = Math.min(nowPerf, nextAnchor);
        pendingBeatShiftSecRef.current += deltaBeatMs / 1000;
      } else {
        anchorWallMsRef.current = nowPerf;
        pendingBeatShiftSecRef.current = 0;
      }
    } else {
      anchorWallMsRef.current = nowPerf;
      pendingBeatShiftSecRef.current = 0;
    }

    lastBeatTMsRef.current = liveLastTime;
    packetSeqRef.current += 1;
  }, [
    frozenMetrics,
    liveEnvelope.length,
    liveLastTime,
    liveLastAmp,
    provenance.sourceMode,
    provenance.canMeasureEcg,
    resetVisualCaches
  ]);

  // Unfreeze automatically if sensor disconnects or raw ECG drops completely
  useEffect(() => {
    if (frozenMetrics && !provenance.canMeasureEcg) {
      setFrozenMetrics(null);
    }
  }, [frozenMetrics, provenance.canMeasureEcg]);

  // Ref snapshot of live evaluation for 1 Hz session tick & audio updates (avoids interval restarts)
  const evalRef = useRef(evalState);
  evalRef.current = evalState;
  const provRef = useRef(provenance);
  provRef.current = provenance;
  const frozenRef = useRef(Boolean(frozenMetrics));
  frozenRef.current = Boolean(frozenMetrics);
  const recordsRef = useRef(records);
  recordsRef.current = records;
  const streakRef = useRef(streakSec);
  streakRef.current = streakSec;

  // 1 Hz session loop: staleness clock, lock streak, hardware-only PR persistence, audio updates
  // Paused cleanly when isHidden || !isPowered
  useEffect(() => {
    if (isHidden || !isPowered) return;

    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowWallMs(now);

      const ev = evalRef.current;
      const prov = provRef.current;
      const isFrozenNow = frozenRef.current;

      // Update hysteresis state & optional lock chime
      const wasLocked = prevLockedRef.current;
      prevLockedRef.current = ev.isLocked;
      if (!isFrozenNow && !wasLocked && ev.isLocked && audioPrefsRef.current.lockChime) {
        if (now - lastChimeMsRef.current > 15000 && !audioArbiter.isMuted()) {
          lastChimeMsRef.current = now;
          sensoryCueEngine.playChime('lock', { gainScale: 0.28, force: true });
        }
      }

      // Feed live carrier telemetry into opt-in native AM-carrier tone
      if (carrierEnvelopeAudio.isActive()) {
        const linked = readLinkedPacer();
        const isGated =
          !ev.envelopeReady || prov.isSqiGated || prov.isStale || !prov.canMeasureEcg;
        carrierEnvelopeAudio.update(
          ev.integrity,
          ev.edrReady ? ev.rsaCoupling : 0,
          linked ? linked.volume : null,
          isGated
        );
      }

      if (isFrozenNow) return;

      // Advance clean carrier-lock streak & strictly hardware-only PRs
      if (ev.streakEligible && !prov.isSqiGated && !prov.isStale) {
        const nextStreak = streakRef.current + 1;
        streakRef.current = nextStreak;
        setStreakSec(nextStreak);
        setSessionBestStreakSec(prev => Math.max(prev, nextStreak));

        if (prov.canPersistRecords) {
          const merged = mergeCarrierRecord(
            recordsRef.current,
            {
              streakSec: nextStreak,
              lockedDeltaSec: 1,
              rsaCouplingPct: ev.rsaCoupling * 100,
              jitterPct: ev.jitterPct,
              edrReady: ev.edrReady,
              nowMs: now
            },
            true
          );
          if (merged.changed) {
            recordsRef.current = merged.next;
            setRecords(merged.next);
            if (nextStreak % 5 === 0 || nextStreak === 1 || merged.next.bestLockedStreakSec === nextStreak) {
              saveCarrierRecords(merged.next, true);
            }
          }
        }
      } else if (ev.opState !== 'SQI_GATED' && ev.opState !== 'STALE') {
        // Noise / SQI gate pauses streak without resetting abruptly; real jitter or disconnect resets streak
        if (streakRef.current !== 0) {
          streakRef.current = 0;
          setStreakSec(0);
        }
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isHidden, isPowered, readLinkedPacer]);

  // Audio handlers
  const updateAudioPrefs = useCallback(
    (patch: Partial<AudioPrefs>) => {
      if (patch.carrierTone === true) {
        if (audioArbiter.isMuted()) {
          flashNotice(
            'Master audio muted',
            'Unmute global app audio to enable the Carrier AM Tone.',
            'amber'
          );
          return;
        }
        const started = carrierEnvelopeAudio.start();
        if (!started) {
          flashNotice(
            'Audio unavailable',
            'Unable to start Web Audio context right now.',
            'amber'
          );
          return;
        }
      } else if (patch.carrierTone === false) {
        carrierEnvelopeAudio.stop();
      }

      setAudioPrefs(prev => {
        const next = { ...prev, ...patch };
        audioPrefsRef.current = next;
        return next;
      });
    },
    [flashNotice]
  );

  const silenceAllAudio = useCallback(() => {
    carrierEnvelopeAudio.stop();
    setAudioPrefs({ carrierTone: false, lockChime: false });
  }, []);

  // Anchor handler (strict hardware-only localStorage persistence; demo uses session-only anchor)
  const handleToggleAnchor = useCallback(() => {
    if (isHardwareLive) {
      if (hardwareBaselineMv !== null) {
        setHardwareBaselineMv(null);
        saveHardwareBaselineMv(null, true);
        flashNotice('Anchor cleared', 'Cleared saved Polar H10 baseline anchor.', 'teal');
      } else if (evalState.settledAmpMv > 0) {
        if (provenance.isSqiGated || !provenance.canPersistRecords) {
          flashNotice(
            provenance.isSqiGated ? 'SQI gate active' : 'Signal not settled',
            provenance.isSqiGated
              ? 'Wait for clean beats (artifacts <= 20%) before saving a hardware anchor.'
              : 'Wait for a fresh live Polar H10 beat before saving a hardware anchor.',
            'amber'
          );
          return;
        }
        const val = Number(evalState.settledAmpMv.toFixed(3));
        setHardwareBaselineMv(val);
        saveHardwareBaselineMv(val, provenance.canPersistRecords);
        flashNotice(
          'Hardware anchor saved',
          `Anchored Polar H10 R-peak baseline at ${val.toFixed(2)} mV.`,
          'teal'
        );
      }
    } else {
      if (sessionBaselineMv !== null) {
        setSessionBaselineMv(null);
      } else if (evalState.settledAmpMv > 0) {
        const val = Number(evalState.settledAmpMv.toFixed(3));
        setSessionBaselineMv(val);
        flashNotice(
          'Session anchor only',
          provenance.sourceMode === 'DEMO_SIMULATOR'
            ? `Anchored ${val.toFixed(2)} mV for this preview. Demo values are not saved to hardware storage.`
            : `Anchored ${val.toFixed(2)} mV in memory (connect verified Polar H10 PMD to persist).`,
          'violet'
        );
      }
    }
  }, [
    isHardwareLive,
    hardwareBaselineMv,
    sessionBaselineMv,
    evalState.settledAmpMv,
    provenance.isSqiGated,
    provenance.canPersistRecords,
    provenance.sourceMode,
    flashNotice
  ]);

  const toggleFreeze = useCallback(() => {
    setFrozenMetrics(prev => {
      if (prev) {
        frozenWallMsRef.current = null;
        return null;
      }
      frozenWallMsRef.current = performance.now();
      return {
        ...metrics,
        envelopeBuffer: [...(metrics.envelopeBuffer || [])],
        envelopeTimes: [...(metrics.envelopeTimes || [])]
      };
    });
  }, [metrics]);

  // Unified central Breath Pacer trigger (never spawns a duplicate internal pacer)
  const linkedPacerRunning = Boolean(isPacerRunning || bridgeSnap?.isRunning);
  const canStartCentralPacer = Boolean(onSetPacerRate || bridgeSnap?.onSetRateBpm);
  const canStopCentralPacer = Boolean(onStopPacer || bridgeSnap?.onToggleRun);

  const handleToggleCentralPacer = useCallback(() => {
    if (linkedPacerRunning) {
      if (onStopPacer) onStopPacer();
      else if (bridgeSnap?.isRunning && bridgeSnap.onToggleRun) bridgeSnap.onToggleRun();
      return;
    }
    if (onSetPacerRate) {
      onSetPacerRate(GUIDED_EDR_PACER_BPM, true, GUIDED_EDR_INHALE_FRAC);
    } else if (bridgeSnap?.onSetRateBpm) {
      bridgeSnap.onSetRateBpm(GUIDED_EDR_PACER_BPM, true, GUIDED_EDR_INHALE_FRAC);
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  }, [linkedPacerRunning, onStopPacer, onSetPacerRate, bridgeSnap, onOpenBreathPacer]);

  const handleExportCsv = useCallback(() => {
    if (visualModel.count < 2) return;
    const csv = formatCarrierCsv(visualModel, {
      sourceMode: provenance.sourceMode,
      edrBpm: evalState.edrBpm,
      jitterPct: evalState.jitterPct,
      rsaCoupling: evalState.rsaCoupling
    });
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `carrier-envelope-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [visualModel, provenance.sourceMode, evalState.edrBpm, evalState.jitterPct, evalState.rsaCoupling]);

  // Responsive high-contrast Dark + Light canvas palette
  const pal = useMemo(
    () =>
      isDarkMode
        ? {
            grid: 'rgba(148, 163, 184, 0.11)',
            axis: '#64748b',
            muted: '#94a3b8',
            strong: '#e2e8f0',
            dot: 'rgba(148, 163, 184, 0.55)',
            corridor: 'rgba(45, 212, 191, 0.08)',
            anchor: 'rgba(251, 191, 36, 0.78)',
            edr: '#a78bfa',
            edrSoft: 'rgba(167, 139, 250, 0.62)',
            pacer: 'rgba(56, 189, 248, 0.45)',
            gaugeTrack: 'rgba(148, 163, 184, 0.13)',
            specFillTop: 'rgba(167, 139, 250, 0.30)',
            specFillBot: 'rgba(167, 139, 250, 0.02)',
            sigLine: 'rgba(251, 191, 36, 0.55)',
            accMarker: '#38bdf8',
            probeBg: 'rgba(15, 23, 42, 0.94)',
            probeBorder: 'rgba(148, 163, 184, 0.32)'
          }
        : {
            grid: 'rgba(15, 23, 42, 0.08)',
            axis: '#94a3b8',
            muted: '#475569',
            strong: '#0f172a',
            dot: 'rgba(71, 85, 105, 0.48)',
            corridor: 'rgba(13, 148, 136, 0.08)',
            anchor: 'rgba(217, 119, 6, 0.80)',
            edr: '#7c3aed',
            edrSoft: 'rgba(124, 58, 237, 0.58)',
            pacer: 'rgba(2, 132, 199, 0.42)',
            gaugeTrack: 'rgba(15, 23, 42, 0.08)',
            specFillTop: 'rgba(124, 58, 237, 0.22)',
            specFillBot: 'rgba(124, 58, 237, 0.02)',
            sigLine: 'rgba(217, 119, 6, 0.62)',
            accMarker: '#0284c7',
            probeBg: 'rgba(255, 255, 255, 0.96)',
            probeBorder: 'rgba(100, 116, 139, 0.32)'
          },
    [isDarkMode]
  );

  const accent = isDarkMode
    ? STATE_ACCENT_DARK[evalState.opState]
    : STATE_ACCENT_LIGHT[evalState.opState];

  // Shared snapshot ref for 60 fps canvas draw callbacks (never restarts rAF)
  const drawRef = useRef({
    model: visualModel,
    spectrum: amSpectrum,
    evalState,
    provenance,
    uiPrefs,
    baselineMv: activeBaselineMv,
    accent,
    pal,
    isDarkMode,
    isIntuitive,
    lensCopy,
    frozen: Boolean(frozenMetrics)
  });
  drawRef.current = {
    model: visualModel,
    spectrum: amSpectrum,
    evalState,
    provenance,
    uiPrefs,
    baselineMv: activeBaselineMv,
    accent,
    pal,
    isDarkMode,
    isIntuitive,
    lensCopy,
    frozen: Boolean(frozenMetrics)
  };

  // =========================================================================
  // 60 FPS SUPERFLUID CARRIER ENVELOPE & EDR CANVAS
  // =========================================================================
  const handleDrawEnvelope = useCallback(
    ({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
      const {
        model,
        evalState: ev,
        provenance: prov,
        uiPrefs: prefs,
        baselineMv: refMv,
        accent: lineAccent,
        pal: p,
        isDarkMode: dark,
        isIntuitive: intuitive,
        lensCopy: copy,
        frozen
      } = drawRef.current;

      ctx.clearRect(0, 0, width, height);

      const gaugeW = width >= 460 ? 112 : 0;
      const padL = 42;
      const padR = 12 + gaugeW;
      const padT = 22;
      const padB = 22;
      const plotW = Math.max(48, width - padL - padR);
      const plotH = Math.max(48, height - padT - padB);

      // Horizontal & vertical subtle gridlines
      ctx.strokeStyle = p.grid;
      ctx.lineWidth = 1;
      for (let i = 0; i <= 2; i++) {
        const y = padT + (plotH * i) / 2;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
      }
      for (let s = 0; s <= CARRIER_WINDOW_SEC; s += 15) {
        const x = padL + plotW - (s / CARRIER_WINDOW_SEC) * plotW;
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();
      }

      // Header plot title
      ctx.fillStyle = p.muted;
      ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(copy.plotTitle, padL + 2, padT - 7);

      // Warmup / waiting empty state
      if (model.count < 4) {
        ctx.fillStyle = p.muted;
        ctx.font = '11px JetBrains Mono, ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          intuitive
            ? `Listening for your heartbeat strength (${model.count}/${CARRIER_MIN_ENVELOPE_BEATS} beats)...`
            : `Accumulating PR-baseline R-peak envelope (${model.count}/${CARRIER_MIN_ENVELOPE_BEATS} clean beats)...`,
          padL + plotW / 2,
          padT + plotH / 2 + 4
        );
        ctx.textAlign = 'left';
        return;
      }

      // Freeze-aware 60 fps conveyor wall clock
      const wallNow = frozen
        ? (frozenWallMsRef.current ?? (frozenWallMsRef.current = performance.now()))
        : performance.now();
      if (!frozen) frozenWallMsRef.current = null;

      // Sample linked central Breath Pacer at ~30 Hz for smooth visual overlay
      const linkedPacer = !frozen ? readLinkedPacer() : null;
      const pBuf = pacerBufRef.current;
      if (linkedPacer) {
        const lastP = pBuf.length > 0 ? pBuf[pBuf.length - 1] : null;
        if (!lastP || wallNow - lastP.t >= 32) {
          pBuf.push({ t: wallNow, v: linkedPacer.volume });
          const cutoff = wallNow - (CARRIER_WINDOW_SEC + 2) * 1000;
          while (pBuf.length > 0 && pBuf[0].t < cutoff) pBuf.shift();
        }
      } else if (!frozen && pBuf.length > 0 && wallNow - pBuf[pBuf.length - 1].t > 5000) {
        pacerBufRef.current = [];
      }

      // Continuous beat conveyor: glides smoothly between beats without artificial tip prediction
      const anchorMs = anchorWallMsRef.current || wallNow;
      const rawLagSec = model.hasRealTimes ? Math.max(0, (wallNow - anchorMs) / 1000) : 0;
      const beatLagSec = Math.min(CARRIER_WINDOW_SEC - 2, rawLagSec);

      const curSeq = packetSeqRef.current;
      let advanceSec = 0;
      if (!frozen && curSeq !== lastConsumedSeqRef.current) {
        advanceSec = Math.max(0, Math.min(CARRIER_WINDOW_SEC * 0.5, pendingBeatShiftSecRef.current));
        pendingBeatShiftSecRef.current = 0;
        lastConsumedSeqRef.current = curSeq;
      }

      const fluid = envFluidRef.current;
      fluid.step(
        ageFromLatestBeat => sampleEnvelopeAtAge(model, ageFromLatestBeat),
        frozen ? 0 : dt,
        advanceSec,
        curSeq
      );

      // Breathing Y bounds (expands quickly, settles gently so peaks never clip or snap)
      const meanMv = model.meanMv;
      let targetMin = Math.min(model.minMv, meanMv * 0.86);
      let targetMax = Math.max(model.maxMv, meanMv * 1.14);
      if (refMv !== null && refMv > 0) {
        targetMin = Math.min(targetMin, refMv * 0.96);
        targetMax = Math.max(targetMax, refMv * 1.04);
      }
      targetMin = Math.max(0, targetMin * 0.96);
      targetMax = Math.max(targetMin + 0.12, targetMax * 1.04);

      const prevBounds = yBoundsGlideRef.current;
      let minV = targetMin;
      let maxV = targetMax;
      if (prevBounds) {
        minV = glide(
          prevBounds.min,
          targetMin,
          targetMin < prevBounds.min ? 5.5 : 1.4,
          frozen ? 0 : dt
        );
        maxV = glide(
          prevBounds.max,
          targetMax,
          targetMax > prevBounds.max ? 5.5 : 1.4,
          frozen ? 0 : dt
        );
      }
      yBoundsGlideRef.current = { min: minV, max: maxV };

      const spanV = Math.max(0.1, maxV - minV);
      const xOfAge = (ageSec: number) => padL + plotW - (ageSec / CARRIER_WINDOW_SEC) * plotW;
      const mapY = (v: number) => padT + plotH - ((v - minV) / spanV) * plotH;

      // Optional +-10% stability corridor
      if (prefs.showCorridor) {
        const yTop = mapY(meanMv * 1.1);
        const yBot = mapY(meanMv * 0.9);
        ctx.fillStyle = p.corridor;
        ctx.fillRect(padL, yTop, plotW, Math.max(2, yBot - yTop));
      }

      // Optional saved baseline anchor line
      if (refMv !== null && refMv > 0) {
        const yRef = mapY(refMv);
        if (yRef >= padT && yRef <= padT + plotH) {
          ctx.save();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = p.anchor;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(padL, yRef);
          ctx.lineTo(padL + plotW, yRef);
          ctx.stroke();
          ctx.fillStyle = p.anchor;
          ctx.font = '9px JetBrains Mono, ui-monospace, monospace';
          ctx.textAlign = 'left';
          ctx.fillText(`Anchor ${refMv.toFixed(2)} mV`, padL + 4, Math.max(padT + 10, yRef - 4));
          ctx.restore();
        }
      }

      // Optional linked central Breath Pacer overlay (never a duplicate pacer)
      if (pBuf.length >= 2) {
        const pXs = pacerXsRef.current;
        const pYs = pacerYsRef.current;
        const maxPts = Math.min(pacerXsRef.current.length, pBuf.length);
        const stride = Math.max(1, Math.floor(pBuf.length / maxPts));
        const pAmp = Math.max(meanMv * 0.08, (maxV - minV) * 0.24);
        let pCnt = 0;
        for (let i = 0; i < pBuf.length && pCnt < pXs.length; i += stride) {
          const age = (wallNow - pBuf[i].t) / 1000;
          if (age < 0 || age > CARRIER_WINDOW_SEC) continue;
          pXs[pCnt] = xOfAge(age);
          pYs[pCnt] = mapY(meanMv + (pBuf[i].v * 2 - 1) * pAmp);
          pCnt++;
        }
        if (pCnt >= 2) {
          ctx.save();
          ctx.strokeStyle = p.pacer;
          ctx.setLineDash([3, 3]);
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          traceMonotoneSpline(ctx, pXs, pYs, pCnt);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Optional EDR OLS fitted breath wave (cached outside loop; rendered smoothly at 60 fps)
      if (prefs.showEdr && model.edrFit && ev.edrBpm > 0) {
        const fit = model.edrFit;
        const eXs = edrXsRef.current;
        const eYs = edrYsRef.current;
        const steps = 110;
        const maxVisSpan = Math.min(CARRIER_WINDOW_SEC - beatLagSec, model.spanSec);
        if (maxVisSpan > 2) {
          let eCnt = 0;
          for (let k = 0; k <= steps; k++) {
            const ageFromBeat = maxVisSpan * (1 - k / steps);
            const wallAge = beatLagSec + ageFromBeat;
            if (wallAge > CARRIER_WINDOW_SEC + 1e-4) continue;
            const tMs = model.latestTimeMs - ageFromBeat * 1000;
            eXs[eCnt] = xOfAge(wallAge);
            eYs[eCnt] = mapY(fit.evalAt(tMs));
            eCnt++;
          }
          if (eCnt >= 2) {
            ctx.save();
            ctx.strokeStyle = p.edrSoft;
            ctx.lineWidth = 2.4;
            ctx.lineJoin = 'round';
            ctx.beginPath();
            traceMonotoneSpline(ctx, eXs, eYs, eCnt);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // Raw measured beat markers at exact beat timestamps
      ctx.fillStyle = p.dot;
      for (let i = 0; i < model.count; i++) {
        const wallAge = beatLagSec - model.timesSecRel[i];
        if (wallAge < 0 || wallAge > CARRIER_WINDOW_SEC) continue;
        ctx.beginPath();
        ctx.arc(xOfAge(wallAge), mapY(model.rawAmps[i]), 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // 60 fps superfluid monotone cubic spline for carrier envelope
      if (fluid.ready) {
        const xs = envXsRef.current;
        const ys = envYsRef.current;
        let cnt = 0;
        for (let k = fluid.validStart; k < ENV_COLS; k++) {
          const wallAge = beatLagSec + fluid.ageOf(k);
          if (wallAge > CARRIER_WINDOW_SEC + 1e-4) continue;
          xs[cnt] = xOfAge(wallAge);
          ys[cnt] = mapY(fluid.values[k]);
          cnt++;
        }

        if (cnt >= 2) {
          const cohGlow = ev.edrReady ? Math.max(0, Math.min(1, ev.rsaCoupling)) : 0;

          // Soft under-curve gradient fill
          ctx.save();
          const fillGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
          fillGrad.addColorStop(
            0,
            ev.opState === 'SQI_GATED' || ev.opState === 'STALE'
              ? dark
                ? 'rgba(245, 158, 11, 0.14)'
                : 'rgba(217, 119, 6, 0.10)'
              : dark
                ? 'rgba(45, 212, 191, 0.16)'
                : 'rgba(13, 148, 136, 0.12)'
          );
          fillGrad.addColorStop(1, 'rgba(45, 212, 191, 0.0)');
          ctx.fillStyle = fillGrad;
          ctx.beginPath();
          ctx.moveTo(xs[0], padT + plotH);
          traceMonotoneSpline(ctx, xs, ys, cnt, true);
          ctx.lineTo(xs[cnt - 1], padT + plotH);
          ctx.closePath();
          ctx.fill();
          ctx.restore();

          // Subtle harmonic bloom when locked & cardiorespiratory coupling rises
          if (ev.isLocked && cohGlow > 0.25 && !prov.isSqiGated) {
            ctx.save();
            ctx.strokeStyle = lineAccent;
            ctx.shadowColor = lineAccent;
            ctx.shadowBlur = 6 + 10 * cohGlow;
            ctx.globalAlpha = 0.22 + 0.18 * cohGlow;
            ctx.lineWidth = 4.2;
            ctx.beginPath();
            traceMonotoneSpline(ctx, xs, ys, cnt);
            ctx.stroke();
            ctx.restore();
          }

          // Primary crisp envelope spline
          ctx.save();
          ctx.strokeStyle = lineAccent;
          ctx.lineWidth = 2.1;
          ctx.lineJoin = 'round';
          ctx.beginPath();
          traceMonotoneSpline(ctx, xs, ys, cnt);
          ctx.stroke();
          ctx.restore();

          // Leading live beat cursor with calm breathing halo
          const tipX = xs[cnt - 1];
          const tipY = ys[cnt - 1];
          const livePulse = !frozen && !prov.isStale && !prov.isSqiGated;
          if (livePulse) {
            ctx.save();
            ctx.fillStyle = lineAccent;
            ctx.globalAlpha = 0.2 + 0.12 * Math.sin(elapsed * 3.6);
            ctx.beginPath();
            ctx.arc(tipX, tipY, 6 + 1.5 * Math.sin(elapsed * 3.6), 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
          ctx.fillStyle = lineAccent;
          ctx.globalAlpha = prov.isStale ? 0.45 : 1;
          ctx.beginPath();
          ctx.arc(tipX, tipY, 3.1, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }

      // Y-axis numeric bounds
      ctx.fillStyle = p.muted;
      ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(maxV.toFixed(2), padL - 6, padT + 8);
      ctx.fillText(meanMv.toFixed(2), padL - 6, padT + plotH / 2 + 3);
      ctx.fillText(minV.toFixed(2), padL - 6, padT + plotH);

      // Top-right EDR badge, only when it clears the plot title (the breath card shows the same number)
      const edrBadge = intuitive ? `breath ${ev.edrBpm.toFixed(1)}/min` : `EDR ${ev.edrBpm.toFixed(1)} br/min`;
      if (
        prefs.showEdr &&
        ev.edrReady &&
        ctx.measureText(copy.plotTitle).width + ctx.measureText(edrBadge).width + 12 <= plotW
      ) {
        ctx.fillStyle = p.edr;
        ctx.textAlign = 'right';
        ctx.fillText(edrBadge, padL + plotW, padT - 7);
      }

      // Bottom time axis ticks
      ctx.fillStyle = p.muted;
      ctx.font = '9.5px JetBrains Mono, ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`-${CARRIER_WINDOW_SEC}s`, padL, height - 6);
      ctx.textAlign = 'center';
      ctx.fillText(`-${Math.round(CARRIER_WINDOW_SEC / 2)}s`, padL + plotW / 2, height - 6);
      ctx.textAlign = 'right';
      ctx.fillText(frozen ? 'frozen' : 'now', padL + plotW, height - 6);
      ctx.textAlign = 'left';

      // Right-hand glided Modulation Depth bar & RSA Coherence semicircle (wide viewports only)
      if (gaugeW > 0) {
        const targetMod = ev.envelopeReady ? ev.modIndex : 0;
        const targetCoh = ev.edrReady ? ev.rsaCoupling : 0;
        const gMod = (modGlideRef.current = glide(modGlideRef.current, targetMod, 4.5, frozen ? 0 : dt));
        const gCoh = (cohGlideRef.current = glide(cohGlideRef.current, targetCoh, 4.5, frozen ? 0 : dt));

        const gx = width - gaugeW + 10;
        const gw = 16;
        const gTop = padT;
        const gH = plotH;

        ctx.fillStyle = p.gaugeTrack;
        ctx.fillRect(gx, gTop, gw, gH);

        const mNorm = Math.min(1, Math.max(0, gMod / 0.3));
        ctx.fillStyle = p.edrSoft;
        ctx.fillRect(gx, gTop + gH * (1 - mNorm), gw, gH * mNorm);

        ctx.fillStyle = p.muted;
        ctx.font = '9px JetBrains Mono, ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(intuitive ? 'swell' : 'm', gx + gw / 2, height - 6);

        ctx.fillStyle = p.strong;
        ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          ev.envelopeReady ? (intuitive ? `${Math.round(gMod * 100)}%` : gMod.toFixed(2)) : '--',
          gx + gw / 2,
          padT - 7
        );

        // RSA Coherence semicircle
        const cx = gx + gw + 46;
        const cy = gTop + gH - 22;
        const r = 18;
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.strokeStyle = p.gaugeTrack;
        ctx.beginPath();
        ctx.arc(cx, cy, r, Math.PI, 2 * Math.PI);
        ctx.stroke();

        if (gCoh > 0.01) {
          ctx.strokeStyle = dark ? '#2dd4bf' : '#0d9488';
          ctx.beginPath();
          ctx.arc(cx, cy, r, Math.PI, Math.PI + Math.PI * Math.min(1, gCoh));
          ctx.stroke();
        }
        ctx.lineCap = 'butt';

        ctx.fillStyle = p.strong;
        ctx.font = '600 11px JetBrains Mono, ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(ev.edrReady ? `${Math.round(gCoh * 100)}%` : '--', cx, cy - 4);
        ctx.fillStyle = p.muted;
        ctx.font = '9px JetBrains Mono, ui-monospace, monospace';
        ctx.fillText(intuitive ? 'in sync' : 'RSA coh', cx, cy + 12);
        ctx.textAlign = 'left';
      }

      // Interactive hover crosshair probe
      const hx = envHoverRef.current;
      if (hx !== null && hx >= 0 && hx <= 1 && fluid.ready) {
        const px = padL + hx * plotW;
        const wallAge = (1 - hx) * CARRIER_WINDOW_SEC;
        const beatAge = wallAge - beatLagSec;
        const val = beatAge >= 0 ? fluid.sampleAtAge(beatAge) : null;
        if (val !== null) {
          const py = mapY(val);
          ctx.save();
          ctx.strokeStyle = p.axis;
          ctx.setLineDash([2, 2]);
          ctx.beginPath();
          ctx.moveTo(px, padT);
          ctx.lineTo(px, padT + plotH);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = lineAccent;
          ctx.beginPath();
          ctx.arc(px, py, 3.5, 0, Math.PI * 2);
          ctx.fill();

          const deltaStr =
            refMv !== null && refMv > 0
              ? ` (${val - refMv >= 0 ? '+' : ''}${(val - refMv).toFixed(2)})`
              : '';
          const label = `-${wallAge.toFixed(1)}s · ${val.toFixed(2)} mV${deltaStr}`;
          ctx.font = '10px JetBrains Mono, ui-monospace, monospace';
          const tw = ctx.measureText(label).width + 12;
          const bx = Math.min(padL + plotW - tw - 2, Math.max(padL + 2, px + 8));
          const by = padT + 4;
          ctx.fillStyle = p.probeBg;
          ctx.strokeStyle = p.probeBorder;
          ctx.fillRect(bx, by, tw, 18);
          ctx.strokeRect(bx, by, tw, 18);
          ctx.fillStyle = p.strong;
          ctx.textAlign = 'left';
          ctx.fillText(label, bx + 6, by + 12);
          ctx.restore();
        }
      }
    },
    [readLinkedPacer]
  );

  // =========================================================================
  // 60 FPS SUPERFLUID AM LOMB-SCARGLE SPECTRUM CANVAS (LAB INSPECTOR)
  // =========================================================================
  const handleDrawSpectrum = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      const {
        spectrum: spec,
        evalState: ev,
        pal: p,
        isDarkMode: dark,
        isIntuitive: intuitive,
        frozen
      } = drawRef.current;

      ctx.clearRect(0, 0, width, height);

      const padL = 36;
      const padR = 12;
      const padT = 18;
      const padB = 20;
      const w = Math.max(48, width - padL - padR);
      const h = Math.max(40, height - padT - padB);

      const fMin = CARRIER_SPECTRUM_MIN_HZ;
      const fMax = CARRIER_SPECTRUM_MAX_HZ;
      const xOfF = (f: number) => padL + ((f - fMin) / (fMax - fMin)) * w;

      // Subtle respiratory band ticks (6, 12, 18, 24 br/min = 0.1, 0.2, 0.3, 0.4 Hz)
      ctx.strokeStyle = p.grid;
      ctx.lineWidth = 1;
      [0.1, 0.2, 0.3, 0.4].forEach(f => {
        const x = xOfF(f);
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + h);
        ctx.stroke();
        ctx.fillStyle = p.muted;
        ctx.font = '9.5px JetBrains Mono, ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(intuitive ? `${Math.round(f * 60)}/m` : `${f.toFixed(1)} Hz`, x, height - 5);
      });

      if (!spec.ready) {
        ctx.fillStyle = p.muted;
        ctx.font = '10.5px JetBrains Mono, ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          intuitive
            ? 'Collecting steady beats to map your breathing spectrum...'
            : 'Requires >= 12 clean beats over >= 8 s for Lomb-Scargle AM spectrum...',
          padL + w / 2,
          padT + h / 2 + 3
        );
        ctx.textAlign = 'left';
        return;
      }

      const sf = specFluidRef.current;
      if (frozen) {
        if (!sf.ready) sf.snap(spec.freqs, spec.power);
      } else {
        sf.step(spec.freqs, spec.power, dt);
      }
      if (!sf.ready) return;

      const maxObserved = Math.max(0.45, spec.sigThreshold * 1.25, sf.maxIn(fMin, fMax) * 1.15);
      const ceil = Math.min(1.05, sf.stepCeiling(maxObserved, frozen ? 0 : dt));
      const yOf = (val: number) => padT + h - (Math.max(0, Math.min(ceil, val)) / ceil) * h;

      // Significance gate line (Scargle z >= 3.5 & R^2 >= 0.22)
      const ySig = yOf(spec.sigThreshold);
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = p.sigLine;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(padL, ySig);
      ctx.lineTo(padL + w, ySig);
      ctx.stroke();
      ctx.fillStyle = p.sigLine;
      ctx.font = '9px JetBrains Mono, ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(
        intuitive ? 'clear breath threshold' : `Scargle gate R²=${spec.sigThreshold.toFixed(2)}`,
        padL + 4,
        Math.max(padT + 10, ySig - 3)
      );
      ctx.restore();

      // Build spline points
      const n = sf.values.length;
      if (specXsRef.current.length < n) {
        specXsRef.current = new Float32Array(n);
        specYsRef.current = new Float32Array(n);
      }
      const xs = specXsRef.current;
      const ys = specYsRef.current;
      for (let i = 0; i < n; i++) {
        xs[i] = xOfF(sf.freqs[i]);
        ys[i] = yOf(sf.values[i]);
      }

      // Area fill + monotone spline stroke
      const grad = ctx.createLinearGradient(0, padT, 0, padT + h);
      grad.addColorStop(0, p.specFillTop);
      grad.addColorStop(1, p.specFillBot);
      ctx.beginPath();
      ctx.moveTo(xs[0], padT + h);
      traceMonotoneSpline(ctx, xs, ys, n, true);
      ctx.lineTo(xs[n - 1], padT + h);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.strokeStyle = p.edr;
      ctx.lineWidth = 2;
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, ys, n);
      ctx.stroke();

      // Optional chest ACC respiratory rate marker (when Polar H10 ACC active)
      if (ev.chestRespValidBpm !== null) {
        const accHz = ev.chestRespValidBpm / 60;
        if (accHz >= fMin && accHz <= fMax) {
          const ax = xOfF(accHz);
          ctx.save();
          ctx.setLineDash([2, 3]);
          ctx.strokeStyle = p.accMarker;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(ax, padT);
          ctx.lineTo(ax, padT + h);
          ctx.stroke();
          ctx.fillStyle = p.accMarker;
          ctx.font = '9px JetBrains Mono, ui-monospace, monospace';
          ctx.textAlign = ax > padL + w * 0.72 ? 'right' : 'left';
          ctx.fillText(
            `ACC ${ev.chestRespValidBpm.toFixed(1)}/m`,
            ax > padL + w * 0.72 ? ax - 4 : ax + 4,
            padT + 10
          );
          ctx.restore();
        }
      }

      // Smoothly glided dominant EDR peak pin
      if (spec.peakHz >= fMin && spec.peakHz <= fMax) {
        const targetPeak = ev.edrReady ? ev.edrBpm / 60 : spec.peakHz;
        const gPeak =
          peakHzGlideRef.current > 0
            ? (peakHzGlideRef.current = glide(peakHzGlideRef.current, targetPeak, 5, frozen ? 0 : dt))
            : (peakHzGlideRef.current = targetPeak);
        const px = xOfF(gPeak);
        const py = yOf(sf.sampleAt(gPeak));
        ctx.fillStyle = spec.isSignificant ? (dark ? '#2dd4bf' : '#0d9488') : p.edr;
        ctx.beginPath();
        ctx.arc(px, py, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }

      // Y-axis ticks
      ctx.fillStyle = p.muted;
      ctx.font = '9px JetBrains Mono, ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(ceil * 100)}%`, padL - 5, padT + 8);
      ctx.fillText('0%', padL - 5, padT + h);

      // Interactive hover probe
      const hx = specHoverRef.current;
      if (hx !== null && hx >= 0 && hx <= 1) {
        const freq = fMin + hx * (fMax - fMin);
        const pwr = sf.sampleAt(freq);
        const px = padL + hx * w;
        const py = yOf(pwr);
        ctx.save();
        ctx.strokeStyle = p.axis;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(px, padT);
        ctx.lineTo(px, padT + h);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = p.edr;
        ctx.beginPath();
        ctx.arc(px, py, 3.2, 0, Math.PI * 2);
        ctx.fill();

        const label = `${(freq * 60).toFixed(1)}/m (${freq.toFixed(3)} Hz) · R² ${(pwr * 100).toFixed(0)}%`;
        ctx.font = '9.5px JetBrains Mono, ui-monospace, monospace';
        const tw = ctx.measureText(label).width + 12;
        const bx = Math.min(padL + w - tw - 2, Math.max(padL + 2, px + 8));
        const by = padT + 2;
        ctx.fillStyle = p.probeBg;
        ctx.strokeStyle = p.probeBorder;
        ctx.fillRect(bx, by, tw, 17);
        ctx.strokeRect(bx, by, tw, 17);
        ctx.fillStyle = p.strong;
        ctx.textAlign = 'left';
        ctx.fillText(label, bx + 6, by + 11.5);
        ctx.restore();
      }
    },
    []
  );

  // Hover pointer handlers
  const handleEnvPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const gaugeW = rect.width >= 460 ? 112 : 0;
    const padL = 42;
    const padR = 12 + gaugeW;
    const plotW = rect.width - padL - padR;
    if (plotW <= 0) return;
    const rel = (e.clientX - rect.left - padL) / plotW;
    envHoverRef.current = rel >= 0 && rel <= 1 ? rel : null;
  };

  const handleSpecPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const padL = 36;
    const padR = 12;
    const plotW = rect.width - padL - padR;
    if (plotW <= 0) return;
    const rel = (e.clientX - rect.left - padL) / plotW;
    specHoverRef.current = rel >= 0 && rel <= 1 ? rel : null;
  };

  // Dual-lens coaching cue & provenance badges
  const stateLabel = lensCopy.labels[evalState.opState];
  const ecgProvenance: MetricProvenance = provenance.ecgProvenance;
  const couplingProvenance: MetricProvenance = ecgProvenance;

  let coachingCue: string;
  if (evalState.opState === 'DISCONNECTED') {
    coachingCue = isIntuitive
      ? 'Connect a Polar H10 chest strap (or start Demo Mode) to watch how your breathing gently shapes each heartbeat.'
      : 'Sensor standby. Connect a Polar H10 in 130 Hz PMD ECG mode (or launch Demo Mode) to measure the R-peak carrier envelope and EDR.';
  } else if (evalState.opState === 'NO_ECG') {
    coachingCue = isIntuitive
      ? 'Your current strap only sends beat timing, not the raw electrical waveform needed to measure heartbeat height or ECG breathing.'
      : 'Connected BLE HRS strap streams RR intervals only. Raw 130 Hz Polar H10 PMD ECG is required for R-peak amplitude envelope and EDR.';
  } else if (evalState.opState === 'STALE') {
    coachingCue = isIntuitive
      ? 'Heartbeat signal paused for several seconds. Check strap contact or Bluetooth connection.'
      : '130 Hz ECG beat stream stalled (>8 s without a fresh R-peak). Lock streaks and persistence paused until fresh beats resume.';
  } else if (evalState.opState === 'SQI_GATED') {
    coachingCue = isIntuitive
      ? 'Too much motion or strap noise right now. Keep your chest still and moisten the strap pads until the signal clears.'
      : `SQI gate active (${provenance.artifactPct > 0 ? `${provenance.artifactPct}% artifacts` : 'epoch rejected'}). Carrier lock streaks and hardware baseline writes paused.`;
  } else if (evalState.opState === 'WARMUP_ENVELOPE') {
    coachingCue = isIntuitive
      ? `Sit still while the first ${CARRIER_MIN_ENVELOPE_BEATS} clean heartbeats settle (${evalState.cleanBeatCount}/${CARRIER_MIN_ENVELOPE_BEATS}).`
      : `Acquiring ${CARRIER_MIN_ENVELOPE_BEATS} clean PR-baseline beats (${evalState.cleanBeatCount}/${CARRIER_MIN_ENVELOPE_BEATS}) before scoring envelope amplitude and contact jitter.`;
  } else if (evalState.opState === 'WARMUP_EDR') {
    coachingCue = isIntuitive
      ? `Heartbeat strength is live. Keep breathing smoothly (${evalState.cleanBeatCount}/${CARRIER_MIN_EDR_BEATS} beats, ${Math.min(CARRIER_MIN_EDR_SPAN_SEC, Math.floor(evalState.spanSec))}/${CARRIER_MIN_EDR_SPAN_SEC} s) for your breath wave to appear.`
      : `Envelope active (${evalState.settledAmpMv.toFixed(2)} mV); accumulating ${CARRIER_MIN_EDR_BEATS} beats over ${CARRIER_MIN_EDR_SPAN_SEC} s for Lomb-Scargle EDR and Welch RSA coherence.`;
  } else if (evalState.deltaMv !== null && Math.abs(evalState.deltaMv) > 0.15) {
    coachingCue = isIntuitive
      ? `Your heartbeat strength shifted ${evalState.deltaMv > 0 ? 'up' : 'down'} from your saved normal. Check posture or strap position.`
      : `Settled R amplitude ${evalState.deltaMv >= 0 ? '+' : ''}${evalState.deltaMv.toFixed(2)} mV vs ${activeBaselineMv!.toFixed(2)} mV anchor: posture shift or electrode impedance drift.`;
  } else if (evalState.opState === 'LOCKED') {
    coachingCue = isIntuitive
      ? evalState.edrReady
        ? `Clean steady contact. Your breathing rides smoothly at about ${evalState.edrBpm.toFixed(1)} breaths per minute.`
        : 'Clean, steady strap contact. Breathe slowly and smoothly to bring out the breath swell.'
      : `Residual jitter ${evalState.jitterPct.toFixed(1)}% (<6% lock), EDR ${evalState.edrReady ? `${evalState.edrBpm.toFixed(1)} br/min` : 'unresolved'}, AM depth m=${evalState.modIndex.toFixed(2)}.`;
  } else {
    coachingCue = isIntuitive
      ? 'The signal is a bit shaky. Moisten the strap contacts and keep your shoulders relaxed.'
      : `Residual jitter ${evalState.jitterPct.toFixed(1)}% exceeds 6% lock ceiling: moisten strap electrodes and minimize thoracic EMG.${evalState.ectopicCount > 0 ? ` ${evalState.ectopicCount} ectopic beats excluded.` : ''}`;
  }

  const activeAudioCount = (audioPrefs.carrierTone ? 1 : 0) + (audioPrefs.lockChime ? 1 : 0);
  const audioBtnLabel =
    activeAudioCount === 0
      ? 'Audio: Silent'
      : activeAudioCount === 1
        ? audioPrefs.carrierTone
          ? 'Audio: Tone'
          : 'Audio: Chime'
        : 'Audio: 2 on';

  const provenanceBadgeText =
    provenance.sourceMode === 'LIVE_PMD_ECG'
      ? 'Polar H10 PMD · 130 Hz Raw ECG'
      : provenance.sourceMode === 'DEMO_SIMULATOR'
        ? 'Demo Simulator · 130 Hz Synthetic ECG (MODEL)'
        : provenance.sourceMode === 'UNVERIFIED_ECG_STREAM'
          ? '130 Hz ECG Stream · Hardware Unverified (MODEL)'
          : provenance.sourceMode === 'RR_ONLY_UNSUPPORTED'
            ? 'BLE HRS RR-Only · No Raw ECG Waveform'
            : 'Sensor Standby';

  const subtleCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const headingCls = isDarkMode ? 'text-slate-200' : 'text-slate-800';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Breath Envelope', empirical: 'ECG Envelope Carrier Wave' }}
      subtitle={isIntuitive ? 'How your breathing gently shapes each heartbeat.' : `R-Peak AM Envelope · EDR · ${stateLabel}${frozenMetrics ? ' · Frozen' : ''}`}
      icon={<Waves className="w-4 h-4 text-teal-700 dark:text-teal-400" />}
      headerContent={
        <HeaderStatusReadout
          label={isIntuitive ? 'SIGNAL' : 'CARRIER'}
          value={
            evalState.envelopeReady && !provenance.isStale
              ? evalState.integrity.toFixed(0)
              : '--'
          }
          unit={evalState.envelopeReady && !provenance.isStale ? '%' : undefined}
          accentColor={accent}
        />
      }
      coachingCue={isIntuitive ? undefined : coachingCue}
      coachingPrefix={isIntuitive ? undefined : 'Carrier'}
      coachingAccentColor={accent}
      haloAccentHex={accent}
      audioOverride={{
        active: audioPrefs.carrierTone,
        onToggle: () => updateAudioPrefs({ carrierTone: !audioPrefs.carrierTone }),
        onStop: () => updateAudioPrefs({ carrierTone: false }),
        onPreempt: () => updateAudioPrefs({ carrierTone: false }),
        profileLabel: isIntuitive ? 'Calm Breath Hum' : 'ECG Carrier AM Tone (128 Hz)',
        tuningSummary: evalState.envelopeReady
          ? `Integrity ${evalState.integrity.toFixed(0)}% · ${evalState.edrReady ? `EDR ${evalState.edrBpm.toFixed(1)}/m` : 'EDR settling'}`
          : stateLabel
      }}
      isMinimized={isMinimized}
      isPowered={isPowered}
      onToggleMinimize={onToggleMinimize}
      onTogglePower={onTogglePower}
      onOpenInfo={onOpenInfo}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      isDragOver={isDragOver}
      mode={mode}
      theme={theme}
      isDarkMode={isDarkMode}
    >
      {isIntuitive ? (
        <CarrierIntuitiveBento
          opState={evalState.opState}
          sourceMode={provenance.sourceMode}
          envelopeReady={evalState.envelopeReady}
          edrReady={evalState.edrReady}
          isStale={provenance.isStale}
          isSqiGated={provenance.isSqiGated}
          integrity={evalState.integrity}
          edrBpm={evalState.edrBpm}
          modIndex={evalState.modIndex}
          rsaCoupling={evalState.rsaCoupling}
          streakSec={streakSec}
          cleanBeatCount={evalState.cleanBeatCount}
          minEnvelopeBeats={CARRIER_MIN_ENVELOPE_BEATS}
          minEdrBeats={CARRIER_MIN_EDR_BEATS}
          spanSec={evalState.spanSec}
          minEdrSpanSec={CARRIER_MIN_EDR_SPAN_SEC}
          deltaMv={evalState.deltaMv}
          hasActiveAnchor={activeBaselineMv !== null}
          canAnchor={evalState.envelopeReady && evalState.settledAmpMv > 0}
          showCorridor={uiPrefs.showCorridor}
          showEdr={uiPrefs.showEdr}
          isFrozen={frozenMetrics !== null}
          linkedPacerRunning={linkedPacerRunning}
          linkedRateBpm={bridgeSnap?.isRunning && bridgeSnap.rateBpm ? bridgeSnap.rateBpm : null}
          canStartCentralPacer={canStartCentralPacer}
          showAudioDrawer={showAudioDrawer}
          carrierToneOn={audioPrefs.carrierTone}
          lockChimeOn={audioPrefs.lockChime}
          noticeText={notice ? `${notice.title}: ${notice.detail}` : null}
          onToggleCentralPacer={handleToggleCentralPacer}
          onToggleCorridor={() => setUiPrefs(p => ({ ...p, showCorridor: !p.showCorridor }))}
          onToggleEdr={() => setUiPrefs(p => ({ ...p, showEdr: !p.showEdr }))}
          onToggleAnchor={handleToggleAnchor}
          onClearAnchor={() => {
            if (activeBaselineMv !== null) handleToggleAnchor();
          }}
          onToggleFreeze={toggleFreeze}
          onToggleAudioDrawer={() => setShowAudioDrawer(v => !v)}
          onToggleCarrierTone={() => updateAudioPrefs({ carrierTone: !audioPrefs.carrierTone })}
          onToggleLockChime={() => updateAudioPrefs({ lockChime: !audioPrefs.lockChime })}
          onSilenceAllAudio={silenceAllAudio}
          onDismissNotice={() => setNotice(null)}
          onDrawEnvelope={handleDrawEnvelope}
          onEnvPointerMove={handleEnvPointer}
          onEnvPointerLeave={() => {
            envHoverRef.current = null;
          }}
          onOpenPulse={onOpenPulse}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
        />
      ) : (
        <CarrierEmpiricalBento>
          <div className="flex flex-col gap-3.5 min-w-0">
        {/* Strict Provenance Notice: Demo Simulator */}
        {provenance.sourceMode === 'DEMO_SIMULATOR' && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] leading-snug ${
              isDarkMode
                ? 'border-violet-500/40 bg-violet-950/25 text-violet-200'
                : 'border-violet-300 bg-violet-50 text-violet-900'
            }`}
          >
            <span className="font-medium break-words">
              {isIntuitive
                ? 'Demo Mode active — previewing simulated heartbeat strength and breath waves. Anchors and bests stay temporary until a Polar H10 strap connects.'
                : 'Demo Simulator (130 Hz synthetic ECG model) — all readouts tagged MODEL; hardware anchor and personal best persistence remain disabled.'}
            </span>
            <span className="font-mono text-[10px] shrink-0 uppercase tracking-wider">
              MODEL PREVIEW
            </span>
          </div>
        )}

        {/* SQI Quality Gate Notice (>20% artifacts or epochRejected) */}
        {provenance.canMeasureEcg && provenance.isSqiGated && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] leading-snug ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span className="font-medium break-words">
                {isIntuitive
                  ? 'Signal noise detected — adjust your chest strap and stay still briefly. Streaks and saved anchors are paused until beats settle.'
                  : 'SQI quality gate active (>20% beat artifacts or epoch rejection) — carrier lock streaks, baseline anchoring, and PR persistence paused until clean beats return.'}
              </span>
            </div>
            <span className="font-mono text-[10px] shrink-0">
              {provenance.artifactPct > 0 ? `${provenance.artifactPct}% artifacts` : 'Epoch gated'}
            </span>
          </div>
        )}

        {/* Transient status / mute / anchor feedback notice */}
        {notice && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] leading-snug ${
              notice.tone === 'amber'
                ? isDarkMode
                  ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
                : notice.tone === 'violet'
                  ? isDarkMode
                    ? 'border-violet-500/40 bg-violet-950/25 text-violet-200'
                    : 'border-violet-300 bg-violet-50 text-violet-900'
                  : isDarkMode
                    ? 'border-teal-500/40 bg-teal-950/25 text-teal-200'
                    : 'border-teal-300 bg-teal-50 text-teal-900'
            }`}
          >
            <span className="break-words">
              <strong className="font-semibold">{notice.title}:</strong> {notice.detail}
            </span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-[10px] font-mono opacity-75 hover:opacity-100 shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Layer 2 Action Strip */}
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl
                ariaLabel="Carrier instrument view mode"
                value={viewMode}
                onChange={setViewMode}
                accent="emerald"
                isDarkMode={isDarkMode}
                options={[
                  { value: 'FOCUS', label: isIntuitive ? 'Focus View' : 'Focus' },
                  { value: 'LAB', label: isIntuitive ? 'Full Details' : 'Lab Inspector' }
                ]}
              />
              <ActionToggleButton
                active={uiPrefs.showCorridor}
                onClick={() => setUiPrefs(p => ({ ...p, showCorridor: !p.showCorridor }))}
                icon={<Layers className="w-3.5 h-3.5" />}
                label={isIntuitive ? 'Normal Range' : '±10% Band'}
                accent="emerald"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={uiPrefs.showEdr}
                onClick={() => setUiPrefs(p => ({ ...p, showEdr: !p.showEdr }))}
                icon={<Wind className="w-3.5 h-3.5" />}
                label={isIntuitive ? 'Breath Wave' : 'EDR Fit'}
                accent="violet"
                isDarkMode={isDarkMode}
              />
            </>
          }
          right={
            <>
              {(canStartCentralPacer || canStopCentralPacer || onOpenBreathPacer) && (
                <ActionToggleButton
                  active={linkedPacerRunning}
                  onClick={handleToggleCentralPacer}
                  icon={linkedPacerRunning ? <Square className="w-3 h-3" /> : <Wind className="w-3.5 h-3.5" />}
                  label={
                    linkedPacerRunning
                      ? bridgeSnap?.rateBpm
                        ? `Stop Pacer (${bridgeSnap.rateBpm.toFixed(1)}/m)`
                        : 'Stop Pacer'
                      : canStartCentralPacer
                        ? isIntuitive
                          ? 'Guide Breath 6/m'
                          : 'Pace 6.0/m'
                        : 'Breath Studio'
                  }
                  accent="violet"
                  isDarkMode={isDarkMode}
                  title="Links directly to the app's unified Breath Pacer (never spawns a duplicate pacer)"
                />
              )}
              <ActionToggleButton
                active={activeBaselineMv !== null}
                onClick={handleToggleAnchor}
                icon={activeBaselineMv !== null ? <X className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                label={
                  activeBaselineMv !== null
                    ? isIntuitive
                      ? 'Clear Normal'
                      : `Ref ${activeBaselineMv.toFixed(2)} mV`
                    : isIntuitive
                      ? 'Mark Normal'
                      : 'Anchor mV'
                }
                accent="amber"
                isDarkMode={isDarkMode}
                disabled={
                  !provenance.canMeasureEcg ||
                  (activeBaselineMv === null && (!evalState.envelopeReady || evalState.settledAmpMv <= 0))
                }
              />
              <ActionToggleButton
                active={showAudioDrawer || activeAudioCount > 0}
                onClick={() => setShowAudioDrawer(v => !v)}
                icon={activeAudioCount > 0 ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                label={audioBtnLabel}
                accent="emerald"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={Boolean(frozenMetrics)}
                onClick={toggleFreeze}
                icon={frozenMetrics ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                label={frozenMetrics ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
                disabled={!provenance.canMeasureEcg && !frozenMetrics}
              />
            </>
          }
        />

        {/* Opt-In Native Audio Drawer (OFF by default on mount; mute-hygiene synced) */}
        {showAudioDrawer && (
          <div
            className={`rounded-xl border p-3 flex flex-col gap-2.5 text-[11px] ${
              isDarkMode ? 'border-slate-800 bg-slate-900/75' : 'border-slate-200 bg-white'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col min-w-0">
                <span className={`font-semibold ${headingCls}`}>Optional Carrier Audio</span>
                <span className={`text-[10px] leading-snug ${subtleCls}`}>
                  {isMasterMuted
                    ? 'Global app audio is muted. Unmute in the top bar to enable sound.'
                    : 'All sound starts off. Turn on only the feedback layers you want.'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {activeAudioCount > 0 && (
                  <button
                    type="button"
                    onClick={silenceAllAudio}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold ${
                      isDarkMode
                        ? 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                        : 'border-slate-300 bg-slate-50 text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    <VolumeX size={11} /> Silence All
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowAudioDrawer(false)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold ${
                    isDarkMode
                      ? 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                      : 'border-slate-300 bg-slate-50 text-slate-700 hover:border-slate-400'
                  }`}
                >
                  Done
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div
                className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 ${
                  audioPrefs.carrierTone
                    ? isDarkMode
                      ? 'border-teal-500/40 bg-teal-950/20'
                      : 'border-teal-500/40 bg-teal-50/50'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-950/50'
                      : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <label className="flex items-start gap-2 cursor-pointer min-w-0">
                  <input
                    type="checkbox"
                    checked={audioPrefs.carrierTone}
                    onChange={e => updateAudioPrefs({ carrierTone: e.target.checked })}
                    className="mt-0.5 accent-teal-500"
                  />
                  <span className="flex flex-col min-w-0">
                    <span className={`font-semibold ${headingCls}`}>Carrier AM Tone (128 Hz)</span>
                    <span className={`text-[10px] leading-snug ${subtleCls}`}>
                      Smooth grounding drone whose harmonic clarity tracks carrier integrity and breath sync.
                    </span>
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => updateAudioPrefs({ carrierTone: !audioPrefs.carrierTone })}
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-mono shrink-0 ${
                    isDarkMode
                      ? 'border-slate-700 text-slate-300 hover:border-slate-500'
                      : 'border-slate-300 text-slate-700 hover:border-slate-400'
                  }`}
                >
                  <Headphones size={10} /> {audioPrefs.carrierTone ? 'Stop' : 'Start'}
                </button>
              </div>

              <div
                className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 ${
                  audioPrefs.lockChime
                    ? isDarkMode
                      ? 'border-teal-500/40 bg-teal-950/20'
                      : 'border-teal-500/40 bg-teal-50/50'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-950/50'
                      : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <label className="flex items-start gap-2 cursor-pointer min-w-0">
                  <input
                    type="checkbox"
                    checked={audioPrefs.lockChime}
                    onChange={e => updateAudioPrefs({ lockChime: e.target.checked })}
                    className="mt-0.5 accent-teal-500"
                  />
                  <span className="flex flex-col min-w-0">
                    <span className={`font-semibold ${headingCls}`}>Carrier Lock Chime</span>
                    <span className={`text-[10px] leading-snug ${subtleCls}`}>
                      Single soft chord when contact settles below 6% residual jitter.
                    </span>
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    if (audioArbiter.isMuted()) {
                      flashNotice('Master audio muted', 'Unmute global app audio to preview chimes.', 'amber');
                      return;
                    }
                    sensoryCueEngine.playChime('lock', { gainScale: 0.28, force: true });
                  }}
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-mono shrink-0 ${
                    isDarkMode
                      ? 'border-slate-700 text-slate-300 hover:border-slate-500'
                      : 'border-slate-300 text-slate-700 hover:border-slate-400'
                  }`}
                >
                  <Headphones size={10} /> Hear
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Primary Stage: Strict PMD ECG Gate vs 60 fps Superfluid Envelope */}
        {!provenance.canMeasureEcg ? (
          <div
            className={`w-full rounded-xl border px-5 py-9 text-center ${
              isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[10px] font-mono uppercase tracking-wider mb-3 border-slate-700/60 text-slate-400">
              <Radio size={11} />
              <span>{provenanceBadgeText}</span>
            </div>
            <div className={`text-sm font-semibold ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
              {provenance.sourceMode === 'RR_ONLY_UNSUPPORTED'
                ? 'Raw 130 Hz ECG Required (Connected Strap is RR-Only)'
                : 'Raw 130 Hz ECG Required (Polar H10 PMD)'}
            </div>
            <p
              className={`mt-2 text-xs leading-relaxed max-w-lg mx-auto ${
                isDarkMode ? 'text-slate-400' : 'text-slate-600'
              }`}
            >
              {provenance.sourceMode === 'RR_ONLY_UNSUPPORTED'
                ? isIntuitive
                  ? 'Your connected strap is only sending beat timing (standard heart-rate mode). Measuring heartbeat height and ECG breathing requires a Polar H10 streaming raw 130 Hz ECG.'
                  : 'Connected BLE HRS device streams RR intervals only. PR-isoelectric R-peak amplitude, contact jitter, and ECG-Derived Respiration (EDR) require raw 130 Hz Polar H10 PMD ECG waveforms.'
                : isIntuitive
                  ? 'This instrument reads the height of each electrical heartbeat spike to extract breathing and verify strap contact. Connect a Polar H10 chest strap or start Demo Mode to preview.'
                  : 'Connect a Polar H10 in 130 Hz PMD ECG mode (or launch Demo Mode) to stream the R-peak amplitude carrier envelope, contact integrity, and Lomb-Scargle EDR.'}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5 min-w-0">
            {/* Explicit Two-Stage Warmup Progress Strip (zero misleading zeros) */}
            {(evalState.isWarmingEnvelope || evalState.isWarmingEdr) && (
              <div
                className={`rounded-lg border px-3 py-2 flex flex-col gap-1.5 text-[11px] ${
                  isDarkMode
                    ? 'border-slate-800/90 bg-slate-900/55 text-slate-300'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    {evalState.isWarmingEnvelope
                      ? isIntuitive
                        ? `Calibrating heartbeat strength (${evalState.cleanBeatCount}/${CARRIER_MIN_ENVELOPE_BEATS} clean beats)`
                        : `Stage 1/2: PR-baseline R-peak envelope warmup (${evalState.cleanBeatCount}/${CARRIER_MIN_ENVELOPE_BEATS} beats)`
                      : isIntuitive
                        ? `Heartbeat strength ready — listening for your breath wave (${evalState.cleanBeatCount}/${CARRIER_MIN_EDR_BEATS} beats · ${Math.min(CARRIER_MIN_EDR_SPAN_SEC, Math.floor(evalState.spanSec))}/${CARRIER_MIN_EDR_SPAN_SEC} s)`
                        : `Stage 2/2: Lomb-Scargle EDR & Welch RSA coherence warmup (${evalState.cleanBeatCount}/${CARRIER_MIN_EDR_BEATS} beats · ${Math.min(CARRIER_MIN_EDR_SPAN_SEC, Math.floor(evalState.spanSec))}/${CARRIER_MIN_EDR_SPAN_SEC} s)`}
                  </span>
                  <span className="font-mono text-[10px] shrink-0">
                    {Math.round(
                      (evalState.isWarmingEnvelope
                        ? evalState.warmupEnvelopeProgress
                        : evalState.warmupEdrProgress) * 100
                    )}
                    %
                  </span>
                </div>
                <div
                  className={`h-1.5 w-full rounded-full overflow-hidden ${
                    isDarkMode ? 'bg-slate-800' : 'bg-slate-200'
                  }`}
                >
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.round(
                        (evalState.isWarmingEnvelope
                          ? evalState.warmupEnvelopeProgress
                          : evalState.warmupEdrProgress) * 100
                      )}%`,
                      backgroundColor: evalState.isWarmingEnvelope ? '#38bdf8' : '#a78bfa'
                    }}
                  />
                </div>
              </div>
            )}

            {/* 60 fps Hero Envelope Stage */}
            <div
              className={`w-full h-52 sm:h-56 rounded-xl border overflow-hidden relative ${
                isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-white border-slate-200'
              }`}
              onPointerMove={handleEnvPointer}
              onPointerLeave={() => {
                envHoverRef.current = null;
              }}
            >
              <CanvasStage
                mode="continuous"
                maxFps={60}
                onDraw={handleDrawEnvelope}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel={
                  isIntuitive
                    ? 'Smooth 60 fps heartbeat strength envelope with breathing wave'
                    : '60 fps R-peak amplitude modulation envelope with OLS ECG-derived respiration overlay'
                }
              />
            </div>

            {/* Compact Provenance & Linked Pacer Status Strip */}
            <div
              className={`flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono px-1 ${subtleCls}`}
            >
              <span className="inline-flex items-center gap-1.5 break-words">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: accent }}
                  aria-hidden="true"
                />
                <span>{provenanceBadgeText}</span>
              </span>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {linkedPacerRunning && (
                  <span className={isDarkMode ? 'text-sky-400' : 'text-sky-700'}>
                    Pacer: {bridgeSnap?.phaseLabel || pacerState?.phase || 'Active'}
                    {bridgeSnap?.rateBpm ? ` (${bridgeSnap.rateBpm.toFixed(1)}/m)` : ''}
                  </span>
                )}
                {evalState.chestRespValidBpm !== null && (
                  <span className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}>
                    Chest ACC: {evalState.chestRespValidBpm.toFixed(1)}/m
                    {evalState.edrVsAccDeltaBpm !== null
                      ? ` (Δ ${evalState.edrVsAccDeltaBpm >= 0 ? '+' : ''}${evalState.edrVsAccDeltaBpm.toFixed(1)})`
                      : ''}
                  </span>
                )}
                {streakSec > 0 && (
                  <span className={isDarkMode ? 'text-teal-400' : 'text-teal-700'}>
                    Clean lock: {fmtDuration(streakSec)}
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Lab Inspector Complement: 60 fps AM Lomb-Scargle Spectrum + Contact & Hardware Diagnostics */}
        {viewMode === 'LAB' && provenance.canMeasureEcg && (
          <div className="flex flex-col gap-3 min-w-0">
            <div
              className={`rounded-xl border p-3 flex flex-col gap-2 ${
                isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-white border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`text-[11px] font-mono font-semibold ${headingCls}`}>
                  {lensCopy.spectrumTitle}
                </span>
                <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
                  <span className={subtleCls}>
                    {amSpectrum.ready
                      ? `Peak ${amSpectrum.peakBpm.toFixed(1)}/m (${amSpectrum.peakHz.toFixed(3)} Hz) · R² ${(amSpectrum.peakPower * 100).toFixed(0)}%`
                      : 'Awaiting >= 12 clean beats'}
                  </span>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    disabled={visualModel.count < 2}
                    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-mono disabled:opacity-40 ${
                      isDarkMode
                        ? 'border-slate-700 text-slate-300 hover:border-slate-500'
                        : 'border-slate-300 text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    <Download size={10} /> CSV
                  </button>
                </div>
              </div>
              <div
                className="w-full h-36 relative"
                onPointerMove={handleSpecPointer}
                onPointerLeave={() => {
                  specHoverRef.current = null;
                }}
              >
                <CanvasStage
                  mode="continuous"
                  maxFps={60}
                  onDraw={handleDrawSpectrum}
                  isMinimized={isHidden}
                  isPowered={isPowered}
                  ariaLabel="60 fps Lomb-Scargle amplitude modulation spectrum of R-peak envelope"
                />
              </div>
            </div>

            {/* Lab Secondary Metrics & Hardware Personal Bests */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <MetricReadout
                label={isIntuitive ? 'Raw Variation' : 'Envelope CV'}
                value={evalState.envelopeReady ? evalState.cvPct.toFixed(1) : '--'}
                unit={evalState.envelopeReady ? '%' : undefined}
                sublabel={isIntuitive ? 'includes healthy breathing' : 'total R-peak SD / mean'}
                provenance={ecgProvenance}
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label={isIntuitive ? 'Heartbeat Width' : 'QRS Duration'}
                value={evalState.envelopeReady && evalState.qrsMs > 0 ? evalState.qrsMs.toFixed(0) : '--'}
                unit={evalState.envelopeReady && evalState.qrsMs > 0 ? 'ms' : undefined}
                sublabel="symmetric FWHM"
                provenance={ecgProvenance}
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label={isIntuitive ? 'Recovery Interval' : 'QTc (Bazett)'}
                value={evalState.envelopeReady && evalState.qtcMs > 0 ? evalState.qtcMs.toFixed(0) : '--'}
                unit={evalState.envelopeReady && evalState.qtcMs > 0 ? 'ms' : undefined}
                sublabel="tangent T-end"
                provenance={ecgProvenance}
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label={isIntuitive ? 'Best Steady Streak' : 'Clean Lock PR'}
                value={
                  isHardwareLive
                    ? fmtDuration(Math.max(records.bestLockedStreakSec, sessionBestStreakSec))
                    : sessionBestStreakSec > 0
                      ? fmtDuration(sessionBestStreakSec)
                      : '--'
                }
                sublabel={
                  isHardwareLive
                    ? records.lowestJitterPct !== null
                      ? `Min jitter ${records.lowestJitterPct.toFixed(1)}% · Peak sync ${records.bestRsaCouplingPct}%`
                      : 'Polar H10 hardware PR'
                    : 'Session only (demo unsaved)'
                }
                provenance={ecgProvenance}
                isDarkMode={isDarkMode}
              />
            </div>

            {isHardwareLive &&
              (records.bestLockedStreakSec > 0 || records.totalLockedSec > 0) && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono px-1">
                  <span className={subtleCls}>
                    Saved Polar H10 totals: {fmtDuration(records.totalLockedSec)} locked · Best RSA sync{' '}
                    {records.bestRsaCouplingPct}%
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      clearCarrierRecords();
                      setRecords(loadCarrierRecords());
                      flashNotice('Hardware PRs reset', 'Cleared saved Carrier Wave personal records.', 'teal');
                    }}
                    className={`inline-flex items-center gap-1 hover:underline ${subtleCls}`}
                  >
                    <RotateCcw size={10} /> Reset Hardware PRs
                  </button>
                </div>
              )}
          </div>
        )}

        {/* Primary 6-Card Telemetry Grid (Explicit Provenance + Zero Truncation) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label={isIntuitive ? 'Signal Quality' : 'Carrier Integrity'}
            value={evalState.envelopeReady && !provenance.isStale ? evalState.integrity.toFixed(0) : '--'}
            unit={evalState.envelopeReady && !provenance.isStale ? '%' : undefined}
            sublabel={stateLabel}
            provenance="MODEL"
            tooltip="Composite 0-100 stability score derived from beat-to-beat residual jitter after removing slow respiratory modulation."
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Beat Strength (60 s)' : 'R Amplitude (60 s)'}
            value={evalState.envelopeReady && !provenance.isStale ? evalState.settledAmpMv.toFixed(2) : '--'}
            unit={evalState.envelopeReady && !provenance.isStale && !isIntuitive ? 'mV' : undefined}
            sublabel={
              evalState.deltaMv !== null
                ? isIntuitive
                  ? `${evalState.deltaMv >= 0 ? 'up' : 'down'} ${Math.abs(evalState.deltaMv).toFixed(2)} from normal`
                  : `Δ ${evalState.deltaMv >= 0 ? '+' : ''}${evalState.deltaMv.toFixed(2)} mV vs anchor`
                : evalState.envelopeReady
                  ? isIntuitive
                    ? `from ${evalState.settledBeats} steady beats`
                    : `${evalState.settledBeats} beats · PR-isoelectric`
                  : isIntuitive
                    ? 'waiting for 6 beats'
                    : 'needs 6+ clean beats'
            }
            provenance={ecgProvenance}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Shakiness' : 'Residual Jitter'}
            value={evalState.envelopeReady && !provenance.isStale ? evalState.jitterPct.toFixed(1) : '--'}
            unit={evalState.envelopeReady && !provenance.isStale ? '%' : undefined}
            sublabel={
              evalState.ectopicCount > 0
                ? isIntuitive
                  ? `${evalState.ectopicCount} odd beats skipped`
                  : `${evalState.ectopicCount} ectopic excluded`
                : isIntuitive
                  ? 'lower means cleaner contact'
                  : 'after EDR removal (<6% lock)'
            }
            provenance={ecgProvenance}
            accentColor={
              !evalState.envelopeReady || provenance.isStale
                ? undefined
                : evalState.jitterPct > 15
                  ? '#f43f5e'
                  : evalState.jitterPct >= 6
                    ? '#fbbf24'
                    : isDarkMode
                      ? '#2dd4bf'
                      : '#0d9488'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Breathing (from ECG)' : 'EDR Rate'}
            value={evalState.edrReady && !provenance.isStale ? evalState.edrBpm.toFixed(1) : '--'}
            unit={evalState.edrReady && !provenance.isStale ? (isIntuitive ? '/min' : 'br/min') : undefined}
            sublabel={
              !provenance.canMeasureEcg
                ? 'requires 130 Hz PMD ECG'
                : evalState.edrReady
                  ? isIntuitive
                    ? 'read from heartbeat swell'
                    : `Lomb-Scargle R² ${(evalState.edrPower * 100).toFixed(0)}%`
                  : isIntuitive
                    ? 'needs 24 steady beats'
                    : 'needs 24+ beats & 15 s'
            }
            provenance="MODEL"
            accentColor={isDarkMode ? '#a78bfa' : '#7c3aed'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Breath Swell' : 'Modulation Index'}
            value={
              evalState.envelopeReady && !provenance.isStale
                ? isIntuitive
                  ? (evalState.modIndex * 100).toFixed(0)
                  : evalState.modIndex.toFixed(3)
                : '--'
            }
            unit={evalState.envelopeReady && !provenance.isStale ? (isIntuitive ? '%' : 'm') : undefined}
            sublabel={isIntuitive ? 'how much breath moves beats' : '(A90 - A10) / (A90 + A10)'}
            provenance={ecgProvenance}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Breath-Heart Sync' : 'EDR-RSA Coherence'}
            value={
              evalState.edrReady && !provenance.isStale
                ? (evalState.rsaCoupling * 100).toFixed(0)
                : '--'
            }
            unit={evalState.edrReady && !provenance.isStale ? '%' : undefined}
            sublabel={
              !provenance.canMeasureEcg
                ? 'requires 130 Hz PMD ECG'
                : evalState.edrReady && !isIntuitive
                  ? `phase ${evalState.rsaPhaseLagDeg.toFixed(0)}° · Welch`
                  : isIntuitive
                    ? 'breath and heart moving together'
                    : 'bias-corrected Welch'
            }
            provenance={couplingProvenance}
            accentColor={isDarkMode ? '#2dd4bf' : '#0d9488'}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Tri-Lens Scientific Panel */}
        <DualLensPanel
          laymanTitle="Your heartbeat carries your breath"
          laymanBody="Each heartbeat shows up as a spike of electrical voltage. When you breathe in and out, your chest and lungs move, and the spikes gently grow and shrink. This module reads that slow swell to estimate your breathing rate from the ECG alone, and checks that strap contact is steady enough to trust."
          laymanTakeaway="Steady signal plus a smooth breath wave means good electrode contact and relaxed breathing."
          classicalTitle="ECG-Derived Respiration (AM Demodulation) & Contact Integrity"
          classicalBody="R-peak amplitude is measured against the PR-segment isoelectric line on each clean beat (RR within ±20% of the recent median). Respiration amplitude-modulates this envelope through thoracic impedance shifts and cardiac-axis rotation. A tau-shifted Lomb-Scargle scan over 0.08-0.50 Hz demodulates breathing rate (EDR), while an exact uneven-grid 3-parameter OLS sinusoid fits the live overlay. Residual deviation after removing smooth respiratory modulation scores contact jitter separately from healthy breathing, and bias-corrected Welch coherence compares EDR against RR respiratory sinus arrhythmia."
          classicalFormula="m = (A90 - A10)/(A90 + A10)  |  Jitter = mean|A - smooth| / muA  |  Coh = (|Sxy|^2 / (Sxx*Syy) - 1/kEff) / (1 - 1/kEff)"
          frontierTitle="Bioelectromagnetic Carrier Modulation"
          frontierBody="Read the cardiac electrical dipole as an amplitude-modulated carrier wave and thoracic respiration as its modulating envelope. High coherence between the R-peak amplitude envelope (mechanical and axis modulation) and RSA (vagal timing modulation) indicates both channels are driven by a single coherent cardiorespiratory oscillator."
          frontierCitation="Moody et al. (1985) ECG-Derived Respiration; Bartsch et al. (2012) cardiorespiratory phase synchronization"
          isDarkMode={isDarkMode}
        />
      </div>
        </CarrierEmpiricalBento>
      )}
    </ModuleWrapper>
  );
};
