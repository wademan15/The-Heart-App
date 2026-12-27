/**
 * Pure canvas & coaching helpers for ProvocativeReflexBattery (5-Min Reflex Check).
 * No JSX or DOM access at import time, so unit tests run cleanly under Node.
 */
import type { CanvasDrawContext } from '../../shared/CanvasStage';
import { breathSessionBridge } from '../../../services/breathSessionBridge.ts';

export type ReflexStepId =
  | 'deep_breath'
  | 'valsalva'
  | 'stand_30_15'
  | 'cold_face'
  | 'bellavere_sl';

export interface IntuitiveReflexStepMeta {
  id: ReflexStepId;
  shortTitle: string;
  title: string;
  durationSec: number;
  targetPlain: string;
  plainInstruction: string;
}

export const INTUITIVE_REFLEX_STEPS: ReadonlyArray<IntuitiveReflexStepMeta> = [
  {
    id: 'deep_breath',
    shortTitle: '1. Deep Breath',
    title: '1. Slow Deep Breathing',
    durationSec: 60,
    targetPlain: 'Aim for +15 bpm swing',
    plainInstruction: 'Breathe gently at 5s in / 5s out for 1 minute while sitting comfortably.'
  },
  {
    id: 'valsalva',
    shortTitle: '2. Breath Hold',
    title: '2. Gentle Breath-Hold Release',
    durationSec: 60,
    targetPlain: 'Bounce ratio above 1.20x',
    plainInstruction: 'Sit calm 10s, gently hold/press breath out 15s (never strain), then release & relax 35s.'
  },
  {
    id: 'stand_30_15',
    shortTitle: '3. Stand Up',
    title: '3. Sit-to-Stand Balance',
    durationSec: 60,
    targetPlain: 'Settle ratio above 1.04x',
    plainInstruction: 'Rest lying/seated for 15s, then stand up smoothly at 15s and stand relaxed.'
  },
  {
    id: 'cold_face',
    shortTitle: '4. Cool Face',
    title: '4. Cool Forehead Reflex',
    durationSec: 45,
    targetPlain: 'Drop of 6+ bpm',
    plainInstruction: 'Rest 10s, place a cool pack on your forehead/cheeks 25s (breathe normally), then remove.'
  },
  {
    id: 'bellavere_sl',
    shortTitle: '5. Lie Down',
    title: '5. Stand-to-Lie Settle',
    durationSec: 60,
    targetPlain: 'Settle ratio above 1.10x',
    plainInstruction: 'Stand quietly for 15s, then lie flat smoothly at 15s and relax through the settle.'
  }
];

export interface ReflexSubPhaseState {
  phaseKey: string;
  headline: string;
  subline: string;
  remainingSec: number;
  breathExpandFrac: number | null;
  tone: 'teal' | 'sky' | 'amber' | 'slate';
}

export interface ReflexIntuitiveOutcomeDisplay {
  statusLabel: string;
  metricSummary: string;
  tone: 'teal' | 'amber' | 'rose';
}

export interface ReflexCoachInput {
  hasLiveSignal: boolean;
  sqiGated: boolean;
  running: boolean;
  stepId: ReflexStepId;
  elapsedSec: number;
  completedCount: number;
  totalSteps: number;
}

export interface ReflexActionCoachCanvasInput {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  isDarkMode: boolean;
  hasLiveSignal: boolean;
  sqiGated: boolean;
  running: boolean;
  durationSec: number;
  elapsedSec: number;
  subPhase: ReflexSubPhaseState;
  bpm: number;
  elapsed: number;
}

export interface ReflexResponseCurveCanvasInput {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  isDarkMode: boolean;
  running: boolean;
  durationSec: number;
  points: ReadonlyArray<{ tSec: number; hrBpm: number }>;
  liveBpm: number;
  stepId: ReflexStepId;
  calm: CanvasDrawContext['calm'];
}

/**
 * Where the deep-breath step stands in its 5 s in, 5 s out cycle. The header pacer leads, so
 * the cue here and the pacer always turn together; the step's own timer fills in without it.
 */
export function deepBreathCycleSec(elapsedSec: number): number {
  const snap = breathSessionBridge.getSnapshot();
  if (snap?.isRunning) {
    const p = Math.max(0, Math.min(0.999, snap.progress));
    if (/inhale/i.test(snap.phaseLabel)) return p * 5;
    if (/full/i.test(snap.phaseLabel)) return 4.99;
    if (/exhale/i.test(snap.phaseLabel)) return 5 + p * 5;
    if (/empty/i.test(snap.phaseLabel)) return 9.99;
  }
  return elapsedSec % 10;
}

export function computeReflexSubPhase(
  stepId: ReflexStepId,
  elapsedSec: number,
  running: boolean
): ReflexSubPhaseState {
  if (!running) {
    const meta = INTUITIVE_REFLEX_STEPS.find(s => s.id === stepId) ?? INTUITIVE_REFLEX_STEPS[0];
    return {
      phaseKey: 'ready',
      headline: 'Ready',
      subline: meta.targetPlain,
      remainingSec: meta.durationSec,
      breathExpandFrac: null,
      tone: 'slate'
    };
  }

  if (stepId === 'deep_breath') {
    const cyc = deepBreathCycleSec(elapsedSec);
    const inhaling = cyc < 5;
    const rem = inhaling ? 5 - cyc : 10 - cyc;
    return {
      phaseKey: inhaling ? 'inhale' : 'exhale',
      headline: inhaling ? 'Breathe In' : 'Breathe Out',
      subline: `${Math.ceil(rem)}s · calm 6/min rhythm`,
      remainingSec: rem,
      breathExpandFrac: inhaling ? cyc / 5 : 1 - (cyc - 5) / 5,
      tone: inhaling ? 'sky' : 'teal'
    };
  }

  if (stepId === 'valsalva') {
    if (elapsedSec < 10) {
      return {
        phaseKey: 'base',
        headline: 'Sit Calmly',
        subline: `Gentle breath hold in ${Math.ceil(10 - elapsedSec)}s`,
        remainingSec: 10 - elapsedSec,
        breathExpandFrac: null,
        tone: 'slate'
      };
    }
    if (elapsedSec < 25) {
      return {
        phaseKey: 'strain',
        headline: 'Gentle Hold',
        subline: `Light pressure only · ${Math.ceil(25 - elapsedSec)}s`,
        remainingSec: 25 - elapsedSec,
        breathExpandFrac: 0.72,
        tone: 'amber'
      };
    }
    return {
      phaseKey: 'release',
      headline: 'Release & Relax',
      subline: `Breathe easy · ${Math.ceil(60 - elapsedSec)}s`,
      remainingSec: 60 - elapsedSec,
      breathExpandFrac: null,
      tone: 'teal'
    };
  }

  if (stepId === 'stand_30_15') {
    if (elapsedSec < 15) {
      return {
        phaseKey: 'rest',
        headline: 'Stay Seated / Lying',
        subline: `Stand up in ${Math.ceil(15 - elapsedSec)}s`,
        remainingSec: 15 - elapsedSec,
        breathExpandFrac: null,
        tone: 'sky'
      };
    }
    return {
      phaseKey: 'stand',
      headline: 'Stand Relaxed',
      subline: `Measuring settle · ${Math.ceil(60 - elapsedSec)}s`,
      remainingSec: 60 - elapsedSec,
      breathExpandFrac: null,
      tone: 'teal'
    };
  }

  if (stepId === 'cold_face') {
    if (elapsedSec < 10) {
      return {
        phaseKey: 'base',
        headline: 'Sit Calmly',
        subline: `Cool pack ready · ${Math.ceil(10 - elapsedSec)}s`,
        remainingSec: 10 - elapsedSec,
        breathExpandFrac: null,
        tone: 'slate'
      };
    }
    if (elapsedSec < 35) {
      return {
        phaseKey: 'cold',
        headline: 'Cool Pack On',
        subline: `Breathe naturally · ${Math.ceil(35 - elapsedSec)}s`,
        remainingSec: 35 - elapsedSec,
        breathExpandFrac: null,
        tone: 'sky'
      };
    }
    return {
      phaseKey: 'recover',
      headline: 'Pack Off · Relax',
      subline: `Settling · ${Math.ceil(45 - elapsedSec)}s`,
      remainingSec: 45 - elapsedSec,
      breathExpandFrac: null,
      tone: 'teal'
    };
  }

  if (elapsedSec < 15) {
    return {
      phaseKey: 'stand',
      headline: 'Stand Quietly',
      subline: `Lie flat in ${Math.ceil(15 - elapsedSec)}s`,
      remainingSec: 15 - elapsedSec,
      breathExpandFrac: null,
      tone: 'sky'
    };
  }
  return {
    phaseKey: 'lie',
    headline: 'Lie Flat & Relax',
    subline: `Measuring settle · ${Math.ceil(60 - elapsedSec)}s`,
    remainingSec: 60 - elapsedSec,
    breathExpandFrac: null,
    tone: 'teal'
  };
}

export function translateReflexStatusIntuitive(
  stepId: ReflexStepId,
  value: number,
  status: 'NORMAL' | 'BORDERLINE' | 'IMPAIRED'
): ReflexIntuitiveOutcomeDisplay {
  const statusLabel =
    status === 'NORMAL'
      ? 'Strong Response'
      : status === 'BORDERLINE'
        ? 'Moderate Response'
        : 'Light Shift · Retest Rested';
  const tone: 'teal' | 'amber' | 'rose' =
    status === 'NORMAL' ? 'teal' : status === 'BORDERLINE' ? 'amber' : 'rose';

  let metricSummary = `${value}`;
  if (stepId === 'deep_breath') metricSummary = `+${value.toFixed(0)} bpm breath swing`;
  else if (stepId === 'valsalva') metricSummary = `${value.toFixed(2)}x bounce ratio`;
  else if (stepId === 'stand_30_15') metricSummary = `${value.toFixed(2)}x stand recovery`;
  else if (stepId === 'cold_face') metricSummary = `-${value.toFixed(1)} bpm cooling drop`;
  else if (stepId === 'bellavere_sl') metricSummary = `${value.toFixed(2)}x lie-down settle`;

  return { statusLabel, metricSummary, tone };
}

export function buildReflexIntuitiveCoachingLine(input: ReflexCoachInput): {
  text: string;
  tone: 'teal' | 'sky' | 'amber' | 'slate' | 'rose';
} {
  if (!input.hasLiveSignal) {
    return {
      text: 'Connect your heart strap or turn on Demo mode to try the guided 5-step reflex checkup.',
      tone: 'slate'
    };
  }
  if (input.sqiGated) {
    return {
      text: 'Signal looks noisy right now — adjust your chest strap before scoring a checkup step.',
      tone: 'amber'
    };
  }
  if (input.running) {
    const sub = computeReflexSubPhase(input.stepId, input.elapsedSec, true);
    return {
      text: `${sub.headline}: ${sub.subline}`,
      tone: sub.tone
    };
  }
  if (input.completedCount >= input.totalSteps) {
    return {
      text: `All ${input.totalSteps} guided checks complete. Review your non-diagnostic scorecard below or repeat on a rested morning.`,
      tone: 'teal'
    };
  }
  if (input.completedCount > 0) {
    return {
      text: `${input.completedCount} of ${input.totalSteps} checks complete. Pick the next step or tap Start Check whenever ready.`,
      tone: 'teal'
    };
  }
  return {
    text: 'Five brief everyday checks showing how smoothly your heart speeds up and settles. Educational only — stop anytime.',
    tone: 'sky'
  };
}

export function drawReflexActionCoachCanvas({
  ctx,
  width,
  height,
  isDarkMode,
  hasLiveSignal,
  running,
  durationSec,
  elapsedSec,
  subPhase,
  bpm,
  elapsed
}: ReflexActionCoachCanvasInput): void {
  ctx.clearRect(0, 0, width, height);

  const cx = width * 0.5;
  const cy = height * 0.5;
  const baseR = Math.max(42, Math.min(width, height) * 0.35);

  const track = isDarkMode ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.10)';
  const textStrong = isDarkMode ? '#f1f5f9' : '#0f172a';
  const textMuted = isDarkMode ? '#94a3b8' : '#475569';

  const toneColor =
    subPhase.tone === 'teal'
      ? isDarkMode
        ? '#2dd4bf'
        : '#0d9488'
      : subPhase.tone === 'amber'
        ? isDarkMode
          ? '#fbbf24'
          : '#d97706'
        : subPhase.tone === 'sky'
          ? isDarkMode
            ? '#38bdf8'
            : '#0284c7'
          : isDarkMode
            ? '#94a3b8'
            : '#64748b';

  // Expanding breath/cue aura
  if (hasLiveSignal) {
    const breathScale =
      subPhase.breathExpandFrac != null
        ? 0.65 + subPhase.breathExpandFrac * 0.55
        : running
          ? 0.88 + Math.sin(elapsed * 2.4) * 0.08
          : 0.78;
    const auraR = baseR * breathScale * 1.15;
    const aura = ctx.createRadialGradient(cx, cy, 6, cx, cy, auraR);
    aura.addColorStop(
      0,
      subPhase.tone === 'amber'
        ? isDarkMode
          ? 'rgba(251,191,36,0.20)'
          : 'rgba(217,119,6,0.14)'
        : isDarkMode
          ? 'rgba(45,212,191,0.18)'
          : 'rgba(13,148,136,0.12)'
    );
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
    ctx.fill();
  }

  // Outer timer ring
  const startA = -Math.PI / 2;
  ctx.strokeStyle = track;
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
  ctx.stroke();

  const progress = running ? Math.max(0.02, Math.min(1, elapsedSec / Math.max(1, durationSec))) : 0;
  if (running) {
    ctx.strokeStyle = toneColor;
    ctx.lineCap = 'round';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(cx, cy, baseR, startA, startA + progress * Math.PI * 2);
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = textStrong;
  ctx.font = '700 20px ui-sans-serif, system-ui, -apple-system, sans-serif';
  ctx.fillText(hasLiveSignal ? subPhase.headline : 'No Signal', cx, cy - 2);

  ctx.fillStyle = running ? toneColor : textMuted;
  ctx.font = '600 12px ui-sans-serif, system-ui, -apple-system, sans-serif';
  const remainingTotal = Math.max(0, Math.ceil(durationSec - elapsedSec));
  ctx.fillText(
    running
      ? `${remainingTotal}s left`
      : hasLiveSignal
        ? `${bpm > 0 ? `${Math.round(bpm)} bpm now` : 'Ready'}`
        : 'Connect strap',
    cx,
    cy + 18
  );
  ctx.textAlign = 'left';
}

export function drawReflexResponseCurveCanvas({
  ctx,
  width,
  height,
  isDarkMode,
  running,
  durationSec,
  points,
  liveBpm,
  stepId,
  calm
}: ReflexResponseCurveCanvasInput): void {
  ctx.clearRect(0, 0, width, height);

  const padL = 34;
  const padR = 12;
  const padT = 18;
  const padB = 18;
  const w = Math.max(24, width - padL - padR);
  const h = Math.max(24, height - padT - padB);

  const grid = isDarkMode ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';
  const muted = isDarkMode ? '#94a3b8' : '#475569';
  const lineCol = isDarkMode ? '#2dd4bf' : '#0d9488';
  const fillTop = isDarkMode ? 'rgba(45,212,191,0.22)' : 'rgba(13,148,136,0.15)';
  const markerCol = isDarkMode ? 'rgba(251,191,36,0.55)' : 'rgba(217,119,6,0.55)';

  ctx.strokeStyle = grid;
  ctx.lineWidth = 1;
  ctx.strokeRect(padL, padT, w, h);

  // Subtle cue markers (e.g. stand / hold markers)
  const cuesSec =
    stepId === 'valsalva' || stepId === 'cold_face'
      ? [10, stepId === 'valsalva' ? 25 : 35]
      : stepId === 'stand_30_15' || stepId === 'bellavere_sl'
        ? [15]
        : [];
  for (const cueS of cuesSec) {
    const mx = padL + (cueS / Math.max(1, durationSec)) * w;
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = markerCol;
    ctx.beginPath();
    ctx.moveTo(mx, padT);
    ctx.lineTo(mx, padT + h);
    ctx.stroke();
    ctx.restore();
  }

  ctx.font = '10px ui-sans-serif, system-ui, -apple-system, sans-serif';
  ctx.fillStyle = muted;
  ctx.textAlign = 'left';
  ctx.fillText('0s', padL, height - 4);
  ctx.textAlign = 'right';
  ctx.fillText(`${durationSec}s`, padL + w, height - 4);

  if (points.length < 2) {
    ctx.textAlign = 'center';
    ctx.fillText(
      running
        ? 'Capturing live heartbeats for response curve...'
        : liveBpm > 0
          ? 'Press Start check to plot your live heart response curve'
          : 'Waiting for heartbeats...',
      padL + w * 0.5,
      padT + h * 0.5 + 3
    );
    ctx.textAlign = 'left';
    return;
  }

  let minHr = Infinity;
  let maxHr = -Infinity;
  for (const pt of points) {
    if (pt.hrBpm < minHr) minHr = pt.hrBpm;
    if (pt.hrBpm > maxHr) maxHr = pt.hrBpm;
  }
  const span = Math.max(16, (maxHr - minHr) * 1.25);
  const lo = Math.max(35, minHr - span * 0.12);
  const hi = lo + span;
  const mapX = (tSec: number) => padL + (Math.max(0, Math.min(durationSec, tSec)) / Math.max(1, durationSec)) * w;
  const mapY = (hr: number) => padT + h - ((Math.max(lo, Math.min(hi, hr)) - lo) / (hi - lo)) * h;

  ctx.fillStyle = muted;
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(hi)}`, padL - 4, padT + 9);
  ctx.fillText(`${Math.round(lo)}`, padL - 4, padT + h);
  ctx.textAlign = 'left';

  const grad = ctx.createLinearGradient(0, padT, 0, padT + h);
  grad.addColorStop(0, fillTop);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.beginPath();
  ctx.moveTo(mapX(points[0].tSec), padT + h);
  for (const pt of points) ctx.lineTo(mapX(pt.tSec), mapY(pt.hrBpm));
  ctx.lineTo(mapX(points[points.length - 1].tSec), padT + h);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = lineCol;
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < points.length; i++) {
    const px = mapX(points[i].tSec);
    const py = mapY(points[i].hrBpm);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  const head = points[points.length - 1];
  ctx.fillStyle = lineCol;
  ctx.beginPath();
  ctx.arc(mapX(head.tSec), mapY(head.hrBpm), 3.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = '600 10px ui-sans-serif, system-ui, -apple-system, sans-serif';
  ctx.fillStyle = lineCol;
  ctx.fillText(calm('speed', `Heart speed · ${Math.round(head.hrBpm)} bpm`), padL + 4, padT + 12);
}
