import React, { useState, useRef, useEffect, useCallback, useMemo, useContext } from 'react';
import {
  Eye,
  Play,
  Square,
  Download,
  Camera,
  CameraOff,
  Trash2,
  Headphones,
  Lock,
  Unlock,
  FlaskConical,
  Image as ImageIcon,
  AlertTriangle,
  ShieldAlert,
  VolumeX
} from 'lucide-react';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout, MetricProvenance, useLens } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionToggleButton,
  ActionSegmentedControl,
  ActionRangeControl
} from '../shared/ModuleTemplatePrimitives';
import { audioArbiter } from '../../services/audioArbiter';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import {
  SpectrumFluid,
  traceMonotoneSpline,
  traceMonotoneSplineReverse
} from '../../services/superfluidSpectrum';
import { prestimulusLabAudio } from '../../services/prestimulus_labAudio';
import {
  BeatSample,
  compareGroups,
  cryptoCoin,
  cryptoUniform
} from '../../services/prestimulusStats';
import {
  ANTICIPATION_SEC,
  COOLDOWN_MAX_SEC,
  COOLDOWN_MIN_SEC,
  EPOCH_END,
  EPOCH_START,
  EPOCH_TIMES,
  EpochCurve,
  EpochCurvesBundle,
  LabSession,
  LabTrial,
  ORACLE_WARMUP_BEATS,
  OracleErrorSample,
  OracleStatsSummary,
  STIMULUS_SEC,
  Valence,
  appendOracleScore,
  buildLabTrial,
  computeEpochCurvesBundle,
  countCleanCardiacPhaseGroups,
  evaluatePreStimulusPersistenceGuard,
  evaluatePreStimulusSqi,
  evaluateStatisticalWarmup,
  filterPersistableSessions,
  ingestRrPacket,
  isSessionPersistable,
  isSessionPoolable
} from '../../services/prestimulus_labDsp';
import { OracleMetrics } from '../../types';
import { runCardiacPhaseSurrogateTest } from '../../services/advancedNeurocardiologyDsp';

interface PreStimulusLabModuleProps {
  id: string;
  index: number;
  bpm: number;
  rmssd: number;
  rrIntervals: number[];
  lastBeatTime: number;
  oracle: OracleMetrics;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart: (e: React.DragEvent, i: number) => void;
  onDragOver: (e: React.DragEvent, i: number) => void;
  onDrop: (e: React.DragEvent, i: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
  pmdEcgActive?: boolean;
  isSimulating?: boolean;
  /** Optional App.tsx hardware connection state (blocks localStorage persistence when false) */
  isConnected?: boolean;
  /** Optional App.tsx sanitizer SQI rejection flag */
  epochRejected?: boolean;
  /** Optional App.tsx sanitizer artifact fraction (0..1; >0.20 triggers SQI gate) */
  artifactRate?: number;
}

type ProtocolPhase = 'IDLE' | 'BASELINE' | 'ANTICIPATION' | 'STIMULUS' | 'COOLDOWN' | 'COMPLETE';

const STIMULUS_FADE_MS = 600;
const PERMUTATIONS = 10000;

interface LabSettings {
  plannedTrials: 10 | 20 | 30;
  baselineSec: 6 | 8 | 10;
  sealed: boolean;
  volume: number;
  cardiacPhaseGating: boolean;
}

const SESSIONS_KEY = 'prestimulus_lab_sessions_v1';
const SETTINGS_KEY = 'prestimulus_lab_settings_v1';

const DEFAULT_SETTINGS: LabSettings = {
  plannedTrials: 20,
  baselineSec: 8,
  sealed: true,
  volume: 0.5,
  cardiacPhaseGating: false
};

const EMPTY_ORACLE_STATS: OracleStatsSummary = {
  lastErr: null,
  maeOracle: 0,
  maeNaive: 0,
  n: 0,
  skill: null,
  warmupReady: false
};

function loadSessions(): LabSession[] {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return filterPersistableSessions(parsed as LabSession[]).map(s => ({
      ...s,
      origin: 'HARDWARE' as const,
      persisted: true
    }));
  } catch {
    return [];
  }
}

function savePersistableSessions(sessions: LabSession[]): void {
  try {
    const clean = filterPersistableSessions(sessions);
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(clean));
  } catch {
    // Storage full or unavailable
  }
}

/** Audio opt-in is intentionally NEVER restored from localStorage so audio always mounts OFF. */
function loadSettings(): LabSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    const planned = parsed?.plannedTrials === 10 || parsed?.plannedTrials === 20 || parsed?.plannedTrials === 30
      ? parsed.plannedTrials
      : DEFAULT_SETTINGS.plannedTrials;
    const baseSec = parsed?.baselineSec === 6 || parsed?.baselineSec === 8 || parsed?.baselineSec === 10
      ? parsed.baselineSec
      : DEFAULT_SETTINGS.baselineSec;
    const vol = typeof parsed?.volume === 'number' && Number.isFinite(parsed.volume)
      ? Math.max(0, Math.min(1, parsed.volume))
      : DEFAULT_SETTINGS.volume;
    return {
      plannedTrials: planned,
      baselineSec: baseSec,
      sealed: typeof parsed?.sealed === 'boolean' ? parsed.sealed : DEFAULT_SETTINGS.sealed,
      volume: vol,
      cardiacPhaseGating:
        typeof parsed?.cardiacPhaseGating === 'boolean'
          ? parsed.cardiacPhaseGating
          : DEFAULT_SETTINGS.cardiacPhaseGating
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function saveSettings(next: LabSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable
  }
}

const signed = (v: number, d = 2) => `${v >= 0 ? '+' : ''}${v.toFixed(d)}`;
const fmtP = (p: number) => (p < 0.001 ? '<0.001' : p.toFixed(3));

/** Wraps centered canvas copy into multiple lines so narrow mobile viewports never clip text. */
function drawCenteredWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  startY: number,
  maxWidth: number,
  lineHeight: number
): void {
  if (maxWidth <= 20 || ctx.measureText(text).width <= maxWidth) {
    ctx.fillText(text, cx, startY);
    return;
  }
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const candidate = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      line = words[i];
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  lines.forEach((ln, idx) => {
    ctx.fillText(ln, cx, startY + idx * lineHeight);
  });
}

export const PreStimulusLabModule: React.FC<PreStimulusLabModuleProps> = ({
  id,
  index,
  bpm,
  rmssd,
  rrIntervals,
  lastBeatTime,
  oracle,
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
  isDarkMode = true,
  pmdEcgActive,
  isSimulating = false,
  isConnected,
  epochRejected = false,
  artifactRate = 0
}) => {
  const { isIntuitive, t } = useLens();
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = isMinimized && focusedModuleId !== id;
  const dockedBreath = useDockedBreathSnapshot();

  const canTagCardiacPhase = Boolean(pmdEcgActive || isSimulating);
  const pmdEcgActiveRef = useRef(pmdEcgActive);
  pmdEcgActiveRef.current = pmdEcgActive;
  const isSimulatingRef = useRef(isSimulating);
  isSimulatingRef.current = isSimulating;
  const isConnectedRef = useRef(isConnected);
  isConnectedRef.current = isConnected;

  // --- Persisted non-audio lab settings ---
  const [settings, setSettings] = useState<LabSettings>(() => loadSettings());
  const updateSettings = useCallback((patch: Partial<LabSettings>) => {
    setSettings(prev => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // --- Opt-in audio state (STRICTLY OFF on mount; synced with audioArbiter master mute) ---
  const [audioOn, setAudioOn] = useState(false);
  const [masterMuted, setMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());
  const [statusNotice, setStatusNotice] = useState<{ text: string; tone: 'amber' | 'rose' | 'cyan' } | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const audioOnRef = useRef(audioOn);
  audioOnRef.current = audioOn;

  const flashNotice = useCallback((text: string, tone: 'amber' | 'rose' | 'cyan' = 'amber') => {
    setStatusNotice({ text, tone });
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setStatusNotice(null);
    }, 5500);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // Sync audioArbiter mute and channel preemption so UI never desyncs
  useEffect(() => {
    const unsubMute = audioArbiter.subscribeMute(muted => {
      setMasterMuted(muted);
      if (muted) {
        setAudioOn(false);
        prestimulusLabAudio.stopAll();
        sensoryCueEngine.cancelSpeech();
      }
    });
    const unsubInterrupt = prestimulusLabAudio.subscribeInterrupt(reason => {
      setAudioOn(false);
      sensoryCueEngine.cancelSpeech();
      if (reason === 'MUTED') {
        setMasterMuted(true);
      }
    });
    return () => {
      unsubMute();
      unsubInterrupt();
    };
  }, []);

  useEffect(() => {
    prestimulusLabAudio.setVolume(settings.volume);
  }, [settings.volume]);

  const handleStopAudio = useCallback(() => {
    setAudioOn(false);
    prestimulusLabAudio.stopAll();
    sensoryCueEngine.cancelSpeech();
  }, []);

  const handleToggleAudio = useCallback(() => {
    if (audioOnRef.current) {
      handleStopAudio();
      return;
    }
    if (audioArbiter.isMuted()) {
      setMasterMuted(true);
      flashNotice(
        t(
          'App sound is muted. Unmute the global audio switch first to turn on trial sounds.',
          'Global master audio is muted. Unmute app audio to enable eyes-closed cues.',
          'AudioArbiter master mute is active. Unmute global audio to enable acoustic stimuli.'
        ),
        'amber'
      );
      return;
    }
    prestimulusLabAudio.setVolume(settingsRef.current.volume);
    setAudioOn(true);
  }, [handleStopAudio, flashNotice, t]);

  // --- Sessions ledger (verified real hardware persisted; demo/unconnected kept session-only) ---
  const [sessions, setSessions] = useState<LabSession[]>(() => loadSessions());
  const [viewSessionId, setViewSessionId] = useState<string | null>(() => {
    const s = loadSessions();
    return s.length ? s[s.length - 1].id : null;
  });
  const [scope, setScope] = useState<'session' | 'all'>('session');
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const commitSessions = useCallback(
    (updater: (prev: LabSession[]) => LabSession[], opts?: { allowStorageWrite?: boolean }) => {
      setSessions(prev => {
        const next = updater(prev);
        if (opts?.allowStorageWrite) {
          savePersistableSessions(next);
        }
        return next;
      });
    },
    []
  );

  // --- Protocol state ---
  const [phase, setPhase] = useState<ProtocolPhase>('IDLE');
  const [currentTrialIdx, setCurrentTrialIdx] = useState(0);
  const phaseRef = useRef<ProtocolPhase>('IDLE');
  const phaseStartRef = useRef(0);
  const phaseEndRef = useRef(0);
  const revealAtRef = useRef(0);
  const revealTypeRef = useRef<Valence | null>(null);
  const cooldownSecRef = useRef(COOLDOWN_MIN_SEC);
  const trialIdxRef = useRef(0);
  const activeSessionIdRef = useRef<string | null>(null);
  const activeSessionPersistableRef = useRef(false);
  const activeSessionOriginRef = useRef<'HARDWARE' | 'SIMULATOR' | 'UNVERIFIED'>('UNVERIFIED');
  const trialSqiDegradedRef = useRef(false);
  const pupilSamplesRef = useRef<number[]>([]);
  const isRunning = phase !== 'IDLE' && phase !== 'COMPLETE';

  // --- Beat log & SQI freshness ---
  const beatsRef = useRef<BeatSample[]>([]);
  const prevRrRef = useRef<number[]>([]);
  const lastPacketWallMsRef = useRef(0);
  const lastBeatTimeRef = useRef(lastBeatTime);
  const lastBeatPulseMsRef = useRef(0);
  const oracleRef = useRef(oracle);
  oracleRef.current = oracle;
  const oracleErrRef = useRef<OracleErrorSample[]>([]);
  const [cleanBeatCount, setCleanBeatCount] = useState(0);
  const [oracleStats, setOracleStats] = useState<OracleStatsSummary>(EMPTY_ORACLE_STATS);
  const [clockNowMs, setClockNowMs] = useState<number>(() => Date.now());

  const sqi = useMemo(
    () =>
      evaluatePreStimulusSqi({
        bpm,
        rrLength: rrIntervals.length,
        lastBeatTimeMs: lastBeatTime,
        nowMs: clockNowMs,
        cleanBeats: cleanBeatCount,
        epochRejected,
        artifactRate
      }),
    [bpm, rrIntervals.length, lastBeatTime, clockNowMs, cleanBeatCount, epochRejected, artifactRate]
  );
  const sqiRef = useRef(sqi);
  sqiRef.current = sqi;

  const persistenceGuard = useMemo(
    () =>
      evaluatePreStimulusPersistenceGuard({
        isSimulating,
        isConnected,
        hasLiveSignal: sqi.hasLiveSignal
      }),
    [isSimulating, isConnected, sqi.hasLiveSignal]
  );
  const persistenceGuardRef = useRef(persistenceGuard);
  persistenceGuardRef.current = persistenceGuard;

  // Lightweight 1 s freshness clock tick (paused when hidden or powered off)
  useEffect(() => {
    if (isHidden || !isPowered || bpm <= 0) return;
    setClockNowMs(Date.now());
    const timer = window.setInterval(() => {
      setClockNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isHidden, isPowered, bpm]);

  // Flag active trial if SQI degrades during baseline or anticipation
  useEffect(() => {
    if (
      sqi.signalNoisy &&
      (phaseRef.current === 'BASELINE' || phaseRef.current === 'ANTICIPATION')
    ) {
      trialSqiDegradedRef.current = true;
    }
  }, [sqi.signalNoisy]);

  // --- Epoch chart fluid springs & reusable scratch buffers (60 fps morphing, zero per-frame allocs/DSP) ---
  const calmMeanFluidRef = useRef(new SpectrumFluid({ omega: 8.5 }));
  const calmSeFluidRef = useRef(new SpectrumFluid({ omega: 8.5, floor: 0 }));
  const arousMeanFluidRef = useRef(new SpectrumFluid({ omega: 8.5 }));
  const arousSeFluidRef = useRef(new SpectrumFluid({ omega: 8.5, floor: 0 }));
  const splineXsBufRef = useRef(new Float32Array(EPOCH_TIMES.length));
  const splineYmBufRef = useRef(new Float32Array(EPOCH_TIMES.length));
  const splineYHiBufRef = useRef(new Float32Array(EPOCH_TIMES.length));
  const splineYLoBufRef = useRef(new Float32Array(EPOCH_TIMES.length));
  const yCeilingRef = useRef(2.0);
  const resetChartFluids = useCallback(() => {
    calmMeanFluidRef.current.reset();
    calmSeFluidRef.current.reset();
    arousMeanFluidRef.current.reset();
    arousSeFluidRef.current.reset();
    yCeilingRef.current = 2.0;
  }, []);

  // --- Beat ingestion, empty-buffer reset, and Oracle scoring ---
  useEffect(() => {
    const prev = prevRrRef.current;
    const cur = rrIntervals;
    const lastBeatChanged = lastBeatTime !== lastBeatTimeRef.current && lastBeatTime > 0;
    lastBeatTimeRef.current = lastBeatTime;

    if (cur === prev && !lastBeatChanged) return;
    const nowPerf = performance.now();
    const elapsedSinceLast = lastPacketWallMsRef.current > 0 ? nowPerf - lastPacketWallMsRef.current : 0;

    const ingested = ingestRrPacket({
      prevRr: prev,
      currRr: cur,
      existingBeats: beatsRef.current,
      nowMs: nowPerf,
      elapsedSinceLastPacketMs: elapsedSinceLast,
      lastBeatTimeChanged: lastBeatChanged
    });

    prevRrRef.current = cur;

    if (cur.length === 0 || ingested.reset) {
      beatsRef.current = [];
      oracleErrRef.current = [];
      lastPacketWallMsRef.current = 0;
      setCleanBeatCount(0);
      setOracleStats(EMPTY_ORACLE_STATS);
      return;
    }

    if (ingested.addedCount <= 0) return;

    lastPacketWallMsRef.current = nowPerf;
    lastBeatPulseMsRef.current = nowPerf;
    beatsRef.current = ingested.beats;
    setCleanBeatCount(ingested.cleanBeats);
    setClockNowMs(Date.now());

    // Score Micro-LSTM forecast against the beat it actually predicted (gated by SQI & beat validity)
    const firstIdx = ingested.firstAddedIndex;
    const targetBeat = ingested.beats[ingested.beats.length - ingested.addedCount];
    if (firstIdx >= 1 && targetBeat) {
      const scored = appendOracleScore({
        history: oracleErrRef.current,
        predictedMs: oracleRef.current.nextBeatMs,
        actualMs: cur[firstIdx],
        naiveMs: cur[firstIdx - 1],
        beatValid: targetBeat.valid,
        signalNoisy: sqiRef.current.signalNoisy
      });
      oracleErrRef.current = scored.history;
      setOracleStats(scored.summary);
    }
  }, [rrIntervals, lastBeatTime]);

  // --- Optional webcam pupil proxy (experimental; strictly paused/stopped on hide or power-off) ---
  const [experimental, setExperimental] = useState(false);
  const [pupilActive, setPupilActive] = useState(false);
  const [pupilRadiusProxy, setPupilRadiusProxy] = useState<number | null>(null);
  const [pupilError, setPupilError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pupilCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pupilRafRef = useRef<number>(0);
  const latestPupilRef = useRef<number | null>(null);

  const stopPupillometry = useCallback(() => {
    if (pupilRafRef.current) {
      cancelAnimationFrame(pupilRafRef.current);
      pupilRafRef.current = 0;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(tr => tr.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setPupilActive(false);
    setPupilRadiusProxy(null);
    latestPupilRef.current = null;
  }, []);

  const togglePupillometry = async () => {
    if (pupilActive) {
      stopPupillometry();
      return;
    }
    setPupilError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 160, height: 120, facingMode: 'user' },
        audio: false
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setPupilActive(true);
      const offCanvas = pupilCanvasRef.current || document.createElement('canvas');
      offCanvas.width = 64;
      offCanvas.height = 48;
      pupilCanvasRef.current = offCanvas;
      const pCtx = offCanvas.getContext('2d', { willReadFrequently: true });
      let lastSample = 0;
      let lastUi = 0;
      const sampleLoop = (now: number) => {
        pupilRafRef.current = requestAnimationFrame(sampleLoop);
        if (now - lastSample < 100 || !videoRef.current || !pCtx) return;
        lastSample = now;
        pCtx.drawImage(videoRef.current, 0, 0, 64, 48);
        const img = pCtx.getImageData(16, 12, 32, 24).data;
        let dark = 0;
        for (let i = 0; i < img.length; i += 4) {
          const lum = 0.299 * img[i] + 0.587 * img[i + 1] + 0.114 * img[i + 2];
          if (lum < 42) dark++;
        }
        const proxy = Math.sqrt(dark / (32 * 24)) * 100;
        latestPupilRef.current = proxy;
        if (now - lastUi > 1000) {
          lastUi = now;
          setPupilRadiusProxy(Math.round(proxy));
        }
      };
      pupilRafRef.current = requestAnimationFrame(sampleLoop);
    } catch {
      setPupilError(
        t(
          'Camera access was blocked or unavailable.',
          'Webcam access denied or unavailable.',
          'Optical webcam stream unavailable.'
        )
      );
      stopPupillometry();
    }
  };

  useEffect(() => {
    if (!experimental && pupilActive) stopPupillometry();
  }, [experimental, pupilActive, stopPupillometry]);

  // --- Protocol state machine ---
  const enterPhase = useCallback((next: ProtocolPhase, durationSec: number) => {
    const now = performance.now();
    phaseRef.current = next;
    phaseStartRef.current = now;
    phaseEndRef.current = now + durationSec * 1000;
    prestimulusLabAudio.setBlindLock(next === 'BASELINE' || next === 'ANTICIPATION');
    if (next === 'BASELINE') {
      trialSqiDegradedRef.current = sqiRef.current.signalNoisy;
    }
    setPhase(next);
  }, []);

  const stopProtocol = useCallback(() => {
    phaseRef.current = 'IDLE';
    revealTypeRef.current = null;
    activeSessionIdRef.current = null;
    activeSessionPersistableRef.current = false;
    trialSqiDegradedRef.current = false;
    prestimulusLabAudio.setBlindLock(false);
    setPhase('IDLE');
    prestimulusLabAudio.stopAll();
    sensoryCueEngine.cancelSpeech();
  }, []);

  // Stop intervals, pupillometry, and audio cleanly on hide, power-off, or unmount
  useEffect(() => {
    if (isHidden || !isPowered) {
      const wasActive = phaseRef.current !== 'IDLE' && phaseRef.current !== 'COMPLETE';
      if (wasActive) {
        stopProtocol();
        if (isHidden && isPowered) {
          flashNotice(
            t(
              'Round stopped because this card was hidden so no mistimed trials are saved.',
              'Active protocol stopped while module was hidden to prevent timing-corrupted trials.',
              'Blind trial sequence aborted on module hide to preserve temporal alignment.'
            ),
            'amber'
          );
        }
      } else {
        prestimulusLabAudio.stopAll();
        sensoryCueEngine.cancelSpeech();
      }
      if (streamRef.current || pupilRafRef.current) {
        stopPupillometry();
      }
    }
  }, [isHidden, isPowered, stopProtocol, stopPupillometry, flashNotice, t]);

  useEffect(() => {
    return () => {
      prestimulusLabAudio.stopAll();
      sensoryCueEngine.cancelSpeech();
      stopPupillometry();
    };
  }, [stopPupillometry]);

  // Reset beat/oracle caches & abort active run if Simulator <-> Hardware mode toggles mid-run
  const prevSimRef = useRef(isSimulating);
  useEffect(() => {
    if (prevSimRef.current === isSimulating) return;
    prevSimRef.current = isSimulating;
    beatsRef.current = [];
    prevRrRef.current = [];
    oracleErrRef.current = [];
    lastPacketWallMsRef.current = 0;
    setCleanBeatCount(0);
    setOracleStats(EMPTY_ORACLE_STATS);
    resetChartFluids();
    if (phaseRef.current !== 'IDLE' && phaseRef.current !== 'COMPLETE') {
      stopProtocol();
      flashNotice(
        t(
          'Switched between demo and sensor, so the in-progress round was stopped to keep real data separate.',
          'Signal source changed between simulator and hardware. Active run aborted to prevent data contamination.',
          'Hardware/simulator boundary crossed; active assay aborted to preserve dataset provenance.'
        ),
        'amber'
      );
    }
  }, [isSimulating, stopProtocol, resetChartFluids, flashNotice, t]);

  // If hardware disconnects mid-run on a persisted session, quarantine it immediately
  useEffect(() => {
    if (
      isConnected === false &&
      activeSessionIdRef.current &&
      activeSessionPersistableRef.current
    ) {
      activeSessionPersistableRef.current = false;
      activeSessionOriginRef.current = 'UNVERIFIED';
      const sid = activeSessionIdRef.current;
      commitSessions(
        prev =>
          prev.map(sess =>
            sess.id === sid ? { ...sess, origin: 'UNVERIFIED', persisted: false } : sess
          ),
        { allowStorageWrite: false }
      );
      stopProtocol();
      flashNotice(
        t(
          'Heart sensor disconnected, so this round stopped and was not saved to your real history.',
          'Hardware disconnected mid-session. Run aborted and quarantined from persisted hardware stats.',
          'Sensor disconnect detected; run aborted and blocked from hardware persistence.'
        ),
        'rose'
      );
    }
  }, [isConnected, commitSessions, stopProtocol, flashNotice, t]);

  const startProtocol = () => {
    if (!sqiRef.current.canStartProtocol) return;
    const s = settingsRef.current;
    const guard = persistenceGuardRef.current;
    const isDemo = isSimulatingRef.current || !guard.allowed;

    const session: LabSession = {
      id: `ps-${Date.now().toString(36)}`,
      startedAt: Date.now(),
      plannedTrials: s.plannedTrials,
      baselineSec: s.baselineSec,
      sealed: s.sealed,
      completed: false,
      simulated: isSimulatingRef.current ? true : undefined,
      origin: guard.origin,
      persisted: guard.allowed,
      trials: []
    };

    activeSessionIdRef.current = session.id;
    activeSessionPersistableRef.current = guard.allowed && !isDemo;
    activeSessionOriginRef.current = guard.origin;

    commitSessions(prev => [...prev, session], {
      allowStorageWrite: activeSessionPersistableRef.current
    });
    setViewSessionId(session.id);
    setScope('session');
    trialIdxRef.current = 0;
    setCurrentTrialIdx(0);
    revealTypeRef.current = null;
    pupilSamplesRef.current = [];
    enterPhase('BASELINE', s.baselineSec);

    if (audioOnRef.current && !audioArbiter.isMuted()) {
      sensoryCueEngine.speak(`Starting ${s.plannedTrials} trials. Relax, and keep still.`, {
        interrupt: true
      });
    }
  };

  const finalizeTrial = useCallback(() => {
    const s = settingsRef.current;
    const sessionId = activeSessionIdRef.current;
    const type = revealTypeRef.current;
    if (!sessionId || !type) return;

    const currentGuard = persistenceGuardRef.current;
    const stillPersistable =
      activeSessionPersistableRef.current && currentGuard.allowed && !isSimulatingRef.current;
    const trialOrigin = stillPersistable ? 'HARDWARE' : currentGuard.origin;

    const trial = buildLabTrial({
      trialIndex: trialIdxRef.current + 1,
      stimulusType: type,
      beats: beatsRef.current,
      revealAtMs: revealAtRef.current,
      baselineSec: s.baselineSec,
      cooldownSec: cooldownSecRef.current,
      pupilSamples: pupilSamplesRef.current,
      sqiDegradedDuringTrial: trialSqiDegradedRef.current,
      cardiacPhaseGating: s.cardiacPhaseGating,
      canTagCardiacPhase: Boolean(pmdEcgActiveRef.current || isSimulatingRef.current),
      origin: trialOrigin,
      timestampMs: Date.now()
    });

    commitSessions(
      prev =>
        prev.map(sess =>
          sess.id === sessionId
            ? {
                ...sess,
                persisted: stillPersistable ? sess.persisted : false,
                origin: stillPersistable ? sess.origin : trialOrigin,
                trials: [...sess.trials, trial]
              }
            : sess
        ),
      { allowStorageWrite: stillPersistable }
    );
  }, [commitSessions]);

  // Protocol 200 ms state machine tick (strictly gated on !isHidden && isPowered)
  useEffect(() => {
    if (!isRunning || isHidden || !isPowered) return;
    const timer = window.setInterval(() => {
      const now = performance.now();
      const ph = phaseRef.current;
      const remaining = Math.max(0, (phaseEndRef.current - now) / 1000);

      if ((ph === 'BASELINE' || ph === 'ANTICIPATION') && sqiRef.current.signalNoisy) {
        trialSqiDegradedRef.current = true;
      }

      if (ph === 'ANTICIPATION' && latestPupilRef.current !== null) {
        pupilSamplesRef.current.push(latestPupilRef.current);
      }
      if (remaining > 0) return;

      const s = settingsRef.current;
      const canPlayCue = audioOnRef.current && !audioArbiter.isMuted();

      if (ph === 'BASELINE') {
        pupilSamplesRef.current = [];
        enterPhase('ANTICIPATION', ANTICIPATION_SEC);
        if (canPlayCue) prestimulusLabAudio.playAnchor();
      } else if (ph === 'ANTICIPATION') {
        // Independent crypto coin flip at the instant of reveal
        const type: Valence = cryptoCoin() ? 'AROUSING' : 'CALM';
        revealTypeRef.current = type;
        revealAtRef.current = now;
        enterPhase('STIMULUS', STIMULUS_SEC);
        if (canPlayCue) {
          if (type === 'CALM') prestimulusLabAudio.playCalm();
          else prestimulusLabAudio.playArousing();
        }
      } else if (ph === 'STIMULUS') {
        cooldownSecRef.current = cryptoUniform(COOLDOWN_MIN_SEC, COOLDOWN_MAX_SEC);
        enterPhase('COOLDOWN', cooldownSecRef.current);
      } else if (ph === 'COOLDOWN') {
        // Finalize after cooldown so late-arriving beats (BLE packet latency) are included
        finalizeTrial();
        revealTypeRef.current = null;
        const nextIdx = trialIdxRef.current + 1;
        if (nextIdx >= s.plannedTrials) {
          const sessionId = activeSessionIdRef.current;
          const allowWrite =
            activeSessionPersistableRef.current &&
            persistenceGuardRef.current.allowed &&
            !isSimulatingRef.current;
          commitSessions(
            prev =>
              prev.map(sess =>
                sess.id === sessionId ? { ...sess, completed: true } : sess
              ),
            { allowStorageWrite: allowWrite }
          );
          activeSessionIdRef.current = null;
          activeSessionPersistableRef.current = false;
          phaseRef.current = 'COMPLETE';
          setPhase('COMPLETE');
          prestimulusLabAudio.suspendIfIdle();
          if (canPlayCue) {
            sensoryCueEngine.speak('Session complete. Results are unsealed.', { interrupt: true });
          }
        } else {
          trialIdxRef.current = nextIdx;
          setCurrentTrialIdx(nextIdx);
          enterPhase('BASELINE', s.baselineSec);
        }
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [isRunning, isHidden, isPowered, enterPhase, finalizeTrial, commitSessions]);

  // --- Analysis scope & cached DSP (computed outside 60 fps canvas loop) ---
  const viewedSession = useMemo(
    () => sessions.find(s => s.id === viewSessionId) ?? sessions[sessions.length - 1] ?? null,
    [sessions, viewSessionId]
  );
  const completedSessions = useMemo(() => sessions.filter(isSessionPoolable), [sessions]);
  const scopeTrials = useMemo(() => {
    return scope === 'all'
      ? completedSessions.flatMap(s => s.trials)
      : viewedSession?.trials ?? [];
  }, [scope, completedSessions, viewedSession]);
  const cleanTrials = useMemo(() => scopeTrials.filter(tTrial => !tTrial.excluded), [scopeTrials]);
  const excludedCount = scopeTrials.length - cleanTrials.length;

  // Sealed: hide valence-split results for the active session until planned N completes
  const hideResults =
    isRunning &&
    scope === 'session' &&
    Boolean(viewedSession) &&
    !viewedSession!.completed &&
    viewedSession!.sealed;

  const curvesBundle = useMemo<EpochCurvesBundle | null>(() => {
    if (hideResults) return null;
    return computeEpochCurvesBundle(cleanTrials);
  }, [cleanTrials, hideResults]);

  // Pre-build typed fluid target arrays outside the 60 fps draw loop
  const cachedFluidTargets = useMemo(() => {
    if (!curvesBundle) return null;
    const nBins = EPOCH_TIMES.length;
    const toTarget = (c: EpochCurve) => {
      const mArr = new Float32Array(nBins);
      const sArr = new Float32Array(nBins);
      const valid = new Uint8Array(nBins);
      let lastM = 0;
      let lastS = 0;
      for (let i = 0; i < nBins; i++) {
        const mv = c.mean[i];
        const sv = c.se[i];
        if (mv !== null && Number.isFinite(mv)) {
          lastM = mv;
          lastS = sv !== null && Number.isFinite(sv) ? Math.max(0, sv) : 0;
          mArr[i] = lastM;
          sArr[i] = lastS;
          valid[i] = 1;
        } else {
          mArr[i] = lastM;
          sArr[i] = lastS;
        }
      }
      return { mArr, sArr, valid };
    };
    return {
      calm: toTarget(curvesBundle.calm),
      arousing: toTarget(curvesBundle.arousing)
    };
  }, [curvesBundle]);

  const statWarmup = useMemo(() => {
    const nA = cleanTrials.filter(tr => tr.stimulusType === 'AROUSING').length;
    const nC = cleanTrials.filter(tr => tr.stimulusType === 'CALM').length;
    return evaluateStatisticalWarmup(nA, nC);
  }, [cleanTrials]);

  const comparison = useMemo(() => {
    if (hideResults || !statWarmup.canCompareGroups) return null;
    const arousing = cleanTrials
      .filter(tr => tr.stimulusType === 'AROUSING')
      .map(tr => tr.preHrDelta);
    const calm = cleanTrials
      .filter(tr => tr.stimulusType === 'CALM')
      .map(tr => tr.preHrDelta);
    // Run 10,000 seeded permutations once idle and past inferential warmup gate
    const perms = !isRunning && statWarmup.inferentialReady ? PERMUTATIONS : 0;
    return compareGroups(arousing, calm, perms);
  }, [cleanTrials, hideResults, isRunning, statWarmup.canCompareGroups, statWarmup.inferentialReady]);

  const cardiacPhaseGroups = useMemo(
    () => countCleanCardiacPhaseGroups(scopeTrials),
    [scopeTrials]
  );

  const cardiacPhaseSurrogate = useMemo(() => {
    if (hideResults || !settings.cardiacPhaseGating) return null;
    const tagged = scopeTrials.filter(
      (tr): tr is LabTrial & { cardiacPhase: 'SYSTOLE' | 'DIASTOLE' } => Boolean(tr.cardiacPhase)
    );
    const surr = runCardiacPhaseSurrogateTest(
      tagged.map(tr => ({
        cardiacPhase: tr.cardiacPhase,
        metricDelta: tr.preHrDelta,
        artifactClean: !tr.excluded
      })),
      500,
      42
    );
    const cleanRate =
      scopeTrials.length > 0
        ? Math.round((scopeTrials.filter(tr => !tr.excluded).length / scopeTrials.length) * 100)
        : null;
    return {
      surr,
      cleanRate,
      taggedCount: tagged.length,
      systoleCount: cardiacPhaseGroups.systoleCount,
      diastoleCount: cardiacPhaseGroups.diastoleCount,
      ready: cardiacPhaseGroups.ready
    };
  }, [hideResults, settings.cardiacPhaseGating, scopeTrials, cardiacPhaseGroups]);

  // Ref cache for 60 fps Epoch Canvas
  const chartStateRef = useRef<{
    bundle: EpochCurvesBundle | null;
    targets: {
      calm: { mArr: Float32Array; sArr: Float32Array; valid: Uint8Array };
      arousing: { mArr: Float32Array; sArr: Float32Array; valid: Uint8Array };
    } | null;
    hideResults: boolean;
    plannedTrials: number;
    warmupStage: string;
    totalClean: number;
  }>({
    bundle: null,
    targets: null,
    hideResults: false,
    plannedTrials: settings.plannedTrials,
    warmupStage: statWarmup.stage,
    totalClean: statWarmup.totalClean
  });
  chartStateRef.current = {
    bundle: curvesBundle,
    targets: cachedFluidTargets,
    hideResults,
    plannedTrials: viewedSession?.plannedTrials ?? settings.plannedTrials,
    warmupStage: statWarmup.stage,
    totalClean: statWarmup.totalClean
  };

  useEffect(() => {
    if (hideResults || !curvesBundle || curvesBundle.nCalm + curvesBundle.nArousing === 0) {
      resetChartFluids();
    }
  }, [hideResults, curvesBundle, resetChartFluids]);

  // --- Provenance resolution (NEVER label simulated/unconnected data as MEASURED) ---
  const activeScopeIsRealHardware = useMemo(() => {
    if (scope === 'all') return true;
    if (viewedSession) {
      return (
        !viewedSession.simulated &&
        viewedSession.origin !== 'SIMULATOR' &&
        viewedSession.origin !== 'UNVERIFIED' &&
        viewedSession.persisted !== false
      );
    }
    return !isSimulating && isConnected !== false;
  }, [scope, viewedSession, isSimulating, isConnected]);

  const liveFeedIsRealHardware = !isSimulating && isConnected !== false && sqi.hasLiveSignal;
  const preHrProvenance: MetricProvenance = activeScopeIsRealHardware ? 'MEASURED' : 'MODEL';
  const liveHrProvenance: MetricProvenance = liveFeedIsRealHardware ? 'MEASURED' : 'MODEL';

  // --- Exports ---
  const download = (content: string | Blob, filename: string, mime: string) => {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const stamp = () => new Date().toISOString().slice(0, 19).replace(/:/g, '-');

  const exportLog = (format: 'json' | 'csv') => {
    if (sessions.length === 0) return;
    if (format === 'json') {
      download(
        JSON.stringify(
          { protocol: 'Pre-Stimulus Anticipation Lab', version: 3, epochTimesSec: EPOCH_TIMES, sessions },
          null,
          2
        ),
        `prestimulus-lab-${stamp()}.json`,
        'application/json'
      );
      return;
    }
    const header =
      'sessionId,sessionStartedAt,plannedTrials,baselineSec,sealed,completed,simulated,origin,trialIndex,stimulusType,baselineHr,preHrDelta,postHrDelta,baselineCoverage,preCoverage,excluded,excludeReason,sqiFlagged,pupilSlope,cooldownSec,cardiacPhase,rOffsetMs,timestamp';
    const rows = sessions.flatMap(sess =>
      sess.trials.map(tr =>
        [
          sess.id,
          new Date(sess.startedAt).toISOString(),
          sess.plannedTrials,
          sess.baselineSec,
          sess.sealed,
          sess.completed,
          Boolean(sess.simulated),
          sess.origin ?? (sess.simulated ? 'SIMULATOR' : 'HARDWARE'),
          tr.trialIndex,
          tr.stimulusType,
          tr.baselineHr,
          tr.preHrDelta,
          tr.postHrDelta,
          tr.baselineCoverage,
          tr.preCoverage,
          tr.excluded,
          tr.excludeReason ?? '',
          Boolean(tr.sqiFlagged),
          tr.pupilSlope ?? '',
          tr.cooldownSec,
          tr.cardiacPhase ?? '',
          tr.rOffsetMs ?? '',
          new Date(tr.timestamp).toISOString()
        ].join(',')
      )
    );
    download([header, ...rows].join('\n'), `prestimulus-lab-${stamp()}.csv`, 'text/csv');
  };

  const chartWrapRef = useRef<HTMLDivElement | null>(null);
  const exportPng = () => {
    const canvas = chartWrapRef.current?.querySelector('canvas');
    if (!canvas) return;
    canvas.toBlob(blob => {
      if (blob) download(blob, `prestimulus-lab-curve-${stamp()}.png`, 'image/png');
    }, 'image/png');
  };

  // Two-step clear/delete guard
  useEffect(() => {
    if (!confirmClear) return;
    const timer = window.setTimeout(() => setConfirmClear(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmClear]);
  useEffect(() => {
    if (!confirmDeleteId) return;
    const timer = window.setTimeout(() => setConfirmDeleteId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmDeleteId]);

  const clearAll = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    const hadPersistedHardware = sessions.some(isSessionPersistable);
    commitSessions(() => [], { allowStorageWrite: hadPersistedHardware });
    setViewSessionId(null);
    resetChartFluids();
  };

  const deleteSession = (sid: string) => {
    if (confirmDeleteId !== sid) {
      setConfirmDeleteId(sid);
      return;
    }
    setConfirmDeleteId(null);
    const target = sessions.find(s => s.id === sid);
    const allowWrite = isSessionPersistable(target);
    commitSessions(prev => prev.filter(s => s.id !== sid), { allowStorageWrite: allowWrite });
    if (viewSessionId === sid) setViewSessionId(null);
  };

  // --- Stage canvas (60 fps smooth phase arc + calm-safe eased stimulus reveal; Dark + Light adaptive) ---
  const drawStage = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      const dark = isDarkMode;
      ctx.fillStyle = dark ? '#070a10' : '#f8fafc';
      ctx.fillRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.46;
      const ph = phaseRef.current;
      const type = revealTypeRef.current;
      const now = performance.now();

      if (ph === 'STIMULUS' && type) {
        // Smooth cubic ease-out 600 ms fade-in; static still image (zero flashing, zero motion)
        const rawP = Math.max(0, Math.min(1, (now - revealAtRef.current) / STIMULUS_FADE_MS));
        const alpha = 1 - Math.pow(1 - rawP, 3);
        ctx.save();
        ctx.globalAlpha = alpha;
        if (type === 'CALM') {
          const sky = ctx.createLinearGradient(0, 0, 0, height);
          sky.addColorStop(0, '#0e3b4a');
          sky.addColorStop(0.58, '#1b6f7a');
          sky.addColorStop(0.6, '#0b4a52');
          sky.addColorStop(1, '#062a30');
          ctx.fillStyle = sky;
          ctx.fillRect(0, 0, width, height);
          ctx.strokeStyle = 'rgba(165, 243, 252, 0.48)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, height * 0.59);
          ctx.lineTo(width, height * 0.59);
          ctx.stroke();
          ctx.fillStyle = 'rgba(6, 42, 48, 0.72)';
          const pillW = Math.min(width - 24, 230);
          ctx.fillRect(cx - pillW / 2, height - 34, pillW, 24);
          ctx.fillStyle = '#a5f3fc';
          ctx.font = '600 12px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(
            t('Calm picture', 'CALM · STILL HORIZON', 'CALM · LOW AROUSAL'),
            cx,
            height - 17
          );
        } else {
          // Static high-contrast diagonal hazard field (zero flashing, zero rotation)
          ctx.fillStyle = '#3b0a14';
          ctx.fillRect(0, 0, width, height);
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, width, height);
          ctx.clip();
          ctx.fillStyle = '#d97706';
          const stripe = 26;
          for (let x = -height; x < width + height; x += stripe * 2) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x + stripe, 0);
            ctx.lineTo(x + stripe + height, height);
            ctx.lineTo(x + height, height);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
          const pillW = Math.min(width - 24, 260);
          ctx.fillStyle = 'rgba(15, 5, 8, 0.78)';
          ctx.fillRect(cx - pillW / 2, height - 34, pillW, 24);
          ctx.fillStyle = '#fecdd3';
          ctx.font = '700 12px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(
            t('Startling picture', 'AROUSING · HIGH CONTRAST', 'AROUSING · HIGH CONTRAST'),
            cx,
            height - 17
          );
        }
        ctx.restore();
        return;
      }

      const ring = Math.min(width, height) * 0.16;

      // Subtle beat pulse ripple ONLY outside blind anticipation (never leak or distract during blind window)
      if (ph !== 'ANTICIPATION' && lastBeatPulseMsRef.current > 0) {
        const beatAge = (now - lastBeatPulseMsRef.current) / 720;
        if (beatAge >= 0 && beatAge < 1) {
          const pulseR = ring + beatAge * 16;
          const pulseA = (1 - beatAge) * (dark ? 0.32 : 0.24);
          ctx.beginPath();
          ctx.arc(cx, cy, pulseR, 0, Math.PI * 2);
          ctx.strokeStyle = sqiRef.current.signalNoisy
            ? `rgba(244, 63, 94, ${pulseA.toFixed(3)})`
            : `rgba(34, 211, 238, ${pulseA.toFixed(3)})`;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      // Fixation ring track
      ctx.beginPath();
      ctx.arc(cx, cy, ring, 0, Math.PI * 2);
      ctx.strokeStyle =
        ph === 'ANTICIPATION'
          ? dark
            ? 'rgba(245, 158, 11, 0.30)'
            : 'rgba(217, 119, 6, 0.28)'
          : dark
            ? 'rgba(148, 163, 184, 0.28)'
            : 'rgba(100, 116, 139, 0.28)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Smooth 60 fps continuous countdown arc during timed phases
      if (ph === 'BASELINE' || ph === 'ANTICIPATION' || ph === 'COOLDOWN') {
        const totalMs = Math.max(1, phaseEndRef.current - phaseStartRef.current);
        const fracLeft = Math.max(0, Math.min(1, (phaseEndRef.current - now) / totalMs));
        ctx.beginPath();
        ctx.arc(
          cx,
          cy,
          ring,
          -Math.PI / 2,
          -Math.PI / 2 + Math.PI * 2 * fracLeft
        );
        ctx.strokeStyle =
          ph === 'ANTICIPATION'
            ? dark
              ? '#fbbf24'
              : '#d97706'
            : dark
              ? '#38bdf8'
              : '#0284c7';
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.lineCap = 'butt';
      }

      // Central fixation dot
      ctx.beginPath();
      ctx.arc(cx, cy, 3, 0, Math.PI * 2);
      ctx.fillStyle =
        ph === 'ANTICIPATION'
          ? dark
            ? '#fde68a'
            : '#b45309'
          : dark
            ? 'rgba(226, 232, 240, 0.85)'
            : 'rgba(15, 23, 42, 0.85)';
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.font = width < 360 ? '600 11px monospace' : '600 12px monospace';
      const textMaxW = Math.max(120, width - 28);
      const captionY = Math.min(height - 24, cy + ring + 22);

      if (ph === 'IDLE') {
        const curSqi = sqiRef.current;
        if (curSqi.status === 'NO_SIGNAL') {
          ctx.fillStyle = dark ? '#94a3b8' : '#475569';
          drawCenteredWrappedText(
            ctx,
            t(
              'Connect your heart sensor or demo mode first to begin',
              'No live RR stream · connect Polar H10 or enable Demo Mode',
              'Awaiting live beat-to-beat RR telemetry'
            ),
            cx,
            captionY,
            textMaxW,
            15
          );
        } else if (curSqi.status === 'WARMING_UP') {
          ctx.fillStyle = dark ? '#38bdf8' : '#0369a1';
          drawCenteredWrappedText(
            ctx,
            t(
              `Warming up sensor (${curSqi.cleanBeats}/${curSqi.warmupTarget} steady beats)`,
              `Signal warmup · ${curSqi.cleanBeats}/${curSqi.warmupTarget} clean beats`,
              `Beat-buffer warmup · ${curSqi.cleanBeats}/${curSqi.warmupTarget} valid RRs`
            ),
            cx,
            captionY,
            textMaxW,
            15
          );
        } else if (curSqi.status === 'NOISY_SQI') {
          ctx.fillStyle = dark ? '#fda4af' : '#be123c';
          drawCenteredWrappedText(
            ctx,
            t(
              'Signal noisy right now — sit still and check strap contact',
              `SQI gate active (${curSqi.artifactPct}% artifacts) · settle before starting`,
              `SQI artifact lock (${curSqi.artifactPct}%) · stabilize ECG contact`
            ),
            cx,
            captionY,
            textMaxW,
            15
          );
        } else if (curSqi.status === 'STALE') {
          ctx.fillStyle = dark ? '#fcd34d' : '#b45309';
          drawCenteredWrappedText(
            ctx,
            t(
              'Heartbeat signal paused — waiting for fresh beats',
              'Signal stale (>8 s since last beat) · awaiting fresh RR packet',
              'Telemetry feed stalled (>8 s) · waiting for live cardiac ticks'
            ),
            cx,
            captionY,
            textMaxW,
            15
          );
        } else {
          ctx.fillStyle = dark ? '#cbd5e1' : '#334155';
          drawCenteredWrappedText(
            ctx,
            t(
              'Rest your gaze on the dot (or close your eyes), then press Start',
              'Fixate the dot · press Start Protocol',
              'Maintain steady gaze on fixation point · press Start Protocol'
            ),
            cx,
            captionY,
            textMaxW,
            15
          );
        }
      } else if (ph === 'COMPLETE') {
        ctx.fillStyle = dark ? '#fcd34d' : '#b45309';
        drawCenteredWrappedText(
          ctx,
          t(
            'All done. Your results are unlocked below.',
            'Session complete · results unsealed',
            'Protocol complete · blinded epoch averages unsealed'
          ),
          cx,
          captionY,
          textMaxW,
          15
        );
      } else {
        const label =
          ph === 'BASELINE'
            ? t('Resting', 'BASELINE', 'BASELINE')
            : ph === 'ANTICIPATION'
              ? t('Waiting for the picture', 'PRE-STIMULUS (BLIND)', 'ANTICIPATION (BLIND)')
              : t('Settling', 'COOLDOWN', 'JITTERED COOLDOWN');
        ctx.fillStyle =
          ph === 'ANTICIPATION'
            ? dark
              ? '#fcd34d'
              : '#b45309'
            : dark
              ? '#e2e8f0'
              : '#1e293b';
        const remSec = Math.max(0, Math.ceil((phaseEndRef.current - now) / 1000));
        ctx.fillText(`${label} · ${remSec}s`, cx, captionY);
        ctx.fillStyle = dark ? '#94a3b8' : '#64748b';
        ctx.font = '11px monospace';
        ctx.fillText(
          `${t('Picture', 'Trial', 'Trial')} ${trialIdxRef.current + 1} / ${settingsRef.current.plannedTrials}`,
          cx,
          20
        );
      }
    },
    [isDarkMode, t]
  );

  // --- Epoch chart (60 fps fluid monotone splines + ±1 SE bands; Dark + Light adaptive) ---
  const drawChart = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      const dark = isDarkMode;
      ctx.fillStyle = dark ? '#070a10' : '#f8fafc';
      ctx.fillRect(0, 0, width, height);

      const padL = 48;
      const padR = 16;
      const padT = 30;
      const padB = 30;
      const plotW = Math.max(40, width - padL - padR);
      const plotH = Math.max(40, height - padT - padB);
      const xOf = (tSec: number) =>
        padL + ((tSec - EPOCH_START) / (EPOCH_END - EPOCH_START)) * plotW;

      const st = chartStateRef.current;
      const textMaxW = Math.max(120, width - 36);

      ctx.textAlign = 'center';
      ctx.font = width < 380 ? '11px monospace' : '12px monospace';
      if (st.hideResults) {
        ctx.fillStyle = dark ? '#94a3b8' : '#475569';
        drawCenteredWrappedText(
          ctx,
          t(
            'Results stay hidden until all pictures are done, so you cannot be swayed mid-run.',
            `Sealed · results unlock at ${st.plannedTrials}/${st.plannedTrials} trials`,
            `Blinded ledger sealed until planned N=${st.plannedTrials} completes`
          ),
          width / 2,
          height / 2 - 4,
          textMaxW,
          16
        );
        return;
      }

      const bundle = st.bundle;
      if (!bundle || bundle.nCalm + bundle.nArousing === 0) {
        ctx.fillStyle = dark ? '#94a3b8' : '#475569';
        drawCenteredWrappedText(
          ctx,
          t(
            'Run a session to see your average heart curve.',
            'No clean trials yet · run a session to build the epoch average',
            'Awaiting artifact-clean epochs to construct grand-average ΔHR curves'
          ),
          width / 2,
          height / 2 - 4,
          textMaxW,
          16
        );
        return;
      }

      // Step fluid springs toward pre-cached epoch curve bins (outside-loop DSP, zero per-frame allocations)
      const nBins = EPOCH_TIMES.length;
      const targets = st.targets;
      if (!targets) return;
      const calmTarget = targets.calm;
      const arousTarget = targets.arousing;
      const safeDt = Math.min(0.1, Math.max(0.001, dt || 1 / 60));

      if (bundle.nCalm > 0) {
        calmMeanFluidRef.current.step(EPOCH_TIMES, calmTarget.mArr, safeDt);
        calmSeFluidRef.current.step(EPOCH_TIMES, calmTarget.sArr, safeDt);
      } else {
        calmMeanFluidRef.current.reset();
        calmSeFluidRef.current.reset();
      }
      if (bundle.nArousing > 0) {
        arousMeanFluidRef.current.step(EPOCH_TIMES, arousTarget.mArr, safeDt);
        arousSeFluidRef.current.step(EPOCH_TIMES, arousTarget.sArr, safeDt);
      } else {
        arousMeanFluidRef.current.reset();
        arousSeFluidRef.current.reset();
      }

      const desiredYMax = Math.max(2, Math.ceil(bundle.maxAbs * 1.12));
      const rate = desiredYMax > yCeilingRef.current ? 5.5 : 1.8;
      yCeilingRef.current += (desiredYMax - yCeilingRef.current) * (1 - Math.exp(-rate * safeDt));
      const yMax = Math.max(1.5, yCeilingRef.current);
      const yOf = (v: number) => padT + plotH * 0.5 - (v / yMax) * (plotH * 0.48);

      // Phase shading
      ctx.fillStyle = dark ? 'rgba(245, 158, 11, 0.08)' : 'rgba(245, 158, 11, 0.10)';
      ctx.fillRect(xOf(-ANTICIPATION_SEC), padT, xOf(0) - xOf(-ANTICIPATION_SEC), plotH);
      ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.06)' : 'rgba(15, 23, 42, 0.04)';
      ctx.fillRect(xOf(0), padT, xOf(EPOCH_END) - xOf(0), plotH);

      // Vertical time grid
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.09)';
      ctx.lineWidth = 1;
      for (let s = EPOCH_START; s <= EPOCH_END; s += 3) {
        ctx.beginPath();
        ctx.moveTo(xOf(s), padT);
        ctx.lineTo(xOf(s), padT + plotH);
        ctx.stroke();
      }

      // Baseline zero line
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.38)' : 'rgba(15, 23, 42, 0.30)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, yOf(0));
      ctx.lineTo(width - padR, yOf(0));
      ctx.stroke();
      ctx.setLineDash([]);

      // Stimulus reveal marker (t = 0 s)
      ctx.strokeStyle = dark ? 'rgba(252, 211, 77, 0.65)' : 'rgba(217, 119, 6, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(xOf(0), padT);
      ctx.lineTo(xOf(0), padT + plotH);
      ctx.stroke();

      // Axis labels
      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.font = '10px monospace';
      ctx.textAlign = 'right';
      const yLbl = yMax >= 10 ? yMax.toFixed(0) : yMax.toFixed(1);
      ctx.fillText(`+${yLbl}`, padL - 6, padT + 9);
      ctx.fillText('0', padL - 6, yOf(0) + 3);
      ctx.fillText(`-${yLbl}`, padL - 6, padT + plotH);

      ctx.save();
      ctx.translate(13, padT + plotH / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillText(t('heart change (bpm)', 'ΔHR vs baseline (bpm)', 'ΔHR (bpm)'), 0, 0);
      ctx.restore();

      ctx.textAlign = 'center';
      for (let s = EPOCH_START; s <= EPOCH_END; s += 3) {
        ctx.fillText(`${s > 0 ? '+' : ''}${s}s`, xOf(s), height - 10);
      }

      // Top window markers (adaptive spacing so reveal & blind-window labels never collide)
      ctx.fillStyle = dark ? '#fde68a' : '#92400e';
      ctx.fillText(t('picture', 'reveal', 'reveal (0s)'), xOf(0), padT - 10);
      ctx.fillStyle = dark ? '#fbbf24' : '#b45309';
      const blindLbl =
        plotW < 300
          ? t('wait', 'blind', 'blind')
          : t('waiting window', 'blind window', 'pre-stimulus blind');
      ctx.fillText(blindLbl, xOf(-ANTICIPATION_SEC / 2), padT - 10);

      // Draw monotone-cubic spline curves + smooth ±1 SE ribbons over contiguous valid spans
      const drawFluidSpline = (
        meanFluid: SpectrumFluid,
        seFluid: SpectrumFluid,
        validMask: Uint8Array,
        strokeColor: string,
        bandColor: string
      ) => {
        if (!meanFluid.ready) return;
        let idx = 0;
        while (idx < nBins) {
          if (!validMask[idx]) {
            idx++;
            continue;
          }
          const start = idx;
          while (idx < nBins && validMask[idx]) idx++;
          const count = idx - start;
          if (count < 2) continue;

          const xs = splineXsBufRef.current;
          const ym = splineYmBufRef.current;
          const yHi = splineYHiBufRef.current;
          const yLo = splineYLoBufRef.current;

          for (let j = 0; j < count; j++) {
            const k = start + j;
            const mVal = meanFluid.values[k];
            const sVal = seFluid.ready ? Math.max(0, seFluid.values[k]) : 0;
            xs[j] = xOf(EPOCH_TIMES[k]);
            ym[j] = yOf(mVal);
            yHi[j] = yOf(mVal + sVal);
            yLo[j] = yOf(mVal - sVal);
          }

          // Smooth ±1 SE ribbon bounded by forward + reverse monotone splines
          ctx.fillStyle = bandColor;
          ctx.beginPath();
          traceMonotoneSpline(ctx, xs, yHi, count, false);
          traceMonotoneSplineReverse(ctx, xs, yLo, count, true);
          ctx.closePath();
          ctx.fill();

          // Smooth mean curve
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          traceMonotoneSpline(ctx, xs, ym, count, false);
          ctx.stroke();
        }
      };

      const calmColor = dark ? '#22d3ee' : '#0891b2';
      const calmBand = dark ? 'rgba(34, 211, 238, 0.16)' : 'rgba(8, 145, 178, 0.15)';
      const arousColor = dark ? '#fb7185' : '#e11d48';
      const arousBand = dark ? 'rgba(251, 113, 133, 0.16)' : 'rgba(225, 29, 72, 0.14)';

      if (bundle.nCalm > 0) {
        drawFluidSpline(calmMeanFluidRef.current, calmSeFluidRef.current, calmTarget.valid, calmColor, calmBand);
      }
      if (bundle.nArousing > 0) {
        drawFluidSpline(arousMeanFluidRef.current, arousSeFluidRef.current, arousTarget.valid, arousColor, arousBand);
      }

      // Dynamic zero-overlap legend measured from actual string widths
      ctx.font = '10px monospace';
      ctx.textAlign = 'left';
      const legendItems: { dot?: string; text: string; color: string }[] = [
        {
          dot: calmColor,
          text: t(`Calm (${bundle.nCalm})`, `Calm n=${bundle.nCalm}`, `Calm n=${bundle.nCalm}`),
          color: calmColor
        },
        {
          dot: arousColor,
          text: t(
            `Startling (${bundle.nArousing})`,
            `Arousing n=${bundle.nArousing}`,
            `Arousing n=${bundle.nArousing}`
          ),
          color: arousColor
        },
        {
          text: t('band = typical spread', 'band = +/-1 SE', 'ribbon = +/-1 SE'),
          color: dark ? '#94a3b8' : '#64748b'
        }
      ];

      let lx = padL + 8;
      let ly = padT + 12;
      const maxLegendX = width - padR - 4;
      for (const item of legendItems) {
        const dotSpace = item.dot ? 10 : 0;
        const itemW = dotSpace + ctx.measureText(item.text).width;
        if (lx + itemW > maxLegendX && lx > padL + 8) {
          lx = padL + 8;
          ly += 13;
        }
        if (item.dot) {
          ctx.beginPath();
          ctx.arc(lx + 3, ly - 3, 3, 0, Math.PI * 2);
          ctx.fillStyle = item.dot;
          ctx.fill();
        }
        ctx.fillStyle = item.color;
        ctx.fillText(item.text, lx + dotSpace, ly);
        lx += itemW + 14;
      }
    },
    [isDarkMode, t]
  );

  // --- Tri-Lens header & coaching copy ---
  const inferentialShown = Boolean(comparison && statWarmup.inferentialReady);
  const headerValue = isRunning
    ? `${currentTrialIdx + 1}/${settings.plannedTrials}`
    : inferentialShown
      ? comparison!.cohenD.toFixed(2)
      : sqi.status === 'WARMING_UP'
        ? `${sqi.cleanBeats}/${sqi.warmupTarget}`
        : oracle.nextBeatMs > 0 && sqi.hasLiveSignal
          ? `${Math.round(oracle.nextBeatMs)} ms`
          : '--';

  const headerLabel = isRunning
    ? t('Picture', 'Trial', 'Trial')
    : inferentialShown
      ? t('Effect', "Cohen's d", "Cohen's d")
      : sqi.status === 'WARMING_UP'
        ? t('Warming up', 'Warmup', 'Warmup')
        : t('Next beat gap', 'Next RR', 'Forecast RR');

  const coachingCue = (() => {
    if (sqi.status === 'NO_SIGNAL' && !isRunning) {
      return t(
        'Connect your heart sensor (or try Demo Mode) first. This test needs live beat-to-beat timing.',
        'No live RR stream. Connect Polar H10 (or Demo Mode for practice) to run beat-accurate trials.',
        'Awaiting live beat-to-beat RR telemetry before initiating blinded anticipatory windows.'
      );
    }
    if (sqi.status === 'STALE' && !isRunning) {
      return t(
        'Your heartbeat stream has paused for more than 8 seconds. Check the strap before starting.',
        'RR stream stale (>8 s since last beat). Confirm live sensor delivery before starting a session.',
        'RR telemetry stalled (>8 s). Restore continuous R-peak streaming before running trials.'
      );
    }
    if (sqi.status === 'NOISY_SQI') {
      return t(
        'Your heart signal is jumpy right now, so trials are guarded against bad readings. Sit still and check strap contact.',
        `SQI artifact gate active (${sqi.artifactPct}% artifacts / rejected epoch). Affected trials are excluded automatically.`,
        `SQI gate engaged (${sqi.artifactPct}% artifacts). Corrupted windows are quarantined from epoch grand averages.`
      );
    }
    if (sqi.status === 'WARMING_UP' && !isRunning) {
      return t(
        `Collecting ${sqi.warmupTarget} steady heartbeats before unlocking Start (${sqi.cleanBeats}/${sqi.warmupTarget}).`,
        `Signal warmup: ${sqi.cleanBeats}/${sqi.warmupTarget} artifact-free beats needed before starting baseline.`,
        `Beat-buffer warmup (${sqi.cleanBeats}/${sqi.warmupTarget} clean beats) before blind window calibration.`
      );
    }
    if (phase === 'ANTICIPATION') {
      return t(
        'Stay still. The picture has not been picked yet; it is chosen by a coin flip the instant it appears.',
        `Trial ${currentTrialIdx + 1}/${settings.plannedTrials}: ${ANTICIPATION_SEC} s blind window. Valence is drawn by crypto coin flip at reveal.`,
        `Trial ${currentTrialIdx + 1}/${settings.plannedTrials}: ${ANTICIPATION_SEC} s pre-stimulus window. Unbiased crypto draw executes at t=0 s.`
      );
    }
    if (isRunning) {
      return t(
        'Breathe naturally and sit still. Gaps between rounds vary so you cannot predict the next picture.',
        `Baseline ${settings.baselineSec} s -> ${ANTICIPATION_SEC} s blind -> ${STIMULUS_SEC} s reveal -> jittered ${COOLDOWN_MIN_SEC}-${COOLDOWN_MAX_SEC} s cooldown. ${settings.sealed ? 'Results sealed until planned N.' : 'Unsealed run: beware optional stopping.'}`,
        `Protocol cycle: ${settings.baselineSec} s base -> ${ANTICIPATION_SEC} s blind -> ${STIMULUS_SEC} s reveal -> ${COOLDOWN_MIN_SEC}-${COOLDOWN_MAX_SEC} s jittered recovery.`
      );
    }
    if (comparison && !statWarmup.inferentialReady) {
      return t(
        `Too early to call: ${statWarmup.totalClean} clean pictures so far. Finish at least ${statWarmup.minTotalRequired} (with ${statWarmup.minGroupRequired} of each kind) before trusting chance scores.`,
        `Statistical warmup gate: ${statWarmup.totalClean}/${statWarmup.minTotalRequired} clean trials (${statWarmup.nArousing} Arousing / ${statWarmup.nCalm} Calm; need >=${statWarmup.minGroupRequired} per group before interpreting p-values).`,
        `Underpowered warmup (${statWarmup.totalClean}/${statWarmup.minTotalRequired} clean trials; ${statWarmup.nArousing}A/${statWarmup.nCalm}C). Inferential p-values unlock at >=${statWarmup.minGroupRequired} per valence.`
      );
    }
    if (comparison && statWarmup.inferentialReady) {
      const fluke = comparison.pPerm ?? comparison.pWelch;
      if (isIntuitive) {
        return fluke < 0.05
          ? `Your heart shifted differently before startling pictures than calm ones (about a ${Math.max(1, Math.round(fluke * 100))}% fluke chance). Repeat across more rounds before trusting it.`
          : 'So far your heart before each picture looks similar for calm and startling ones, matching pure chance.';
      }
      return `Welch t(${comparison.df.toFixed(1)}) = ${comparison.t.toFixed(2)}, p = ${fmtP(comparison.pWelch)}; permutation p = ${comparison.pPerm !== null ? fmtP(comparison.pPerm) : '--'}; d = ${comparison.cohenD.toFixed(2)} [${comparison.dCiLow.toFixed(2)}, ${comparison.dCiHigh.toFixed(2)}].`;
    }
    return t(
      'Each round: rest, wait 5 seconds, then a calm or startling picture appears at random. We check if your heart reacts early.',
      `Each trial: ${settings.baselineSec} s baseline, ${ANTICIPATION_SEC} s blind pre-stimulus window, ${STIMULUS_SEC} s reveal. ΔHR uses beat-accurate RR with ectopic and SQI rejection.`,
      `Pre-fixed ${settings.baselineSec} s baseline and ${ANTICIPATION_SEC} s blind window with independent crypto randomization and deterministic 10,000-shuffle permutation control.`
    );
  })();

  const idle = !isRunning;
  const effectiveAudioOn = audioOn && !masterMuted;

  // Theme-adaptive surface helpers
  const borderCls = isDarkMode ? 'border-slate-800/80' : 'border-slate-200';
  const tableHeadCls = isDarkMode
    ? 'bg-slate-900/85 text-slate-400 border-b border-slate-800'
    : 'bg-slate-100 text-slate-600 border-b border-slate-200';
  const tableDivideCls = isDarkMode ? 'divide-y divide-slate-800/60' : 'divide-y divide-slate-200';

  const powerTierLabel = (() => {
    switch (statWarmup.stage) {
      case 'INSUFFICIENT_GROUPS':
        return t(
          `Warmup: need 2+ calm & 2+ startling (${statWarmup.nArousing} startling, ${statWarmup.nCalm} calm)`,
          `Warmup: need >=2 Arousing & >=2 Calm (${statWarmup.nArousing}A / ${statWarmup.nCalm}C)`,
          `Warmup: ${statWarmup.nArousing}A / ${statWarmup.nCalm}C (min 2/group)`
        );
      case 'PRELIMINARY':
        return t(
          `Warmup: ${statWarmup.totalClean}/10 clean pictures (need 5 of each for chance tests)`,
          `Statistical warmup: ${statWarmup.totalClean}/10 clean (${statWarmup.nArousing}A/${statWarmup.nCalm}C · need >=5 each)`,
          `Inferential gate: ${statWarmup.totalClean}/10 (${statWarmup.nArousing}A/${statWarmup.nCalm}C · min 5/arm)`
        );
      case 'PILOT':
        return t(
          `Pilot size (${statWarmup.totalClean} clean pictures · wide margin of error)`,
          `Pilot power (N=${statWarmup.totalClean} · wide 95% CIs)`,
          `Pilot N=${statWarmup.totalClean} (underpowered for d ~ 0.25)`
        );
      case 'EXPLORATORY':
        return t(
          `Medium sample (${statWarmup.totalClean} clean pictures · aim for 100+ pooled)`,
          `Exploratory power (N=${statWarmup.totalClean} · target N>=100 pooled)`,
          `Exploratory N=${statWarmup.totalClean} (d ~ 0.25 reaches ~80% power near N>=100)`
        );
      case 'POWERED':
        return t(
          `Strong pooled sample (${statWarmup.totalClean} clean pictures)`,
          `Adequately powered pooled sample (N=${statWarmup.totalClean})`,
          `Powered dataset (N=${statWarmup.totalClean} clean hardware trials)`
        );
    }
  })();

  const startButtonDisabledReason = (() => {
    if (sqi.status === 'NO_SIGNAL') return t('Connect a heart sensor or Demo Mode first', 'Connect a heart sensor or Demo Mode first');
    if (sqi.status === 'STALE') return t('Waiting for fresh heartbeats (>8 s stale)', 'Signal stale (>8 s) · waiting for fresh RR beats');
    if (sqi.status === 'NOISY_SQI') return t('Wait for noisy signal to settle before starting', 'SQI gate active (>20% artifact / epoch rejected)');
    if (sqi.status === 'WARMING_UP') return t(`Warming up (${sqi.cleanBeats}/${sqi.warmupTarget} steady beats)`, `Warmup ${sqi.cleanBeats}/${sqi.warmupTarget} clean beats`);
    return t('Start a round of surprise pictures', 'Start a blinded coin-flip session');
  })();

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Fair Coin-Flip Heart Reaction Test',
        empirical: 'Pre-Stimulus Anticipatory HRV Lab'
      }}
      subtitle={{
        intuitive: 'Blinded coin-flip experiment testing whether your heart shifts before a random cue vs. chance',
        empirical: '10,000-Permutation Null Control · Crypto Coin-Flip · Surrogate Cardiac-Phase Assay'
      }}
      icon={<Eye size={16} />}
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
      audioOverride={{
        active: effectiveAudioOn,
        onToggle: handleToggleAudio,
        onStop: handleStopAudio,
        reportInRail: effectiveAudioOn && isRunning,
        onPreempt: handleStopAudio,
        buttonLabel: t('Trial Sounds', 'Eyes-Closed Audio', 'Acoustic Cues'),
        profileLabel: t('Trial Sounds', 'Pre-Stimulus Cues', 'Blind Acoustic Protocol'),
        tuningSummary: masterMuted
          ? 'Master muted'
          : effectiveAudioOn
            ? `Vol ${Math.round(settings.volume * 100)}% · 396 Hz anchor · Calm / Whoosh`
            : 'Opt-in off'
      }}
      headerContent={
        <div className="flex items-center gap-2 min-w-0">
          <HeaderStatusReadout
            label={headerLabel}
            value={headerValue}
            accentColor={
              sqi.signalNoisy
                ? '#f43f5e'
                : isRunning || inferentialShown
                  ? '#f59e0b'
                  : '#22d3ee'
            }
          />
        </div>
      }
      coachingPrefix={{
        intuitive: 'Heart Hunch Test',
        empirical: 'Anticipatory HRV'
      }}
      coachingAccentColor="#f59e0b"
      coachingCue={coachingCue}
    >
      <div className="flex flex-col gap-4 min-w-0">
        {/* Protocol toolbar */}
        <ModuleActionStrip
          left={
            <>
              {idle ? (
                <ActionToggleButton
                  active={sqi.canStartProtocol}
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  onClick={startProtocol}
                  disabled={!sqi.canStartProtocol}
                  icon={<Play size={12} />}
                  label={
                    sqi.status === 'WARMING_UP'
                      ? t(
                          `Warming ${sqi.cleanBeats}/${sqi.warmupTarget}`,
                          `Warmup ${sqi.cleanBeats}/${sqi.warmupTarget}`
                        )
                      : phase === 'COMPLETE'
                        ? t('Go again', 'New Session', 'New Assay')
                        : t('Start', 'Start Protocol', 'Start Assay')
                  }
                  title={startButtonDisabledReason}
                />
              ) : (
                <ActionToggleButton
                  active
                  accent="rose"
                  isDarkMode={isDarkMode}
                  onClick={stopProtocol}
                  icon={<Square size={11} />}
                  label={`${t('Stop', 'Abort', 'Abort')} ${currentTrialIdx + 1}/${settings.plannedTrials}`}
                  title={t(
                    'Stop now. Partial rounds are never pooled into totals.',
                    'Abort: partial sessions are excluded from pooled statistics'
                  )}
                />
              )}

              <ActionSegmentedControl
                value={settings.plannedTrials}
                onChange={v => idle && updateSettings({ plannedTrials: v })}
                options={[
                  { value: 10 as const, label: '10' },
                  { value: 20 as const, label: '20' },
                  { value: 30 as const, label: '30' }
                ]}
                accent="cyan"
                isDarkMode={isDarkMode}
                ariaLabel={t('How many pictures', 'Planned trial count')}
              />

              <ActionSegmentedControl
                value={settings.baselineSec}
                onChange={v => idle && updateSettings({ baselineSec: v })}
                options={[
                  { value: 6 as const, label: '6s' },
                  { value: 8 as const, label: '8s' },
                  { value: 10 as const, label: '10s' }
                ]}
                accent="cyan"
                isDarkMode={isDarkMode}
                ariaLabel={t('Rest time before each picture', 'Baseline duration')}
              />

              <ActionToggleButton
                active={settings.sealed}
                accent="amber"
                isDarkMode={isDarkMode}
                disabled={!idle}
                onClick={() => updateSettings({ sealed: !settings.sealed })}
                icon={settings.sealed ? <Lock size={12} /> : <Unlock size={12} />}
                label={
                  settings.sealed
                    ? t('Results hidden', 'Sealed', 'Blinded Ledger')
                    : t('Results shown', 'Unsealed', 'Open Ledger')
                }
                title={t(
                  'Hide results until the round is done so you cannot stop early when it looks good',
                  'Sealed hides results until planned N completes (prevents optional stopping bias)'
                )}
              />

              <ActionToggleButton
                active={settings.cardiacPhaseGating && canTagCardiacPhase}
                accent="violet"
                isDarkMode={isDarkMode}
                disabled={!canTagCardiacPhase}
                onClick={() =>
                  canTagCardiacPhase &&
                  updateSettings({ cardiacPhaseGating: !settings.cardiacPhaseGating })
                }
                icon={<FlaskConical size={12} />}
                label={
                  !canTagCardiacPhase
                    ? t('Beat Timing (ECG only)', 'ECG Phase Tagging (PMD)', 'ec-Systole Gate (PMD)')
                    : settings.cardiacPhaseGating
                      ? t('Beat Timing On', 'ECG Phase Tagging On', 'ec-Systole Gate On')
                      : t('Beat Timing', 'ECG Phase Tagging', 'ec-Systole Gate')
                }
                title={
                  canTagCardiacPhase
                    ? t(
                        'Checks whether pictures shown during the squeeze vs rest part of a heartbeat act differently',
                        'Tag reveal onset by cardiac phase (ec-Systole R+180-320 ms vs ec-Diastole) with surrogate-heartbeat null control'
                      )
                    : t(
                        'Needs a live Polar H10 ECG stream for exact heartbeat timing',
                        'Requires Polar H10 PMD ECG: BLE HRS packet jitter scrambles R-peak offset timing (rOffsetMs)'
                      )
                }
              />

              <ActionToggleButton
                active={effectiveAudioOn}
                accent="emerald"
                isDarkMode={isDarkMode}
                onClick={handleToggleAudio}
                icon={masterMuted ? <VolumeX size={12} /> : <Headphones size={12} />}
                label={
                  masterMuted
                    ? t('Sounds (Muted)', 'Audio (Master Muted)', 'Audio (Muted)')
                    : t('Sounds', 'Eyes-Closed Audio', 'Acoustic Cues')
                }
                title={t(
                  'Soft chime for calm pictures, short whoosh for startling ones. Always off until you turn it on.',
                  'Opt-in soft swell for Calm and band-passed whoosh for Arousing. Synced to global master mute.'
                )}
              />

              {effectiveAudioOn && (
                <ActionRangeControl
                  label={t('Volume', 'Cue Vol', 'Gain')}
                  value={Math.round(settings.volume * 100)}
                  min={0}
                  max={100}
                  step={5}
                  valueLabel={`${Math.round(settings.volume * 100)}%`}
                  onChange={v => updateSettings({ volume: v / 100 })}
                  accent="emerald"
                  isDarkMode={isDarkMode}
                />
              )}

              <ActionToggleButton
                active={experimental}
                accent="violet"
                isDarkMode={isDarkMode}
                onClick={() => setExperimental(v => !v)}
                icon={<FlaskConical size={12} />}
                label={t('Try camera', 'Experimental', 'Exploratory')}
                title={t(
                  'Show an exploratory camera check of eye darkness',
                  'Show exploratory webcam pupil-darkness proxy'
                )}
              />
              {experimental && (
                <ActionToggleButton
                  active={pupilActive}
                  accent="violet"
                  isDarkMode={isDarkMode}
                  onClick={togglePupillometry}
                  icon={pupilActive ? <CameraOff size={12} /> : <Camera size={12} />}
                  label={
                    pupilActive
                      ? `${t('Eye check', 'Pupil proxy')} ${pupilRadiusProxy ?? '--'}`
                      : t('Eye check', 'Pupil proxy')
                  }
                  title={t(
                    'Counts dark pixels in the middle of the webcam view. Exploratory only.',
                    'Dark-pixel count in the centre of the webcam frame. Not a validated pupil measure.'
                  )}
                />
              )}
            </>
          }
          right={
            sessions.length > 0 ? (
              <>
                <ActionToggleButton
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  onClick={() => exportLog('csv')}
                  icon={<Download size={12} />}
                  label={t('Save table', 'CSV')}
                />
                <ActionToggleButton
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  onClick={() => exportLog('json')}
                  icon={<Download size={12} />}
                  label={t('Save data', 'JSON')}
                />
                <ActionToggleButton
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  onClick={exportPng}
                  icon={<ImageIcon size={12} />}
                  label={t('Save picture', 'PNG')}
                  title={t('Save the curve chart as an image', 'Export epoch average chart as PNG')}
                />
                <ActionToggleButton
                  accent="rose"
                  active={confirmClear}
                  isDarkMode={isDarkMode}
                  disabled={!idle}
                  onClick={clearAll}
                  icon={<Trash2 size={12} />}
                  label={
                    confirmClear
                      ? t('Really delete all?', 'Confirm clear all?')
                      : t('Delete all', 'Clear')
                  }
                  title={t(
                    'Delete every saved round (asks twice)',
                    'Delete all saved sessions (two-step confirm)'
                  )}
                />
              </>
            ) : undefined
          }
        />

        {/* Status, SQI & Persistence Guard Banners (Dark + Light adaptive) */}
        {sqi.signalNoisy && (
          <div
            role="status"
            className={`flex items-start gap-2 text-[11px] font-mono rounded-lg px-3 py-2 border ${
              isDarkMode
                ? 'text-rose-200 bg-rose-950/35 border-rose-500/40'
                : 'text-rose-900 bg-rose-50 border-rose-300'
            }`}
          >
            <ShieldAlert size={14} className="shrink-0 mt-0.5 text-rose-500" />
            <span className="leading-snug">
              {t(
                `Sensor quality dropped (${sqi.artifactPct}% artifacts). Sit still and wet/snug your chest strap — noisy trials are automatically skipped so your totals stay honest.`,
                `SQI Artifact Gate Active (${epochRejected ? 'epoch rejected' : `${sqi.artifactPct}% artifacts > 20%`}). Oracle scoring is paused and any trial spanning degraded SQI is automatically excluded.`,
                `SQI Guard Engaged (${epochRejected ? 'epoch rejected' : `${sqi.artifactPct}% artifact rate`}). Corrupted windows are quarantined from grand-average ΔHR and surrogate tests.`
              )}
            </span>
          </div>
        )}

        {(isSimulating || isConnected === false) && (
          <div
            className={`flex items-start gap-2 text-[11px] font-mono rounded-lg px-3 py-1.5 border ${
              isDarkMode
                ? 'text-amber-200/95 bg-amber-950/30 border-amber-500/35'
                : 'text-amber-900 bg-amber-50 border-amber-300'
            }`}
          >
            <AlertTriangle size={13} className="shrink-0 mt-0.5 text-amber-500" />
            <span className="leading-snug">
              {isSimulating
                ? t(
                    'Demo Mode active — runs stay temporary for this visit and are never saved to your real heart-sensor history or totals.',
                    'Simulator active — runs are session-only (MODEL provenance), blocked from localStorage persistence, and excluded from pooled hardware statistics.',
                    'Synthetic simulator feed active — runs are quarantined from localStorage persistence and real-hardware pooled assays.'
                  )
                : t(
                    'Heart sensor not connected — local history saving is paused until live hardware connects.',
                    'Hardware disconnected (isConnected=false) — localStorage persistence and pooled hardware statistics are locked until live hardware connects.',
                    'No verified hardware link — persistence guard blocks writing unverified runs to the hardware ledger.'
                  )}
            </span>
          </div>
        )}

        {dockedBreath?.isRunning && (
          <div
            className={`text-[11px] font-mono rounded-lg px-3 py-1.5 border ${
              isDarkMode
                ? 'text-cyan-200/90 bg-cyan-950/25 border-cyan-500/30'
                : 'text-cyan-900 bg-cyan-50 border-cyan-300'
            }`}
          >
            {t(
              `Central Breathing Guide is running (${dockedBreath.metaText || 'active'}). Keep breathing the same way across every picture so timing stays fair.`,
              `Central Breath Pacer active (${dockedBreath.metaText || 'running'}). Paced RSA alters baseline HR swings; keep pacing consistent or pause it for spontaneous-breathing runs.`,
              `Unified Breath Pacer active (${dockedBreath.metaText || 'running'}). Note respiratory phase-locking confound when interpreting pre-stimulus ΔHR.`
            )}
          </div>
        )}

        {statusNotice && (
          <div
            role="status"
            className={`text-[11px] font-mono rounded-lg px-3 py-1.5 border ${
              statusNotice.tone === 'rose'
                ? isDarkMode
                  ? 'text-rose-200 bg-rose-950/35 border-rose-500/35'
                  : 'text-rose-900 bg-rose-50 border-rose-300'
                : statusNotice.tone === 'cyan'
                  ? isDarkMode
                    ? 'text-cyan-200 bg-cyan-950/30 border-cyan-500/35'
                    : 'text-cyan-900 bg-cyan-50 border-cyan-300'
                  : isDarkMode
                    ? 'text-amber-200 bg-amber-950/30 border-amber-500/35'
                    : 'text-amber-900 bg-amber-50 border-amber-300'
            }`}
          >
            {statusNotice.text}
          </div>
        )}

        {!canTagCardiacPhase && settings.cardiacPhaseGating && (
          <div
            className={`text-[11px] font-mono rounded-lg px-3 py-1.5 border ${
              isDarkMode
                ? 'text-slate-300 bg-slate-900/70 border-slate-700/70'
                : 'text-slate-700 bg-slate-100 border-slate-300'
            }`}
          >
            {t(
              'Beat-timing tagging needs a live Polar H10 ECG stream for millisecond accuracy.',
              'ECG Phase Tagging requires Polar H10 PMD ECG (BLE HRS packet jitter scrambles R-peak offset timing).',
              'ec-Systole/ec-Diastole phase tagging requires 130 Hz PMD ECG (BLE HRS latency invalidates R+180-320 ms gating).'
            )}
          </div>
        )}

        {experimental && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono rounded-lg px-3 py-1.5 border ${
              isDarkMode
                ? 'text-violet-200/90 bg-violet-950/25 border-violet-500/30'
                : 'text-violet-900 bg-violet-50 border-violet-300'
            }`}
          >
            <span className="leading-snug">
              {t(
                'Exploratory only: the eye check counts dark spots in the middle of your camera. Room light and movement change it easily.',
                'Exploratory: the webcam pupil proxy counts dark pixels in frame centre. Ambient light and movement dominate it; treat any slope as exploratory only.',
                'Exploratory optical proxy: central dark-pixel fraction is uncalibrated and confounded by illumination.'
              )}
            </span>
            <span
              className={`inline-flex items-center gap-1 text-[9px] uppercase tracking-wider shrink-0 ${
                isDarkMode ? 'text-amber-400' : 'text-amber-700'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" aria-hidden="true" />
              Exploratory
            </span>
          </div>
        )}

        {pupilError && (
          <div
            className={`text-xs font-mono rounded-lg px-3 py-1.5 border ${
              isDarkMode
                ? 'text-rose-300 bg-rose-950/35 border-rose-500/35'
                : 'text-rose-800 bg-rose-50 border-rose-300'
            }`}
          >
            {pupilError}
          </div>
        )}
        <video ref={videoRef} className="hidden" muted playsInline />

        {/* Stimulus / fixation stage (60 fps fluid progress arc, Focus Theater visibility aware) */}
        <div className={`w-full h-44 rounded-xl overflow-hidden border ${borderCls}`}>
          <CanvasStage
            onDraw={drawStage}
            mode={isRunning || sqi.hasLiveSignal ? 'continuous' : 'ondemand'}
            redrawKey={`${phase}-${sqi.status}-${sqi.cleanBeats}-${isIntuitive}-${isDarkMode}`}
            maxFps={60}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel={t(
              'Picture screen',
              'Pre-stimulus fixation and stimulus viewport',
              'Blinded fixation and still-stimulus viewport'
            )}
          />
        </div>

        {/* Scope selector + statistical warmup/power strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <ActionSegmentedControl
              value={scope}
              onChange={v => setScope(v)}
              options={[
                { value: 'session' as const, label: t('This session', 'Session', 'Active Session') },
                {
                  value: 'all' as const,
                  label: t(
                    `All real finished (${completedSessions.length})`,
                    `Pooled hardware (${completedSessions.length})`,
                    `Pooled hardware (${completedSessions.length})`
                  )
                }
              ]}
              accent="amber"
              isDarkMode={isDarkMode}
              ariaLabel={t('Which rounds to count', 'Analysis scope')}
            />
            <span
              className={`text-[11px] font-mono ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}
            >
              {t(
                `${scopeTrials.length} pictures · ${excludedCount} skipped (bad reading)`,
                `${scopeTrials.length} trials · ${excludedCount} excluded (SQI / coverage)`,
                `${scopeTrials.length} epochs · ${excludedCount} quarantined`
              )}
            </span>
          </div>

          {!hideResults && scopeTrials.length > 0 && (
            <span
              className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                statWarmup.inferentialReady
                  ? isDarkMode
                    ? 'border-emerald-500/30 bg-emerald-950/25 text-emerald-300'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  : isDarkMode
                    ? 'border-amber-500/30 bg-amber-950/25 text-amber-300'
                    : 'border-amber-300 bg-amber-50 text-amber-800'
              }`}
            >
              {powerTierLabel}
            </span>
          )}
        </div>

        {/* Epoch average chart (60 fps fluid monotone cubic splines + ±1 SE bands) */}
        <div ref={chartWrapRef} className={`w-full h-56 rounded-xl overflow-hidden border ${borderCls}`}>
          <CanvasStage
            onDraw={drawChart}
            mode={curvesBundle && curvesBundle.nCalm + curvesBundle.nArousing > 0 && !hideResults ? 'continuous' : 'ondemand'}
            redrawKey={`${scopeTrials.length}-${hideResults}-${isIntuitive}-${isDarkMode}-${scope}-${viewedSession?.id}`}
            maxFps={60}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel={t(
              'How your heart rate changed around each picture, calm versus startling',
              'Average heart-rate change around stimulus reveal, calm versus arousing',
              'Grand-average peri-stimulus ΔHR curves with ±1 SE ribbons'
            )}
          />
        </div>

        {/* Telemetry & Statistical Readouts with explicit Provenance & Warmup Gates */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 min-w-0">
          <MetricReadout
            label={t('Early heart shift', 'Pre-ΔHR (A - C)', 'Anticipatory ΔHR')}
            value={
              hideResults
                ? t('hidden', 'sealed')
                : comparison
                  ? signed(comparison.diff)
                  : '--'
            }
            unit={comparison && !hideResults ? t('beats/min', 'bpm') : undefined}
            sublabel={
              hideResults
                ? t('unlocks at finish', `sealed until N=${viewedSession?.plannedTrials ?? settings.plannedTrials}`)
                : comparison
                  ? `${t(`${comparison.nA} startling · ${comparison.nB} calm`, `n=${comparison.nA}A / ${comparison.nB}C`)}${!statWarmup.inferentialReady ? ' · prelim' : ''}${!activeScopeIsRealHardware ? ' · sim' : ''}`
                  : t(
                      `need 2+ each (${statWarmup.nArousing}S/${statWarmup.nCalm}C)`,
                      `warmup ${statWarmup.nArousing}A/${statWarmup.nCalm}C (need >=2 each)`
                    )
            }
            tooltip={t(
              'How much more your heart sped up in the 5 seconds before a startling picture than before a calm one.',
              'Mean heart-rate change in the 5 s before Arousing reveals minus before Calm reveals.',
              'Pre-stimulus 5 s baseline-corrected HR differential (Arousing minus Calm).'
            )}
            accentColor={isDarkMode ? '#f59e0b' : '#b45309'}
            provenance={preHrProvenance}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={t('Fluke chance', 'Welch t-test', 'Welch t-test')}
            value={
              hideResults
                ? t('hidden', 'sealed')
                : inferentialShown
                  ? fmtP(comparison!.pWelch)
                  : '--'
            }
            unit={inferentialShown && !isIntuitive ? 'p' : undefined}
            sublabel={
              inferentialShown
                ? isIntuitive
                  ? 'lower = less likely luck'
                  : `t=${comparison!.t.toFixed(2)} · df=${comparison!.df.toFixed(1)}`
                : t(
                    `warmup ${statWarmup.totalClean}/10 (5+ each)`,
                    `gate ${statWarmup.totalClean}/10 (>=5/group)`
                  )
            }
            tooltip={t(
              'The chance you would see a gap this big by pure luck. Unlocks once you have at least 10 clean rounds (5 of each kind).',
              'Two-sided Welch t-test with Welch-Satterthwaite df. Gated until >=10 clean trials (>=5 per valence).',
              'Two-sided unequal-variance Welch t-test gated on >=5 clean trials per valence arm.'
            )}
            provenance="MODEL"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={t('Effect size', "Cohen's d", "Cohen's d")}
            value={
              hideResults
                ? t('hidden', 'sealed')
                : inferentialShown
                  ? comparison!.cohenD.toFixed(2)
                  : '--'
            }
            sublabel={
              inferentialShown
                ? t(
                    `range ${comparison!.dCiLow.toFixed(2)} to ${comparison!.dCiHigh.toFixed(2)}`,
                    `95% CI [${comparison!.dCiLow.toFixed(2)}, ${comparison!.dCiHigh.toFixed(2)}]`
                  )
                : t(
                    `warmup ${statWarmup.totalClean}/10`,
                    `gate ${statWarmup.totalClean}/10 (>=5/group)`
                  )
            }
            tooltip={t(
              'How big the difference is. If the range includes 0, the result fits no real difference.',
              'Standardized mean difference with 95% confidence interval. Gated until >=10 clean trials (>=5 per valence).',
              'Pooled-SD effect size and 95% CI. Presentiment meta-analyses report d ~ 0.2-0.3.'
            )}
            provenance="MODEL"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={t('Shuffle test', 'Permutation p', 'Permutation p')}
            value={
              hideResults
                ? t('hidden', 'sealed')
                : inferentialShown && comparison!.pPerm !== null
                  ? fmtP(comparison!.pPerm)
                  : '--'
            }
            unit={inferentialShown && comparison!.pPerm !== null && !isIntuitive ? 'p' : undefined}
            sublabel={
              inferentialShown
                ? isRunning
                  ? t('runs when finished', 'computed on finish')
                  : t(
                      `${(PERMUTATIONS / 1000).toFixed(0)}k fair shuffles`,
                      `${(PERMUTATIONS / 1000).toFixed(0)}k seeded shuffles`
                    )
                : t(
                    `warmup ${statWarmup.totalClean}/10`,
                    `gate ${statWarmup.totalClean}/10 (>=5/group)`
                  )
            }
            tooltip={t(
              'Mixes up which pictures were calm or startling 10,000 times to check how often luck alone makes a gap this big.',
              'Deterministically seeded 10,000 label shuffles. Non-parametric check unlocked at >=10 clean trials (>=5 per valence).',
              'Seeded 10,000-iteration label permutation null distribution.'
            )}
            provenance="MODEL"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={t('Beat predictor', 'Oracle skill', 'Micro-LSTM Skill')}
            value={
              oracleStats.skill !== null
                ? `${oracleStats.skill >= 0 ? '+' : ''}${Math.round(oracleStats.skill * 100)}`
                : '--'
            }
            unit={oracleStats.skill !== null ? '%' : undefined}
            sublabel={
              oracleStats.n === 0
                ? t('vs repeating last beat', 'vs "next = last" naive')
                : !oracleStats.warmupReady
                  ? t(
                      `warming up ${oracleStats.n}/${ORACLE_WARMUP_BEATS} beats`,
                      `warmup ${oracleStats.n}/${ORACLE_WARMUP_BEATS} clean beats`
                    )
                  : t(
                      `off ${Math.round(oracleStats.maeOracle)} ms vs ${Math.round(oracleStats.maeNaive)} ms simple`,
                      `MAE ${Math.round(oracleStats.maeOracle)} vs naive ${Math.round(oracleStats.maeNaive)} ms`
                    )
            }
            tooltip={t(
              'A small predictor guesses when your next heartbeat will arrive. Above 0% means it beats simply repeating the last gap.',
              "Micro-LSTM next-beat forecast scored on clean beats (paused during SQI artifacts). Positive beats the naive 'next = last' baseline.",
              'Online point-process forecast skill (1 - MAE_LSTM / MAE_naive) gated on 10 clean beats and SQI.'
            )}
            provenance="MODEL"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={t('Heart rate', 'Live HR', 'Live HR')}
            value={sqi.hasLiveSignal && sqi.isSignalFresh ? bpm : '--'}
            unit={sqi.hasLiveSignal && sqi.isSignalFresh ? t('beats/min', 'bpm') : undefined}
            sublabel={
              sqi.status === 'STALE'
                ? t('signal paused', 'stale (>8 s)')
                : sqi.status === 'NO_SIGNAL'
                  ? t('no sensor feed', 'awaiting RR')
                  : `${t(`wobble ${rmssd > 0 ? rmssd.toFixed(1) : '--'} ms`, `RMSSD ${rmssd > 0 ? rmssd.toFixed(1) : '--'} ms`)}${isSimulating ? ' · sim' : ''}`
            }
            tooltip={t(
              'Your live heart rate and beat-to-beat flexibility.',
              'Live instantaneous heart rate and RMSSD from the active RR stream.',
              'Real-time cardiac rate and vagal RMSSD telemetry.'
            )}
            provenance={liveHrProvenance}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Trial log (hidden while sealed; Dark + Light adaptive) */}
        {scopeTrials.length > 0 && !hideResults && (
          <div className={`rounded-lg border overflow-x-auto min-w-0 ${borderCls}`}>
            <table className="w-full text-left font-mono text-[11px]">
              <thead className={tableHeadCls}>
                <tr>
                  <th className="px-3 py-1.5">#</th>
                  <th className="px-3 py-1.5">{t('Picture', 'Valence', 'Valence')}</th>
                  <th className="px-3 py-1.5">{t('Resting', 'Base HR', 'Base HR')}</th>
                  <th className="px-3 py-1.5">{t('Before', 'Pre-ΔHR (5s)', 'Pre-ΔHR (5s)')}</th>
                  <th className="px-3 py-1.5">{t('After', 'Post-ΔHR', 'Post-ΔHR')}</th>
                  <th className="px-3 py-1.5">{t('Signal', 'Coverage', 'Coverage')}</th>
                  <th className="px-3 py-1.5">{t('Counted?', 'Status', 'SQI / Gate')}</th>
                </tr>
              </thead>
              <tbody className={tableDivideCls}>
                {scopeTrials
                  .slice(-8)
                  .reverse()
                  .map((tr, i) => (
                    <tr
                      key={`${tr.timestamp}-${i}`}
                      className={
                        tr.excluded
                          ? isDarkMode
                            ? 'text-slate-500 bg-slate-950/30'
                            : 'text-slate-400 bg-slate-50/70'
                          : isDarkMode
                            ? 'text-slate-200'
                            : 'text-slate-800'
                      }
                    >
                      <td className={`px-3 py-1.5 tabular-nums ${isDarkMode ? 'text-slate-500' : 'text-slate-500'}`}>
                        {tr.trialIndex}
                      </td>
                      <td
                        className={`px-3 py-1.5 font-semibold ${
                          tr.stimulusType === 'AROUSING'
                            ? isDarkMode
                              ? 'text-rose-400'
                              : 'text-rose-600'
                            : isDarkMode
                              ? 'text-cyan-400'
                              : 'text-cyan-700'
                        }`}
                      >
                        {isIntuitive
                          ? tr.stimulusType === 'AROUSING'
                            ? 'Startling'
                            : 'Calm'
                          : tr.stimulusType}
                      </td>
                      <td className="px-3 py-1.5 tabular-nums">{tr.baselineHr} bpm</td>
                      <td className="px-3 py-1.5 tabular-nums">{signed(tr.preHrDelta)} bpm</td>
                      <td className="px-3 py-1.5 tabular-nums">{signed(tr.postHrDelta)} bpm</td>
                      <td className="px-3 py-1.5 tabular-nums">
                        {Math.round(Math.min(tr.baselineCoverage, tr.preCoverage) * 100)}%
                      </td>
                      <td className="px-3 py-1.5">
                        {tr.excluded
                          ? isIntuitive
                            ? tr.sqiFlagged
                              ? 'skipped (noisy signal)'
                              : 'skipped'
                            : tr.excludeReason
                          : isIntuitive
                            ? 'yes'
                            : 'ok'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Session ledger (Dark + Light adaptive) */}
        {sessions.length > 0 && (
          <div className={`rounded-lg border overflow-x-auto min-w-0 ${borderCls}`}>
            <table className="w-full text-left font-mono text-[11px]">
              <thead className={tableHeadCls}>
                <tr>
                  <th className="px-3 py-1.5">{t('Round', 'Session', 'Session')}</th>
                  <th className="px-3 py-1.5">{t('Pictures', 'Trials', 'Trials')}</th>
                  <th className="px-3 py-1.5">{t('Rest', 'Baseline', 'Baseline')}</th>
                  <th className="px-3 py-1.5">{t('Results', 'Mode', 'Blinding')}</th>
                  <th className="px-3 py-1.5">{t('State', 'Status', 'Provenance')}</th>
                  <th className="px-3 py-1.5" />
                </tr>
              </thead>
              <tbody className={tableDivideCls}>
                {sessions
                  .slice()
                  .reverse()
                  .slice(0, 12)
                  .map(sess => {
                    const isViewed = scope === 'session' && viewedSession?.id === sess.id;
                    const isActive = sess.id === activeSessionIdRef.current;
                    const isNonHardware =
                      Boolean(sess.simulated) ||
                      sess.origin === 'SIMULATOR' ||
                      sess.origin === 'UNVERIFIED' ||
                      sess.persisted === false;
                    return (
                      <tr
                        key={sess.id}
                        className={`cursor-pointer transition-colors ${
                          isViewed
                            ? isDarkMode
                              ? 'bg-amber-500/10 text-slate-100'
                              : 'bg-amber-50 text-slate-900'
                            : isDarkMode
                              ? 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
                              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                        }`}
                        onClick={() => {
                          setViewSessionId(sess.id);
                          setScope('session');
                        }}
                      >
                        <td className="px-3 py-1.5">
                          {new Date(sess.startedAt).toLocaleString([], {
                            dateStyle: 'short',
                            timeStyle: 'short'
                          })}
                        </td>
                        <td className="px-3 py-1.5 tabular-nums">
                          {sess.trials.length}/{sess.plannedTrials}
                        </td>
                        <td className="px-3 py-1.5 tabular-nums">{sess.baselineSec}s</td>
                        <td className="px-3 py-1.5">
                          {sess.sealed ? t('hidden', 'sealed') : t('shown', 'unsealed')}
                        </td>
                        <td
                          className={`px-3 py-1.5 ${
                            isNonHardware
                              ? isDarkMode
                                ? 'text-amber-400'
                                : 'text-amber-700'
                              : sess.completed
                                ? isDarkMode
                                  ? 'text-emerald-400'
                                  : 'text-emerald-700'
                                : isDarkMode
                                  ? 'text-slate-500'
                                  : 'text-slate-500'
                          }`}
                        >
                          {isActive
                            ? t('going now', 'running')
                            : sess.simulated || sess.origin === 'SIMULATOR'
                              ? t('demo (not saved)', 'simulated (session-only)')
                              : isNonHardware
                                ? t('unverified (not saved)', 'unconnected (session-only)')
                                : sess.completed
                                  ? t('done · saved', 'complete · saved')
                                  : t('stopped early (not pooled)', 'partial (not pooled)')}
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          {!isActive && (
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                deleteSession(sess.id);
                              }}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border ${
                                confirmDeleteId === sess.id
                                  ? isDarkMode
                                    ? 'border-rose-500/50 text-rose-300 bg-rose-500/10'
                                    : 'border-rose-400 text-rose-700 bg-rose-50'
                                  : isDarkMode
                                    ? 'border-transparent text-slate-500 hover:text-rose-300'
                                    : 'border-transparent text-slate-400 hover:text-rose-600'
                              }`}
                              aria-label={t('Delete this round', 'Delete session')}
                            >
                              <Trash2 size={11} />
                              {confirmDeleteId === sess.id ? t('sure?', 'confirm') : ''}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}

        {/* Exploratory Cardiac-Cycle Phase Tagging (ec-Systole vs ec-Diastole) & Surrogate Null Control */}
        {!hideResults && settings.cardiacPhaseGating && cardiacPhaseSurrogate && (
          <div
            className={`rounded-lg border p-3 space-y-2 min-w-0 ${
              isDarkMode ? 'bg-slate-950/50 border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-xs font-semibold ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                    {t(
                      'Heartbeat Timing Check (Squeeze vs. Rest) & Shuffle Control',
                      'ECG Phase Tagging (ec-Systole R+180-320 ms vs. ec-Diastole) & Surrogate Null Control',
                      'Baroreceptor Afferent Phase Gating (ec-Systole vs. ec-Diastole) & Surrogate Control'
                    )}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-[9px] font-mono uppercase tracking-wider ${
                      isDarkMode ? 'text-amber-400/90' : 'text-amber-700'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                    Exploratory
                  </span>
                </div>
                <div className={`text-[11px] ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                  {t(
                    'Checks whether pictures appearing during the squeeze vs. rest moment of a beat show different reactions across 500 random shuffles.',
                    'Tests baroreceptor afferent phase tagging against 500 shuffled-heartbeat surrogate permutations (coverage gate >=60%; requires Polar H10 PMD ECG).',
                    'Non-parametric 500-surrogate test comparing ec-Systole (R+180-320 ms) baroreceptor burst vs. ec-Diastole quiescence.'
                  )}
                </div>
              </div>
              <span
                className={`font-mono text-xs shrink-0 ${
                  !cardiacPhaseSurrogate.ready
                    ? isDarkMode
                      ? 'text-slate-400'
                      : 'text-slate-600'
                    : cardiacPhaseSurrogate.surr.passedNullControl
                      ? isDarkMode
                        ? 'text-emerald-400'
                        : 'text-emerald-700'
                      : isDarkMode
                        ? 'text-amber-400'
                        : 'text-amber-700'
                }`}
              >
                {!cardiacPhaseSurrogate.ready
                  ? t(
                      `WARMUP: NEED 2+ SQUEEZE & 2+ REST (${cardiacPhaseSurrogate.systoleCount}S/${cardiacPhaseSurrogate.diastoleCount}D)`,
                      `NEED >=2 SYSTOLE & >=2 DIASTOLE (${cardiacPhaseSurrogate.systoleCount}S/${cardiacPhaseSurrogate.diastoleCount}D)`,
                      `GATE: ${cardiacPhaseSurrogate.systoleCount}S / ${cardiacPhaseSurrogate.diastoleCount}D (MIN 2 EACH)`
                    )
                  : cardiacPhaseSurrogate.surr.passedNullControl
                    ? `PHASE EFFECT p=${cardiacPhaseSurrogate.surr.surrogatePValue.toFixed(3)}`
                    : `NULL CONSISTENT p=${cardiacPhaseSurrogate.surr.surrogatePValue.toFixed(3)}`}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums text-xs">
              <div
                className={`p-2 rounded border ${
                  isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
                }`}
              >
                <div className={`text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  {t('Squeeze shift', 'ec-Systole ΔHR', 'ec-Systole ΔHR')}
                </div>
                <div className={`font-semibold ${isDarkMode ? 'text-rose-400' : 'text-rose-600'}`}>
                  {cardiacPhaseSurrogate.systoleCount >= 2
                    ? `${signed(cardiacPhaseSurrogate.surr.systoleMean)} bpm`
                    : '--'}
                </div>
              </div>
              <div
                className={`p-2 rounded border ${
                  isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
                }`}
              >
                <div className={`text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  {t('Rest shift', 'ec-Diastole ΔHR', 'ec-Diastole ΔHR')}
                </div>
                <div className={`font-semibold ${isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}`}>
                  {cardiacPhaseSurrogate.diastoleCount >= 2
                    ? `${signed(cardiacPhaseSurrogate.surr.diastoleMean)} bpm`
                    : '--'}
                </div>
              </div>
              <div
                className={`p-2 rounded border ${
                  isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
                }`}
              >
                <div className={`text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  {t('Actual vs. Shuffled', 'Observed vs Surrogate', 'Observed / Surrogate')}
                </div>
                <div className={`font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-900'}`}>
                  {cardiacPhaseSurrogate.ready
                    ? `${signed(cardiacPhaseSurrogate.surr.observedDiff)} / ${signed(cardiacPhaseSurrogate.surr.surrogateMeanDiff)}`
                    : '--'}
                </div>
              </div>
              <div
                className={`p-2 rounded border ${
                  isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
                }`}
              >
                <div className={`text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  {t('Clean readings', 'ECG Artifact Pass', 'SQI Clean Rate')}
                </div>
                <div className={`font-semibold ${isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}`}>
                  {cardiacPhaseSurrogate.cleanRate !== null
                    ? `${cardiacPhaseSurrogate.cleanRate}% clean`
                    : '--'}
                </div>
              </div>
            </div>
          </div>
        )}

        <DualLensPanel
          classicalTitle="Empirical Design: Blinded Coin-Flip Trials & Online RNN Prediction"
          classicalBody={`Each trial records a ${settings.baselineSec} s resting baseline, a ${ANTICIPATION_SEC} s blind pre-stimulus window, a ${STIMULUS_SEC} s still-image (and opt-in sound) reveal, and a jittered ${COOLDOWN_MIN_SEC}-${COOLDOWN_MAX_SEC} s cooldown. Valence is drawn by an independent crypto coin flip at the instant of reveal, so trial history carries zero information about the next stimulus (eliminating balanced-queue expectation bias). HR is computed time-weighted from beat-accurate RR intervals with ectopic (>20% jump) and SQI artifact-rate (>20% / rejected epoch) exclusion; trials with <60% clean coverage are excluded. Inferential Welch t-test, Cohen's d with 95% CI, and 10,000-shuffle permutation p-values unlock only after >=10 clean trials (>=5 per valence), and simulated or disconnected runs are strictly blocked from persistent hardware statistics.`}
          classicalFormula="t = (μ_A - μ_C) / sqrt(s²_A/n_A + s²_C/n_C) · df = Welch-Satterthwaite · d = (μ_A - μ_C)/s_pooled · skill = 1 - MAE_LSTM / MAE_naive"
          frontierTitle="Frontier: McCraty (2004), Radin & Mossbridge Presentiment Hypothesis"
          frontierBody="HeartMath (McCraty et al. 2004) and pupillometry/electrodermal studies (Radin; Mossbridge et al. 2012 meta-analysis) report small pre-stimulus physiological differences a few seconds before randomly selected arousing stimuli. Critics attribute such effects to expectation bias, optional stopping, low-N p-hacking, and analysis flexibility. This lab eliminates those artifacts by design (independent crypto randomization, sealed planned N, statistical warmup gates, hardware-only persistence, SQI rejection, and exportable raw data) so any residual effect can be evaluated honestly."
          frontierCitation="McCraty R, Atkinson M, Bradley RT (2004) J Altern Complement Med 10:133 · Mossbridge J, Tressoldi P, Utts J (2012) Front Psychol 3:390 · Oschman & Oschman (2015) J Vortex Sci Technol 2:121"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
