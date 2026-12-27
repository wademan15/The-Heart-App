import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Bluetooth } from 'lucide-react';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { TelemetryMetrics, SimPreset, SanitizerReport } from '../../types';
import { PolarPmdStats } from '../../services/polarPmd';
import { GlobalLensContext, MetricProvenance } from '../shared/DualLensCard';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { audioArbiter } from '../../services/audioArbiter';
import { telemetryHealth, TelemetryHealthSnapshot, ContactStatus } from '../../services/telemetryHealth';
import { telemetryMonitorAudio } from '../../services/telemetryAudio';
import {
  TELEMETRY_CHECK_SECONDS,
  TELEMETRY_HISTORY_LEN,
  TELEMETRY_RR_GAP_MS,
  TelemetryHistorySample,
  TelemetryHistorySummary,
  SignalCheckResult,
  SignalCheckSample,
  HardwareCheckRecord,
  buildTelemetryExportPayload,
  canPersistHardwareTelemetry,
  computeClockLinkHealth,
  detectRrGapTransition,
  evaluateSignalCheck,
  evaluateTelemetrySqi,
  resolveAcquisitionProvenance,
  summarizeStreamHistory,
  updateSqiDropHysteresis
} from '../../services/telemetryDsp';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import {
  buildTelemetryIntuitiveCoaching,
  computeTelemetryIntuitiveSummary
} from './telemetry/telemetryIntuitiveCanvas';
import { TelemetryIntuitiveBento } from './telemetry/TelemetryIntuitiveBento';
import { TelemetryEmpiricalBento } from './telemetry/TelemetryEmpiricalBento';
import { CameraSignalView } from './telemetry/CameraSignalView';
import { getPhoneHeartKind } from '../../services/phoneHeartSource';

interface Props {
  metrics: TelemetryMetrics;
  pmdStats?: PolarPmdStats | null;
  isConnected?: boolean;
  isSimulating?: boolean;
  simPreset?: SimPreset;
  sqi?: number;
  artifactPct?: number;
  /** Optional app-level normalized artifact rate (0..1); falls back safely to artifactPct / sanitizerReport. */
  artifactRate?: number;
  /** Optional app-level 5-minute epoch rejection gate; falls back safely to sanitizerReport.epochRejected. */
  epochRejected?: boolean;
  rrCount?: number;
  bpm?: number;
  isOpticalGateActive?: boolean;
  sanitizerReport?: SanitizerReport;
  id: string;
  index: number;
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
}

type ViewMode = 'FOCUS' | 'LAB';
type EventKind = 'connect' | 'disconnect' | 'contact' | 'gap' | 'sqi' | 'gate';

interface StreamEvent {
  t: number;
  kind: EventKind;
  text: string;
}

const MAX_EVENTS = 12;
const LAST_HW_CHECK_KEY = 'heart.telemetry.lastHardwareCheck.v1';

const PRESET_LABELS: Record<SimPreset, string> = {
  RESONANCE_FLOW: 'Resonance Flow (0.10 Hz)',
  SYMPATHETIC_SURGE: 'Sympathetic Surge',
  VAGAL_RECOVERY: 'Vagal Recovery',
  DEEP_SYNTROPY: 'Deep Syntropy (Phi)',
  DONG_CHIRP_BENCHMARK: 'Dong Chirp Benchmark',
  PVC_ECTOPIC_STRESS: 'PVC & Ectopic Stress'
};

interface TelemetryLensCopy {
  title: string;
  subtitle: string;
  headerLabel: string;
  focusLabel: string;
  labLabel: string;
  pipelineLabel: string;
  stripTitle: string;
  sqiLabel: string;
  batteryLabel: string;
  ecgLabel: string;
  accLabel: string;
  throughputLabel: string;
  beatsLabel: string;
  checkTitle: string;
  sanitizerTitle: string;
  clockTitle: string;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', TelemetryLensCopy> = {
  INTUITIVE: {
    title: 'Strap & Signal Quality',
    subtitle: 'Chest strap clarity, skin contact, battery & 60-second signal flow',
    headerLabel: 'Quality',
    focusLabel: 'Focus View',
    labLabel: 'Full Details',
    pipelineLabel: 'Data source',
    stripTitle: 'Last minute of signal',
    sqiLabel: 'Signal Quality',
    batteryLabel: 'Strap Battery',
    ecgLabel: 'Heart Signal Rate',
    accLabel: 'Motion Signal Rate',
    throughputLabel: 'Data Packets',
    beatsLabel: 'Heartbeats Received',
    checkTitle: 'Is my signal good enough?',
    sanitizerTitle: 'Automatic Beat Cleaning & Timing',
    clockTitle: 'Strap Timing & Link Stability'
  },
  CLASSICAL: {
    title: 'Hardware & Stream Telemetry',
    subtitle: 'Polar H10 BLE GATT / PMD & SQI Monitor',
    headerLabel: 'SQI',
    focusLabel: 'Focus',
    labLabel: 'Lab Inspector',
    pipelineLabel: 'Acquisition Pipeline',
    stripTitle: 'Stream Health · 60 s',
    sqiLabel: 'Signal Quality (SQI)',
    batteryLabel: 'BLE Battery',
    ecgLabel: 'ECG Stream Rate',
    accLabel: 'ACC Stream Rate',
    throughputLabel: 'Transport Throughput',
    beatsLabel: 'R-R Beats (60 s)',
    checkTitle: '30 s HRV-Grade Signal Check',
    sanitizerTitle: 'Kamath Type A/B Sanitization & Pagani Timing Fidelity',
    clockTitle: 'PMD Crystal Clock & BLE Transport Diagnostics'
  }
};

const makeEmptyHistory = (): TelemetryHistorySample[] =>
  Array.from({ length: TELEMETRY_HISTORY_LEN }, () => ({
    t: 0,
    sqi: null,
    pps: null,
    gated: false,
    source: 'STANDBY'
  }));

const readSavedHardwareCheck = (): HardwareCheckRecord | null => {
  try {
    const raw = window.localStorage.getItem(LAST_HW_CHECK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<HardwareCheckRecord>;
    if (
      typeof parsed?.timestamp !== 'number' ||
      typeof parsed?.meanSqi !== 'number' ||
      typeof parsed?.deviceName !== 'string'
    ) {
      return null;
    }
    return {
      timestamp: parsed.timestamp,
      deviceName: parsed.deviceName,
      meanSqi: parsed.meanSqi,
      maxArtifact: typeof parsed.maxArtifact === 'number' ? parsed.maxArtifact : 0,
      gaps: typeof parsed.gaps === 'number' ? parsed.gaps : 0,
      contactPoorPct: typeof parsed.contactPoorPct === 'number' ? parsed.contactPoorPct : 0,
      ecgHz: typeof parsed.ecgHz === 'number' ? parsed.ecgHz : null,
      accHz: typeof parsed.accHz === 'number' ? parsed.accHz : null
    };
  } catch {
    return null;
  }
};

const writeSavedHardwareCheck = (rec: HardwareCheckRecord | null): void => {
  try {
    if (rec === null) window.localStorage.removeItem(LAST_HW_CHECK_KEY);
    else window.localStorage.setItem(LAST_HW_CHECK_KEY, JSON.stringify(rec));
  } catch {
    // Storage unavailable
  }
};

const fmtClock = (t: number) =>
  new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

const fmtShortDateTime = (t: number) =>
  new Date(t).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

export const TelemetryModule: React.FC<Props> = ({
  metrics,
  pmdStats,
  isConnected = false,
  isSimulating = false,
  simPreset = 'RESONANCE_FLOW',
  sqi,
  artifactPct = 0,
  artifactRate,
  epochRejected,
  rrCount = 0,
  bpm = 0,
  isOpticalGateActive = false,
  sanitizerReport,
  isDarkMode = true,
  ...props
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = props.isMinimized && focusedModuleId !== props.id;
  const isPowered = props.isPowered;

  const isIntuitive = globalLens === 'INTUITIVE';
  const copy = isIntuitive ? LENS_COPY.INTUITIVE : LENS_COPY.CLASSICAL;

  const [viewMode, setViewMode] = useState<ViewMode>('FOCUS');
  const [isFrozen, setIsFrozen] = useState<boolean>(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copyTimerRef = useRef<number | null>(null);

  // Strictly opt-in audio layers: BOTH start OFF on mount (never auto-enabled from storage)
  const [toneMonitorOn, setToneMonitorOn] = useState<boolean>(false);
  const [voiceOn, setVoiceOn] = useState<boolean>(false);
  const [showAudioDrawer, setShowAudioDrawer] = useState<boolean>(false);
  const [masterMuted, setMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const audioNoticeTimerRef = useRef<number | null>(null);

  const [health, setHealth] = useState<TelemetryHealthSnapshot>(() => telemetryHealth.getSnapshot());
  const [events, setEvents] = useState<StreamEvent[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [historySummary, setHistorySummary] = useState<TelemetryHistorySummary>(() =>
    summarizeStreamHistory([])
  );
  const [savedHardwareCheck, setSavedHardwareCheck] = useState<HardwareCheckRecord | null>(() =>
    readSavedHardwareCheck()
  );

  const historyRef = useRef<TelemetryHistorySample[]>(makeEmptyHistory());
  const frozenHistoryRef = useRef<TelemetryHistorySample[] | null>(null);
  const lastSamplePerfRef = useRef<number>(performance.now());
  const ppsCeilingRef = useRef<number>(8);
  const hoverFracRef = useRef<number | null>(null);

  // Pre-allocated typed buffers for zero-GC 60 fps monotone spline rendering
  const sqiXsRef = useRef<Float32Array>(new Float32Array(TELEMETRY_HISTORY_LEN + 4));
  const sqiYsRef = useRef<Float32Array>(new Float32Array(TELEMETRY_HISTORY_LEN + 4));
  const ppsXsRef = useRef<Float32Array>(new Float32Array(TELEMETRY_HISTORY_LEN + 4));
  const ppsYsRef = useRef<Float32Array>(new Float32Array(TELEMETRY_HISTORY_LEN + 4));

  const [checkState, setCheckState] = useState<'idle' | 'running' | 'done'>('idle');
  const [checkElapsed, setCheckElapsed] = useState(0);
  const [checkResult, setCheckResult] = useState<SignalCheckResult | null>(null);
  const checkSamplesRef = useRef<SignalCheckSample[]>([]);
  const checkGapsRef = useRef(0);
  const checkStateRef = useRef(checkState);
  checkStateRef.current = checkState;

  const hasWebBluetooth = typeof navigator !== 'undefined' && 'bluetooth' in navigator;

  // Track last time live stream diagnostics advanced (works even after RR buffer reaches cap)
  const lastBeatAdvanceAtRef = useRef<number>(rrCount > 0 || bpm > 0 ? Date.now() : 0);
  useEffect(() => {
    if (rrCount > 0 || bpm > 0) {
      lastBeatAdvanceAtRef.current = Date.now();
    } else {
      lastBeatAdvanceAtRef.current = 0;
    }
  }, [rrCount, bpm, sqi, sanitizerReport]);

  // Pure provenance, SQI evaluation, and PMD clock link grading (cached outside 60 fps canvas loop)
  const provenance = useMemo(
    () =>
      resolveAcquisitionProvenance({
        isConnected,
        isSimulating,
        isOpticalGateActive,
        metrics,
        pmdStats,
        health
      }),
    [isConnected, isSimulating, isOpticalGateActive, metrics, pmdStats, health]
  );

  const sqiEval = useMemo(
    () =>
      evaluateTelemetrySqi({
        provenance,
        rawSqi: sqi,
        artifactRate,
        artifactPct,
        epochRejected,
        sanitizerReport,
        rrCount,
        bpm,
        health,
        nowMs,
        lastBeatAdvanceAtMs: lastBeatAdvanceAtRef.current
      }),
    [provenance, sqi, artifactRate, artifactPct, epochRejected, sanitizerReport, rrCount, bpm, health, nowMs]
  );

  const clockHealth = useMemo(
    () => computeClockLinkHealth(pmdStats, provenance.isRealHardware),
    [pmdStats, provenance.isRealHardware]
  );

  const canPersistHardware = canPersistHardwareTelemetry({
    isConnected,
    isSimulating,
    signalGated: sqiEval.signalGated,
    isStale: sqiEval.isStale,
    isWarmingUp: sqiEval.isWarmingUp
  });

  const contact: ContactStatus = provenance.isRealHardware ? health.contact : 'unknown';

  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
    audioNoticeTimerRef.current = window.setTimeout(() => setAudioNotice(null), 4200);
  }, []);

  const pushEvent = useCallback((kind: EventKind, text: string) => {
    setEvents(prev => [{ t: Date.now(), kind, text }, ...prev].slice(0, MAX_EVENTS));
  }, []);

  // Keep latest reactive values in ref for the 1 Hz sampler and 60 fps canvas draw
  const liveRef = useRef({
    provenance,
    sqiEval,
    isConnected,
    isSimulating,
    pmdPps: pmdStats?.packetsPerSec ?? 0,
    isFrozen,
    toneMonitorOn,
    voiceOn,
    isIntuitive,
    isDarkMode,
    isHidden,
    isPowered
  });
  liveRef.current = {
    provenance,
    sqiEval,
    isConnected,
    isSimulating,
    pmdPps: pmdStats?.packetsPerSec ?? 0,
    isFrozen,
    toneMonitorOn,
    voiceOn,
    isIntuitive,
    isDarkMode,
    isHidden,
    isPowered
  };

  // ---- Audio hygiene: sync with telemetryMonitorAudio & global audioArbiter mute ----
  useEffect(() => {
    const unsubAudio = telemetryMonitorAudio.subscribe(active => {
      setToneMonitorOn(active);
    });
    const unsubMute = audioArbiter.subscribeMute(muted => {
      setMasterMuted(muted);
      if (muted) {
        setVoiceOn(false);
        sensoryCueEngine.cancelSpeech();
      }
    });
    return () => {
      unsubAudio();
      unsubMute();
    };
  }, []);

  // Pause/stop all audio and speech when hidden, powered off, or unmounted
  useEffect(() => {
    if (isHidden || !isPowered) {
      telemetryMonitorAudio.stop();
      sensoryCueEngine.cancelSpeech();
    }
    return () => {
      telemetryMonitorAudio.stop();
      sensoryCueEngine.cancelSpeech();
    };
  }, [isHidden, isPowered]);

  useEffect(
    () => () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
    },
    []
  );

  // ---- Empty-buffer & source-switch reset (never bleed Simulator trace into real BLE or vice versa) ----
  const prevSourceRef = useRef(provenance.sourceKind);
  const gapOpenRef = useRef(false);
  const sqiLowRef = useRef(false);
  const gateOpenRef = useRef(false);

  const resetHistoryBuffers = useCallback(() => {
    historyRef.current = makeEmptyHistory();
    frozenHistoryRef.current = null;
    setIsFrozen(false);
    ppsCeilingRef.current = 8;
    gapOpenRef.current = false;
    sqiLowRef.current = false;
    gateOpenRef.current = false;
    lastSamplePerfRef.current = performance.now();
    setHistorySummary(summarizeStreamHistory(historyRef.current));
  }, []);

  useEffect(() => {
    if (prevSourceRef.current !== provenance.sourceKind) {
      prevSourceRef.current = provenance.sourceKind;
      resetHistoryBuffers();
    }
  }, [provenance.sourceKind, resetHistoryBuffers]);

  useEffect(() => {
    if (!provenance.hasStream && rrCount === 0 && bpm === 0) {
      resetHistoryBuffers();
    }
  }, [provenance.hasStream, rrCount, bpm, resetHistoryBuffers]);

  // ---- Health bus subscription (BLE skin contact transitions) ----
  useEffect(() => {
    const prevContact = { current: telemetryHealth.getSnapshot().contact };
    const unsub = telemetryHealth.subscribe(snap => {
      const live = liveRef.current;
      if (!live.provenance.isRealHardware) {
        prevContact.current = snap.contact;
        return;
      }
      if (prevContact.current === 'good' && snap.contact === 'poor') {
        pushEvent('contact', 'Strap lost skin contact (0x2A37)');
        if (live.toneMonitorOn && !live.isHidden && live.isPowered) {
          telemetryMonitorAudio.emitCue('alert', { forceCadence: true });
        }
      } else if (prevContact.current === 'poor' && snap.contact === 'good') {
        pushEvent('contact', 'Skin contact restored');
        if (live.toneMonitorOn && !live.isHidden && live.isPowered) {
          telemetryMonitorAudio.emitCue('clean', { forceCadence: true });
        }
      }
      prevContact.current = snap.contact;
    });
    return unsub;
  }, [pushEvent]);

  // ---- Connection transitions ----
  const prevConnectedRef = useRef(isConnected);
  useEffect(() => {
    if (prevConnectedRef.current !== isConnected) {
      pushEvent(
        isConnected ? 'connect' : 'disconnect',
        getPhoneHeartKind()
          ? 'Fingertip camera live'
          : isConnected
            ? 'BLE strap connected'
            : 'BLE strap disconnected'
      );
      if (!isConnected) telemetryHealth.reset();
      prevConnectedRef.current = isConnected;
    }
  }, [isConnected, pushEvent]);

  // ---- 1 Hz sampler: pauses cleanly when isHidden || !isPowered ----
  useEffect(() => {
    if (isHidden || !isPowered) return;
    lastSamplePerfRef.current = performance.now();

    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      const live = liveRef.current;
      const snap = telemetryHealth.getSnapshot(now);
      setHealth(snap);

      const prov = live.provenance;
      const ev = live.sqiEval;

      // R-R gap detection (real BLE hardware only)
      const gapStep = detectRrGapTransition(
        gapOpenRef.current,
        prov.isRealHardware,
        snap.lastRrAt,
        now,
        TELEMETRY_RR_GAP_MS
      );
      gapOpenRef.current = gapStep.nextGapOpen;
      if (gapStep.triggeredGap) {
        checkGapsRef.current += 1;
        pushEvent('gap', `No R-R beats for over ${Math.round(TELEMETRY_RR_GAP_MS / 1000)} s`);
        if (live.toneMonitorOn) telemetryMonitorAudio.emitCue('alert');
      }

      // SQI drop with hysteresis (50% enter, 60% recover) -- never fires during warmup or standby
      const sqiStep = updateSqiDropHysteresis(
        sqiLowRef.current,
        ev.sqi,
        prov.hasStream && !ev.isWarmingUp
      );
      sqiLowRef.current = sqiStep.nextLow;
      if (sqiStep.triggeredDrop && ev.sqi !== null) {
        pushEvent('sqi', `Signal quality dropped to ${ev.sqi}%`);
        if (live.toneMonitorOn) telemetryMonitorAudio.emitCue('caution');
      } else if (sqiStep.recovered) {
        if (live.toneMonitorOn) telemetryMonitorAudio.emitCue('clean');
      }

      // SQI gate transition event (artifacts > 20% or 5m epoch rejected)
      if (ev.signalGated && !gateOpenRef.current && ev.gateReason !== 'POOR_CONTACT') {
        gateOpenRef.current = true;
        pushEvent(
          'gate',
          ev.gateReason === 'EPOCH_REJECTED'
            ? '5m epoch rejected (<80% valid NN) -- persistence paused'
            : `Artifact gate active (${ev.effectiveArtifactPct.toFixed(1)}% > 20%)`
        );
      } else if (!ev.signalGated && gateOpenRef.current) {
        gateOpenRef.current = false;
      }

      // Append 1 Hz telemetry history sample (pure, real-vs-simulated separated)
      const pps = prov.isRealHardware ? live.pmdPps + snap.hrmPacketsPerSec : null;
      const hist = historyRef.current;
      hist.shift();
      hist.push({
        t: now,
        sqi: prov.hasStream && !ev.isWarmingUp ? ev.sqi : null,
        pps,
        gated: ev.signalGated,
        source: prov.sourceKind
      });
      lastSamplePerfRef.current = performance.now();

      if (!live.isFrozen) {
        setHistorySummary(summarizeStreamHistory(hist));
      }

      // 30 s HRV-Grade Signal Check accumulation (strictly live BLE hardware only)
      if (checkStateRef.current === 'running') {
        if (!live.isConnected || live.isSimulating) {
          checkSamplesRef.current = [];
          setCheckElapsed(0);
          setCheckResult(
            evaluateSignalCheck({
              samples: [],
              gaps: checkGapsRef.current,
              isConnected: live.isConnected,
              isSimulating: live.isSimulating
            })
          );
          setCheckState('done');
        } else if (!ev.isWarmingUp && ev.sqi !== null) {
          checkSamplesRef.current.push({
            sqi: ev.sqi,
            artifactPct: ev.effectiveArtifactPct,
            contact: snap.contact,
            gated: ev.signalGated
          });
          setCheckElapsed(prev => prev + 1);
        }
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isHidden, isPowered, pushEvent]);

  const speak = useCallback(
    (text: string) => {
      if (!voiceOn) return;
      if (audioArbiter.isMuted()) {
        flashAudioNotice('Master audio is muted -- unmute app audio to hear spoken telemetry.');
        return;
      }
      sensoryCueEngine.speak(text, { interrupt: true, force: true });
    },
    [voiceOn, flashAudioNotice]
  );

  // ---- Finish the 30 s HRV-Grade Signal Check ----
  useEffect(() => {
    if (checkState !== 'running' || checkElapsed < TELEMETRY_CHECK_SECONDS) return;

    const result = evaluateSignalCheck({
      samples: checkSamplesRef.current,
      gaps: checkGapsRef.current,
      isConnected,
      isSimulating
    });
    setCheckResult(result);
    setCheckState('done');

    // Strictly Real-Hardware-Only Persistence: save last certified pass ONLY when real BLE hardware passed cleanly
    if (
      result.pass &&
      canPersistHardwareTelemetry({
        isConnected,
        isSimulating,
        signalGated: false,
        isStale: false,
        isWarmingUp: false
      })
    ) {
      const rec: HardwareCheckRecord = {
        timestamp: Date.now(),
        deviceName: provenance.deviceName,
        meanSqi: Math.round(result.meanSqi),
        maxArtifact: Number(result.maxArtifact.toFixed(1)),
        gaps: result.gaps,
        contactPoorPct: Math.round(result.contactPoorPct),
        ecgHz: provenance.ecgHzMeasured,
        accHz: provenance.accHzMeasured
      };
      setSavedHardwareCheck(rec);
      writeSavedHardwareCheck(rec);
    }

    if (toneMonitorOn && !isHidden && isPowered) {
      telemetryMonitorAudio.emitCue(result.pass ? 'check_pass' : 'check_fail', { forceCadence: true });
    }
    if (result.pass) {
      speak(
        `Signal check passed. Average quality ${Math.round(result.meanSqi)} percent. Data is ready for HRV.`
      );
    } else {
      const spokenReasons: string[] = ['Signal check needs attention.'];
      if (result.aborted) {
        if (isSimulating) {
          spokenReasons.push('Simulator mode cannot pass the hardware signal check.');
        } else if (!isConnected) {
          spokenReasons.push('Sensor disconnected.');
        } else {
          spokenReasons.push('Not enough live samples collected.');
        }
      } else {
        if (result.meanSqi < 80) {
          spokenReasons.push(`Average signal quality ${Math.round(result.meanSqi)} percent.`);
        }
        if (result.maxArtifact > 5) {
          spokenReasons.push(`Artifacts peaked at ${result.maxArtifact.toFixed(1)} percent.`);
        }
        if (result.gaps > 0) {
          spokenReasons.push(
            `${result.gaps} beat ${result.gaps === 1 ? 'gap' : 'gaps'} over two seconds.`
          );
        }
        if (result.contactPoorPct > 10) {
          spokenReasons.push(`Poor skin contact ${Math.round(result.contactPoorPct)} percent of the time.`);
        }
        if (result.gatedPct > 10) {
          spokenReasons.push(`Signal quality gate active ${Math.round(result.gatedPct)} percent of the check.`);
        }
      }
      speak(spokenReasons.join(' '));
    }
  }, [
    checkState,
    checkElapsed,
    isConnected,
    isSimulating,
    provenance.deviceName,
    provenance.ecgHzMeasured,
    provenance.accHzMeasured,
    toneMonitorOn,
    isHidden,
    isPowered,
    speak
  ]);

  // Immediately abort an in-progress Signal Check on BLE disconnect or switch to Simulator
  useEffect(() => {
    if (checkState === 'running' && (!isConnected || isSimulating)) {
      checkSamplesRef.current = [];
      setCheckElapsed(0);
      setCheckResult(
        evaluateSignalCheck({
          samples: [],
          gaps: checkGapsRef.current,
          isConnected,
          isSimulating
        })
      );
      setCheckState('done');
      pushEvent('disconnect', '30 s Signal Check aborted');
    }
  }, [checkState, isConnected, isSimulating, pushEvent]);

  const canRunCheck = provenance.isRealHardware && !sqiEval.isWarmingUp && !sqiEval.isStale;

  const startCheck = () => {
    if (!canRunCheck) return;
    checkSamplesRef.current = [];
    checkGapsRef.current = 0;
    setCheckResult(null);
    setCheckElapsed(0);
    setCheckState('running');
  };

  const cancelCheck = () => {
    setCheckState('idle');
    setCheckElapsed(0);
  };

  // ---- Audio controls (strict mute hygiene, zero UI desync) ----
  const toggleToneMonitor = useCallback(() => {
    if (telemetryMonitorAudio.isActive()) {
      telemetryMonitorAudio.stop();
      return;
    }
    if (audioArbiter.isMuted()) {
      flashAudioNotice('Master audio is muted -- unmute global app audio to enable telemetry tones.');
      return;
    }
    const ok = telemetryMonitorAudio.start();
    if (!ok) {
      flashAudioNotice('Audio context unavailable or muted.');
      return;
    }
    const ev = liveRef.current.sqiEval;
    if (ev.signalGated || ev.contactPoor) {
      telemetryMonitorAudio.emitCue('alert', { forceCadence: true });
    } else if (ev.sqi !== null && ev.sqi >= 80) {
      telemetryMonitorAudio.emitCue('clean', { forceCadence: true });
    } else {
      telemetryMonitorAudio.emitCue('caution', { forceCadence: true });
    }
  }, [flashAudioNotice]);

  const stopToneMonitor = useCallback(() => {
    telemetryMonitorAudio.stop();
  }, []);

  const toggleVoice = useCallback(() => {
    if (voiceOn) {
      setVoiceOn(false);
      sensoryCueEngine.cancelSpeech();
      return;
    }
    if (audioArbiter.isMuted()) {
      flashAudioNotice('Master audio is muted -- unmute global app audio to enable spoken telemetry.');
      return;
    }
    setVoiceOn(true);
  }, [voiceOn, flashAudioNotice]);

  const silenceAllAudio = useCallback(() => {
    telemetryMonitorAudio.stop();
    sensoryCueEngine.cancelSpeech();
    setVoiceOn(false);
  }, []);

  const handleSpeakCheck = useCallback(() => {
    if (audioArbiter.isMuted()) {
      flashAudioNotice('Master audio is muted -- unmute global app audio first.');
      return;
    }
    const srcText = provenance.isRealHardware
      ? 'Chest strap'
      : provenance.sourceKind === 'SIMULATOR'
      ? 'Simulator mode'
      : provenance.sourceKind === 'OPTICAL_PPG'
      ? 'Camera optical mode'
      : 'Standby';
    const sqiText = sqiEval.isWarmingUp
      ? `Warming up, ${sqiEval.warmupBeats} of ${sqiEval.warmupTargetBeats} beats received.`
      : sqiEval.sqi !== null
      ? `Signal quality ${sqiEval.sqi} percent, artifacts ${sqiEval.effectiveArtifactPct.toFixed(1)} percent.`
      : 'No active stream.';
    const hrSpeech = bpm > 0 ? `Heart rate ${Math.round(bpm)} beats per minute.` : 'Waiting for heartbeats.';
    const contactSpeech = contact === 'poor' ? ' Strap contact is poor.' : '';
    sensoryCueEngine.speak(`${srcText}. ${sqiText}${contactSpeech} ${hrSpeech}`, {
      interrupt: true,
      force: true
    });
  }, [provenance, sqiEval, bpm, contact, flashAudioNotice]);

  const handleToggleFreeze = () => {
    if (isFrozen) {
      frozenHistoryRef.current = null;
      setIsFrozen(false);
      setHistorySummary(summarizeStreamHistory(historyRef.current));
    } else {
      const snap = historyRef.current.map(s => ({ ...s }));
      frozenHistoryRef.current = snap;
      setIsFrozen(true);
      setHistorySummary(summarizeStreamHistory(snap));
    }
  };

  const handleCopyJson = async () => {
    const payload = buildTelemetryExportPayload({
      timestampIso: new Date().toISOString(),
      provenance,
      simPreset,
      sqiEval,
      clockHealth,
      summary: historySummary,
      bpm,
      rrCount,
      contact,
      health,
      sanitizerReport,
      lastSetupCheck: checkResult,
      lastVerifiedHardwareCheck: savedHardwareCheck,
      events
    });
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
        ok = true;
      }
    } catch {
      ok = false;
    }
    setCopyState(ok ? 'copied' : 'failed');
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopyState('idle'), 2200);
  };

  const handleClearSavedCheck = () => {
    setSavedHardwareCheck(null);
    writeSavedHardwareCheck(null);
  };

  // ---- Canvas theme palette (crisp Dark + Light mode contrast) ----
  const pal = useMemo(
    () =>
      isDarkMode
        ? {
            grid: 'rgba(148,163,184,0.13)',
            gridStrong: 'rgba(148,163,184,0.28)',
            thresh80: 'rgba(52,211,153,0.42)',
            thresh50: 'rgba(251,191,36,0.28)',
            text: '#94a3b8',
            textStrong: '#f1f5f9',
            sqiGood: '#34d399',
            sqiGoodTop: 'rgba(52,211,153,0.24)',
            sqiWarn: '#fbbf24',
            sqiWarnTop: 'rgba(251,191,36,0.22)',
            sqiCrit: '#fb7185',
            sqiCritTop: 'rgba(251,113,133,0.24)',
            pps: 'rgba(167,139,250,0.88)',
            gapFill: 'rgba(244,63,94,0.16)',
            gateFill: 'rgba(245,158,11,0.14)',
            crosshair: 'rgba(226,232,240,0.45)',
            tipBg: 'rgba(15,23,42,0.95)',
            tipBorder: 'rgba(148,163,184,0.35)'
          }
        : {
            grid: 'rgba(15,23,42,0.09)',
            gridStrong: 'rgba(15,23,42,0.22)',
            thresh80: 'rgba(5,150,105,0.45)',
            thresh50: 'rgba(217,119,6,0.34)',
            text: '#64748b',
            textStrong: '#0f172a',
            sqiGood: '#059669',
            sqiGoodTop: 'rgba(5,150,105,0.18)',
            sqiWarn: '#d97706',
            sqiWarnTop: 'rgba(217,119,6,0.16)',
            sqiCrit: '#e11d48',
            sqiCritTop: 'rgba(225,29,72,0.18)',
            pps: 'rgba(109,40,217,0.85)',
            gapFill: 'rgba(225,29,72,0.11)',
            gateFill: 'rgba(217,119,6,0.10)',
            crosshair: 'rgba(15,23,42,0.35)',
            tipBg: 'rgba(255,255,255,0.96)',
            tipBorder: 'rgba(15,23,42,0.2)'
          },
    [isDarkMode]
  );

  // ---- Fluid 60 fps Stream Health Monitor Canvas (zero per-frame DSP or GC allocations) ----
  const drawHistory = useCallback(
    ({ ctx, width, height, dt, elapsed }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      const live = liveRef.current;
      const hist = live.isFrozen && frozenHistoryRef.current ? frozenHistoryRef.current : historyRef.current;

      const padL = 30;
      const padR = 10;
      const padT = 10;
      const padB = 18;
      const w = Math.max(10, width - padL - padR);
      const h = Math.max(10, height - padT - padB);

      const n = hist.length;
      const ev = live.sqiEval;
      const prov = live.provenance;

      // Smooth 60 fps sub-second left-scroll conveyor drift
      const driftSec =
        live.isFrozen || !prov.hasStream || ev.isStale
          ? 0
          : Math.max(0, Math.min(0.98, (performance.now() - lastSamplePerfRef.current) / 1000));

      const xForIndex = (idx: number) => {
        const ageSec = n - 1 - idx + driftSec;
        return padL + (1 - ageSec / (n - 1)) * w;
      };
      const yForSqi = (val: number) => padT + h * (1 - Math.max(0, Math.min(1, val / 100)));

      // Horizontal reference grid (0%, 50%, 80% HRV threshold, 100%)
      ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';

      [100, 80, 50, 0].forEach(pct => {
        const y = yForSqi(pct);
        ctx.save();
        ctx.strokeStyle = pct === 80 ? pal.thresh80 : pct === 50 ? pal.thresh50 : pal.grid;
        ctx.lineWidth = pct === 80 ? 1.1 : 1;
        if (pct === 80 || pct === 50) ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + w, y);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = pct === 80 ? pal.sqiGood : pal.text;
        ctx.fillText(`${pct}`, padL - 5, y);
      });

      // X-axis time ticks (-60s, -45s, -30s, -15s, now)
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = pal.text;
      [60, 45, 30, 15, 0].forEach(ago => {
        const x = padL + (1 - ago / 60) * w;
        ctx.fillText(ago === 0 ? 'now' : `-${ago}s`, x, height - 4);
      });

      // Clip interior chart traces cleanly
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT, w, h);
      ctx.clip();

      // Count active samples and find peak pkt/s for smooth glide ceiling
      let sqiValidCount = 0;
      let ppsPeakRaw = 4;
      const colW = w / Math.max(1, n - 1);

      for (let i = 0; i < n; i++) {
        const s = hist[i];
        if (s.sqi !== null) sqiValidCount++;
        if (s.pps !== null && s.pps > ppsPeakRaw) ppsPeakRaw = s.pps;

        const cx = xForIndex(i);
        if (s.pps === 0) {
          ctx.fillStyle = pal.gapFill;
          ctx.fillRect(cx - colW / 2, padT, colW + 0.5, h);
        } else if (s.gated) {
          ctx.fillStyle = pal.gateFill;
          ctx.fillRect(cx - colW / 2, padT, colW + 0.5, h);
        }
      }

      if (sqiValidCount < 2) {
        ctx.restore();
        ctx.fillStyle = pal.text;
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const msg = !prov.hasStream
          ? live.isIntuitive
            ? 'Connect your strap or start demo mode to see signal history'
            : 'Standby -- connect BLE strap or enable simulator to chart SQI'
          : ev.isWarmingUp
          ? live.isIntuitive
            ? `Getting ready (${ev.warmupBeats}/${ev.warmupTargetBeats} beats)...`
            : `Warming up beat buffer (${ev.warmupBeats}/${ev.warmupTargetBeats} beats)...`
          : live.isIntuitive
          ? 'Collecting first seconds of signal...'
          : 'Buffering 60 s stream timeline...';
        ctx.fillText(msg, padL + w / 2, padT + h / 2);
        return;
      }

      // Smoothly breathe BLE packet-rate ceiling with glide()
      const desiredPpsCeiling = ppsPeakRaw * 1.18;
      const ppsCeiling = live.isFrozen
        ? ppsCeilingRef.current
        : (ppsCeilingRef.current = glide(
            ppsCeilingRef.current,
            desiredPpsCeiling,
            desiredPpsCeiling > ppsCeilingRef.current ? 5.5 : 1.4,
            dt
          ));

      // 1. BLE Packet-Rate Overlay (real BLE hardware only -- monotone spline segments)
      const ppsXs = ppsXsRef.current;
      const ppsYs = ppsYsRef.current;
      const flushPpsSegment = (cnt: number) => {
        if (cnt < 2) return;
        ctx.strokeStyle = pal.pps;
        ctx.lineWidth = 1.45;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        traceMonotoneSpline(ctx, ppsXs, ppsYs, cnt);
        ctx.stroke();
      };

      let ppsCnt = 0;
      for (let i = 0; i < n; i++) {
        const v = hist[i].pps;
        if (v === null) {
          flushPpsSegment(ppsCnt);
          ppsCnt = 0;
          continue;
        }
        ppsXs[ppsCnt] = xForIndex(i);
        ppsYs[ppsCnt] = padT + h * (1 - Math.max(0, Math.min(1, v / Math.max(1, ppsCeiling))));
        ppsCnt++;
      }
      flushPpsSegment(ppsCnt);

      // 2. SQI % Monotone Cubic Spline + Gradient Under-Fill
      const sqiColor =
        ev.grade === 'CRITICAL'
          ? pal.sqiCrit
          : ev.grade === 'CAUTION' || ev.grade === 'STALE'
          ? pal.sqiWarn
          : pal.sqiGood;
      const sqiFillTop =
        ev.grade === 'CRITICAL'
          ? pal.sqiCritTop
          : ev.grade === 'CAUTION' || ev.grade === 'STALE'
          ? pal.sqiWarnTop
          : pal.sqiGoodTop;

      const sqiXs = sqiXsRef.current;
      const sqiYs = sqiYsRef.current;
      let lastX = 0;
      let lastY = 0;
      let hasHead = false;

      const flushSqiSegment = (cnt: number) => {
        if (cnt === 0) return;
        if (cnt >= 2) {
          const grad = ctx.createLinearGradient(0, padT, 0, padT + h);
          grad.addColorStop(0, sqiFillTop);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.beginPath();
          ctx.moveTo(sqiXs[0], padT + h);
          traceMonotoneSpline(ctx, sqiXs, sqiYs, cnt, true);
          ctx.lineTo(sqiXs[cnt - 1], padT + h);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();

          ctx.strokeStyle = sqiColor;
          ctx.lineWidth = 2.0;
          ctx.lineJoin = 'round';
          ctx.beginPath();
          traceMonotoneSpline(ctx, sqiXs, sqiYs, cnt);
          ctx.stroke();
        }
        lastX = sqiXs[cnt - 1];
        lastY = sqiYs[cnt - 1];
        hasHead = true;
      };

      let sqiCnt = 0;
      for (let i = 0; i < n; i++) {
        const v = hist[i].sqi;
        if (v === null) {
          flushSqiSegment(sqiCnt);
          sqiCnt = 0;
          continue;
        }
        sqiXs[sqiCnt] = xForIndex(i);
        sqiYs[sqiCnt] = yForSqi(v);
        sqiCnt++;
      }
      flushSqiSegment(sqiCnt);

      // Pulsing leading beacon at newest SQI sample
      if (hasHead) {
        if (!live.isFrozen && !ev.isStale && prov.hasStream) {
          const haloR = 5.5 + 2.0 * Math.sin(elapsed * 3.4);
          ctx.save();
          ctx.fillStyle = sqiColor;
          ctx.globalAlpha = 0.24;
          ctx.beginPath();
          ctx.arc(lastX, lastY, haloR, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = sqiColor;
        ctx.beginPath();
        ctx.arc(lastX, lastY, 3.0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();

      // Status pill inside canvas when Frozen or Stale
      if (live.isFrozen || ev.isStale) {
        const badgeText = live.isFrozen
          ? live.isIntuitive
            ? 'Paused for inspection'
            : 'FROZEN'
          : live.isIntuitive
          ? 'Stream stalled -- waiting for beats'
          : 'STREAM STALLED';
        ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
        const tw = ctx.measureText(badgeText).width + 12;
        const bx = padL + w - tw - 4;
        const by = padT + 2;
        ctx.fillStyle = pal.tipBg;
        ctx.strokeStyle = pal.tipBorder;
        ctx.fillRect(bx, by, tw, 15);
        ctx.strokeRect(bx, by, tw, 15);
        ctx.fillStyle = pal.sqiWarn;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, bx + tw / 2, by + 7.5);
      }

      // Interactive hover crosshair probe (zero React state churn)
      const hf = hoverFracRef.current;
      if (hf !== null && hf >= 0 && hf <= 1) {
        const idx = Math.max(0, Math.min(n - 1, Math.round(hf * (n - 1))));
        const s = hist[idx];
        const px = Math.max(padL, Math.min(padL + w, xForIndex(idx)));

        ctx.save();
        ctx.strokeStyle = pal.crosshair;
        ctx.setLineDash([2, 2]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px, padT);
        ctx.lineTo(px, padT + h);
        ctx.stroke();
        ctx.setLineDash([]);

        if (s.sqi !== null) {
          const py = yForSqi(s.sqi);
          ctx.fillStyle = sqiColor;
          ctx.beginPath();
          ctx.arc(px, py, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }

        const agoSec = Math.round(n - 1 - idx + driftSec);
        const sqiPart =
          s.sqi !== null
            ? live.isIntuitive
              ? `${Math.round(s.sqi)}% clarity`
              : `SQI ${Math.round(s.sqi)}%`
            : live.isIntuitive
              ? 'No reading'
              : 'No SQI';
        const ppsPart =
          s.pps !== null
            ? s.pps === 0
              ? live.isIntuitive
                ? '0 updates/s (dropout)'
                : '0 pkt/s (dropout)'
              : live.isIntuitive
                ? `${Math.round(s.pps)} updates/s`
                : `${Math.round(s.pps)} pkt/s`
            : s.source === 'SIMULATOR'
            ? live.isIntuitive
              ? 'demo stream'
              : 'Demo model'
            : s.source === 'OPTICAL_PPG'
            ? live.isIntuitive
              ? 'camera pulse'
              : 'Camera PPG'
            : live.isIntuitive
              ? 'no strap'
              : 'No BLE';
        const gatePart = s.gated ? (live.isIntuitive ? ' · noisy' : ' · gated') : '';
        const label = `-${agoSec}s · ${sqiPart} · ${ppsPart}${gatePart}`;

        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        const tw = ctx.measureText(label).width + 12;
        const bx = Math.min(padL + w - tw, Math.max(padL, px - tw / 2));
        const by = padT + 2;
        ctx.fillStyle = pal.tipBg;
        ctx.strokeStyle = pal.tipBorder;
        ctx.fillRect(bx, by, tw, 17);
        ctx.strokeRect(bx, by, tw, 17);
        ctx.fillStyle = pal.textStrong;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, bx + 6, by + 8.5);
        ctx.restore();
      }
    },
    [pal]
  );

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const padL = 30;
    const padR = 10;
    const frac = (e.clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR);
    hoverFracRef.current = Math.max(0, Math.min(1, frac));
  };

  // ---- Derived display values with strict Real vs Simulated provenance ----
  const sourceLabel = (() => {
    switch (provenance.sourceKind) {
      case 'POLAR_PMD':
        return isIntuitive
          ? `${provenance.deviceName} (full detail)`
          : `${provenance.deviceName} (PMD Raw)`;
      case 'BLE_HRM':
        return isIntuitive ? `${provenance.deviceName} (heartbeats)` : `${provenance.deviceName} (BLE HRM)`;
      case 'SIMULATOR':
        return isIntuitive
          ? `Demo heart · ${PRESET_LABELS[simPreset] || simPreset}`
          : `ODE Simulator · ${PRESET_LABELS[simPreset] || simPreset}`;
      case 'OPTICAL_PPG':
        return isIntuitive ? 'Phone camera pulse' : 'Optical Camera PPG';
      default:
        return isIntuitive ? 'Nothing connected yet' : 'Standby (No Active Stream)';
    }
  })();

  const sourceBadge = (() => {
    if (provenance.isRealHardware) {
      return {
        label: isIntuitive
          ? 'Real Strap'
          : provenance.isPmdActive
          ? 'LIVE HARDWARE · PMD'
          : 'LIVE HARDWARE · BLE',
        cls: isDarkMode
          ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-300'
          : 'border-emerald-500/50 bg-emerald-50 text-emerald-800'
      };
    }
    if (provenance.sourceKind === 'SIMULATOR') {
      return {
        label: isIntuitive ? 'Demo Mode (Not a Strap)' : 'SIMULATED · MODEL',
        cls: isDarkMode
          ? 'border-violet-500/45 bg-violet-500/15 text-violet-300'
          : 'border-violet-500/50 bg-violet-50 text-violet-800'
      };
    }
    if (provenance.sourceKind === 'OPTICAL_PPG') {
      return {
        label: isIntuitive ? 'Camera Estimate' : 'OPTICAL PPG · MODEL',
        cls: isDarkMode
          ? 'border-amber-500/45 bg-amber-500/12 text-amber-300'
          : 'border-amber-500/50 bg-amber-50 text-amber-800'
      };
    }
    return {
      label: isIntuitive ? 'Standby' : 'NO SENSOR',
      cls: isDarkMode
        ? 'border-slate-700 bg-slate-900/70 text-slate-400'
        : 'border-slate-300 bg-slate-100 text-slate-600'
    };
  })();

  const batteryVal =
    provenance.batteryPctMeasured !== null
      ? `${provenance.batteryPctMeasured}`
      : provenance.sourceKind === 'SIMULATOR'
      ? isIntuitive
        ? 'Demo'
        : 'SIM'
      : '--';
  const batteryUnit = provenance.batteryPctMeasured !== null ? '%' : undefined;
  const batteryProv: MetricProvenance | undefined =
    provenance.batteryPctMeasured !== null
      ? 'MEASURED'
      : provenance.sourceKind === 'SIMULATOR'
      ? 'MODEL'
      : undefined;

  const ecgVal =
    provenance.ecgHzMeasured !== null
      ? `${provenance.ecgHzMeasured}`
      : provenance.ecgHzNominalSim !== null
      ? `${provenance.ecgHzNominalSim}`
      : '--';
  const ecgUnit =
    provenance.ecgHzMeasured !== null || provenance.ecgHzNominalSim !== null
      ? isIntuitive
        ? 'per sec'
        : 'Hz'
      : undefined;
  const ecgProv: MetricProvenance | undefined =
    provenance.ecgHzMeasured !== null
      ? 'MEASURED'
      : provenance.ecgHzNominalSim !== null
      ? 'MODEL'
      : undefined;
  const ecgSub = isIntuitive
    ? provenance.ecgHzMeasured !== null
      ? 'Counted live from strap'
      : provenance.ecgHzNominalSim !== null
      ? 'Simulated demo signal'
      : 'Off'
    : provenance.ecgHzMeasured !== null
    ? 'Measured · PMD 24-bit ECG'
    : provenance.ecgHzNominalSim !== null
    ? 'Nominal · ODE simulated ECG'
    : 'Inactive';

  const accVal =
    provenance.accHzMeasured !== null
      ? `${provenance.accHzMeasured}`
      : provenance.accHzNominalSim !== null
      ? `${provenance.accHzNominalSim}`
      : '--';
  const accUnit =
    provenance.accHzMeasured !== null || provenance.accHzNominalSim !== null
      ? isIntuitive
        ? 'per sec'
        : 'Hz'
      : undefined;
  const accProv: MetricProvenance | undefined =
    provenance.accHzMeasured !== null
      ? 'MEASURED'
      : provenance.accHzNominalSim !== null
      ? 'MODEL'
      : undefined;
  const accSub = isIntuitive
    ? provenance.accHzMeasured !== null
      ? 'Counted live from strap'
      : provenance.accHzNominalSim !== null
      ? 'Simulated demo motion'
      : 'Off'
    : provenance.accHzMeasured !== null
    ? `Measured · PMD 3-axis${clockHealth.accRangeG ? ` (±${clockHealth.accRangeG}G)` : ''}`
    : provenance.accHzNominalSim !== null
    ? 'Nominal · ODE simulated SCG'
    : 'Inactive';

  const sqiDisplayVal = !provenance.hasStream
    ? '--'
    : sqiEval.isWarmingUp
    ? isIntuitive
      ? `${sqiEval.warmupBeats}/${sqiEval.warmupTargetBeats}`
      : 'CAL'
    : sqiEval.sqi !== null
    ? `${sqiEval.sqi}`
    : '--';
  const sqiDisplayUnit = !provenance.hasStream || sqiEval.isWarmingUp || sqiEval.sqi === null ? undefined : '%';
  const sqiProv: MetricProvenance | undefined =
    !provenance.hasStream || sqiEval.isWarmingUp
      ? undefined
      : provenance.isRealHardware
      ? 'MEASURED'
      : 'MODEL';
  const sqiSub = !provenance.hasStream
    ? isIntuitive
      ? 'Waiting for sensor'
      : 'No active stream'
    : sqiEval.isWarmingUp
    ? isIntuitive
      ? `Warming up (${sqiEval.warmupBeats}/${sqiEval.warmupTargetBeats} beats)`
      : `Buffering ${sqiEval.warmupBeats}/${sqiEval.warmupTargetBeats} beats`
    : sqiEval.isStale
    ? isIntuitive
      ? 'Stream paused -- waiting for beats'
      : `Stale (${Math.round(sqiEval.staleMs / 1000)}s since beat)`
    : isIntuitive
    ? `Glitches: ${sqiEval.effectiveArtifactPct.toFixed(1)}%`
    : `Artifacts: ${sqiEval.effectiveArtifactPct.toFixed(1)}%${sqiEval.signalGated ? ' · GATED' : ''}`;

  const transportPps = provenance.transportPpsMeasured;
  const transportProv: MetricProvenance | undefined =
    transportPps !== null ? 'MEASURED' : provenance.sourceKind === 'SIMULATOR' ? 'MODEL' : undefined;

  const beatCount = provenance.isRealHardware ? health.beatsLast60s : rrCount;
  const beatProv: MetricProvenance | undefined = !provenance.hasStream
    ? undefined
    : provenance.isRealHardware
    ? 'MEASURED'
    : 'MODEL';
  const beatSub = provenance.isRealHardware
    ? `${health.beatsLast60s} beats in last 60 s${
        health.rejectedLast60s
          ? ` · ${health.rejectedLast60s} ${isIntuitive ? 'skipped' : 'rejected'}`
          : ''
      }`
    : provenance.sourceKind === 'SIMULATOR'
    ? isIntuitive
      ? `${rrCount} synthetic beats`
      : `Simulated RR window: ${rrCount}`
    : provenance.sourceKind === 'OPTICAL_PPG'
    ? `Camera PPG window: ${rrCount}`
    : 'Standby';

  const contactLabel =
    contact === 'good'
      ? 'Good'
      : contact === 'poor'
      ? 'Poor'
      : contact === 'unsupported'
      ? isIntuitive
        ? 'Not reported by strap'
        : 'Unsupported'
      : '--';
  const contactHex = contact === 'good' ? '#10b981' : contact === 'poor' ? '#f43f5e' : '#94a3b8';

  const plainText = (t: string) =>
    isIntuitive
      ? t
          .replace(/BLE strap/g, 'Strap')
          .replace(/No R-R beats/g, 'No heartbeats')
          .replace(/artifacts peaked at/g, 'glitches peaked at')
          .replace(/\(0x2A37\)/g, '')
      : t;

  const surfaceClass = isDarkMode ? 'bg-slate-900/55 border-slate-800' : 'bg-slate-50 border-slate-200';
  const subPanelClass = isDarkMode ? 'bg-slate-950/60 border-slate-800/90' : 'bg-white border-slate-200';
  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const strongText = isDarkMode ? 'text-slate-100' : 'text-slate-900';

  // ---- Dual-Lens Coaching Cue ----
  const coachingPrefix = !provenance.hasStream
    ? isIntuitive
      ? 'No Sensor Yet'
      : 'Standby'
    : sqiEval.isWarmingUp
    ? isIntuitive
      ? 'Warming Up'
      : 'Buffering Stream'
    : sqiEval.isStale
    ? isIntuitive
      ? 'Signal Paused'
      : 'Stream Stalled'
    : sqiEval.signalGated
    ? isIntuitive
      ? 'Adjust the Strap'
      : 'SQI Gate Active'
    : sqiEval.grade === 'EXCELLENT' || sqiEval.grade === 'GOOD'
    ? isIntuitive
      ? 'Signal Looks Clear'
      : 'Clean Acquisition'
    : isIntuitive
    ? 'Signal a Bit Noisy'
    : 'Check Electrode Contact';

  const coachingCue = (() => {
    if (!provenance.hasStream) {
      return isIntuitive
        ? 'No sensor is streaming yet. Connect your chest strap or start demo mode.'
        : 'No active acquisition source. Connect a BLE HRM / Polar H10 strap or enable the ODE simulator.';
    }
    if (sqiEval.isWarmingUp) {
      return isIntuitive
        ? `Collecting your first ${sqiEval.warmupTargetBeats} heartbeats (${sqiEval.warmupBeats}/${sqiEval.warmupTargetBeats}) before grading signal quality.`
        : `Buffering initial cardiac cycles (${sqiEval.warmupBeats}/${sqiEval.warmupTargetBeats}) before unlocking SQI and HRV continuity gates.`;
    }
    if (sqiEval.isStale) {
      return isIntuitive
        ? 'No new heartbeats have arrived for several seconds. Check that the strap is awake and close to your device.'
        : `Telemetry feed stalled (${Math.round(sqiEval.staleMs / 1000)} s since last beat). Verify BLE proximity and strap contact.`;
    }
    if (sqiEval.contactPoor) {
      return isIntuitive
        ? 'The chest strap says it lost skin contact. Moisten the sensor pads and snug it just below your chest.'
        : 'BLE 0x2A37 contact bit reports poor skin contact. Moisten electrodes and re-seat the strap firmly at the sternum.';
    }
    if (sqiEval.signalGated) {
      return isIntuitive
        ? `Too many glitches (${sqiEval.effectiveArtifactPct.toFixed(1)}%). Sit still briefly and adjust the strap so clean heartbeats return.`
        : `SQI gate engaged (${sqiEval.effectiveArtifactPct.toFixed(1)}% artifacts${sqiEval.epochRejected ? ', 5m epoch rejected' : ''}). Hardware check persistence is paused until clean NN intervals return.`;
    }
    if (provenance.sourceKind === 'SIMULATOR') {
      return isIntuitive
        ? `Demo mode is streaming cleanly (${sqiEval.sqi}% quality). Connect a real chest strap to test live hardware and run the 30-second check.`
        : `ODE simulator active (${sqiEval.sqi}% model SQI, ${sqiEval.effectiveArtifactPct.toFixed(1)}% synthetic artifacts). Hardware checks and persistence require a live BLE strap.`;
    }
    if (sqiEval.sqi !== null && sqiEval.sqi >= 80) {
      return isIntuitive
        ? `Your strap is reading cleanly (${sqiEval.sqi}% quality), so every other instrument is getting trustworthy heartbeats.`
        : `Live stream integrity ${sqiEval.sqi}% (${sqiEval.effectiveArtifactPct.toFixed(1)}% filtered), supplying HRV-grade R-R and SCG inputs downstream.`;
    }
    return isIntuitive
      ? `The reading is slightly noisy (${sqiEval.sqi ?? '--'}%). Wet the strap pads, tighten it gently, and sit still for a moment.`
      : `SQI dipped to ${sqiEval.sqi ?? '--'}%; moisten electrodes and reduce torso motion to restore >= 80% HRV-grade acquisition.`;
  })();

  const activeAudioCount = (toneMonitorOn ? 1 : 0) + (voiceOn ? 1 : 0);
  const audioBtnLabel = masterMuted
    ? 'Audio: Muted'
    : activeAudioCount === 0
    ? isIntuitive
      ? 'Audio: Off'
      : 'Audio: Silent'
    : activeAudioCount === 1
    ? toneMonitorOn
      ? 'Audio: Tone'
      : 'Audio: Voice'
    : 'Audio: 2 on';

  const checkPct = Math.min(100, (checkElapsed / TELEMETRY_CHECK_SECONDS) * 100);

  const handlePreviewTone = useCallback(() => {
    if (!telemetryMonitorAudio.preview('clean')) {
      flashAudioNotice('Master audio is muted or volume is zero.');
    }
  }, [flashAudioNotice]);

  const handleCanvasPointerLeave = useCallback(() => {
    hoverFracRef.current = null;
  }, []);

  const intuitiveSummary = useMemo(
    () =>
      computeTelemetryIntuitiveSummary({
        hasStream: provenance.hasStream,
        isRealHardware: provenance.isRealHardware,
        sourceKind: provenance.sourceKind,
        deviceName: provenance.deviceName,
        batteryPctMeasured: provenance.batteryPctMeasured,
        ecgHzMeasured: provenance.ecgHzMeasured,
        accHzMeasured: provenance.accHzMeasured,
        ecgHzNominalSim: provenance.ecgHzNominalSim,
        isWarmingUp: sqiEval.isWarmingUp,
        warmupPct: sqiEval.warmupPct,
        isStale: sqiEval.isStale,
        sqi: sqiEval.sqi,
        effectiveArtifactPct: sqiEval.effectiveArtifactPct,
        goodSharePct: historySummary.goodSharePct,
        contactPoor: sqiEval.contactPoor,
        signalGated: sqiEval.signalGated,
        contact,
        bpm,
        beatCount,
        hasWebBluetooth
      }),
    [provenance, sqiEval, historySummary.goodSharePct, contact, bpm, beatCount, hasWebBluetooth]
  );

  const intuitiveCoaching = useMemo(
    () =>
      buildTelemetryIntuitiveCoaching({
        hasStream: provenance.hasStream,
        isRealHardware: provenance.isRealHardware,
        sourceKind: provenance.sourceKind,
        deviceName: provenance.deviceName,
        isWarmingUp: sqiEval.isWarmingUp,
        warmupBeats: sqiEval.warmupBeats,
        warmupTargetBeats: sqiEval.warmupTargetBeats,
        isStale: sqiEval.isStale,
        contactPoor: sqiEval.contactPoor,
        signalGated: sqiEval.signalGated,
        sqi: sqiEval.sqi,
        effectiveArtifactPct: sqiEval.effectiveArtifactPct,
        checkState,
        checkElapsedSec: checkElapsed,
        checkTotalSec: TELEMETRY_CHECK_SECONDS,
        checkPass: checkResult ? checkResult.pass : null
      }),
    [provenance, sqiEval, checkState, checkElapsed, checkResult]
  );

  if (isConnected && !isSimulating && getPhoneHeartKind()) {
    return <CameraSignalView wrapper={{ ...props, isDarkMode }} isIntuitive={isIntuitive} />;
  }

  return (
    <ModuleWrapper
      title={copy.title}
      subtitle={copy.subtitle}
      icon={<Bluetooth size={16} />}
      isDarkMode={isDarkMode}
      headerContent={
        <HeaderStatusReadout
          label={copy.headerLabel}
          value={
            !provenance.hasStream
              ? '--'
              : sqiEval.isWarmingUp
              ? `${Math.round(sqiEval.warmupPct)}`
              : sqiEval.sqi !== null
              ? sqiEval.sqi
              : '--'
          }
          unit={
            !provenance.hasStream
              ? undefined
              : sqiEval.isWarmingUp
              ? isIntuitive
                ? '%'
                : '% cal'
              : sqiEval.sqi !== null
              ? '%'
              : undefined
          }
          accentColor={provenance.hasStream ? sqiEval.accentHex : undefined}
        />
      }
      coachingPrefix={isIntuitive ? undefined : coachingPrefix}
      coachingAccentColor={sqiEval.accentHex}
      coachingCue={isIntuitive ? undefined : coachingCue}
      audioOverride={{
        active: toneMonitorOn,
        buttonLabel: isIntuitive ? (masterMuted ? 'Muted' : toneMonitorOn ? 'Tone On' : 'Audio') : undefined,
        onToggle: toggleToneMonitor,
        onStop: stopToneMonitor,
        onPreempt: stopToneMonitor,
        profileLabel: isIntuitive
          ? 'Sensor Setup Integrity Tone'
          : 'Telemetry SQI Acoustic Monitor',
        tuningSummary:
          sqiEval.sqi !== null
            ? `SQI ${sqiEval.sqi}% · ${provenance.isRealHardware ? 'Live BLE' : 'Model'}`
            : sqiEval.isWarmingUp
            ? 'Warming up'
            : 'Standby'
      }}
      {...props}
    >
      {isIntuitive ? (
        <TelemetryIntuitiveBento
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          provenance={provenance}
          sqiEval={sqiEval}
          historySummary={historySummary}
          isFrozen={isFrozen}
          onToggleFreeze={handleToggleFreeze}
          copyState={copyState}
          onCopyJson={handleCopyJson}
          toneMonitorOn={toneMonitorOn}
          voiceOn={voiceOn}
          masterMuted={masterMuted}
          audioNotice={audioNotice}
          onToggleToneMonitor={toggleToneMonitor}
          onToggleVoice={toggleVoice}
          onPreviewTone={handlePreviewTone}
          onSpeakCheck={handleSpeakCheck}
          onSilenceAllAudio={silenceAllAudio}
          checkState={checkState}
          checkElapsed={checkElapsed}
          checkResult={checkResult}
          canRunCheck={canRunCheck}
          savedHardwareCheck={savedHardwareCheck}
          onStartCheck={startCheck}
          onCancelCheck={cancelCheck}
          onClearSavedCheck={handleClearSavedCheck}
          events={events}
          onClearEvents={() => setEvents([])}
          plainEventText={plainText}
          onCanvasPointerMove={handleCanvasPointerMove}
          onCanvasPointerLeave={handleCanvasPointerLeave}
          drawHistory={drawHistory}
          summary={intuitiveSummary}
          coaching={intuitiveCoaching}
        />
      ) : (
        <TelemetryEmpiricalBento
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          isIntuitive={isIntuitive}
          isConnected={isConnected}
          isSimulating={isSimulating}
          isOpticalGateActive={isOpticalGateActive}
          copy={copy}
          viewMode={viewMode}
          setViewMode={setViewMode}
          provenance={provenance}
          sqiEval={sqiEval}
          clockHealth={clockHealth}
          health={health}
          sanitizerReport={sanitizerReport}
          historySummary={historySummary}
          contact={contact}
          contactLabel={contactLabel}
          contactHex={contactHex}
          hasWebBluetooth={hasWebBluetooth}
          sourceLabel={sourceLabel}
          sourceBadge={sourceBadge}
          batteryVal={batteryVal}
          batteryUnit={batteryUnit}
          batteryProv={batteryProv}
          ecgVal={ecgVal}
          ecgUnit={ecgUnit}
          ecgProv={ecgProv}
          ecgSub={ecgSub}
          accVal={accVal}
          accUnit={accUnit}
          accProv={accProv}
          accSub={accSub}
          sqiDisplayVal={sqiDisplayVal}
          sqiDisplayUnit={sqiDisplayUnit}
          sqiProv={sqiProv}
          sqiSub={sqiSub}
          transportPps={transportPps}
          transportProv={transportProv}
          beatCount={beatCount}
          beatProv={beatProv}
          beatSub={beatSub}
          showAudioDrawer={showAudioDrawer}
          setShowAudioDrawer={setShowAudioDrawer}
          activeAudioCount={activeAudioCount}
          audioBtnLabel={audioBtnLabel}
          audioNotice={audioNotice}
          setAudioNotice={setAudioNotice}
          masterMuted={masterMuted}
          toneMonitorOn={toneMonitorOn}
          voiceOn={voiceOn}
          toggleToneMonitor={toggleToneMonitor}
          toggleVoice={toggleVoice}
          silenceAllAudio={silenceAllAudio}
          onPreviewTone={handlePreviewTone}
          handleSpeakCheck={handleSpeakCheck}
          isFrozen={isFrozen}
          handleToggleFreeze={handleToggleFreeze}
          copyState={copyState}
          handleCopyJson={handleCopyJson}
          handleCanvasPointerMove={handleCanvasPointerMove}
          handleCanvasPointerLeave={handleCanvasPointerLeave}
          drawHistory={drawHistory}
          checkState={checkState}
          checkElapsed={checkElapsed}
          checkPct={checkPct}
          checkResult={checkResult}
          canRunCheck={canRunCheck}
          canPersistHardware={canPersistHardware}
          savedHardwareCheck={savedHardwareCheck}
          startCheck={startCheck}
          cancelCheck={cancelCheck}
          handleClearSavedCheck={handleClearSavedCheck}
          events={events}
          setEvents={setEvents}
          plainText={plainText}
          surfaceClass={surfaceClass}
          subPanelClass={subPanelClass}
          mutedText={mutedText}
          strongText={strongText}
        />
      )}
    </ModuleWrapper>
  );
};
