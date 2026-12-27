import type { CanvasDrawContext } from '../../shared/CanvasStage';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives';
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
  }
): void {
  const { ctx, width: w, height: h, elapsed } = frame;
  const { pct, warmupPct, tierTone, isDarkMode } = opts;
  ctx.clearRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2;
  const r = Math.max(44, Math.min(w, h) * 0.41);
  const trackWidth = Math.max(9, r * 0.16);

  ctx.save();
  // Outer faint track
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
    grad.addColorStop(0, isDarkMode ? '#0ea5e9' : '#0284c7');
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

  // Gentle breathing sheen arc
  if (pct !== null && isDarkMode) {
    const pulse = 0.14 + 0.08 * Math.sin(elapsed * 1.4);
    ctx.beginPath();
    ctx.arc(cx, cy, r + trackWidth * 0.65, 0, Math.PI * 2);
    ctx.strokeStyle =
      tierTone === 'amber'
        ? `rgba(251,191,36,${pulse.toFixed(3)})`
        : `rgba(45,212,191,${pulse.toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Center numeric readout
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isDarkMode ? '#f1f5f9' : '#0f172a';
  ctx.font = `700 ${Math.round(r * 0.56)}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(pct !== null ? `${pct}%` : '--', cx, cy - r * 0.09);

  ctx.fillStyle = isDarkMode ? '#94a3b8' : '#475569';
  ctx.font = `600 ${Math.max(10, Math.round(r * 0.145))}px ui-sans-serif, system-ui, sans-serif`;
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
  const { display, activeAnchor, hoverIdx, isDarkMode } = opts;
  ctx.clearRect(0, 0, w, h);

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
  ctx.strokeStyle = isDarkMode ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.16)';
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
    ctx.fillStyle = isDarkMode ? 'rgba(100,116,139,0.28)' : 'rgba(148,163,184,0.32)';
    ctx.fill();

    ctx.strokeStyle = isDarkMode ? 'rgba(148,163,184,0.45)' : 'rgba(71,85,105,0.4)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(bandPts[0].x, bandPts[0].hi);
    for (let i = 1; i < bandPts.length; i++) ctx.lineTo(bandPts[i].x, bandPts[i].hi);
    ctx.stroke();
    ctx.setLineDash([]);

    const midBand = bandPts[Math.floor(bandPts.length / 2)];
    ctx.fillStyle = isDarkMode ? '#cbd5e1' : '#334155';
    ctx.font = '500 10px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Random Shuffled Band', midBand.x, (midBand.lo + midBand.hi) / 2 + 3);
  }

  // Saved Calm Reference dashed amber curve
  if (activeAnchor && activeAnchor.entropy.length >= 5) {
    const refPts = activeAnchor.entropy.slice(0, 5).map((v, i) => ({ x: xAt(i), y: yAt(v) }));
    ctx.beginPath();
    drawSmoothCurve(ctx, refPts);
    ctx.strokeStyle = isDarkMode ? 'rgba(251,191,36,0.8)' : 'rgba(180,83,9,0.75)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);

    const midRef = refPts[2];
    ctx.fillStyle = isDarkMode ? '#fbbf24' : '#b45309';
    ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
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
    fillGrad.addColorStop(0, isDarkMode ? 'rgba(45,212,191,0.22)' : 'rgba(13,148,136,0.16)');
    fillGrad.addColorStop(1, 'rgba(45,212,191,0.01)');
    ctx.fillStyle = fillGrad;
    ctx.fill();

    // Main spline line
    ctx.beginPath();
    drawSmoothCurve(ctx, livePts);
    ctx.strokeStyle = isDarkMode ? '#2dd4bf' : '#0d9488';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // Luminous nodes
  for (const pt of livePts) {
    const isHovered = hoverIdx === pt.i;
    if (isHovered || isDarkMode) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isHovered ? 11 : 8, 0, Math.PI * 2);
      ctx.fillStyle = isDarkMode ? 'rgba(45,212,191,0.22)' : 'rgba(13,148,136,0.18)';
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, isHovered ? 5.5 : 4.2, 0, Math.PI * 2);
    ctx.fillStyle = isDarkMode ? '#5eead4' : '#0f766e';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = isDarkMode ? '#0b1220' : '#ffffff';
    ctx.stroke();
  }

  // Bottom zoom scale labels
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = compact ? '500 9px ui-sans-serif, system-ui, sans-serif' : '500 10.5px ui-sans-serif, system-ui, sans-serif';
  for (let i = 0; i < 5; i++) {
    const lbl = compact ? RESILIENCE_SCALE_LABELS[i].replace('Beat-to-Beat', 'Beats').replace('Breath Wave', 'Breath').replace('10s Rhythm', '10s').replace('20s Flow', '20s').replace('Minute Tide', '1m') : RESILIENCE_SCALE_LABELS[i];
    ctx.fillStyle = hoverIdx === i ? (isDarkMode ? '#5eead4' : '#0f766e') : isDarkMode ? '#94a3b8' : '#475569';
    ctx.fillText(lbl, xAt(i), h - padB + 10);
  }

  // Hover tooltip pill
  if (hoverIdx !== null) {
    const found = livePts.find(p => p.i === hoverIdx);
    if (found) {
      const pct = clamp(Math.round((found.v / 2.1) * 100), 0, 100);
      const text = `${RESILIENCE_SCALE_LABELS[found.i]}: ${pct}% richness`;
      ctx.font = '600 10.5px ui-sans-serif, system-ui, sans-serif';
      const tw = ctx.measureText(text).width + 16;
      const th = 24;
      const bx = clamp(found.x - tw / 2, 8, w - tw - 8);
      const by = Math.max(6, found.y - th - 12);
      ctx.fillStyle = isDarkMode ? 'rgba(11,18,32,0.92)' : 'rgba(255,255,255,0.95)';
      ctx.strokeStyle = isDarkMode ? 'rgba(45,212,191,0.45)' : 'rgba(13,148,136,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw, th, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isDarkMode ? '#f1f5f9' : '#0f172a';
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
  const { log, livePct, isDarkMode } = opts;
  ctx.clearRect(0, 0, w, h);

  const padL = 34;
  const padR = 20;
  const padT = 20;
  const padB = 30;
  const plotW = Math.max(80, w - padL - padR);
  const plotH = Math.max(60, h - padT - padB);

  const ordered = [...log].reverse().slice(-30);
  if (ordered.length === 0) {
    ctx.save();
    ctx.fillStyle = isDarkMode ? '#94a3b8' : '#475569';
    ctx.font = '500 12px ui-sans-serif, system-ui, sans-serif';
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
  ctx.strokeStyle = isDarkMode ? 'rgba(148,163,184,0.14)' : 'rgba(100,116,139,0.18)';
  ctx.lineWidth = 1;
  ctx.fillStyle = isDarkMode ? '#94a3b8' : '#64748b';
  ctx.font = '500 10px ui-sans-serif, system-ui, sans-serif';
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
    ctx.strokeStyle = isDarkMode ? '#38bdf8' : '#0284c7';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  for (const pt of pts) {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = isDarkMode ? '#2dd4bf' : '#0d9488';
    ctx.fill();
  }

  if (livePct !== null) {
    const ly = padT + plotH * (1 - livePct / 100);
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = isDarkMode ? 'rgba(45,212,191,0.5)' : 'rgba(13,148,136,0.5)';
    ctx.beginPath();
    ctx.moveTo(padL, ly);
    ctx.lineTo(w - padR, ly);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.textAlign = 'right';
    ctx.fillStyle = isDarkMode ? '#5eead4' : '#0f766e';
    ctx.fillText(`Now ${livePct}%`, w - padR, Math.max(padT + 8, ly - 8));
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = isDarkMode ? '#94a3b8' : '#475569';
  ctx.fillText(`${ordered.length} saved check-ins`, padL + plotW / 2, h - 12);
  ctx.restore();
}
