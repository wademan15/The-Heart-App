import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Zap, RotateCcw, SlidersHorizontal, Bell, BellOff, Award } from 'lucide-react';
import { ZeroPointMetrics } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import {
  analyzeBentovStandingWave,
  AccSamplePoint,
  BentovAnalysisResult
} from '../../services/bentovDsp';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { useVisibilityPause } from '../../hooks/useVisibilityPause';

interface ZeroPointModuleProps {
  id: string;
  index: number;
  metrics: ZeroPointMetrics;
  accBuffer?: React.MutableRefObject<AccSamplePoint[]>;
  bentovMetrics?: BentovAnalysisResult;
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

const safe = (n: number | undefined, fb = 0) =>
  typeof n === 'number' && Number.isFinite(n) && !Number.isNaN(n) ? n : fb;

const LOCK_THRESHOLD = 82;

export const ZeroPointModule: React.FC<ZeroPointModuleProps> = ({
  id,
  index,
  metrics,
  accBuffer,
  bentovMetrics,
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
  const isIntuitive = globalLens === 'INTUITIVE';

  const [manualRefraction, setManualRefraction] = useState<number | null>(null);
  const [chimeOnLock, setChimeOnLock] = useState(false);
  const [showInspector, setShowInspector] = useState(false);
  const [streakSec, setStreakSec] = useState(0);
  const [bestStreakSec, setBestStreakSec] = useState(0);
  const [fallbackMechStats, setFallbackMechStats] = useState({
    restPointsPerSec: 0,
    peakFreqHz: 7.0,
    purity: 0,
    hasAcc: false
  });
  const lastChimeRef = useRef(0);

  const isCalibrating = metrics.status === 'CALIBRATING' && manualRefraction === null;
  const refraction = safe(manualRefraction !== null ? manualRefraction : metrics.refraction_index);
  const vacuumScore = Math.max(
    0,
    Math.min(100, safe(manualRefraction !== null ? 100 - manualRefraction : metrics.zero_score))
  );
  const electricalStillness = Math.max(
    0,
    Math.min(
      100,
      manualRefraction !== null
        ? 100 - manualRefraction
        : safe(metrics.electrical_stillness, 100 - refraction)
    )
  );
  const mechanicalStillness = Math.max(
    0,
    Math.min(
      100,
      manualRefraction !== null
        ? 100 - manualRefraction * 0.6
        : safe(metrics.mechanical_stillness, 100)
    )
  );
  const diastoleMs = safe(metrics.diastole_duration_ms, 0);
  const noiseUv = safe(metrics.noise_level_mv * 1000);
  const liveBpm = safe(metrics.bpm, 0);
  const isHighBpm = liveBpm > 95 && manualRefraction === null;

  const containerRef = useRef<HTMLDivElement>(null);
  const isVisible = useVisibilityPause(containerRef, isMinimized, isPowered, '160px 0px');
  const useFallbackPoll = !bentovMetrics && isPowered && !isMinimized && (isVisible || chimeOnLock);

  // Fallback local polling only when shared worker bentovMetrics is not supplied
  useEffect(() => {
    if (!useFallbackPoll) return;
    const timer = window.setInterval(() => {
      const samples = accBuffer?.current || [];
      if (samples.length < 40) {
        setFallbackMechStats(prev =>
          prev.hasAcc ? { restPointsPerSec: 0, peakFreqHz: 7.0, purity: 0, hasAcc: false } : prev
        );
        return;
      }
      const res = analyzeBentovStandingWave(samples, 3.0);
      setFallbackMechStats({
        restPointsPerSec: res.restPointsPerSec,
        peakFreqHz: res.peakFreqHz,
        purity: res.spectralPurity,
        hasAcc: res.hasData
      });
    }, 550);
    return () => window.clearInterval(timer);
  }, [accBuffer, useFallbackPoll]);

  const mechStats = bentovMetrics
    ? {
        restPointsPerSec: bentovMetrics.restPointsPerSec,
        peakFreqHz: bentovMetrics.peakFreqHz,
        purity: bentovMetrics.spectralPurity,
        hasAcc: bentovMetrics.hasData
      }
    : fallbackMechStats;

  // Live Golden Stillness Streak tracker (consecutive seconds >= LOCK_THRESHOLD)
  const streakGateRef = useRef({ active: false });
  streakGateRef.current.active =
    isPowered && !isCalibrating && !isHighBpm && manualRefraction === null && vacuumScore >= LOCK_THRESHOLD;

  useEffect(() => {
    if (!isPowered) {
      setStreakSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      if (streakGateRef.current.active) {
        setStreakSec(prev => {
          const next = prev + 1;
          setBestStreakSec(best => (next > best ? next : best));
          return next;
        });
      } else {
        setStreakSec(0);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isPowered]);

  // Optional eyes-closed 528 Hz lock shimmer when stillness locks >= 82%
  useEffect(() => {
    if (!chimeOnLock || !isPowered || isHighBpm || isCalibrating) return;
    const now = Date.now();
    if (vacuumScore >= LOCK_THRESHOLD && now - lastChimeRef.current > 6500) {
      lastChimeRef.current = now;
      sensoryCueEngine.playChime('crystal', { freqHz: 528, gainScale: 0.7 });
    }
  }, [chimeOnLock, isPowered, isHighBpm, isCalibrating, vacuumScore]);

  const stateBadge = useMemo(() => {
    if (isCalibrating) {
      return {
        label: isIntuitive ? 'Settling Sensor…' : 'CALIBRATING',
        cls: isDarkMode
          ? 'bg-slate-800/80 text-slate-300 border-slate-700'
          : 'bg-slate-100 text-slate-600 border-slate-200',
        accent: '#94a3b8'
      };
    }
    if (isHighBpm) {
      return {
        label: isIntuitive ? 'Fast Pulse Gate' : 'HIGH BPM GATE',
        cls: 'bg-orange-500/15 text-orange-300 border-orange-500/35',
        accent: '#f97316'
      };
    }
    if (vacuumScore >= LOCK_THRESHOLD) {
      return {
        label: isIntuitive ? 'Golden Stillness' : 'ZERO POINT LOCK',
        cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
        accent: '#fbbf24'
      };
    }
    if (vacuumScore >= 55) {
      return {
        label: isIntuitive ? 'Gentle Ripples' : 'MILD RIPPLES',
        cls: 'bg-teal-500/15 text-teal-300 border-teal-500/35',
        accent: '#2dd4bf'
      };
    }
    return {
      label: isIntuitive ? 'Body / Muscle Noise' : 'TURBULENCE',
      cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
      accent: '#f43f5e'
    };
  }, [isCalibrating, isHighBpm, vacuumScore, isIntuitive, isDarkMode]);

  // Actionable coaching cue tailored to *which* sub-channel needs softening
  const coachingText = useMemo(() => {
    if (isCalibrating) {
      return isIntuitive
        ? 'Waiting for a few steady heartbeats to map the quiet pause between beats.'
        : 'Sampling consecutive R-peaks to calibrate rate-adapted TP-segment electrical baseline.';
    }
    if (isHighBpm) {
      return isIntuitive
        ? `Heart rate is elevated (${Math.round(liveBpm)} BPM), leaving a very short pause between beats—slow your exhale to widen the rest gap.`
        : `High BPM gate active (${Math.round(liveBpm)} BPM): shortened diastolic TP window limits isoelectric measurement until HR drops below 95 BPM.`;
    }
    if (vacuumScore >= LOCK_THRESHOLD) {
      return isIntuitive
        ? `Deep stillness locked (${Math.round(vacuumScore)}%) with ${diastoleMs > 0 ? `${diastoleMs} ms` : 'wide'} rest between beats—stay soft and let the pause linger.`
        : `Isoelectric zero-point lock (${Math.round(vacuumScore)}% · TP floor ${noiseUv.toFixed(1)} µV over ${diastoleMs} ms); electrical and mechanical quietness are aligned.`;
    }
    if (mechanicalStillness + 12 < electricalStillness) {
      return isIntuitive
        ? 'Your heart signal is quiet, but subtle body sway is nudging the stillness pond—settle your torso and let shoulders drop.'
        : `Mechanical motion (${Math.round(mechanicalStillness)}%) is currently limiting stillness more than electrical floor (${Math.round(electricalStillness)}%)—reduce thoracic sway.`;
    }
    return isIntuitive
      ? 'Soften your jaw, chest, and shoulders on the next long exhale—tight muscles add tiny electrical ripples between heartbeats.'
      : `TP-segment microvolt floor is ${noiseUv.toFixed(1)} µV (Electrical ${Math.round(electricalStillness)}%); releasing thoracic EMG tension quiets the diastolic baseline.`;
  }, [
    isCalibrating,
    isHighBpm,
    liveBpm,
    vacuumScore,
    diastoleMs,
    noiseUv,
    mechanicalStillness,
    electricalStillness,
    isIntuitive
  ]);

  // Superfluid 60 FPS spring & incremental-angle animation state (ZERO orbit teleporting!)
  const animRef = useRef({
    normRef: 0.3,
    normRefVel: 0,
    score: 50,
    elec: 70,
    mech: 85,
    orbitAngle: 0,
    wobblePhase: 0,
    colorR: 45,
    colorG: 212,
    colorB: 191
  });

  const drawRef = useRef({
    refraction,
    vacuumScore,
    electricalStillness,
    mechanicalStillness,
    diastoleMs,
    phase: metrics.phase,
    isDarkMode,
    isIntuitive,
    isHighBpm,
    restPoints: mechStats.restPointsPerSec,
    mechPurity: mechStats.purity,
    hasAcc: mechStats.hasAcc
  });
  drawRef.current = {
    refraction,
    vacuumScore,
    electricalStillness,
    mechanicalStillness,
    diastoleMs,
    phase: metrics.phase,
    isDarkMode,
    isIntuitive,
    isHighBpm,
    restPoints: mechStats.restPointsPerSec,
    mechPurity: mechStats.purity,
    hasAcc: mechStats.hasAcc
  };

  const handleDraw = useCallback(({ ctx, width, height, dt }: CanvasDrawContext) => {
    const {
      refraction: refIdx,
      vacuumScore: vScore,
      electricalStillness: elecTarget,
      mechanicalStillness: mechTarget,
      diastoleMs: tpMs,
      phase,
      isDarkMode: dark,
      isIntuitive: intuitive,
      isHighBpm: highBpm,
      restPoints,
      mechPurity,
      hasAcc
    } = drawRef.current;

    const anim = animRef.current;
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 1 / 60));

    // Critically-damped spring on normalized refraction (0 = pure stillness, 1 = turbulent)
    const targetNorm = Math.max(0, Math.min(1, refIdx / 100));
    const omegaSpring = 5.2;
    const acc = omegaSpring * omegaSpring * (targetNorm - anim.normRef) - 2 * omegaSpring * anim.normRefVel;
    anim.normRefVel += acc * safeDt;
    anim.normRef = Math.max(0, Math.min(1, anim.normRef + anim.normRefVel * safeDt));

    const ease = 1 - Math.exp(-4.5 * safeDt);
    anim.score += (vScore - anim.score) * ease;
    anim.elec += (elecTarget - anim.elec) * ease;
    anim.mech += (mechTarget - anim.mech) * ease;

    // Smooth RGB accent morph: orange (high BPM) | gold (>=82) | teal (>=55) | rose (<55)
    let tr = 244, tg = 63, tb = 94;
    if (highBpm) {
      tr = 249; tg = 115; tb = 22;
    } else if (vScore >= LOCK_THRESHOLD) {
      tr = 251; tg = 191; tb = 36;
    } else if (vScore >= 55) {
      tr = 45; tg = 212; tb = 191;
    }
    anim.colorR += (tr - anim.colorR) * ease;
    anim.colorG += (tg - anim.colorG) * ease;
    anim.colorB += (tb - anim.colorB) * ease;
    const rC = Math.round(anim.colorR);
    const gC = Math.round(anim.colorG);
    const bC = Math.round(anim.colorB);
    const colRgb = `rgb(${rC}, ${gC}, ${bC})`;

    // Incremental angular velocity integration — ZERO phase teleport when refraction changes!
    anim.orbitAngle += safeDt * (0.55 + anim.normRef * 2.0);
    anim.wobblePhase += safeDt * (1.1 + anim.normRef * 2.6);

    ctx.clearRect(0, 0, width, height);

    const hasSidePanel = width >= 440;
    const cx = hasSidePanel ? width * 0.29 : width * 0.5;
    const cy = height * 0.53;
    const maxR = Math.min(hasSidePanel ? width * 0.21 : width * 0.36, height * 0.39);
    const normRef = anim.normRef;
    const lockGlow = Math.max(0, Math.min(1, (anim.score - 72) / 22));

    // Soft golden Zero-Point core aura when approaching/holding stillness lock
    if (lockGlow > 0.02) {
      const auraGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, maxR * 0.72);
      auraGrad.addColorStop(0, `rgba(${rC}, ${gC}, ${bC}, ${(0.24 * lockGlow).toFixed(3)})`);
      auraGrad.addColorStop(1, `rgba(${rC}, ${gC}, ${bC}, 0)`);
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * 0.72, 0, Math.PI * 2);
      ctx.fill();
    }

    // Concentric diastolic gravity well contours — flatten into pure circles as stillness rises
    for (let ring = 1; ring <= 5; ring++) {
      const frac = ring / 5;
      const r = maxR * frac;
      ctx.beginPath();
      const wobble = normRef * 5.5 * frac;
      for (let s = 0; s <= 72; s++) {
        const theta = (s / 72) * Math.PI * 2;
        const dr = Math.sin(theta * 5 + anim.wobblePhase) * wobble;
        const x = cx + Math.cos(theta) * (r + dr);
        const y = cy + Math.sin(theta) * (r + dr);
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle =
        ring === 1
          ? colRgb
          : dark
            ? `rgba(148, 163, 184, ${(0.26 - frac * 0.14).toFixed(2)})`
            : `rgba(15, 23, 42, ${(0.20 - frac * 0.10).toFixed(2)})`;
      ctx.lineWidth = ring === 1 ? 1.8 : 1;
      ctx.stroke();
    }

    // Bentov mechanical zero-velocity rest-point ticks around outer perimeter (~14/s at 7 Hz)
    const tickCount = Math.max(6, Math.min(20, Math.round(restPoints || 14)));
    const tickAlpha = restPoints > 0 ? 0.25 + (mechPurity / 100) * 0.55 : 0.12;
    const inBentovBand = restPoints >= 11 && restPoints <= 17;
    for (let i = 0; i < tickCount; i++) {
      const a = (i / tickCount) * Math.PI * 2 - Math.PI / 2;
      const r0 = maxR * 1.04;
      const r1 = maxR * 1.12;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.strokeStyle = inBentovBand
        ? `rgba(251, 191, 36, ${tickAlpha.toFixed(2)})`
        : dark
          ? `rgba(148, 163, 184, ${tickAlpha.toFixed(2)})`
          : `rgba(71, 85, 105, ${tickAlpha.toFixed(2)})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Orbiting diastolic phase particle — spirals gently into the Zero-Point core as refraction -> 0
    const orbitR = maxR * (0.04 + normRef * 0.84);
    const px = cx + Math.cos(anim.orbitAngle) * orbitR;
    const py = cy + Math.sin(anim.orbitAngle) * orbitR;

    // Soft glowing orbital wake
    ctx.beginPath();
    ctx.arc(cx, cy, orbitR, anim.orbitAngle - 1.15, anim.orbitAngle);
    ctx.strokeStyle = `rgba(${rC}, ${gC}, ${bC}, 0.50)`;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Central Zero-Point anchor
    ctx.beginPath();
    ctx.arc(cx, cy, normRef < 0.18 ? 4.6 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = normRef < 0.18 ? '#fbbf24' : dark ? '#334155' : '#94a3b8';
    ctx.fill();

    // Orbiting particle + halo
    ctx.beginPath();
    ctx.arc(px, py, 8.5, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${rC}, ${gC}, ${bC}, 0.24)`;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(px, py, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = colRgb;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Top-left header label
    const fg = dark ? '#e2e8f0' : '#0f172a';
    const muted = dark ? '#94a3b8' : '#64748b';
    ctx.fillStyle = muted;
    ctx.font = '10px JetBrains Mono, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      intuitive ? 'STILLNESS POND · CENTER = CALM' : `TP GATE: ${phase}`,
      10,
      15
    );

    if (hasSidePanel) {
      // Balanced wide-screen diagnostic side panel: Electrical Quiet vs Body Stillness + TP Rest Window
      const rx = Math.max(cx + maxR + 34, width * 0.57);
      const barW = Math.max(96, Math.min(185, width - rx - 18));
      const topY = height * 0.25;

      const drawSubBar = (label: string, pct: number, y: number, barHex: string) => {
        ctx.fillStyle = muted;
        ctx.font = '10px JetBrains Mono, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(label, rx, y);
        ctx.fillStyle = fg;
        ctx.textAlign = 'right';
        ctx.fillText(`${Math.round(pct)}%`, rx + barW, y);

        const trackY = y + 6;
        ctx.fillStyle = dark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.10)';
        ctx.fillRect(rx, trackY, barW, 5);
        ctx.fillStyle = barHex;
        ctx.fillRect(rx, trackY, (Math.max(0, Math.min(100, pct)) / 100) * barW, 5);
      };

      drawSubBar(
        intuitive ? 'Muscle / Heart Quiet' : 'Electrical Stillness (TP)',
        anim.elec,
        topY,
        '#2dd4bf'
      );
      drawSubBar(
        intuitive ? 'Body Stillness' : 'Mechanical Stillness (ACC)',
        anim.mech,
        topY + 34,
        '#fbbf24'
      );

      // TP Rest Gap + Mechanical Rest Cadence summary
      ctx.textAlign = 'left';
      ctx.fillStyle = muted;
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.fillText(
        intuitive ? 'Quiet Pause Between Beats' : 'Diastolic TP Rest Window',
        rx,
        topY + 74
      );
      ctx.fillStyle = fg;
      ctx.font = '600 13px JetBrains Mono, monospace';
      ctx.fillText(tpMs > 0 ? `${tpMs} ms` : '-- ms', rx, topY + 91);

      ctx.fillStyle = inBentovBand ? '#fbbf24' : muted;
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.fillText(
        hasAcc
          ? intuitive
            ? `Chest Rest Pauses: ${restPoints.toFixed(1)}/s`
            : `Mech Rest: ${restPoints.toFixed(1)}/s (target 11–17/s)`
          : intuitive ? 'Needs a chest motion sensor' : 'Awaiting ACC stream',
        rx,
        topY + 110
      );
    } else {
      ctx.textAlign = 'right';
      ctx.fillText(
        intuitive
          ? `Pause ${tpMs > 0 ? `${tpMs} ms` : '--'} · chest rests ${restPoints.toFixed(1)}/s`
          : `TP ${tpMs > 0 ? `${tpMs}ms` : '--'} · REST ${restPoints.toFixed(1)}/s`,
        width - 10,
        15
      );
      ctx.textAlign = 'left';
    }
  }, []);

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={
        isIntuitive
          ? 'Deep Stillness & Heart Rest'
          : 'Diastolic Zero-Point & Mechanical Rest Stability'
      }
      subtitle={
        isIntuitive
          ? 'Measures the quiet resting pause between every heartbeat'
          : `Isoelectric TP Baseline · Bentov Mechanical Turning Points · ${stateBadge.label}`
      }
      icon={<Zap className="w-4 h-4 text-amber-400" />}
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
          label={isIntuitive ? 'Stillness' : 'ZP'}
          value={isCalibrating ? '--' : `${Math.round(vacuumScore)}%`}
          accentColor={stateBadge.accent}
        />
      }
      coachingPrefix={isIntuitive ? 'Stillness Cue' : 'Zero-Point Stability'}
      coachingAccentColor={stateBadge.accent}
      coachingCue={coachingText}
      audioOverride={{
        active: chimeOnLock,
        onToggle: () => {
          const next = !chimeOnLock;
          setChimeOnLock(next);
          if (next) {
            sensoryCueEngine.playChime('crystal', { freqHz: 528 });
            sensoryCueEngine.speak(isIntuitive ? 'Stillness chime on' : 'Zero point stillness lock chime active', { interrupt: true });
          }
        },
        onStop: () => setChimeOnLock(false),
        onPreempt: () => setChimeOnLock(false),
        profileLabel: isIntuitive ? 'Stillness chime' : 'Zero-Point Stillness Lock Chime (528 Hz)',
        tuningSummary: isIntuitive
          ? `Stillness ${Math.round(vacuumScore)}% · chimes at ${LOCK_THRESHOLD}%`
          : `Stillness ${Math.round(vacuumScore)}% · Trigger ≥ ${LOCK_THRESHOLD}%`
      }}
    >
      <div ref={containerRef} className="flex flex-col gap-3.5">
        {/* Compact Status & Controls Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center px-2 py-1 rounded-md border text-[10px] font-mono font-medium whitespace-nowrap ${stateBadge.cls}`}
            >
              {stateBadge.label}
            </span>

            {manualRefraction !== null && (
              <span className="inline-flex items-center px-2 py-1 rounded-md border bg-cyan-500/15 border-cyan-500/35 text-cyan-300 text-[10px] font-mono">
                {isIntuitive ? 'Preview mode' : 'Sandbox Preview'}
              </span>
            )}

            {(streakSec > 0 || bestStreakSec > 0) && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-mono tabular-nums ${
                  streakSec > 0
                    ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                    : isDarkMode
                      ? 'bg-slate-900/50 border-slate-800 text-slate-400'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}
              >
                <Award size={11} />
                <span>
                  {streakSec > 0 ? `${isIntuitive ? 'Still for' : 'Locked'} ${streakSec}s` : `${isIntuitive ? 'Longest calm' : 'Best Lock'} ${bestStreakSec}s`}
                  {streakSec > 0 && bestStreakSec > streakSec ? ` · Best ${bestStreakSec}s` : ''}
                </span>
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowInspector(v => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              showInspector || chimeOnLock || manualRefraction !== null
                ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                : isDarkMode
                  ? 'bg-slate-900/60 border-slate-800 text-slate-300 hover:text-white'
                  : 'bg-slate-100 border-slate-200 text-slate-700 hover:text-slate-900'
            }`}
            aria-expanded={showInspector}
          >
            <SlidersHorizontal size={12} />
            <span>{isIntuitive ? 'Chime & Preview' : 'Inspector & Chime'}</span>
          </button>
        </div>

        {/* Collapsible Chime & Sandbox Refraction Inspector Drawer */}
        {showInspector && (
          <div
            className={`rounded-lg border px-3.5 py-3 flex flex-col gap-3 ${
              isDarkMode ? 'bg-slate-900/50 border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col">
                <span className="text-xs font-medium text-slate-200">
                  {isIntuitive ? 'Stillness chime' : '528 Hz Stillness Lock Chime'}
                </span>
                <span className="text-[10px] text-slate-400">
                  {isIntuitive
                    ? `Plays a soft tone when you stay ${LOCK_THRESHOLD}% still, so you can keep your eyes closed.`
                    : `Plays a soft crystal tone whenever stillness holds ≥ ${LOCK_THRESHOLD}% (eyes-closed ready).`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !chimeOnLock;
                  setChimeOnLock(next);
                  if (next) {
                    sensoryCueEngine.playChime('crystal', { freqHz: 528 });
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                  chimeOnLock
                    ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                    : isDarkMode
                      ? 'border-slate-700 text-slate-300 hover:text-white'
                      : 'border-slate-300 text-slate-700'
                }`}
              >
                {chimeOnLock ? <Bell size={12} /> : <BellOff size={12} />}
                <span>{chimeOnLock ? (isIntuitive ? 'Chime on' : 'Chime Active') : isIntuitive ? 'Turn chime on' : 'Enable Chime'}</span>
              </button>
            </div>

            <div className="border-t border-slate-800/60 pt-2.5 flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                <span>
                  {isIntuitive ? 'Stillness Preview Slider' : 'Refraction Sandbox'}{' '}
                  {manualRefraction !== null ? (isIntuitive ? '(you are moving it)' : '(Manual Override)') : isIntuitive ? '(following you live)' : '(Live Sensor)'}
                </span>
                {manualRefraction !== null && (
                  <button
                    type="button"
                    onClick={() => setManualRefraction(null)}
                    className="flex items-center gap-1 text-cyan-400 hover:text-cyan-300"
                  >
                    <RotateCcw size={11} /> {isIntuitive ? 'Back to live' : 'Return to Live'}
                  </button>
                )}
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={Math.round(refraction)}
                onChange={e => setManualRefraction(parseFloat(e.target.value))}
                className="w-full accent-amber-400 cursor-pointer"
              />
            </div>
          </div>
        )}

        {/* Superfluid 60 FPS Zero-Point Stillness Well Canvas */}
        <div
          className={`w-full h-56 rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <CanvasStage
            mode="continuous"
            maxFps={60}
            onDraw={handleDraw}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel={isIntuitive ? 'A pond that goes calm as your body and heart get still' : 'Superfluid diastolic zero-point stillness well and mechanical rest-point visualizer'}
          />
        </div>

        {/* Lens-Adaptive Readouts */}
        {isIntuitive ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <MetricReadout
              label="Stillness"
              value={isCalibrating ? '--' : Math.round(vacuumScore)}
              unit={isCalibrating ? undefined : '%'}
              sublabel={stateBadge.label}
              accentColor={stateBadge.accent}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Rest Pause"
              value={diastoleMs > 0 ? diastoleMs : '--'}
              unit={diastoleMs > 0 ? 'ms' : undefined}
              sublabel="Quiet gap between beats"
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Calm Streak"
              value={streakSec}
              unit="s"
              sublabel={
                bestStreakSec > 0
                  ? `Session best: ${bestStreakSec}s`
                  : `Hold ≥ ${LOCK_THRESHOLD}% to lock`
              }
              accentColor={streakSec > 0 ? '#fbbf24' : undefined}
              isDarkMode={isDarkMode}
            />
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            <MetricReadout
              label="Stillness Index"
              value={isCalibrating ? '--' : Math.round(vacuumScore)}
              unit={isCalibrating ? undefined : '%'}
              tooltip="Composite Zero-Point Stillness = (Electrical TP Stillness × Mechanical ACC Stillness) / 100. Values ≥ 82% trigger Golden Stillness Lock."
              sublabel={stateBadge.label}
              accentColor={stateBadge.accent}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Diastolic Floor"
              value={isCalibrating ? '--' : noiseUv.toFixed(1)}
              unit={isCalibrating ? undefined : 'µV'}
              tooltip="Linearly detrended RMS electrical noise across the rate-adapted Bazett TP segment (T-wave end to next P-wave onset), isolating EMG/muscle noise from slow breathing wander."
              sublabel={diastoleMs > 0 ? `TP window ${diastoleMs} ms` : 'TP-segment RMS'}
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Mech Rest Points"
              value={mechStats.hasAcc ? mechStats.restPointsPerSec.toFixed(1) : '--'}
              unit={mechStats.hasAcc ? '/s' : undefined}
              tooltip="Zero-velocity turning points per second in the 4.5–9.5 Hz thoracic accelerometer band (~14/s corresponds to a ~7 Hz Bentov standing wave)."
              sublabel={mechStats.hasAcc ? `Peak ${mechStats.peakFreqHz.toFixed(2)} Hz` : 'Need ACC'}
              accentColor={
                mechStats.restPointsPerSec >= 11 && mechStats.restPointsPerSec <= 17
                  ? '#fbbf24'
                  : undefined
              }
              isDarkMode={isDarkMode}
            />
            <MetricReadout
              label="Refraction Drift"
              value={isCalibrating ? '--' : Math.round(refraction)}
              unit={isCalibrating ? undefined : '%'}
              tooltip="Normalized TP-segment electrical dispersion (0% = completely flat isoelectric baseline; 100% = ≥50 µV EMG turbulence)."
              sublabel={
                bestStreakSec > 0
                  ? `Gate ${metrics.phase} · Best ${bestStreakSec}s`
                  : `Gate ${metrics.phase}`
              }
              accentColor={stateBadge.accent}
              isDarkMode={isDarkMode}
            />
          </div>
        )}

        <DualLensPanel
          classicalTitle="TP-Segment Electrical Stillness & Thoracic Turning Points"
          classicalBody="Combines linearly detrended ventricular diastolic ECG quietness (rate-adapted Bazett TP-segment microvolt RMS between T-wave end and the next P-wave) with real-time 4.5–9.5 Hz thoracic accelerometer zero-velocity turning points. Low microvolt RMS indicates relaxed thoracic musculature; ~14 turning points/sec corresponds to a ~7 Hz sinusoidal chest-wall oscillation."
          classicalFormula="Stillness = (100 − Drift_TP) × (100 − Noise_ACC) / 100 · QT ≈ 390·√RR"
          frontierTitle="Bentov Mechanical Rest-Point & Isoelectric Ground State"
          frontierBody="In Itzhak Bentov's pendulum mechanics (Ch. 3), a pure ~7 Hz aortic standing wave brings the body-brain system to instantaneous zero velocity roughly 14 times per second at each turning point. Pairing diastolic electrical quietness with rhythmic mechanical rest points models the synchronous stillness window explored in contemplative biofeedback."
          frontierCitation="Bentov (1977) Ch. 3 · Oschman & Oschman (2015) Ground-State Stillness"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
