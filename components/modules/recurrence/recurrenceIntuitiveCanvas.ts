import type { CanvasDrawContext } from '../../shared/CanvasStage';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives';
import type { RqaResult } from '../../../services/rqaEngine.ts';
import type {
  RecurrenceEnrichment,
  RecurrenceQualityState,
  RecurrenceTrendPoint
} from '../../../services/recurrenceDsp.ts';

export type RecurrenceEchoFilter = 'ALL' | 'DET' | 'LAM';

export interface RecurrenceIntuitiveSummary {
  ready: boolean;
  echoHarmonyPct: number | null;
  flowingStripesPct: number | null;
  stuckBlocksPct: number | null;
  longestRunLabel: string;
  textureLabel: string;
  textureSub: string;
  tierTone: 'teal' | 'sky' | 'amber' | 'slate';
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : lo;

export function computeEchoHarmonyFromMetrics(
  det: number,
  lam: number,
  lMean: number,
  tt: number
): number {
  const safeDet = clamp(det, 0, 96);
  const trap = safeDet > 0 && lMean > 0 ? (clamp(lam, 0, 100) / safeDet) * (Math.max(0, tt) / lMean) : 0;
  const trapPenalty = Math.max(0, (trap - 0.24) * 95);
  const denom = safeDet + clamp(lam, 0, 100);
  const diagVertBalance = denom > 0 ? safeDet / denom : 0.5;
  const balanceBonus = clamp((diagVertBalance - 0.45) * 28, -12, 12);
  return clamp(Math.round(safeDet - trapPenalty + balanceBonus), 0, 100);
}

export function computeRecurrenceIntuitiveSummary(args: {
  result: RqaResult;
  enrichment: RecurrenceEnrichment;
  quality: RecurrenceQualityState;
  isDerivedRr: boolean;
}): RecurrenceIntuitiveSummary {
  const { result, enrichment, quality, isDerivedRr } = args;
  const ready =
    quality.matrixReady &&
    result.ok &&
    !quality.sqiGated &&
    !quality.isStale &&
    !isDerivedRr;

  const baseHarmony = clamp(result.det, 0, 96);
  const trapPenalty = Math.max(0, (enrichment.trappingIndex - 0.24) * 95);
  const balanceBonus = clamp((enrichment.diagVertBalance - 0.45) * 28, -12, 12);
  const echoHarmonyPct = ready
    ? clamp(Math.round(baseHarmony - trapPenalty + balanceBonus), 0, 100)
    : null;

  const flowingStripesPct = ready ? clamp(Math.round(result.det), 0, 100) : null;
  const stuckBlocksPct = ready ? clamp(Math.round(enrichment.trappingIndex * 100), 0, 100) : null;
  const longestRunLabel = ready ? `${result.lmax} beats in step` : '--';

  let textureLabel = 'Gathering Beats';
  let textureSub = 'Building your echo weave';
  let tierTone: RecurrenceIntuitiveSummary['tierTone'] = 'slate';

  if (isDerivedRr) {
    textureLabel = 'Beat Rate Only';
    textureSub = 'Needs true beat timing';
    tierTone = 'amber';
  } else if (quality.sqiGated && quality.matrixReady) {
    textureLabel = 'Adjust Strap';
    textureSub = 'Paused briefly for noise';
    tierTone = 'amber';
  } else if (ready) {
    if (enrichment.trappingIndex >= 0.34) {
      textureLabel = 'Lingering / Rigid';
      textureSub = 'Watch for rigid pauses';
      tierTone = 'amber';
    } else if ((echoHarmonyPct ?? 0) >= 72 && result.det >= 65) {
      textureLabel = 'Flowing Breath Stripes';
      textureSub = 'Balanced variety';
      tierTone = 'teal';
    } else if ((echoHarmonyPct ?? 0) >= 45) {
      textureLabel = 'Balanced Everyday Mix';
      textureSub = 'Healthy mix of flow and change';
      tierTone = 'sky';
    } else {
      textureLabel = 'Scattered';
      textureSub = 'Few repeating breath stripes';
      tierTone = 'amber';
    }
  }

  return {
    ready,
    echoHarmonyPct,
    flowingStripesPct,
    stuckBlocksPct,
    longestRunLabel,
    textureLabel,
    textureSub,
    tierTone
  };
}

export function buildRecurrenceIntuitiveCoaching(args: {
  summary: RecurrenceIntuitiveSummary;
  quality: RecurrenceQualityState;
  beats: number;
  minBeats: number;
  isDerivedRr: boolean;
  isFrozen: boolean;
  pacerRunning: boolean;
}): IntuitiveLiveCoaching {
  const { summary, quality, beats, minBeats, isDerivedRr, isFrozen, pacerRunning } = args;
  if (isDerivedRr) {
    return {
      tone: 'amber',
      text: 'Your sensor sends averaged heart speed rather than individual beat gaps — connect a beat-timing chest strap for pattern echoes.'
    };
  }
  if (isFrozen) {
    return {
      tone: 'sky',
      text: 'Echo weave paused for inspection — tap Resume to continue tracking repeating patterns live.'
    };
  }
  if (quality.sqiGated && quality.matrixReady) {
    return {
      tone: 'amber',
      text: 'Extra movement or strap noise detected — sit still briefly while trend updates pause.'
    };
  }
  if (!quality.hasSignal) {
    return {
      tone: 'neutral',
      text: 'Connect a strap or run demo mode to watch repeating breathing cycles weave smooth teal stripes.'
    };
  }
  if (!summary.ready) {
    return {
      tone: 'sky',
      text: `Gathering clean heartbeats (${Math.min(beats, minBeats)} of ${minBeats}) to weave your first Rhythm Echo Map.`
    };
  }
  if (summary.textureLabel === 'Lingering / Rigid') {
    return {
      tone: 'amber',
      text: 'Beats are lingering at one pace right now — slow 6/min exhales help restore flowing diagonal stripes.'
    };
  }
  if (summary.textureLabel === 'Flowing Breath Stripes') {
    return {
      tone: 'teal',
      text: 'Parallel teal stripes show your heartbeat repeating smooth breathing waves without getting stuck.'
    };
  }
  if (pacerRunning) {
    return {
      tone: 'sky',
      text: 'Stay with the 6/min Breath Guide — parallel teal stripes strengthen as each cycle matches the last.'
    };
  }
  return {
    tone: 'sky',
    text: 'Try the 6/min Breath Guide to turn scattered dots into crisp, parallel repeating breathing stripes.'
  };
}

export function drawRecurrenceHarmonyDialCanvas(
  frame: CanvasDrawContext,
  opts: {
    pct: number | null;
    warmupPct: number;
    tierTone: RecurrenceIntuitiveSummary['tierTone'];
    isDarkMode: boolean;
  }
): void {
  const { ctx, width: w, height: h } = frame;
  const { pct, warmupPct, tierTone, isDarkMode } = opts;
  ctx.clearRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2;
  const r = Math.max(44, Math.min(w, h) * 0.41);
  const trackWidth = Math.max(9, r * 0.16);

  ctx.save();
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
  ctx.font = `600 ${Math.max(10, Math.round(r * 0.14))}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(pct !== null ? 'ECHO HARMONY' : `${Math.round(warmupPct)}% READY`, cx, cy + r * 0.28);
  ctx.restore();
}

export interface EchoWeaveHoverCell {
  i: number;
  j: number;
  lagBeats: number;
  cls: number;
}

export function drawRecurrenceEchoWeaveCanvas(
  frame: CanvasDrawContext,
  opts: {
    result: RqaResult;
    filter: RecurrenceEchoFilter;
    hoverCell: EchoWeaveHoverCell | null;
    isDarkMode: boolean;
  }
): void {
  const { ctx, width: w, height: h } = frame;
  const { result, filter, hoverCell, isDarkMode } = opts;
  ctx.clearRect(0, 0, w, h);

  const padX = 28;
  const padT = 10;
  const padB = 26;
  const size = Math.max(80, Math.min(w - padX * 2, h - padT - padB));
  const ox = (w - size) / 2;
  const oy = padT + (h - padT - padB - size) / 2;

  ctx.save();
  // Tapestry rounded container
  ctx.beginPath();
  ctx.roundRect(ox, oy, size, size, 12);
  ctx.fillStyle = isDarkMode ? 'rgba(6,11,20,0.92)' : 'rgba(241,245,249,0.92)';
  ctx.fill();
  ctx.strokeStyle = isDarkMode ? 'rgba(51,65,85,0.65)' : 'rgba(148,163,184,0.55)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.clip();

  const n = result.n;
  const cells = result.cells;
  if (!result.ok || !cells || n < 2) {
    const maxTextW = Math.max(60, size - 24);
    ctx.fillStyle = isDarkMode ? '#94a3b8' : '#475569';
    ctx.font = '500 11.5px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Weaving repeating', ox + size / 2, oy + size / 2 - 8, maxTextW);
    ctx.fillText('heart rhythm stripes...', ox + size / 2, oy + size / 2 + 8, maxTextW);
    ctx.restore();
    return;
  }

  const px = (i: number) => ox + ((i + 0.5) / n) * size;
  const py = (j: number) => oy + size - ((j + 0.5) / n) * size;
  const cellPx = size / n;

  // Soft amber laminar blocks (vertical runs)
  if (filter === 'ALL' || filter === 'LAM') {
    ctx.strokeStyle = isDarkMode ? 'rgba(251,191,36,0.42)' : 'rgba(217,119,6,0.38)';
    ctx.lineWidth = Math.max(1.8, cellPx * 1.15);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      let runStart = -1;
      for (let j = 0; j <= n; j++) {
        const c = j < n ? cells[i * n + j] : 0;
        const hit = c === 3 || (filter === 'LAM' && c === 4);
        if (hit && runStart === -1) {
          runStart = j;
        } else if (!hit && runStart !== -1) {
          if (j - runStart >= 2) {
            ctx.moveTo(px(i), py(runStart));
            ctx.lineTo(px(i), py(j - 1));
          }
          runStart = -1;
        }
      }
    }
    ctx.stroke();
  }

  // Smooth glowing teal/cyan diagonal breathing ribbons
  if (filter === 'ALL' || filter === 'DET') {
    const diagGlow = isDarkMode ? 'rgba(45,212,191,0.22)' : 'rgba(13,148,136,0.16)';
    const diagCore = isDarkMode ? 'rgba(45,212,191,0.84)' : 'rgba(13,148,136,0.82)';

    const traceDiagonals = () => {
      ctx.beginPath();
      for (let d = -(n - 2); d <= n - 2; d++) {
        if (d === 0) continue;
        const iStart = Math.max(0, -d);
        const iEnd = Math.min(n - 1, n - 1 - d);
        let runStart = -1;
        for (let i = iStart; i <= iEnd + 1; i++) {
          const j = i + d;
          const c = i <= iEnd ? cells[i * n + j] : 0;
          const hit = c === 2 || c === 4;
          if (hit && runStart === -1) {
            runStart = i;
          } else if (!hit && runStart !== -1) {
            const len = i - runStart;
            if (len >= 2) {
              ctx.moveTo(px(runStart), py(runStart + d));
              ctx.lineTo(px(i - 1), py(i - 1 + d));
            }
            runStart = -1;
          }
        }
      }
    };

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = diagGlow;
    ctx.lineWidth = Math.max(4.5, cellPx * 2.9);
    traceDiagonals();
    ctx.stroke();

    ctx.strokeStyle = diagCore;
    ctx.lineWidth = Math.max(2.0, cellPx * 1.25);
    traceDiagonals();
    ctx.stroke();
  }

  // Subtle line of identity (main diagonal)
  ctx.beginPath();
  ctx.moveTo(ox, oy + size);
  ctx.lineTo(ox + size, oy);
  ctx.strokeStyle = isDarkMode ? 'rgba(56,189,248,0.45)' : 'rgba(2,132,199,0.4)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Hover highlight crosshair + glass tooltip
  if (hoverCell && hoverCell.i >= 0 && hoverCell.j >= 0) {
    const hx = px(hoverCell.i);
    const hy = py(hoverCell.j);
    ctx.beginPath();
    ctx.arc(hx, hy, 5, 0, Math.PI * 2);
    ctx.strokeStyle = isDarkMode ? '#f8fafc' : '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const msg =
      hoverCell.cls === 3
        ? `Lingering steady pace (${hoverCell.lagBeats} beats apart)`
        : hoverCell.lagBeats === 0
          ? 'Exact same heartbeat moment'
          : `${hoverCell.lagBeats} beats apart match closely`;
    ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
    const tw = ctx.measureText(msg).width + 16;
    const th = 24;
    const bx = clamp(hx - tw / 2, ox + 6, ox + size - tw - 6);
    const by = hy > oy + size * 0.5 ? Math.max(oy + 6, hy - th - 10) : Math.min(oy + size - th - 6, hy + 10);
    ctx.fillStyle = isDarkMode ? 'rgba(11,18,32,0.92)' : 'rgba(255,255,255,0.96)';
    ctx.strokeStyle = isDarkMode ? 'rgba(45,212,191,0.45)' : 'rgba(13,148,136,0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bx, by, tw, th, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = isDarkMode ? '#f1f5f9' : '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(msg, bx + tw / 2, by + th / 2);
  }

  ctx.restore();

  // Subtle plain axis captions
  ctx.save();
  ctx.fillStyle = isDarkMode ? '#94a3b8' : '#475569';
  ctx.font = '500 10px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('Recent Beats', ox + size / 2, oy + size + 8);
  ctx.translate(ox - 12, oy + size / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textBaseline = 'bottom';
  ctx.fillText('Earlier Beats', 0, 0);
  ctx.restore();
}

export function drawRecurrenceHarmonyTrendCanvas(
  frame: CanvasDrawContext,
  opts: {
    trend: RecurrenceTrendPoint[];
    livePct: number | null;
    isDarkMode: boolean;
  }
): void {
  const { ctx, width: w, height: h } = frame;
  const { trend, livePct, isDarkMode } = opts;
  ctx.clearRect(0, 0, w, h);

  const padL = 34;
  const padR = 18;
  const padT = 18;
  const padB = 28;
  const plotW = Math.max(80, w - padL - padR);
  const plotH = Math.max(60, h - padT - padB);

  if (trend.length < 2) {
    ctx.save();
    ctx.fillStyle = isDarkMode ? '#94a3b8' : '#475569';
    ctx.font = '500 11.5px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Collecting 5-minute Echo Harmony curve...', w / 2, h / 2);
    ctx.restore();
    return;
  }

  const tMin = trend[0].t;
  const tMax = Math.max(tMin + 1, trend[trend.length - 1].t);
  const pts = trend.map(p => ({
    x: padL + ((p.t - tMin) / (tMax - tMin)) * plotW,
    y: padT + plotH * (1 - clamp(computeEchoHarmonyFromMetrics(p.det, p.lam, 4, 2.5), 0, 100) / 100)
  }));

  ctx.save();
  ctx.strokeStyle = isDarkMode ? 'rgba(148,163,184,0.14)' : 'rgba(100,116,139,0.18)';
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

  // Smooth filled line
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.strokeStyle = isDarkMode ? '#2dd4bf' : '#0d9488';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.lineTo(pts[pts.length - 1].x, padT + plotH);
  ctx.lineTo(pts[0].x, padT + plotH);
  ctx.closePath();
  const fillGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
  fillGrad.addColorStop(0, isDarkMode ? 'rgba(45,212,191,0.22)' : 'rgba(13,148,136,0.14)');
  fillGrad.addColorStop(1, 'rgba(45,212,191,0.01)');
  ctx.fillStyle = fillGrad;
  ctx.fill();

  if (livePct !== null) {
    const last = pts[pts.length - 1];
    ctx.beginPath();
    ctx.arc(last.x, last.y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = isDarkMode ? '#5eead4' : '#0f766e';
    ctx.fill();
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = isDarkMode ? '#94a3b8' : '#475569';
  ctx.fillText('Last 5 Minutes', padL + plotW / 2, h - 10);
  ctx.restore();
}
