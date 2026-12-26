import { traceMonotoneSpline, traceMonotoneSplineReverse } from '../../../services/superfluidSpectrum.ts';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export interface AlternansSteadinessSummary {
  steadinessPct: number | null;
  tierLabel: 'Rock Steady' | 'Mostly Steady' | 'Uneven Recovery' | 'Beat-Timing Sensor' | 'Collecting Beats' | 'Adjust Strap' | 'Standby';
  tierTone: 'teal' | 'sky' | 'amber';
  statusLine: string;
}

export interface AlternansSteadinessInput {
  gateOpen: boolean;
  sourceMode: string;
  phase: string;
  sqiGated: boolean;
  isStale: boolean;
  cleanTracking: boolean;
  deltaUv: number;
  noiseUv: number;
  kScore: number;
  progress: number;
  validBeats: number;
  respAliasingAtRisk: boolean;
  respBpm?: number;
  isSimulating?: boolean;
}

/**
 * Pure 0-100% Beat Steadiness score (higher = more even recovery between odd and even beats).
 * Returns null whenever the stream is not actively tracking clean 130 Hz ECG beats.
 */
export function computeAlternansSteadinessSummary(
  input: AlternansSteadinessInput
): AlternansSteadinessSummary {
  if (!input.gateOpen) {
    if (input.sourceMode === 'BLE_HRM_RR_ONLY') {
      return {
        steadinessPct: null,
        tierLabel: 'Beat-Timing Sensor',
        tierTone: 'amber',
        statusLine: 'This sensor sends beat timing only — connect a Polar H10 chest strap to compare beat recovery shapes.'
      };
    }
    return {
      steadinessPct: null,
      tierLabel: 'Standby',
      tierTone: 'sky',
      statusLine: 'Connect a Polar H10 chest strap (or turn on Demo Mode) to check whether every beat recovers evenly.'
    };
  }

  if (input.sqiGated) {
    return {
      steadinessPct: null,
      tierLabel: 'Adjust Strap',
      tierTone: 'amber',
      statusLine: 'Too much movement or contact wobble right now — sit still and relax your shoulders.'
    };
  }

  if (input.isStale) {
    return {
      steadinessPct: null,
      tierLabel: 'Adjust Strap',
      tierTone: 'amber',
      statusLine: 'No fresh heartbeat wave arrived in the last few seconds — check chest strap contact.'
    };
  }

  if (!input.cleanTracking || input.phase !== 'TRACKING') {
    const pct = Math.max(0, Math.min(100, Math.round(input.progress * 100)));
    return {
      steadinessPct: null,
      tierLabel: 'Collecting Beats',
      tierTone: 'sky',
      statusLine: `Collecting clean heartbeats (${pct}% ready, ${input.validBeats} gathered). Breathe gently and stay still.`
    };
  }

  const netExcessUv = Math.max(0, input.deltaUv - input.noiseUv);
  const kExcess = Math.max(0, input.kScore - 1.0);
  const steadinessPct = clamp(Math.round(100 - netExcessUv * 1.6 - kExcess * 8), 0, 100);

  if (steadinessPct >= 88) {
    return {
      steadinessPct,
      tierLabel: 'Rock Steady',
      tierTone: 'teal',
      statusLine: input.respAliasingAtRisk
        ? `Even and odd beats match closely. Breathing near ${input.respBpm ? `${input.respBpm.toFixed(1)}/min` : 'half heart speed'} — try the 6/min guide for the clearest check.`
        : 'Even and odd heartbeats are recharging along one smooth, matching curve.'
    };
  }

  if (steadinessPct >= 65) {
    return {
      steadinessPct,
      tierLabel: 'Mostly Steady',
      tierTone: 'sky',
      statusLine: input.respAliasingAtRisk
        ? 'Breathing pace is near half your heart speed — try the 6/min guide for the clearest check.'
        : 'Recovery waves stay close together. Relax your shoulders and keep breathing slowly.'
    };
  }

  return {
    steadinessPct,
    tierLabel: 'Uneven Recovery',
    tierTone: 'amber',
    statusLine: 'Even and odd recovery waves drifted apart slightly — sit still and retest calmly.'
  };
}

export function buildAlternansIntuitiveCoachingLine(input: AlternansSteadinessInput): string {
  return computeAlternansSteadinessSummary(input).statusLine;
}

/**
 * Compute 0-100% steadiness value from a historical trend delta/noise point.
 */
export function computeTrendPointSteadinessPct(deltaUv: number, noiseUv: number): number {
  const safeDelta = Number.isFinite(deltaUv) ? deltaUv : 0;
  const safeNoise = Number.isFinite(noiseUv) ? Math.max(0, noiseUv) : 0;
  const netExcess = Math.max(0, safeDelta - safeNoise);
  const kApprox = safeNoise > 0.5 ? safeDelta / safeNoise : 1;
  const kExcess = Math.max(0, kApprox - 1.0);
  return clamp(Math.round(100 - netExcess * 1.6 - kExcess * 8), 0, 100);
}

/**
 * 60 fps concentric twin-ring harmony dial (inner teal Beat A, outer sky Beat B).
 * Rings breathe slightly out of phase when uneven and align concentrically at >= 88%.
 */
export function drawBeatSteadinessDialCanvas(args: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  elapsed: number;
  steadinessPct: number | null;
  progress: number;
  isDarkMode: boolean;
  isFrozen: boolean;
}): void {
  const { ctx, width, height, elapsed, steadinessPct, progress, isDarkMode, isFrozen } = args;
  ctx.clearRect(0, 0, width, height);

  const cx = width * 0.5;
  const cy = height * 0.5;
  const outerR = Math.min(width, height) * 0.4;
  const innerR = outerR - 13;

  const trackColor = isDarkMode ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.10)';
  const tealColor = isDarkMode ? '#2dd4bf' : '#0d9488';
  const skyColor = isDarkMode ? '#38bdf8' : '#0284c7';
  const amberColor = isDarkMode ? '#fbbf24' : '#b45309';
  const ink = isDarkMode ? '#f1f5f9' : '#0f172a';
  const muted = isDarkMode ? '#94a3b8' : '#475569';

  const t = isFrozen ? 0 : elapsed;
  const frac = steadinessPct !== null ? steadinessPct / 100 : clamp(progress, 0, 1);
  const mismatch = steadinessPct !== null ? Math.max(0, (100 - steadinessPct) / 100) : 0.25;
  const driftPx = steadinessPct !== null && steadinessPct < 88 ? Math.sin(t * 2.1) * mismatch * 5.2 : Math.sin(t * 1.4) * 0.6;
  const startAngle = -Math.PI / 2;

  // Soft radial halo when locked steady
  if (steadinessPct !== null && steadinessPct >= 88) {
    const glow = ctx.createRadialGradient(cx, cy, innerR * 0.35, cx, cy, outerR + 18);
    glow.addColorStop(0, isDarkMode ? 'rgba(45,212,191,0.12)' : 'rgba(13,148,136,0.08)');
    glow.addColorStop(1, 'rgba(45,212,191,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, outerR + 18, 0, Math.PI * 2);
    ctx.fill();
  }

  // Outer Ring (Beat B - sky)
  ctx.lineWidth = 8.5;
  ctx.strokeStyle = trackColor;
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.stroke();

  if (frac > 0.01) {
    ctx.strokeStyle = steadinessPct !== null && steadinessPct < 65 ? amberColor : skyColor;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx + driftPx * 0.45, cy, outerR, startAngle, startAngle + Math.PI * 2 * frac);
    ctx.stroke();
  }

  // Inner Ring (Beat A - teal)
  ctx.lineWidth = 8.5;
  ctx.strokeStyle = trackColor;
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.stroke();

  if (frac > 0.01) {
    ctx.strokeStyle = steadinessPct !== null && steadinessPct < 65 ? amberColor : tealColor;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx - driftPx * 0.45, cy, innerR, startAngle, startAngle + Math.PI * 2 * frac);
    ctx.stroke();
  }

  // Center Readout
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ink;
  ctx.font = '700 32px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(steadinessPct !== null ? `${steadinessPct}%` : '--', cx, cy - 8);

  ctx.fillStyle = muted;
  ctx.font = '600 9.5px Inter, system-ui, sans-serif';
  ctx.fillText(steadinessPct !== null ? 'EVEN-ODD MATCH' : 'WARMING UP', cx, cy + 16);

  // Subtle inline A/B legend inside bottom arc area
  const legY = cy + 32;
  ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = tealColor;
  ctx.fillText('A', cx - 12, legY);
  ctx.fillStyle = muted;
  ctx.fillText('/', cx, legY);
  ctx.fillStyle = skyColor;
  ctx.fillText('B', cx + 12, legY);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
}

/**
 * Clean intuitive overlapping Even/Odd recovery hills with translucent gap ribbon.
 * Zero raw microvolt axes or clinical delta-V jargon.
 */
export function drawIntuitiveEvenOddWavesCanvas(args: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  elapsed: number;
  times: ArrayLike<number>;
  evenVals: ArrayLike<number>;
  oddVals: ArrayLike<number>;
  winIndices: ReadonlyArray<number>;
  hasTemplates: boolean;
  progress: number;
  validBeats: number;
  steadinessPct: number | null;
  isDarkMode: boolean;
  isFrozen: boolean;
}): void {
  const {
    ctx,
    width,
    height,
    elapsed,
    times,
    evenVals,
    oddVals,
    winIndices,
    hasTemplates,
    progress,
    validBeats,
    steadinessPct,
    isDarkMode,
    isFrozen
  } = args;

  ctx.clearRect(0, 0, width, height);

  const padX = 20;
  const padT = 30;
  const padB = 22;
  const plotW = Math.max(20, width - padX * 2);
  const plotH = Math.max(20, height - padT - padB);

  const teal = isDarkMode ? '#2dd4bf' : '#0d9488';
  const sky = isDarkMode ? '#38bdf8' : '#0284c7';
  const amber = isDarkMode ? '#fbbf24' : '#b45309';
  const grid = isDarkMode ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.09)';
  const muted = isDarkMode ? '#94a3b8' : '#475569';
  const ink = isDarkMode ? '#e2e8f0' : '#0f172a';

  // Soft baseline grid
  ctx.strokeStyle = grid;
  ctx.lineWidth = 1;
  for (let r = 0; r <= 2; r++) {
    const gy = padT + (plotH * r) / 2;
    ctx.beginPath();
    ctx.moveTo(padX, gy);
    ctx.lineTo(width - padX, gy);
    ctx.stroke();
  }

  const n = Math.min(times.length, evenVals.length, oddVals.length);
  if (!hasTemplates || n < 2) {
    const cx = width * 0.5;
    const cy = height * 0.5 - 8;
    const pulse = isFrozen ? 0.5 : 0.5 + 0.5 * Math.sin(elapsed * 2.4);

    ctx.beginPath();
    ctx.arc(cx, cy, 17 + pulse * 6, 0, Math.PI * 2);
    ctx.strokeStyle = isDarkMode ? `rgba(45,212,191,${0.25 + pulse * 0.2})` : `rgba(13,148,136,${0.22 + pulse * 0.18})`;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = teal;
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.fillStyle = ink;
    ctx.font = '600 11px Inter, system-ui, sans-serif';
    ctx.fillText('Comparing even and odd recovery hills...', cx, cy + 34);

    ctx.fillStyle = muted;
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`${Math.round(progress * 100)}% ready - ${validBeats} clean beats gathered`, cx, cy + 50);
    ctx.textAlign = 'left';
    return;
  }

  // Normalized y scaling so curves always fill the frame beautifully without microvolt jargon
  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < n; i++) {
    const e = evenVals[i];
    const o = oddVals[i];
    if (e < minV) minV = e;
    if (o < minV) minV = o;
    if (e > maxV) maxV = e;
    if (o > maxV) maxV = o;
  }
  const padVal = Math.max(12, (maxV - minV) * 0.16);
  minV -= padVal;
  maxV += padVal;
  const spanV = Math.max(1, maxV - minV);

  const t0 = times[0];
  const tSpan = Math.max(1, times[n - 1] - t0);
  const xs = new Float32Array(n);
  const eYs = new Float32Array(n);
  const oYs = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    xs[i] = padX + ((times[i] - t0) / tSpan) * plotW;
    eYs[i] = padT + (1 - (evenVals[i] - minV) / spanV) * plotH;
    oYs[i] = padT + (1 - (oddVals[i] - minV) / spanV) * plotH;
  }

  // Subtle ribbon between even and odd curves in the recovery window
  const activeIndices = winIndices.length >= 2 ? winIndices : Array.from({ length: n }, (_, i) => i);
  const wxs: number[] = [];
  const wey: number[] = [];
  const woy: number[] = [];
  for (let i = 0; i < activeIndices.length; i++) {
    const idx = activeIndices[i];
    if (idx < 0 || idx >= n) continue;
    wxs.push(xs[idx]);
    wey.push(eYs[idx]);
    woy.push(oYs[idx]);
  }
  if (wxs.length >= 2) {
    ctx.beginPath();
    traceMonotoneSpline(ctx, wxs, wey, wxs.length, false);
    traceMonotoneSplineReverse(ctx, wxs, woy, wxs.length, true);
    ctx.closePath();
    ctx.fillStyle =
      steadinessPct !== null && steadinessPct < 65
        ? isDarkMode
          ? 'rgba(251,191,36,0.22)'
          : 'rgba(180,83,9,0.14)'
        : isDarkMode
          ? 'rgba(45,212,191,0.18)'
          : 'rgba(13,148,136,0.13)';
    ctx.fill();
  }

  // Even beats wave
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = teal;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  traceMonotoneSpline(ctx, xs, eYs, n, false);
  ctx.stroke();

  // Odd beats wave
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = steadinessPct !== null && steadinessPct < 65 ? amber : sky;
  ctx.beginPath();
  traceMonotoneSpline(ctx, xs, oYs, n, false);
  ctx.stroke();

  // Top legend
  ctx.font = '600 10px Inter, system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = teal;
  ctx.fillText('Even Beats', padX, 16);
  ctx.fillStyle = steadinessPct !== null && steadinessPct < 65 ? amber : sky;
  ctx.fillText('Odd Beats', padX + 78, 16);
  const legendRight = padX + 78 + ctx.measureText('Odd Beats').width;

  if (steadinessPct !== null && steadinessPct >= 88) {
    const fullBadge = 'One Single Line = Steady';
    ctx.font = '600 9.5px Inter, system-ui, sans-serif';
    const fits = legendRight + 8 + ctx.measureText(fullBadge).width + 16 <= width - padX;
    const badge = fits ? fullBadge : 'Steady';
    const bw = ctx.measureText(badge).width + 16;
    const bx = width - padX - bw;
    ctx.fillStyle = isDarkMode ? 'rgba(45,212,191,0.14)' : 'rgba(13,148,136,0.10)';
    ctx.strokeStyle = isDarkMode ? 'rgba(45,212,191,0.4)' : 'rgba(13,148,136,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bx, 4, bw, 18, 9);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = teal;
    ctx.textAlign = 'center';
    ctx.fillText(badge, bx + bw * 0.5, 16.2);
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = muted;
  ctx.font = '9.5px Inter, system-ui, sans-serif';
  ctx.fillText('Heartbeat recovery wave (every beat aligned)', width * 0.5, height - 6);
  ctx.textAlign = 'left';
}

/**
 * 6-minute intuitive steadiness trend (0-100%, higher = steadier recovery).
 */
export function drawIntuitiveSteadinessTrendCanvas(args: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  points: ReadonlyArray<{ ageSec: number; deltaUv: number; noiseUv: number }>;
  hoverX: number | null;
  isDarkMode: boolean;
}): void {
  const { ctx, width, height, points, hoverX, isDarkMode } = args;
  ctx.clearRect(0, 0, width, height);

  const padL = 34;
  const padR = 14;
  const padT = 20;
  const padB = 22;
  const plotW = Math.max(20, width - padL - padR);
  const plotH = Math.max(20, height - padT - padB);

  const teal = isDarkMode ? '#2dd4bf' : '#0d9488';
  const grid = isDarkMode ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.10)';
  const muted = isDarkMode ? '#94a3b8' : '#475569';
  const ink = isDarkMode ? '#f1f5f9' : '#0f172a';

  // Soft teal target zone (88-100%)
  const y88 = padT + (1 - 0.88) * plotH;
  ctx.fillStyle = isDarkMode ? 'rgba(45,212,191,0.10)' : 'rgba(13,148,136,0.08)';
  ctx.fillRect(padL, padT, plotW, y88 - padT);

  // Horizontal percentage guides
  ctx.font = '9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'right';
  for (const pct of [100, 75, 50, 25]) {
    const gy = padT + (1 - pct / 100) * plotH;
    ctx.strokeStyle = grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, gy);
    ctx.lineTo(width - padR, gy);
    ctx.stroke();
    ctx.fillStyle = muted;
    ctx.fillText(`${pct}%`, padL - 6, gy + 3);
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = teal;
  ctx.font = '600 9.5px Inter, system-ui, sans-serif';
  ctx.fillText('Steady Zone (88-100%)', padL + 6, padT + 11);

  if (points.length < 2) {
    ctx.textAlign = 'center';
    ctx.fillStyle = muted;
    ctx.font = '11px Inter, system-ui, sans-serif';
    ctx.fillText('Trend line fills smoothly as clean beats accumulate.', padL + plotW * 0.5, padT + plotH * 0.55);
    ctx.textAlign = 'left';
    return;
  }

  const maxAge = 360;
  const sorted = [...points].sort((a, b) => b.ageSec - a.ageSec);
  const xs: number[] = [];
  const ys: number[] = [];
  const pcts: number[] = [];
  for (const p of sorted) {
    const fracX = clamp(1 - p.ageSec / maxAge, 0, 1);
    const sPct = computeTrendPointSteadinessPct(p.deltaUv, p.noiseUv);
    xs.push(padL + fracX * plotW);
    ys.push(padT + (1 - sPct / 100) * plotH);
    pcts.push(sPct);
  }

  // Fill under curve
  const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
  grad.addColorStop(0, isDarkMode ? 'rgba(45,212,191,0.28)' : 'rgba(13,148,136,0.20)');
  grad.addColorStop(1, 'rgba(45,212,191,0.0)');
  ctx.beginPath();
  ctx.moveTo(xs[0], padT + plotH);
  traceMonotoneSpline(ctx, xs, ys, xs.length, true);
  ctx.lineTo(xs[xs.length - 1], padT + plotH);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Curve stroke
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = teal;
  ctx.beginPath();
  traceMonotoneSpline(ctx, xs, ys, xs.length, false);
  ctx.stroke();

  // X-axis time ticks
  ctx.fillStyle = muted;
  ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  for (const m of [6, 4, 2, 0]) {
    const tx = padL + (1 - (m * 60) / maxAge) * plotW;
    ctx.fillText(m === 0 ? 'Now' : `-${m}m`, tx, height - 6);
  }

  // Hover indicator
  if (hoverX !== null && hoverX >= padL && hoverX <= width - padR) {
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < xs.length; i++) {
      const d = Math.abs(xs[i] - hoverX);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    ctx.strokeStyle = isDarkMode ? 'rgba(226,232,240,0.35)' : 'rgba(15,23,42,0.25)';
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(xs[best], padT);
    ctx.lineTo(xs[best], padT + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = teal;
    ctx.beginPath();
    ctx.arc(xs[best], ys[best], 3.8, 0, Math.PI * 2);
    ctx.fill();

    const tip = `${pcts[best]}% steady`;
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    const tw = ctx.measureText(tip).width + 12;
    const bx = Math.min(width - padR - tw, Math.max(padL, xs[best] - tw * 0.5));
    ctx.fillStyle = isDarkMode ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.95)';
    ctx.strokeStyle = isDarkMode ? 'rgba(45,212,191,0.45)' : 'rgba(13,148,136,0.4)';
    ctx.beginPath();
    ctx.roundRect(bx, padT + 2, tw, 18, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.textAlign = 'left';
    ctx.fillText(tip, bx + 6, padT + 14.5);
  }
  ctx.textAlign = 'left';
}
