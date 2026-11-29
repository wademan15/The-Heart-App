import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Compass, RotateCcw, Wind, Volume2, VolumeX, Crosshair } from 'lucide-react';
import {
  ACTIVE_STATES,
  AutonomicState,
  AutonomicThresholds,
  PersonalBaseline,
  classifyAutonomic,
  expectedRmssdForAge,
  personalThresholds,
  populationThresholds
} from '../../hooks/usePolyvagalLogic';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout, ScienceLens } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { moduleAudioEngine } from '../../services/moduleAudioEngine';

interface AutonomicCompassModuleProps {
  id: string;
  index: number;
  bpm: number;
  rmssd: number;
  userAge?: number;
  onJumpToModule?: (id: string) => void;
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

type ActiveState = Exclude<AutonomicState, 'CALIBRATING'>;
type ThresholdMode = 'POPULATION' | 'PERSONAL';

const BASELINE_KEY = 'heart.polyvagal.baseline.v1';
const MODE_KEY = 'heart.polyvagal.thresholdMode.v1';
/** Seconds a new zone must hold before the named state changes (prevents label flicker). */
const DWELL_SECONDS = 8;
/** EMA time constant for the plotted point, seconds. */
const SMOOTH_TAU = 6;
const CAPTURE_SECONDS = 60;
const SIGNAL_LOSS_SECONDS = 5;

const STATE_COLOR: Record<AutonomicState, string> = {
  VENTRAL: '#2dd4bf',
  PLAY: '#38bdf8',
  SYMPATHETIC: '#fbbf24',
  DORSAL: '#f43f5e',
  CALIBRATING: '#94a3b8'
};

const STATE_TEXT: Record<ScienceLens, Record<AutonomicState, { label: string; description: string; cue: string }>> = {
  INTUITIVE: {
    VENTRAL: {
      label: 'Calm & Connected',
      description: 'Steady, unhurried heart with plenty of flexibility in reserve.',
      cue: 'You are in the safe zone. Keep the breath soft and easy.'
    },
    PLAY: {
      label: 'Energized & Steady',
      description: 'Heart is up, but your calming brake is still working. Good, safe energy.',
      cue: 'Nice balance of energy and calm. Enjoy it, and let it settle when you are done.'
    },
    SYMPATHETIC: {
      label: 'Revved Up',
      description: 'Heart is racing and the calming brake has eased off. Stress or effort mode.',
      cue: 'Try longer, slower out-breaths (about twice as long as the in-breath).'
    },
    DORSAL: {
      label: 'Low Battery',
      description: 'Heart is slow but also stiff. Tired, flat, or switched off.',
      cue: 'Gently wake up: stand, stretch, or try an even 4-in, 4-out breath.'
    },
    CALIBRATING: {
      label: 'Waiting for Signal',
      description: 'Connect a heart sensor to see where you are.',
      cue: 'Waiting for heart rate and HRV.'
    }
  },
  CLASSICAL: {
    VENTRAL: {
      label: 'Ventral Vagal',
      description: 'Low HR with preserved RMSSD: dominant cardiac vagal tone.',
      cue: 'Ventral regime held. Resonant (~6/min) breathing maintains vagal tone.'
    },
    PLAY: {
      label: 'Co-activation (Play)',
      description: 'Elevated HR with preserved RMSSD: sympathetic drive with intact vagal brake.',
      cue: 'Co-activated autonomic space. Vagal brake intact despite elevated HR.'
    },
    SYMPATHETIC: {
      label: 'Sympathetic Mobilization',
      description: 'Elevated HR with reduced RMSSD: vagal withdrawal and/or sympathetic activation.',
      cue: 'Vagal withdrawal. Extended exhalation (e.g. 4 s in / 8 s out) re-engages the brake.'
    },
    DORSAL: {
      label: 'Dorsal Conservation',
      description: 'Low HR with reduced RMSSD: low reserve (fatigue, withdrawal, or detraining).',
      cue: 'Low-reserve regime. Light mobilization or paced 4/4 breathing to raise RMSSD.'
    },
    CALIBRATING: {
      label: 'Calibrating',
      description: 'Awaiting HR and RMSSD telemetry.',
      cue: 'Awaiting HR and RMSSD telemetry.'
    }
  },
  FRONTIER: {
    VENTRAL: {
      label: 'Open Field (Safety)',
      description: 'Neuroception of safety: a quiet, receptive somatic baseline.',
      cue: 'Open, low-noise field. A good window for intuitive or contemplative work.'
    },
    PLAY: {
      label: 'Engaged Flow',
      description: 'Mobilized energy held inside a field of safety: play and creative flow.',
      cue: 'Energy and safety together. Ride the flow without tipping into threat.'
    },
    SYMPATHETIC: {
      label: 'Threat Response',
      description: 'Neuroception of danger: the field narrows toward action.',
      cue: 'Signal safety to the body: slow exhales, soft gaze, or humming.'
    },
    DORSAL: {
      label: 'Immobilization',
      description: 'Conservation mode: the field dims to save energy.',
      cue: 'Invite gentle rhythm and movement to bring energy back online.'
    },
    CALIBRATING: {
      label: 'Listening',
      description: 'Awaiting the heart field signal.',
      cue: 'Awaiting heart rate and HRV.'
    }
  }
};

const loadBaseline = (): PersonalBaseline | null => {
  try {
    const raw = localStorage.getItem(BASELINE_KEY);
    if (!raw) return null;
    const b = JSON.parse(raw);
    return b && b.bpm > 0 && b.rmssd > 0 ? (b as PersonalBaseline) : null;
  } catch {
    return null;
  }
};

const saveBaseline = (b: PersonalBaseline | null) => {
  try {
    if (b) localStorage.setItem(BASELINE_KEY, JSON.stringify(b));
    else localStorage.removeItem(BASELINE_KEY);
  } catch {
    /* storage unavailable */
  }
};

const loadMode = (): ThresholdMode => {
  try {
    return localStorage.getItem(MODE_KEY) === 'PERSONAL' ? 'PERSONAL' : 'POPULATION';
  } catch {
    return 'POPULATION';
  }
};

const meanSd = (arr: number[]) => {
  const m = arr.reduce((a, b) => a + b, 0) / arr.length;
  const v = arr.reduce((a, b) => a + (b - m) * (b - m), 0) / Math.max(1, arr.length - 1);
  return { m, sd: Math.sqrt(v) };
};

const fmtDuration = (sec: number) => {
  const s = Math.round(sec);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${String(s % 60).padStart(2, '0')}s`;
};

const emptyTis = (): Record<ActiveState, number> => ({ VENTRAL: 0, PLAY: 0, SYMPATHETIC: 0, DORSAL: 0 });

interface TickSnapshot {
  state: AutonomicState;
  pending: AutonomicState | null;
  pendingSecs: number;
  smoothBpm: number;
  smoothRmssd: number;
  tis: Record<ActiveState, number>;
  recoveries: number[];
  inExcursionSecs: number | null;
  captureProgress: number | null;
}

// Plot scales: X = HR linear 45..135 BPM, Y = RMSSD log 5..150 ms (log keeps low-RMSSD detail readable)
const HR_MIN = 45;
const HR_MAX = 135;
const LN_RV_MIN = Math.log(5);
const LN_RV_MAX = Math.log(150);
const normX = (hr: number) => Math.max(0.02, Math.min(0.98, (hr - HR_MIN) / (HR_MAX - HR_MIN)));
const normY = (rv: number) =>
  Math.max(0.02, Math.min(0.98, 1 - (Math.log(Math.max(1, rv)) - LN_RV_MIN) / (LN_RV_MAX - LN_RV_MIN)));

export const AutonomicCompassModule: React.FC<AutonomicCompassModuleProps> = ({
  id,
  index,
  bpm,
  rmssd,
  userAge = 30,
  onJumpToModule,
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
  const lensText = STATE_TEXT[globalLens] || STATE_TEXT.CLASSICAL;

  const [baseline, setBaseline] = useState<PersonalBaseline | null>(() => loadBaseline());
  const [thresholdMode, setThresholdMode] = useState<ThresholdMode>(() => loadMode());
  const effectiveMode: ThresholdMode = thresholdMode === 'PERSONAL' && baseline ? 'PERSONAL' : 'POPULATION';

  const thresholds: AutonomicThresholds = useMemo(
    () => (effectiveMode === 'PERSONAL' && baseline ? personalThresholds(baseline) : populationThresholds(userAge)),
    [effectiveMode, baseline, userAge]
  );

  useEffect(() => {
    try {
      localStorage.setItem(MODE_KEY, thresholdMode);
    } catch {
      /* ignore */
    }
  }, [thresholdMode]);

  // Module audio (opt-in, off by default) — mirrors the header audio toggle with a visible 1-click control
  const [audioActive, setAudioActive] = useState(() => moduleAudioEngine.getState().activeModuleId === id);
  useEffect(
    () => moduleAudioEngine.subscribe(s => setAudioActive(s.activeModuleId === id && !s.isNativeOverride)),
    [id]
  );
  const toggleAudio = useCallback(() => {
    moduleAudioEngine.toggle(id);
  }, [id]);

  // ---- 1 Hz engine: EMA smoothing, dwell hysteresis, time-in-state, recovery, baseline capture ----
  const inputRef = useRef({ bpm, rmssd });
  inputRef.current = { bpm, rmssd };
  const thresholdsRef = useRef(thresholds);
  thresholdsRef.current = thresholds;

  const engineRef = useRef({
    smoothBpm: 0,
    smoothRmssd: 0,
    state: 'CALIBRATING' as AutonomicState,
    pending: null as AutonomicState | null,
    pendingSecs: 0,
    lostSecs: 0,
    tis: emptyTis(),
    recoveries: [] as number[],
    excursionStart: null as number | null,
    capture: null as { bpm: number[]; rmssd: number[] } | null
  });

  const [snap, setSnap] = useState<TickSnapshot>({
    state: 'CALIBRATING',
    pending: null,
    pendingSecs: 0,
    smoothBpm: 0,
    smoothRmssd: 0,
    tis: emptyTis(),
    recoveries: [],
    inExcursionSecs: null,
    captureProgress: null
  });

  useEffect(() => {
    if (!isPowered) return;
    const alpha = 1 - Math.exp(-1 / SMOOTH_TAU);
    const timer = window.setInterval(() => {
      const e = engineRef.current;
      const { bpm: liveBpm, rmssd: liveRmssd } = inputRef.current;
      const valid = liveBpm > 0 && liveRmssd > 0;
      const now = Date.now();

      if (valid) {
        e.lostSecs = 0;
        if (e.smoothBpm <= 0) {
          e.smoothBpm = liveBpm;
          e.smoothRmssd = liveRmssd;
        } else {
          e.smoothBpm += (liveBpm - e.smoothBpm) * alpha;
          e.smoothRmssd += (liveRmssd - e.smoothRmssd) * alpha;
        }
      } else {
        e.lostSecs += 1;
        if (e.lostSecs >= SIGNAL_LOSS_SECONDS) {
          e.smoothBpm = 0;
          e.smoothRmssd = 0;
          e.state = 'CALIBRATING';
          e.pending = null;
          e.pendingSecs = 0;
        }
      }

      if (e.smoothBpm > 0) {
        const raw = classifyAutonomic(e.smoothBpm, e.smoothRmssd, thresholdsRef.current);
        if (raw === e.state) {
          e.pending = null;
          e.pendingSecs = 0;
        } else {
          if (raw === e.pending) e.pendingSecs += 1;
          else {
            e.pending = raw;
            e.pendingSecs = 1;
          }
          if (e.state === 'CALIBRATING' || e.pendingSecs >= DWELL_SECONDS) {
            const prev = e.state;
            e.state = raw;
            e.pending = null;
            e.pendingSecs = 0;
            if (prev === 'VENTRAL' && raw !== 'VENTRAL') e.excursionStart = now;
            if (raw === 'VENTRAL' && e.excursionStart !== null) {
              e.recoveries = [...e.recoveries.slice(-19), (now - e.excursionStart) / 1000];
              e.excursionStart = null;
            }
          }
        }
        if (e.state !== 'CALIBRATING') e.tis = { ...e.tis, [e.state]: e.tis[e.state as ActiveState] + 1 };
      }

      let captureProgress: number | null = null;
      if (e.capture) {
        if (valid) {
          e.capture.bpm.push(liveBpm);
          e.capture.rmssd.push(liveRmssd);
        }
        captureProgress = e.capture.bpm.length / CAPTURE_SECONDS;
        if (e.capture.bpm.length >= CAPTURE_SECONDS) {
          const hb = meanSd(e.capture.bpm);
          const rv = meanSd(e.capture.rmssd);
          const b: PersonalBaseline = {
            bpm: hb.m,
            bpmSd: hb.sd,
            rmssd: rv.m,
            rmssdSd: rv.sd,
            samples: e.capture.bpm.length,
            capturedAt: now
          };
          e.capture = null;
          captureProgress = null;
          saveBaseline(b);
          setBaseline(b);
          setThresholdMode('PERSONAL');
        }
      }

      setSnap({
        state: e.state,
        pending: e.pending,
        pendingSecs: e.pendingSecs,
        smoothBpm: e.smoothBpm,
        smoothRmssd: e.smoothRmssd,
        tis: e.tis,
        recoveries: e.recoveries,
        inExcursionSecs: e.excursionStart !== null ? (now - e.excursionStart) / 1000 : null,
        captureProgress
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isPowered]);

  const startCapture = () => {
    engineRef.current.capture = { bpm: [], rmssd: [] };
    setSnap(s => ({ ...s, captureProgress: 0 }));
  };
  const cancelCapture = () => {
    engineRef.current.capture = null;
    setSnap(s => ({ ...s, captureProgress: null }));
  };
  const clearBaseline = () => {
    saveBaseline(null);
    setBaseline(null);
    setThresholdMode('POPULATION');
  };
  const resetSession = () => {
    const e = engineRef.current;
    e.tis = emptyTis();
    e.recoveries = [];
    e.excursionStart = null;
    setSnap(s => ({ ...s, tis: emptyTis(), recoveries: [], inExcursionSecs: null }));
  };

  // ---- Canvas ----
  const plain = globalLens === 'INTUITIVE';
  const liveRef = useRef({ snap, thresholds, baseline, isDarkMode, lensText, plain });
  liveRef.current = { snap, thresholds, baseline, isDarkMode, lensText, plain };

  const physicsRef = useRef({ x: 0.35, y: 0.4, init: false, trail: [] as { x: number; y: number }[] });

  const handleDraw = ({ ctx, width, height, dt }: CanvasDrawContext) => {
    const { snap: s, thresholds: t, baseline: base, isDarkMode: dark, lensText: lt, plain: pl } = liveRef.current;

    ctx.clearRect(0, 0, width, height);

    const padL = 38;
    const padR = 14;
    const padT = 14;
    const padB = 28;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    if (plotW <= 0 || plotH <= 0) return;

    const hasSignal = s.smoothBpm > 0;
    const phys = physicsRef.current;
    if (hasSignal) {
      const tx = normX(s.smoothBpm);
      const ty = normY(s.smoothRmssd);
      if (!phys.init) {
        phys.x = tx;
        phys.y = ty;
        phys.init = true;
      }
      // Slow glide (time constant ~1.5 s) on top of the 1 Hz EMA — no jumpy motion
      const a = Math.min(1, dt * 0.7);
      phys.x += (tx - phys.x) * a;
      phys.y += (ty - phys.y) * a;
      const last = phys.trail[phys.trail.length - 1];
      if (!last || Math.hypot(last.x - phys.x, last.y - phys.y) > 0.006) {
        phys.trail.push({ x: phys.x, y: phys.y });
        if (phys.trail.length > 90) phys.trail.shift();
      }
    } else {
      phys.init = false;
    }

    const px = (nx: number) => padL + nx * plotW;
    const py = (ny: number) => padT + ny * plotH;
    const midX = px(normX(t.hrSplit));
    const midY = py(normY(t.rmssdSplit));
    const right = padL + plotW;
    const bottom = padT + plotH;

    const zoneLabel = dark ? 'rgba(203, 213, 225, 0.55)' : 'rgba(51, 65, 85, 0.6)';
    const drawQuad = (x: number, y: number, w: number, h: number, st: AutonomicState, alignRight: boolean, top: boolean) => {
      const active = s.state === st;
      ctx.fillStyle = `${STATE_COLOR[st]}${active ? '1f' : '0f'}`;
      ctx.fillRect(x, y, w, h);
      if (w < 60 || h < 18) return;
      ctx.fillStyle = active ? STATE_COLOR[st] : zoneLabel;
      ctx.font = '10px monospace';
      ctx.textAlign = alignRight ? 'right' : 'left';
      ctx.fillText(lt[st].label.toUpperCase(), alignRight ? x + w - 8 : x + 8, top ? y + 14 : y + h - 8);
    };

    drawQuad(padL, padT, midX - padL, midY - padT, 'VENTRAL', false, true);
    drawQuad(midX, padT, right - midX, midY - padT, 'PLAY', true, true);
    drawQuad(padL, midY, midX - padL, bottom - midY, 'DORSAL', false, false);
    drawQuad(midX, midY, right - midX, bottom - midY, 'SYMPATHETIC', true, false);

    // Frame + dividers
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(15, 23, 42, 0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, padT, plotW, plotH);
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(midX, padT);
    ctx.lineTo(midX, bottom);
    ctx.moveTo(padL, midY);
    ctx.lineTo(right, midY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Axis ticks
    ctx.fillStyle = dark ? '#64748b' : '#64748b';
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    [60, 80, 100, 120].forEach(hr => ctx.fillText(String(hr), px(normX(hr)), bottom + 11));
    ctx.textAlign = 'right';
    [10, 20, 40, 80].forEach(rv => ctx.fillText(String(rv), padL - 4, py(normY(rv)) + 3));

    // Personal "home" ellipse (±1σ)
    if (base) {
      const cx = px(normX(base.bpm));
      const cy = py(normY(base.rmssd));
      const sdHr = Math.max(3, base.bpmSd);
      const sdRvFrac = Math.max(0.1, base.rmssdSd / Math.max(1, base.rmssd));
      const rx = Math.abs(px(normX(base.bpm + sdHr)) - px(normX(base.bpm - sdHr))) / 2;
      const ry =
        Math.abs(py(normY(base.rmssd * Math.exp(sdRvFrac))) - py(normY(base.rmssd * Math.exp(-sdRvFrac)))) / 2;
      ctx.strokeStyle = dark ? 'rgba(226, 232, 240, 0.45)' : 'rgba(15, 23, 42, 0.4)';
      ctx.fillStyle = dark ? 'rgba(226, 232, 240, 0.04)' : 'rgba(15, 23, 42, 0.04)';
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(4, rx), Math.max(4, ry), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = dark ? '#cbd5e1' : '#334155';
      ctx.font = '9px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(pl ? 'YOUR NORMAL' : 'HOME', cx + Math.max(4, rx) + 3, cy + 3);
    }

    const color = STATE_COLOR[s.state];

    // Trail
    for (let i = 1; i < phys.trail.length; i++) {
      const a = phys.trail[i - 1];
      const b = phys.trail[i];
      const fade = i / phys.trail.length;
      ctx.strokeStyle = `${color}${Math.round(fade * 150)
        .toString(16)
        .padStart(2, '0')}`;
      ctx.lineWidth = 1 + fade * 1.4;
      ctx.beginPath();
      ctx.moveTo(px(a.x), py(a.y));
      ctx.lineTo(px(b.x), py(b.y));
      ctx.stroke();
    }

    // Puck
    if (hasSignal) {
      const cx = px(phys.x);
      const cy = py(phys.y);
      ctx.beginPath();
      ctx.arc(cx, cy, 9, 0, Math.PI * 2);
      ctx.fillStyle = `${color}33`;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = dark ? '#ffffff' : '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      ctx.fillStyle = dark ? '#64748b' : '#94a3b8';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(pl ? 'Waiting for your heartbeat…' : 'Waiting for HR + HRV…', padL + plotW / 2, padT + plotH / 2);
    }

    // Axis labels
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(pl ? 'Faster heart →' : 'Heart rate (BPM) →', padL + plotW / 2, height - 4);
    ctx.save();
    ctx.translate(10, padT + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(pl ? 'More calm reserve →' : 'RMSSD (ms, log) →', 0, 0);
    ctx.restore();
    ctx.textAlign = 'left';
  };

  // ---- Derived display values ----
  const st = snap.state;
  const meta = lensText[st];
  const accent = STATE_COLOR[st];
  const tisTotal = ACTIVE_STATES.reduce((a, k) => a + snap.tis[k], 0);
  const ventralPct = tisTotal > 0 ? Math.round((snap.tis.VENTRAL / tisTotal) * 100) : 0;
  const lastRecovery = snap.recoveries.length ? snap.recoveries[snap.recoveries.length - 1] : null;
  const medianRecovery = useMemo(() => {
    if (!snap.recoveries.length) return null;
    const sorted = [...snap.recoveries].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }, [snap.recoveries]);

  const zHr = baseline && baseline.bpmSd > 0 && snap.smoothBpm > 0 ? (snap.smoothBpm - baseline.bpm) / Math.max(1, baseline.bpmSd) : null;
  const zRv =
    baseline && snap.smoothRmssd > 0
      ? (Math.log(snap.smoothRmssd) - Math.log(baseline.rmssd)) / Math.max(0.1, baseline.rmssdSd / baseline.rmssd)
      : null;
  const ageNorm = expectedRmssdForAge(userAge);

  const showBreathNudge = (st === 'SYMPATHETIC' || st === 'DORSAL') && !!onJumpToModule;
  const isIntuitive = globalLens === 'INTUITIVE';

  const btn = `px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors disabled:opacity-40 ${
    isDarkMode
      ? 'bg-slate-900 border-slate-700 text-slate-200 hover:border-teal-500/60'
      : 'bg-slate-100 border-slate-300 text-slate-800 hover:border-teal-500/60'
  }`;
  const segOn = isDarkMode ? 'bg-slate-700 text-white' : 'bg-white text-slate-900 shadow-sm';
  const segOff = isDarkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-800';

  const coachingCue =
    snap.captureProgress !== null
      ? isIntuitive
        ? `Learning your normal… sit still and breathe easy (${Math.round(snap.captureProgress * CAPTURE_SECONDS)} of ${CAPTURE_SECONDS} seconds).`
        : `Capturing your resting baseline… sit still and breathe normally (${Math.round(snap.captureProgress * CAPTURE_SECONDS)}/${CAPTURE_SECONDS}s).`
      : st !== 'CALIBRATING' && snap.inExcursionSecs !== null
        ? `${meta.cue} (${fmtDuration(snap.inExcursionSecs)} away from ${lensText.VENTRAL.label})`
        : meta.cue;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Stress & Calm Compass', empirical: 'Polyvagal Autonomic Compass' }}
      subtitle={isIntuitive ? `Where your body is between calm and stressed · ${meta.label}` : `HR × RMSSD State Space · ${meta.label}`}
      icon={<Compass className="w-4 h-4 text-teal-400" />}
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
      headerContent={<HeaderStatusReadout value={meta.label} accentColor={accent} />}
      coachingPrefix={isIntuitive ? 'Right now' : 'Autonomic State'}
      coachingAccentColor={accent}
      coachingCue={coachingCue}
    >
      <div className="flex flex-col gap-4">
        {/* State summary + controls */}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-sm font-semibold transition-colors duration-700" style={{ color: accent }}>
              {meta.label}
            </div>
            <div className="text-xs text-slate-400 mt-0.5">{meta.description}</div>
            {snap.pending && snap.pending !== st && st !== 'CALIBRATING' && (
              <div className="text-[10px] text-slate-500 mt-1 font-mono">
                {isIntuitive ? 'Heading toward' : 'Drifting toward'} {lensText[snap.pending].label} · {snap.pendingSecs}/{DWELL_SECONDS}s
              </div>
            )}
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={toggleAudio}
              className={btn}
              title={audioActive ? (isIntuitive ? 'Turn the sound off' : 'Mute this module’s sound') : isIntuitive ? 'Turn the sound on (off by default)' : 'Play this module’s sound (off by default)'}
              aria-pressed={audioActive}
            >
              <span className="inline-flex items-center gap-1">
                {audioActive ? <Volume2 size={12} /> : <VolumeX size={12} />}
                {audioActive ? 'Sound on' : 'Sound off'}
              </span>
            </button>
            {snap.captureProgress !== null ? (
              <button type="button" onClick={cancelCapture} className={btn}>
                {isIntuitive ? 'Cancel' : 'Cancel capture'}
              </button>
            ) : (
              <button
                type="button"
                disabled={!isPowered || bpm <= 0 || rmssd <= 0}
                onClick={startCapture}
                className={btn}
                title={isIntuitive ? 'Sit still for a minute so the compass learns your normal' : 'Average 60 s of resting HR and RMSSD to build your personal map'}
              >
                <span className="inline-flex items-center gap-1">
                  <Crosshair size={12} />
                  {baseline ? (isIntuitive ? 'Relearn my normal' : 'Recapture baseline') : isIntuitive ? 'Learn my normal (1 min)' : 'Capture baseline (60s)'}
                </span>
              </button>
            )}
            {baseline && (
              <button
                type="button"
                onClick={clearBaseline}
                className={`p-1.5 rounded-lg border ${isDarkMode ? 'border-slate-700 text-slate-400 hover:text-white' : 'border-slate-300 text-slate-500 hover:text-slate-900'}`}
                title={isIntuitive ? 'Forget my saved normal' : 'Clear saved baseline'}
              >
                <RotateCcw size={12} />
              </button>
            )}
          </div>
        </div>

        {snap.captureProgress !== null && (
          <div className={`h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div
              className="h-full bg-teal-400/80 transition-[width] duration-1000 ease-linear"
              style={{ width: `${Math.round(snap.captureProgress * 100)}%` }}
            />
          </div>
        )}

        {/* Threshold mode */}
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-slate-500">{isIntuitive ? 'Compare me to' : 'Thresholds'}</span>
          <div className={`inline-flex rounded-lg p-0.5 ${isDarkMode ? 'bg-slate-900 border border-slate-800' : 'bg-slate-100 border border-slate-200'}`}>
            <button
              type="button"
              onClick={() => setThresholdMode('POPULATION')}
              className={`px-2 py-0.5 rounded-md ${effectiveMode === 'POPULATION' ? segOn : segOff}`}
            >
              {isIntuitive ? `People my age (${userAge})` : `Age norm (${userAge}y)`}
            </button>
            <button
              type="button"
              disabled={!baseline}
              onClick={() => setThresholdMode('PERSONAL')}
              className={`px-2 py-0.5 rounded-md disabled:opacity-40 ${effectiveMode === 'PERSONAL' ? segOn : segOff}`}
              title={baseline ? undefined : isIntuitive ? 'Do “Learn my normal” first' : 'Capture a baseline first'}
            >
              {isIntuitive ? 'My own normal' : 'Personal baseline'}
            </button>
          </div>
          <span className="text-slate-500 font-mono">
            {isIntuitive
              ? `fast above ${Math.round(thresholds.hrSplit)} beats/min · calm reserve above ${Math.round(thresholds.rmssdSplit)} ms`
              : `HR ≥ ${Math.round(thresholds.hrSplit)} · RMSSD ≥ ${Math.round(thresholds.rmssdSplit)} ms`}
          </span>
        </div>

        {/* Compass */}
        <div
          className={`w-full h-64 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={30}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={isIntuitive ? `Stress and calm compass. Right now: ${meta.label}.` : `Polyvagal compass: heart rate versus RMSSD. Current state ${meta.label}.`}
          />
        </div>

        {/* Time in state (updates once per second, slow width transitions) */}
        <div>
          <div className="flex items-center justify-between text-[11px] mb-1">
            <span className="text-slate-500">
              {isIntuitive ? 'Time spent in each zone this session' : 'Session time-in-state'}
              {tisTotal > 0 && <span className="font-mono"> · {fmtDuration(tisTotal)}</span>}
            </span>
            {tisTotal > 0 && (
              <button type="button" onClick={resetSession} className="text-slate-500 hover:text-slate-300 underline-offset-2 hover:underline">
                Reset
              </button>
            )}
          </div>
          <div className={`flex h-2.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            {tisTotal > 0 &&
              ACTIVE_STATES.map(k => (
                <div
                  key={k}
                  className="h-full transition-[width] duration-1000 ease-linear"
                  style={{ width: `${(snap.tis[k] / tisTotal) * 100}%`, backgroundColor: STATE_COLOR[k], opacity: 0.75 }}
                  title={`${lensText[k].label}: ${fmtDuration(snap.tis[k])}`}
                />
              ))}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5 text-[10px] text-slate-500">
            {ACTIVE_STATES.map(k => (
              <span key={k} className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm" style={{ backgroundColor: STATE_COLOR[k] }} />
                {lensText[k].label}
                {tisTotal > 0 && <span className="font-mono">{Math.round((snap.tis[k] / tisTotal) * 100)}%</span>}
              </span>
            ))}
          </div>
        </div>

        {showBreathNudge && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
              isDarkMode ? 'border-slate-800 bg-slate-900/60 text-slate-300' : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            <span>
              {st === 'SYMPATHETIC'
                ? isIntuitive
                  ? 'Want help slowing down? A guided slow-exhale breath works well here.'
                  : 'Vagal withdrawal detected. A paced extended-exhale protocol can restore the brake.'
                : isIntuitive
                  ? 'Feeling flat? An even, rhythmic breath can gently bring energy back.'
                  : 'Low-reserve regime. Rhythmic 4/4 or resonant pacing can raise RMSSD.'}
            </span>
            <button type="button" onClick={() => onJumpToModule?.('pacer')} className={btn}>
              <span className="inline-flex items-center gap-1">
                <Wind size={12} /> Open Breath Studio
              </span>
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
          <MetricReadout
            label={isIntuitive ? 'Heart rate' : 'HR (smoothed)'}
            value={snap.smoothBpm > 0 ? Math.round(snap.smoothBpm) : '--'}
            unit={isIntuitive ? 'beats/min' : 'BPM'}
            sublabel={
              globalLens === 'CLASSICAL' && zHr !== null
                ? `z ${zHr >= 0 ? '+' : ''}${zHr.toFixed(1)} vs base`
                : isIntuitive
                  ? `this second ${bpm > 0 ? Math.round(bpm) : '--'}`
                  : `live ${bpm > 0 ? Math.round(bpm) : '--'}`
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Calm reserve (HRV)' : 'RMSSD (smoothed)'}
            value={snap.smoothRmssd > 0 ? snap.smoothRmssd.toFixed(0) : '--'}
            unit="ms"
            sublabel={
              globalLens === 'CLASSICAL' && zRv !== null
                ? `z ${zRv >= 0 ? '+' : ''}${zRv.toFixed(1)} (ln) vs base`
                : isIntuitive
                  ? `typical for your age ≈ ${Math.round(ageNorm)} ms`
                  : `age median ≈ ${Math.round(ageNorm)} ms`
            }
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Time calm' : 'Ventral share'}
            value={tisTotal > 0 ? ventralPct : '--'}
            unit="%"
            sublabel={isIntuitive ? 'this session' : 'time-in-state'}
            accentColor={STATE_COLOR.VENTRAL}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Bounce-back time' : 'Ventral recovery'}
            value={lastRecovery !== null ? fmtDuration(lastRecovery) : '--'}
            sublabel={
              medianRecovery !== null
                ? isIntuitive
                  ? `usually ${fmtDuration(medianRecovery)} · ${snap.recoveries.length} times`
                  : `median ${fmtDuration(medianRecovery)} · n=${snap.recoveries.length}`
                : isIntuitive
                  ? 'time to return to calm'
                  : 'excursion → ventral'
            }
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Autonomic Space (Berntson & Porges)"
          classicalBody={`Heart rate (X) reflects net sympathetic drive plus vagal withdrawal; RMSSD (Y, log scale) indexes cardiac vagal tone. The plot is split into four regimes by one shared threshold pair, used for both the drawn zones and the named state. Inputs are smoothed with a ${SMOOTH_TAU}s EMA, and a state only changes after ${DWELL_SECONDS}s in a new zone. Age-norm thresholds use 0.75× the Umetani (1998) age median RMSSD and HR 80 BPM; personal thresholds use your 60s baseline (HR + max(10, 1.5σ), RMSSD − max(30%, 1σ)).`}
          classicalFormula="State = f(HR ≥ θ_HR, RMSSD ≥ θ_RMSSD)   |   z_RMSSD = (ln RMSSD − ln base) / CV"
          frontierTitle="Neuroception & Field Readiness"
          frontierBody="Ventral vagal dominance holds an open, low-noise somatic baseline in which heart-brain afferent signalling supports intuitive perception and fast emotional recovery. The bounce-back time is a working proxy for regulatory flexibility: how quickly the system finds safety again after a threat response."
          frontierCitation="Porges (2011) Polyvagal Theory · Berntson et al. (1991) Autonomic Space · Umetani et al. (1998) JACC"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
