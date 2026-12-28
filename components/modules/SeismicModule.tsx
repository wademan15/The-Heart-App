import React, { Suspense, lazy, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Activity } from 'lucide-react';
import { fillWrappedCentered } from '../../services/canvasText';
import { fade, getChartColors, setChartFont, type ChartColors } from '../../services/chartColors';
import { useChartColors } from '../../hooks/useChartColors';
import { BreathPhase, SeismicMetrics } from '../../types';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { CanvasDrawContext } from '../shared/CanvasStage';
import { GlobalLensContext } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { ValveDistilled } from './seismic/ValveDistilled';
import { SeismicIntuitiveBento } from './seismic/SeismicIntuitiveBento';
import { clarityOf, computeSeismicIntuitiveSummary } from './seismic/seismicIntuitiveCanvas';
import { useTapRecords } from './seismic/useTapRecords';
import { ValveEmpirical } from './seismic/ValveEmpirical';
import { mmss, type SteadyBeat } from './seismic/valveCanvas';
import { valveGuide } from './seismic/valveGuide';
import { useMasterMute } from '../../hooks/useSettled';
import { useValveVoice } from './seismic/useValveVoice';
import type { ValveModel } from './seismic/valveModel';
import type { ValveView } from './seismic/ValveHeartStage';
import { SpectrumFluid, glide, traceMonotoneSpline, traceMonotoneSplineReverse } from '../../services/superfluidSpectrum';
import { EcgProcessor } from '../../services/ecgDsp';
import { audioArbiter } from '../../services/audioArbiter';
import { breathSessionBridge } from '../../services/breathSessionBridge';
import { distilledView } from '../../services/distilledView';
import { instrumentJourney, viewJourney } from '../../services/instrumentJourney';
import { VIEW_JOURNEYS } from '../../config/instrumentJourneys';
import { valveSession } from '../../services/valveSession';
import { CLEAR_HEART, valveSound } from '../../services/valveSound';
import { valveTimesOf } from '../../services/valvePlayhead';
import { calmBeat, keepBeat, loadBeats, shapeOf, type KeptBeat } from '../../services/valveBeats';
import {
  AccSample,
  SEISMIC_HISTORY_COLS,
  SEISMIC_LIVE_TRACE_COLS,
  SEISMIC_LIVE_WINDOW_SEC,
  SEISMIC_MAX_BINS,
  SEISMIC_VALVE_HI_HZ,
  SEISMIC_VALVE_LO_HZ,
  ScgDetectionMode,
  SeismicAnalyzer,
  SeismicHistoryPoint,
  SeismicOperationalState,
  SeismicRawSnapshot,
  emptySeismicSnapshot,
  evaluateSeismicState,
  formatSeismicCsv,
  resolveSeismicProvenance
} from '../../services/seismicDsp';

/** The private copy for dialing the instrument in; every other build drops this. */
const DIAL_IN = import.meta.env.VITE_DIAL_IN === '1';
const DemoMove = DIAL_IN ? lazy(() => import('./seismic/DemoMove')) : null;

interface SeismicModuleProps {
  id: string;
  index: number;
  /** Legacy worker metrics (kept for API compatibility; module computes full valve-band & ensemble SCG). */
  metrics: SeismicMetrics;
  pepLatency?: number;
  accBuffer: React.MutableRefObject<AccSample[]>;
  ecgBuffer?: React.MutableRefObject<{ i: number; v: number; hwT?: number }[]>;
  /** Optional Gold-Standard provenance, SQI, respiratory & central Breath Pacer props from App.tsx */
  isConnected?: boolean;
  isSimulating?: boolean;
  isAccActive?: boolean;
  epochRejected?: boolean;
  artifactRate?: number;
  chestRespBpm?: number;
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

const LIVE_CONVEYOR_LAG_MS = 280; // ~1 BLE packet buffer -> silky 60 fps real-data scroll with zero invented samples
const HISTORY_MAX_POINTS = 450; // 15 minutes, one point every 2 s
/** A visit's beat is kept from here on, and again every few seconds as it gets better. */
const KEEP_FROM_SEC = 30;
const KEEP_EVERY_MS = 10_000;
const JOURNEY = VIEW_JOURNEYS.seismic_still;

const niceFreqStep = (nyq: number): number => (nyq > 80 ? 25 : nyq > 40 ? 10 : nyq > 20 ? 5 : 2);

/** Intuitive: the last 5 minutes, and a breath at 6 a minute with a longer way out. */
const TREND_POINTS = 150;
const CALM_BREATHS_PER_MIN = 6;
const CALM_INHALE_SHARE = 0.4;

function stateColor(opState: SeismicOperationalState, c: ChartColors): string {
  if (opState === 'DISCONNECTED' || opState === 'WARMUP') return c.muted;
  if (opState === 'CRISP_VALVES') return c.heart;
  return opState === 'TRACKING' ? c.heartSoft : c.attention;
}

const wallMs = (): number => performance.timeOrigin + performance.now();

/** Times of the ECG's beats: empty until it has found one, null when there is no ECG. */
const ecgBeatTimes = (ecg: EcgProcessor): number[] | null =>
  ecg.t.length > 0 ? ecg.peaks.map(p => p.trueT ?? p.t) : null;

/** The breath guide as the sound hears it. */
const guideAir = (): { through: number; out: boolean } | null => {
  const guide = breathSessionBridge.getSnapshot();
  if (!guide?.isRunning) return null;
  const out = /exhale|out/i.test(guide.phaseLabel);
  return out || /inhale|in\b/i.test(guide.phaseLabel) ? { through: guide.progress, out } : null;
};

export const SeismicModule: React.FC<SeismicModuleProps> = ({
  id,
  index,
  accBuffer,
  ecgBuffer,
  isConnected,
  isSimulating,
  isAccActive,
  epochRejected = false,
  artifactRate = 0,
  isPacerRunning = false,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer,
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
  const distilled = useSyncExternalStore(distilledView.subscribe, distilledView.isOn);
  const isIntuitive = globalLens === 'INTUITIVE';
  /** The Intuitive view itself: Distilled keeps the Intuitive lens but has a screen of its own. */
  const inPlain = isIntuitive && !distilled;
  const chart = useChartColors();

  const [gainZoom, setGainZoom] = useState<1 | 2 | 4>(1);
  const [scgMode, setScgMode] = useState<ScgDetectionMode>('ECG_GATED');
  const [isFrozen, setIsFrozen] = useState(false);
  const [listening, setListening] = useState(() => valveSound.isActive());
  const [wantsSound, setWantsSound] = useState(true);
  const hearsVisitRef = useRef(true);
  hearsVisitRef.current = distilled && wantsSound;
  const [notice, setNotice] = useState<string | null>(null);
  const [kept, setKept] = useState<KeptBeat[]>(loadBeats);
  const [visit, setVisit] = useState({ open: 0, quietSec: 0 });
  const [goalAt, setGoalAt] = useState<number | null>(null);
  const { streakSec, baseline, tick: countStreak, saveBaseline, clear: clearRecords, restart: restartStreak } = useTapRecords();
  const [guideRunning, setGuideRunning] = useState(() => Boolean(breathSessionBridge.getSnapshot()?.isRunning));

  const [snap, setSnap] = useState<SeismicRawSnapshot>(emptySeismicSnapshot);
  const [lastSampleWallMs, setLastSampleWallMs] = useState(0);
  const [nowWallMs, setNowWallMs] = useState(() => Date.now());

  // DSP engines & zero-GC canvas buffers
  const analyzerRef = useRef<SeismicAnalyzer>(new SeismicAnalyzer());
  const ecgProcRef = useRef<EcgProcessor>(new EcgProcessor(130));
  const [history, setHistory] = useState<readonly SeismicHistoryPoint[]>([]);
  const lastHistoryPushMsRef = useRef(0);
  const lastSampleWallRef = useRef(0);
  const lastKeptMsRef = useRef(0);
  const prevSourceSigRef = useRef('');
  const beatRef = useRef<SteadyBeat | null>(null);
  const viewRef = useRef<ValveView>({ speed: 'real', ms: 0 });

  // 60 fps live SCG trace refs
  const liveCursorMsRef = useRef<number>(0);
  const liveScaleMgRef = useRef<number>(25);
  const liveScgBufRef = useRef<Float32Array>(new Float32Array(SEISMIC_LIVE_TRACE_COLS));
  const liveEnvBufRef = useRef<Float32Array>(new Float32Array(SEISMIC_LIVE_TRACE_COLS));
  const liveXsRef = useRef<Float32Array>(new Float32Array(SEISMIC_LIVE_TRACE_COLS));
  const liveYsRef = useRef<Float32Array>(new Float32Array(SEISMIC_LIVE_TRACE_COLS));
  const liveEnvTopYsRef = useRef<Float32Array>(new Float32Array(SEISMIC_LIVE_TRACE_COLS));
  const liveEnvBotYsRef = useRef<Float32Array>(new Float32Array(SEISMIC_LIVE_TRACE_COLS));
  const liveHoverXRef = useRef<number | null>(null);

  // 60 fps spectrogram offscreen cache & live SpectrumFluid PSD margin refs
  const specOffscreenRef = useRef<HTMLCanvasElement | null>(null);
  const specRenderedSeqRef = useRef<number>(-1);
  const specRenderedThemeKeyRef = useRef<string>('');
  const specLastColWallMsRef = useRef<number>(0);
  const psdFluidRef = useRef<SpectrumFluid>(new SpectrumFluid({ omega: 8.5, floor: 0 }));
  const psdXsRef = useRef<Float32Array>(new Float32Array(SEISMIC_MAX_BINS));
  const psdYsRef = useRef<Float32Array>(new Float32Array(SEISMIC_MAX_BINS));

  const say = useCallback((text: string) => setNotice(text), []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => valveSound.subscribe(setListening), []);
  useEffect(() => breathSessionBridge.subscribe(guide => setGuideRunning(Boolean(guide?.isRunning))), []);
  // Muting the app stops the sound; unmuting brings it back while a visit runs
  useEffect(
    () =>
      audioArbiter.subscribeMute(muted => {
        if (!muted && hearsVisitRef.current && valveSession.begun) valveSound.start();
      }),
    []
  );

  // This instrument has a Distilled picture; the header offers it while the instrument is open
  useEffect(() => {
    if (isHidden || !isPowered) return;
    valveSession.enter(Date.now());
    return distilledView.offer(id);
  }, [id, isHidden, isPowered]);

  useEffect(() => {
    if (isHidden || !isPowered) valveSound.stop();
    return () => valveSound.stop();
  }, [isHidden, isPowered]);

  // A Distilled visit ends at the door of Intuitive, and what Intuitive plays or pauses stays there
  useEffect(() => {
    if (!inPlain) return;
    valveSession.pause();
    valveSound.stop();
    return () => {
      valveSound.stop();
      setIsFrozen(false);
    };
  }, [inPlain]);

  // Arrival: gold spreads through the heart, once. No added sound: the clear heartbeat is the reward
  useEffect(
    () =>
      instrumentJourney.onGoal(goalId => {
        if (goalId !== 'seismic_still') return;
        setGoalAt(Date.now());
      }),
    []
  );

  const resetAllCaches = useCallback(() => {
    analyzerRef.current.reset();
    ecgProcRef.current.reset();
    psdFluidRef.current.reset();
    setHistory([]);
    lastHistoryPushMsRef.current = 0;
    lastSampleWallRef.current = 0;
    liveCursorMsRef.current = 0;
    liveScaleMgRef.current = 25;
    specRenderedSeqRef.current = -1;
    specLastColWallMsRef.current = 0;
    beatRef.current = null;
    setSnap(emptySeismicSnapshot());
    setLastSampleWallMs(0);
    restartStreak(true);
  }, [restartStreak]);

  // Note: Empirical starts counting only when Listen is pressed (never auto-starts or wipes paused quietSec)

  // A new source is a new heart: nothing of the old one carries over
  useEffect(() => {
    const sig = `${String(isSimulating)}-${String(isConnected)}`;
    if (prevSourceSigRef.current && prevSourceSigRef.current !== sig) {
      resetAllCaches();
      valveSession.restart(Date.now());
      setGoalAt(null);
    }
    prevSourceSigRef.current = sig;
  }, [isSimulating, isConnected, resetAllCaches]);

  const provenance = useMemo(
    () =>
      resolveSeismicProvenance({
        hasAccData: snap.hasData,
        isConnected,
        isSimulating,
        isAccActive,
        epochRejected,
        artifactRate,
        lastSampleWallMs,
        nowWallMs
      }),
    [snap.hasData, isConnected, isSimulating, isAccActive, epochRejected, artifactRate, lastSampleWallMs, nowWallMs]
  );
  const evaluation = useMemo(() => evaluateSeismicState(snap, provenance), [snap, provenance]);
  const effectiveSnap = evaluation.snapshot;
  const opState = evaluation.opState;

  const visits = instrumentJourney.visitsOf('seismic_still');
  const goalSec = viewJourney(JOURNEY, visits).goal ?? JOURNEY.firstGoal ?? 60;

  const liveCfgRef = useRef({
    gainZoom: gainZoom as number,
    scgMode,
    isFrozen,
    isConnected,
    isSimulating,
    isAccActive,
    epochRejected,
    artifactRate,
    goalSec,
    snap: effectiveSnap,
    opState,
    inPlain,
    clear: evaluation.fiducialsValid
  });
  liveCfgRef.current = {
    gainZoom: inPlain ? 2 : gainZoom,
    scgMode: isIntuitive ? 'ECG_GATED' : scgMode,
    isFrozen,
    isConnected,
    isSimulating,
    isAccActive,
    epochRejected,
    artifactRate,
    goalSec,
    snap: effectiveSnap,
    opState,
    inPlain,
    clear: evaluation.fiducialsValid
  };

  // --- Processing loop: 10 Hz ACC/ECG ingest, visit clock and sound; 2 Hz ensemble & state refresh ---
  useEffect(() => {
    if (!isPowered || isHidden || isFrozen) return;

    const an = analyzerRef.current;
    const ecgProc = ecgProcRef.current;
    let tick = 0;

    const look = (nowWall: number) => {
      const cfg = liveCfgRef.current;
      const nextSnap = an.updateEnsemble(cfg.scgMode, ecgBeatTimes(ecgProc));
      setSnap(nextSnap);
      setNowWallMs(nowWall);
      const nextProv = resolveSeismicProvenance({
        hasAccData: nextSnap.hasData,
        isConnected: cfg.isConnected,
        isSimulating: cfg.isSimulating,
        isAccActive: cfg.isAccActive,
        epochRejected: cfg.epochRejected,
        artifactRate: cfg.artifactRate,
        lastSampleWallMs: lastSampleWallRef.current,
        nowWallMs: nowWall
      });
      const next = evaluateSeismicState(nextSnap, nextProv);
      const clear = next.fiducialsValid && nextSnap.bandSupported;
      valveSession.read(next.snapshot, clear);
      countStreak(nextSnap, next, nowWall);
      if (clear && nextSnap.ensemble) beatRef.current = { ensemble: nextSnap.ensemble, times: valveTimesOf(nextSnap) };

      const { open, quietSec, startedAt } = valveSession;
      setVisit({ open, quietSec });

      if (
        clear &&
        nextSnap.ensemble &&
        (nextProv.canPersistRecords || DIAL_IN) &&
        valveSession.isQuiet() &&
        quietSec >= KEEP_FROM_SEC &&
        nowWall - lastKeptMsRef.current >= KEEP_EVERY_MS
      ) {
        lastKeptMsRef.current = nowWall;
        setKept(
          keepBeat({
            at: startedAt,
            quietSec: Math.floor(quietSec),
            ...shapeOf(nextSnap.ensemble),
            bpm: nextSnap.bpm,
            pepMs: nextSnap.pepMs,
            ivctMs: nextSnap.ivctMs,
            lvetMs: nextSnap.lvetMs,
            beats: nextSnap.beats,
            detectionMode: nextSnap.detectionMode
          })
        );
      }

      if (
        nextSnap.hasData &&
        !['SQI_GATED', 'STALE', 'WARMUP'].includes(next.opState) &&
        nowWall - lastHistoryPushMsRef.current >= 2000
      ) {
        lastHistoryPushMsRef.current = nowWall;
        const point: SeismicHistoryPoint = {
          tMs: nowWall,
          valvePct: nextSnap.valveReady ? Math.round(nextSnap.valveIndex * 100) : 0,
          stillness: nextSnap.stillness,
          consistency: nextSnap.consistency,
          ivctMs: next.fiducialsValid ? nextSnap.ivctMs : null,
          lvetMs: next.fiducialsValid ? nextSnap.lvetMs : null,
          pepMs: next.fiducialsValid ? nextSnap.pepMs : null,
          pepLvetRatio: next.fiducialsValid ? nextSnap.pepLvetRatio : null,
          bpm: nextSnap.bpm
        };
        setHistory(h => [...h.slice(-(HISTORY_MAX_POINTS - 1)), point]);
      }
    };

    const runStep = (force: boolean) => {
      const nowWall = Date.now();
      const accArr = accBuffer.current;
      const { added, wasReset } = an.ingest(accArr);

      if (wasReset) {
        ecgProc.reset();
        psdFluidRef.current.reset();
        setHistory([]);
        restartStreak();
        lastHistoryPushMsRef.current = 0;
        liveCursorMsRef.current = 0;
        specRenderedSeqRef.current = -1;
        if (!accArr || accArr.length === 0) {
          lastSampleWallRef.current = 0;
          setLastSampleWallMs(0);
          setSnap(emptySeismicSnapshot());
          valveSession.read(emptySeismicSnapshot(), false);
        }
      }
      if (added > 0) {
        lastSampleWallRef.current = nowWall;
        setLastSampleWallMs(nowWall);
      }

      const ecgArr = ecgBuffer?.current;
      if (ecgArr && ecgArr.length > 0) {
        if (tick % 40 === 0 && ecgArr.length > 60) {
          const span = ecgArr[ecgArr.length - 1].i - ecgArr[ecgArr.length - 60].i;
          if (span > 0) ecgProc.setFsHint((59 * 1000) / span);
        }
        ecgProc.ingest(ecgArr);
      } else if (ecgProc.t.length > 0) {
        ecgProc.reset();
      }

      if (an.updateSpectrogram(liveCfgRef.current.gainZoom) > 0) specLastColWallMsRef.current = performance.now();
      if (force || tick % 5 === 0) look(nowWall);

      // The visit and its sound. Without an ECG the opening taps say when each beat began.
      const latest = an.getLatestStreamMs();
      const beats =
        ecgBeatTimes(ecgProc) ?? an.getAoMarkersInRange(0, Infinity).map(ao => ao - valveSession.times.ao);
      valveSession.tick(nowWall, latest, beats);
      valveSession.motionMg = an.motionNowMg();
      if (valveSound.isActive() && liveCfgRef.current.inPlain) {
        // Intuitive plays the taps it can read, and nothing in between
        for (const sound of valveSession.dueSounds(wallMs())) if (liveCfgRef.current.clear) valveSound.beat(sound.kind, sound.inSec);
        valveSound.move(CLEAR_HEART);
      } else if (valveSound.isActive()) {
        for (const sound of valveSession.dueSounds(wallMs())) valveSound.beat(sound.kind, sound.inSec);
        valveSound.move({
          open: valveSession.open,
          motionMg: valveSession.motionMg,
          quietSec: valveSession.quietSec,
          goalSec: liveCfgRef.current.goalSec,
          air: guideAir()
        });
      }
      tick++;
    };

    runStep(true);
    const iv = window.setInterval(() => runStep(false), 100);
    return () => window.clearInterval(iv);
  }, [isPowered, isHidden, isFrozen, accBuffer, ecgBuffer, countStreak, restartStreak]);

  const sayMuted = useCallback(() => say('The app is muted. Turn sound on under the headphone button.'), [say]);
  const handleListen = useCallback(() => {
    if (!isIntuitive && !distilled) {
      if (valveSound.isActive() || valveSession.begun) {
        valveSound.stop();
        valveSession.pause();
        return;
      }
      valveSession.begin(Date.now());
      if (!valveSound.start()) sayMuted();
      return;
    }
    if (valveSound.isActive()) valveSound.stop();
    // Distilled shows a button for this instead (ValvePlay)
    else if (!valveSound.start() && !distilled) sayMuted();
  }, [sayMuted, isIntuitive, distilled]);

  const handleHearPreview = useCallback(() => {
    const { bpm, lvetMs } = effectiveSnap;
    if (!valveSound.preview(60 / (bpm ?? 66), (lvetMs ?? 295) / 1000)) sayMuted();
  }, [effectiveSnap, sayMuted]);

  const handleSaveCalmRef = useCallback(() => {
    const saved = saveBaseline(effectiveSnap, provenance.canPersistRecords);
    const clarity = clarityOf(saved.valvePct, saved.consistency, saved.stillness);
    say(
      provenance.canPersistRecords
        ? `Calm reference saved: ${clarity}% clarity${saved.lvetMs ? `, squeeze time ${saved.lvetMs} ms` : ''}.`
        : `Calm reference set for this session: ${clarity}% clarity.`
    );
  }, [saveBaseline, effectiveSnap, provenance.canPersistRecords, say]);

  const handleClearCalmRef = useCallback(() => {
    clearRecords();
    say('Saved calm reference cleared.');
  }, [clearRecords, say]);

  const pacerRunning = guideRunning || isPacerRunning;
  const handleToggleBreathGuide = useCallback(() => {
    if (pacerRunning) (onStopPacer ?? onOpenBreathPacer)?.();
    else if (onSetPacerRate) onSetPacerRate(CALM_BREATHS_PER_MIN, true, CALM_INHALE_SHARE);
    else onOpenBreathPacer?.();
  }, [pacerRunning, onStopPacer, onSetPacerRate, onOpenBreathPacer]);


  const handleExportCsv = useCallback(() => {
    if (history.length === 0) {
      say('Nothing to export yet. Points collect every two seconds.');
      return;
    }
    const csv = formatSeismicCsv(history, provenance.sourceMode, effectiveSnap.detectionMode);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `heart-scg-${provenance.sourceMode.toLowerCase()}-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [history, provenance.sourceMode, effectiveSnap.detectionMode, say]);


  // =========================================================================
  // CANVAS 1: Live 60 fps Dorso-Ventral SCG Waveform & Valve-Band Envelope
  // =========================================================================
  const drawLiveTrace = useCallback(({ ctx, width, height, dt, calm }: CanvasDrawContext) => {
    const cfg = liveCfgRef.current;
    const c = getChartColors();
    const an = analyzerRef.current;

    if (cfg.inPlain) ctx.clearRect(0, 0, width, height);
    else {
      ctx.fillStyle = c.surface;
      ctx.fillRect(0, 0, width, height);
    }

    const padL = cfg.inPlain ? 20 : 40;
    const padR = cfg.inPlain ? 18 : 12;
    const padT = 14;
    const padB = 20;
    const plotW = Math.max(10, width - padL - padR);
    const plotH = Math.max(10, height - padT - padB);
    const midY = padT + plotH / 2;

    const latestMs = an.getLatestStreamMs();
    if (!cfg.snap.hasData || latestMs <= 0) {
      setChartFont(ctx, cfg.inPlain ? 12 : 11, 'body', 500);
      ctx.fillStyle = c.muted;
      ctx.textAlign = 'center';
      fillWrappedCentered(
        ctx,
        cfg.inPlain ? 'Waiting for chest strap motion signal...' : 'Waiting for chest acceleration',
        width / 2,
        height / 2 + 4,
        Math.max(80, width - 32)
      );
      return;
    }

    // Smooth real-data conveyor cursor: stays ~1 BLE packet behind latestMs (zero stutter, zero fake extrapolation)
    const spanMs = latestMs - an.getEarliestStreamMs();
    const targetLag = Math.min(LIVE_CONVEYOR_LAG_MS, Math.max(0, spanMs * 0.25));
    const targetRightMs = latestMs - targetLag;
    let cursorMs = liveCursorMsRef.current;

    if (cfg.isFrozen && cursorMs > 0) {
      cursorMs = Math.min(cursorMs, latestMs);
    } else if (cursorMs <= 0 || Math.abs(targetRightMs - cursorMs) > 1500) {
      cursorMs = targetRightMs;
    } else if (cfg.opState === 'STALE') {
      cursorMs = glide(cursorMs, latestMs, 5.0, dt);
    } else {
      cursorMs += dt * 1000;
      const err = targetRightMs - cursorMs;
      cursorMs += err * (1 - Math.exp(-5.0 * Math.max(0.001, dt)));
      if (cursorMs > latestMs) cursorMs = latestMs;
    }
    liveCursorMsRef.current = cursorMs;

    const scgBuf = liveScgBufRef.current;
    const envBuf = liveEnvBufRef.current;
    const { validStart, maxAbsMg } = an.fillLiveWindow(
      cursorMs,
      SEISMIC_LIVE_WINDOW_SEC,
      scgBuf,
      envBuf
    );

    // Breathing Y scale (rises quickly, settles gently; scaled by gain zoom)
    const desiredScale = Math.max(8, (maxAbsMg * 1.18) / cfg.gainZoom);
    const riseRate = desiredScale > liveScaleMgRef.current ? 7.0 : 1.4;
    const scaleMg = glide(liveScaleMgRef.current, desiredScale, riseRate, dt || 0.016);
    liveScaleMgRef.current = Math.max(6, scaleMg);

    // Horizontal mG gridlines
    ctx.strokeStyle = c.grid;
    ctx.lineWidth = 1;
    setChartFont(ctx, 10, 'number', 500);
    ctx.fillStyle = c.muted;
    ctx.textAlign = 'right';
    const ticks = [-1, -0.5, 0, 0.5, 1];
    for (let ti = 0; ti < ticks.length; ti++) {
      const f = ticks[ti];
      const y = midY - f * (plotH * 0.44);
      ctx.strokeStyle = f === 0 ? c.gridStrong : c.grid;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      if (!cfg.inPlain && (f === 0 || f === 1 || f === -1)) {
        const mgLabel = f === 0 ? '0' : `${f > 0 ? '+' : ''}${Math.round(f * liveScaleMgRef.current)}`;
        ctx.fillText(calm(`mg${f}`, mgLabel), padL - 5, y + 3);
      }
    }

    // Vertical time ticks (-4s .. 0s)
    ctx.strokeStyle = c.grid;
    ctx.textAlign = 'center';
    const secStep = width < 380 ? 2 : 1;
    for (let s = 0; s <= Math.floor(SEISMIC_LIVE_WINDOW_SEC); s += secStep) {
      const x = padL + plotW * (1 - s / SEISMIC_LIVE_WINDOW_SEC);
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.stroke();
      ctx.fillText(s === 0 ? 'now' : `-${s}s`, Math.min(padL + plotW - 10, x), height - 5);
    }

    const validCount = SEISMIC_LIVE_TRACE_COLS - validStart;
    if (validCount >= 3) {
      const xs = liveXsRef.current;
      const ys = liveYsRef.current;
      const topYs = liveEnvTopYsRef.current;
      const botYs = liveEnvBotYsRef.current;
      const invCols = 1 / (SEISMIC_LIVE_TRACE_COLS - 1);
      const halfH = plotH * 0.44;
      const invScale = 1 / liveScaleMgRef.current;

      for (let i = 0; i < validCount; i++) {
        const idx = validStart + i;
        xs[i] = padL + idx * invCols * plotW;
        const normV = Math.max(-1.05, Math.min(1.05, scgBuf[idx] * invScale));
        ys[i] = midY - normV * halfH;
        const normEnv = Math.min(1.0, (envBuf[idx] * 1.45) * invScale);
        topYs[i] = midY - normEnv * halfH;
        botYs[i] = midY + normEnv * halfH;
      }

      // 15-45 Hz valve-band energy envelope ribbon (toggled by Valve Band button)
      if (cfg.snap.bandSupported) {
        ctx.save();
        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, topYs, validCount, false);
        traceMonotoneSplineReverse(ctx, xs, botYs, validCount, true);
        ctx.closePath();
        ctx.fillStyle = fade(c.heart, 0.14);
        ctx.fill();

        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, topYs, validCount, false);
        ctx.strokeStyle = c.heartSoft;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }

      // Crisp 60 fps dorso-ventral SCG trace
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT, plotW, plotH);
      ctx.clip();
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, ys, validCount, false);
      ctx.strokeStyle = cfg.opState === 'MOTION_ARTIFACT' || cfg.opState === 'SQI_GATED'
        ? c.attention
        : c.heart;
      ctx.lineWidth = 1.65;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Live AO beat ticks along top edge
      const leftEdgeMs = cursorMs - SEISMIC_LIVE_WINDOW_SEC * 1000;
      const aoList = an.getAoMarkersInRange(leftEdgeMs, cursorMs);
      if (cfg.opState !== 'MOTION_ARTIFACT' && cfg.opState !== 'SQI_GATED') {
        for (let i = 0; i < aoList.length; i++) {
          const frac = (aoList[i] - leftEdgeMs) / (SEISMIC_LIVE_WINDOW_SEC * 1000);
          const x = padL + frac * plotW;
          ctx.fillStyle = c.heart;
          ctx.beginPath();
          ctx.moveTo(x, padT + 7);
          ctx.lineTo(x - 3, padT + 1);
          ctx.lineTo(x + 3, padT + 1);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Live ECG R-peak ticks when ECG-Gated mode has live ECG
      if (cfg.scgMode === 'ECG_GATED' && ecgProcRef.current.peaks.length > 0) {
        const peaks = ecgProcRef.current.peaks;
        ctx.strokeStyle = c.neutral;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        for (let i = peaks.length - 1; i >= 0; i--) {
          const rt = peaks[i].trueT ?? peaks[i].t;
          if (rt < leftEdgeMs) break;
          if (rt > cursorMs) continue;
          const frac = (rt - leftEdgeMs) / (SEISMIC_LIVE_WINDOW_SEC * 1000);
          const x = padL + frac * plotW;
          ctx.beginPath();
          ctx.moveTo(x, padT + 9);
          ctx.lineTo(x, padT + plotH);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      ctx.restore();

      // Interactive hover readout
      const hx = liveHoverXRef.current;
      if (hx !== null && hx >= padL && hx <= padL + plotW) {
        const frac = (hx - padL) / plotW;
        const colIdx = Math.round(frac * (SEISMIC_LIVE_TRACE_COLS - 1));
        if (colIdx >= validStart && colIdx < SEISMIC_LIVE_TRACE_COLS) {
          const relSec = -(1 - frac) * SEISMIC_LIVE_WINDOW_SEC;
          const mg = scgBuf[colIdx];
          const envMg = envBuf[colIdx];
          ctx.strokeStyle = c.cursor;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(hx, padT);
          ctx.lineTo(hx, padT + plotH);
          ctx.stroke();

          const label = `${relSec.toFixed(2)}s  ${mg >= 0 ? '+' : ''}${mg.toFixed(1)} mG  env ${envMg.toFixed(1)}`;
          setChartFont(ctx, 10, 'number', 500);
          const tw = ctx.measureText(label).width + 10;
          const bx = Math.min(width - padR - tw, Math.max(padL + 2, hx - tw / 2));
          ctx.fillStyle = c.tipBg;
          ctx.strokeStyle = c.tipBorder;
          ctx.fillRect(bx, padT + 2, tw, 17);
          ctx.strokeRect(bx, padT + 2, tw, 17);
          ctx.fillStyle = c.ink;
          ctx.textAlign = 'left';
          ctx.fillText(label, bx + 5, padT + 14);
        }
      }
    }

    if (cfg.inPlain) return;
    // Y-axis unit tag (bottom-left margin, clear of top/bottom numeric ticks)
    setChartFont(ctx, 10, 'number', 500);
    ctx.fillStyle = c.muted;
    ctx.textAlign = 'left';
    ctx.fillText('mG', 4, height - 5);
  }, []);

  // =========================================================================
  // CANVAS 2: 60 fps STFT Valve Spectrogram + SpectrumFluid Live PSD Margin
  // =========================================================================
  const drawSpectrogram = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const cfg = liveCfgRef.current;
    const c = getChartColors();
    const an = analyzerRef.current;
    const nyq = an.fs > 0 ? an.fs / 2 : 0;

    ctx.fillStyle = c.surface;
    ctx.fillRect(0, 0, width, height);

    const padL = 36;
    const padR = 8;
    const padT = 10;
    const padB = 14;
    const psdW = Math.max(48, Math.min(82, Math.round(width * 0.22)));
    const gapW = 6;
    const plotW = Math.max(40, width - padL - padR - psdW - gapW);
    const plotH = Math.max(20, height - padT - padB);
    const psdX = padL + plotW + gapW;

    if (nyq <= 0 || an.colCount === 0) {
      setChartFont(ctx, 10, 'body', 500);
      ctx.fillStyle = c.muted;
      ctx.textAlign = 'center';
      ctx.fillText(
        'Waiting for the first spectrum',
        width / 2,
        height / 2 + 3
      );
      return;
    }

    const bins = Math.max(2, an.colBins);

    // Update cached offscreen spectrogram canvas ONLY when new STFT columns arrive or theme changes
    if (
      !specOffscreenRef.current ||
      specOffscreenRef.current.width !== SEISMIC_HISTORY_COLS ||
      specOffscreenRef.current.height !== bins
    ) {
      const off = document.createElement('canvas');
      off.width = SEISMIC_HISTORY_COLS;
      off.height = bins;
      specOffscreenRef.current = off;
      specRenderedSeqRef.current = -1;
    }

    const themeKey = `${c.surface}|${c.heart}`;
    if (specRenderedSeqRef.current !== an.colSeq || specRenderedThemeKeyRef.current !== themeKey) {
      const off = specOffscreenRef.current;
      const octx = off.getContext('2d');
      if (octx) {
        const lut: string[] = Array.from({ length: 64 }, (_, i) =>
          fade(c.heart, Math.min(1, Math.pow(i / 63, 0.78) * 0.95))
        );
        octx.fillStyle = c.surface;
        octx.fillRect(0, 0, off.width, off.height);
        an.forEachColumn((col, slot) => {
          for (let b = 1; b < bins; b++) {
            const v = col[b];
            if (v < 0.04) continue;
            octx.fillStyle = lut[Math.min(63, Math.round(v * 63))];
            octx.fillRect(slot, bins - 1 - b, 1, 1);
          }
        });
      }
      specRenderedSeqRef.current = an.colSeq;
      specRenderedThemeKeyRef.current = themeKey;
    }

    // Smooth sub-column horizontal scroll offset at 60 fps
    const colPeriodMs = an.fs > 0 ? ((Math.max(4, an.winN >> 2) / an.fs) * 1000) : 80;
    const elapsedSinceCol =
      cfg.isFrozen || cfg.opState === 'STALE' || specLastColWallMsRef.current <= 0
        ? 0
        : Math.max(0, Math.min(colPeriodMs, performance.now() - specLastColWallMsRef.current));
    const subColPx = (elapsedSinceCol / Math.max(16, colPeriodMs)) * (plotW / SEISMIC_HISTORY_COLS);

    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, plotH);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(specOffscreenRef.current, padL - subColPx, padT, plotW + plotW / SEISMIC_HISTORY_COLS, plotH);
    ctx.restore();

    const yOf = (hz: number) => padT + plotH - (Math.min(hz, nyq) / nyq) * plotH;
    const bandOk = an.fs >= 100;

    // 15-45 Hz Valve-Band dashed guide across spectrogram & PSD slice
    if (bandOk) {
      const yTop = yOf(SEISMIC_VALVE_HI_HZ);
      const yBot = yOf(SEISMIC_VALVE_LO_HZ);
      ctx.fillStyle = fade(c.heart, 0.10);
      ctx.fillRect(psdX, yTop, psdW, Math.max(1, yBot - yTop));

      ctx.strokeStyle = c.neutral;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, yTop);
      ctx.lineTo(psdX + psdW, yTop);
      ctx.moveTo(padL, yBot);
      ctx.lineTo(psdX + psdW, yBot);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Frequency gridlines
    ctx.strokeStyle = c.grid;
    ctx.lineWidth = 1;
    setChartFont(ctx, 10, 'number', 500);
    ctx.fillStyle = c.muted;
    ctx.textAlign = 'right';
    const step = niceFreqStep(nyq);
    for (let hz = 0; hz <= nyq + 0.01; hz += step) {
      const y = yOf(hz);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.fillText(`${hz}`, padL - 4, y + 3);
    }

    // Divider between spectrogram and right-margin SpectrumFluid PSD profile
    ctx.strokeStyle = c.gridStrong;
    ctx.beginPath();
    ctx.moveTo(psdX, padT);
    ctx.lineTo(psdX, padT + plotH);
    ctx.stroke();

    // Step 60 fps SpectrumFluid PSD profile (real STFT instantaneous column)
    const freqs = cfg.snap.livePsdFreqs;
    const psdNorm = cfg.snap.livePsdNorm;
    const fluid = psdFluidRef.current;
    if (freqs.length >= 2 && psdNorm.length === freqs.length) {
      if (cfg.isFrozen || !fluid.ready) {
        fluid.snap(freqs, psdNorm);
      } else {
        fluid.step(freqs, psdNorm, dt || 0.016);
      }
    }

    if (fluid.ready) {
      const nBins = Math.min(fluid.values.length, SEISMIC_MAX_BINS);
      const pxs = psdXsRef.current;
      const pys = psdYsRef.current;
      // Rotate: vertical axis is frequency (bottom->top), horizontal axis is normalized power
      // Note: traceMonotoneSpline expects ascending X, so draw clean vertical polyline/bezier or swap
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(psdX, yOf(fluid.freqs[0]));
      for (let b = 0; b < nBins; b++) {
        const py = yOf(fluid.freqs[b]);
        const px = psdX + Math.max(0, Math.min(1, fluid.values[b])) * (psdW - 4);
        pxs[b] = px;
        pys[b] = py;
        ctx.lineTo(px, py);
      }
      ctx.lineTo(psdX, yOf(fluid.freqs[nBins - 1]));
      ctx.closePath();
      ctx.fillStyle = fade(c.heart, 0.22);
      ctx.fill();

      ctx.beginPath();
      for (let b = 0; b < nBins; b++) {
        if (b === 0) ctx.moveTo(pxs[b], pys[b]);
        else ctx.lineTo(pxs[b], pys[b]);
      }
      ctx.strokeStyle = c.heart;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    // Bottom axis footer
    setChartFont(ctx, 10, 'number', 500);
    ctx.fillStyle = c.muted;
    ctx.textAlign = 'left';
    const hopSec = an.fs > 0 ? Math.max(4, an.winN >> 2) / an.fs : 0.08;
    const spanS = Math.round(SEISMIC_HISTORY_COLS * hopSec);
    ctx.fillText(`Hz · ~${spanS}s`, 4, height - 3);
    ctx.textAlign = 'right';
    ctx.fillText('PSD', psdX + psdW - 2, height - 3);
  }, []);

  /** The ECG over the same seconds as the chest trace below it. */
  const drawLiveEcg = useCallback(({ ctx, width, height }: CanvasDrawContext) => {
    const c = getChartColors();
    ctx.fillStyle = c.surface;
    ctx.fillRect(0, 0, width, height);
    const ecg = ecgProcRef.current;
    const right = liveCursorMsRef.current;
    if (ecg.t.length < 20 || right <= 0) {
      setChartFont(ctx, 11, 'body', 500);
      ctx.fillStyle = c.muted;
      ctx.textAlign = 'center';
      ctx.fillText('No ECG on this sensor. Beats are lined up on their own opening tap.', width / 2, height / 2 + 4);
      return;
    }
    const padL = 40;
    const plotW = Math.max(10, width - padL - 12);
    const left = right - SEISMIC_LIVE_WINDOW_SEC * 1000;
    let from = ecg.t.length - 1;
    while (from > 0 && ecg.t[from] > left) from--;
    let low = Infinity;
    let high = -Infinity;
    for (let k = from; k < ecg.t.length; k++) {
      low = Math.min(low, ecg.disp[k]);
      high = Math.max(high, ecg.disp[k]);
    }
    const span = Math.max(0.2, high - low);
    const y = (v: number) => height - 10 - ((v - low) / span) * (height - 22);
    const x = (t: number) => padL + ((t - left) / (right - left)) * plotW;
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, 0, plotW, height);
    ctx.clip();
    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = c.neutral;
    ctx.lineWidth = 1;
    for (const peak of ecg.peaks) {
      const at = peak.trueT ?? peak.t;
      if (at < left || at > right) continue;
      ctx.beginPath();
      ctx.moveTo(x(at), 0);
      ctx.lineTo(x(at), height);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.beginPath();
    for (let k = from; k < ecg.t.length; k++) ctx.lineTo(x(ecg.t[k]), y(ecg.disp[k]));
    ctx.strokeStyle = c.heartSoft;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
    setChartFont(ctx, 10, 'body', 500);
    ctx.fillStyle = c.muted;
    ctx.textAlign = 'left';
    ctx.fillText('ECG', 4, 14);
  }, []);

  const calm = useMemo(() => calmBeat(kept.filter(b => b.at !== valveSession.startedAt)), [kept]);
  const journeyValue = effectiveSnap.hasData ? Math.floor(visit.quietSec) : null;
  const atGoal = goalAt !== null || visit.quietSec >= goalSec;
  // With Start and Stop on screen, the headphone button only says whether a visit is heard.
  // Reading the numbers has no Start, so there it plays right away
  const soundOn = distilled ? wantsSound : listening;
  const toggleSound = () => {
    if (!distilled) return handleListen();
    setWantsSound(!wantsSound);
    if (valveSession.begun && listening === wantsSound) handleListen();
  };
  const [muted, setMuted] = useMasterMute();
  // Unmuting starts the sound of a running visit by itself; a visit that lost its sound starts it here
  const turnSoundOn = () => {
    setWantsSound(true);
    if (muted) setMuted(false);
    if (valveSession.begun && !valveSound.isActive()) valveSound.start();
  };
  const sentence = valveGuide({
    opState,
    open: visit.open,
    stillness: effectiveSnap.stillness,
    quietSec: visit.quietSec,
    atGoal,
    simple: distilled,
    sinceStartSec: (nowWallMs - valveSession.startedAt) / 1000,
    sinceGoalSec: goalAt === null ? null : (nowWallMs - goalAt) / 1000,
    firstVisit: kept.every(b => b.at === valveSession.startedAt)
  });
  useValveVoice(sentence, goalSec, !inPlain && !isHidden && isPowered, valveSession.begun && soundOn && !inPlain && !isHidden && isPowered);
  const empListening = listening || (!isIntuitive && !distilled && valveSession.begun);
  const model: ValveModel = {
    isDarkMode,
    isHidden,
    isPowered,
    snap: effectiveSnap,
    evaluation,
    ...visit,
    goalSec,
    atGoal,
    sentence,
    beat: beatRef,
    view: viewRef,
    kept,
    calm,
    listening: isIntuitive || distilled ? listening : empListening,
    onListen: handleListen,
    soundOn,
    silent: muted || !soundOn,
    onTurnSoundOn: turnSoundOn,
    notice,
  };

  const summary = computeSeismicIntuitiveSummary({
    snap: effectiveSnap,
    opState,
    provenance,
    activeBaseline: baseline,
    streakSec,
    isConnected,
    isSimulating,
    isAccActive
  });

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Valve Motion', empirical: 'Seismocardiogram (SCG) Valve Timing' }}
      subtitle={
        distilled
          ? 'Grow still, and your heart opens'
          : isIntuitive
            ? `Tiny chest vibrations from your heart valves${isFrozen ? ' · Paused' : ''}`
            : 'Valve timing from chest-wall motion'
      }
      icon={<Activity className="w-4 h-4" style={{ color: chart.heartText }} />}
      journeyId={inPlain ? undefined : 'seismic_still'}
      journeyValue={inPlain ? summary.valveClarityPct : journeyValue}
      bare={!inPlain}
      hideMoreMenu={distilled}
      headerContent={
        distilled ? undefined : isIntuitive ? (
          <HeaderStatusReadout
            label="Clarity"
            value={summary.valveClarityPct !== null ? `${summary.valveClarityPct}%` : '--'}
            accentColor={stateColor(opState, chart)}
          />
        ) : (
          <HeaderStatusReadout
            label="Still"
            value={journeyValue === null ? '--' : mmss(visit.quietSec)}
            accentColor={atGoal ? chart.goalText : chart.heartText}
          />
        )
      }
      audioOverride={{
        active: soundOn,
        onToggle: toggleSound,
        onStop: () => valveSound.stop(),
        onPreempt: () => valveSound.stop(),
        buttonLabel: listening ? 'Listening' : 'Listen',
        profileLabel: inPlain ? 'Your heart’s two taps, as they happen.' : 'Static when you move. Your heartbeat when you’re still.',
        tuningSummary: effectiveSnap.bpm !== null ? `Played by your heart at ${effectiveSnap.bpm} bpm` : 'Waiting for your heartbeat'
      }}
      haloAccentHex={chart.heart}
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
      {distilled ? (
        <ValveDistilled v={model} />
      ) : isIntuitive ? (
        <SeismicIntuitiveBento
          snap={effectiveSnap}
          opState={opState}
          provenance={provenance}
          history={history.slice(-TREND_POINTS) as SeismicHistoryPoint[]}
          activeBaseline={baseline}
          streakSec={streakSec}
          isConnected={isConnected}
          isSimulating={isSimulating}
          isAccActive={isAccActive}
          isFrozen={isFrozen}
          pacerRunning={pacerRunning}
          canDrivePacer={Boolean(onSetPacerRate || onOpenBreathPacer)}
          audioActive={listening}
          isMasterMuted={muted}
          noticeText={notice}
          fiducialsValid={evaluation.fiducialsValid}
          onDrawLiveWave={drawLiveTrace}
          onTogglePacer={handleToggleBreathGuide}
          onSaveCalmRef={handleSaveCalmRef}
          onClearCalmRef={handleClearCalmRef}
          onHearPreview={handleHearPreview}
          onToggleAudio={handleListen}
          onToggleFreeze={() => setIsFrozen(f => !f)}
          onDismissNotice={() => setNotice(null)}
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
        />
      ) : (
        <ValveEmpirical
          v={model}
          tools={{
            mode: scgMode,
            onMode: setScgMode,
            gain: gainZoom,
            onGain: setGainZoom,
            frozen: isFrozen,
            onFreeze: () => setIsFrozen(f => !f),
            onExport: handleExportCsv,
            history,
            drawEcg: drawLiveEcg,
            drawChest: drawLiveTrace,
            drawSpectrogram,
            onChestHover: x => {
              liveHoverXRef.current = x;
            }
          }}
        />
      )}
      {DemoMove && distilled && (
        <Suspense fallback={null}>
          <DemoMove settles={valveSession.begun} visitId={valveSession.startedAt} />
        </Suspense>
      )}
    </ModuleWrapper>
  );
};
