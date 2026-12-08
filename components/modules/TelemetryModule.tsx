import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bluetooth,
  Battery,
  Activity,
  Cpu,
  ShieldCheck,
  Camera,
  Volume2,
  VolumeX,
  Copy,
  Check,
  AlertTriangle,
  ClipboardCheck,
  Hand,
  Pause,
  Play,
  Headphones,
  Clock,
  Radio,
  Trash2
} from 'lucide-react';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import { TelemetryMetrics, SimPreset, SanitizerReport } from '../../types';
import { PolarPmdStats } from '../../services/polarPmd';
import {
  DualLensPanel,
  MetricReadout,
  GlobalLensContext,
  ScienceLens,
  MetricProvenance
} from '../shared/DualLensCard';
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
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionSegmentedControl,
  ActionToggleButton
} from '../shared/ModuleTemplatePrimitives';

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
    title: 'Sensor Connection Check',
    subtitle: 'Is my sensor reading clearly?',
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
        isConnected ? 'BLE strap connected' : 'BLE strap disconnected'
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
    speak(
      result.pass
        ? `Signal check passed. Average quality ${Math.round(result.meanSqi)} percent. Data is ready for HRV.`
        : `Signal check needs attention: ${result.reasons.join(', ')}.`
    );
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
      ? provenance.deviceName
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
        const sqiPart = s.sqi !== null ? `SQI ${Math.round(s.sqi)}%` : 'No SQI';
        const ppsPart =
          s.pps !== null
            ? s.pps === 0
              ? '0 pkt/s (dropout)'
              : `${Math.round(s.pps)} pkt/s`
            : s.source === 'SIMULATOR'
            ? 'Demo model'
            : s.source === 'OPTICAL_PPG'
            ? 'Camera PPG'
            : 'No BLE';
        const gatePart = s.gated ? ' · gated' : '';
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
              ? '% cal'
              : sqiEval.sqi !== null
              ? '%'
              : undefined
          }
          accentColor={provenance.hasStream ? sqiEval.accentHex : undefined}
        />
      }
      coachingPrefix={coachingPrefix}
      coachingAccentColor={sqiEval.accentHex}
      coachingCue={coachingCue}
      audioOverride={{
        active: toneMonitorOn,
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
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* SQI Protection Gate Banner (Pillar 3 — connected hardware strap only) */}
        {sqiEval.signalGated && isConnected && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
              sqiEval.contactPoor
                ? isDarkMode
                  ? 'border-rose-500/45 bg-rose-950/35 text-rose-200'
                  : 'border-rose-400 bg-rose-50 text-rose-900'
                : isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span className="font-medium leading-snug break-words">
                {sqiEval.contactPoor
                  ? isIntuitive
                    ? 'Chest strap lost skin contact -- wet the pads and adjust fit. Saved checks are paused.'
                    : 'Poor electrode skin contact (0x2A37) -- hardware certification and clean streak recording paused.'
                  : isIntuitive
                  ? 'High signal noise detected -- stay still briefly and check strap fit. Saved checks are paused until beats clear.'
                  : 'SQI protection gate active (>20% artifacts or 5m epoch rejected) -- hardware check persistence paused until clean NN intervals resume.'}
              </span>
            </div>
            <span className="font-mono text-[10px] tabular-nums shrink-0">
              {sqiEval.epochRejected
                ? `Epoch rejected · ${sqiEval.effectiveArtifactPct.toFixed(1)}% art`
                : `${sqiEval.effectiveArtifactPct.toFixed(1)}% artifacts`}
            </span>
          </div>
        )}

        {/* Audio mute / status notice (zero UI desync) */}
        {audioNotice && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDarkMode
                ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="leading-snug break-words">{audioNotice}</span>
            <button
              type="button"
              onClick={() => setAudioNotice(null)}
              className="text-[10px] font-mono underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Top Action Bar: Focus/Lab View Switch, Opt-In Audio Drawer, Freeze, Copy JSON */}
        <ModuleActionStrip
          left={
            <ActionSegmentedControl
              ariaLabel="Telemetry view mode"
              value={viewMode}
              onChange={setViewMode}
              accent="cyan"
              isDarkMode={isDarkMode}
              options={[
                { value: 'FOCUS', label: copy.focusLabel },
                { value: 'LAB', label: copy.labLabel }
              ]}
            />
          }
          right={
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <ActionToggleButton
                active={showAudioDrawer || activeAudioCount > 0}
                onClick={() => setShowAudioDrawer(v => !v)}
                icon={activeAudioCount > 0 && !masterMuted ? <Volume2 size={12} /> : <VolumeX size={12} />}
                label={audioBtnLabel}
                accent="amber"
                isDarkMode={isDarkMode}
                title="Opt-in telemetry audio cues (strictly silent by default on mount)"
              />
              <ActionToggleButton
                active={isFrozen}
                onClick={handleToggleFreeze}
                icon={isFrozen ? <Play size={11} /> : <Pause size={11} />}
                label={isFrozen ? 'Resume' : isIntuitive ? 'Pause' : 'Freeze'}
                accent="cyan"
                isDarkMode={isDarkMode}
                title={
                  isFrozen
                    ? 'Resume live 60 s telemetry strip'
                    : 'Freeze the 60 s strip to inspect dropouts or spikes'
                }
              />
              <ActionToggleButton
                active={copyState === 'copied'}
                onClick={handleCopyJson}
                icon={
                  copyState === 'copied' ? (
                    <Check size={12} />
                  ) : copyState === 'failed' ? (
                    <AlertTriangle size={12} />
                  ) : (
                    <Copy size={12} />
                  )
                }
                label={
                  copyState === 'copied'
                    ? isIntuitive
                      ? 'Copied'
                      : 'Copied JSON'
                    : copyState === 'failed'
                    ? isIntuitive
                      ? 'Copy failed'
                      : 'Copy Failed'
                    : isIntuitive
                    ? 'Copy report'
                    : 'Copy JSON'
                }
                accent={copyState === 'failed' ? 'rose' : 'emerald'}
                isDarkMode={isDarkMode}
                title="Copy structured telemetry snapshot with explicit real-vs-simulated provenance"
              />
            </div>
          }
        />

        {/* Opt-In Audio Drawer (Pillar 6: Everything strictly OFF by default on mount) */}
        {showAudioDrawer && (
          <div className={`rounded-xl border p-3 flex flex-col gap-2.5 text-[11px] min-w-0 ${subPanelClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col min-w-0">
                <span className={`font-semibold ${strongText}`}>
                  {isIntuitive ? 'Optional Setup Sounds' : 'Opt-In Telemetry Audio Cues'}
                </span>
                <span className={`text-[10px] leading-snug break-words ${mutedText}`}>
                  {masterMuted
                    ? 'Global app audio is currently muted. Unmute master audio in the top bar to enable cues.'
                    : 'All audio layers start off on mount. Enable only what helps for eyes-closed strap setup.'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {activeAudioCount > 0 && (
                  <ActionToggleButton
                    onClick={silenceAllAudio}
                    icon={<VolumeX size={11} />}
                    label="Silence All"
                    accent="rose"
                    isDarkMode={isDarkMode}
                  />
                )}
                <ActionToggleButton
                  onClick={() => setShowAudioDrawer(false)}
                  label="Done"
                  accent="cyan"
                  isDarkMode={isDarkMode}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div
                className={`flex flex-wrap items-start justify-between gap-2 rounded-lg border px-2.5 py-2 min-w-0 ${
                  toneMonitorOn
                    ? isDarkMode
                      ? 'border-amber-500/40 bg-amber-950/20'
                      : 'border-amber-500/40 bg-amber-50/50'
                    : surfaceClass
                }`}
              >
                <label className="flex items-start gap-2 cursor-pointer min-w-[min(190px,100%)] flex-1">
                  <input
                    type="checkbox"
                    checked={toneMonitorOn}
                    disabled={masterMuted}
                    onChange={toggleToneMonitor}
                    className="mt-0.5 accent-amber-500 shrink-0"
                  />
                  <span className="flex flex-col min-w-0">
                    <span className={`font-semibold leading-snug break-words ${strongText}`}>
                      {isIntuitive ? 'Quality & Contact Tones' : 'Integrity Transition Tones'}
                    </span>
                    <span className={`text-[10px] leading-snug break-words ${mutedText}`}>
                      {isIntuitive
                        ? 'Soft chime when signal settles cleanly or strap contact drops.'
                        : 'Low-pass harmonic cues on SQI drops (<50%), contact loss, R-R gaps, and check completion.'}
                    </span>
                  </span>
                </label>
                <button
                  type="button"
                  disabled={masterMuted}
                  onClick={() => {
                    if (!telemetryMonitorAudio.preview('clean')) {
                      flashAudioNotice('Master audio is muted or volume is zero.');
                    }
                  }}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-mono shrink-0 disabled:opacity-45 ${
                    isDarkMode
                      ? 'border-slate-700 text-slate-300 hover:border-slate-500'
                      : 'border-slate-300 text-slate-700 hover:border-slate-400'
                  }`}
                >
                  <Headphones size={10} /> Hear
                </button>
              </div>

              <div
                className={`flex flex-wrap items-start justify-between gap-2 rounded-lg border px-2.5 py-2 min-w-0 ${
                  voiceOn
                    ? isDarkMode
                      ? 'border-amber-500/40 bg-amber-950/20'
                      : 'border-amber-500/40 bg-amber-50/50'
                    : surfaceClass
                }`}
              >
                <label className="flex items-start gap-2 cursor-pointer min-w-[min(190px,100%)] flex-1">
                  <input
                    type="checkbox"
                    checked={voiceOn}
                    disabled={masterMuted}
                    onChange={toggleVoice}
                    className="mt-0.5 accent-amber-500 shrink-0"
                  />
                  <span className="flex flex-col min-w-0">
                    <span className={`font-semibold leading-snug break-words ${strongText}`}>
                      {isIntuitive ? 'Spoken Check Summary' : 'Voice Setup Readouts'}
                    </span>
                    <span className={`text-[10px] leading-snug break-words ${mutedText}`}>
                      {isIntuitive
                        ? 'Reads out your 30-second check result so you can adjust eyes-closed.'
                        : 'Speaks 30 s Signal Check outcomes and enables on-demand SQI voice readout.'}
                    </span>
                  </span>
                </label>
                <button
                  type="button"
                  disabled={masterMuted}
                  onClick={handleSpeakCheck}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-mono shrink-0 disabled:opacity-45 ${
                    isDarkMode
                      ? 'border-slate-700 text-slate-300 hover:border-slate-500'
                      : 'border-slate-300 text-slate-700 hover:border-slate-400'
                  }`}
                >
                  <Volume2 size={10} /> {isIntuitive ? 'Read now' : 'Speak'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Acquisition Provenance & Live Status Banner (Real Hardware vs Simulated Model unmistakably separated) */}
        <div className={`p-3 rounded-xl border flex flex-col gap-2 min-w-0 ${surfaceClass}`}>
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-start sm:justify-between gap-2 min-w-0">
            <div className="flex items-start gap-2.5 min-w-[min(210px,100%)] flex-1">
              <Cpu
                size={15}
                className={`shrink-0 mt-0.5 ${
                  provenance.isRealHardware
                    ? isDarkMode
                      ? 'text-emerald-400'
                      : 'text-emerald-700'
                    : provenance.sourceKind === 'SIMULATOR'
                    ? isDarkMode
                      ? 'text-violet-400'
                      : 'text-violet-700'
                    : provenance.sourceKind === 'OPTICAL_PPG'
                    ? isDarkMode
                      ? 'text-amber-400'
                      : 'text-amber-700'
                    : isDarkMode
                    ? 'text-slate-500'
                    : 'text-slate-400'
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-[10px] font-semibold uppercase tracking-wider ${mutedText}`}>
                    {copy.pipelineLabel}
                  </span>
                  <span
                    className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[9px] font-mono font-semibold tracking-wider ${sourceBadge.cls}`}
                  >
                    {sourceBadge.label}
                  </span>
                </div>
                <div className={`mt-0.5 text-xs font-bold leading-snug break-words ${strongText}`}>
                  {sourceLabel}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums min-w-0">
              <span
                className="flex items-center gap-1"
                title={
                  isIntuitive
                    ? 'Whether the strap reports firm skin contact'
                    : 'Skin-contact status from BLE Heart Rate Measurement (0x2A37)'
                }
              >
                <Hand size={12} style={{ color: contactHex }} className="shrink-0" />
                <span className={mutedText}>{isIntuitive ? 'Skin contact:' : 'Contact:'}</span>
                <strong style={{ color: contactHex }}>{contactLabel}</strong>
              </span>

              {provenance.isPmdActive && (
                <span className="flex items-center gap-1">
                  <Clock
                    size={12}
                    className={`shrink-0 ${
                      clockHealth.hwClockLocked
                        ? isDarkMode
                          ? 'text-cyan-400'
                          : 'text-cyan-700'
                        : isDarkMode
                        ? 'text-amber-400'
                        : 'text-amber-700'
                    }`}
                  />
                  <span className={mutedText}>{isIntuitive ? 'Clock:' : 'XTAL:'}</span>
                  <strong
                    className={
                      clockHealth.hwClockLocked
                        ? isDarkMode
                          ? 'text-cyan-300'
                          : 'text-cyan-800'
                        : isDarkMode
                        ? 'text-amber-300'
                        : 'text-amber-800'
                    }
                  >
                    {clockHealth.hwClockLocked ? 'LOCKED' : 'SYNCING'}
                  </strong>
                </span>
              )}

              <span className={mutedText}>
                {isIntuitive ? 'Browser Bluetooth:' : 'WebBLE:'}{' '}
                <strong
                  className={
                    hasWebBluetooth
                      ? isDarkMode
                        ? 'text-emerald-400'
                        : 'text-emerald-700'
                      : isDarkMode
                      ? 'text-amber-400'
                      : 'text-amber-700'
                  }
                >
                  {hasWebBluetooth ? (isIntuitive ? 'ready' : 'READY') : isIntuitive ? 'no' : 'UNAVAILABLE'}
                </strong>
              </span>

              {isOpticalGateActive && (
                <span className={`flex items-center gap-1 ${isDarkMode ? 'text-amber-300' : 'text-amber-700'}`}>
                  <Camera size={12} className="shrink-0" /> {isIntuitive ? 'Camera on' : 'PPG ON'}
                </span>
              )}
            </div>
          </div>

          {/* Explicit Warmup Progress Bar (never shows misleading 0% or 100% before initial beats) */}
          {sqiEval.isWarmingUp && (
            <div className="flex flex-col gap-1 pt-1">
              <div className={`flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums ${mutedText}`}>
                <span>
                  {isIntuitive
                    ? 'Warming up sensor readout -- waiting for first steady heartbeats'
                    : 'Warming up beat buffer before unlocking SQI & artifact gating'}
                </span>
                <span className={isDarkMode ? 'text-cyan-300' : 'text-cyan-700'}>
                  {sqiEval.warmupBeats} / {sqiEval.warmupTargetBeats} beats
                </span>
              </div>
              <div className={`w-full h-1 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full transition-[width] duration-300 ${isDarkMode ? 'bg-cyan-400' : 'bg-cyan-600'}`}
                  style={{ width: `${Math.max(8, sqiEval.warmupPct)}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Fluid 60 fps Stream Health Monitor Canvas (Single unified chart, zero duplication) */}
        <div className={`p-3 rounded-xl border flex flex-col gap-2 min-w-0 ${surfaceClass}`}>
          <div className="flex flex-wrap items-center justify-between text-[11px] gap-2 min-w-0">
            <span className={`flex items-center gap-1.5 font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
              <ShieldCheck size={13} className={isDarkMode ? 'text-emerald-400' : 'text-emerald-600'} />
              <span>{copy.stripTitle}</span>
            </span>
            <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] ${mutedText}`}>
              <span className="flex items-center gap-1">
                <span
                  className="inline-block w-3 h-0.5 rounded"
                  style={{ background: isDarkMode ? '#34d399' : '#059669' }}
                />
                {isIntuitive ? 'Quality' : 'SQI %'}
              </span>
              {provenance.isRealHardware && (
                <span className="flex items-center gap-1">
                  <span
                    className="inline-block w-3 h-0.5 rounded"
                    style={{ background: isDarkMode ? '#a78bfa' : '#6d28d9' }}
                  />
                  {isIntuitive ? 'data rate' : 'pkt/s'}
                </span>
              )}
              <span className="flex items-center gap-1">
                <span
                  className="inline-block w-3 border-t border-dashed"
                  style={{ borderColor: isDarkMode ? '#34d399' : '#059669' }}
                />
                {isIntuitive ? 'good line (80%)' : '80% HRV floor'}
              </span>
            </div>
          </div>

          <div
            className={`w-full ${viewMode === 'LAB' ? 'h-32' : 'h-28'} cursor-crosshair select-none`}
            onPointerMove={handleCanvasPointerMove}
            onPointerLeave={() => {
              hoverFracRef.current = null;
            }}
          >
            <CanvasStage
              onDraw={drawHistory}
              mode="continuous"
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={
                isIntuitive
                  ? 'Signal quality over the last minute'
                  : '60 second live signal quality and BLE packet throughput monitor'
              }
            />
          </div>

          {/* Cached 60 s Aggregate Strip (computed outside 60 fps canvas loop) */}
          <div className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-1 border-t text-[10px] font-mono tabular-nums ${isDarkMode ? 'border-slate-800/80' : 'border-slate-200/90'} ${mutedText}`}>
            <span>
              {isIntuitive ? '60s avg:' : 'Mean SQI:'}{' '}
              <strong className={strongText}>
                {historySummary.meanSqi !== null ? `${Math.round(historySummary.meanSqi)}%` : '--'}
              </strong>
              {historySummary.minSqi !== null && (
                <span> (min {Math.round(historySummary.minSqi)}%)</span>
              )}
            </span>
            <span>
              {isIntuitive ? 'Clean time:' : '>=80% share:'}{' '}
              <strong className={strongText}>
                {historySummary.goodSharePct !== null ? `${Math.round(historySummary.goodSharePct)}%` : '--'}
              </strong>
            </span>
            {provenance.isRealHardware ? (
              <span>
                {isIntuitive ? 'Avg packets:' : 'Mean link:'}{' '}
                <strong className={strongText}>
                  {historySummary.meanPps !== null ? `${historySummary.meanPps.toFixed(1)} pkt/s` : '--'}
                </strong>
                {historySummary.dropoutSeconds > 0 && (
                  <span className={isDarkMode ? 'text-rose-400' : 'text-rose-700'}>
                    {' '}· {historySummary.dropoutSeconds}s drop
                  </span>
                )}
              </span>
            ) : (
              <span>
                {provenance.sourceKind === 'SIMULATOR'
                  ? isIntuitive
                    ? 'Demo stream (no Bluetooth packets)'
                    : 'Synthetic model (no BLE transport)'
                  : provenance.sourceKind === 'OPTICAL_PPG'
                  ? 'Optical camera stream'
                  : 'Awaiting live stream'}
              </span>
            )}
          </div>
        </div>

        {/* Metric Readouts: Focus (4 core KPIs) vs Lab Inspector (Full 6-KPI Telemetry Matrix) */}
        <div
          className={
            viewMode === 'FOCUS'
              ? 'grid grid-cols-2 sm:grid-cols-4 gap-2.5'
              : 'grid grid-cols-2 sm:grid-cols-3 gap-2.5'
          }
        >
          <MetricReadout
            label={copy.sqiLabel}
            value={sqiDisplayVal}
            unit={sqiDisplayUnit}
            sublabel={sqiSub}
            provenance={sqiProv}
            accentColor={
              sqiEval.grade === 'CRITICAL'
                ? isDarkMode
                  ? '#fb7185'
                  : '#e11d48'
                : sqiEval.grade === 'CAUTION' || sqiEval.grade === 'STALE'
                ? isDarkMode
                  ? '#fbbf24'
                  : '#d97706'
                : sqiEval.grade === 'WARMING_UP'
                ? isDarkMode
                  ? '#38bdf8'
                  : '#0284c7'
                : sqiEval.grade === 'STANDBY'
                ? isDarkMode
                  ? '#94a3b8'
                  : '#64748b'
                : isDarkMode
                ? '#34d399'
                : '#059669'
            }
            isDarkMode={isDarkMode}
            tooltip={
              isIntuitive
                ? 'How clean and glitch-free your heartbeat signal is right now (80% or higher is best).'
                : 'Live Signal Quality Index reconciled against Kamath beat artifacts and epoch validity.'
            }
          />
          <MetricReadout
            label={copy.batteryLabel}
            value={batteryVal}
            unit={batteryUnit}
            sublabel={
              provenance.batteryPctMeasured !== null
                ? isIntuitive
                  ? 'Live from strap'
                  : 'GATT Battery (0x180F)'
                : provenance.sourceKind === 'SIMULATOR'
                ? isIntuitive
                  ? 'Demo mode (no strap)'
                  : 'Synthetic ODE stream'
                : isIntuitive
                ? 'Waiting for strap'
                : 'Not reported'
            }
            provenance={batteryProv}
            accentColor={
              provenance.batteryPctMeasured !== null && provenance.batteryPctMeasured <= 20
                ? isDarkMode
                  ? '#fb7185'
                  : '#e11d48'
                : isDarkMode
                ? '#34d399'
                : '#059669'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.ecgLabel}
            value={ecgVal}
            unit={ecgUnit}
            sublabel={ecgSub}
            provenance={ecgProv}
            tooltip={
              isIntuitive
                ? 'How many raw heart-signal samples arrive each second.'
                : 'Raw ECG sample rate. Measured means counted from live PMD frames; Model indicates synthetic simulator rate.'
            }
            accentColor={isDarkMode ? '#22d3ee' : '#0891b2'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.accLabel}
            value={accVal}
            unit={accUnit}
            sublabel={accSub}
            provenance={accProv}
            accentColor={isDarkMode ? '#38bdf8' : '#0284c7'}
            isDarkMode={isDarkMode}
          />

          {viewMode === 'LAB' && (
            <>
              <MetricReadout
                label={copy.throughputLabel}
                value={transportPps !== null ? `${transportPps}` : '--'}
                unit={transportPps !== null ? (isIntuitive ? 'per sec' : 'pkt/s') : undefined}
                sublabel={
                  transportPps !== null
                    ? isIntuitive
                      ? 'Live BLE bundles from strap'
                      : 'PMD + HRM notifications'
                    : provenance.sourceKind === 'SIMULATOR'
                    ? isIntuitive
                      ? 'No Bluetooth in demo'
                      : 'Simulated (no BLE link)'
                    : 'No BLE transport'
                }
                provenance={transportProv}
                accentColor={isDarkMode ? '#a78bfa' : '#7c3aed'}
                isDarkMode={isDarkMode}
              />
              <MetricReadout
                label={copy.beatsLabel}
                value={provenance.hasStream ? `${beatCount}` : '--'}
                sublabel={beatSub}
                provenance={beatProv}
                accentColor={isDarkMode ? '#fb7185' : '#e11d48'}
                isDarkMode={isDarkMode}
              />
            </>
          )}
        </div>

        {/* LAB INSPECTOR ONLY: PMD Hardware Crystal Clock & BLE Transport Diagnostics */}
        {viewMode === 'LAB' && (
          <div className={`p-3 rounded-xl border flex flex-col gap-2 min-w-0 ${surfaceClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`flex items-center gap-1.5 text-[11px] font-semibold ${strongText}`}>
                <Radio size={13} className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'} />
                <span>{copy.clockTitle}</span>
              </span>
              <span
                className={`text-[10px] font-mono uppercase tracking-wider ${
                  clockHealth.grade === 'LOCKED_LOW_JITTER'
                    ? isDarkMode
                      ? 'text-emerald-400'
                      : 'text-emerald-700'
                    : clockHealth.grade === 'CLIPPING_WARNING' || clockHealth.grade === 'ELEVATED_JITTER'
                    ? isDarkMode
                      ? 'text-amber-400'
                      : 'text-amber-700'
                    : mutedText
                }`}
              >
                {provenance.isRealHardware
                  ? clockHealth.grade.replace(/_/g, ' ')
                  : provenance.sourceKind === 'SIMULATOR'
                  ? 'HARDWARE PMD ONLY (DEMO)'
                  : 'STANDBY'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
              <div className={`min-w-0 break-words ${mutedText}`}>
                Crystal Lock:{' '}
                <strong className={strongText}>
                  {provenance.isPmdActive ? (clockHealth.hwClockLocked ? 'LOCKED' : 'ACQUIRING') : '--'}
                </strong>
              </div>
              <div className={`min-w-0 break-words ${mutedText}`}>
                BLE Latency:{' '}
                <strong className={strongText}>
                  {clockHealth.bleLatencyMs !== null ? `${clockHealth.bleLatencyMs.toFixed(1)} ms` : '--'}
                </strong>
              </div>
              <div className={`min-w-0 break-words ${mutedText}`}>
                BLE Jitter:{' '}
                <strong
                  className={
                    (clockHealth.bleJitterMs ?? 0) > 25
                      ? isDarkMode
                        ? 'text-amber-400'
                        : 'text-amber-700'
                      : strongText
                  }
                >
                  {clockHealth.bleJitterMs !== null ? `${clockHealth.bleJitterMs.toFixed(1)} ms` : '--'}
                </strong>
              </div>
              <div className={`min-w-0 break-words ${mutedText}`}>
                ACC Range:{' '}
                <strong
                  className={
                    clockHealth.accClippedSamples > 0
                      ? isDarkMode
                        ? 'text-amber-400'
                        : 'text-amber-700'
                      : strongText
                  }
                >
                  {clockHealth.accRangeG !== null ? `±${clockHealth.accRangeG}G` : '--'}
                </strong>
                {clockHealth.accClippedSamples > 0 && (
                  <span className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>
                    {' '}({clockHealth.accClippedSamples} clip)
                  </span>
                )}
              </div>
            </div>

            {(clockHealth.firmware || clockHealth.pmdMessage) && (
              <div className={`flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono pt-1 border-t ${isDarkMode ? 'border-slate-800/70' : 'border-slate-200'} ${mutedText}`}>
                {clockHealth.firmware && <span>Firmware: {clockHealth.firmware}</span>}
                {clockHealth.pmdMessage && <span className="break-words">{clockHealth.pmdMessage}</span>}
              </div>
            )}
          </div>
        )}

        {/* LAB INSPECTOR ONLY: Kamath Beat Sanitization, Pagani Fit & PVC Turbulence */}
        {viewMode === 'LAB' && sanitizerReport && (
          <div className={`p-3 rounded-xl border flex flex-col gap-2 min-w-0 ${surfaceClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold leading-snug break-words ${strongText}`}>
                {copy.sanitizerTitle}
              </span>
              <span
                className={`text-[10px] font-mono tabular-nums ${
                  sanitizerReport.epochRejected
                    ? isDarkMode
                      ? 'text-rose-400'
                      : 'text-rose-700'
                    : isDarkMode
                    ? 'text-emerald-400'
                    : 'text-emerald-700'
                }`}
              >
                {sanitizerReport.epochRejected
                  ? `5m Epoch Rejected (${sanitizerReport.validEpochPct.toFixed(1)}% < 80%)`
                  : `5m Epoch Valid (${sanitizerReport.validEpochPct.toFixed(1)}%)`}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
              <div className={`min-w-0 break-words ${mutedText}`}>
                Type A/B:{' '}
                <strong className={strongText}>
                  {sanitizerReport.typeACount}A / {sanitizerReport.typeBCount}B
                </strong>
              </div>
              <div className={`min-w-0 break-words ${mutedText}`}>
                Spline &lt;=4:{' '}
                <strong className={strongText}>{sanitizerReport.splineRepairedCount}</strong>
                {sanitizerReport.maxConsecutiveEctopic > 4 && (
                  <span className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>
                    {' '}(run {sanitizerReport.maxConsecutiveEctopic})
                  </span>
                )}
              </div>
              <div className={`min-w-0 break-words ${mutedText}`}>
                Pagani Fit:{' '}
                <strong
                  className={
                    sanitizerReport.parabolicFitActive
                      ? isDarkMode
                        ? 'text-cyan-400'
                        : 'text-cyan-700'
                      : strongText
                  }
                >
                  {sanitizerReport.parabolicFitActive ? 'SUB-MS ON' : 'NATIVE'}
                </strong>
              </div>
              <div className={`min-w-0 break-words ${mutedText}`}>
                PVC Tap:{' '}
                <strong
                  className={
                    sanitizerReport.pvcCount > 0
                      ? isDarkMode
                        ? 'text-amber-400'
                        : 'text-amber-700'
                      : strongText
                  }
                >
                  {sanitizerReport.pvcCount}
                </strong>
                {sanitizerReport.pvcCount > 0 && (
                  <span>
                    {' '}· TO {sanitizerReport.turbulenceOnset.toFixed(1)}% · TS{' '}
                    {sanitizerReport.turbulenceSlope.toFixed(1)}
                  </span>
                )}
              </div>
            </div>

            {sanitizerReport.prvDivergenceFlag && (
              <div
                className={`text-[10px] font-mono rounded-lg border px-2 py-1 break-words ${
                  isDarkMode
                    ? 'border-amber-500/35 bg-amber-950/25 text-amber-200'
                    : 'border-amber-300 bg-amber-50 text-amber-900'
                }`}
              >
                Optical PRV divergence guardrail triggered (ratio {sanitizerReport.prvDivergenceRatio.toFixed(2)}x) -- ECG R-R remains gold standard under load.
              </div>
            )}
          </div>
        )}

        {/* 30 s HRV-Grade Hardware Signal Check (Available in both Focus & Lab; strictly hardware-only) */}
        <div className={`p-3 rounded-xl border flex flex-col gap-2 min-w-0 ${surfaceClass}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className={`flex items-center gap-1.5 text-[11px] font-semibold ${strongText}`}>
                <ClipboardCheck size={13} className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'} />
                <span>{copy.checkTitle}</span>
              </span>
              {savedHardwareCheck && (
                <span
                  className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded border ${
                    isDarkMode
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : 'border-emerald-400 bg-emerald-50 text-emerald-800'
                  }`}
                  title={`Last real-hardware verified pass on ${savedHardwareCheck.deviceName}`}
                >
                  Last HW Pass: {savedHardwareCheck.meanSqi}% · {fmtShortDateTime(savedHardwareCheck.timestamp)}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {viewMode === 'LAB' && savedHardwareCheck && (
                <ActionToggleButton
                  onClick={handleClearSavedCheck}
                  icon={<Trash2 size={11} />}
                  label="Clear Saved"
                  accent="rose"
                  isDarkMode={isDarkMode}
                  title="Clear persisted real-hardware verification record"
                />
              )}
              {checkState === 'running' ? (
                <ActionToggleButton
                  onClick={cancelCheck}
                  label="Cancel"
                  accent="rose"
                  isDarkMode={isDarkMode}
                />
              ) : (
                <ActionToggleButton
                  onClick={startCheck}
                  disabled={!canRunCheck}
                  label={
                    isSimulating
                      ? 'Hardware Only'
                      : checkState === 'done'
                      ? isIntuitive
                        ? 'Check again'
                        : 'Run Again'
                      : isIntuitive
                      ? 'Check now'
                      : 'Start Check'
                  }
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  title={
                    canRunCheck
                      ? isIntuitive
                        ? 'Sit still for 30 seconds while we check the live strap signal'
                        : 'Sit still for 30 s while live BLE signal quality is verified'
                      : isSimulating
                      ? '30 s Signal Check is disabled in Simulator mode -- connect a live BLE strap'
                      : sqiEval.isWarmingUp
                      ? 'Wait for initial heartbeat warmup to complete'
                      : isIntuitive
                      ? 'Connect a chest strap first'
                      : 'Connect a live BLE sensor first'
                  }
                />
              )}
            </div>
          </div>

          {checkState === 'running' && (
            <>
              <div className={`text-[10px] leading-snug break-words ${mutedText}`}>
                {isIntuitive
                  ? 'Sit still and breathe normally...'
                  : 'Sampling live SQI, artifact %, 0x2A37 skin contact, and R-R continuity...'}{' '}
                <span className="font-mono tabular-nums">
                  {checkElapsed} / {TELEMETRY_CHECK_SECONDS} s
                </span>
              </div>
              <div className={`w-full h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full transition-[width] duration-700 ease-linear ${
                    isDarkMode ? 'bg-cyan-400/85' : 'bg-cyan-600/85'
                  }`}
                  style={{ width: `${checkPct}%` }}
                />
              </div>
            </>
          )}

          {checkState === 'done' && checkResult && (
            <div className="flex flex-col gap-1 min-w-0">
              <div
                className="text-xs font-bold leading-snug break-words"
                style={{ color: checkResult.pass ? '#10b981' : '#f59e0b' }}
              >
                {checkResult.pass
                  ? isIntuitive
                    ? 'Pass: your chest strap data is clean enough for HRV.'
                    : 'PASS · HRV-grade hardware acquisition verified'
                  : isIntuitive
                  ? 'Not quite: fix the items below and try again.'
                  : 'REVIEW · below HRV-grade hardware thresholds'}
              </div>
              <div className={`text-[10px] font-mono tabular-nums leading-snug break-words ${mutedText}`}>
                {isIntuitive
                  ? `Quality ${Math.round(checkResult.meanSqi)}% · worst glitches ${checkResult.maxArtifact.toFixed(1)}% · missed beats ${checkResult.gaps} · loose strap ${Math.round(checkResult.contactPoorPct)}% of the time`
                  : `Mean SQI ${Math.round(checkResult.meanSqi)}% (min ${Math.round(checkResult.minSqi)}%) · peak artifacts ${checkResult.maxArtifact.toFixed(1)}% · gaps ${checkResult.gaps} · poor contact ${Math.round(checkResult.contactPoorPct)}%`}
              </div>
              {!checkResult.pass && (
                <ul className={`text-[10px] list-disc pl-4 space-y-0.5 ${isDarkMode ? 'text-amber-200/90' : 'text-amber-800'}`}>
                  {checkResult.reasons.map(r => (
                    <li key={r} className="break-words">
                      {plainText(r)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {checkState === 'idle' && (
            <div className={`text-[10px] leading-snug break-words ${mutedText}`}>
              {isSimulating
                ? isIntuitive
                  ? 'Demo mode cannot be certified as a real strap. Connect your Polar H10 to run and save a 30-second check.'
                  : 'Hardware-only verification: disabled while Simulator is active so synthetic runs are never stored as hardware passes.'
                : isIntuitive
                ? 'To pass: quality at least 80%, almost no glitches, no missed heartbeats, and firm strap skin contact.'
                : 'Pass requires live BLE hardware with mean SQI >= 80%, peak artifacts <= 5%, zero R-R gaps > 2 s, and >= 90% good contact.'}
            </div>
          )}

          {!canPersistHardware && provenance.hasStream && (
            <div className={`text-[10px] font-mono leading-snug break-words ${mutedText}`}>
              Persistence policy: verification records only save from clean, live BLE hardware (never simulator or gated epochs).
            </div>
          )}

          <div className={`flex flex-wrap items-center justify-between gap-2 text-[10px] pt-1 ${mutedText}`}>
            <span className="flex items-center gap-1 min-w-0 break-words">
              <Battery size={11} className="shrink-0" />
              <span>
                {isIntuitive
                  ? 'A Polar H10 strap streams battery, heart rate, raw ECG, and chest motion over Bluetooth.'
                  : 'Polar H10 exposes Battery (0x180F), HRM (0x2A37), ECG & ACC PMD via Web Bluetooth.'}
              </span>
            </span>
            <span className="flex items-center gap-1 shrink-0 font-mono">
              <Activity size={11} />
              <span>{isIntuitive ? 'high-detail heart signal' : '24-bit µV ECG frames'}</span>
            </span>
          </div>
        </div>

        {/* LAB INSPECTOR ONLY: Session Transport & Contact Event Log */}
        {viewMode === 'LAB' && (
          <div className={`p-3 rounded-xl border flex flex-col gap-2 min-w-0 ${surfaceClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold ${strongText}`}>
                {isIntuitive ? 'Connection & Glitch Log' : 'Session Transport & SQI Event Log'}{' '}
                <span className={`font-mono font-normal ${mutedText}`}>({events.length})</span>
              </span>
              {events.length > 0 && (
                <ActionToggleButton
                  onClick={() => setEvents([])}
                  label="Clear Log"
                  accent="cyan"
                  isDarkMode={isDarkMode}
                />
              )}
            </div>

            <div className="flex flex-col gap-1 min-w-0">
              {events.length === 0 ? (
                <div className={`text-[10px] leading-snug break-words ${mutedText}`}>
                  {isIntuitive
                    ? 'No hiccups or dropouts logged this session.'
                    : 'No dropouts, contact losses, SQI gates, or R-R gaps logged this session.'}
                </div>
              ) : (
                events.map((e, idx) => (
                  <div
                    key={`${e.t}-${e.kind}-${idx}`}
                    className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[10px] font-mono tabular-nums min-w-0"
                  >
                    <span className={`shrink-0 ${mutedText}`}>{fmtClock(e.t)}</span>
                    <span
                      className={`leading-snug break-words min-w-0 flex-1 ${
                        e.kind === 'connect' || (e.kind === 'contact' && e.text.includes('restored'))
                          ? isDarkMode
                            ? 'text-emerald-400'
                            : 'text-emerald-700'
                          : e.kind === 'disconnect' || e.kind === 'contact'
                          ? isDarkMode
                            ? 'text-rose-400'
                            : 'text-rose-700'
                          : isDarkMode
                          ? 'text-amber-300'
                          : 'text-amber-700'
                      }`}
                    >
                      {plainText(e.text)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        <DualLensPanel
          isDarkMode={isDarkMode}
          laymanTitle="Is the sensor hearing your heart clearly?"
          laymanBody="This panel watches your chest strap itself: battery, skin contact, data flow, and how clean each heartbeat looks. It always tells you clearly whether you are seeing a real strap or Demo mode. If quality drops, every other instrument gets noisier numbers."
          laymanTakeaway="Wet the strap pads, wear it snug just below the chest, sit still, and run the 30-second check before a real hardware session."
          classicalTitle="Authentic BLE GATT / PMD Transport & Kamath SQI Gating"
          classicalBody="Monitors Web Bluetooth GATT streams: Heart Rate Measurement (0x2A37, including skin-contact bits 1-2), Battery Service (0x180F), and Polar Measurement Data (PMD) notifications for 24-bit raw ECG (~130 Hz) and triaxial ACC (~200 Hz) aligned to the onboard crystal clock. Sample rates are counted from live frames, separated strictly from nominal ODE simulator rates. Epochs with <80% valid NN or >20% artifacts trigger SQI gating."
          classicalFormula="SQI = min(SQI_engine, 100 · (1 - artifactRate)) · Gate when artifactRate > 0.20 or validEpoch < 80%"
          frontierTitle="Hardware-Grounded Bio-Field Fidelity"
          frontierBody="High-resolution raw ECG and triaxial SCG locked to a shared hardware crystal preserve sub-millisecond beat-to-beat phase micro-structure required for HVMB mechanical timing, DFA alpha-1 criticality, and nonlinear recurrence topology. Transport continuity matters: a single dropped beat or unflagged ectopic distorts short-term RMSSD and fractal scaling."
          frontierCitation="Bluetooth SIG Heart Rate Profile · Polar H10 BLE PMD Spec · Kamath & Cheung (1995)"
        />
      </div>
    </ModuleWrapper>
  );
};
