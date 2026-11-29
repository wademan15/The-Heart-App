import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Move, Compass, Volume2, VolumeX, RotateCcw, Play, Square } from 'lucide-react';
import { GaitMetrics, SomaticMetrics } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionToggleButton,
  ActionSegmentedControl,
  ActionRangeControl
} from '../shared/ModuleTemplatePrimitives';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { audioArbiter } from '../../services/audioArbiter';
import {
  BiomechanicsTracker,
  BiomechSnapshot,
  RawAccSample,
  StillnessSessionRecord,
  appendStillnessSession,
  baselineSwayArea,
  loadStillnessSessions
} from '../../services/biomechanicsTracker';

interface AccSummary {
  total: number;
  x: number;
  y: number;
  z: number;
  swayFreq: number;
  mechResp: number;
  contractility: number;
}

interface BiomechanicalFieldModuleProps {
  id: string;
  index: number;
  /** Raw chest ACC stream (preferred). Without it the module falls back to the engine's posture angle. */
  accBuffer?: React.MutableRefObject<RawAccSample[]>;
  gait?: GaitMetrics;
  postureAngle: number;
  microTremor?: number;
  somaticMetrics?: SomaticMetrics;
  accData?: AccSummary;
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

type FieldView = 'POSTURE' | 'BREATH' | 'SWAY';

interface SessionAccumulator {
  startedAt: number;
  durationSec: number;
  ticks: number;
  still: number;
  hold: number;
  areas: number[];
  rates: number[];
  regs: number[];
  tremors: number[];
}

const AUDIO_ID = 'biomechanical-cues';
const CONF_SHOW = 0.6;

const fmtSigned = (v: number, d = 1) => `${v >= 0 ? '+' : ''}${v.toFixed(d)}`;
const median = (a: number[]) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

const LENS_COPY = {
  INTUITIVE: {
    tilt: 'Posture',
    breath: 'Breathing',
    sway: 'Body Sway',
    tremor: 'Micro-shake',
    settling: 'Getting a read…',
    moving: 'You moved, so readings are paused until you settle.'
  },
  CLASSICAL: {
    tilt: 'Tilt Δ',
    breath: 'Chest-Wall Resp',
    sway: 'Sway Area (95%)',
    tremor: 'Tremor 4–12 Hz',
    settling: 'Settling (low confidence)',
    moving: 'Gross motion > 40 mG: breath and sway estimates gated.'
  },
  FRONTIER: {
    tilt: 'Axial Alignment',
    breath: 'Thoracic Tide',
    sway: 'Postural Field',
    tremor: 'Myofascial Noise',
    settling: 'Field settling…',
    moving: 'Structural field disturbed: let the body come back to rest.'
  }
} as const;

/**
 * Thoracic Biomechanics, Posture & Sway.
 * Module-local signal chain (BiomechanicsTracker) on the raw chest ACC stream: signed
 * pitch/roll vs. calibrated neutral, chest-wall breathing trace, slow sway ellipse, and a
 * heartbeat-robust tremor floor. Calm, slow-moving CanvasStage views; all sound cues
 * off by default behind one mute toggle.
 */
export const BiomechanicalFieldModule: React.FC<BiomechanicalFieldModuleProps> = ({
  id,
  index,
  accBuffer,
  postureAngle,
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
  const copy = LENS_COPY[globalLens] ?? LENS_COPY.CLASSICAL;
  const isIntuitive = globalLens === 'INTUITIVE';

  const [view, setView] = useState<FieldView>('POSTURE');
  const [toleranceDeg, setToleranceDeg] = useState<number>(8);
  const [cuesEnabled, setCuesEnabled] = useState<boolean>(false);
  const [snap, setSnap] = useState<BiomechSnapshot | null>(null);
  const [sessionLenMin, setSessionLenMin] = useState<number>(2);
  const [sessionRemaining, setSessionRemaining] = useState<number | null>(null);
  const [ledger, setLedger] = useState<StillnessSessionRecord[]>(() => loadStillnessSessions());
  const [lastResult, setLastResult] = useState<StillnessSessionRecord | null>(null);

  const trackerRef = useRef<BiomechanicsTracker>(new BiomechanicsTracker());
  const sessionRef = useRef<SessionAccumulator | null>(null);
  const cuesRef = useRef(cuesEnabled);
  cuesRef.current = cuesEnabled;
  const toleranceRef = useRef(toleranceDeg);
  toleranceRef.current = toleranceDeg;
  const driftStartRef = useRef<number | null>(null);
  const lastDriftCueRef = useRef<number>(0);

  const baseline = useMemo(() => baselineSwayArea(ledger), [ledger]);
  const baselineRef = useRef(baseline);
  baselineRef.current = baseline;

  // Register with the audio arbiter so a global "stop all" also mutes these cues.
  useEffect(() => audioArbiter.register(AUDIO_ID, 'SYNTH', () => setCuesEnabled(false)), []);

  const cue = useCallback((kind: 'lock' | 'release' | 'crystal', freqHz: number, gainScale: number) => {
    if (!cuesRef.current) return;
    sensoryCueEngine.playChime(kind, { freqHz, gainScale });
  }, []);

  const finishSession = useCallback(
    (acc: SessionAccumulator, completed: boolean) => {
      sessionRef.current = null;
      setSessionRemaining(null);
      if (acc.ticks < 10) return;
      const stillPct = (acc.still / acc.ticks) * 100;
      const holdPct = (acc.hold / acc.ticks) * 100;
      const area = median(acc.areas);
      const ref = baselineRef.current ?? 0.5;
      const swayScore = area === null ? 0.5 : Math.max(0, Math.min(1, 1.25 - (0.5 * area) / ref));
      const score = Math.round(100 * (0.4 * (stillPct / 100) + 0.35 * (holdPct / 100) + 0.25 * swayScore));
      const rec = {
        durationSec: Math.round((Date.now() - acc.startedAt) / 1000),
        score,
        postureHoldPct: Math.round(holdPct),
        stillPct: Math.round(stillPct),
        swayAreaDeg2: area,
        breathRateBpm: median(acc.rates),
        breathRegularity: median(acc.regs),
        tremorMg: median(acc.tremors)
      };
      const next = appendStillnessSession(rec);
      setLedger(next);
      setLastResult(next[0]);
      if (completed) cue('crystal', 528, 0.4);
    },
    [cue]
  );

  // Ingest + analyze loop (independent of canvas so sessions keep running when scrolled away).
  useEffect(() => {
    if (!isPowered) return;
    const tracker = trackerRef.current;
    let ticks = 0;
    const iv = window.setInterval(() => {
      tracker.ingest(accBuffer?.current);
      ticks++;
      if (ticks % 5 !== 0) return; // analyze at 2 Hz
      const s = tracker.analyze();
      setSnap(s);

      const now = Date.now();
      const drifting = s.hasData && !s.moving && s.tiltDeg > toleranceRef.current;
      if (drifting) {
        if (driftStartRef.current === null) driftStartRef.current = now;
        else if (now - driftStartRef.current >= 3000 && now - lastDriftCueRef.current >= 15000) {
          lastDriftCueRef.current = now;
          cue('release', 396, 0.5);
        }
      } else {
        driftStartRef.current = null;
      }

      const acc = sessionRef.current;
      if (acc) {
        acc.ticks++;
        if (!s.moving) acc.still++;
        if (s.tiltDeg <= toleranceRef.current) acc.hold++;
        if (s.sway.areaDeg2 !== null && s.sway.confidence >= CONF_SHOW) acc.areas.push(s.sway.areaDeg2);
        if (s.breath.rateBpm !== null && s.breath.confidence >= CONF_SHOW) {
          acc.rates.push(s.breath.rateBpm);
          if (s.breath.regularity !== null) acc.regs.push(s.breath.regularity);
        }
        if (s.tremorMg !== null && !s.moving) acc.tremors.push(s.tremorMg);
        const remaining = Math.max(0, acc.durationSec - (now - acc.startedAt) / 1000);
        setSessionRemaining(Math.ceil(remaining));
        if (remaining <= 0) finishSession(acc, true);
      }
    }, 100);
    return () => window.clearInterval(iv);
  }, [isPowered, accBuffer, cue, finishSession]);

  const startSession = () => {
    const tracker = trackerRef.current;
    if (!tracker.analyze().referenced) tracker.calibrate();
    sessionRef.current = {
      startedAt: Date.now(),
      durationSec: sessionLenMin * 60,
      ticks: 0,
      still: 0,
      hold: 0,
      areas: [],
      rates: [],
      regs: [],
      tremors: []
    };
    setLastResult(null);
    setSessionRemaining(sessionLenMin * 60);
    cue('lock', 432, 0.35);
  };

  const stopSession = () => {
    const acc = sessionRef.current;
    if (acc) finishSession(acc, false);
  };

  const hasStream = !!snap?.hasData;
  const referenced = !!snap?.referenced;
  const tilt = hasStream ? snap!.tiltDeg : Math.abs(postureAngle || 0);
  const isDrifting = tilt > toleranceDeg;
  const moving = !!snap?.moving;
  const breath = snap?.breath;
  const sway = snap?.sway;
  const breathOk = !!breath && breath.rateBpm !== null && breath.confidence >= CONF_SHOW;
  const swayOk = !!sway && sway.areaDeg2 !== null && sway.confidence >= CONF_SHOW;

  // ------------------------------------------------------------------ canvas
  const liveRef = useRef({ view, toleranceDeg, isDarkMode, baseline, referenced, snap, isIntuitive });
  liveRef.current = { view, toleranceDeg, isDarkMode, baseline, referenced, snap, isIntuitive };
  const breathScaleRef = useRef(0.002);
  const swayScaleRef = useRef(1);

  const handleDraw = ({ ctx, width, height }: CanvasDrawContext) => {
    const L = liveRef.current;
    const tr = trackerRef.current;
    const dark = L.isDarkMode;
    const muted = dark ? '#94a3b8' : '#475569';
    const grid = dark ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.12)';
    ctx.clearRect(0, 0, width, height);
    ctx.font = '10px monospace';

    const pose = tr.livePose;
    const snapNow = L.snap;

    if (!snapNow?.hasData) {
      ctx.fillStyle = muted;
      ctx.textAlign = 'center';
      ctx.fillText(
        L.isIntuitive
          ? accBuffer ? 'Waiting for the chest strap’s motion signal…' : 'No chest strap motion signal connected'
          : accBuffer ? 'Waiting for chest accelerometer stream…' : 'No raw ACC stream connected',
        width / 2,
        height / 2
      );
      return;
    }

    if (L.view === 'POSTURE') {
      const cx = width / 2;
      const cy = height / 2 - 6;
      const R = Math.min(width, height) * 0.4;
      const fullDeg = Math.max(15, L.toleranceDeg * 1.6);
      const k = R / fullDeg;

      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.moveTo(cx - R, cy);
      ctx.lineTo(cx + R, cy);
      ctx.moveTo(cx, cy - R);
      ctx.lineTo(cx, cy + R);
      ctx.stroke();

      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(245,158,11,0.6)';
      ctx.beginPath();
      ctx.arc(cx, cy, L.toleranceDeg * k, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      const n = tr.trailPitch.length;
      for (let i = 1; i < n; i++) {
        const a = i / n;
        ctx.strokeStyle = `rgba(56,189,248,${(a * 0.55).toFixed(3)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx + tr.trailRoll.get(i - 1) * k, cy + tr.trailPitch.get(i - 1) * k);
        ctx.lineTo(cx + tr.trailRoll.get(i) * k, cy + tr.trailPitch.get(i) * k);
        ctx.stroke();
      }

      const clampR = (v: number) => Math.max(-R, Math.min(R, v));
      const dx = clampR(pose.roll * k);
      const dy = clampR(pose.pitch * k);
      ctx.beginPath();
      ctx.arc(cx + dx, cy + dy, 6, 0, Math.PI * 2);
      ctx.fillStyle = pose.tilt <= L.toleranceDeg ? '#2dd4bf' : '#fbbf24';
      ctx.fill();

      ctx.fillStyle = muted;
      ctx.textAlign = 'left';
      ctx.fillText(L.isIntuitive ? 'lean forward/back ↕  side to side ↔' : 'pitch ↕  roll ↔', 10, 16);
      ctx.textAlign = 'right';
      ctx.fillText(L.isIntuitive ? `edge = ${fullDeg.toFixed(0)}°` : `±${fullDeg.toFixed(0)}° full scale`, width - 10, 16);
      ctx.textAlign = 'center';
      ctx.fillText(
        L.isIntuitive
          ? `${L.referenced ? 'compared with your upright' : 'compared with straight up'} · forward ${fmtSigned(pose.pitch)}° · side ${fmtSigned(pose.roll)}°`
          : `${L.referenced ? 'vs. your neutral' : 'vs. sensor vertical'} · pitch ${fmtSigned(pose.pitch)}° · roll ${fmtSigned(pose.roll)}°`,
        cx,
        height - 8
      );
    } else if (L.view === 'BREATH') {
      const n = tr.breathScalar.length;
      const mid = height / 2 - 6;
      const span = 30000;
      const tEnd = tr.latestT;
      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(10, mid);
      ctx.lineTo(width - 10, mid);
      for (let s = 0; s <= 30; s += 10) {
        const x = width - 10 - (s / 30) * (width - 20);
        ctx.moveTo(x, mid - 4);
        ctx.lineTo(x, mid + 4);
      }
      ctx.stroke();

      let maxAbs = 0;
      for (let i = 0; i < n; i++) maxAbs = Math.max(maxAbs, Math.abs(tr.breathScalar.get(i)));
      // Slow auto-scale so the trace never jumps in size.
      breathScaleRef.current += 0.02 * (Math.max(0.0004, maxAbs) - breathScaleRef.current);
      const ky = (height * 0.34) / breathScaleRef.current;

      ctx.beginPath();
      let started = false;
      for (let i = 0; i < n; i++) {
        const t = tr.breathTime.get(i);
        const x = width - 10 - ((tEnd - t) / span) * (width - 20);
        if (x < 10) continue;
        const y = mid - tr.breathScalar.get(i) * ky;
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = 'rgba(167,139,250,0.7)';
      for (const pt of tr.breathPeakTimes) {
        const x = width - 10 - ((tEnd - pt) / span) * (width - 20);
        if (x < 10) continue;
        ctx.beginPath();
        ctx.arc(x, mid - height * 0.4, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = muted;
      ctx.textAlign = 'left';
      ctx.fillText(L.isIntuitive ? 'your chest rising and falling · last 30 s' : 'chest-wall motion · last 30 s', 10, 16);
      ctx.textAlign = 'center';
      const b = snapNow.breath;
      ctx.fillText(
        b.rateBpm !== null && b.confidence >= CONF_SHOW
          ? L.isIntuitive
            ? `${b.rateBpm.toFixed(1)} breaths a minute · ${Math.round(b.regularity! * 100)}% even`
            : `${b.rateBpm.toFixed(1)} br/min · depth ${b.depthMg!.toFixed(1)} mG · regularity ${Math.round(b.regularity! * 100)}%`
          : L.isIntuitive
            ? 'getting a read: breathe quietly for about 20 seconds'
            : 'settling: needs ~20 s of quiet breathing',
        width / 2,
        height - 8
      );
    } else {
      const cx = width / 2;
      const cy = height / 2 - 6;
      const R = Math.min(width, height) * 0.4;
      const e = snapNow.sway.ellipse;
      const baseR = L.baseline ? Math.sqrt(L.baseline / Math.PI) : 0;
      const want = Math.max(0.2, (e ? e.a : 0) * 1.3, baseR * 1.3);
      swayScaleRef.current += 0.03 * (want - swayScaleRef.current);
      const k = R / swayScaleRef.current;
      const ox = e ? e.cx : 0;
      const oy = e ? e.cy : 0;

      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - R, cy);
      ctx.lineTo(cx + R, cy);
      ctx.moveTo(cx, cy - R);
      ctx.lineTo(cx, cy + R);
      ctx.stroke();

      if (baseR > 0) {
        ctx.setLineDash([3, 4]);
        ctx.strokeStyle = 'rgba(245,158,11,0.55)';
        ctx.beginPath();
        ctx.arc(cx, cy, baseR * k, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const n = tr.swayPathPitch.length;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = cx + (tr.swayPathRoll.get(i) - ox) * k;
        const y = cy + (tr.swayPathPitch.get(i) - oy) * k;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(168,85,247,0.75)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      if (e && e.a > 0) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(e.angle);
        ctx.beginPath();
        ctx.ellipse(0, 0, Math.max(1, e.a * k), Math.max(1, e.b * k), 0, 0, Math.PI * 2);
        ctx.strokeStyle = '#2dd4bf';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }

      ctx.fillStyle = muted;
      ctx.textAlign = 'left';
      ctx.fillText(L.isIntuitive ? 'how your body slowly drifts · last 30 s' : 'slow sway path · 30 s · 95% ellipse', 10, 16);
      if (baseR > 0) {
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(245,158,11,0.8)';
        ctx.fillText(L.isIntuitive ? '- - your usual' : '- - your baseline', width - 10, 16);
      }
      ctx.fillStyle = muted;
      ctx.textAlign = 'center';
      const sw = snapNow.sway;
      ctx.fillText(
        sw.areaDeg2 !== null && sw.confidence >= CONF_SHOW
          ? L.isIntuitive
            ? `sway size ${sw.areaDeg2.toFixed(2)} · smaller is stiller`
            : `area ${sw.areaDeg2.toFixed(2)} deg² · path ${sw.pathDegPerSec!.toFixed(2)} °/s${sw.peakHz ? ` · peak ${sw.peakHz.toFixed(3)} Hz` : ''}`
          : L.isIntuitive
            ? 'getting a read: stay still for about 30 seconds'
            : 'settling: needs ~30 s of stillness',
        cx,
        height - 8
      );
    }

    if (pose.moving) {
      ctx.fillStyle = dark ? 'rgba(251,191,36,0.85)' : 'rgba(180,83,9,0.9)';
      ctx.textAlign = 'center';
      ctx.fillText(L.isIntuitive ? 'you moved' : 'movement detected', width / 2, 30);
    }
    ctx.textAlign = 'left';
  };

  // ------------------------------------------------------------------ copy
  const accent = moving ? '#f59e0b' : !isDrifting ? '#10b981' : '#f59e0b';
  const tiltLabel = referenced ? copy.tilt : isIntuitive ? copy.tilt : `${copy.tilt} (abs)`;

  const coachingCue = (() => {
    if (!hasStream)
      return isIntuitive
        ? 'Waiting for your chest strap. Posture, breathing and sway show up once it’s sending data.'
        : 'Waiting for the chest strap accelerometer. Posture, breath and sway appear once data streams.';
    if (moving) return copy.moving;
    if (sessionRemaining !== null)
      return isIntuitive
        ? `Stillness hold: ${Math.floor(sessionRemaining / 60)}:${String(sessionRemaining % 60).padStart(2, '0')} left. Sit tall and soft, and let the breath move on its own.`
        : `Stillness session running: ${sessionRemaining}s remaining · tilt ${tilt.toFixed(1)}° (gate ±${toleranceDeg}°).`;
    if (!referenced)
      return isIntuitive
        ? 'Sit the way you want to hold yourself, then tap Calibrate so the app knows your neutral.'
        : 'Tilt is shown against the sensor’s vertical axis. Calibrate to measure drift from your own neutral.';
    if (isDrifting)
      return isIntuitive
        ? `You've drifted ${tilt.toFixed(0)}° from your neutral. Gently re-stack your spine.`
        : `Drift ${tilt.toFixed(1)}° exceeds the ±${toleranceDeg}° gate.`;
    if (globalLens === 'FRONTIER')
      return sway?.mayerLocked
        ? 'Sway is oscillating near 0.1 Hz, in the Mayer-wave band. Your posture and circulation may be riding the same slow rhythm.'
        : 'Structure is quiet. Let the breath tide move the ribs while the spine stays still.';
    return isIntuitive
      ? 'Steady and upright. Nice. Let your breathing stay slow and smooth.'
      : `Within gate · tilt ${tilt.toFixed(1)}°${breathOk ? ` · resp ${breath!.rateBpm!.toFixed(1)} br/min` : ''}${swayOk ? ` · sway ${sway!.areaDeg2!.toFixed(2)} deg²` : ''}.`;
  })();

  const swaySub = (() => {
    if (!swayOk) return copy.settling;
    if (baseline) {
      const ratio = sway!.areaDeg2! / baseline;
      return isIntuitive
        ? ratio < 0.9 ? 'Calmer than usual' : ratio > 1.2 ? 'More sway than usual' : 'About your usual'
        : `${Math.round(ratio * 100)}% of baseline`;
    }
    if (isIntuitive) return sway!.mayerLocked ? 'slow, even rocking' : 'smaller is stiller';
    return sway!.mayerLocked ? '≈0.1 Hz rhythm' : `${sway!.pathDegPerSec!.toFixed(2)} °/s path`;
  })();

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Posture, Breathing & Stillness', empirical: 'Thoracic Biomechanics, Posture & Sway' }}
      subtitle={{
        intuitive: 'How upright you sit, how you breathe, and how still you are',
        empirical: 'Posture level · Chest-wall breathing · Slow sway'
      }}
      icon={<Move className="w-4 h-4 text-cyan-400" />}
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
        <HeaderStatusReadout label={isIntuitive ? 'Lean' : referenced ? 'ΔTilt' : 'Tilt'} value={`${tilt.toFixed(1)}°`} accentColor={accent} />
      }
      coachingPrefix={isIntuitive ? 'Posture' : globalLens === 'FRONTIER' ? 'Somatic Field' : 'Thoracic Kinematics'}
      coachingAccentColor={accent}
      coachingCue={coachingCue}
    >
      <div className="flex flex-col gap-4">
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl
                value={view}
                onChange={v => setView(v as FieldView)}
                options={[
                  { value: 'POSTURE' as const, label: 'Posture' },
                  { value: 'BREATH' as const, label: isIntuitive ? 'Breathing' : 'Breath Tide' },
                  { value: 'SWAY' as const, label: isIntuitive ? 'Sway' : 'Sway Map' }
                ]}
                accent="cyan"
                isDarkMode={isDarkMode}
                ariaLabel={isIntuitive ? 'View' : 'Biomechanical view'}
              />
              <ActionToggleButton
                active={referenced}
                accent="amber"
                isDarkMode={isDarkMode}
                disabled={!hasStream}
                onClick={() => {
                  if (trackerRef.current.calibrate()) {
                    setSnap(trackerRef.current.analyze());
                    cue('lock', 432, 0.35);
                  }
                }}
                icon={<Compass size={12} />}
                label={referenced ? (isIntuitive ? 'Reset upright' : 'Recalibrate') : isIntuitive ? 'Set my upright' : 'Calibrate Upright'}
                title={isIntuitive ? 'Sit how you want to sit, then tap to save it as your upright' : 'Capture your current posture as neutral'}
              />
              {referenced && (
                <ActionToggleButton
                  accent="rose"
                  isDarkMode={isDarkMode}
                  onClick={() => {
                    trackerRef.current.clearReference();
                    setSnap(trackerRef.current.analyze());
                  }}
                  icon={<RotateCcw size={11} />}
                  label={isIntuitive ? 'Forget upright' : 'Clear Ref'}
                />
              )}
            </>
          }
          right={
            <>
              <ActionToggleButton
                active={cuesEnabled}
                accent="emerald"
                isDarkMode={isDarkMode}
                onClick={() => setCuesEnabled(v => !v)}
                icon={cuesEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
                label={cuesEnabled ? 'Sound On' : 'Sound Off'}
                title={isIntuitive ? 'Soft chimes when you set your upright, slouch for 3+ seconds, or finish. Off by default.' : 'Soft chimes for calibrate, posture drift (3 s+) and session end. Off by default.'}
              />
              <ActionRangeControl
                label={isIntuitive ? 'Allowed lean' : 'Gate'}
                value={toleranceDeg}
                min={3}
                max={20}
                step={1}
                valueLabel={`±${toleranceDeg}°`}
                onChange={setToleranceDeg}
                accent="amber"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        <div
          className={`w-full h-56 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={30}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={isIntuitive ? 'Your posture, breathing and sway' : 'Posture level, chest-wall breathing trace and slow sway map'}
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <MetricReadout
            label={tiltLabel}
            value={tilt.toFixed(1)}
            unit="°"
            sublabel={
              moving
                ? 'Moving'
                : isIntuitive
                  ? isDrifting ? 'Leaning too far' : 'Nicely upright'
                  : isDrifting ? `Beyond ±${toleranceDeg}°` : `Within ±${toleranceDeg}°`
            }
            tooltip={isIntuitive ? 'How far you are leaning compared with your saved upright.' : "Angle between your current chest orientation and your calibrated neutral (or the sensor's vertical axis)."}
            accentColor={isDrifting ? '#fbbf24' : '#2dd4bf'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.breath}
            value={breathOk ? breath!.rateBpm!.toFixed(1) : '--'}
            unit={isIntuitive ? 'per min' : 'br/m'}
            sublabel={
              breathOk
                ? isIntuitive
                  ? breath!.regularity! > 0.8 ? 'Smooth and even' : 'A bit uneven'
                  : `Reg ${Math.round(breath!.regularity! * 100)}% · ${breath!.depthMg!.toFixed(1)} mG`
                : copy.settling
            }
            tooltip={isIntuitive ? 'Breaths per minute, read from your chest moving in and out.' : 'Breathing rate from chest-wall motion (0.08–0.6 Hz band), using the median breath interval over the last 30 s.'}
            accentColor="#22d3ee"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.sway}
            value={swayOk ? sway!.areaDeg2!.toFixed(2) : '--'}
            unit={isIntuitive ? undefined : 'deg²'}
            sublabel={swaySub}
            tooltip={isIntuitive ? 'How much your body slowly drifts around. Smaller means stiller.' : '95% confidence-ellipse area of slow (<0.15 Hz) chest sway over 30 s. Smaller means stiller.'}
            accentColor="#a855f7"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.tremor}
            value={snap?.tremorMg != null ? snap.tremorMg.toFixed(1) : '--'}
            unit={isIntuitive ? undefined : 'mG'}
            sublabel={snap?.tremorMg != null ? (isIntuitive ? (snap.tremorMg < 3 ? 'Very still' : 'Some fidgeting') : 'P20 floor, 0.5 s RMS') : copy.settling}
            tooltip={isIntuitive ? 'Tiny shakes and fidgets. Your heartbeat itself is ignored.' : "4–12 Hz acceleration floor (20th percentile of half-second windows), so heartbeat transients don't count as tremor."}
            accentColor="#38bdf8"
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Stillness session */}
        <div
          className={`rounded-xl border p-3 flex flex-col gap-2.5 ${
            isDarkMode ? 'border-slate-800/80 bg-slate-900/40' : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className={`text-[11px] font-semibold uppercase tracking-wider ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
              {isIntuitive ? 'Eyes-closed stillness hold' : 'Stillness session'}
            </span>
            <div className="flex-1" />
            <ActionSegmentedControl
              value={sessionLenMin}
              onChange={v => sessionRemaining === null && setSessionLenMin(v)}
              options={[1, 2, 3, 5].map(m => ({ value: m, label: isIntuitive ? `${m} min` : `${m}m` }))}
              accent="violet"
              isDarkMode={isDarkMode}
              ariaLabel={isIntuitive ? 'How long' : 'Session length'}
            />
            {sessionRemaining === null ? (
              <ActionToggleButton
                accent="violet"
                isDarkMode={isDarkMode}
                disabled={!hasStream}
                onClick={startSession}
                icon={<Play size={11} />}
                label="Start"
                title={isIntuitive ? 'Sets your upright if needed, then scores how still and upright you stay' : 'Calibrates neutral if needed, then scores stillness, posture hold and sway'}
              />
            ) : (
              <ActionToggleButton
                active
                accent="rose"
                isDarkMode={isDarkMode}
                onClick={stopSession}
                icon={<Square size={11} />}
                label={`Stop · ${Math.floor(sessionRemaining / 60)}:${String(sessionRemaining % 60).padStart(2, '0')}`}
              />
            )}
          </div>
          {lastResult && (
            <div className={`grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
              <div>
                <span className="opacity-60">Score </span>
                <span className="font-mono">{lastResult.score}</span>
              </div>
              <div>
                <span className="opacity-60">{isIntuitive ? 'Held posture ' : 'Posture hold '}</span>
                <span className="font-mono">{lastResult.postureHoldPct}%</span>
              </div>
              <div>
                <span className="opacity-60">{isIntuitive ? 'Stayed still ' : 'Still '}</span>
                <span className="font-mono">{lastResult.stillPct}%</span>
              </div>
              <div>
                <span className="opacity-60">Sway </span>
                <span className="font-mono">
                  {lastResult.swayAreaDeg2 !== null ? `${lastResult.swayAreaDeg2.toFixed(2)}${isIntuitive ? '' : ' deg²'}` : '--'}
                </span>
              </div>
            </div>
          )}
          <div className={`text-[10px] ${isDarkMode ? 'text-slate-500' : 'text-slate-500'}`}>
            {ledger.length > 0
              ? isIntuitive
                ? `${ledger.length} session${ledger.length === 1 ? '' : 's'} saved on this device${baseline ? ` · your usual sway ${baseline.toFixed(2)}` : ' · your usual shows after 2 sessions'}`
                : `${ledger.length} session${ledger.length === 1 ? '' : 's'} saved on this device${baseline ? ` · sway baseline ${baseline.toFixed(2)} deg²` : ' · baseline after 2 sessions'}`
              : isIntuitive
                ? 'Sessions are saved on this device so you can see your usual sway.'
                : 'Sessions are saved on this device and build your personal sway baseline.'}
          </div>
        </div>

        <DualLensPanel
          classicalTitle="Chest Accelerometry: Posture, Respiration & Sway"
          classicalBody="The raw chest ACC stream is averaged to 25 Hz. Gravity, low-passed at 0.3 Hz, gives signed pitch and roll against your calibrated neutral. A 0.08–0.6 Hz band projected on its principal axis gives the chest-wall breathing trace, with rate taken from the median peak interval. Sway below 0.15 Hz is summarized as a 95% confidence-ellipse area. Tremor is the 20th-percentile 4–12 Hz RMS, which rejects heartbeat (SCG) transients. Breath and sway estimates are suppressed while gross motion exceeds 40 mG."
          classicalFormula="tilt = acos(ĝ·ĝ_ref)   |   A95 = π·χ²₀.₉₅(2)·√det Σ"
          frontierTitle="Somatic Tensegrity & Slow Postural Rhythms"
          frontierBody="Quiet structural alignment lowers myofascial noise. Slow postural sway near 0.1 Hz may share timing with the cardiovascular Mayer wave and slow paced breathing. This is a hypothesis this instrument lets you observe, not something it establishes."
          frontierCitation="Oschman (2015), Connective Tissue Tensegrity & Mechanotransduction"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
