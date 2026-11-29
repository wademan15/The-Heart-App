import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Users,
  Bluetooth,
  Sparkles,
  Headphones,
  Unplug,
  Bell,
  BellOff,
  Wind,
  Save,
  RotateCcw,
  RefreshCw
} from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { ThreeStage, ThreeSceneHandles } from '../shared/ThreeStage';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionToggleButton,
  ActionSegmentedControl
} from '../shared/ModuleTemplatePrimitives';
import { SensoryCueControls, EyesClosedPulseFrame } from '../shared/SensoryCueControls';
import {
  computeDyadicSync,
  parseBleHeartRatePacket,
  rmssdOf,
  DyadicMetrics,
  DyadicState,
  EMPTY_DYADIC_METRICS,
  SimPartnerRegime
} from '../../services/dyadicSync';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { breathSessionBridge, DockedBreathSnapshot } from '../../services/breathSessionBridge';
import { appendCoherenceSession } from '../../services/coherenceMemory';
import { loadContextTags, saveContextTags } from '../../services/chronobiologyStore';
import type { DyadicContextTag } from '../../types';
import { useHysteresisLabel, useSettledNumber } from '../../hooks/useSettled';

interface DyadicSyncModuleProps {
  id: string;
  index: number;
  subjectABpm: number;
  /** Subject A beat-to-beat RR intervals (ms), one value per beat */
  subjectARr: number[];
  /** Wall-clock time (ms) Subject A's latest beat arrived */
  lastBeatTimeA: number;
  /** Subject A's own HRV metrics, used when the dyad session is saved to Coherence Memory */
  rmssd?: number;
  coherenceScore?: number;
  syntropyIndex?: number;
  /** Personal resonance cadence (breaths/min) used by the built-in shared pacer */
  breathCadenceBpm?: number;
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

type PartnerSource = 'SIM_COUPLED' | 'BLE_HRM_B';
type BleStatus = 'IDLE' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING' | 'LOST';
type LensKey = 'INTUITIVE' | 'CLASSICAL' | 'FRONTIER';

interface HistoryPoint {
  t: number;
  plv: number;
  coh: number;
}

interface SessionStats {
  startedAt: number;
  readySec: number;
  deepSec: number;
  antiSec: number;
  sumPlv: number;
  sumCoh: number;
  sumPartnerBpm: number;
  samples: number;
  bestDeepStreakSec: number;
  curDeepStreakSec: number;
}

const PARTNER_BUFFER = 160;
const HISTORY_TICK_MS = 2000;
const HISTORY_POINTS = 60; // 2 minutes
const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 15000];
const MUTE_KEY = 'heartapp_dyadic_module_muted_v1';

const REGIME_OPTIONS: { value: SimPartnerRegime; label: string }[] = [
  { value: 'COUPLED_MIRROR', label: 'Phase Mirror' },
  { value: 'LEAD_LAG', label: 'A → B Follow' },
  { value: 'INDEPENDENT', label: 'Independent' },
  { value: 'ANTI_PHASE', label: 'Anti-Phase' }
];

const REGIME_OPTIONS_PLAIN: { value: SimPartnerRegime; label: string }[] = [
  { value: 'COUPLED_MIRROR', label: 'In step' },
  { value: 'LEAD_LAG', label: 'Follows you' },
  { value: 'INDEPENDENT', label: 'On their own' },
  { value: 'ANTI_PHASE', label: 'Opposite' }
];

const PLV_TIERS = [
  { min: 0, label: 'LOW' as const },
  { min: 0.55, label: 'MID' as const },
  { min: 0.72, label: 'HIGH' as const }
];

const STATE_TEXT: Record<DyadicState, Record<LensKey, string>> = {
  CALIBRATING: { INTUITIVE: 'Listening…', CLASSICAL: 'Calibrating', FRONTIER: 'Field Calibrating' },
  DEEP_SYNC: { INTUITIVE: 'Hearts in step', CLASSICAL: 'Deep Sync', FRONTIER: 'Vesica Lock' },
  ENTRAINING: { INTUITIVE: 'Finding each other', CLASSICAL: 'Entraining', FRONTIER: 'Fields Converging' },
  PARTIAL: { INTUITIVE: 'Loosely linked', CLASSICAL: 'Partial Coupling', FRONTIER: 'Weak Interference' },
  INDEPENDENT: { INTUITIVE: 'Own rhythms', CLASSICAL: 'Independent', FRONTIER: 'Uncoupled Fields' },
  ANTI_PHASE: { INTUITIVE: 'Mirror opposite', CLASSICAL: 'Anti-Phase Lock', FRONTIER: 'Destructive Lock' }
};

const LABELS: Record<LensKey, { coh: string; plv: string; lag: string; hr: string }> = {
  INTUITIVE: { coh: 'Heart Sync', plv: 'In Step', lag: "Who's Leading", hr: 'Heart Rates' },
  CLASSICAL: { coh: 'Cross Coherence', plv: 'Phase-Lock (PLV)', lag: 'Lead / Lag', hr: 'Dyad Heart Rates' },
  FRONTIER: { coh: 'Field Coherence', plv: 'Torus Phase-Lock', lag: 'Entrainment Vector', hr: 'Dyad Heart Rates' }
};

const loadMuted = (): boolean => {
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
};

const freshSession = (): SessionStats => ({
  startedAt: Date.now(),
  readySec: 0,
  deepSec: 0,
  antiSec: 0,
  sumPlv: 0,
  sumCoh: 0,
  sumPartnerBpm: 0,
  samples: 0,
  bestDeepStreakSec: 0,
  curDeepStreakSec: 0
});

const fmtMmSs = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/** Holds a discrete value until it has been stable for `dwellMs` (prevents label flicker). */
function useDwellValue<T>(value: T, dwellMs: number): T {
  const [shown, setShown] = useState<T>(value);
  useEffect(() => {
    if (value === shown) return;
    const t = window.setTimeout(() => setShown(value), dwellMs);
    return () => window.clearTimeout(t);
  }, [value, shown, dwellMs]);
  return shown;
}

export const DyadicSyncModule: React.FC<DyadicSyncModuleProps> = ({
  id,
  index,
  subjectABpm,
  subjectARr,
  lastBeatTimeA,
  rmssd,
  coherenceScore,
  syntropyIndex,
  breathCadenceBpm = 6,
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
  isDarkMode = true
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const lens: LensKey = globalLens as LensKey;
  const isIntuitive = lens === 'INTUITIVE';
  const isFrontier = lens === 'FRONTIER';

  // ---- Partner source & buffers --------------------------------------------------------
  const [partnerSource, setPartnerSource] = useState<PartnerSource>('SIM_COUPLED');
  const [simRegime, setSimRegime] = useState<SimPartnerRegime>('COUPLED_MIRROR');
  const [couplingStrength, setCouplingStrength] = useState<number>(78);
  const [partnerBpm, setPartnerBpm] = useState<number>(0);
  const [partnerRr, setPartnerRr] = useState<number[]>([]);
  const partnerLastBeatAtRef = useRef<number>(0);

  const [bleStatus, setBleStatus] = useState<BleStatus>('IDLE');
  const [bleAttempt, setBleAttempt] = useState<number>(0);
  const [partnerDeviceName, setPartnerDeviceName] = useState<string>('');
  const [bleError, setBleError] = useState<string | null>(null);

  // ---- Sound (everything opt-in; module mute silences all of it) -----------------------
  const [moduleMuted, setModuleMuted] = useState<boolean>(loadMuted);
  const [stereoHeartChimes, setStereoHeartChimes] = useState<boolean>(false);
  const [syncAlerts, setSyncAlerts] = useState<boolean>(false);
  const [sharedPace, setSharedPace] = useState<boolean>(false);
  const [pacerChime, setPacerChime] = useState<boolean>(false);
  const [dyadicContext, setDyadicContext] = useState<DyadicContextTag>(() => loadContextTags().dyadicContext);

  const handleSetDyadicContext = (ctxTag: DyadicContextTag) => {
    setDyadicContext(ctxTag);
    saveContextTags({ ...loadContextTags(), dyadicContext: ctxTag });
  };

  const bleDeviceRef = useRef<any>(null);
  const bleCharRef = useRef<any>(null);
  const bleNotifyHandlerRef = useRef<((ev: any) => void) | null>(null);
  const bleDisconnectHandlerRef = useRef<(() => void) | null>(null);
  const reconnectTimerRef = useRef<number>(0);
  const userDisconnectRef = useRef<boolean>(false);
  const simPhaseRef = useRef<number>(0);
  const lastLockSpokenRef = useRef<number>(0);

  // Latest values for timers/callbacks without restarting them
  const subjectARrRef = useRef<number[]>(subjectARr);
  subjectARrRef.current = subjectARr;
  const couplingRef = useRef<number>(couplingStrength);
  couplingRef.current = couplingStrength;
  const soundRef = useRef({ moduleMuted, stereoHeartChimes, pacerChime });
  soundRef.current = { moduleMuted, stereoHeartChimes, pacerChime };

  const toggleModuleMute = () => {
    const next = !moduleMuted;
    setModuleMuted(next);
    if (next) sensoryCueEngine.cancelSpeech();
    try {
      window.localStorage.setItem(MUTE_KEY, next ? '1' : '0');
    } catch {
      // Storage unavailable
    }
  };

  const playPartnerChime = () => {
    const s = soundRef.current;
    if (s.stereoHeartChimes && !s.moduleMuted) {
      sensoryCueEngine.playChime('heartbeat', { freqHz: 246.94, pan: 0.78, gainScale: 0.72 });
    }
  };

  const pushPartnerBeats = useCallback((rrs: number[]) => {
    if (rrs.length === 0) return;
    partnerLastBeatAtRef.current = Date.now();
    setPartnerRr(prev => [...prev.slice(-(PARTNER_BUFFER - rrs.length)), ...rrs]);
  }, []);

  const clearPartnerData = useCallback(() => {
    setPartnerRr([]);
    setPartnerBpm(0);
    partnerLastBeatAtRef.current = 0;
  }, []);

  // Subject A stereo-left chime
  useEffect(() => {
    if (!stereoHeartChimes || moduleMuted || !isPowered || isMinimized || lastBeatTimeA <= 0) return;
    sensoryCueEngine.playChime('heartbeat', { freqHz: 196, pan: -0.78, gainScale: 0.72 });
  }, [lastBeatTimeA, stereoHeartChimes, moduleMuted, isPowered, isMinimized]);

  // Switching regime starts a fresh partner series so old beats don't blur the new pattern
  const selectRegime = (next: SimPartnerRegime) => {
    if (next === simRegime) return;
    setSimRegime(next);
    clearPartnerData();
  };

  // ---- Simulated Partner B (paused while minimised or powered off) ---------------------
  useEffect(() => {
    if (!isPowered || isMinimized || partnerSource !== 'SIM_COUPLED') return;

    let timerId = 0;
    const scheduleNextBeat = () => {
      const rrA = subjectARrRef.current;
      const k = couplingRef.current / 100;
      const aLatest = rrA.length > 0 ? rrA[rrA.length - 1] : 940;
      // ~3 beats back ≈ 2.5–3 s: B follows A with a physiological delay
      const aDelayed = rrA.length >= 4 ? rrA[rrA.length - 4] : aLatest;
      const recent = rrA.slice(-20);
      const meanA = recent.length > 0 ? recent.reduce((s, v) => s + v, 0) / recent.length : 920;
      simPhaseRef.current += 0.58;
      const ph = simPhaseRef.current;

      let targetRr: number;
      if (simRegime === 'COUPLED_MIRROR') {
        targetRr = aLatest * k + (meanA + Math.sin(ph) * 75) * (1 - k);
      } else if (simRegime === 'LEAD_LAG') {
        targetRr = aDelayed * k + (meanA + Math.sin(ph - 0.8) * 70) * (1 - k);
      } else if (simRegime === 'ANTI_PHASE') {
        const inverted = meanA - (aLatest - meanA);
        targetRr = inverted * k + (meanA + Math.cos(ph) * 80) * (1 - k);
      } else {
        targetRr = 880 + Math.sin(ph * 1.37) * 65 + Math.cos(ph * 0.41) * 35;
      }

      const jitter = (Math.random() - 0.5) * (28 * (1 - k * 0.6));
      const rrMs = Math.max(460, Math.min(1350, Math.round(targetRr + jitter)));
      setPartnerBpm(Math.round(60000 / rrMs));
      pushPartnerBeats([rrMs]);
      playPartnerChime();
      timerId = window.setTimeout(scheduleNextBeat, rrMs);
    };

    timerId = window.setTimeout(scheduleNextBeat, 650);
    return () => window.clearTimeout(timerId);
  }, [partnerSource, simRegime, isPowered, isMinimized, pushPartnerBeats]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Real Partner B BLE strap with auto-reconnect -----------------------------------
  const detachBleListeners = () => {
    const char = bleCharRef.current;
    if (char && bleNotifyHandlerRef.current) {
      try {
        char.removeEventListener('characteristicvaluechanged', bleNotifyHandlerRef.current);
      } catch {
        // Ignore
      }
    }
    bleCharRef.current = null;
    bleNotifyHandlerRef.current = null;
  };

  const bleTokenRef = useRef(0);
  const bleInFlightRef = useRef(false);

  const subscribeToDevice = async (device: any, token: number) => {
    const withTimeout = <T,>(p: Promise<T>, ms: number, label: string): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const t = window.setTimeout(() => reject(new Error(`Partner strap timed out during ${label}.`)), ms);
        p.then(
          val => {
            window.clearTimeout(t);
            resolve(val);
          },
          err => {
            window.clearTimeout(t);
            reject(err);
          }
        );
      });

    const server = await withTimeout<any>(device.gatt.connect(), 15000, 'connect');
    if (token !== bleTokenRef.current) return;
    const service = await withTimeout<any>(server.getPrimaryService('heart_rate'), 10000, 'service discovery');
    if (token !== bleTokenRef.current) return;
    const char = await withTimeout<any>(service.getCharacteristic('heart_rate_measurement'), 10000, 'characteristic discovery');
    if (token !== bleTokenRef.current) return;
    detachBleListeners();
    const onValue = (ev: any) => {
      const parsed = parseBleHeartRatePacket(ev.target.value);
      if (parsed.bpm > 0) setPartnerBpm(parsed.bpm);
      const added = parsed.rrs.length > 0 ? parsed.rrs : parsed.bpm > 0 ? [Math.round(60000 / parsed.bpm)] : [];
      if (added.length > 0) {
        pushPartnerBeats(added);
        playPartnerChime();
      }
    };
    char.addEventListener('characteristicvaluechanged', onValue);
    bleCharRef.current = char;
    bleNotifyHandlerRef.current = onValue;
    await withTimeout(char.startNotifications(), 10000, 'notifications');
  };

  const attemptReconnect = (attempt: number, token = bleTokenRef.current) => {
    const device = bleDeviceRef.current;
    if (!device || userDisconnectRef.current || token !== bleTokenRef.current) return;
    if (attempt >= RECONNECT_DELAYS_MS.length) {
      bleInFlightRef.current = false;
      setBleStatus('LOST');
      return;
    }
    bleInFlightRef.current = true;
    setBleStatus('RECONNECTING');
    setBleAttempt(attempt + 1);
    window.clearTimeout(reconnectTimerRef.current);
    reconnectTimerRef.current = window.setTimeout(async () => {
      if (token !== bleTokenRef.current || userDisconnectRef.current) {
        bleInFlightRef.current = false;
        return;
      }
      try {
        await subscribeToDevice(device, token);
        if (token !== bleTokenRef.current) return;
        bleInFlightRef.current = false;
        setBleStatus('CONNECTED');
        setBleError(null);
      } catch {
        if (token !== bleTokenRef.current) return;
        attemptReconnect(attempt + 1, token);
      }
    }, RECONNECT_DELAYS_MS[attempt]);
  };

  const connectPartnerBle = async () => {
    setBleError(null);
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setBleError('Web Bluetooth requires a secure HTTPS connection.');
      return;
    }
    const nav = navigator as any;
    if (!nav.bluetooth) {
      setBleError(
        isIntuitive
          ? "This browser can't connect to a second heart strap. Try Chrome or Edge, or keep using the simulated partner."
          : 'Web Bluetooth is unavailable in this browser. Use Simulated Partner mode.'
      );
      return;
    }
    try {
      setBleStatus('CONNECTING');
      const device = await nav.bluetooth.requestDevice({
        filters: [{ services: ['heart_rate'] }, { namePrefix: 'Polar' }],
        optionalServices: ['heart_rate']
      });
      teardownBle();
      const token = ++bleTokenRef.current;
      userDisconnectRef.current = false;
      bleInFlightRef.current = true;
      bleDeviceRef.current = device;
      const onDisconnect = () => {
        if (token !== bleTokenRef.current || device !== bleDeviceRef.current) return;
        detachBleListeners();
        if (!userDisconnectRef.current && !bleInFlightRef.current) {
          attemptReconnect(0, token);
        }
      };
      device.addEventListener('gattserverdisconnected', onDisconnect);
      bleDisconnectHandlerRef.current = onDisconnect;

      await subscribeToDevice(device, token);
      if (token !== bleTokenRef.current) return;
      bleInFlightRef.current = false;
      clearPartnerData();
      setPartnerDeviceName(device.name || 'Partner strap');
      setPartnerSource('BLE_HRM_B');
      setBleStatus('CONNECTED');
      if (!moduleMuted) {
        sensoryCueEngine.playChime('lock', { freqHz: 440, gainScale: 0.6 });
      }
    } catch (err: any) {
      bleInFlightRef.current = false;
      setBleStatus(bleDeviceRef.current?.gatt?.connected ? 'CONNECTED' : 'IDLE');
      if (err?.name === 'NotFoundError') return;
      if (err?.name === 'SecurityError' || /permissions policy|disallowed/i.test(err?.message || '')) {
        setBleError('Bluetooth is blocked in this embedded preview. Open the app in its own Chrome or Edge tab.');
      } else {
        setBleError(err?.message || 'Could not pair the Partner B heart strap.');
      }
    }
  };

  const teardownBle = () => {
    bleTokenRef.current++;
    bleInFlightRef.current = false;
    userDisconnectRef.current = true;
    window.clearTimeout(reconnectTimerRef.current);
    detachBleListeners();
    const device = bleDeviceRef.current;
    if (device) {
      if (bleDisconnectHandlerRef.current) {
        try {
          device.removeEventListener('gattserverdisconnected', bleDisconnectHandlerRef.current);
        } catch {
          // Ignore
        }
      }
      try {
        if (device.gatt?.connected) device.gatt.disconnect();
      } catch {
        // Ignore
      }
    }
    bleDeviceRef.current = null;
    bleDisconnectHandlerRef.current = null;
  };

  const useSimulatedPartner = () => {
    teardownBle();
    setPartnerDeviceName('');
    setBleStatus('IDLE');
    clearPartnerData();
    setPartnerSource('SIM_COUPLED');
  };

  const retryReconnectNow = () => {
    userDisconnectRef.current = false;
    window.clearTimeout(reconnectTimerRef.current);
    attemptReconnect(0);
  };

  useEffect(() => () => teardownBle(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- DSP ----------------------------------------------------------------------------
  const dyadic: DyadicMetrics = useMemo(() => {
    if (!isPowered || isMinimized) return EMPTY_DYADIC_METRICS;
    return computeDyadicSync(subjectARr, partnerRr, {
      endTimeA: lastBeatTimeA || undefined,
      endTimeB: partnerLastBeatAtRef.current || undefined
    });
  }, [subjectARr, partnerRr, lastBeatTimeA, isPowered, isMinimized]);

  const dyadicRef = useRef(dyadic);
  dyadicRef.current = dyadic;

  // Calm readouts: smoothed, published at most once a second
  const plvShown = useSettledNumber(dyadic.ready ? dyadic.plv : 0, { tauSec: 3, minIntervalMs: 1000, step: 0.01 });
  const cohShown = useSettledNumber(dyadic.ready ? dyadic.crossCoherence : 0, { tauSec: 3, minIntervalMs: 1000, step: 1 });
  const lagShown = useSettledNumber(dyadic.ready ? dyadic.leadLagSec : 0, { tauSec: 4, minIntervalMs: 1500, step: 0.2 });
  const plvTier = useHysteresisLabel(plvShown, PLV_TIERS, { margin: 0.04, dwellMs: 3000 });
  const stateShown = useDwellValue<DyadicState>(dyadic.state, 3000);

  const accentHex = plvTier === 'HIGH' ? '#10b981' : plvTier === 'MID' ? '#38bdf8' : '#64748b';
  const stateText = STATE_TEXT[stateShown][lens] ?? STATE_TEXT[stateShown].CLASSICAL;
  const labels = LABELS[lens] ?? LABELS.CLASSICAL;

  // Opt-in milestone alert when Deep Sync is reached (settled state, at most every 45 s)
  useEffect(() => {
    if (!isPowered || isMinimized || !syncAlerts || moduleMuted) return;
    const now = Date.now();
    if (stateShown === 'DEEP_SYNC' && now - lastLockSpokenRef.current > 45000) {
      lastLockSpokenRef.current = now;
      sensoryCueEngine.playChime('lock', { freqHz: 396, gainScale: 0.6 });
      sensoryCueEngine.speak(isIntuitive ? 'Your hearts are in step.' : 'Deep dyadic phase lock.', {
        interrupt: false
      });
    }
  }, [stateShown, isPowered, isMinimized, syncAlerts, moduleMuted, isIntuitive]);

  // ---- History + session accumulation (every 2 s) -------------------------------------
  const historyRef = useRef<HistoryPoint[]>([]);
  const sessionRef = useRef<SessionStats>(freshSession());
  const [sessionView, setSessionView] = useState({ readySec: 0, deepSec: 0, meanPlv: 0 });
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const partnerBpmRef = useRef(partnerBpm);
  partnerBpmRef.current = partnerBpm;

  useEffect(() => {
    if (!isPowered || isMinimized) return;
    const timer = window.setInterval(() => {
      const d = dyadicRef.current;
      if (!d.ready) return;
      const dt = HISTORY_TICK_MS / 1000;
      historyRef.current = [...historyRef.current.slice(-(HISTORY_POINTS - 1)), {
        t: Date.now(),
        plv: d.plv,
        coh: d.crossCoherence / 100
      }];
      const s = sessionRef.current;
      s.readySec += dt;
      s.samples += 1;
      s.sumPlv += d.plv;
      s.sumCoh += d.crossCoherence;
      s.sumPartnerBpm += partnerBpmRef.current;
      if (d.state === 'DEEP_SYNC') {
        s.deepSec += dt;
        s.curDeepStreakSec += dt;
        s.bestDeepStreakSec = Math.max(s.bestDeepStreakSec, s.curDeepStreakSec);
      } else {
        s.curDeepStreakSec = 0;
      }
      if (d.state === 'ANTI_PHASE') s.antiSec += dt;
      setSessionView({ readySec: s.readySec, deepSec: s.deepSec, meanPlv: s.sumPlv / s.samples });
    }, HISTORY_TICK_MS);
    return () => window.clearInterval(timer);
  }, [isPowered, isMinimized]);

  const resetSession = () => {
    sessionRef.current = freshSession();
    historyRef.current = [];
    setSessionView({ readySec: 0, deepSec: 0, meanPlv: 0 });
    setSavedAt(null);
  };

  const canSave = sessionView.readySec >= 60;
  const saveSession = () => {
    if (!canSave) return;
    const s = sessionRef.current;
    const n = Math.max(1, s.samples);
    const partnerLabel = partnerSource === 'BLE_HRM_B' ? partnerDeviceName || 'partner strap' : 'simulated partner';
    appendCoherenceSession({
      bpm: Math.round(subjectABpm || 0),
      rmssd: Math.round(rmssd || rmssdOf(subjectARr)),
      coherenceScore: Math.round(coherenceScore ?? s.sumCoh / n),
      syntropyIndex: Math.round(syntropyIndex ?? 0),
      breathCadenceBpm: sharedPace ? breathCadenceBpm : 6,
      tag: 'Dyadic',
      captureMode: 'settled',
      note:
        `Dyadic Sync with ${partnerLabel} · ${fmtMmSs(s.readySec)} · mean PLV ${(s.sumPlv / n).toFixed(2)}` +
        ` · cross coherence ${Math.round(s.sumCoh / n)}% · Deep Sync ${fmtMmSs(s.deepSec)}` +
        ` (best streak ${fmtMmSs(s.bestDeepStreakSec)})` +
        (s.antiSec > 0 ? ` · anti-phase ${fmtMmSs(s.antiSec)}` : '') +
        ` · partner ~${Math.round(s.sumPartnerBpm / n)} BPM` +
        ` · context ${dyadicContext}` +
        (sharedPace ? ` · shared pace ${breathCadenceBpm.toFixed(1)}/min` : '')
    });
    setSavedAt(Date.now());
    if (!moduleMuted) sensoryCueEngine.playChime('crystal', { freqHz: 528, gainScale: 0.5 });
  };

  // ---- Shared breath pacer (follows Breath Studio when it's running) -------------------
  const dockRef = useRef<DockedBreathSnapshot | null>(null);
  useEffect(() => breathSessionBridge.subscribe(snap => (dockRef.current = snap)), []);
  const cadenceRef = useRef(breathCadenceBpm);
  cadenceRef.current = Math.max(3, Math.min(10, breathCadenceBpm || 6));

  /** Returns current pacer phase (0..1 within the breath, inhale first) and whether it's exhaling. */
  const readPacer = (): { scale: number; exhale: boolean; label: string; fromStudio: boolean } => {
    const dock = dockRef.current;
    if (dock && dock.isRunning) {
      const exhale = /exhal|out/i.test(dock.phaseLabel);
      return { scale: dock.orbScale, exhale, label: dock.phaseLabel, fromStudio: true };
    }
    const periodMs = 60000 / cadenceRef.current;
    const p = (Date.now() % periodMs) / periodMs;
    const exhale = p >= 0.5;
    const scale = exhale ? 1 - (p - 0.5) * 2 : p * 2;
    return { scale: 0.28 + 0.72 * (0.5 - 0.5 * Math.cos(Math.PI * scale)), exhale, label: exhale ? 'Exhale' : 'Inhale', fromStudio: false };
  };

  const [pacerLabel, setPacerLabel] = useState<string>('Inhale');
  useEffect(() => {
    if (!sharedPace || !isPowered || isMinimized) return;
    let wasExhale = readPacer().exhale;
    const timer = window.setInterval(() => {
      const p = readPacer();
      setPacerLabel(prev => (prev === p.label ? prev : p.label));
      if (p.exhale && !wasExhale) {
        const s = soundRef.current;
        if (s.pacerChime && !s.moduleMuted) {
          // Soft L/R pair on exhale onset: one cue for each person
          sensoryCueEngine.playChime('bowl', { freqHz: 174, pan: -0.6, gainScale: 0.35 });
          window.setTimeout(() => sensoryCueEngine.playChime('bowl', { freqHz: 174, pan: 0.6, gainScale: 0.35 }), 90);
        }
      }
      wasExhale = p.exhale;
    }, 200);
    return () => window.clearInterval(timer);
  }, [sharedPace, isPowered, isMinimized]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Observatory canvas -------------------------------------------------------------
  const drawState = useRef({ needleX: 0, needleY: 0 });
  const sharedPaceRef = useRef(sharedPace);
  sharedPaceRef.current = sharedPace;
  const lensRef = useRef(lens);
  lensRef.current = lens;

  const drawObservatory = ({ ctx, width: W, height: H, dt }: CanvasDrawContext) => {
    const d = dyadicRef.current;
    const dark = isDarkMode;
    const muted = dark ? '#64748b' : '#94a3b8';
    const grid = dark ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.15)';
    const text = dark ? '#cbd5e1' : '#334155';
    const cyan = '#22d3ee';
    const amber = '#f59e0b';
    ctx.clearRect(0, 0, W, H);
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textBaseline = 'top';

    const pad = 8;
    const dialW = Math.min(H - 2 * pad, Math.max(120, W * 0.3));
    const leftW = W - dialW - 3 * pad;
    const traceH = (H - 3 * pad) * 0.6;
    const histH = H - 3 * pad - traceH;
    const tx = pad;
    const ty = pad;
    const hy = ty + traceH + pad;

    // Traces: both band-limited heart-rate waves overlaid
    ctx.strokeStyle = grid;
    ctx.lineWidth = 1;
    ctx.strokeRect(tx, ty, leftW, traceH);
    ctx.beginPath();
    ctx.moveTo(tx, ty + traceH / 2);
    ctx.lineTo(tx + leftW, ty + traceH / 2);
    ctx.stroke();
    ctx.fillStyle = muted;
    const il = lensRef.current === 'INTUITIVE';
    ctx.fillText(il ? 'Your heart wave (A) and partner (B), last 32 s' : 'Band-passed HR (0.04–0.26 Hz) · A vs B · 32 s', tx + 6, ty + 5);

    if (d.ready && d.traceA.length > 1) {
      let maxAbs = 0.5;
      for (const v of d.traceA) maxAbs = Math.max(maxAbs, Math.abs(v));
      for (const v of d.traceB) maxAbs = Math.max(maxAbs, Math.abs(v));
      const drawTrace = (arr: number[], color: string) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        arr.forEach((v, i) => {
          const x = tx + (i / (arr.length - 1)) * leftW;
          const y = ty + traceH / 2 - (v / maxAbs) * (traceH * 0.4);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      };
      drawTrace(d.traceA, cyan);
      drawTrace(d.traceB, amber);
      ctx.fillStyle = cyan;
      ctx.fillText('A', tx + leftW - 24, ty + 5);
      ctx.fillStyle = amber;
      ctx.fillText('B', tx + leftW - 12, ty + 5);
    } else {
      ctx.fillStyle = muted;
      ctx.fillText(il ? 'Gathering about 40 s of heartbeats from both of you…' : 'Calibrating: need ~40 s of beats from A and B', tx + 6, ty + traceH / 2 - 5);
    }

    // History strip: PLV and coherence over the last 2 minutes
    ctx.strokeStyle = grid;
    ctx.strokeRect(tx, hy, leftW, histH);
    const thrY = hy + histH - 0.72 * histH;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(tx, thrY);
    ctx.lineTo(tx + leftW, thrY);
    ctx.stroke();
    ctx.setLineDash([]);
    const hist = historyRef.current;
    const now = Date.now();
    const spanMs = HISTORY_POINTS * HISTORY_TICK_MS;
    const drawHist = (key: 'plv' | 'coh', color: string) => {
      if (hist.length < 2) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      hist.forEach((p, i) => {
        const x = tx + leftW - ((now - p.t) / spanMs) * leftW;
        const y = hy + histH - Math.max(0, Math.min(1, p[key])) * histH;
        if (i === 0) ctx.moveTo(Math.max(tx, x), y);
        else ctx.lineTo(Math.max(tx, x), y);
      });
      ctx.stroke();
    };
    drawHist('coh', '#38bdf8');
    drawHist('plv', '#10b981');
    ctx.fillStyle = muted;
    ctx.fillText(il ? 'In step (green) · Sync (blue) · 2 min' : 'PLV (green) · Coherence (blue) · 2 min', tx + 6, hy + 4);

    // Phase dial: needle angle = mean phase difference, length = PLV
    const cx = tx + leftW + pad + dialW / 2;
    const cy = H / 2;
    const r = dialW / 2 - 14;
    ctx.strokeStyle = grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = muted;
    ctx.textAlign = 'center';
    ctx.fillText(il ? 'together' : '0°', cx, cy - r - 12);
    ctx.fillText(il ? 'opposite' : '180°', cx, cy + r + 2);
    ctx.textAlign = 'left';
    ctx.fillText(il ? 'A ahead' : '+90°', cx + r + 2 > W - 30 ? cx + r - 30 : cx + r + 2, cy - 5);

    const ang = (d.phaseDiffDeg * Math.PI) / 180;
    const target = d.ready ? d.plv : 0;
    const tgtX = Math.sin(ang) * target;
    const tgtY = -Math.cos(ang) * target;
    const st = drawState.current;
    const k = 1 - Math.exp(-dt / 0.6); // gentle needle motion
    st.needleX += (tgtX - st.needleX) * k;
    st.needleY += (tgtY - st.needleY) * k;
    const needleColor = d.antiPhase ? '#a78bfa' : target >= 0.72 ? '#10b981' : '#38bdf8';
    ctx.strokeStyle = needleColor;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + st.needleX * r, cy + st.needleY * r);
    ctx.stroke();
    ctx.fillStyle = needleColor;
    ctx.beginPath();
    ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // Shared pacer orb in the dial centre
    if (sharedPaceRef.current) {
      const p = readPacer();
      ctx.fillStyle = p.exhale ? 'rgba(16,185,129,0.18)' : 'rgba(56,189,248,0.18)';
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.45 * p.scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = text;
      ctx.textAlign = 'center';
      ctx.fillText(`${p.label}${p.fromStudio ? ' · Breath Studio' : ''}`, cx, cy + r * 0.5 + 4);
      ctx.textAlign = 'left';
    }
  };

  // ---- 3D twin-torus scene ------------------------------------------------------------
  const live3DRef = useRef({ coherence: 0, plv: 0, bpmA: 64, bpmB: 64, leadLag: 0, antiPhase: false });
  live3DRef.current = {
    coherence: dyadic.crossCoherence,
    plv: dyadic.plv,
    bpmA: subjectABpm || 64,
    bpmB: partnerBpm || 64,
    leadLag: dyadic.ready ? dyadic.leadLagSec : 0,
    antiPhase: dyadic.antiPhase
  };

  const handleInit3D = ({ scene }: ThreeSceneHandles) => {
    const group = new THREE.Group();
    scene.add(group);

    const makeTorus = (core: number, emissive: number, shell: number) => {
      const g = new THREE.Group();
      const coreMat = new THREE.MeshPhysicalMaterial({ color: core, emissive, emissiveIntensity: 0.7, roughness: 0.25, metalness: 0.4 });
      const coreMesh = new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 24), coreMat);
      const shellMesh = new THREE.Mesh(
        new THREE.TorusGeometry(0.95, 0.28, 24, 64),
        new THREE.MeshPhysicalMaterial({ color: shell, roughness: 0.22, metalness: 0.25, transparent: true, opacity: 0.34, depthWrite: false })
      );
      const wire = new THREE.Mesh(
        new THREE.TorusGeometry(0.95, 0.29, 16, 48),
        new THREE.MeshBasicMaterial({ color: core, wireframe: true, transparent: true, opacity: 0.22 })
      );
      g.add(coreMesh, shellMesh, wire);
      g.rotation.x = Math.PI / 2.2;
      return { g, coreMesh, coreMat };
    };
    const A = makeTorus(0x06b6d4, 0x0891b2, 0x22d3ee);
    const B = makeTorus(0xf59e0b, 0xd97706, 0xfbbf24);
    group.add(A.g, B.g);

    const bridgeMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 0.85,
      roughness: 0.2,
      metalness: 0.6,
      transparent: true,
      opacity: 0.45
    });
    const bridgeRing = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.032, 14, 48), bridgeMat);
    bridgeRing.rotation.y = Math.PI / 2;
    group.add(bridgeRing);
    const syncColor = new THREE.Color(0x10b981);
    const antiColor = new THREE.Color(0xa78bfa);
    const tmpColor = new THREE.Color();

    const count = 72;
    const pGeo = new THREE.SphereGeometry(0.032, 8, 8);
    const pMat = new THREE.MeshStandardMaterial({ color: 0xecfeff, emissive: 0x38bdf8, emissiveIntensity: 0.65, roughness: 0.3 });
    const particles = new THREE.InstancedMesh(pGeo, pMat, count);
    particles.frustumCulled = false;
    group.add(particles);

    const dummy = new THREE.Object3D();
    let smoothSep = 1.45;
    let smoothLean = 0;
    let smoothAnti = 0;

    return {
      onFrame: (dt: number, elapsed: number) => {
        const { plv, coherence, bpmA, bpmB, leadLag, antiPhase } = live3DRef.current;
        smoothSep = THREE.MathUtils.damp(smoothSep, 1.85 - plv * 0.92, 3.2, dt);
        // Lead/lag: the field tilts toward whoever leads (+ = A leads, so it leans toward A on the left)
        const leanTarget = THREE.MathUtils.clamp(leadLag / 4, -1, 1) * 0.28;
        smoothLean = THREE.MathUtils.damp(smoothLean, leanTarget, 1.5, dt);
        smoothAnti = THREE.MathUtils.damp(smoothAnti, antiPhase ? 1 : 0, 1.5, dt);

        A.g.position.x = -smoothSep;
        B.g.position.x = smoothSep;
        group.rotation.z = smoothLean;
        A.coreMat.emissiveIntensity = 0.7 + Math.max(0, smoothLean) * 1.6;
        B.coreMat.emissiveIntensity = 0.7 + Math.max(0, -smoothLean) * 1.6;

        const beatA = 1 + Math.pow(Math.max(0, Math.sin(elapsed * Math.PI * (bpmA / 60))), 4) * 0.16;
        const beatB = 1 + Math.pow(Math.max(0, Math.sin(elapsed * Math.PI * (bpmB / 60))), 4) * 0.16;
        A.coreMesh.scale.setScalar(beatA);
        B.coreMesh.scale.setScalar(beatB);
        A.g.rotation.z = elapsed * 0.35;
        B.g.rotation.z = -elapsed * 0.35;

        tmpColor.copy(syncColor).lerp(antiColor, smoothAnti);
        bridgeMat.color.copy(tmpColor);
        bridgeMat.emissive.copy(tmpColor);
        bridgeMat.opacity = 0.08 + (coherence / 100) * 0.78;
        bridgeRing.scale.setScalar(0.65 + plv * 0.65);
        bridgeRing.rotation.x = elapsed * 0.6;

        for (let i = 0; i < count; i++) {
          const u = (i / count) * Math.PI * 2 + elapsed * (0.45 + plv * 0.55);
          const denom = 1 + Math.sin(u) * Math.sin(u);
          dummy.position.set(
            (smoothSep * 1.45 * Math.cos(u)) / denom,
            (smoothSep * 1.15 * Math.sin(u) * Math.cos(u)) / denom,
            Math.sin(u * 3 + elapsed) * 0.28
          );
          dummy.scale.setScalar(0.55 + plv * 0.6);
          dummy.updateMatrix();
          particles.setMatrixAt(i, dummy.matrix);
        }
        particles.instanceMatrix.needsUpdate = true;
      }
    };
  };

  // ---- Text -----------------------------------------------------------------------------
  const leadLabel = !dyadic.ready
    ? isIntuitive ? 'Listening…' : 'Calibrating'
    : dyadic.antiPhase
      ? isIntuitive ? 'Moving opposite' : 'Inverted (anti-phase)'
      : Math.abs(lagShown) < 0.5
        ? isIntuitive ? 'Side by side' : 'Zero-lag mirror'
        : lagShown > 0
          ? isIntuitive ? `You lead by ${lagShown.toFixed(1)} s` : `A leads by ${lagShown.toFixed(1)} s`
          : isIntuitive ? `Partner leads by ${Math.abs(lagShown).toFixed(1)} s` : `B leads by ${Math.abs(lagShown).toFixed(1)} s`;

  const coachingCue = (() => {
    if (!dyadic.ready) {
      return isIntuitive
        ? 'Sit comfortably near each other and breathe normally. It takes about 40 seconds to read both hearts.'
        : 'Accumulating ≥32 s of overlapping RR data from both hearts before PLV and coherence are reported.';
    }
    if (stateShown === 'ANTI_PHASE') {
      return isIntuitive
        ? "Your hearts are linked but moving opposite: one speeds up as the other slows. Try breathing out at the same moment."
        : isFrontier
          ? 'Fields are phase-locked at ~180°, a destructive interference pattern; align exhale onsets to rotate the lock toward 0°.'
          : 'Phase-locked at ≈180° (negative lag correlation). Aligning exhale onset typically rotates Δφ toward 0°.';
    }
    if (plvTier === 'HIGH') {
      return isIntuitive
        ? 'Your hearts are moving together. Keep the same slow, easy breath.'
        : isFrontier
          ? 'Toroidal fields overlapping in a strong vesica bridge; a shared ~0.1 Hz cadence sustains the lock.'
          : `PLV ${plvShown.toFixed(2)} indicates strong inter-heart phase alignment; a shared 0.1 Hz cadence preserves it.`;
    }
    return isIntuitive
      ? 'Try Shared Pace and breathe out together. Matching your breathing pulls both heart rhythms into step.'
      : 'Shared paced breathing aligns respiratory sinus arrhythmia in both people, which raises PLV and band coherence.';
  })();

  const subtitle = isIntuitive
    ? `${partnerSource === 'BLE_HRM_B' ? 'Two heart straps' : 'You + simulated partner'} · ${stateText}`
    : `${partnerSource === 'BLE_HRM_B' ? 'Dual BLE' : 'Simulated Partner'} · PLV ${plvShown.toFixed(2)} · ${stateText}`;

  const bleBanner =
    partnerSource === 'BLE_HRM_B' && (bleStatus === 'RECONNECTING' || bleStatus === 'LOST') ? (
      <div
        className={`flex flex-wrap items-center justify-between gap-2 text-xs rounded-lg px-3 py-2 border ${
          bleStatus === 'LOST'
            ? 'text-rose-300 bg-rose-950/30 border-rose-500/30'
            : 'text-amber-300 bg-amber-950/30 border-amber-500/30'
        }`}
      >
        <span>
          {bleStatus === 'RECONNECTING'
            ? `Partner strap signal lost. Reconnecting (try ${bleAttempt} of ${RECONNECT_DELAYS_MS.length})…`
            : 'Partner strap is out of reach. Readings are paused until it reconnects.'}
        </span>
        <span className="flex gap-2">
          {bleStatus === 'LOST' && (
            <button type="button" onClick={retryReconnectNow} className="inline-flex items-center gap-1 underline">
              <RefreshCw size={12} /> Reconnect
            </button>
          )}
          <button type="button" onClick={useSimulatedPartner} className="underline">
            Use simulated partner
          </button>
        </span>
      </div>
    ) : null;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Two Hearts in Step', empirical: 'Dyadic Two-Heart Synchronization Lab' }}
      subtitle={subtitle}
      icon={<Users className="w-4 h-4 text-emerald-400" />}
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
      headerContent={
        <HeaderStatusReadout
          label={isIntuitive ? 'In step' : 'PLV'}
          value={dyadic.ready ? plvShown.toFixed(2) : '--'}
          accentColor={accentHex}
        />
      }
      haloAccentHex={plvTier === 'HIGH' ? '#10b981' : '#06b6d4'}
      haloIntensity={plvShown}
      coachingPrefix={leadLabel}
      coachingAccentColor={accentHex}
      coachingCue={coachingCue}
    >
      <div className="flex flex-col gap-4">
        <SensoryCueControls isDarkMode={isDarkMode} />

        {/* Partner source + sound */}
        <ModuleActionStrip
          left={
            <>
              {partnerSource === 'BLE_HRM_B' ? (
                <ActionToggleButton
                  active
                  onClick={useSimulatedPartner}
                  icon={<Unplug size={13} />}
                  label={`Disconnect ${partnerDeviceName || (isIntuitive ? 'partner' : 'Partner B')}`}
                  accent="rose"
                  isDarkMode={isDarkMode}
                />
              ) : (
                <ActionToggleButton
                  onClick={connectPartnerBle}
                  icon={<Bluetooth size={13} />}
                  label={bleStatus === 'CONNECTING' ? (isIntuitive ? 'Connecting…' : 'Pairing…') : isIntuitive ? "Connect partner's strap" : 'Pair Partner B Strap'}
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  disabled={bleStatus === 'CONNECTING'}
                />
              )}
              <ActionToggleButton
                active={sharedPace}
                onClick={() => setSharedPace(v => !v)}
                icon={<Wind size={13} />}
                label={isIntuitive ? (sharedPace ? `Breathe together · ${pacerLabel}` : 'Breathe together') : sharedPace ? `Shared Pace · ${pacerLabel}` : 'Shared Pace'}
                accent="emerald"
                isDarkMode={isDarkMode}
                title={`Breathe together at ${breathCadenceBpm.toFixed(1)} breaths/min, or follow Breath Studio when it is running`}
              />
            </>
          }
          right={
            <>
              <ActionToggleButton
                active={stereoHeartChimes && !moduleMuted}
                onClick={() => setStereoHeartChimes(v => !v)}
                icon={<Headphones size={13} />}
                label={isIntuitive ? 'Hear both hearts' : 'L/R Heartbeats'}
                accent="emerald"
                isDarkMode={isDarkMode}
                disabled={moduleMuted}
                title="Your heartbeat in the left ear, partner's in the right"
              />
              <ActionToggleButton
                active={syncAlerts && !moduleMuted}
                onClick={() => setSyncAlerts(v => !v)}
                icon={<Sparkles size={13} />}
                label={isIntuitive ? 'In-step chime' : 'Sync Alert'}
                accent="violet"
                isDarkMode={isDarkMode}
                disabled={moduleMuted}
                title={isIntuitive ? 'A soft chime and voice note when your hearts get deeply in step (at most every 45 s)' : 'A soft chime and voice note when you reach Deep Sync (at most every 45 s)'}
              />
              {sharedPace && (
                <ActionToggleButton
                  active={pacerChime && !moduleMuted}
                  onClick={() => setPacerChime(v => !v)}
                  icon={<Bell size={13} />}
                  label="Exhale Chime"
                  accent="emerald"
                  isDarkMode={isDarkMode}
                  disabled={moduleMuted}
                />
              )}
              <ActionToggleButton
                active={moduleMuted}
                onClick={toggleModuleMute}
                icon={moduleMuted ? <BellOff size={13} /> : <Bell size={13} />}
                label={moduleMuted ? 'Muted' : 'Mute'}
                accent="rose"
                isDarkMode={isDarkMode}
                title="Silence every sound from this module"
              />
            </>
          }
        />

        {partnerSource === 'SIM_COUPLED' && (
          <div className="flex flex-wrap items-center gap-3">
            <ActionSegmentedControl
              value={simRegime}
              onChange={selectRegime}
              options={isIntuitive ? REGIME_OPTIONS_PLAIN : REGIME_OPTIONS}
              accent="amber"
              isDarkMode={isDarkMode}
              ariaLabel={isIntuitive ? 'How the pretend partner behaves' : 'Simulated partner pattern'}
            />
            <label className="flex items-center gap-2 text-[11px] font-mono text-slate-400">
              <span>{isIntuitive ? 'Pull' : 'Coupling'} {couplingStrength}%</span>
              <input
                type="range"
                min={0}
                max={100}
                value={couplingStrength}
                onChange={e => setCouplingStrength(Number(e.target.value))}
                className="w-28 accent-amber-400 cursor-pointer"
              />
            </label>
          </div>
        )}

        {bleBanner}
        {bleError && (
          <div className="text-xs text-rose-400 font-mono bg-rose-950/30 border border-rose-500/30 rounded-lg px-3 py-2">
            {bleError}
          </div>
        )}

        {/* 3D twin-torus field */}
        <EyesClosedPulseFrame intensity={plvShown} accentHex="#10b981" active={plvShown >= 0.55} isDarkMode={isDarkMode}>
          <ThreeStage
            onInit={handleInit3D}
            cameraPosition={[0, 1.35, 5.4]}
            specLabel={`${isIntuitive ? 'You' : 'Subject A'} (${Math.round(subjectABpm || 0)} ${isIntuitive ? 'beats/min' : 'BPM'} · Left) ↔ ${
              isIntuitive ? 'Partner' : 'Partner B'
            } (${Math.round(partnerBpm || 0)} ${isIntuitive ? 'beats/min' : 'BPM'} · Right)`}
            heightClass="h-64"
            isMinimized={isMinimized}
            isPowered={isPowered}
          />
        </EyesClosedPulseFrame>

        {/* Dyad Observatory: overlaid waves, 2-min history, phase dial */}
        <div
          className={`relative h-56 rounded-2xl border overflow-hidden ${
            isDarkMode ? 'bg-slate-950/60 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <CanvasStage
            onDraw={drawObservatory}
            maxFps={30}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={isIntuitive ? 'Both heart waves, how in step you have been, and who is ahead' : 'Dyad observatory: both heart waves, sync history and phase dial'}
          />
        </div>

        {/* Metrics */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <MetricReadout
            label={labels.coh}
            value={dyadic.ready ? Math.round(cohShown) : '--'}
            unit="%"
            sublabel={stateText}
            accentColor={cohShown >= 70 ? '#10b981' : '#06b6d4'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.plv}
            value={dyadic.ready ? plvShown.toFixed(2) : '--'}
            sublabel={isIntuitive ? (dyadic.antiPhase ? 'opposite' : 'out of 1.00') : `Δφ ${Math.round(dyadic.phaseDiffDeg)}°`}
            accentColor={plvTier === 'HIGH' ? '#f59e0b' : undefined}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.lag}
            value={dyadic.ready ? `${lagShown > 0 ? '+' : ''}${lagShown.toFixed(1)}` : '--'}
            unit="s"
            sublabel={leadLabel}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={labels.hr}
            value={`${Math.round(subjectABpm || 0)} / ${Math.round(partnerBpm || 0)}`}
            unit={isIntuitive ? 'beats/min' : 'BPM'}
            sublabel={partnerSource === 'BLE_HRM_B' ? (isIntuitive ? 'two straps' : 'Dual BLE straps') : isIntuitive ? 'you + simulated' : 'A + Sim Partner'}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Inline Interaction Context Tagging (Differentiating Vagal Co-Regulation vs Sympathetic Co-Arousal) */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
            isDarkMode ? 'bg-slate-950/50 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          <div className="space-y-0.5">
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
              Interaction Context Tag
            </div>
            <div className="text-[11px] text-slate-400">
              {dyadicContext === 'CO_BREATHING'
                ? 'Paced respiratory co-regulation — high PLV reflects shared vagal RSA entrainment.'
                : dyadicContext === 'CONVERSATION'
                  ? 'Turn-taking dialogue — anti-phase shifts often reflect alternating speech/listening breath cycles.'
                  : dyadicContext === 'NOVEL_TASK'
                    ? 'Joint problem-solving — moderate coupling tracks shared attentional orienting.'
                    : 'High social load / tension — elevated synchrony can reflect mutual sympathetic co-arousal rather than calm rapport.'}
            </div>
          </div>
          <ActionSegmentedControl<DyadicContextTag>
            ariaLabel="Interaction context tag"
            value={dyadicContext}
            onChange={handleSetDyadicContext}
            accent="cyan"
            isDarkMode={isDarkMode}
            options={[
              { value: 'CO_BREATHING', label: 'Co-Breathing' },
              { value: 'CONVERSATION', label: 'Conversation' },
              { value: 'NOVEL_TASK', label: 'Novel Task' },
              { value: 'HIGH_SOCIAL_LOAD', label: 'High Social Load' }
            ]}
          />
        </div>

        {/* Session */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
            isDarkMode ? 'border-slate-800 text-slate-300' : 'border-slate-200 text-slate-700'
          }`}
        >
          <span className="font-mono tabular-nums">
            {isIntuitive ? 'Together' : 'Session'} {fmtMmSs(sessionView.readySec)} ·{' '}
            {isIntuitive ? 'in step' : 'Deep Sync'} {fmtMmSs(sessionView.deepSec)} ·{' '}
            {isIntuitive ? 'average' : 'mean PLV'} {sessionView.meanPlv.toFixed(2)}
          </span>
          <span className="flex items-center gap-2">
            <ActionToggleButton
              onClick={saveSession}
              icon={<Save size={13} />}
              label={savedAt ? (isIntuitive ? 'Saved' : 'Saved to Memory') : isIntuitive ? 'Save this session' : 'Save to Coherence Memory'}
              accent="emerald"
              active={!!savedAt}
              disabled={!canSave}
              isDarkMode={isDarkMode}
              title={canSave ? (isIntuitive ? 'Keep a record of this session together' : 'Log this dyad session (tagged Dyadic)') : 'Available after 1 minute of readings'}
            />
            <ActionToggleButton onClick={resetSession} icon={<RotateCcw size={13} />} label="New Session" isDarkMode={isDarkMode} />
          </span>
        </div>

        <DualLensPanel
          laymanTitle="Are our hearts in step?"
          laymanBody="When two people sit close and breathe together, their heart rhythms can start rising and falling at the same time. This lab reads both heartbeats and shows how closely they move together, who is leading, and when they move in opposite directions."
          laymanTakeaway="Breathing out together is the simplest way to bring two heart rhythms into step."
          classicalTitle="Interpersonal Cross-Spectral HRV & Phase-Locking Value (PLV)"
          classicalBody="Both RR tachograms are placed on a shared wall-clock time base and resampled to 2 Hz over a 64 s window, linearly detrended and band-limited to 0.04–0.26 Hz. PLV is computed from the band-limited analytic (Hilbert) phases; coherence is Welch-averaged magnitude-squared coherence (3 × 50%-overlap Hann segments, bias-corrected); lead/lag is the peak of the normalised cross-correlation (±4 s), with inverted coupling reported as anti-phase."
          classicalFormula="PLV = (1/N) |Σ exp(i(φ_A[n] − φ_B[n]))| · C_AB(f) = |⟨S_AB⟩|² / (⟨S_AA⟩⟨S_BB⟩)"
          frontierTitle="Interpersonal Toroidal Field Interference & Bio-Entrainment"
          frontierBody="HeartMath and Palantzas & Anagnostouli (2026) investigate how two nearby hearts' electromagnetic and acoustic rhythms interact during empathetic connection, visualised here as two toroidal fields merging into a vesica bridge as PLV approaches 1.0, tilting toward whichever heart leads, and turning violet under anti-phase (destructive) locking."
          frontierCitation="McCraty (HeartMath) The Energetic Heart · Palantzas & Anagnostouli (Sensors 2026, PMC12986840)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
