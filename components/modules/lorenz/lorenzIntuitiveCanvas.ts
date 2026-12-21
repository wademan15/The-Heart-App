import type { CanvasDrawContext } from '../../shared/CanvasStage';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives';
import type { TakensState } from '../../../services/takensAnalytics.ts';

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
  const { ctx, width: w, height: h, elapsed } = frame;
  const { pct, warmupPct, tierTone, isDarkMode } = opts;
  ctx.clearRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2;
  const r = Math.max(46, Math.min(w, h) * 0.39);
  const trackWidth = Math.max(9, r * 0.16);

  ctx.save();
  // Subtle tilted orbital ring for 3D shape motif
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.35 + Math.sin(elapsed * 0.45) * 0.08);
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 1.12, r * 0.44, 0, 0, Math.PI * 2);
  ctx.strokeStyle = isDarkMode ? 'rgba(56,189,248,0.18)' : 'rgba(2,132,199,0.16)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  // Base circle track
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = isDarkMode ? 'rgba(51,65,85,0.45)' : 'rgba(203,213,225,0.9)';
  ctx.lineWidth = trackWidth;
  ctx.stroke();

  const progress = pct !== null ? clamp(pct / 100, 0, 1) : clamp(warmupPct / 100, 0, 1);
  const startAngle = -Math.PI / 2;
  const endAngle = startAngle + Math.PI * 2 * Math.max(0.02, progress);

  const grad = ctx.createLinearGradient(cx - r, cy + r, cx + r, cy - r);
  if (pct === null) {
    grad.addColorStop(0, isDarkMode ? '#38bdf8' : '#0284c7');
    grad.addColorStop(1, isDarkMode ? '#64748b' : '#94a3b8');
  } else if (tierTone === 'amber') {
    grad.addColorStop(0, isDarkMode ? '#f59e0b' : '#d97706');
    grad.addColorStop(1, isDarkMode ? '#fbbf24' : '#f59e0b');
  } else if (tierTone === 'sky') {
    grad.addColorStop(0, isDarkMode ? '#38bdf8' : '#0284c7');
    grad.addColorStop(1, isDarkMode ? '#2dd4bf' : '#0d9488');
  } else {
    grad.addColorStop(0, isDarkMode ? '#2dd4bf' : '#0d9488');
    grad.addColorStop(1, isDarkMode ? '#38bdf8' : '#0284c7');
  }

  ctx.beginPath();
  ctx.arc(cx, cy, r, startAngle, endAngle);
  ctx.strokeStyle = grad;
  ctx.lineWidth = trackWidth;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isDarkMode ? '#f1f5f9' : '#0f172a';
  ctx.font = `700 ${Math.round(r * 0.56)}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(pct !== null ? `${pct}%` : '--', cx, cy - r * 0.08);

  ctx.fillStyle = isDarkMode ? '#94a3b8' : '#475569';
  ctx.font = `600 ${Math.max(10, Math.round(r * 0.145))}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(pct !== null ? 'LOOP CLARITY' : `${Math.round(warmupPct)}% READY`, cx, cy + r * 0.28);
  ctx.restore();
}
