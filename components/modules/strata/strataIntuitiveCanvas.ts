import type { StratumKey, StrataShares } from '../../../services/strataDsp';
import { fade, getChartColors, setChartFont } from '../../../services/chartColors.ts';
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
  const { ctx, width, height, purityPct, warmupProgress, isWarmingUp } = args;
  ctx.clearRect(0, 0, width, height);

  const c = getChartColors();
  const cx = width * 0.5;
  const cy = height * 0.5;
  const r = Math.min(width, height) * 0.4;

  const frac = purityPct !== null ? purityPct / 100 : isWarmingUp ? clamp(warmupProgress, 0, 1) : 0;
  const color =
    purityPct === null
      ? c.muted
      : purityPct >= 70
        ? c.goal
        : purityPct >= 45
          ? c.heart
          : c.attention;

  ctx.lineWidth = 9.5;
  ctx.strokeStyle = c.track;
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
  ctx.fillStyle = c.ink;
  setChartFont(ctx, 24, 'number', 700);
  ctx.fillText(purityPct !== null ? `${purityPct}%` : '--', cx, cy - 6);

  ctx.fillStyle = c.muted;
  setChartFont(ctx, 10, 'body', 600);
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
  const { ctx, width, height, recon, focus } = args;
  ctx.clearRect(0, 0, width, height);

  const c = getChartColors();
  const lanes: { key: StratumKey; label: string; color: string; textColor: string }[] = [
    { key: 'QRS', label: 'Heart Spark', color: c.heart, textColor: c.heartText },
    { key: 'SLOPE', label: 'Recovery Wave', color: c.heartSoft, textColor: c.heartSoftText },
    { key: 'SLOW', label: 'Breathing Tide', color: c.breath, textColor: c.breathText },
    { key: 'SURFACE', label: 'Muscle Static', color: c.neutral, textColor: c.muted }
  ];

  const laneH = height / lanes.length;
  const labelW = 94;
  const padR = 12;
  const plotW = Math.max(20, width - labelW - padR);

  lanes.forEach((lane, idx) => {
    const top = idx * laneH;
    const mid = top + laneH * 0.5;
    const isActive = focus === 'ALL' || focus === lane.key;

    if (idx > 0) {
      ctx.strokeStyle = c.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(8, top);
      ctx.lineTo(width - padR, top);
      ctx.stroke();
    }

    // Center guide
    ctx.save();
    ctx.globalAlpha = isActive ? 0.35 : 0.14;
    ctx.strokeStyle = c.grid;
    ctx.beginPath();
    ctx.moveTo(labelW, mid);
    ctx.lineTo(width - padR, mid);
    ctx.stroke();

    // Label
    ctx.globalAlpha = isActive ? 1 : 0.38;
    ctx.fillStyle = isActive ? lane.textColor : c.muted;
    setChartFont(ctx, 10.5, 'body', 600);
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

      ctx.strokeStyle = lane.color;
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
      ctx.fillStyle = c.muted;
      setChartFont(ctx, 10, 'body');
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
  const { ctx, width, height, dailyRhythmPct, peakHour } = args;
  ctx.clearRect(0, 0, width, height);

  const c = getChartColors();
  const cx = width * 0.5;
  const cy = height * 0.5;
  const r = Math.min(width, height) * 0.37;

  const angleForHour = (h: number) => -Math.PI / 2 + ((((h % 24) + 24) % 24) / 24) * Math.PI * 2;

  // Base 24h track
  ctx.lineWidth = 10;
  ctx.strokeStyle = c.track;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  // Overnight deep calm arc (centered on peakHour, +-3.5h)
  ctx.strokeStyle = c.heart;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, r, angleForHour(peakHour - 3.5), angleForHour(peakHour + 3.5));
  ctx.stroke();

  // Daytime band marker (10 AM - 6 PM)
  ctx.strokeStyle = fade(c.neutral, 0.45);
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 12, angleForHour(10), angleForHour(18));
  ctx.stroke();

  // Peak calm marker dot
  const pAng = angleForHour(peakHour);
  ctx.fillStyle = c.heart;
  ctx.beginPath();
  ctx.arc(cx + Math.cos(pAng) * r, cy + Math.sin(pAng) * r, 5, 0, Math.PI * 2);
  ctx.fill();

  // Clock cardinal labels (12A, 6A, 12P, 6P)
  setChartFont(ctx, 10, 'number', 600);
  ctx.fillStyle = c.neutral;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lblR = r + 15;
  ctx.fillText('12A', cx, cy - lblR);
  ctx.fillText('6A', cx + lblR + 2, cy);
  ctx.fillText('12P', cx, cy + lblR);
  ctx.fillText('6P', cx - lblR - 2, cy);

  // Center readout
  ctx.fillStyle = c.ink;
  setChartFont(ctx, 26, 'number', 700);
  ctx.fillText(dailyRhythmPct !== null ? `${dailyRhythmPct}%` : '--', cx, cy - 6);
  ctx.fillStyle = dailyRhythmPct !== null ? (dailyRhythmPct >= 45 ? c.heartText : c.attentionText) : c.muted;
  setChartFont(ctx, 10, 'body', 600);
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
  const { ctx, width, height, curve, hoverX } = args;
  ctx.clearRect(0, 0, width, height);

  const c = getChartColors();
  const padL = 36;
  const padR = 14;
  const padT = 22;
  const padB = 24;
  const plotW = Math.max(20, width - padL - padR);
  const plotH = Math.max(20, height - padT - padB);

  // Soft night recovery tint (10 PM - 6 AM: 0..6 and 22..24)
  ctx.fillStyle = c.zoneFill;
  ctx.fillRect(padL, padT, (6 / 24) * plotW, plotH);
  ctx.fillRect(padL + (22 / 24) * plotW, padT, (2 / 24) * plotW, plotH);

  // Grid lines
  for (let r = 0; r <= 2; r++) {
    const gy = padT + (plotH * r) / 2;
    ctx.strokeStyle = c.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, gy);
    ctx.lineTo(width - padR, gy);
    ctx.stroke();
  }

  // Hour ticks
  ctx.fillStyle = c.muted;
  setChartFont(ctx, 10, 'number');
  ctx.textAlign = 'center';
  for (const h of [0, 6, 12, 18, 24]) {
    const tx = padL + (h / 24) * plotW;
    ctx.fillText(h === 0 || h === 24 ? '12A' : h === 6 ? '6A' : h === 12 ? '12P' : '6P', tx, height - 7);
  }

  if (curve.length < 3) {
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 11, 'body');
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
  grad.addColorStop(0, fade(c.heart, c.isDark ? 0.28 : 0.20));
  grad.addColorStop(1, fade(c.heart, 0));
  ctx.beginPath();
  ctx.moveTo(xs[0], padT + plotH);
  traceMonotoneSpline(ctx, xs, fYs, xs.length, true);
  ctx.lineTo(xs[xs.length - 1], padT + plotH);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Smooth curve stroke
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = c.heart;
  ctx.beginPath();
  traceMonotoneSpline(ctx, xs, fYs, xs.length, false);
  ctx.stroke();

  // Observed check-in dots
  ctx.fillStyle = c.heartSoft;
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
    ctx.strokeStyle = c.cursor;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(xs[best], padT);
    ctx.lineTo(xs[best], padT + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = c.heart;
    ctx.beginPath();
    ctx.arc(xs[best], fYs[best], 4.2, 0, Math.PI * 2);
    ctx.fill();

    const tip = `${formatClockHour12(sorted[best].hour)} - ${Math.round(sorted[best].observed)} ms calm`;
    setChartFont(ctx, 10, 'number', 600);
    const tw = ctx.measureText(tip).width + 12;
    const bx = Math.min(width - padR - tw, Math.max(padL, xs[best] - tw * 0.5));
    ctx.fillStyle = c.tipBg;
    ctx.strokeStyle = c.tipBorder;
    ctx.beginPath();
    ctx.roundRect(bx, padT - 1, tw, 18, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = c.ink;
    ctx.textAlign = 'left';
    ctx.fillText(tip, bx + 6, padT + 11.5);
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = c.zoneText;
  setChartFont(ctx, 10, 'body', 600);
  ctx.fillText('Night Recovery', padL + 4, 14);
}
