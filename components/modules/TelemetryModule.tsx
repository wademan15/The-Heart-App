import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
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
  Hand
} from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { TelemetryMetrics, SimPreset, SanitizerReport } from '../../types';
import { PolarPmdStats } from '../../services/polarPmd';
import { DualLensPanel, MetricReadout, GlobalLensContext } from '../shared/DualLensCard';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { telemetryHealth, TelemetryHealthSnapshot, ContactStatus } from '../../services/telemetryHealth';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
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

const PRESET_LABELS: Record<SimPreset, string> = {
  RESONANCE_FLOW: 'Resonance Flow (0.10 Hz)',
  SYMPATHETIC_SURGE: 'Sympathetic Surge',
  VAGAL_RECOVERY: 'Vagal Recovery',
  DEEP_SYNTROPY: 'Deep Syntropy (Φ)',
  DONG_CHIRP_BENCHMARK: 'Dong Chirp Benchmark',
  PVC_ECTOPIC_STRESS: 'PVC & Ectopic Stress'
};

/** 60 s history, sampled once per second (slow, calm updates). */
const HISTORY_LEN = 60;
const RR_GAP_MS = 2000;
const CHECK_SECONDS = 30;
const MAX_EVENTS = 8;
const VOICE_PREF_KEY = 'heart.telemetry.voice';

interface HistorySample {
  sqi: number | null;
  pps: number | null;
}

type EventKind = 'connect' | 'disconnect' | 'contact' | 'gap' | 'sqi';

interface StreamEvent {
  t: number;
  kind: EventKind;
  text: string;
}

interface CheckSample {
  sqi: number;
  artifact: number;
  contact: ContactStatus;
}

interface CheckResult {
  pass: boolean;
  meanSqi: number;
  maxArtifact: number;
  gaps: number;
  contactPoorPct: number;
  reasons: string[];
}

const readVoicePref = (): boolean => {
  try {
    return window.localStorage.getItem(VOICE_PREF_KEY) === '1';
  } catch {
    return false;
  }
};

const writeVoicePref = (on: boolean) => {
  try {
    window.localStorage.setItem(VOICE_PREF_KEY, on ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
};

const fmtClock = (t: number) =>
  new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export const TelemetryModule: React.FC<Props> = ({
  metrics,
  pmdStats,
  isConnected = false,
  isSimulating = false,
  simPreset = 'RESONANCE_FLOW',
  sqi = 100,
  artifactPct = 0,
  rrCount = 0,
  bpm = 0,
  isOpticalGateActive = false,
  sanitizerReport,
  isDarkMode = true,
  ...props
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const isIntuitive = globalLens === 'INTUITIVE';
  const isFrontier = globalLens === 'FRONTIER';

  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copyTimerRef = useRef<number | null>(null);
  const [voiceOn, setVoiceOn] = useState<boolean>(readVoicePref);
  const [health, setHealth] = useState<TelemetryHealthSnapshot>(() => telemetryHealth.getSnapshot());
  const [events, setEvents] = useState<StreamEvent[]>([]);
  const [historyTick, setHistoryTick] = useState(0);
  const historyRef = useRef<HistorySample[]>(
    Array.from({ length: HISTORY_LEN }, () => ({ sqi: null, pps: null }))
  );

  const [checkState, setCheckState] = useState<'idle' | 'running' | 'done'>('idle');
  const [checkElapsed, setCheckElapsed] = useState(0);
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null);
  const checkSamplesRef = useRef<CheckSample[]>([]);
  const checkGapsRef = useRef(0);
  const checkStateRef = useRef(checkState);
  checkStateRef.current = checkState;

  const hasWebBluetooth = typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  const isPowered = props.isPowered;

  const sqiClamped = Math.max(0, Math.min(100, Math.round(sqi)));
  const sqiHex = sqiClamped >= 80 ? '#10b981' : sqiClamped >= 50 ? '#f59e0b' : '#f43f5e';
  const hasStream = isConnected || isSimulating || isOpticalGateActive;

  // ---- Live inputs kept in a ref so the 1 Hz sampler never restarts ----
  const liveRef = useRef({ sqi: sqiClamped, artifactPct, isConnected, isSimulating, hasStream, pmdPps: 0 });
  liveRef.current = {
    sqi: sqiClamped,
    artifactPct,
    isConnected,
    isSimulating,
    hasStream,
    pmdPps: pmdStats?.packetsPerSec ?? 0
  };

  const pushEvent = useCallback((kind: EventKind, text: string) => {
    setEvents(prev => [{ t: Date.now(), kind, text }, ...prev].slice(0, MAX_EVENTS));
  }, []);

  // ---- Health bus subscription ----
  useEffect(() => {
    const prevContact = { current: telemetryHealth.getSnapshot().contact };
    const unsub = telemetryHealth.subscribe(snap => {
      if (prevContact.current === 'good' && snap.contact === 'poor') {
        pushEvent('contact', 'Strap lost skin contact');
      } else if (prevContact.current === 'poor' && snap.contact === 'good') {
        pushEvent('contact', 'Skin contact restored');
      }
      prevContact.current = snap.contact;
    });
    return unsub;
  }, [pushEvent]);

  // ---- Connection transitions ----
  const prevConnectedRef = useRef(isConnected);
  useEffect(() => {
    if (prevConnectedRef.current !== isConnected) {
      pushEvent(isConnected ? 'connect' : 'disconnect', isConnected ? 'BLE strap connected' : 'BLE strap disconnected');
      if (!isConnected) telemetryHealth.reset();
      prevConnectedRef.current = isConnected;
    }
  }, [isConnected, pushEvent]);

  // ---- 1 Hz sampler: history, RR-gap / SQI-drop detection, setup check ----
  const gapOpenRef = useRef(false);
  const sqiLowRef = useRef(false);
  useEffect(() => {
    if (!isPowered) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      const live = liveRef.current;
      const snap = telemetryHealth.getSnapshot(now);
      setHealth(snap);

      // RR gap detection (real BLE only)
      if (live.isConnected && snap.lastRrAt > 0) {
        const gap = now - snap.lastRrAt;
        if (gap > RR_GAP_MS && !gapOpenRef.current) {
          gapOpenRef.current = true;
          checkGapsRef.current += 1;
          pushEvent('gap', `No R–R beats for over ${Math.round(RR_GAP_MS / 1000)} s`);
        } else if (gap <= RR_GAP_MS && gapOpenRef.current) {
          gapOpenRef.current = false;
        }
      } else {
        gapOpenRef.current = false;
      }

      // SQI drop with hysteresis (50 down, 60 up)
      if (live.hasStream) {
        if (!sqiLowRef.current && live.sqi < 50) {
          sqiLowRef.current = true;
          pushEvent('sqi', `Signal quality dropped to ${live.sqi}%`);
        } else if (sqiLowRef.current && live.sqi >= 60) {
          sqiLowRef.current = false;
        }
      }

      // History
      const pps = live.isConnected ? live.pmdPps + snap.hrmPacketsPerSec : null;
      const hist = historyRef.current;
      hist.shift();
      hist.push({ sqi: live.hasStream ? live.sqi : null, pps });
      setHistoryTick(t => t + 1);

      // Setup check accumulation
      if (checkStateRef.current === 'running') {
        checkSamplesRef.current.push({ sqi: live.sqi, artifact: live.artifactPct, contact: snap.contact });
        setCheckElapsed(prev => prev + 1);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isPowered, pushEvent]);

  const speak = useCallback(
    (text: string) => {
      if (!voiceOn) return;
      sensoryCueEngine.speak(text, { interrupt: true });
    },
    [voiceOn]
  );

  // ---- Finish the setup check ----
  useEffect(() => {
    if (checkState !== 'running' || checkElapsed < CHECK_SECONDS) return;
    const samples = checkSamplesRef.current;
    const n = Math.max(1, samples.length);
    const meanSqi = samples.reduce((a, s) => a + s.sqi, 0) / n;
    const maxArtifact = samples.reduce((a, s) => Math.max(a, s.artifact), 0);
    const contactPoorPct = (samples.filter(s => s.contact === 'poor').length / n) * 100;
    const gaps = checkGapsRef.current;
    const reasons: string[] = [];
    if (meanSqi < 80) reasons.push(`average signal quality ${Math.round(meanSqi)}% (needs 80%+)`);
    if (maxArtifact > 5) reasons.push(`artifacts peaked at ${maxArtifact.toFixed(1)}% (needs 5% or less)`);
    if (gaps > 0) reasons.push(`${gaps} beat gap${gaps > 1 ? 's' : ''} over 2 s`);
    if (contactPoorPct > 10) reasons.push(`poor skin contact ${Math.round(contactPoorPct)}% of the time`);
    const result: CheckResult = { pass: reasons.length === 0, meanSqi, maxArtifact, gaps, contactPoorPct, reasons };
    setCheckResult(result);
    setCheckState('done');
    speak(
      result.pass
        ? `Signal check passed. Average quality ${Math.round(meanSqi)} percent. Data is good enough for HRV.`
        : `Signal check needs attention: ${reasons.join(', ')}.`
    );
  }, [checkState, checkElapsed, speak]);

  const startCheck = () => {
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

  useEffect(
    () => () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    },
    []
  );

  // ---- Derived display values ----
  const sourceLabel = isIntuitive
    ? isConnected
      ? `${pmdStats?.deviceName || 'Chest strap'}${pmdStats?.ecgActive || pmdStats?.accActive ? ' (full detail)' : ''}`
      : isSimulating
      ? `Demo heart · ${PRESET_LABELS[simPreset] || simPreset}`
      : isOpticalGateActive
      ? 'Phone camera'
      : 'Nothing connected yet'
    : isConnected
    ? pmdStats?.ecgActive || pmdStats?.accActive
      ? `${pmdStats?.deviceName || 'Polar H10'} (PMD)`
      : `${pmdStats?.deviceName || 'BLE HRM Strap'}`
    : isSimulating
    ? `ODE Simulator · ${PRESET_LABELS[simPreset] || simPreset}`
    : isOpticalGateActive
    ? 'Optical Camera PPG'
    : 'Standby (No Stream)';

  const pmdBattery = pmdStats?.batteryLevel;
  const batteryVal = isConnected
    ? pmdBattery !== null && pmdBattery !== undefined
      ? `${pmdBattery}`
      : metrics.batteryLevel > 0
      ? `${metrics.batteryLevel}`
      : '--'
    : isSimulating
    ? isIntuitive ? 'Demo' : 'SIM'
    : '--';

  const ecgMeasured = isConnected && pmdStats?.ecgActive ? pmdStats.ecgSampleRate : null;
  const accMeasured = isConnected && pmdStats?.accActive ? pmdStats.accSampleRate : null;
  const ecgRateLabel = ecgMeasured !== null ? `${ecgMeasured}` : isSimulating ? '130' : '0';
  const accRateLabel = accMeasured !== null ? `${accMeasured}` : isSimulating ? '200' : '0';
  const ecgSub = isIntuitive
    ? ecgMeasured !== null ? 'Counted live from the strap' : isSimulating ? 'Demo data' : 'Off'
    : ecgMeasured !== null ? 'Measured · PMD raw ECG' : isSimulating ? 'Nominal · simulated ECG' : 'Inactive';
  const accSub = isIntuitive
    ? accMeasured !== null ? 'Counted live from the strap' : isSimulating ? 'Demo data' : 'Off'
    : accMeasured !== null ? 'Measured · PMD 3-axis ACC' : isSimulating ? 'Nominal · simulated SCG' : 'Inactive';

  const transportPps = isConnected ? (pmdStats?.packetsPerSec ?? 0) + health.hrmPacketsPerSec : null;
  const beatCount = isConnected ? health.beatsLast60s : rrCount;
  const beatSub = isConnected
    ? `${health.beatsLast60s} beats in the last minute${health.rejectedLast60s ? ` · ${health.rejectedLast60s} ${isIntuitive ? 'thrown out' : 'rejected'}` : ''}`
    : isIntuitive
    ? `${rrCount} beats so far`
    : `RR window: ${rrCount}`;

  const contact: ContactStatus = isConnected ? health.contact : 'unknown';
  const contactLabel =
    contact === 'good' ? 'Good' : contact === 'poor' ? 'Poor' : contact === 'unsupported' ? (isIntuitive ? 'Not shown by this sensor' : 'Not reported') : '—';
  const plainText = (t: string) =>
    isIntuitive
      ? t
          .replace('BLE strap', 'Strap')
          .replace('No R–R beats', 'No heartbeats')
          .replace('artifacts peaked at', 'glitches peaked at')
      : t;
  const contactHex = contact === 'good' ? '#10b981' : contact === 'poor' ? '#f43f5e' : '#94a3b8';

  const surfaceClass = isDarkMode ? 'bg-slate-900/55 border-slate-800' : 'bg-slate-50 border-slate-200';
  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const strongText = isDarkMode ? 'text-slate-100' : 'text-slate-900';

  // ---- Lens-aware coaching ----
  const clean = sqiClamped >= 80 && contact !== 'poor';
  const coachingPrefix = clean
    ? isIntuitive
      ? 'Signal Looks Good'
      : 'Clean Acquisition'
    : isIntuitive
    ? 'Adjust the Strap'
    : 'Check Electrode Contact';
  const coachingCue = !hasStream
    ? isIntuitive
      ? 'No sensor is streaming yet. Connect your chest strap or start the simulator.'
      : 'No active acquisition source. Connect a BLE HRM / Polar H10 or enable the ODE simulator.'
    : clean
    ? isIntuitive
      ? `Your sensor is reading cleanly (${sqiClamped}% quality), so every other instrument is getting trustworthy heartbeats.`
      : isFrontier
      ? `SQI ${sqiClamped}% with ${artifactPct.toFixed(1)}% artifact rejection preserves beat-to-beat phase micro-structure for nonlinear and pre-stimulus analyses.`
      : `Stream integrity ${sqiClamped}% (${artifactPct.toFixed(1)}% filtered), providing clean R–R and SCG inputs for downstream labs.`
    : isIntuitive
    ? `The reading is a bit noisy (${sqiClamped}%). Wet the strap pads, tighten it just below the chest, and sit still for a moment.`
    : contact === 'poor'
    ? 'Strap reports poor skin contact (0x2A37 contact bit). Moisten electrodes and re-seat the strap at the sternum.'
    : `SQI dipped to ${sqiClamped}%; moisten the strap electrodes and check snug sternum placement to suppress motion artifacts.`;

  // ---- Actions ----
  const toggleVoice = () => {
    setVoiceOn(v => {
      const next = !v;
      writeVoicePref(next);
      if (!next) sensoryCueEngine.cancelSpeech();
      return next;
    });
  };

  const handleSpeakCheck = () => {
    const hrSpeech = bpm > 0 ? `Heart rate ${Math.round(bpm)} beats per minute.` : 'Waiting for heartbeats.';
    const contactSpeech = contact === 'poor' ? ' Strap contact is poor.' : '';
    speak(`Signal quality ${sqiClamped} percent, artifacts ${artifactPct.toFixed(1)} percent.${contactSpeech} ${hrSpeech}`);
  };

  const handleCopyJson = async () => {
    const payload = {
      timestamp: new Date().toISOString(),
      source: sourceLabel,
      bpm: Math.round(bpm),
      sqiPct: sqiClamped,
      artifactPct: Number(artifactPct.toFixed(2)),
      contact,
      ecgHz: Number(ecgRateLabel),
      ecgHzMeasured: ecgMeasured !== null,
      accHz: Number(accRateLabel),
      accHzMeasured: accMeasured !== null,
      transportPktPerSec: transportPps,
      beatsLast60s: isConnected ? health.beatsLast60s : null,
      rejectedRrLast60s: isConnected ? health.rejectedLast60s : null,
      rrWindow: rrCount,
      battery: batteryVal,
      lastSetupCheck: checkResult,
      events: events.map(e => ({ time: new Date(e.t).toISOString(), kind: e.kind, text: e.text }))
    };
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

  // ---- Health strip canvas (redrawn on demand once per second) ----
  const drawHistory = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      const hist = historyRef.current;
      const padL = 4;
      const padR = 4;
      const padT = 6;
      const padB = 6;
      const w = width - padL - padR;
      const h = height - padT - padB;
      const xAt = (i: number) => padL + (i / (HISTORY_LEN - 1)) * w;

      const grid = isDarkMode ? 'rgba(148,163,184,0.14)' : 'rgba(100,116,139,0.18)';
      const gapFill = isDarkMode ? 'rgba(244,63,94,0.10)' : 'rgba(244,63,94,0.08)';

      // 80% SQI threshold
      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      const y80 = padT + h * (1 - 0.8);
      ctx.beginPath();
      ctx.moveTo(padL, y80);
      ctx.lineTo(padL + w, y80);
      ctx.stroke();
      ctx.setLineDash([]);

      // Shade seconds where the strap was connected but delivered zero packets
      ctx.fillStyle = gapFill;
      const colW = w / (HISTORY_LEN - 1);
      for (let i = 0; i < HISTORY_LEN; i++) {
        if (hist[i].pps === 0) ctx.fillRect(xAt(i) - colW / 2, padT, colW, h);
      }

      const drawLine = (get: (s: HistorySample) => number | null, max: number, color: string) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.lineJoin = 'round';
        let open = false;
        ctx.beginPath();
        for (let i = 0; i < HISTORY_LEN; i++) {
          const v = get(hist[i]);
          if (v === null) {
            open = false;
            continue;
          }
          const y = padT + h * (1 - Math.max(0, Math.min(1, v / max)));
          if (!open) {
            ctx.moveTo(xAt(i), y);
            open = true;
          } else {
            ctx.lineTo(xAt(i), y);
          }
        }
        ctx.stroke();
      };

      const ppsMax = Math.max(4, ...hist.map(s => s.pps ?? 0)) * 1.15;
      drawLine(s => s.pps, ppsMax, isDarkMode ? 'rgba(167,139,250,0.85)' : 'rgba(109,40,217,0.8)');
      drawLine(s => s.sqi, 100, isDarkMode ? 'rgba(52,211,153,0.95)' : 'rgba(5,150,105,0.95)');
    },
    [isDarkMode]
  );

  const checkPct = Math.min(100, (checkElapsed / CHECK_SECONDS) * 100);

  return (
    <ModuleWrapper
      title={{ intuitive: 'Sensor Check', empirical: 'Hardware & Stream Telemetry' }}
      subtitle={isIntuitive ? 'Is my sensor working well?' : 'Polar H10 BLE GATT / PMD Monitor'}
      icon={<Bluetooth size={16} />}
      isDarkMode={isDarkMode}
      headerContent={
        <HeaderStatusReadout
          label={isIntuitive ? 'Quality' : 'SQI'}
          value={hasStream ? sqiClamped : '--'}
          unit={hasStream ? '%' : undefined}
          accentColor={hasStream ? sqiHex : undefined}
        />
      }
      coachingPrefix={coachingPrefix}
      coachingAccentColor={sqiHex}
      coachingCue={coachingCue}
      {...props}
    >
      <div className="flex flex-col gap-3.5">
        {/* Action strip */}
        <ModuleActionStrip
          left={
            <>
              <ActionToggleButton
                active={voiceOn}
                onClick={toggleVoice}
                icon={voiceOn ? <Volume2 size={12} /> : <VolumeX size={12} />}
                label={voiceOn ? (isIntuitive ? 'Talking on' : 'Voice On') : isIntuitive ? 'Talking off' : 'Voice Off'}
                accent="amber"
                isDarkMode={isDarkMode}
                title={isIntuitive ? 'Turn spoken updates on or off (off by default)' : "1-click mute for this module's spoken signal summaries (off by default)"}
              />
              <ActionToggleButton
                active={false}
                onClick={handleSpeakCheck}
                disabled={!voiceOn}
                icon={<Volume2 size={12} />}
                label={isIntuitive ? 'Tell me how it looks' : 'Speak Signal Check'}
                accent="amber"
                isDarkMode={isDarkMode}
                title={
                  voiceOn
                    ? isIntuitive ? 'Say the signal quality and heart rate out loud, so you can set up with eyes closed' : 'Speak signal quality and heart rate for eyes-closed setup'
                    : isIntuitive ? 'Turn talking on first' : 'Turn Voice on to use spoken checks'
                }
              />
            </>
          }
          right={
            <ActionToggleButton
              active={copyState === 'copied'}
              onClick={handleCopyJson}
              icon={copyState === 'copied' ? <Check size={12} /> : copyState === 'failed' ? <AlertTriangle size={12} /> : <Copy size={12} />}
              label={
                copyState === 'copied'
                  ? isIntuitive ? 'Copied' : 'Copied JSON'
                  : copyState === 'failed'
                  ? isIntuitive ? 'Could not copy' : 'Copy Failed'
                  : isIntuitive ? 'Copy sensor report' : 'Copy Telemetry'
              }
              accent={copyState === 'failed' ? 'rose' : 'emerald'}
              isDarkMode={isDarkMode}
              title={isIntuitive ? 'Copy a report of the sensor, the last check and any hiccups (handy for support)' : 'Copy current telemetry, last setup check and event log as JSON'}
            />
          }
        />

        {/* Acquisition source */}
        <div className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${surfaceClass}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <Cpu
              size={15}
              className={
                isConnected
                  ? isDarkMode ? 'text-cyan-400' : 'text-cyan-700'
                  : isSimulating
                  ? isDarkMode ? 'text-violet-400' : 'text-violet-700'
                  : isDarkMode ? 'text-slate-500' : 'text-slate-400'
              }
            />
            <div className="min-w-0">
              <div className={`text-[10px] font-semibold uppercase tracking-wider ${mutedText}`}>
                {isIntuitive ? 'Where the data comes from' : 'Acquisition Pipeline'}
              </div>
              <div className={`text-xs font-bold truncate ${strongText}`}>{sourceLabel}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums">
            <span className="flex items-center gap-1" title={isIntuitive ? 'Whether the strap says it is touching your skin' : 'Skin-contact bit from the Heart Rate Measurement characteristic'}>
              <Hand size={12} style={{ color: contactHex }} />
              <span className={mutedText}>{isIntuitive ? 'Skin contact:' : 'Contact:'}</span>
              <strong style={{ color: contactHex }}>{contactLabel}</strong>
            </span>
            <span className={mutedText}>
              {isIntuitive ? 'Bluetooth in this browser:' : 'WebBLE:'}{' '}
              <strong
                className={
                  hasWebBluetooth
                    ? isDarkMode ? 'text-emerald-400' : 'text-emerald-700'
                    : isDarkMode ? 'text-amber-400' : 'text-amber-700'
                }
              >
                {hasWebBluetooth ? (isIntuitive ? 'yes' : 'READY') : isIntuitive ? 'no' : 'UNAVAILABLE'}
              </strong>
            </span>
            {isOpticalGateActive && (
              <span className={`flex items-center gap-1 ${isDarkMode ? 'text-rose-400' : 'text-rose-700'}`}>
                <Camera size={12} /> {isIntuitive ? 'Camera on' : 'PPG ON'}
              </span>
            )}
          </div>
        </div>

        {/* Metric grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <MetricReadout
            label={isIntuitive ? 'Strap Battery' : 'BLE Battery'}
            value={batteryVal}
            unit={batteryVal !== '--' && batteryVal !== 'SIM' && batteryVal !== 'Demo' ? '%' : undefined}
            sublabel={
              isIntuitive
                ? isConnected ? 'from the strap' : isSimulating ? 'demo, no strap' : 'Waiting for the strap'
                : isConnected ? 'GATT Battery Service' : isSimulating ? 'Synthetic stream' : 'Awaiting strap'
            }
            accentColor="#34d399"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Heart Signal Rate' : 'ECG Stream Rate'}
            value={ecgRateLabel}
            unit={isIntuitive ? 'per sec' : 'Hz'}
            sublabel={ecgSub}
            tooltip={
              isIntuitive
                ? 'How many heart signal readings arrive each second. More means more detail.'
                : "Raw ECG samples per second. 'Measured' means counted from live PMD frames; 'Nominal' is the simulator's design rate."
            }
            accentColor="#22d3ee"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Motion Signal Rate' : 'ACC Stream Rate'}
            value={accRateLabel}
            unit={isIntuitive ? 'per sec' : 'Hz'}
            sublabel={accSub}
            accentColor="#38bdf8"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Signal Quality' : 'SQI'}
            value={hasStream ? `${sqiClamped}` : '--'}
            unit={hasStream ? '%' : undefined}
            sublabel={isIntuitive ? `Glitches: ${artifactPct.toFixed(1)}%` : `Artifacts: ${artifactPct.toFixed(1)}%`}
            accentColor={sqiHex}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Data Packets' : 'Transport Throughput'}
            value={transportPps !== null ? `${transportPps}` : '—'}
            unit={transportPps !== null ? (isIntuitive ? 'per sec' : 'pkt/s') : undefined}
            sublabel={
              isIntuitive
                ? transportPps !== null ? 'bundles of data from the strap' : 'No strap connected'
                : transportPps !== null ? 'PMD + HRM notifications' : 'No BLE transport'
            }
            accentColor="#a78bfa"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Heartbeats Received' : 'R–R Beats'}
            value={`${beatCount}`}
            sublabel={beatSub}
            accentColor="#fb7185"
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Kamath Beat Sanitization & Pagani Timing Fidelity */}
        {sanitizerReport && (
          <div className={`p-3 rounded-xl border flex flex-col gap-2 ${surfaceClass}`}>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className={`text-[11px] font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                {isIntuitive ? 'Automatic Beat Cleaning & Timing' : 'Kamath Type A/B Sanitization & Pagani Timing Fidelity'}
              </span>
              <span
                className={`text-[10px] font-mono tabular-nums ${
                  sanitizerReport.epochRejected
                    ? isDarkMode ? 'text-rose-400' : 'text-rose-700'
                    : isDarkMode ? 'text-emerald-400' : 'text-emerald-700'
                }`}
              >
                {sanitizerReport.epochRejected
                  ? `5m Epoch Rejected (${sanitizerReport.validEpochPct.toFixed(1)}% < 80%)`
                  : `5m Epoch Valid (${sanitizerReport.validEpochPct.toFixed(1)}%)`}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
              <div className={mutedText}>
                Type A/B:{' '}
                <strong className={strongText}>
                  {sanitizerReport.typeACount}A / {sanitizerReport.typeBCount}B
                </strong>
              </div>
              <div className={mutedText}>
                Spline ≤4:{' '}
                <strong className={strongText}>
                  {sanitizerReport.splineRepairedCount}
                </strong>
                {sanitizerReport.maxConsecutiveEctopic > 4 && (
                  <span className="text-amber-400"> (run {sanitizerReport.maxConsecutiveEctopic})</span>
                )}
              </div>
              <div className={mutedText}>
                Pagani Fit:{' '}
                <strong className={sanitizerReport.parabolicFitActive ? 'text-cyan-400' : strongText}>
                  {sanitizerReport.parabolicFitActive ? 'SUB-MS ON' : 'NATIVE'}
                </strong>
              </div>
              <div className={mutedText}>
                PVC Tap:{' '}
                <strong className={sanitizerReport.pvcCount > 0 ? 'text-amber-400' : strongText}>
                  {sanitizerReport.pvcCount}
                </strong>
                {sanitizerReport.pvcCount > 0 && (
                  <span> · TO {sanitizerReport.turbulenceOnset.toFixed(1)}%</span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Stream health strip */}
        <div className={`p-3 rounded-xl border flex flex-col gap-2 ${surfaceClass}`}>
          <div className="flex items-center justify-between text-[11px] gap-2 flex-wrap">
            <span className={`flex items-center gap-1.5 font-semibold ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
              <ShieldCheck size={13} className={isDarkMode ? 'text-emerald-400' : 'text-emerald-600'} />
              {isIntuitive ? 'Last minute of signal' : 'Stream Health · 60 s'}
            </span>
            <span className={`flex items-center gap-3 font-mono text-[10px] ${mutedText}`}>
              <span className="flex items-center gap-1">
                <span className="inline-block w-3 h-0.5 rounded" style={{ background: isDarkMode ? '#34d399' : '#059669' }} />
                {isIntuitive ? 'Quality' : 'SQI %'}
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block w-3 h-0.5 rounded" style={{ background: isDarkMode ? '#a78bfa' : '#6d28d9' }} />
                {isIntuitive ? 'data rate' : 'pkt/s'}
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block w-3 border-t border-dashed" style={{ borderColor: isDarkMode ? '#64748b' : '#94a3b8' }} />
                {isIntuitive ? 'good line' : '80%'}
              </span>
            </span>
          </div>
          <div className="w-full h-16">
            <CanvasStage
              onDraw={drawHistory}
              mode="ondemand"
              redrawKey={`${historyTick}-${isDarkMode}`}
              isMinimized={props.isMinimized}
              isPowered={props.isPowered}
              ariaLabel={isIntuitive ? 'Signal quality over the last minute' : 'Signal quality and packet rate over the last 60 seconds'}
            />
          </div>

          {/* Event log */}
          <div className="flex flex-col gap-1">
            {events.length === 0 ? (
              <div className={`text-[10px] ${mutedText}`}>
                {isIntuitive ? 'No hiccups so far.' : 'No dropouts, contact losses or R–R gaps logged this session.'}
              </div>
            ) : (
              events.map(e => (
                <div key={`${e.t}-${e.kind}-${e.text}`} className="flex items-center gap-2 text-[10px] font-mono tabular-nums">
                  <span className={mutedText}>{fmtClock(e.t)}</span>
                  <span
                    className={
                      e.kind === 'connect' || (e.kind === 'contact' && e.text.includes('restored'))
                        ? isDarkMode ? 'text-emerald-400' : 'text-emerald-700'
                        : isDarkMode ? 'text-amber-300' : 'text-amber-700'
                    }
                  >
                    {plainText(e.text)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Setup check */}
        <div className={`p-3 rounded-xl border flex flex-col gap-2 ${surfaceClass}`}>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className={`flex items-center gap-1.5 text-[11px] font-semibold ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
              <ClipboardCheck size={13} className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'} />
              {isIntuitive ? 'Is my signal good enough?' : '30 s HRV-Grade Signal Check'}
            </span>
            {checkState === 'running' ? (
              <ActionToggleButton onClick={cancelCheck} label="Cancel" accent="rose" isDarkMode={isDarkMode} />
            ) : (
              <ActionToggleButton
                onClick={startCheck}
                disabled={!hasStream}
                label={checkState === 'done' ? (isIntuitive ? 'Check again' : 'Run Again') : isIntuitive ? 'Check now' : 'Start Check'}
                accent="cyan"
                isDarkMode={isDarkMode}
                title={
                  hasStream
                    ? isIntuitive ? 'Sit still for 30 seconds while we check the signal' : 'Sit still for 30 s while signal quality is assessed'
                    : isIntuitive ? 'Connect a sensor first' : 'Start a stream first'
                }
              />
            )}
          </div>

          {checkState === 'running' && (
            <>
              <div className={`text-[10px] ${mutedText}`}>
                {isIntuitive ? 'Sit still and breathe normally…' : 'Sampling SQI, artifact %, contact and R–R continuity…'}{' '}
                <span className="font-mono tabular-nums">
                  {checkElapsed} / {CHECK_SECONDS} s
                </span>
              </div>
              <div className={`w-full h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
                <div
                  className={`h-full transition-[width] duration-1000 ease-linear ${isDarkMode ? 'bg-cyan-400/80' : 'bg-cyan-600/80'}`}
                  style={{ width: `${checkPct}%` }}
                />
              </div>
            </>
          )}

          {checkState === 'done' && checkResult && (
            <div className="flex flex-col gap-1">
              <div
                className="text-xs font-bold"
                style={{ color: checkResult.pass ? '#10b981' : '#f59e0b' }}
              >
                {checkResult.pass
                  ? isIntuitive
                    ? 'Pass: your data is good enough for HRV.'
                    : 'PASS · HRV-grade acquisition'
                  : isIntuitive
                  ? 'Not quite: fix the items below and try again.'
                  : 'REVIEW · below HRV-grade thresholds'}
              </div>
              <div className={`text-[10px] font-mono tabular-nums ${mutedText}`}>
                {isIntuitive
                  ? `Quality ${Math.round(checkResult.meanSqi)}% · worst glitches ${checkResult.maxArtifact.toFixed(1)}% · missed beats ${checkResult.gaps} · loose strap ${Math.round(checkResult.contactPoorPct)}% of the time`
                  : `Mean SQI ${Math.round(checkResult.meanSqi)}% · peak artifacts ${checkResult.maxArtifact.toFixed(1)}% · gaps ${checkResult.gaps} · poor contact ${Math.round(checkResult.contactPoorPct)}%`}
              </div>
              {!checkResult.pass && (
                <ul className={`text-[10px] list-disc pl-4 ${isDarkMode ? 'text-amber-200/90' : 'text-amber-800'}`}>
                  {checkResult.reasons.map(r => (
                    <li key={r}>{plainText(r)}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {checkState === 'idle' && (
            <div className={`text-[10px] ${mutedText}`}>
              {isIntuitive
                ? 'To pass: quality at least 80%, almost no glitches, no missed heartbeats, and the strap touching your skin.'
                : 'Pass needs mean SQI ≥ 80%, artifacts ≤ 5%, no R–R gaps over 2 s, and good contact.'}
            </div>
          )}

          <div className={`flex items-center justify-between gap-2 text-[10px] pt-1 ${mutedText}`}>
            <span className="flex items-center gap-1">
              <Battery size={11} className="shrink-0" />
              {isIntuitive
                ? 'A Polar H10 strap sends battery, heart rate, heart signal and chest motion over Bluetooth.'
                : 'Polar H10 exposes Battery, HRM, ECG & ACC via Web Bluetooth.'}
            </span>
            <span className="flex items-center gap-1 shrink-0 font-mono">
              <Activity size={11} />
              {isIntuitive ? 'high-detail heart signal' : '24-bit µV ECG frames'}
            </span>
          </div>
        </div>

        <DualLensPanel
          isDarkMode={isDarkMode}
          laymanTitle="Is the sensor hearing your heart clearly?"
          laymanBody="This panel checks the chest strap itself: battery, whether it's touching your skin, how much data is arriving, and how clean each heartbeat looks. If quality is low, every other instrument gets noisier numbers."
          laymanTakeaway="Wet the strap pads, wear it snug just below the chest, sit still, and run the 30-second check before a session."
          classicalTitle="Authentic BLE GATT & PMD Transport"
          classicalBody="Monitors Web Bluetooth GATT streams: Heart Rate Measurement (0x2A37, including skin-contact flag bits 1–2), Battery Service (0x180F), and Polar Measurement Data (PMD) notifications for raw ECG (24-bit µV samples, ~130 Hz) and 3-axis accelerometer frames. Sample rates are counted from live frames; R–R gaps over 2 s and contact changes are logged."
          classicalFormula="SQI = 100 · (1 − N_artifact / N_total)"
          frontierTitle="Hardware-Grounded Bio-Field Fidelity"
          frontierBody="High-resolution raw ECG and triaxial SCG capture preserve subtle beat-to-beat phase micro-structure required for HVMB torsion estimates, DFA α₁ criticality, and pre-stimulus anticipation trials. Transport continuity matters: a single dropped beat biases RMSSD and fractal scaling."
          frontierCitation="Bluetooth SIG Heart Rate Profile · Polar H10 BLE PMD Specification"
        />
      </div>
    </ModuleWrapper>
  );
};
