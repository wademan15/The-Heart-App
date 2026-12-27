import type { CanvasDrawContext } from '../../shared/CanvasStage';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives';
import type { ZeroPointEvaluation, ZeroPointProvenance } from '../../../services/zeropointDsp.ts';
import { fade, getChartColors, setChartFont } from '../../../services/chartColors.ts';

const ZP_WARMUP_BEATS_LOCAL = 5;

export interface ZeroPointIntuitiveSummary {
  sensorUnsupported: boolean;
  ready: boolean;
  restStillnessPct: number | null;
  quietPauseSharePct: number;
  warmupPct: number;
  tierLabel: string;
  tierTone: 'teal' | 'sky' | 'amber' | 'slate';
  windowValue: string;
  windowSub: string;
  streakValue: string;
  streakSub: string;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : lo;

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function computeZeroPointIntuitiveSummary(args: {
  evalState: ZeroPointEvaluation;
  provenance: ZeroPointProvenance;
  streakSec: number;
  bestDisplayStreak: number;
}): ZeroPointIntuitiveSummary {
  const { evalState, provenance, streakSec, bestDisplayStreak } = args;
  const sensorUnsupported =
    provenance.sourceMode === 'RR_ONLY_UNSUPPORTED' ||
    (evalState.lockState === 'NO_ECG' && provenance.sourceMode !== 'DISCONNECTED');

  const displayNumericReady =
    evalState.lockState !== 'DISCONNECTED' &&
    evalState.lockState !== 'NO_ECG' &&
    evalState.lockState !== 'WARMUP';

  const ready =
    displayNumericReady &&
    provenance.canMeasureEcg &&
    !provenance.isSqiGated &&
    !provenance.isStale &&
    !sensorUnsupported;

  const restStillnessPct = ready ? clamp(Math.round(evalState.vacuumScore), 0, 100) : null;
  const quietPauseSharePct = ready && evalState.diastoleDutyPct > 0
    ? clamp(Math.round(evalState.diastoleDutyPct), 0, 100)
    : 0;
  const warmupPct = sensorUnsupported
    ? 0
    : ready
      ? 100
      : clamp(Math.round(evalState.warmupProgress * 100), 0, 99);

  let tierLabel = 'Warming Up';
  let tierTone: ZeroPointIntuitiveSummary['tierTone'] = 'slate';
  if (restStillnessPct !== null) {
    if (restStillnessPct >= 82) {
      tierLabel = 'Deep Stillness';
      tierTone = 'teal';
    } else if (restStillnessPct >= 50) {
      tierLabel = 'Settling Quietly';
      tierTone = 'teal';
    } else {
      tierLabel = 'Active / Busy';
      tierTone = 'sky';
    }
  } else if (sensorUnsupported) {
    tierLabel = 'Raw Wave Needed';
    tierTone = 'amber';
  } else if (evalState.lockState === 'STALE') {
    tierLabel = 'Signal Paused';
    tierTone = 'amber';
  } else if (displayNumericReady && provenance.isSqiGated) {
    tierLabel = 'Adjust Strap';
    tierTone = 'amber';
  } else if (evalState.lockState === 'HIGH_BPM') {
    tierLabel = 'Fast Pulse';
    tierTone = 'amber';
  }

  const windowValue = ready && evalState.diastoleMs > 0 ? `${Math.round(evalState.diastoleMs)} ms` : '--';
  const windowSub =
    ready && evalState.diastoleDutyPct > 0
      ? `${Math.round(evalState.diastoleDutyPct)}% of every beat is quiet rest`
      : sensorUnsupported
        ? 'Needs Polar H10 heart wave'
        : 'Quiet gap between beats';

  const streakValue = fmtDuration(streakSec);
  const streakSub = bestDisplayStreak > 0 ? `Best: ${fmtDuration(bestDisplayStreak)}` : 'Hold 82%+ for Deep Stillness';

  return {
    sensorUnsupported,
    ready,
    restStillnessPct,
    quietPauseSharePct,
    warmupPct,
    tierLabel,
    tierTone,
    windowValue,
    windowSub,
    streakValue,
    streakSub
  };
}

export function buildZeroPointIntuitiveCoaching(args: {
  evalState: ZeroPointEvaluation;
  provenance: ZeroPointProvenance;
  summary: ZeroPointIntuitiveSummary;
  isFrozen: boolean;
  pacerRunning: boolean;
}): IntuitiveLiveCoaching {
  const { evalState, provenance, summary, isFrozen, pacerRunning } = args;

  if (summary.sensorUnsupported) {
    return {
      tone: 'amber',
      text: 'This sensor sends beat timing only — connect a Polar H10 chest strap to measure the quiet pause between beats.'
    };
  }
  if (isFrozen) {
    return {
      tone: 'sky',
      text: 'View paused for inspection — tap Resume to keep following your live stillness pond.'
    };
  }
  if (evalState.lockState === 'DISCONNECTED') {
    return {
      tone: 'neutral',
      text: 'Connect your Polar H10 chest strap or start Demo Mode to watch the quiet pause between heartbeats.'
    };
  }
  if (evalState.lockState === 'STALE') {
    return {
      tone: 'amber',
      text: 'Heart signal paused briefly — check strap fit so your stillness tracking resumes.'
    };
  }
  if (evalState.lockState === 'WARMUP') {
    const done = Math.max(0, ZP_WARMUP_BEATS_LOCAL - evalState.warmupBeatsRemaining);
    return {
      tone: 'sky',
      text: `Settling sensor (${done} of ${ZP_WARMUP_BEATS_LOCAL} beats) before measuring your quiet pause.`
    };
  }
  if (provenance.isSqiGated) {
    return {
      tone: 'amber',
      text: 'Extra static detected — soften your shoulders and check strap fit while streaks pause.'
    };
  }
  if (evalState.lockState === 'HIGH_BPM') {
    return {
      tone: 'amber',
      text: 'Heart rate is brisk right now — try a slow, unhurried out-breath to widen the quiet pause.'
    };
  }
  if ((summary.restStillnessPct ?? 0) >= 82) {
    return {
      tone: 'teal',
      text: 'Deep quiet pause between heartbeats — rest your attention easily right here.'
    };
  }
  if (pacerRunning) {
    return {
      tone: 'teal',
      text: 'Let each 5.5/m out-breath trail off gently to widen your quiet pause.'
    };
  }
  return {
    tone: 'teal',
    text: 'Soften your jaw and let each out-breath trail off gently to deepen stillness.'
  };
}

export function drawZeroPointStillnessDialCanvas(
  frame: CanvasDrawContext,
  opts: {
    pct: number | null;
    warmupPct: number;
    tierTone: ZeroPointIntuitiveSummary['tierTone'];
    isDarkMode: boolean;
    atGoal?: boolean;
  }
): void {
  const { ctx, width: w, height: h } = frame;
  const { pct, warmupPct, tierTone: _tierTone, isDarkMode: _isDarkMode, atGoal = false } = opts;
  ctx.clearRect(0, 0, w, h);

  const c = getChartColors();
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.max(42, Math.min(w, h) * 0.4);
  const trackW = Math.max(9, r * 0.16);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = c.track;
  ctx.lineWidth = trackW;
  ctx.stroke();

  const progress = pct !== null ? clamp(pct / 100, 0, 1) : clamp(warmupPct / 100, 0, 1);
  const start = -Math.PI / 2;
  const end = start + Math.PI * 2 * Math.max(0.02, progress);
  const levelColor = pct === null ? c.muted : pct < 50 ? c.attention : c.heart;
  const arcColor = pct === null ? c.muted : atGoal ? c.goal : levelColor;
  const grad = ctx.createLinearGradient(cx - r, cy + r, cx + r, cy - r);
  grad.addColorStop(0, fade(arcColor, 0.55));
  grad.addColorStop(1, arcColor);

  ctx.beginPath();
  ctx.arc(cx, cy, r, start, end);
  ctx.strokeStyle = grad;
  ctx.lineWidth = trackW;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = c.ink;
  setChartFont(ctx, Math.round(r * 0.56), 'number', 700);
  ctx.fillText(pct !== null ? `${pct}%` : '--', cx, cy - r * 0.09);

  ctx.fillStyle = c.muted;
  setChartFont(ctx, Math.max(10, Math.round(r * 0.13)), 'body', 600);
  ctx.fillText(pct !== null ? 'REST STILLNESS' : `${Math.round(warmupPct)}% READY`, cx, cy + r * 0.28);
  ctx.restore();
}
