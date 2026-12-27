import type { CanvasDrawContext } from '../../shared/CanvasStage';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives';
import { fade, getChartColors, setChartFont } from '../../../services/chartColors.ts';
import type {
  ResilienceAnchorRecord,
  ResilienceDisplayState,
  ResilienceLogRecord,
  ResilienceQualityState
} from '../../../services/resilienceDsp.ts';
import type { CimvaCsdMetrics } from '../../../types.ts';

export const RESILIENCE_SCALE_LABELS = [
  'Beat-to-Beat',
  'Breath Wave',
  '10s Rhythm',
  '20s Flow',
  'Minute Tide'
] as const;

export interface ResilienceScaleBarItem {
  label: string;
  pct: number | null;
  value: number | null;
}

export interface ResilienceIntuitiveSummary {
  ready: boolean;
  adaptabilityScorePct: number | null;
  tierLabel: string;
  tierTone: 'teal' | 'sky' | 'amber' | 'slate';
  scaleBars: ResilienceScaleBarItem[];
  persistenceLabel: string;
  persistenceSub: string;
  elasticityLabel: string;
  elasticitySub: string;
  elasticityTone: 'teal' | 'sky' | 'amber' | 'slate';
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : lo;

export function mapCiToAdaptabilityPct(ci: number): number {
  return clamp(Math.round((ci / 7.5) * 88), 0, 100);
}

export function computeResilienceIntuitiveSummary(args: {
  display: ResilienceDisplayState;
  quality: ResilienceQualityState;
  cimvaCsd?: CimvaCsdMetrics;
  isDerivedRr: boolean;
}): ResilienceIntuitiveSummary {
  const { display, quality, cimvaCsd, isDerivedRr } = args;
  const ready =
    display.ci !== null &&
    quality.warmupStage === 'READY' &&
    quality.isSignalFresh &&
    !quality.sqiGated &&
    !isDerivedRr;

  const ciTerm = ready && display.ci !== null ? clamp((display.ci / 7.5) * 84, 0, 84) : 0;
  const persistenceBonus =
    ready && display.persistence !== null ? clamp((display.persistence + 0.08) * 80, 0, 16) : 0;
  const rawScore = Math.round(ciTerm + persistenceBonus);
  const adaptabilityScorePct = ready
    ? display.structured === false
      ? Math.min(42, clamp(rawScore, 0, 100))
      : clamp(rawScore, 0, 100)
    : null;

  const tierLabel =
    adaptabilityScorePct === null
      ? isDerivedRr
        ? 'Beat Rate Only'
        : quality.sqiGated && quality.warmupStage === 'READY'
          ? 'Adjust Strap'
          : 'Warming Up'
      : adaptabilityScorePct >= 72
        ? 'Rich & Flexible'
        : adaptabilityScorePct >= 45
          ? 'Steady Range'
          : 'One Simple Wave';

  const tierTone: ResilienceIntuitiveSummary['tierTone'] =
    adaptabilityScorePct === null
      ? isDerivedRr || (quality.sqiGated && quality.warmupStage === 'READY')
        ? 'amber'
        : 'slate'
      : adaptabilityScorePct >= 72
        ? 'teal'
        : adaptabilityScorePct >= 45
          ? 'sky'
          : 'sky';

  const scaleBars: ResilienceScaleBarItem[] = RESILIENCE_SCALE_LABELS.map((label, idx) => {
    const valid =
      !isDerivedRr &&
      quality.isSignalFresh &&
      Boolean(display.valid[idx]) &&
      Number.isFinite(display.entropy[idx]);
    const val = valid ? display.entropy[idx] : null;
    const pct = val !== null ? clamp(Math.round((val / 2.1) * 100), 0, 100) : null;
    return { label, pct, value: val };
  });

  let persistenceLabel = 'Settling';
  let persistenceSub = `Building 5-scale depth (${quality.validScales}/5)`;
  if (ready) {
    if (display.structured === false) {
      persistenceLabel = 'Low Structure';
      persistenceSub = 'Close to random order';
    } else if (display.persistence !== null && display.persistence >= 0 && display.persistenceSig) {
      persistenceLabel = 'Holds Steady';
      persistenceSub = 'Rich across all 5 scales';
    } else if (display.persistence !== null && display.persistence < -0.02) {
      persistenceLabel = 'Gradual Dip';
      persistenceSub = 'Longer scales narrow slightly';
    } else {
      persistenceLabel = 'Even Depth';
      persistenceSub = 'Balanced across zoom levels';
    }
  }

  let elasticityLabel = 'Settling';
  let elasticitySub = 'Learning recovery pace';
  let elasticityTone: ResilienceIntuitiveSummary['elasticityTone'] = 'slate';
  if (!isDerivedRr && cimvaCsd?.ready) {
    if (cimvaCsd.csdRiskLevel === 'TIPPING_RISK') {
      elasticityLabel = 'Slow Rebound';
      elasticitySub = 'Taking longer to settle';
      elasticityTone = 'amber';
    } else if (cimvaCsd.csdRiskLevel === 'EARLY_WARNING') {
      elasticityLabel = 'Moderate';
      elasticitySub = 'Steadying pace';
      elasticityTone = 'sky';
    } else if (cimvaCsd.weberFastRecovery) {
      elasticityLabel = 'Responsive';
      elasticitySub = 'Quick bounce-back';
      elasticityTone = 'teal';
    } else {
      elasticityLabel = 'Steady';
      elasticitySub = 'Calm, measured recovery';
      elasticityTone = 'sky';
    }
  }

  return {
    ready,
    adaptabilityScorePct,
    tierLabel,
    tierTone,
    scaleBars,
    persistenceLabel,
    persistenceSub,
    elasticityLabel,
    elasticitySub,
    elasticityTone
  };
}

export function buildResilienceIntuitiveCoaching(args: {
  display: ResilienceDisplayState;
  quality: ResilienceQualityState;
  summary: ResilienceIntuitiveSummary;
  isDerivedRr: boolean;
  isFrozen: boolean;
  pacerRunning: boolean;
}): IntuitiveLiveCoaching {
  const { display, quality, summary, isDerivedRr, isFrozen, pacerRunning } = args;
  if (isDerivedRr) {
    return {
      tone: 'amber',
      text: 'Your sensor sends averaged heart speed rather than individual beat gaps — connect a beat-timing chest strap for full adaptability.'
    };
  }
  if (isFrozen) {
    return {
      tone: 'sky',
      text: 'View paused for inspection — tap Resume to continue tracking all 5 time scales live.'
    };
  }
  if (quality.sqiGated && quality.warmupStage === 'READY') {
    return {
      tone: 'amber',
      text: 'Extra movement or strap noise detected — sit still briefly while check-ins pause silently.'
    };
  }
  if (!quality.hasSignal) {
    return {
      tone: 'neutral',
      text: 'Waiting for steady heartbeats to map flexibility from single beats out to full-minute waves.'
    };
  }
  if (!summary.ready) {
    return {
      tone: 'sky',
      text: `Gathering clean heartbeats across all 5 time scales (${Math.min(display.beats, 120)} of 120 beats, ${quality.validScales} of 5 ready).`
    };
  }
  if (display.structured === false) {
    return {
      tone: 'amber',
      text: 'Pattern order looks mostly random right now — sit calmly and check chest strap fit.'
    };
  }
  if ((summary.adaptabilityScorePct ?? 0) >= 72) {
    return {
      tone: 'teal',
      text: 'Your heartbeat stays rich and flexible from single beats out to full-minute waves.'
    };
  }
  if (pacerRunning) {
    return {
      tone: 'sky',
      text: 'Slow breathing gathers your beats into one simple wave, so this score drops while you follow the guide.'
    };
  }
  return {
    tone: 'sky',
    text:
      (summary.adaptabilityScorePct ?? 0) < 45
        ? 'Your heart is repeating one simple wave, as it does in slow breathing. Breathe freely to let its finer patterns show.'
        : 'Some variety at every time scale. Breathe freely to let more of your finer patterns show.'
  };
}

export function drawResilienceDialCanvas(
  frame: CanvasDrawContext,
  opts: {
    pct: number | null;
    warmupPct: number;
    tierTone: ResilienceIntuitiveSummary['tierTone'];
    isDarkMode: boolean;
    atGoal?: boolean;
  }
): void {
  const { ctx, width: w, height: h } = frame;
  const { pct, warmupPct, tierTone, isDarkMode: _isDarkMode, atGoal = false } = opts;
  ctx.clearRect(0, 0, w, h);

  const c = getChartColors();
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.max(44, Math.min(w, h) * 0.41);
  const trackWidth = Math.max(9, r * 0.16);

  ctx.save();
  // Outer faint track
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
      ? tierTone === 'amber'
        ? c.attention
        : c.muted
      : atGoal
        ? c.goal
        : tierTone === 'amber'
          ? c.attention
          : tierTone === 'sky'
            ? c.heartSoft
            : c.heart;

  const grad = ctx.createLinearGradient(cx - r, cy + r, cx + r, cy - r);
  grad.addColorStop(0, fade(arcColor, 0.55));
  grad.addColorStop(1, arcColor);

  ctx.beginPath();
  ctx.arc(cx, cy, r, startAngle, endAngle);
  ctx.strokeStyle = grad;
  ctx.lineWidth = trackWidth;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Center numeric readout
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = c.ink;
  setChartFont(ctx, Math.round(r * 0.56), 'number', 700);
  ctx.fillText(pct !== null ? `${pct}%` : '--', cx, cy - r * 0.09);

  ctx.fillStyle = c.muted;
  setChartFont(ctx, Math.max(10, Math.round(r * 0.145)), 'body', 600);
  ctx.fillText(pct !== null ? 'ADAPTABILITY' : `${Math.round(warmupPct)}% READY`, cx, cy + r * 0.28);
  ctx.restore();
}

function drawSmoothCurve(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>
): void {
  if (pts.length === 0) return;
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 1) return;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
  }
}

export function drawResilienceHorizonCanvas(
  frame: CanvasDrawContext,
  opts: {
    display: ResilienceDisplayState;
    activeAnchor: ResilienceAnchorRecord | null;
    hoverIdx: number | null;
    isDarkMode: boolean;
  }
): void {
  const { ctx, width: w, height: h } = frame;
  const { display, activeAnchor, hoverIdx, isDarkMode: _isDarkMode } = opts;
  ctx.clearRect(0, 0, w, h);

  const c = getChartColors();
  const compact = w < 440;
  const padL = compact ? 28 : 48;
  const padR = compact ? 28 : 48;
  const padT = 22;
  const padB = 34;
  const plotW = Math.max(80, w - padL - padR);
  const plotH = Math.max(60, h - padT - padB);
  const maxY = 2.25;

  const xAt = (i: number) => padL + (plotW * i) / 4;
  const yAt = (val: number) => padT + plotH * (1 - clamp(val / maxY, 0, 1));

  ctx.save();
  // Subtle horizontal guide lines
  ctx.strokeStyle = c.grid;
  ctx.lineWidth = 1;
  for (let g = 0; g <= 3; g++) {
    const gy = padT + (plotH * g) / 3;
    ctx.beginPath();
    ctx.moveTo(padL, gy);
    ctx.lineTo(w - padR, gy);
    ctx.stroke();
  }

  // Random Shuffled Band (surLo..surHi)
  const bandPts: Array<{ x: number; lo: number; hi: number }> = [];
  for (let i = 0; i < 5; i++) {
    if (display.surValid[i] && Number.isFinite(display.surLo[i]) && Number.isFinite(display.surHi[i])) {
      bandPts.push({ x: xAt(i), lo: yAt(display.surLo[i]), hi: yAt(display.surHi[i]) });
    }
  }
  if (bandPts.length >= 2) {
    ctx.beginPath();
    ctx.moveTo(bandPts[0].x, bandPts[0].hi);
    for (let i = 1; i < bandPts.length; i++) ctx.lineTo(bandPts[i].x, bandPts[i].hi);
    for (let i = bandPts.length - 1; i >= 0; i--) ctx.lineTo(bandPts[i].x, bandPts[i].lo);
    ctx.closePath();
    ctx.fillStyle = fade(c.neutral, 0.24);
    ctx.fill();

    ctx.strokeStyle = fade(c.neutral, 0.55);
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(bandPts[0].x, bandPts[0].hi);
    for (let i = 1; i < bandPts.length; i++) ctx.lineTo(bandPts[i].x, bandPts[i].hi);
    ctx.stroke();
    ctx.setLineDash([]);

    const midBand = bandPts[Math.floor(bandPts.length / 2)];
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 10, 'body', 500);
    ctx.textAlign = 'center';
    ctx.fillText('Random Shuffled Band', midBand.x, (midBand.lo + midBand.hi) / 2 + 3);
  }

  // Saved Calm Reference dashed curve
  if (activeAnchor && activeAnchor.entropy.length >= 5) {
    const refPts = activeAnchor.entropy.slice(0, 5).map((v, i) => ({ x: xAt(i), y: yAt(v) }));
    ctx.beginPath();
    drawSmoothCurve(ctx, refPts);
    ctx.strokeStyle = c.neutral;
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);

    const midRef = refPts[2];
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 10, 'body', 600);
    ctx.textAlign = 'center';
    ctx.fillText('Saved Calm Reference', midRef.x, Math.min(h - padB - 8, midRef.y + 15));
  }

  // Live 5-scale curve
  const livePts: Array<{ x: number; y: number; i: number; v: number }> = [];
  for (let i = 0; i < 5; i++) {
    if (display.valid[i] && Number.isFinite(display.entropy[i])) {
      livePts.push({ x: xAt(i), y: yAt(display.entropy[i]), i, v: display.entropy[i] });
    }
  }
  if (livePts.length >= 2) {
    // Soft fill under curve
    ctx.beginPath();
    drawSmoothCurve(ctx, livePts);
    ctx.lineTo(livePts[livePts.length - 1].x, h - padB);
    ctx.lineTo(livePts[0].x, h - padB);
    ctx.closePath();
    const fillGrad = ctx.createLinearGradient(0, padT, 0, h - padB);
    fillGrad.addColorStop(0, fade(c.heart, c.isDark ? 0.22 : 0.16));
    fillGrad.addColorStop(1, fade(c.heart, 0));
    ctx.fillStyle = fillGrad;
    ctx.fill();

    // Main spline line
    ctx.beginPath();
    drawSmoothCurve(ctx, livePts);
    ctx.strokeStyle = c.heart;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // Luminous nodes
  for (const pt of livePts) {
    const isHovered = hoverIdx === pt.i;
    if (isHovered || c.isDark) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isHovered ? 11 : 8, 0, Math.PI * 2);
      ctx.fillStyle = fade(c.heart, c.isDark ? 0.22 : 0.18);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, isHovered ? 5.5 : 4.2, 0, Math.PI * 2);
    ctx.fillStyle = c.heart;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = c.surface;
    ctx.stroke();
  }

  // Bottom zoom scale labels
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  setChartFont(ctx, compact ? 10 : 11, 'body', 500);
  for (let i = 0; i < 5; i++) {
    const lbl = compact ? RESILIENCE_SCALE_LABELS[i].replace('Beat-to-Beat', 'Beats').replace('Breath Wave', 'Breath').replace('10s Rhythm', '10s').replace('20s Flow', '20s').replace('Minute Tide', '1m') : RESILIENCE_SCALE_LABELS[i];
    ctx.fillStyle = hoverIdx === i ? c.heartText : c.muted;
    ctx.fillText(lbl, xAt(i), h - padB + 10);
  }

  // Hover tooltip pill
  if (hoverIdx !== null) {
    const found = livePts.find(p => p.i === hoverIdx);
    if (found) {
      const pct = clamp(Math.round((found.v / 2.1) * 100), 0, 100);
      const text = `${RESILIENCE_SCALE_LABELS[found.i]}: ${pct}% richness`;
      setChartFont(ctx, 11, 'body', 600);
      const tw = ctx.measureText(text).width + 16;
      const th = 24;
      const bx = clamp(found.x - tw / 2, 8, w - tw - 8);
      const by = Math.max(6, found.y - th - 12);
      ctx.fillStyle = c.tipBg;
      ctx.strokeStyle = c.tipBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw, th, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c.ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + tw / 2, by + th / 2);
    }
  }

  ctx.restore();
}

export function drawResilienceSavedHistoryCanvas(
  frame: CanvasDrawContext,
  opts: {
    log: ResilienceLogRecord[];
    livePct: number | null;
    isDarkMode: boolean;
  }
): void {
  const { ctx, width: w, height: h } = frame;
  const { log, livePct, isDarkMode: _isDarkMode } = opts;
  ctx.clearRect(0, 0, w, h);

  const c = getChartColors();
  const padL = 34;
  const padR = 20;
  const padT = 20;
  const padB = 30;
  const plotW = Math.max(80, w - padL - padR);
  const plotH = Math.max(60, h - padT - padB);

  const ordered = [...log].reverse().slice(-30);
  if (ordered.length === 0) {
    ctx.save();
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 12, 'body', 500);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('No saved check-ins yet — save a rested live sensor reading to start your curve.', w / 2, h / 2);
    ctx.restore();
    return;
  }

  const pts = ordered.map((item, idx) => ({
    x: ordered.length === 1 ? padL + plotW / 2 : padL + (plotW * idx) / (ordered.length - 1),
    y: padT + plotH * (1 - mapCiToAdaptabilityPct(item.ci) / 100),
    pct: mapCiToAdaptabilityPct(item.ci)
  }));

  ctx.save();
  ctx.strokeStyle = c.grid;
  ctx.lineWidth = 1;
  ctx.fillStyle = c.muted;
  setChartFont(ctx, 10, 'number', 500);
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const tick of [0, 50, 100]) {
    const ty = padT + plotH * (1 - tick / 100);
    ctx.beginPath();
    ctx.moveTo(padL, ty);
    ctx.lineTo(w - padR, ty);
    ctx.stroke();
    ctx.fillText(`${tick}%`, padL - 6, ty);
  }

  if (pts.length >= 2) {
    ctx.beginPath();
    drawSmoothCurve(ctx, pts);
    ctx.strokeStyle = c.heart;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  for (const pt of pts) {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = c.heart;
    ctx.fill();
  }

  if (livePct !== null) {
    const ly = padT + plotH * (1 - livePct / 100);
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = fade(c.heart, 0.55);
    ctx.beginPath();
    ctx.moveTo(padL, ly);
    ctx.lineTo(w - padR, ly);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.textAlign = 'right';
    ctx.fillStyle = c.heartText;
    setChartFont(ctx, 10, 'number', 600);
    ctx.fillText(`Now ${livePct}%`, w - padR, Math.max(padT + 8, ly - 8));
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = c.muted;
  setChartFont(ctx, 10, 'body', 500);
  ctx.fillText(`${ordered.length} saved check-ins`, padL + plotW / 2, h - 12);
  ctx.restore();
}
