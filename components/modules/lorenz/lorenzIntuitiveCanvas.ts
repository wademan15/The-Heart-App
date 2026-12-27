import type { CanvasDrawContext } from '../../shared/CanvasStage';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives';
import type { TakensState } from '../../../services/takensAnalytics.ts';
import { fade, getChartColors, setChartFont } from '../../../services/chartColors.ts';

export interface LorenzIntuitiveSummaryInput {
  ready: boolean;
  state: TakensState;
  d2: number | null;
  predictability: number;
  lle: number | null;
  netInfoFlow?: number;
  infoFlowReady?: boolean;
  sqiGated: boolean;
  isStale: boolean;
  isDerivedRr: boolean;
}

export interface LorenzIntuitiveSummary {
  ready: boolean;
  loopClarityPct: number | null;
  tierLabel: string;
  tierTone: 'teal' | 'sky' | 'amber' | 'slate';
  shapeCharacter: string;
  shapeSub: string;
  nextBeatFlowValue: string;
  nextBeatFlowSub: string;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : lo;

export function computeLorenzIntuitiveSummary(
  input: LorenzIntuitiveSummaryInput
): LorenzIntuitiveSummary {
  const {
    ready: rawReady,
    state,
    d2,
    predictability,
    lle,
    netInfoFlow,
    infoFlowReady,
    sqiGated,
    isStale,
    isDerivedRr
  } = input;

  const ready =
    rawReady &&
    state !== 'CALIBRATING' &&
    d2 !== null &&
    Number.isFinite(d2) &&
    Number.isFinite(predictability) &&
    !sqiGated &&
    !isStale &&
    !isDerivedRr;

  const predScore = ready ? clamp(predictability * 100, 0, 100) : 0;
  const d2FoldScore = ready ? clamp(((2.8 - (d2 ?? 2.8)) / 1.7) * 100, 0, 100) : 0;
  const loopClarityPct = ready ? clamp(Math.round(0.58 * predScore + 0.42 * d2FoldScore), 0, 100) : null;

  const tierLabel =
    loopClarityPct === null
      ? isDerivedRr
        ? 'Beat Rate Only'
        : sqiGated && rawReady
          ? 'Adjust Strap'
          : 'Warming Up'
      : state === 'ORBIT'
        ? 'Smooth Ring'
        : state === 'STRUCTURED'
          ? 'Flexible Loop'
          : 'Open Cloud';

  const tierTone: LorenzIntuitiveSummary['tierTone'] =
    loopClarityPct === null
      ? isDerivedRr || (sqiGated && rawReady)
        ? 'amber'
        : 'slate'
      : state === 'ORBIT'
        ? 'teal'
        : state === 'STRUCTURED'
          ? 'sky'
          : 'amber';

  const shapeCharacter = !ready
    ? 'Gathering Beats'
    : state === 'ORBIT'
      ? 'Smooth Breathing Ring'
      : state === 'STRUCTURED'
        ? 'Flexible Folded Path'
        : 'Open Loose Cloud';

  const shapeSub = !ready
    ? 'Building your 3D rhythm loop'
    : state === 'ORBIT'
      ? 'Beats trace a clean repeating ring'
      : state === 'STRUCTURED'
        ? 'Healthy blend of order and give'
        : 'Varied path with loose repeats';

  const nextBeatFlowValue = ready ? `${Math.round(predScore)}% predictable` : '--';
  let nextBeatFlowSub = 'Waiting for steady beat flow';
  if (ready) {
    if (infoFlowReady && typeof netInfoFlow === 'number' && Number.isFinite(netInfoFlow)) {
      nextBeatFlowSub = netInfoFlow < -0.05 ? 'Settling inward' : netInfoFlow > 0.05 ? 'Branching outward' : 'Steady loop';
    } else if (lle !== null && Number.isFinite(lle)) {
      nextBeatFlowSub = lle < 0.08 ? 'Settling inward' : lle > 0.25 ? 'Branching outward' : 'Steady loop';
    } else {
      nextBeatFlowSub = 'Steady loop';
    }
  }

  return {
    ready,
    loopClarityPct,
    tierLabel,
    tierTone,
    shapeCharacter,
    shapeSub,
    nextBeatFlowValue,
    nextBeatFlowSub
  };
}

export function buildLorenzIntuitiveCoaching(args: {
  summary: LorenzIntuitiveSummary;
  beatsAvailable: number;
  minBeats: number;
  warmupPct: number;
  hasSignal: boolean;
  sqiGated: boolean;
  isStale: boolean;
  isDerivedRr: boolean;
  pacerRunning: boolean;
}): IntuitiveLiveCoaching {
  const {
    summary,
    beatsAvailable,
    minBeats,
    hasSignal,
    sqiGated,
    isStale,
    isDerivedRr,
    pacerRunning
  } = args;

  if (isDerivedRr) {
    return {
      tone: 'amber',
      text: 'Your sensor sends averaged heart speed rather than individual beat gaps — connect a beat-timing chest strap for 3D rhythm shapes.'
    };
  }
  if (sqiGated && beatsAvailable >= minBeats) {
    return {
      tone: 'amber',
      text: 'Extra movement or strap noise detected — sit still briefly while shape updates and outline saving pause.'
    };
  }
  if (isStale) {
    return {
      tone: 'neutral',
      text: 'Heartbeat stream paused briefly — check strap contact to continue tracing your 3D loop.'
    };
  }
  if (!hasSignal) {
    return {
      tone: 'neutral',
      text: 'Connect a strap or run demo mode to watch three consecutive heartbeats fold into a live 3D ribbon.'
    };
  }
  if (!summary.ready) {
    return {
      tone: 'sky',
      text: `Gathering heartbeats (${Math.min(beatsAvailable, minBeats)} of ${minBeats}) to unlock your full Rhythm Loop Clarity score.`
    };
  }
  if (summary.shapeCharacter === 'Smooth Breathing Ring') {
    return {
      tone: 'teal',
      text: 'Smooth slow breathing gathered your rhythm into one clean, repeating ring.'
    };
  }
  if (pacerRunning) {
    return {
      tone: 'sky',
      text: 'Follow the 6/min Breath Guide — watch the loose cloud fold inward into a calmer loop.'
    };
  }
  return {
    tone: summary.shapeCharacter === 'Open Loose Cloud' ? 'amber' : 'sky',
    text: 'Slow 6-breaths-per-minute breathing gently gathers the scattered cloud into one smooth looping ring.'
  };
}

export function drawLorenzClarityDialCanvas(
  frame: CanvasDrawContext,
  opts: {
    pct: number | null;
    warmupPct: number;
    tierTone: LorenzIntuitiveSummary['tierTone'];
    isDarkMode: boolean;
  }
): void {
  const { ctx, width: w, height: h } = frame;
  const { pct, warmupPct, tierTone, isDarkMode: _isDarkMode } = opts;
  ctx.clearRect(0, 0, w, h);

  const c = getChartColors();
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.max(46, Math.min(w, h) * 0.39);
  const trackWidth = Math.max(9, r * 0.16);

  ctx.save();
  // Base circle track
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = c.track;
  ctx.lineWidth = trackWidth;
  ctx.stroke();

  const progress = pct !== null ? clamp(pct / 100, 0, 1) : clamp(warmupPct / 100, 0, 1);
  const startAngle = -Math.PI / 2;
  const endAngle = startAngle + Math.PI * 2 * Math.max(0.02, progress);

  const arcColor =
    pct === null
      ? c.muted
      : tierTone === 'teal'
        ? c.heart
        : tierTone === 'sky'
          ? c.heartSoft
          : tierTone === 'amber'
            ? c.attention
            : c.muted;

  const grad = ctx.createLinearGradient(cx - r, cy + r, cx + r, cy - r);
  grad.addColorStop(0, fade(arcColor, 0.55));
  grad.addColorStop(1, arcColor);

  ctx.beginPath();
  ctx.arc(cx, cy, r, startAngle, endAngle);
  ctx.strokeStyle = grad;
  ctx.lineWidth = trackWidth;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = c.ink;
  setChartFont(ctx, Math.max(10, Math.round(r * 0.56)), 'number', 700);
  ctx.fillText(pct !== null ? `${pct}%` : '--', cx, cy - r * 0.08);

  ctx.fillStyle = c.muted;
  setChartFont(ctx, Math.max(10, Math.round(r * 0.145)), 'body', 600);
  ctx.fillText(pct !== null ? 'LOOP CLARITY' : `${Math.round(warmupPct)}% READY`, cx, cy + r * 0.28);
  ctx.restore();
}
