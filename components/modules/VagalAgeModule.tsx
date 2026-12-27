import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { HrCorrectedHrvMetrics, VagalMetrics, VagalVisuals } from '../../types';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import { CanvasDrawContext } from '../shared/CanvasStage';
import { useLens } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { VagalAgeIntuitiveBento } from './vagalAge/VagalAgeIntuitiveBento';
import { VagalAgeEmpiricalBento } from './vagalAge/VagalAgeEmpiricalBento';
import { breathSessionBridge, DockedBreathSnapshot } from '../../services/breathSessionBridge';
import { audioArbiter } from '../../services/audioArbiter';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import {
  glide,
  smoothGaussian1D,
  traceMonotoneSpline,
  traceMonotoneSplineReverse
} from '../../services/superfluidSpectrum';
import {
  NORM_MAX_AGE,
  NORM_MIN_AGE,
  VagalAgeEntry,
  VagalSex,
  appendVagalEntry,
  clearVagalLog,
  deleteVagalEntry,
  expectedLnRmssd,
  lnRmssdAtPercentile,
  loadVagalLog,
  loadVagalProfile,
  percentileFromZ,
  personalBaseline,
  saveVagalProfile,
  vagalAgeFromLn,
  vagalLogToCsv,
  zScoreFor
} from '../../services/vagalAgeNorms';
import {
  CaptureBeatMetrics,
  RollingWindowPoint,
  TimestampedBeat,
  VAGAL_MIN_CAPTURE_BEATS,
  VAGAL_WARMUP_SEC,
  VagalReadinessState,
  analyzeCapturedBeats,
  buildCohortCurveCache,
  computeCaptureQuality,
  computeRollingWindowSeries,
  computeSevenDayTrend,
  evaluatePersistenceGuard,
  evaluateReadiness,
  extractNewRrBeats,
  median,
  coefficientOfVariation
} from '../../services/vagal_ageDsp';

interface VagalAgeModuleProps {
  id: string;
  index: number;
  metrics: VagalMetrics;
  visuals?: VagalVisuals;
  sdnn?: number;
  alpha1?: number;
  alpha1Ready?: boolean;
  sampEn?: number;
  rrIntervals?: number[];
  respRate?: number;
  chestRespBpm?: number;
  hrCorrectedHrv?: HrCorrectedHrvMetrics;
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  isPacerRunning?: boolean;
  onStopPacer?: () => void;
  onOpenBreathPacer?: () => void;
  userAge: number;
  setUserAge: (age: number) => void;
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

type InspectorKey = 'AGE' | 'ZSCORE' | 'LN_RMSSD' | null;
type ChartView = 'NORMS' | 'TREND' | 'LIVE';

interface LiveSample {
  t: number;
  ln: number;
  hr: number;
  valid: boolean;
}

const TICK_MS = 1000;
const GHOST_TAU_S = 20; // EMA time constant for live ghost marker
const READY_WINDOW_MS = VAGAL_WARMUP_SEC * 1000;
const LIVE_TRACE_SPAN_SEC = 60;
const SIGNAL_STALE_MS = 8000;
const DURATIONS = [120, 180, 300] as const;

const LN_MIN = 2.0;
const LN_MAX = 4.8;
const MS_TICKS = [10, 20, 40, 80];

const INITIAL_READINESS: VagalReadinessState = {
  ready: false,
  code: 'NO_SIGNAL',
  signalNoisy: false,
  hrCv: 1,
  hrDriftBpm: 0,
  count: 0,
  validPct: 0,
  warmupSec: 0,
  warmupProgress: 0
};

function statusFor(z: number, isDarkMode: boolean) {
  if (z >= 1.0) {
    return {
      label: 'Above Age Cohort',
      plain: 'Younger than most your age',
      frontier: 'High Vagal Elasticity',
      short: 'Strong',
      color: isDarkMode ? '#2dd4bf' : '#0d9488'
    };
  }
  if (z >= -0.5) {
    return {
      label: 'Within Healthy Norm',
      plain: 'Typical for your age',
      frontier: 'Aligned Cohort Rhythm',
      short: 'Typical',
      color: isDarkMode ? '#38bdf8' : '#0284c7'
    };
  }
  if (z >= -1.5) {
    return {
      label: 'Below Cohort Median',
      plain: 'Slightly lower today',
      frontier: 'Compressed Reserve',
      short: 'Low-normal',
      color: isDarkMode ? '#fbbf24' : '#b45309'
    };
  }
  return {
    label: 'Low Vagal Reserve',
    plain: 'Low recovery today',
    frontier: 'Depleted Parasympathetic Tone',
    short: 'Low',
    color: isDarkMode ? '#fb7185' : '#e11d48'
  };
}

function formatAgo(ts: number): string {
  const min = Math.round((Date.now() - ts) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 36) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

function formatAge(age: number, bound: 'below' | 'above' | null): string {
  if (!Number.isFinite(age)) return '--';
  if (bound === 'below') return `<${NORM_MIN_AGE}`;
  if (bound === 'above') return `>${NORM_MAX_AGE}`;
  return `${Math.round(age)}`;
}

function formatMmSs(totalSec: number): string {
  const s = Math.max(0, Math.ceil(totalSec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const VagalAgeModule: React.FC<VagalAgeModuleProps> = ({
  metrics,
  visuals: _visuals,
  sdnn,
  alpha1,
  alpha1Ready,
  sampEn,
  rrIntervals,
  respRate,
  chestRespBpm,
  hrCorrectedHrv,
  epochRejected = false,
  artifactRate = 0,
  isConnected,
  isSimulating = false,
  isPacerRunning = false,
  onStopPacer,
  onOpenBreathPacer,
  userAge,
  setUserAge,
  isDarkMode = true,
  ...props
}) => {
  const { lens, isIntuitive, t } = useLens();
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = props.isMinimized && focusedModuleId !== props.id;
  const isPowered = props.isPowered;

  // ---------------------------------------------------------------- unified breath bridge & master mute
  const [bridgeSnap, setBridgeSnap] = useState<DockedBreathSnapshot | null>(() =>
    breathSessionBridge.getSnapshot()
  );
  useEffect(() => breathSessionBridge.subscribe(setBridgeSnap), []);

  const [isMasterMuted, setIsMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());
  // Strictly opt-in completion chime: always OFF on mount
  const [captureChime, setCaptureChime] = useState<boolean>(false);
  useEffect(() => {
    return audioArbiter.subscribeMute(muted => {
      setIsMasterMuted(muted);
      if (muted) setCaptureChime(false);
    });
  }, []);

  // ---------------------------------------------------------------- profile (real-hardware-only persistence)
  const [sex, setSex] = useState<VagalSex>(() => loadVagalProfile()?.sex ?? 'pooled');
  const [profileSessionOnlyNote, setProfileSessionOnlyNote] = useState(false);
  const profileLoadedRef = useRef(false);
  useEffect(() => {
    if (profileLoadedRef.current) return;
    profileLoadedRef.current = true;
    const p = loadVagalProfile();
    if (p && p.age !== userAge) setUserAge(p.age);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canPersistProfile = !isSimulating && isConnected !== false;
  useEffect(() => {
    if (canPersistProfile && profileSessionOnlyNote) {
      setProfileSessionOnlyNote(false);
    }
  }, [canPersistProfile, profileSessionOnlyNote]);

  const updateAge = useCallback(
    (next: number) => {
      const a = Math.round(Math.max(NORM_MIN_AGE, Math.min(NORM_MAX_AGE, next)));
      setUserAge(a);
      if (!isSimulating && isConnected !== false) {
        saveVagalProfile({ age: a, sex });
        setProfileSessionOnlyNote(false);
      } else {
        setProfileSessionOnlyNote(true);
      }
    },
    [setUserAge, sex, isSimulating, isConnected]
  );

  const updateSex = useCallback(
    (s: VagalSex) => {
      setSex(s);
      if (!isSimulating && isConnected !== false) {
        saveVagalProfile({ age: userAge, sex: s });
        setProfileSessionOnlyNote(false);
      } else {
        setProfileSessionOnlyNote(true);
      }
    },
    [userAge, isSimulating, isConnected]
  );

  const [ageDraft, setAgeDraft] = useState(String(userAge));
  useEffect(() => setAgeDraft(String(userAge)), [userAge]);

  // ---------------------------------------------------------------- live refs
  const samplesRef = useRef<LiveSample[]>([]);
  const ghostRef = useRef<{ ln: number; t: number } | null>(null);
  const beatHistoryRef = useRef<TimestampedBeat[]>([]);
  const prevRrRef = useRef<number[]>([]);
  const captureBeatsRef = useRef<number[]>([]);
  const liveSeriesRef = useRef<RollingWindowPoint[]>([]);
  const liveSmoothLnsRef = useRef<Float64Array>(new Float64Array(0));
  const lastBeatMsRef = useRef<number>(0);

  const updateLiveSeriesCache = useCallback((beats: readonly TimestampedBeat[], nowMs: number) => {
    const series = computeRollingWindowSeries(beats, nowMs, LIVE_TRACE_SPAN_SEC, 12);
    liveSeriesRef.current = series;
    if (series.length >= 2) {
      const raw = new Float64Array(series.length);
      for (let i = 0; i < series.length; i++) raw[i] = series[i].lnRmssd;
      liveSmoothLnsRef.current = smoothGaussian1D(raw, 1.1);
    } else {
      liveSmoothLnsRef.current = new Float64Array(0);
    }
  }, []);

  const captureRef = useRef<{ startTs: number; durationSec: number } | null>(null);
  const pacedDuringCaptureRef = useRef<boolean>(false);
  const sqiTrippedDuringCaptureRef = useRef<boolean>(false);

  const isSimulatingRef = useRef<boolean>(isSimulating);
  isSimulatingRef.current = isSimulating;
  const isConnectedRef = useRef<boolean | undefined>(isConnected);
  isConnectedRef.current = isConnected;
  const epochRejectedRef = useRef<boolean>(epochRejected);
  epochRejectedRef.current = epochRejected;
  const artifactRateRef = useRef<number>(Number.isFinite(artifactRate) ? Math.max(0, artifactRate) : 0);
  artifactRateRef.current = Number.isFinite(artifactRate) ? Math.max(0, artifactRate) : 0;
  const isHiddenRef = useRef<boolean>(isHidden);
  isHiddenRef.current = isHidden;
  const isPoweredRef = useRef<boolean>(isPowered);
  isPoweredRef.current = isPowered;
  const captureChimeRef = useRef<boolean>(captureChime);
  captureChimeRef.current = captureChime;

  const effectiveRespRate =
    typeof chestRespBpm === 'number' && Number.isFinite(chestRespBpm) && chestRespBpm > 0
      ? chestRespBpm
      : respRate;
  const effectiveRespRateRef = useRef<number | undefined>(effectiveRespRate);
  effectiveRespRateRef.current = effectiveRespRate;

  const pacerActiveNow = Boolean(isPacerRunning || bridgeSnap?.isRunning);
  const pacerActiveRef = useRef<boolean>(pacerActiveNow);
  pacerActiveRef.current = pacerActiveNow;

  const isPacedBreathingNow = useCallback((): boolean => {
    if (pacerActiveRef.current || breathSessionBridge.getSnapshot()?.isRunning) return true;
    const rr = effectiveRespRateRef.current;
    return typeof rr === 'number' && Number.isFinite(rr) && rr > 0 && rr < 9;
  }, []);

  // ---------------------------------------------------------------- capture & log state
  const [durationSec, setDurationSec] = useState<number>(180);
  const [capture, setCapture] = useState<{ startTs: number; durationSec: number } | null>(null);
  captureRef.current = capture;
  const [, setTick] = useState(0);
  const [log, setLog] = useState<VagalAgeEntry[]>(() => loadVagalLog());
  const [lastResultId, setLastResultId] = useState<string | null>(null);
  const [captureNotice, setCaptureNotice] = useState<{ text: string; tone: 'amber' | 'cyan' } | null>(null);

  const [ghostLn, setGhostLn] = useState<number | null>(null);
  const [readiness, setReadiness] = useState<VagalReadinessState>(INITIAL_READINESS);

  // Canvas 60 fps glide animation cache
  const animRef = useRef({
    ghostLn: 0,
    ghostPrimed: false,
    settledLn: 0,
    settledAge: 0,
    settledPrimed: false,
    pulsePhase: 0
  });

  const resetLiveBuffers = useCallback((abortReason?: string) => {
    beatHistoryRef.current = [];
    prevRrRef.current = [];
    captureBeatsRef.current = [];
    samplesRef.current = [];
    ghostRef.current = null;
    liveSeriesRef.current = [];
    liveSmoothLnsRef.current = new Float64Array(0);
    lastBeatMsRef.current = 0;
    pacedDuringCaptureRef.current = false;
    sqiTrippedDuringCaptureRef.current = false;
    animRef.current.ghostPrimed = false;
    setGhostLn(null);
    setReadiness(INITIAL_READINESS);
    if (captureRef.current) {
      captureRef.current = null;
      setCapture(null);
      if (abortReason) {
        setCaptureNotice({ text: abortReason, tone: 'amber' });
      }
    }
  }, []);

  const isOffline = isConnected === false && !isSimulating;

  // Effect order invariant: source-switch flush runs before RR ingestion so new stream beats are never wiped.
  const prevSourceKeyRef = useRef<string>(`${isSimulating}|${isConnected ?? 'u'}`);
  useEffect(() => {
    const nextKey = `${isSimulating}|${isConnected ?? 'u'}`;
    if (nextKey !== prevSourceKeyRef.current) {
      const wasConnected = prevSourceKeyRef.current.endsWith('|true');
      prevSourceKeyRef.current = nextKey;
      const reason =
        wasConnected && isConnected === false
          ? 'Hardware disconnected mid-capture — partial reading discarded to protect your baseline.'
          : 'Signal source switched mid-capture — reading cancelled to prevent mixed data.';
      resetLiveBuffers(reason);
    }
  }, [isSimulating, isConnected, resetLiveBuffers]);

  // Empty-buffer reset + beat-level RR ingestion
  useEffect(() => {
    if (!isPowered || isOffline || !rrIntervals || rrIntervals.length === 0) {
      resetLiveBuffers(
        !isPowered
          ? undefined
          : isOffline
            ? 'Sensor disconnected — active capture stopped to avoid stale data.'
            : 'Heartbeat stream cleared — active capture stopped to avoid stale data.'
      );
      return;
    }

    const prev = prevRrRef.current;
    const cur = rrIntervals;
    const { beats: fresh, reset } = extractNewRrBeats(prev, cur, 12);
    prevRrRef.current = cur;

    if (reset) {
      beatHistoryRef.current = [];
      samplesRef.current = [];
      ghostRef.current = null;
      liveSeriesRef.current = [];
      liveSmoothLnsRef.current = new Float64Array(0);
      animRef.current.ghostPrimed = false;
      if (captureRef.current) {
        captureBeatsRef.current = [];
      }
    }

    if (fresh.length === 0) return;

    const now = Date.now();
    lastBeatMsRef.current = now;

    const totalMs = fresh.reduce((a, b) => a + (Number.isFinite(b) ? b : 800), 0);
    let tCursor = now - totalMs;
    const hist = beatHistoryRef.current;
    const isExtNoisy = epochRejectedRef.current || artifactRateRef.current > 0.2;

    for (let i = 0; i < fresh.length; i++) {
      const r = fresh[i];
      if (!Number.isFinite(r) || r <= 0) continue;
      tCursor += r;
      hist.push({ t: tCursor, rr: r });
      if (captureRef.current && tCursor >= captureRef.current.startTs) {
        captureBeatsRef.current.push(r);
        if (isExtNoisy) sqiTrippedDuringCaptureRef.current = true;
      }
    }

    const cutoff = now - 10 * 60 * 1000;
    while (hist.length && hist[0].t < cutoff) hist.shift();

    // Update cached rolling window trajectory + Gaussian visual curve outside 60 fps canvas loop
    updateLiveSeriesCache(hist, now);
  }, [rrIntervals, isPowered, isOffline, resetLiveBuffers, updateLiveSeriesCache]);

  // Live EMA ghost tracker (paused during offline state, external SQI rejection, or empty buffers)
  useEffect(() => {
    if (!isPowered || isOffline || !rrIntervals || rrIntervals.length === 0) return;
    if (epochRejected || artifactRate > 0.2) return;
    const rmssd = metrics.rmssd;
    const hr = metrics.meanHr;
    if (!(rmssd > 0) || !(hr > 0)) return;
    const now = Date.now();
    lastBeatMsRef.current = now;
    const ln = Math.log(rmssd);
    const valid = rmssd >= 3 && rmssd <= 250 && hr >= 35 && hr <= 125;
    const arr = samplesRef.current;
    arr.push({ t: now, ln, hr, valid });
    while (arr.length && now - arr[0].t > 10 * 60 * 1000) arr.shift();
    if (valid) {
      const g = ghostRef.current;
      if (!g) ghostRef.current = { ln, t: now };
      else {
        const dt = Math.max(0, (now - g.t) / 1000);
        const alpha = 1 - Math.exp(-dt / GHOST_TAU_S);
        ghostRef.current = { ln: g.ln + alpha * (ln - g.ln), t: now };
      }
    }
  }, [metrics.rmssd, metrics.meanHr, isPowered, isOffline, rrIntervals, epochRejected, artifactRate]);

  // ---------------------------------------------------------------- capture completion
  const finishCapture = useCallback(
    (cap: { startTs: number; durationSec: number }) => {
      const ts = Date.now();
      const capturedBeats = captureBeatsRef.current;
      const beatStats: CaptureBeatMetrics | null =
        capturedBeats.length >= VAGAL_MIN_CAPTURE_BEATS ? analyzeCapturedBeats(capturedBeats) : null;
      const wasPaced = pacedDuringCaptureRef.current || isPacedBreathingNow();
      const sqiTripped =
        sqiTrippedDuringCaptureRef.current ||
        epochRejectedRef.current ||
        artifactRateRef.current > 0.2;

      let ln = 0;
      let rmssdVal = 0;
      let meanHr = 0;
      let hrDriftBpm = 0;
      let validFrac = 0;

      if (beatStats) {
        rmssdVal = beatStats.rmssd;
        ln = beatStats.lnRmssd;
        meanHr = beatStats.meanHr;
        hrDriftBpm = beatStats.hrDriftBpm;
        validFrac = beatStats.validFrac;
      } else {
        const pool = samplesRef.current.filter(s => s.t >= cap.startTs && s.t <= ts);
        const valid = pool.filter(s => s.valid);
        if (valid.length < 6) {
          captureBeatsRef.current = [];
          pacedDuringCaptureRef.current = false;
          sqiTrippedDuringCaptureRef.current = false;
          setCapture(null);
          setCaptureNotice({
            text: 'Not enough clean heartbeats were captured to estimate a settled reading.',
            tone: 'amber'
          });
          return;
        }
        ln = median(valid.map(s => s.ln));
        rmssdVal = Math.exp(ln);
        meanHr = valid.reduce((s, v) => s + v.hr, 0) / valid.length;
        hrDriftBpm = coefficientOfVariation(valid.map(s => s.hr)) * meanHr;
        validFrac = valid.length / Math.max(1, pool.length);
      }

      captureBeatsRef.current = [];
      pacedDuringCaptureRef.current = false;
      sqiTrippedDuringCaptureRef.current = false;

      const hasFreshSignal = lastBeatMsRef.current > 0 && ts - lastBeatMsRef.current <= SIGNAL_STALE_MS * 2;
      const persistGuard = evaluatePersistenceGuard({
        isSimulating: isSimulatingRef.current,
        isConnected: isConnectedRef.current,
        hasLiveSignal: hasFreshSignal,
        signalNoisy: sqiTripped,
        validFrac
      });

      const vaPreview = vagalAgeFromLn(ln, sex);

      if (!persistGuard.allowed) {
        if (persistGuard.reason === 'SIMULATING') {
          setCaptureNotice({
            text: t(
              `Demo reading finished (${rmssdVal.toFixed(0)} ms, about ${formatAge(vaPreview.age, vaPreview.bound)} years) — demo readings are never saved to your personal history.`,
              `Demo reading finished (${rmssdVal.toFixed(0)} ms, ~${formatAge(vaPreview.age, vaPreview.bound)}y) — simulator readings are never saved to your personal Vagal Age history.`
            ),
            tone: 'amber'
          });
        } else if (persistGuard.reason === 'DISCONNECTED') {
          setCaptureNotice({
            text: t(
              'No heart strap connected — connect your sensor to save personal calm readings.',
              'Hardware disconnected — connect a Polar H10 or BLE heart-rate strap to save personal Vagal Age readings.'
            ),
            tone: 'amber'
          });
        } else if (persistGuard.reason === 'NOISY_SQI') {
          setCaptureNotice({
            text: t(
              `Reading skipped (${Math.round(validFrac * 100)}% clean heartbeats) — shaky readings are not saved so your usual range stays accurate.`,
              `Reading discarded (${Math.round(validFrac * 100)}% clean beats / SQI gate active) — noisy captures are not saved so your personal baseline stays accurate.`
            ),
            tone: 'amber'
          });
        } else {
          setCaptureNotice({
            text: 'Signal stalled before completion — reading was not saved.',
            tone: 'amber'
          });
        }
        setCapture(null);
        return;
      }

      const quality = computeCaptureQuality({ validFrac, hrDriftBpm }, artifactRateRef.current);
      const z = zScoreFor(ln, userAge, sex);
      const hour = new Date(ts).getHours();
      const next = appendVagalEntry({
        timestamp: ts,
        durationSec: Math.round((ts - cap.startTs) / 1000),
        lnRmssd: ln,
        rmssd: rmssdVal,
        meanHr,
        vagalAge: vaPreview.age,
        ageBound: vaPreview.bound,
        zScore: z,
        percentile: percentileFromZ(z),
        chronoAge: userAge,
        sex,
        quality,
        morning: hour >= 4 && hour < 11,
        pacedBreathing: wasPaced
      });
      setLog(next);
      setLastResultId(next[0]?.id ?? null);
      setCaptureNotice(null);
      setCapture(null);

      // Opt-in eyes-closed completion chime (never fires when hidden, powered off, or muted)
      if (captureChimeRef.current && !isHiddenRef.current && isPoweredRef.current && !audioArbiter.isMuted()) {
        sensoryCueEngine.playChime('bowl', { freqHz: 256, gainScale: 0.32, force: true });
      }
    },
    [sex, userAge, isPacedBreathingNow, t]
  );

  // Capture timer: pauses cleanly when hidden or powered off, reconciles elapsed time on resume
  useEffect(() => {
    if (!capture || !isPowered || isHidden) return;

    const checkCapture = () => {
      if (isPacedBreathingNow()) pacedDuringCaptureRef.current = true;
      if (epochRejectedRef.current || artifactRateRef.current > 0.2) {
        sqiTrippedDuringCaptureRef.current = true;
      }
      if (Date.now() - capture.startTs >= capture.durationSec * 1000) {
        finishCapture(capture);
      } else {
        setTick(n => n + 1);
      }
    };

    checkCapture();
    const handle = window.setInterval(checkCapture, 500);
    return () => window.clearInterval(handle);
  }, [capture, isPowered, isHidden, finishCapture, isPacedBreathingNow]);

  // 1 Hz stationarity readiness, warmup progress, & ghost readout tick (paused when hidden or powered off)
  const evaluateTick = useCallback(() => {
    const now = Date.now();
    const isFresh = lastBeatMsRef.current > 0 && now - lastBeatMsRef.current <= SIGNAL_STALE_MS;
    const recentBeatObjs = beatHistoryRef.current.filter(b => now - b.t <= READY_WINDOW_MS);
    const recentRrs = recentBeatObjs.map(b => b.rr);
    const beatStats = recentRrs.length >= 8 ? analyzeCapturedBeats(recentRrs) : null;
    const windowSpanSec =
      recentBeatObjs.length >= 2
        ? (recentBeatObjs[recentBeatObjs.length - 1].t - recentBeatObjs[0].t) / 1000
        : 0;

    const nextReadiness = evaluateReadiness({
      beatStats,
      rawBeatCount: recentRrs.length,
      windowSpanSec,
      isSignalFresh: isFresh,
      epochRejected: epochRejectedRef.current,
      artifactRate: artifactRateRef.current,
      isPacedBreathing: isPacedBreathingNow()
    });
    setReadiness(nextReadiness);

    // Prefer beat-level smoothed EMA once >= 8 clean beats exist so live readout never displays misleading 1-beat jitter
    const g = ghostRef.current;
    const hasEnoughForGhost = isFresh && recentRrs.length >= 8 && !nextReadiness.signalNoisy;
    if (hasEnoughForGhost && g && now - g.t < 60000) {
      setGhostLn(Math.round(g.ln * 50) / 50);
    } else if (!isFresh) {
      setGhostLn(null);
    }

    if (isFresh && beatHistoryRef.current.length >= 12) {
      updateLiveSeriesCache(beatHistoryRef.current, now);
    } else if (!isFresh) {
      liveSeriesRef.current = [];
      liveSmoothLnsRef.current = new Float64Array(0);
    }

    setTick(n => n + 1);
  }, [isPacedBreathingNow, updateLiveSeriesCache]);

  useEffect(() => {
    if (!isPowered || isHidden) return;
    evaluateTick();
    const handle = window.setInterval(evaluateTick, TICK_MS);
    return () => window.clearInterval(handle);
  }, [isPowered, isHidden, evaluateTick]);

  const startCapture = () => {
    setLastResultId(null);
    setCaptureNotice(null);
    captureBeatsRef.current = [];
    pacedDuringCaptureRef.current = isPacedBreathingNow();
    sqiTrippedDuringCaptureRef.current = epochRejectedRef.current || artifactRateRef.current > 0.2;
    setCapture({ startTs: Date.now(), durationSec });
  };

  const toggleCaptureChime = () => {
    if (!captureChime && audioArbiter.isMuted()) {
      setCaptureNotice({
        text: 'Global master audio is muted — unmute app audio to enable the capture completion chime.',
        tone: 'amber'
      });
      return;
    }
    setCaptureChime(v => !v);
  };

  const handleStopLinkedPacer = () => {
    if (onStopPacer) {
      onStopPacer();
      return;
    }
    const snap = breathSessionBridge.getSnapshot();
    if (snap?.isRunning && snap.onToggleRun) {
      snap.onToggleRun();
    }
  };

  const captureProgress = capture ? Math.min(1, (Date.now() - capture.startTs) / (capture.durationSec * 1000)) : 0;
  const captureRemaining = capture ? Math.max(0, Math.ceil(capture.durationSec - (Date.now() - capture.startTs) / 1000)) : 0;

  // ---------------------------------------------------------------- derived metrics
  const latest = log[0] ?? null;
  const settledLn = latest?.lnRmssd ?? 0;
  const settledAge = latest ? vagalAgeFromLn(latest.lnRmssd, sex) : { age: NaN, bound: null as 'below' | 'above' | null };
  const settledZ = latest ? zScoreFor(latest.lnRmssd, userAge, sex) : 0;
  const settledPct = latest ? percentileFromZ(settledZ) : 0;
  const ageDelta = latest && Number.isFinite(settledAge.age) ? Math.round(settledAge.age - userAge) : 0;
  const status = latest
    ? statusFor(settledZ, isDarkMode)
    : {
        label: 'No settled reading yet',
        plain: 'No calm reading yet',
        frontier: 'Awaiting baseline capture',
        short: '--',
        color: isDarkMode ? '#94a3b8' : '#64748b'
      };
  const statusLabel = t(status.plain, status.label, status.frontier);
  const baseline = useMemo(() => personalBaseline(log), [log]);
  const ghostAge = ghostLn ? vagalAgeFromLn(ghostLn, sex) : null;
  const isPacedDisplay = isPacedBreathingNow() || Boolean(capture && pacedDuringCaptureRef.current);
  const hasLiveSignal = readiness.code !== 'NO_SIGNAL';
  const effectiveArtifactPct = Math.round(
    Math.max(
      Number.isFinite(artifactRate) ? artifactRate * 100 : 0,
      readiness.count >= 8 ? Math.max(0, 100 - readiness.validPct) : 0
    )
  );

  // ---------------------------------------------------------------- cached chart geometry (zero per-frame recomputation)
  const [view, setView] = useState<ChartView>('NORMS');
  const hoverXRef = useRef<number | null>(null);

  const cohortCache = useMemo(
    () =>
      buildCohortCurveCache(
        NORM_MIN_AGE,
        NORM_MAX_AGE,
        a => expectedLnRmssd(a, sex),
        (a, pct) => lnRmssdAtPercentile(a, pct, sex),
        2
      ),
    [sex]
  );

  const trendCache = useMemo(() => {
    const chronoEntries = [...log].sort((a, b) => a.timestamp - b.timestamp);
    const points = computeSevenDayTrend(chronoEntries);
    return { entries: chronoEntries, points };
  }, [log]);

  const pal = useMemo(
    () =>
      isDarkMode
        ? {
            text: '#94a3b8',
            textStrong: '#e2e8f0',
            grid: 'rgba(148,163,184,0.12)',
            bandOuter: 'rgba(56,189,248,0.08)',
            bandInner: 'rgba(56,189,248,0.15)',
            median: 'rgba(148,163,184,0.80)',
            userLine: 'rgba(255,255,255,0.22)',
            ghostStroke: 'rgba(203,213,225,0.75)',
            ghostAura: 'rgba(56,189,248,0.18)',
            captureArc: '#38bdf8',
            trendLine: '#2dd4bf',
            baselineFill: 'rgba(45,212,191,0.10)',
            liveLine: '#38bdf8',
            liveFillTop: 'rgba(56,189,248,0.22)',
            liveFillBot: 'rgba(56,189,248,0.01)',
            noisy: '#fbbf24',
            dotOutline: '#0f172a',
            probeBg: 'rgba(15,23,42,0.94)',
            probeBorder: 'rgba(148,163,184,0.35)',
            hoverLine: 'rgba(148,163,184,0.40)'
          }
        : {
            text: '#475569',
            textStrong: '#0f172a',
            grid: 'rgba(15,23,42,0.09)',
            bandOuter: 'rgba(2,132,199,0.07)',
            bandInner: 'rgba(2,132,199,0.13)',
            median: 'rgba(71,85,105,0.80)',
            userLine: 'rgba(15,23,42,0.22)',
            ghostStroke: 'rgba(51,65,85,0.78)',
            ghostAura: 'rgba(2,132,199,0.14)',
            captureArc: '#0284c7',
            trendLine: '#0d9488',
            baselineFill: 'rgba(13,148,136,0.10)',
            liveLine: '#0284c7',
            liveFillTop: 'rgba(2,132,199,0.18)',
            liveFillBot: 'rgba(2,132,199,0.01)',
            noisy: '#b45309',
            dotOutline: '#ffffff',
            probeBg: 'rgba(255,255,255,0.96)',
            probeBorder: 'rgba(15,23,42,0.22)',
            hoverLine: 'rgba(51,65,85,0.40)'
          },
    [isDarkMode]
  );

  // Reusable scratch buffers for zero-GC 60 fps spline drawing
  const scratchXsRef = useRef(new Float32Array(128));
  const scratchYsHiRef = useRef(new Float32Array(128));
  const scratchYsLoRef = useRef(new Float32Array(128));

  const drawStateRef = useRef({
    userAge,
    sex,
    settledLn,
    settledAge,
    ghostLn,
    statusColor: status.color,
    isDarkMode,
    view,
    cohortCache,
    trendCache,
    baseline,
    isIntuitive,
    isNoisy: readiness.signalNoisy,
    hasLiveSignal,
    captureActive: Boolean(capture),
    captureStartTs: capture?.startTs ?? 0,
    captureDurationSec: capture?.durationSec ?? 180,
    pal
  });
  drawStateRef.current = {
    userAge,
    sex,
    settledLn,
    settledAge,
    ghostLn,
    statusColor: status.color,
    isDarkMode,
    view,
    cohortCache,
    trendCache,
    baseline,
    isIntuitive,
    isNoisy: readiness.signalNoisy,
    hasLiveSignal,
    captureActive: Boolean(capture),
    captureStartTs: capture?.startTs ?? 0,
    captureDurationSec: capture?.durationSec ?? 180,
    pal
  };

  const handleDraw = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const d = drawStateRef.current;
    const p = d.pal;
    const anim = animRef.current;
    anim.pulsePhase = (anim.pulsePhase + dt * 2.2) % (Math.PI * 2);

    ctx.clearRect(0, 0, width, height);
    const padL = 42;
    const padR = 14;
    const padT = 14;
    const padB = 22;
    const plotW = Math.max(10, width - padL - padR);
    const plotH = Math.max(10, height - padT - padB);
    const mapY = (ln: number) =>
      padT + plotH - ((Math.max(LN_MIN, Math.min(LN_MAX, ln)) - LN_MIN) / (LN_MAX - LN_MIN)) * plotH;

    // Shared Y grid (log-spaced RMSSD in ms)
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    for (let i = 0; i < MS_TICKS.length; i++) {
      const ms = MS_TICKS[i];
      const y = mapY(Math.log(ms));
      ctx.strokeStyle = p.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      ctx.fillStyle = p.text;
      ctx.fillText(`${ms}ms`, padL - 5, y + 3);
    }

    const ensureScratch = (n: number) => {
      if (scratchXsRef.current.length < n) {
        scratchXsRef.current = new Float32Array(n);
        scratchYsHiRef.current = new Float32Array(n);
        scratchYsLoRef.current = new Float32Array(n);
      }
      return {
        xs: scratchXsRef.current,
        yHi: scratchYsHiRef.current,
        yLo: scratchYsLoRef.current
      };
    };

    const drawTooltip = (label: string, anchorX: number) => {
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = Math.min(plotW - 4, ctx.measureText(label).width + 12);
      const bx = Math.min(width - padR - tw, Math.max(padL + 2, anchorX + 8));
      const by = padT + 2;
      ctx.fillStyle = p.probeBg;
      ctx.strokeStyle = p.probeBorder;
      ctx.lineWidth = 1;
      ctx.fillRect(bx, by, tw, 18);
      ctx.strokeRect(bx, by, tw, 18);
      ctx.fillStyle = p.textStrong;
      ctx.textAlign = 'left';
      ctx.fillText(label, bx + 6, by + 12, tw - 10);
    };

    // =========================================================================
    // VIEW 1: AGE & SEX COHORT NORMS (Monotone Cubic Spline Percentile Bands)
    // =========================================================================
    if (d.view === 'NORMS') {
      const cache = d.cohortCache;
      const n = cache.ages.length;
      const mapX = (a: number) => padL + ((a - NORM_MIN_AGE) / (NORM_MAX_AGE - NORM_MIN_AGE)) * plotW;
      const { xs, yHi, yLo } = ensureScratch(n);

      for (let i = 0; i < n; i++) xs[i] = mapX(cache.ages[i]);

      // 10-90th percentile ribbon
      for (let i = 0; i < n; i++) {
        yHi[i] = mapY(cache.p90Ln[i]);
        yLo[i] = mapY(cache.p10Ln[i]);
      }
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, yHi, n, false);
      traceMonotoneSplineReverse(ctx, xs, yLo, n, true);
      ctx.closePath();
      ctx.fillStyle = p.bandOuter;
      ctx.fill();

      // 25-75th percentile ribbon (IQR)
      for (let i = 0; i < n; i++) {
        yHi[i] = mapY(cache.p75Ln[i]);
        yLo[i] = mapY(cache.p25Ln[i]);
      }
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, yHi, n, false);
      traceMonotoneSplineReverse(ctx, xs, yLo, n, true);
      ctx.closePath();
      ctx.fillStyle = p.bandInner;
      ctx.fill();

      // Median cohort spline
      for (let i = 0; i < n; i++) yHi[i] = mapY(cache.medianLn[i]);
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, yHi, n, false);
      ctx.strokeStyle = p.median;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // X-axis age labels
      ctx.fillStyle = p.text;
      ctx.textAlign = 'center';
      [20, 30, 40, 50, 60, 70, 80].forEach(a => ctx.fillText(`${a}`, mapX(a), height - 6));

      // Chronological age vertical anchor
      const age = Math.max(NORM_MIN_AGE, Math.min(NORM_MAX_AGE, d.userAge));
      const ux = mapX(age);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = p.userLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ux, padT);
      ctx.lineTo(ux, padT + plotH);
      ctx.stroke();
      ctx.restore();

      // Live gliding ghost marker + optional capture progress halo
      const liveTargetLn = ghostRef.current?.ln ?? d.ghostLn;
      if (d.hasLiveSignal && liveTargetLn && liveTargetLn > 0) {
        if (!anim.ghostPrimed) {
          anim.ghostLn = liveTargetLn;
          anim.ghostPrimed = true;
        } else {
          anim.ghostLn = glide(anim.ghostLn, liveTargetLn, 4.5, dt);
        }
        const gy = mapY(anim.ghostLn);

        // Soft breathing aura
        const pulseR = 8 + 2.2 * Math.sin(anim.pulsePhase);
        ctx.fillStyle = d.isNoisy ? 'rgba(251,191,36,0.18)' : p.ghostAura;
        ctx.beginPath();
        ctx.arc(ux, gy, pulseR, 0, Math.PI * 2);
        ctx.fill();

        if (d.captureActive && d.captureDurationSec > 0) {
          const prog = Math.min(1, Math.max(0, (Date.now() - d.captureStartTs) / (d.captureDurationSec * 1000)));
          ctx.strokeStyle = p.captureArc;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(ux, gy, 10, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.arc(ux, gy, 5, 0, Math.PI * 2);
        ctx.strokeStyle = d.isNoisy ? p.noisy : p.ghostStroke;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      } else {
        anim.ghostPrimed = false;
      }

      // Settled reading + horizontal projection onto median curve (vagal age)
      if (d.settledLn > 0) {
        const targetVa = Number.isFinite(d.settledAge.age)
          ? Math.max(NORM_MIN_AGE, Math.min(NORM_MAX_AGE, d.settledAge.age))
          : age;
        if (!anim.settledPrimed) {
          anim.settledLn = d.settledLn;
          anim.settledAge = targetVa;
          anim.settledPrimed = true;
        } else {
          anim.settledLn = glide(anim.settledLn, d.settledLn, 6.0, dt);
          anim.settledAge = glide(anim.settledAge, targetVa, 6.0, dt);
        }

        const sy = mapY(anim.settledLn);
        if (Number.isFinite(d.settledAge.age)) {
          const vx = mapX(anim.settledAge);
          ctx.save();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = d.statusColor;
          ctx.globalAlpha = 0.72;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(ux, sy);
          ctx.lineTo(vx, sy);
          ctx.stroke();
          ctx.restore();

          ctx.beginPath();
          ctx.arc(vx, sy, 3.2, 0, Math.PI * 2);
          ctx.fillStyle = d.statusColor;
          ctx.fill();

          const ageTag = `~${formatAge(d.settledAge.age, d.settledAge.bound)}y`;
          const alignRight = vx > width - padR - 54;
          const labelX = alignRight ? Math.max(padL + 36, vx - 6) : Math.min(width - padR - 36, vx + 6);
          const labelY = Math.max(padT + 12, sy - 6);
          ctx.fillStyle = d.statusColor;
          ctx.textAlign = alignRight ? 'right' : 'left';
          ctx.fillText(ageTag, labelX, labelY);
        }

        ctx.beginPath();
        ctx.arc(ux, sy, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = d.statusColor;
        ctx.fill();
        ctx.strokeStyle = p.dotOutline;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      } else {
        anim.settledPrimed = false;
      }

      // Interactive 60 fps hover crosshair probe
      const hxRel = hoverXRef.current;
      if (hxRel !== null && hxRel >= 0 && hxRel <= 1) {
        const hx = padL + hxRel * plotW;
        const ha = NORM_MIN_AGE + hxRel * (NORM_MAX_AGE - NORM_MIN_AGE);
        ctx.save();
        ctx.strokeStyle = p.hoverLine;
        ctx.setLineDash([2, 2]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, padT);
        ctx.lineTo(hx, padT + plotH);
        ctx.stroke();
        ctx.restore();

        const med = Math.exp(expectedLnRmssd(ha, d.sex));
        const p25 = Math.exp(lnRmssdAtPercentile(ha, 25, d.sex));
        const p75 = Math.exp(lnRmssdAtPercentile(ha, 75, d.sex));
        const label = d.isIntuitive
          ? `Age ${Math.round(ha)}: typical ${med.toFixed(0)} ms (most ${p25.toFixed(0)}-${p75.toFixed(0)})`
          : `${Math.round(ha)}y: median ${med.toFixed(0)} ms (IQR ${p25.toFixed(0)}-${p75.toFixed(0)})`;
        drawTooltip(label, hx);
      }
      return;
    }

    // =========================================================================
    // VIEW 2: PERSONAL LONGITUDINAL TREND (Cached O(N) 7-Day Spline Mean)
    // =========================================================================
    if (d.view === 'TREND') {
      const { entries, points } = d.trendCache;
      if (entries.length === 0) {
        ctx.fillStyle = p.text;
        ctx.textAlign = 'center';
        ctx.fillText(
          d.isIntuitive
            ? 'No saved calm readings yet. Connect your strap and take one to start your trend.'
            : 'No settled readings on file. Complete a real-sensor capture to start your longitudinal trend.',
          padL + plotW / 2,
          padT + plotH / 2
        );
        return;
      }

      const tMax = Math.max(Date.now(), entries[entries.length - 1].timestamp);
      const tMin = Math.min(entries[0].timestamp, tMax - 7 * 86400000);
      const mapT = (tVal: number) => padL + ((tVal - tMin) / Math.max(1, tMax - tMin)) * plotW;

      // Personal baseline +/- 1 SD band
      if (d.baseline) {
        const yTop = mapY(d.baseline.mean + d.baseline.sd);
        const yBot = mapY(d.baseline.mean - d.baseline.sd);
        ctx.fillStyle = p.baselineFill;
        ctx.fillRect(padL, yTop, plotW, Math.max(2, yBot - yTop));
      }

      // Cohort median reference for chronological age
      const cy = mapY(expectedLnRmssd(d.userAge, d.sex));
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = p.median;
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.moveTo(padL, cy);
      ctx.lineTo(padL + plotW, cy);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = p.text;
      ctx.textAlign = 'right';
      ctx.fillText(
        d.isIntuitive ? `typical at ${d.userAge}` : `age-${d.userAge} median`,
        padL + plotW,
        Math.max(padT + 11, cy - 4)
      );

      // 7-day rolling mean via monotone cubic spline (deduplicate identical x timestamps for monotone spline)
      const nPts = points.length;
      if (nPts >= 2) {
        const { xs, yHi } = ensureScratch(nPts);
        let cnt = 0;
        for (let i = 0; i < nPts; i++) {
          const x = mapT(points[i].timestamp);
          const y = mapY(points[i].rollingMeanLn);
          if (cnt > 0 && x - xs[cnt - 1] < 0.5) {
            yHi[cnt - 1] = y;
          } else {
            xs[cnt] = x;
            yHi[cnt] = y;
            cnt++;
          }
        }
        if (cnt >= 2) {
          ctx.beginPath();
          traceMonotoneSpline(ctx, xs, yHi, cnt, false);
          ctx.strokeStyle = p.trendLine;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }

      // Individual settled readings
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const x = mapT(e.timestamp);
        const y = mapY(e.lnRmssd);
        const col = statusFor(zScoreFor(e.lnRmssd, d.userAge, d.sex), d.isDarkMode).color;
        if (e.pacedBreathing) {
          ctx.beginPath();
          ctx.arc(x, y, 6, 0, Math.PI * 2);
          ctx.strokeStyle = p.noisy;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(x, y, 3.6, 0, Math.PI * 2);
        if (e.morning) {
          ctx.fillStyle = col;
          ctx.fill();
        } else {
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      // Date ticks
      ctx.fillStyle = p.text;
      ctx.textAlign = 'center';
      for (let i = 0; i <= 3; i++) {
        const tVal = tMin + ((tMax - tMin) * i) / 3;
        const dtObj = new Date(tVal);
        ctx.fillText(`${dtObj.getMonth() + 1}/${dtObj.getDate()}`, padL + (plotW * i) / 3, height - 6);
      }

      // Hover probe
      const hxRel = hoverXRef.current;
      if (hxRel !== null && hxRel >= 0 && hxRel <= 1) {
        const tHover = tMin + hxRel * (tMax - tMin);
        let best = entries[0];
        let bestDist = Math.abs(best.timestamp - tHover);
        for (let i = 1; i < entries.length; i++) {
          const dist = Math.abs(entries[i].timestamp - tHover);
          if (dist < bestDist) {
            best = entries[i];
            bestDist = dist;
          }
        }
        const bx = mapT(best.timestamp);
        const by = mapY(best.lnRmssd);
        ctx.beginPath();
        ctx.arc(bx, by, 6.5, 0, Math.PI * 2);
        ctx.strokeStyle = p.textStrong;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        const dtObj = new Date(best.timestamp);
        const va = vagalAgeFromLn(best.lnRmssd, d.sex);
        const label = `${dtObj.getMonth() + 1}/${dtObj.getDate()} ${String(dtObj.getHours()).padStart(2, '0')}:${String(dtObj.getMinutes()).padStart(2, '0')} · ${best.rmssd.toFixed(0)}ms · ~${formatAge(va.age, va.bound)}y${best.pacedBreathing ? ' [paced]' : ''}`;
        drawTooltip(label, bx);
      }
      return;
    }

    // =========================================================================
    // VIEW 3: LIVE 60 s RESTING STABILITY WINDOW (Cached Rolling RMSSD Spline)
    // =========================================================================
    const series = liveSeriesRef.current;
    const nowMs = Date.now();
    const tEnd = nowMs;
    const tStart = tEnd - LIVE_TRACE_SPAN_SEC * 1000;
    const mapT = (tVal: number) => padL + ((tVal - tStart) / (LIVE_TRACE_SPAN_SEC * 1000)) * plotW;

    // Age median reference line
    const cy = mapY(expectedLnRmssd(d.userAge, d.sex));
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = p.median;
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    ctx.moveTo(padL, cy);
    ctx.lineTo(padL + plotW, cy);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = p.text;
    ctx.textAlign = 'right';
    ctx.fillText(
      d.isIntuitive ? `typical at ${d.userAge}` : `age-${d.userAge} median`,
      padL + plotW,
      Math.max(padT + 11, cy - 4)
    );

    // X-axis relative time labels
    ctx.fillStyle = p.text;
    ctx.textAlign = 'center';
    [60, 45, 30, 15, 0].forEach(secAgo => {
      const x = padL + ((LIVE_TRACE_SPAN_SEC - secAgo) / LIVE_TRACE_SPAN_SEC) * plotW;
      ctx.fillText(secAgo === 0 ? 'now' : `-${secAgo}s`, x, height - 6);
    });

    if (!d.hasLiveSignal || series.length < 2) {
      ctx.fillStyle = p.text;
      ctx.textAlign = 'center';
      ctx.fillText(
        d.isIntuitive
          ? 'Waiting for enough steady heartbeats to draw your live recovery curve...'
          : 'Collecting ectopic-filtered beats for 60 s resting RMSSD stability window...',
        padL + plotW / 2,
        padT + plotH / 2
      );
      return;
    }

    const nPts = series.length;
    const { xs, yHi } = ensureScratch(nPts);
    const smoothLns = liveSmoothLnsRef.current;

    let cnt = 0;
    for (let i = 0; i < nPts; i++) {
      const x = Math.max(padL, Math.min(padL + plotW, mapT(series[i].t)));
      const lnVal = smoothLns.length === nPts ? smoothLns[i] : series[i].lnRmssd;
      const y = mapY(lnVal);
      if (cnt > 0 && x - xs[cnt - 1] < 0.5) {
        yHi[cnt - 1] = y;
      } else {
        xs[cnt] = x;
        yHi[cnt] = y;
        cnt++;
      }
    }

    if (cnt >= 2) {
      const fillGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
      fillGrad.addColorStop(0, d.isNoisy ? 'rgba(251,191,36,0.20)' : p.liveFillTop);
      fillGrad.addColorStop(1, p.liveFillBot);

      ctx.beginPath();
      ctx.moveTo(xs[0], padT + plotH);
      traceMonotoneSpline(ctx, xs, yHi, cnt, true);
      ctx.lineTo(xs[cnt - 1], padT + plotH);
      ctx.closePath();
      ctx.fillStyle = fillGrad;
      ctx.fill();

      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, yHi, cnt, false);
      ctx.strokeStyle = d.isNoisy ? p.noisy : p.liveLine;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Leading live pulse dot
      const headX = xs[cnt - 1];
      const headY = yHi[cnt - 1];
      ctx.fillStyle = d.isNoisy ? 'rgba(251,191,36,0.25)' : p.ghostAura;
      ctx.beginPath();
      ctx.arc(headX, headY, 6 + 1.8 * Math.sin(anim.pulsePhase), 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = d.isNoisy ? p.noisy : p.liveLine;
      ctx.beginPath();
      ctx.arc(headX, headY, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Hover probe on live window
    const hxRel = hoverXRef.current;
    if (hxRel !== null && hxRel >= 0 && hxRel <= 1) {
      const tHover = tStart + hxRel * (LIVE_TRACE_SPAN_SEC * 1000);
      let best = series[0];
      let bestDist = Math.abs(best.t - tHover);
      for (let i = 1; i < series.length; i++) {
        const dist = Math.abs(series[i].t - tHover);
        if (dist < bestDist) {
          best = series[i];
          bestDist = dist;
        }
      }
      const px = Math.max(padL, Math.min(padL + plotW, mapT(best.t)));
      const py = mapY(best.lnRmssd);
      ctx.save();
      ctx.strokeStyle = p.hoverLine;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(px, padT);
      ctx.lineTo(px, padT + plotH);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = p.textStrong;
      ctx.beginPath();
      ctx.arc(px, py, 3.5, 0, Math.PI * 2);
      ctx.fill();

      const secAgo = Math.max(0, Math.round((tEnd - best.t) / 1000));
      const label = d.isIntuitive
        ? `-${secAgo}s · ${best.rmssd.toFixed(0)} ms · ${Math.round(best.hr)} bpm`
        : `-${secAgo}s · RMSSD ${best.rmssd.toFixed(1)} ms (ln ${best.lnRmssd.toFixed(2)}) · ${Math.round(best.hr)} bpm`;
      drawTooltip(label, px);
    }
  }, []);

  const onChartPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const plotW = rect.width - 42 - 14;
    if (plotW <= 0) return;
    const f = (e.clientX - rect.left - 42) / plotW;
    hoverXRef.current = f >= 0 && f <= 1 ? f : null;
  };

  const exportCsv = () => {
    try {
      const blob = new Blob([vagalLogToCsv(log)], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vagal-age-log-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // Ignore browser download restriction
    }
  };

  const cancelCapture = () => {
    captureBeatsRef.current = [];
    pacedDuringCaptureRef.current = false;
    sqiTrippedDuringCaptureRef.current = false;
    setCapture(null);
  };

  // ---------------------------------------------------------------- tri-lens copy
  const ageStr = latest ? formatAge(settledAge.age, settledAge.bound) : '--';

  const readinessText = useMemo(() => {
    if (capture) {
      return t(
        `Calm reading in progress · ${formatMmSs(captureRemaining)} left`,
        `Settled capture in progress · ${formatMmSs(captureRemaining)} left`,
        `Sampling resting vagal trajectory · ${formatMmSs(captureRemaining)} left`
      );
    }
    switch (readiness.code) {
      case 'NO_SIGNAL':
        return isConnected === false && !isSimulating
          ? t(
              'Connect your heart strap to start a calm reading',
              'No heart-rate sensor connected — connect Polar H10 or BLE HRM',
              'Awaiting live cardiac stream for vagal reserve sampling'
            )
          : t(
              'Waiting for heartbeats...',
              'Waiting for clean RR intervals...',
              'Awaiting cardiac beat stream...'
            );
      case 'NOISY':
        return !isConnected
          ? t(
              'Demo rhythm settling...',
              'Simulated rhythm settling...',
              'Synthetic rhythm stabilizing...'
            )
          : t(
              'Signal looks shaky — adjust your strap and sit still briefly',
              `Signal noisy (${effectiveArtifactPct}% artifacts) — check electrode contact`,
              `Artifact gate active (${effectiveArtifactPct}%) — stabilize contact before sampling`
            );
      case 'WARMING_UP':
        return t(
          `Settling into your heart rhythm (${Math.round(readiness.warmupSec)}/${VAGAL_WARMUP_SEC}s)`,
          `Warming up 30 s stationarity window (${Math.round(readiness.warmupSec)}/${VAGAL_WARMUP_SEC}s · ${readiness.count} clean beats)`,
          `Calibrating resting window (${Math.round(readiness.warmupSec)}/${VAGAL_WARMUP_SEC}s · ${readiness.count} NN)`
        );
      case 'SETTLING':
        return t(
          `Heart rate still drifting (${readiness.hrDriftBpm.toFixed(1)} bpm shift) — stay still a moment`,
          `HR non-stationary (linear drift ${readiness.hrDriftBpm.toFixed(1)} bpm over 30 s) — wait to settle`,
          `Autonomic transient active (${readiness.hrDriftBpm.toFixed(1)} bpm drift) — allow equilibrium`
        );
      case 'PACED':
        return t(
          'Slow guided breathing active — breathe normally for a fair age comparison',
          'Paced/slow breathing (<9 BPM) inflates RMSSD vs spontaneous resting norms',
          'Resonant breathing active — return to spontaneous pace for resting vagal age'
        );
      case 'READY':
      default:
        return t(
          'Steady and ready — sit or lie still and breathe naturally',
          `Stationary resting baseline ready (drift ${readiness.hrDriftBpm.toFixed(1)} bpm · ${Math.round(readiness.validPct)}% clean NN)`,
          `Resting equilibrium reached (drift ${readiness.hrDriftBpm.toFixed(1)} bpm) — ready to sample bio-time`
        );
    }
  }, [capture, captureRemaining, readiness, isConnected, isSimulating, effectiveArtifactPct, t]);

  const coachingCue = (() => {
    if (readiness.signalNoisy) {
      return t(
        'Your heart strap signal is noisy right now. Wet the pads, adjust the fit, and stay still briefly before taking a reading.',
        'Signal quality gate active (>20% beat artifacts or epoch rejected). Restore clean strap contact; corrupted captures are blocked from saving.',
        'Artifact intrusion detected in the beat stream. Stabilize sensor-skin coupling so vagal reserve estimates remain uncorrupted.'
      );
    }
    if (capture) {
      return t(
        `Stay still and breathe naturally. About ${captureRemaining} seconds left.`,
        `Capturing ectopic-filtered settled window: ${captureRemaining} s remaining, ${readiness.count} clean beats in the last 30 s.`,
        `Integrating resting parasympathetic tone: ${captureRemaining} s remaining; avoid slow paced breathing during baseline sampling.`
      );
    }
    if (!latest) {
      return t(
        'Sit or lie still for half a minute, then press Start to take a calm 3-minute reading.',
        'No settled reading on file. Run a 2-5 min rested real-sensor capture; single-beat values are not age-comparable.',
        'No resting anchor recorded yet. Capture a 2-5 min spontaneous baseline with your sensor to calibrate biological age.'
      );
    }
    if (lens === 'INTUITIVE') {
      return ageDelta <= 0
        ? `Your nervous system reads like a ${ageStr}-year-old's, about ${Math.abs(ageDelta)} years younger than you. Morning readings are the fairest comparison.`
        : `Your nervous system reads like a ${ageStr}-year-old's today. Sleep, stress, and caffeine shift this a lot; watch your weekly trend rather than one day.`;
    }
    return `ln(RMSSD) ${settledLn.toFixed(2)} vs age-${userAge} median ${expectedLnRmssd(userAge, sex).toFixed(2)} · Z ${settledZ >= 0 ? '+' : ''}${settledZ.toFixed(2)} · P${Math.round(settledPct)}.`;
  })();

  const subtitle = t(
    `How young your resting nervous system reads · ${statusLabel}`,
    `Age & sex RMSSD norm model · ${status.label}`,
    `Adaptive biological time & vagal reserve · ${status.frontier}`
  );

  const inspectorText: Record<Exclude<InspectorKey, null>, string> = {
    AGE: latest
      ? t(
          `Your last calm reading matches a typical ${ageStr}-year-old. ${
            ageDelta <= 0
              ? `That is ${Math.abs(ageDelta)} years younger than your age.`
              : `That is ${ageDelta} years older than your age; a rough night or stressful day can easily shift this.`
          }`,
          `Vagal age is the age at which the cohort median ln(RMSSD) equals your settled ln(RMSSD) (${settledLn.toFixed(2)}). Delta vs chronological: ${ageDelta > 0 ? '+' : ''}${ageDelta}y. Capture quality ${Math.round(latest.quality)}/100 over ${latest.durationSec}s.`,
          `Biological time projection maps your resting vagal tone (${latest.rmssd.toFixed(0)} ms) onto the population elasticity curve (${ageDelta > 0 ? '+' : ''}${ageDelta}y vs calendar age). Track multi-week shifts in the 7-day spline.`
        )
      : t(
          'Take a calm reading with your heart strap to estimate your nervous-system age.',
          'Complete a rested real-sensor capture to estimate autonomic vagal age.',
          'Capture a resting baseline to project your autonomic elasticity onto biological time.'
        ),
    ZSCORE: latest
      ? t(
          `You score higher than about ${Math.round(settledPct)} out of 100 people your age${sex === 'pooled' ? '' : ' and group'}. Most healthy adults land near the middle.`,
          `Z ${settledZ >= 0 ? '+' : ''}${settledZ.toFixed(2)} SD (P${Math.round(settledPct)}) relative to the age-${userAge} ${sex === 'pooled' ? 'pooled' : sex} median, sigma(ln RMSSD) = 0.50. About 68% of healthy adults fall within +/-1 SD.`,
          `Normalized cohort displacement Z = ${settledZ >= 0 ? '+' : ''}${settledZ.toFixed(2)} sigma (P${Math.round(settledPct)}). Positive displacement reflects higher vagal reserve relative to calendar peers.`
        )
      : t(
          'Take a calm reading to see how your recovery compares with people your age.',
          'Complete a settled capture to compute your age- and sex-stratified Z-score.',
          'Capture a resting anchor to position your autonomic reserve within your age distribution.'
        ),
    LN_RMSSD: latest
      ? t(
          `Your last saved calm reading was ${latest.rmssd.toFixed(0)} ms. Higher numbers generally mean stronger rest-and-recovery tone. ${
            baseline ? `Your usual level is around ${Math.exp(baseline.mean).toFixed(0)} ms.` : 'After three readings you will see your usual personal range.'
          }`,
          `Settled ectopic-filtered RMSSD ${latest.rmssd.toFixed(1)} ms (ln ${settledLn.toFixed(2)}). Live smoothed estimate: ${
            ghostLn ? `${Math.exp(ghostLn).toFixed(0)} ms` : '--'
          }. ${
            baseline
              ? `Personal ${baseline.morningOnly ? 'morning ' : ''}baseline: ${Math.exp(baseline.mean).toFixed(0)} ms (n=${baseline.count}).`
              : 'Three or more real-sensor readings establish your personal baseline band.'
          }`,
          `Log-vagal amplitude ln(RMSSD) = ${settledLn.toFixed(2)} (${latest.rmssd.toFixed(1)} ms) linearizes parasympathetic modulation across decades. ${
            baseline ? `Personal attractor baseline: ${Math.exp(baseline.mean).toFixed(0)} ms (n=${baseline.count}).` : 'Log three rested mornings to establish your personal attractor band.'
          }`
        )
      : t(
          'This measures how flexibly your heartbeat varies from beat to beat while calm. Higher flexibility usually reflects stronger recovery.',
          'Natural log-transformed RMSSD normalizes skew across individuals and age cohorts for valid Z-score comparisons.',
          'ln(RMSSD) quantifies fast vagal brake amplitude on a scale where fractional changes in recovery are directly comparable.'
        )
  };

  const chartLegendHtml =
    view === 'NORMS'
      ? t(
          'Solid dot = saved reading · hollow ring = right now · shading = typical range for each age',
          'Solid = settled reading · ring = live EMA · bands = 25-75th & 10-90th percentile',
          'Solid = anchored bio-age · ring = live vagal field · bands = cohort elasticity percentiles'
        )
      : view === 'TREND'
        ? t(
            'Solid = morning · hollow = other time · teal line = weekly average · shading = your usual range',
            'Solid = morning (4-11h) · hollow = other · line = 7-day spline mean · band = baseline +/-1 SD',
            'Solid = morning anchor · hollow = daytime · spline = 7-day bio-time arc · amber ring = paced'
          )
        : t(
            'Last 60 seconds of live beat-to-beat recovery · dashed line = typical for your age',
            'Rolling 12-beat ectopic-filtered RMSSD over last 60 s · dashed = age-cohort median',
            'Live 60 s parasympathetic trajectory · dashed = chronological cohort reference'
          );

  const ghostAgeStr =
    ghostAge && Number.isFinite(ghostAge.age) ? formatAge(ghostAge.age, ghostAge.bound) : null;
  const ghostRmssdMs = ghostLn ? Math.exp(ghostLn) : null;
  const baselineMeanMs = baseline ? Math.exp(baseline.mean) : null;

  const formatAgeForEntry = useCallback(
    (entry: VagalAgeEntry) => {
      const va = vagalAgeFromLn(entry.lnRmssd, sex);
      const col = statusFor(zScoreFor(entry.lnRmssd, userAge, sex), isDarkMode).color;
      return { str: formatAge(va.age, va.bound), color: col };
    },
    [sex, userAge, isDarkMode]
  );

  return (
    <ModuleWrapper
      title={{
        intuitive: 'Nervous System Age',
        empirical: 'Autonomic Bio-Age & Norms',
        frontier: 'Adaptive Biological Time & Vagal Reserve'
      }}
      subtitle={subtitle}
      icon={<Sparkles className="w-4 h-4 text-cyan-700 dark:text-cyan-400" />}
      isDarkMode={isDarkMode}
      headerContent={
        <HeaderStatusReadout
          label={t('Body age', 'Bio-Age', 'Bio-Time')}
          value={ageStr}
          unit={isIntuitive ? 'years' : 'yr'}
          accentColor={status.color}
        />
      }
      coachingPrefix={isIntuitive ? undefined : statusLabel}
      coachingAccentColor={status.color}
      coachingCue={isIntuitive ? undefined : coachingCue}
      {...props}
    >
      {isIntuitive ? (
        <VagalAgeIntuitiveBento
          userAge={userAge}
          ageDraft={ageDraft}
          sex={sex}
          profileSessionOnlyNote={profileSessionOnlyNote}
          isOffline={isOffline}
          isSimulating={isSimulating}
          isConnected={isConnected}
          hasLiveSignal={hasLiveSignal}
          readiness={readiness}
          capture={capture}
          durationSec={durationSec}
          captureProgress={captureProgress}
          captureRemaining={captureRemaining}
          captureChime={captureChime}
          isMasterMuted={isMasterMuted}
          captureNotice={captureNotice}
          lastResultId={lastResultId}
          latest={latest}
          ageStr={ageStr}
          ageDelta={ageDelta}
          settledPct={settledPct}
          statusColor={status.color}
          statusLabel={statusLabel}
          ghostRmssdMs={ghostRmssdMs}
          ghostAgeStr={ghostAgeStr}
          liveHr={metrics.meanHr ?? 0}
          baselineMeanMs={baselineMeanMs}
          baselineCount={baseline?.count ?? 0}
          isPacedDisplay={isPacedDisplay}
          pacerActiveNow={pacerActiveNow}
          canStopPacer={Boolean(onStopPacer || bridgeSnap?.onToggleRun)}
          view={view}
          log={log}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          onAgeDraftChange={setAgeDraft}
          onUpdateAge={updateAge}
          onUpdateSex={updateSex}
          onSetDurationSec={setDurationSec}
          onToggleCaptureChime={toggleCaptureChime}
          onStartCapture={startCapture}
          onCancelCapture={cancelCapture}
          onStopLinkedPacer={handleStopLinkedPacer}
          onOpenBreathPacer={onOpenBreathPacer}
          onDismissCaptureNotice={() => setCaptureNotice(null)}
          onChangeView={setView}
          onDrawMainChart={handleDraw}
          onChartPointerMove={onChartPointerMove}
          onChartPointerLeave={() => {
            hoverXRef.current = null;
          }}
          onDeleteLogEntry={entryId => setLog(deleteVagalEntry(entryId))}
          onClearLog={() => setLog(clearVagalLog())}
          formatAgo={formatAgo}
          formatAgeForEntry={formatAgeForEntry}
        />
      ) : (
        <VagalAgeEmpiricalBento
          id={props.id}
          userAge={userAge}
          ageDraft={ageDraft}
          sex={sex}
          profileSessionOnlyNote={profileSessionOnlyNote}
          isConnected={isConnected}
          isSimulating={isSimulating}
          hasLiveSignal={hasLiveSignal}
          readiness={readiness}
          effectiveArtifactPct={effectiveArtifactPct}
          capture={capture}
          durationSec={durationSec}
          durations={DURATIONS}
          captureProgress={captureProgress}
          captureChime={captureChime}
          isMasterMuted={isMasterMuted}
          captureNotice={captureNotice}
          lastResultId={lastResultId}
          latest={latest}
          ageStr={ageStr}
          settledLn={settledLn}
          settledZ={settledZ}
          settledPct={settledPct}
          ageDelta={ageDelta}
          statusColor={status.color}
          ghostLn={ghostLn}
          ghostAge={ghostAge}
          baseline={baseline}
          isPacedDisplay={isPacedDisplay}
          pacerActiveNow={pacerActiveNow}
          canStopPacer={Boolean(onStopPacer || bridgeSnap?.onToggleRun)}
          view={view}
          readinessText={readinessText}
          chartLegendHtml={chartLegendHtml}
          inspectorText={inspectorText}
          metrics={metrics}
          sdnn={sdnn}
          alpha1={alpha1}
          alpha1Ready={alpha1Ready}
          sampEn={sampEn}
          hrCorrectedHrv={hrCorrectedHrv}
          log={log}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          t={t}
          onAgeDraftChange={setAgeDraft}
          onUpdateAge={updateAge}
          onUpdateSex={updateSex}
          onSetDurationSec={setDurationSec}
          onToggleCaptureChime={toggleCaptureChime}
          onStartCapture={startCapture}
          onCancelCapture={cancelCapture}
          onStopLinkedPacer={handleStopLinkedPacer}
          onOpenBreathPacer={onOpenBreathPacer}
          onChangeView={setView}
          onDrawMainChart={handleDraw}
          onChartPointerMove={onChartPointerMove}
          onChartPointerLeave={() => {
            hoverXRef.current = null;
          }}
          onExportCsv={exportCsv}
          onDeleteLogEntry={entryId => setLog(deleteVagalEntry(entryId))}
          onClearLog={() => setLog(clearVagalLog())}
          formatAgo={formatAgo}
          formatAgeForEntry={formatAgeForEntry}
        />
      )}
    </ModuleWrapper>
  );
};
