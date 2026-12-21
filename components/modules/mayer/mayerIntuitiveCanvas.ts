/**
 * Pure telemetry transforms & 60 fps canvas renderers for the Mayer Wave
 * Intuitive Bento Dashboard (`10-Second Wave Lock`).
 *
 * Strictly zero DOM/window side effects at import time so Node unit tests import it cleanly.
 */

import { glide } from '../../../services/superfluidSpectrum.ts';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives.tsx';

export interface WaveLockProgressSummary {
  syncPct: number | null;
  statusLabel: 'Locked In' | 'Building Wave' | 'Warming Up' | 'Settling';
  swingTierLabel: string;
}

export interface MayerIntuitiveAnimState {
  sync: number;
  orbVol: number;
  glow: number;
  primed: boolean;
}

export function createMayerIntuitiveAnimState(): MayerIntuitiveAnimState {
  return {
    sync: 0,
    orbVol: 0.45,
    glow: 0,
    primed: false
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
}

export function computeWaveLockProgress(params: {
  hasData: boolean;
  signalNoisy: boolean;
  isStale: boolean;
  isWarmingUp: boolean;
  warmupPct: number;
  lockScore: number;
  locked: boolean;
  swingBpm: number;
}): WaveLockProgressSummary {
  const { hasData, signalNoisy, isStale, isWarmingUp, lockScore, locked, swingBpm } = params;

  const swingTierLabel =
    swingBpm >= 16
      ? 'Deep, calm wave'
      : swingBpm >= 9
        ? 'Steady wave'
        : swingBpm >= 4
          ? 'Gentle wave'
          : 'Building wave';

  if (!hasData || signalNoisy || isStale) {
    return {
      syncPct: null,
      statusLabel: 'Settling',
      swingTierLabel: !hasData || signalNoisy || isStale ? 'Waiting for clean beats' : swingTierLabel
    };
  }

  if (isWarmingUp) {
    return {
      syncPct: null,
      statusLabel: 'Warming Up',
      swingTierLabel: swingBpm >= 4 ? swingTierLabel : 'Gathering wave'
    };
  }

  const syncPct = Math.round(clamp(lockScore, 0, 100));
  const statusLabel: WaveLockProgressSummary['statusLabel'] = locked
    ? 'Locked In'
    : syncPct >= 38
      ? 'Building Wave'
      : 'Settling';

  return {
    syncPct,
    statusLabel,
    swingTierLabel
  };
}

export function buildMayerIntuitiveCoachingLine(params: {
  hasData: boolean;
  signalNoisy: boolean;
  isStale: boolean;
  finderActive: boolean;
  finderStepIdx: number;
  finderTotalSteps: number;
  finderStepRate: number;
  finderIsScoring: boolean;
  finderLiveSwing: number;
  isWarmingUp: boolean;
  warmupLeftSec: number;
  locked: boolean;
  lockScore: number;
  phaseDeg: number | null;
  blindFlightActive: boolean;
  unassistedStreakSec: number;
  isGuidedActive: boolean;
  targetPaceBpm: number;
}): IntuitiveLiveCoaching {
  const {
    hasData,
    signalNoisy,
    isStale,
    finderActive,
    finderStepIdx,
    finderTotalSteps,
    finderStepRate,
    finderIsScoring,
    finderLiveSwing,
    isWarmingUp,
    warmupLeftSec,
    locked,
    lockScore,
    phaseDeg,
    blindFlightActive,
    unassistedStreakSec,
    isGuidedActive,
    targetPaceBpm
  } = params;

  if (!hasData) {
    return {
      tone: 'neutral',
      text: 'Connect your chest strap (or turn on Demo mode) to track your 10-second calm wave.'
    };
  }
  if (signalNoisy) {
    return {
      tone: 'amber',
      text: 'Signal noise detected — adjust your chest strap and stay still briefly. Streaks and bests are paused until beats settle.'
    };
  }
  if (isStale) {
    return {
      tone: 'neutral',
      text: 'Waiting for fresh heartbeats — holding your last wave reading.'
    };
  }
  if (finderActive) {
    return {
      tone: finderIsScoring ? 'teal' : 'sky',
      text: finderIsScoring
        ? `Pace check ${finderStepIdx + 1} of ${finderTotalSteps} (${finderStepRate.toFixed(1)}/min) — scoring your heart wave (${finderLiveSwing.toFixed(1)} bpm swing).`
        : `Pace check ${finderStepIdx + 1} of ${finderTotalSteps} (${finderStepRate.toFixed(1)}/min) — settling in, let your exhale lengthen naturally.`
    };
  }
  if (isWarmingUp) {
    return {
      tone: 'sky',
      text: `Gathering clean heartbeats — ${warmupLeftSec} seconds until your first full 10-second wave reading.`
    };
  }
  if (locked) {
    if (blindFlightActive) {
      const m = Math.floor(unassistedStreakSec / 60);
      const s = Math.max(0, Math.floor(unassistedStreakSec % 60));
      return {
        tone: 'teal',
        text: `Locked in by feel (${m}:${String(s).padStart(2, '0')} unassisted) — ride the slow calm wave effortlessly.`
      };
    }
    if (phaseDeg !== null && Math.abs(phaseDeg) <= 30) {
      return {
        tone: 'teal',
        text: 'Locked into your 10-second calm wave — your heart and breath are rising and falling together.'
      };
    }
    return {
      tone: 'teal',
      text: `Locked into your 10-second calm wave (${Math.round(lockScore)}%) — keep breathing gently and evenly.`
    };
  }
  if (isGuidedActive) {
    return {
      tone: lockScore >= 42 ? 'sky' : 'neutral',
      text:
        lockScore >= 42
          ? 'Your wave is lining up — keep each exhale unhurried and slightly longer than each inhale.'
          : 'Follow the breathing guide softly — relax your shoulders and let your heart rate follow the curve.'
    };
  }
  return {
    tone: 'neutral',
    text: `Start the ${targetPaceBpm.toFixed(1)}/min breathing guide below (or Find My Pace) to sync with your 10-second wave.`
  };
}

export interface MayerWaveOrbLinkedState {
  volume: number;
  phaseLabel: string;
  metaText: string;
}

export function drawMayerWaveLockOrb(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dt: number;
  nowMs: number;
  anim: MayerIntuitiveAnimState;
  linked: MayerWaveOrbLinkedState | null;
  hasData: boolean;
  signalNoisy: boolean;
  isStale: boolean;
  isWarmingUp: boolean;
  warmupPct: number;
  lockScore: number;
  locked: boolean;
  finderActive: boolean;
  finderProgress01: number;
  finderIsScoring: boolean;
  finderRemText: string;
  chestRespBpm: number;
  savedPaceBpm: number | null;
  blindFadeAlpha: number;
  isDarkMode: boolean;
}): void {
  const {
    ctx,
    width,
    height,
    dt,
    nowMs,
    anim,
    linked,
    hasData,
    signalNoisy,
    isStale,
    isWarmingUp,
    warmupPct,
    lockScore,
    locked,
    finderActive,
    finderProgress01,
    finderIsScoring,
    finderRemText,
    chestRespBpm,
    savedPaceBpm,
    blindFadeAlpha,
    isDarkMode
  } = params;

  ctx.clearRect(0, 0, width, height);

  const cx = width / 2;
  const cy = height / 2;
  const rOuter = Math.max(46, Math.min(width, height) / 2 - 14);
  const rBreathMax = rOuter - 12;

  const targetSync =
    hasData && !signalNoisy && !isStale
      ? finderActive
        ? clamp(finderProgress01 * 100, 0, 100)
        : isWarmingUp
          ? clamp(warmupPct, 0, 100)
          : clamp(lockScore, 0, 100)
      : 0;

  const hasChest = chestRespBpm >= 3 && chestRespBpm <= 30;
  const ambientCycleSec = hasChest ? 60 / chestRespBpm : 10;
  const idleVol = 0.5 - 0.5 * Math.cos((nowMs / 1000) * ((2 * Math.PI) / ambientCycleSec));
  const targetVol = linked ? clamp(linked.volume, 0, 1) : 0.25 + 0.45 * idleVol;
  const targetGlow = locked && hasData && !signalNoisy && !isStale ? 1 : 0;

  if (!anim.primed) {
    anim.sync = targetSync;
    anim.orbVol = targetVol;
    anim.glow = targetGlow;
    anim.primed = true;
  } else {
    anim.sync = glide(anim.sync, targetSync, 4.0, dt);
    anim.orbVol = glide(anim.orbVol, targetVol, 8.0, dt);
    anim.glow = glide(anim.glow, targetGlow, 3.0, dt);
  }

  const trackCol = isDarkMode ? 'rgba(148,163,184,0.18)' : 'rgba(15,23,42,0.11)';
  const accentTeal = isDarkMode ? '#2dd4bf' : '#0d9488';
  const accentSky = isDarkMode ? '#38bdf8' : '#0284c7';
  const accentAmber = isDarkMode ? '#fbbf24' : '#d97706';
  const inkStrong = isDarkMode ? '#f1f5f9' : '#0f172a';
  const inkSub = isDarkMode ? '#94a3b8' : '#475569';

  const ringColor = signalNoisy
    ? accentAmber
    : finderActive
      ? finderIsScoring
        ? accentTeal
        : accentSky
      : locked
        ? accentTeal
        : isWarmingUp
          ? accentSky
          : accentSky;

  // Background track ring
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.strokeStyle = trackCol;
  ctx.beginPath();
  ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
  ctx.stroke();

  // Active progress / sync arc
  const frac = clamp(anim.sync / 100, 0, 1);
  if (frac > 0.005) {
    ctx.save();
    ctx.globalAlpha = Math.max(0.28, blindFadeAlpha);
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, rOuter, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Soft lock glow halo
  if (anim.glow > 0.02) {
    const aura = ctx.createRadialGradient(cx, cy, rBreathMax * 0.2, cx, cy, rOuter);
    aura.addColorStop(
      0,
      isDarkMode
        ? `rgba(45,212,191,${(0.22 * anim.glow).toFixed(3)})`
        : `rgba(13,148,136,${(0.14 * anim.glow).toFixed(3)})`
    );
    aura.addColorStop(1, 'rgba(45,212,191,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
    ctx.fill();
  }

  // Living breathing orb
  const orbR = rBreathMax * (0.44 + 0.50 * anim.orbVol);
  ctx.save();
  ctx.globalAlpha = Math.max(0.18, blindFadeAlpha);
  const orbGrad = ctx.createRadialGradient(cx, cy - orbR * 0.2, orbR * 0.1, cx, cy, orbR);
  if (locked) {
    orbGrad.addColorStop(0, isDarkMode ? 'rgba(45,212,191,0.32)' : 'rgba(13,148,136,0.22)');
    orbGrad.addColorStop(1, isDarkMode ? 'rgba(45,212,191,0.08)' : 'rgba(13,148,136,0.06)');
  } else if (signalNoisy) {
    orbGrad.addColorStop(0, isDarkMode ? 'rgba(251,191,36,0.26)' : 'rgba(217,119,6,0.18)');
    orbGrad.addColorStop(1, isDarkMode ? 'rgba(251,191,36,0.06)' : 'rgba(217,119,6,0.05)');
  } else {
    orbGrad.addColorStop(0, isDarkMode ? 'rgba(56,189,248,0.26)' : 'rgba(2,132,199,0.18)');
    orbGrad.addColorStop(1, isDarkMode ? 'rgba(56,189,248,0.06)' : 'rgba(2,132,199,0.05)');
  }
  ctx.fillStyle = orbGrad;
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, orbR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Crisp center readout
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (!finderActive && blindFadeAlpha < 0.3) {
    ctx.fillStyle = ringColor;
    ctx.font = '600 13px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('By Feel', cx, cy - 6);
    ctx.fillStyle = inkSub;
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText('Guide dimmed', cx, cy + 12);
    return;
  }

  let primaryText = '--';
  let subText = '10s Wave';

  if (finderActive) {
    primaryText = finderRemText;
    subText = linked ? linked.phaseLabel : finderIsScoring ? 'Scoring' : 'Settling';
  } else if (!hasData) {
    primaryText = '--';
    subText = 'Waiting';
  } else if (signalNoisy) {
    primaryText = 'Paused';
    subText = 'Adjust strap';
  } else if (isWarmingUp) {
    primaryText = `${Math.round(clamp(warmupPct, 0, 100))}%`;
    subText = linked ? linked.phaseLabel : 'Warming up';
  } else {
    primaryText = `${Math.round(clamp(lockScore, 0, 100))}%`;
    subText = linked
      ? linked.phaseLabel
      : hasChest
        ? `${chestRespBpm.toFixed(1)}/min`
        : savedPaceBpm
          ? `${savedPaceBpm.toFixed(1)}/min saved`
          : locked
            ? 'Locked in'
            : 'Wave sync';
  }

  ctx.fillStyle = inkStrong;
  ctx.font = '700 28px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(primaryText, cx, cy - 8);

  ctx.fillStyle = inkSub;
  ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText(subText, cx, cy + 16);
}
