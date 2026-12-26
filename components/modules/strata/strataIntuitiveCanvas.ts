import type { StratumKey, StrataShares } from '../../../services/strataDsp';
import { traceMonotoneSpline } from '../../../services/superfluidSpectrum.ts';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export interface StrataPuritySummary {
  heartbeatPurityPct: number | null;
  muscleStillnessPct: number | null;
  tierLabel: 'Pure Signal' | 'Clear Signal' | 'Tense Muscles' | 'Beat-Timing Sensor' | 'Warming Up' | 'Standby';
  tierTone: 'teal' | 'sky' | 'amber';
  statusLine: string;
}

export interface StrataPurityInput {
  sourceMode: string;
  hasLiveSignal: boolean;
  isWarmingUp: boolean;
  warmupProgress: number;
  sqiGated: boolean;
  isStale: boolean;
  shares: StrataShares | null;
  emgIndex: number;
}

export function computeStrataPuritySummary(input: StrataPurityInput): StrataPuritySummary {
  if (input.sourceMode === 'BLE_HRM_RR_ONLY') {
    return {
      heartbeatPurityPct: null,
      muscleStillnessPct: null,
      tierLabel: 'Beat-Timing Sensor',
      tierTone: 'amber',
      statusLine: 'This sensor sends beat timing only — connect a Polar H10 chest strap to separate signal layers.'
    };
  }

  if (!input.hasLiveSignal) {
    return {
      heartbeatPurityPct: null,
      muscleStillnessPct: null,
      tierLabel: 'Standby',
      tierTone: 'sky',
      statusLine: 'Connect a Polar H10 chest strap (or start Demo Mode) to peel your heartbeat into calm layers.'
    };
  }

  if (input.isStale) {
    return {
      heartbeatPurityPct: null,
      muscleStillnessPct: null,
      tierLabel: 'Tense Muscles',
      tierTone: 'amber',
      statusLine: 'Heartbeat signal paused — check chest strap contact or Bluetooth connection.'
    };
  }

  if (input.isWarmingUp || !input.shares) {
    const pct = clamp(Math.round(input.warmupProgress * 100), 0, 100);
    return {
      heartbeatPurityPct: null,
      muscleStillnessPct: null,
      tierLabel: 'Warming Up',
      tierTone: 'sky',
      statusLine: `Separating your heartbeat layers (${pct}% ready). Relax your chest and shoulders.`
    };
  }

  const heartbeatPurityPct = clamp(Math.round((input.shares.QRS + input.shares.SLOPE) * 100), 0, 100);
  const muscleStillnessPct = clamp(100 - Math.round(input.emgIndex), 0, 100);

  if (input.sqiGated || muscleStillnessPct < 65) {
    return {
      heartbeatPurityPct,
      muscleStillnessPct,
      tierLabel: 'Tense Muscles',
      tierTone: 'amber',
      statusLine: 'Try dropping your shoulders and softening your jaw so the heartbeat layers clear up.'
    };
  }

  if (heartbeatPurityPct >= 70 && muscleStillnessPct >= 80) {
    return {
      heartbeatPurityPct,
      muscleStillnessPct,
      tierLabel: 'Pure Signal',
      tierTone: 'teal',
      statusLine: 'Crisp heartbeat spark with quiet shoulder and chest muscles.'
    };
  }

  return {
    heartbeatPurityPct,
    muscleStillnessPct,
    tierLabel: 'Clear Signal',
    tierTone: 'sky',
    statusLine: 'Heartbeat layers are steady. Slow breathing helps smooth out the baseline wave.'
  };
}

export function buildStrataIntuitiveCoachingLine(input: StrataPurityInput): string {
  return computeStrataPuritySummary(input).statusLine;
}

export function formatStrataDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}m ${String(r).padStart(2, '0')}s` : `${r}s`;
}

export function formatClockHour12(hourFloat: number): string {
  if (!Number.isFinite(hourFloat)) return '--';
  const wrapped = ((hourFloat % 24) + 24) % 24;
  let h = Math.floor(wrapped);
  let m = Math.round((wrapped - h) * 60);
  if (m === 60) {
    h = (h + 1) % 24;
    m = 0;
  }
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export interface DailyBodyClockSummary {
  dailyRhythmPct: number | null;
  tierLabel: 'Strong Rhythm' | 'Mildly Flat' | 'Shifted Rhythm' | 'Needs More Check-Ins';
  tierTone: 'teal' | 'sky' | 'amber';
  peakCalmTime: string;
  swingMs: number | null;
  statusLine: string;
}

export function computeDailyBodyClockSummary(args: {
  ready: boolean;
  rSquared: number;
  amplitude24h: number;
  acrophase24hHours: number;
  circadianStatus: 'ROBUST_RHYTHM' | 'FLATTENED' | 'PHASE_INVERTED';
  epochCount: number;
}): DailyBodyClockSummary {
  if (!args.ready || args.epochCount < 4) {
    return {
      dailyRhythmPct: null,
      tierLabel: 'Needs More Check-Ins',
      tierTone: 'sky',
      peakCalmTime: '--',
      swingMs: null,
      statusLine: 'Log a few check-ins across morning, afternoon, and night (or view Sample Healthy Day).'
    };
  }

  const dailyRhythmPct = clamp(Math.round(args.rSquared * 100), 0, 100);
  const peakCalmTime = formatClockHour12(args.acrophase24hHours);
  const swingMs = Math.max(0, Math.round(args.amplitude24h * 2));

  if (args.circadianStatus === 'PHASE_INVERTED') {
    return {
      dailyRhythmPct,
      tierLabel: 'Shifted Rhythm',
      tierTone: 'amber',
      peakCalmTime,
      swingMs,
      statusLine: `Your deepest calm window shifted toward ${peakCalmTime} — gentle morning light helps realign your clock.`
    };
  }

  if (args.circadianStatus === 'FLATTENED' || dailyRhythmPct < 45) {
    return {
      dailyRhythmPct,
      tierLabel: 'Mildly Flat',
      tierTone: 'sky',
      peakCalmTime,
      swingMs,
      statusLine: `Day-to-night calm swing looks flatter than usual (peak near ${peakCalmTime}). Steady sleep times help deepen it.`
    };
  }

  return {
    dailyRhythmPct,
    tierLabel: 'Strong Rhythm',
    tierTone: 'teal',
    peakCalmTime,
    swingMs,
    statusLine: `Strong day-to-night rhythm — deepest calm recovery peaks overnight around ${peakCalmTime}.`
  };
}

/**
 * 60 fps Signal Purity ring dial.
 */
export function drawStrataPurityDialCanvas(args: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  elapsed: number;
  purityPct: number | null;
  warmupProgress: number;
  isWarmingUp: boolean;
  isDarkMode: boolean;
}): void {
  const { ctx, width, height, elapsed, purityPct, warmupProgress, isWarmingUp, isDarkMode } = args;
  ctx.clearRect(0, 0, width, height);

  const cx = width * 0.5;
  const cy = height * 0.5;
  const r = Math.min(width, height) * 0.4;
  const track = isDarkMode ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.10)';
  const teal = isDarkMode ? '#2dd4bf' : '#0d9488';
  const sky = isDarkMode ? '#38bdf8' : '#0284c7';
  const amber = isDarkMode ? '#fbbf24' : '#b45309';
  const ink = isDarkMode ? '#f1f5f9' : '#0f172a';
  const muted = isDarkMode ? '#94a3b8' : '#475569';

  const pulse = 0.5 + 0.5 * Math.sin(elapsed * 1.4);
  const frac = purityPct !== null ? purityPct / 100 : isWarmingUp ? clamp(warmupProgress, 0, 1) : 0;
  const color = purityPct === null ? sky : purityPct >= 70 ? teal : purityPct >= 45 ? sky : amber;

  if (purityPct !== null && purityPct >= 70) {
    ctx.strokeStyle = isDarkMode
      ? `rgba(45,212,191,${0.14 + pulse * 0.14})`
      : `rgba(13,148,136,${0.10 + pulse * 0.10})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 7 + pulse * 2.5, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.lineWidth = 9.5;
  ctx.strokeStyle = track;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  if (frac > 0.01) {
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ink;
  ctx.font = '700 24px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(purityPct !== null ? `${purityPct}%` : '--', cx, cy - 6);

  ctx.fillStyle = muted;
  ctx.font = '600 8.5px Inter, system-ui, sans-serif';
  ctx.fillText(purityPct !== null ? 'SIGNAL PURITY' : isWarmingUp ? 'WARMING UP' : 'WAITING', cx, cy + 13);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
}

/**
 * 60 fps 4-lane stacked horizontal waveform canvas fed directly by pre-reconstructed Haar DWT bands.
 */
export function drawIntuitiveFourLayerWavesCanvas(args: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  recon: Record<StratumKey, Float32Array> | null;
  focus: 'ALL' | StratumKey;
  isDarkMode: boolean;
}): void {
  const { ctx, width, height, recon, focus, isDarkMode } = args;
  ctx.clearRect(0, 0, width, height);

  const lanes: { key: StratumKey; label: string; dark: string; light: string }[] = [
    { key: 'QRS', label: 'Heart Spark', dark: '#2dd4bf', light: '#0d9488' },
    { key: 'SLOPE', label: 'Recovery Wave', dark: '#38bdf8', light: '#0284c7' },
    { key: 'SLOW', label: 'Breathing Tide', dark: '#a78bfa', light: '#7c3aed' },
    { key: 'SURFACE', label: 'Muscle Static', dark: '#64748b', light: '#475569' }
  ];

  const laneH = height / lanes.length;
  const labelW = 94;
  const padR = 12;
  const plotW = Math.max(20, width - labelW - padR);
  const sepColor = isDarkMode ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.09)';
  const muted = isDarkMode ? '#94a3b8' : '#475569';

  lanes.forEach((lane, idx) => {
    const top = idx * laneH;
    const mid = top + laneH * 0.5;
    const isActive = focus === 'ALL' || focus === lane.key;
    const stroke = isDarkMode ? lane.dark : lane.light;

    if (idx > 0) {
      ctx.strokeStyle = sepColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(8, top);
      ctx.lineTo(width - padR, top);
      ctx.stroke();
    }

    // Center guide
    ctx.save();
    ctx.globalAlpha = isActive ? 0.35 : 0.14;
    ctx.strokeStyle = sepColor;
    ctx.beginPath();
    ctx.moveTo(labelW, mid);
    ctx.lineTo(width - padR, mid);
    ctx.stroke();

    // Label
    ctx.globalAlpha = isActive ? 1 : 0.38;
    ctx.fillStyle = isActive ? stroke : muted;
    ctx.font = '600 10.5px Inter, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(lane.label, 10, mid);

    const arr = recon ? recon[lane.key] : null;
    if (arr && arr.length >= 2) {
      let maxAbs = 0;
      for (let k = 0; k < arr.length; k++) {
        const av = Math.abs(arr[k]);
        if (av > maxAbs) maxAbs = av;
      }
      // Keep quiet muscle static visibly gentle rather than amplifying pure floor noise
      const scale = lane.key === 'SURFACE' ? Math.max(maxAbs, 0.08) : Math.max(maxAbs, 0.04);
      const ampPx = laneH * 0.38;

      ctx.strokeStyle = stroke;
      ctx.lineWidth = isActive ? (focus === lane.key ? 2.1 : 1.6) : 1.0;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();

      const step = Math.max(1, Math.floor(arr.length / Math.max(80, Math.floor(plotW))));
      let first = true;
      for (let k = 0; k < arr.length; k += step) {
        const x = labelW + (k / Math.max(1, arr.length - 1)) * plotW;
        const y = mid - clamp(arr[k] / scale, -1, 1) * ampPx;
        if (first) {
          ctx.moveTo(x, y);
          first = false;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    } else {
      ctx.fillStyle = muted;
      ctx.font = '10px Inter, system-ui, sans-serif';
      ctx.fillText('waiting for live beats...', labelW + 8, mid);
    }

    ctx.restore();
  });

  ctx.textBaseline = 'alphabetic';
}

/**
 * 24-hour Daily Body Clock dial highlighting overnight calm peak and daytime active window.
 */
export function drawDailyBodyClockDialCanvas(args: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dailyRhythmPct: number | null;
  peakHour: number;
  isDarkMode: boolean;
}): void {
  const { ctx, width, height, dailyRhythmPct, peakHour, isDarkMode } = args;
  ctx.clearRect(0, 0, width, height);

  const cx = width * 0.5;
  const cy = height * 0.5;
  const r = Math.min(width, height) * 0.37;
  const track = isDarkMode ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.10)';
  const teal = isDarkMode ? '#2dd4bf' : '#0d9488';
  const amber = isDarkMode ? '#fbbf24' : '#b45309';
  const ink = isDarkMode ? '#f1f5f9' : '#0f172a';
  const muted = isDarkMode ? '#94a3b8' : '#475569';

  const angleForHour = (h: number) => -Math.PI / 2 + ((((h % 24) + 24) % 24) / 24) * Math.PI * 2;

  // Base 24h track
  ctx.lineWidth = 10;
  ctx.strokeStyle = track;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  // Overnight deep calm arc (centered on peakHour, +-3.5h)
  ctx.strokeStyle = teal;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, r, angleForHour(peakHour - 3.5), angleForHour(peakHour + 3.5));
  ctx.stroke();

  // Daytime warm band (10 AM - 6 PM)
  ctx.strokeStyle = isDarkMode ? 'rgba(251,191,36,0.45)' : 'rgba(180,83,9,0.35)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 12, angleForHour(10), angleForHour(18));
  ctx.stroke();

  // Peak calm marker dot
  const pAng = angleForHour(peakHour);
  ctx.fillStyle = teal;
  ctx.beginPath();
  ctx.arc(cx + Math.cos(pAng) * r, cy + Math.sin(pAng) * r, 5, 0, Math.PI * 2);
  ctx.fill();

  // Clock cardinal labels (12A, 6A, 12P, 6P)
  ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = muted;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lblR = r + 15;
  ctx.fillText('12A', cx, cy - lblR);
  ctx.fillText('6A', cx + lblR + 2, cy);
  ctx.fillText('12P', cx, cy + lblR);
  ctx.fillText('6P', cx - lblR - 2, cy);

  // Center readout
  ctx.fillStyle = ink;
  ctx.font = '700 26px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(dailyRhythmPct !== null ? `${dailyRhythmPct}%` : '--', cx, cy - 6);
  ctx.fillStyle = dailyRhythmPct !== null ? (dailyRhythmPct >= 45 ? teal : amber) : muted;
  ctx.font = '600 8.5px Inter, system-ui, sans-serif';
  ctx.fillText(dailyRhythmPct !== null ? 'DAILY RHYTHM' : 'LOG CHECK-INS', cx, cy + 13);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
}

/**
 * Smooth 24-hour Calm & Energy curve with hover tooltip.
 */
export function drawDailyCalmCurveCanvas(args: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  curve: ReadonlyArray<{ hour: number; observed: number; fitted: number }>;
  hoverX: number | null;
  isDarkMode: boolean;
}): void {
  const { ctx, width, height, curve, hoverX, isDarkMode } = args;
  ctx.clearRect(0, 0, width, height);

  const padL = 36;
  const padR = 14;
  const padT = 22;
  const padB = 24;
  const plotW = Math.max(20, width - padL - padR);
  const plotH = Math.max(20, height - padT - padB);

  const teal = isDarkMode ? '#2dd4bf' : '#0d9488';
  const sky = isDarkMode ? '#38bdf8' : '#0284c7';
  const grid = isDarkMode ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.09)';
  const muted = isDarkMode ? '#94a3b8' : '#475569';
  const ink = isDarkMode ? '#f1f5f9' : '#0f172a';

  // Soft night recovery tint (10 PM - 6 AM: 0..6 and 22..24)
  ctx.fillStyle = isDarkMode ? 'rgba(45,212,191,0.06)' : 'rgba(13,148,136,0.05)';
  ctx.fillRect(padL, padT, (6 / 24) * plotW, plotH);
  ctx.fillRect(padL + (22 / 24) * plotW, padT, (2 / 24) * plotW, plotH);

  // Grid lines
  for (let r = 0; r <= 2; r++) {
    const gy = padT + (plotH * r) / 2;
    ctx.strokeStyle = grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, gy);
    ctx.lineTo(width - padR, gy);
    ctx.stroke();
  }

  // Hour ticks
  ctx.fillStyle = muted;
  ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  for (const h of [0, 6, 12, 18, 24]) {
    const tx = padL + (h / 24) * plotW;
    ctx.fillText(h === 0 || h === 24 ? '12A' : h === 6 ? '6A' : h === 12 ? '12P' : '6P', tx, height - 7);
  }

  if (curve.length < 3) {
    ctx.fillStyle = muted;
    ctx.font = '11px Inter, system-ui, sans-serif';
    ctx.fillText('Save check-ins across the day or switch to Sample Healthy Day.', padL + plotW * 0.5, padT + plotH * 0.52);
    ctx.textAlign = 'left';
    return;
  }

  const sorted = [...curve].sort((a, b) => a.hour - b.hour);
  let lo = Infinity;
  let hi = -Infinity;
  for (const pt of sorted) {
    if (pt.fitted < lo) lo = pt.fitted;
    if (pt.observed < lo) lo = pt.observed;
    if (pt.fitted > hi) hi = pt.fitted;
    if (pt.observed > hi) hi = pt.observed;
  }
  const margin = Math.max(4, (hi - lo) * 0.2);
  lo = Math.max(0, lo - margin);
  hi = hi + margin;
  const span = Math.max(1, hi - lo);

  const xs = sorted.map(p => padL + clamp(p.hour / 24, 0, 1) * plotW);
  const fYs = sorted.map(p => padT + (1 - (p.fitted - lo) / span) * plotH);
  const oYs = sorted.map(p => padT + (1 - (p.observed - lo) / span) * plotH);

  // Fill under smooth rhythm curve
  const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
  grad.addColorStop(0, isDarkMode ? 'rgba(45,212,191,0.28)' : 'rgba(13,148,136,0.20)');
  grad.addColorStop(1, 'rgba(45,212,191,0)');
  ctx.beginPath();
  ctx.moveTo(xs[0], padT + plotH);
  traceMonotoneSpline(ctx, xs, fYs, xs.length, true);
  ctx.lineTo(xs[xs.length - 1], padT + plotH);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Smooth curve stroke
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = teal;
  ctx.beginPath();
  traceMonotoneSpline(ctx, xs, fYs, xs.length, false);
  ctx.stroke();

  // Observed check-in dots
  ctx.fillStyle = sky;
  for (let i = 0; i < sorted.length; i++) {
    ctx.beginPath();
    ctx.arc(xs[i], oYs[i], 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Hover tooltip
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
    ctx.arc(xs[best], fYs[best], 4.2, 0, Math.PI * 2);
    ctx.fill();

    const tip = `${formatClockHour12(sorted[best].hour)} - ${Math.round(sorted[best].observed)} ms calm`;
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    const tw = ctx.measureText(tip).width + 12;
    const bx = Math.min(width - padR - tw, Math.max(padL, xs[best] - tw * 0.5));
    ctx.fillStyle = isDarkMode ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.95)';
    ctx.strokeStyle = isDarkMode ? 'rgba(45,212,191,0.45)' : 'rgba(13,148,136,0.4)';
    ctx.beginPath();
    ctx.roundRect(bx, padT - 1, tw, 18, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.textAlign = 'left';
    ctx.fillText(tip, bx + 6, padT + 11.5);
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = muted;
  ctx.font = '600 9.5px Inter, system-ui, sans-serif';
  ctx.fillText('Night Recovery', padL + 4, 14);
}
