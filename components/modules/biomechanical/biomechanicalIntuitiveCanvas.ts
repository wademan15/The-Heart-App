import type { CanvasDrawContext } from '../../shared/CanvasStage';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives';
import type { BiomechQualityState } from '../../../services/biomechanicalDsp.ts';
import type { BiomechSnapshot } from '../../../services/biomechanicsTracker.ts';

export interface BiomechanicalIntuitiveSummary {
  sensorMissing: boolean;
  ready: boolean;
  alignPct: number;
  quietPct: number;
  postureCalmPct: number | null;
  warmupPct: number;
  tierLabel: string;
  tierTone: 'teal' | 'sky' | 'amber' | 'slate';
  alignValue: string;
  alignSub: string;
  breathValue: string;
  breathSub: string;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : lo;

const fmtSigned = (v: number, d = 1): string => `${v >= 0 ? '+' : ''}${v.toFixed(d)}`;

export function computeBiomechanicalIntuitiveSummary(args: {
  quality: BiomechQualityState;
  snap: BiomechSnapshot | null;
  tilt: number | null;
  pitch: number | null;
  roll: number | null;
  referenced: boolean;
  isConnected?: boolean;
  isSimulating?: boolean;
  isStale: boolean;
}): BiomechanicalIntuitiveSummary {
  const { quality, snap, tilt, pitch, roll, referenced, isConnected, isSimulating, isStale } = args;
  const sensorMissing = Boolean(isConnected && !isSimulating && !quality.streamActive && !isStale);

  const ready =
    quality.streamActive &&
    quality.postureReady &&
    tilt !== null &&
    !quality.sqiDegraded &&
    !sensorMissing;

  const alignPct = ready && tilt !== null ? clamp(Math.round(100 - (Math.abs(tilt) / 14) * 100), 0, 100) : 0;
  const motionPenalty = ready && snap ? clamp((snap.motionMg - 4) * 1.6, 0, 100) : 0;
  const quietPct = ready ? clamp(Math.round(100 - motionPenalty), 0, 100) : 0;
  const postureCalmPct = ready ? clamp(Math.round(0.55 * alignPct + 0.45 * quietPct), 0, 100) : null;

  const warmupPct = sensorMissing
    ? 0
    : ready
      ? 100
      : clamp(Math.round(quality.postureWarmupPct), 0, 99);

  let tierLabel = 'Warming Up';
  let tierTone: BiomechanicalIntuitiveSummary['tierTone'] = 'slate';
  if (postureCalmPct !== null) {
    if (postureCalmPct >= 75) {
      tierLabel = 'Tall & Settled';
      tierTone = 'teal';
    } else if (postureCalmPct >= 48) {
      tierLabel = 'Balanced';
      tierTone = 'sky';
    } else {
      tierLabel = 'Drifting / Moving';
      tierTone = 'amber';
    }
  } else if (sensorMissing) {
    tierLabel = 'Needs Motion Strap';
    tierTone = 'amber';
  } else if (quality.postureReady && quality.sqiDegraded) {
    tierLabel = 'Adjust Strap';
    tierTone = 'amber';
  } else if (quality.motionGated) {
    tierLabel = 'Moving';
    tierTone = 'amber';
  } else if (isStale) {
    tierLabel = 'Signal Paused';
    tierTone = 'amber';
  }

  let alignValue = '--';
  let alignSub = sensorMissing
    ? 'Chest motion strap required'
    : 'Settling your posture level';
  if (ready && tilt !== null) {
    alignValue = `${tilt.toFixed(1)} deg lean`;
    const tonePrefix = tilt <= 4 ? 'Nicely upright' : tilt <= 8 ? 'Inside upright zone' : 'Leaning gently';
    if (pitch !== null && roll !== null) {
      alignSub = `${tonePrefix} · fwd ${fmtSigned(pitch)} · side ${fmtSigned(roll)}`;
    } else {
      alignSub = referenced ? `${tonePrefix} vs. your upright` : `${tonePrefix} vs. vertical`;
    }
  }

  let breathValue = '--';
  let breathSub = quality.streamActive
    ? 'Quiet breathing locks after ~20s'
    : 'Waiting for chest motion';
  if (quality.streamActive && quality.breathReady && snap?.breath.rateBpm != null) {
    breathValue = `${snap.breath.rateBpm.toFixed(1)} breaths/min`;
    const regPct = snap.breath.regularity != null ? Math.round(snap.breath.regularity * 100) : null;
    breathSub = regPct !== null ? `${regPct}% even chest rhythm` : 'Smooth chest breathing';
  }

  return {
    sensorMissing,
    ready,
    alignPct,
    quietPct,
    postureCalmPct,
    warmupPct,
    tierLabel,
    tierTone,
    alignValue,
    alignSub,
    breathValue,
    breathSub
  };
}

export function buildBiomechanicalIntuitiveCoaching(args: {
  quality: BiomechQualityState;
  tilt: number | null;
  referenced: boolean;
  summary: BiomechanicalIntuitiveSummary;
  holdActive: boolean;
  isStale: boolean;
}): IntuitiveLiveCoaching {
  const { quality, tilt, referenced, summary, holdActive, isStale } = args;

  if (summary.sensorMissing) {
    return {
      tone: 'amber',
      text: 'Posture & Motion needs a chest strap with motion sensing (Polar H10) to read your lean and breathing.'
    };
  }
  if (isStale) {
    return {
      tone: 'amber',
      text: 'Motion feed paused briefly — check your strap fit so the balance dot resumes.'
    };
  }
  if (!quality.streamActive) {
    return {
      tone: 'neutral',
      text: 'Connect your Polar H10 chest strap or start Demo Mode for live posture, breathing, and stillness.'
    };
  }
  if (!quality.postureReady) {
    return {
      tone: 'sky',
      text: `Settling your balance level (${Math.round(quality.postureWarmupPct)}%) — sit comfortably for a moment.`
    };
  }
  if (quality.sqiDegraded) {
    return {
      tone: 'amber',
      text: 'Extra movement or strap noise detected — stillness scoring pauses silently until contact settles.'
    };
  }
  if (quality.motionGated) {
    return {
      tone: 'amber',
      text: 'Take a breath and settle your shoulders — posture and breathing lock in as soon as you pause.'
    };
  }
  if (holdActive) {
    return {
      tone: 'teal',
      text: 'Stay quiet and follow easy breaths — stillness score updates silently.'
    };
  }
  if (tilt !== null && tilt > 8) {
    return {
      tone: 'amber',
      text: 'Gently lift your chest and stack your ribs over your hips to return to center.'
    };
  }
  if (!referenced) {
    return {
      tone: 'sky',
      text: 'Sit how you want to rest, then tap Set Upright in the top bar to save your center.'
    };
  }
  return {
    tone: 'teal',
    text: 'Spine tall and shoulders soft — your balance dot is resting inside your upright zone.'
  };
}

export function drawBiomechanicalStillnessDialCanvas(
  frame: CanvasDrawContext,
  opts: {
    pct: number | null;
    warmupPct: number;
    tierTone: BiomechanicalIntuitiveSummary['tierTone'];
    isDarkMode: boolean;
  }
): void {
  const { ctx, width: w, height: h, elapsed } = frame;
  const { pct, warmupPct, tierTone, isDarkMode } = opts;
  ctx.clearRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2;
  const r = Math.max(42, Math.min(w, h) * 0.4);
  const trackW = Math.max(9, r * 0.16);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = isDarkMode ? 'rgba(51,65,85,0.45)' : 'rgba(203,213,225,0.92)';
  ctx.lineWidth = trackW;
  ctx.stroke();

  // Gentle breathing inner ring
  const breath = 0.5 + 0.5 * Math.sin(elapsed * 0.63);
  ctx.beginPath();
  ctx.arc(cx, cy, r * (0.7 + breath * 0.08), 0, Math.PI * 2);
  ctx.strokeStyle = isDarkMode
    ? 'rgba(45,212,191,0.18)'
    : 'rgba(13,148,136,0.16)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const progress = pct !== null ? clamp(pct / 100, 0, 1) : clamp(warmupPct / 100, 0, 1);
  const start = -Math.PI / 2;
  const end = start + Math.PI * 2 * Math.max(0.02, progress);
  const grad = ctx.createLinearGradient(cx - r, cy + r, cx + r, cy - r);
  if (pct === null) {
    grad.addColorStop(0, isDarkMode ? '#38bdf8' : '#0284c7');
    grad.addColorStop(1, isDarkMode ? '#64748b' : '#94a3b8');
  } else if (tierTone === 'amber') {
    grad.addColorStop(0, isDarkMode ? '#f59e0b' : '#d97706');
    grad.addColorStop(1, isDarkMode ? '#fbbf24' : '#f59e0b');
  } else if (tierTone === 'sky') {
    grad.addColorStop(0, isDarkMode ? '#0ea5e9' : '#0284c7');
    grad.addColorStop(1, isDarkMode ? '#2dd4bf' : '#0d9488');
  } else {
    grad.addColorStop(0, isDarkMode ? '#2dd4bf' : '#0d9488');
    grad.addColorStop(1, isDarkMode ? '#38bdf8' : '#0284c7');
  }

  ctx.beginPath();
  ctx.arc(cx, cy, r, start, end);
  ctx.strokeStyle = grad;
  ctx.lineWidth = trackW;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isDarkMode ? '#f1f5f9' : '#0f172a';
  ctx.font = `700 ${Math.round(r * 0.56)}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(pct !== null ? `${pct}%` : '--', cx, cy - r * 0.09);

  ctx.fillStyle = isDarkMode ? '#94a3b8' : '#475569';
  ctx.font = `600 ${Math.max(10, Math.round(r * 0.13))}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(pct !== null ? 'UPRIGHT STILLNESS' : `${Math.round(warmupPct)}% READY`, cx, cy + r * 0.28);
  ctx.restore();
}
