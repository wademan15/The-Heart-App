import { beatGlow } from '../../../services/beatGlow.ts';
import { fillWrappedCentered } from '../../../services/canvasText.ts';
import { fade, getChartColors, setChartFont } from '../../../services/chartColors.ts';
import type { CanvasDrawContext } from '../../shared/CanvasStage';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives';
import {
  SEISMIC_ENS_POINTS,
  SEISMIC_ENS_PRE_MS,
  SEISMIC_ENS_STEP_MS,
  SEISMIC_MIN_WARMUP_BEATS,
  type SeismicBaseline,
  type SeismicHistoryPoint,
  type SeismicOperationalState,
  type SeismicProvenance,
  type SeismicRawSnapshot
} from '../../../services/seismicDsp.ts';

export interface SeismicIntuitiveSummary {
  sensorMissing: boolean;
  ready: boolean;
  valvePct: number;
  stillnessPct: number;
  consistencyPct: number;
  valveClarityPct: number | null;
  warmupPct: number;
  tierLabel: string;
  tierTone: 'teal' | 'sky' | 'amber' | 'slate';
  squeezeValue: string;
  squeezeSub: string;
  streakValue: string;
  streakSub: string;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : lo;

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** The number on the dial, the trend and the saved reference: sharp taps, beats that look alike, a still chest. */
export function clarityOf(sharpnessPct: number, consistencyPct: number, stillnessPct: number): number {
  return clamp(Math.round(0.45 * sharpnessPct + 0.35 * consistencyPct + 0.2 * stillnessPct), 0, 100);
}

export function computeSeismicIntuitiveSummary(args: {
  snap: SeismicRawSnapshot;
  opState: SeismicOperationalState;
  provenance: SeismicProvenance;
  activeBaseline: SeismicBaseline | null;
  streakSec: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  isAccActive?: boolean;
}): SeismicIntuitiveSummary {
  const { snap, opState, provenance, activeBaseline, streakSec, isConnected, isSimulating, isAccActive } = args;
  const sensorMissing = Boolean(isConnected && !isSimulating && !isAccActive && !snap.hasData);
  const isLiveOp = opState === 'CRISP_VALVES' || opState === 'TRACKING';
  const warmupDone = snap.beats >= SEISMIC_MIN_WARMUP_BEATS;

  const ready =
    isLiveOp &&
    snap.hasData &&
    warmupDone &&
    !provenance.isSqiGated &&
    !provenance.isStale &&
    !sensorMissing;

  const valvePct =
    snap.valveReady && snap.hasData && warmupDone ? clamp(Math.round(snap.valveIndex * 100), 0, 100) : 0;
  const stillnessPct = snap.hasData && opState !== 'STALE' ? clamp(Math.round(snap.stillness), 0, 100) : 0;
  const consistencyPct = snap.ensemble && opState !== 'STALE' ? clamp(Math.round(snap.consistency), 0, 100) : 0;

  const valveClarityPct = ready ? clarityOf(valvePct, consistencyPct, stillnessPct) : null;

  const warmupPct = sensorMissing
    ? 0
    : ready
      ? 100
      : clamp(Math.round((snap.beats / Math.max(1, SEISMIC_MIN_WARMUP_BEATS)) * 100), 0, 99);

  let tierLabel = 'Warming Up';
  let tierTone: SeismicIntuitiveSummary['tierTone'] = 'slate';
  if (valveClarityPct !== null) {
    if (valveClarityPct >= 75) {
      tierLabel = 'Crisp Lub-Dub';
      tierTone = 'teal';
    } else if (valveClarityPct >= 48) {
      tierLabel = 'Steady Taps';
      tierTone = 'sky';
    } else {
      tierLabel = 'Soft / Moving';
      tierTone = 'sky';
    }
  } else if (sensorMissing) {
    tierLabel = 'Needs Motion Strap';
    tierTone = 'amber';
  } else if (warmupDone && opState === 'MOTION_ARTIFACT') {
    tierLabel = 'Sit Still';
    tierTone = 'amber';
  } else if (warmupDone && (opState === 'SQI_GATED' || provenance.isSqiGated)) {
    tierLabel = 'Adjust Strap';
    tierTone = 'amber';
  } else if (opState === 'LOW_RATE') {
    tierLabel = 'Slow Sensor';
    tierTone = 'amber';
  } else if (opState === 'NO_CLEAR_BEAT') {
    tierLabel = 'Too Faint';
    tierTone = 'amber';
  }

  let squeezeValue = '--';
  let squeezeSub = warmupDone ? 'Waiting for steady beat shape' : 'Gathering clean heartbeats';
  if (ready && snap.lvetMs !== null && Number.isFinite(snap.lvetMs)) {
    const lvet = Math.round(snap.lvetMs);
    squeezeValue = `${lvet} ms push`;
    if (activeBaseline?.lvetMs !== null && activeBaseline?.lvetMs !== undefined) {
      const diff = lvet - Math.round(activeBaseline.lvetMs);
      squeezeSub = `${diff >= 0 ? '+' : ''}${diff} ms vs. calm ref`;
    } else {
      squeezeSub = 'Within your rested range';
    }
  }

  const streakValue = fmtDuration(streakSec);
  const streakSub =
    snap.ensemble && opState !== 'STALE'
      ? `${consistencyPct}% beat-to-beat match`
      : 'Sit still to start streak';

  return {
    sensorMissing,
    ready,
    valvePct,
    stillnessPct,
    consistencyPct,
    valveClarityPct,
    warmupPct,
    tierLabel,
    tierTone,
    squeezeValue,
    squeezeSub,
    streakValue,
    streakSub
  };
}

export function buildSeismicIntuitiveCoaching(args: {
  snap: SeismicRawSnapshot;
  opState: SeismicOperationalState;
  summary: SeismicIntuitiveSummary;
  isFrozen: boolean;
  pacerRunning: boolean;
}): IntuitiveLiveCoaching {
  const { snap, opState, summary, isFrozen, pacerRunning } = args;

  if (summary.sensorMissing) {
    return {
      tone: 'amber',
      text: 'Valve Motion needs a chest strap with built-in motion sensing (Polar H10) to feel each heartbeat tap.'
    };
  }
  if (isFrozen) {
    return {
      tone: 'sky',
      text: 'View paused for inspection — tap Resume to keep following your live chest valve taps.'
    };
  }
  if (opState === 'DISCONNECTED' || !snap.hasData) {
    return {
      tone: 'neutral',
      text: 'Connect your chest strap or start Demo Mode to watch your two gentle heart valve taps.'
    };
  }
  if (opState === 'STALE') {
    return {
      tone: 'amber',
      text: 'Chest motion feed paused briefly — check strap fit so live valve shapes resume.'
    };
  }
  if (snap.beats < SEISMIC_MIN_WARMUP_BEATS) {
    return {
      tone: 'sky',
      text: `Gathering clean heartbeats (${snap.beats} of ${SEISMIC_MIN_WARMUP_BEATS}) to map your valve tap shape.`
    };
  }
  if (opState === 'MOTION_ARTIFACT') {
    return {
      tone: 'amber',
      text: 'Sit back and soften your shoulders so your chest taps stand out clearly.'
    };
  }
  if (opState === 'SQI_GATED') {
    return {
      tone: 'amber',
      text: 'Extra strap movement detected — rest still briefly while your valve shape settles.'
    };
  }
  if (opState === 'LOW_RATE') {
    return {
      tone: 'amber',
      text: 'Your motion feed is running slowly, so fine tap sharpness is soft right now.'
    };
  }
  if (opState === 'NO_CLEAR_BEAT') {
    return {
      tone: 'amber',
      text: 'Your heart taps are too faint to read yet. Snug the strap just under your chest, lean back and let a slow breath out.'
    };
  }
  if ((summary.valveClarityPct ?? 0) >= 75) {
    return {
      tone: 'teal',
      text: 'Two crisp valve taps (Lub and Dub) repeat steadily with each heartbeat.'
    };
  }
  if (pacerRunning) {
    return {
      tone: 'sky',
      text: 'Slow 6/min breathing steadies your ribcage so both valve taps stand out smoothly.'
    };
  }
  return {
    tone: 'sky',
    text: 'Rest your back and soften your exhale to bring both chest taps into clearer focus.'
  };
}

export function drawSeismicValveClarityDialCanvas(
  frame: CanvasDrawContext,
  opts: {
    pct: number | null;
    warmupPct: number;
    tierTone: SeismicIntuitiveSummary['tierTone'];
    isDarkMode: boolean;
    atGoal?: boolean;
  }
): void {
  const { ctx, width: w, height: h } = frame;
  const { pct, warmupPct, tierTone, atGoal } = opts;
  const c = getChartColors();
  ctx.clearRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2;
  const r = Math.max(42, Math.min(w, h) * 0.4);
  const trackW = Math.max(9, r * 0.16);

  ctx.save();
  // Outer track
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = c.track;
  ctx.lineWidth = trackW;
  ctx.stroke();

  // Lub, then a softer dub 300 ms later, on each real beat as extra arc thickness
  const now = performance.now();
  const pulse = Math.max(beatGlow(now), 0.72 * beatGlow(now - 300));

  const progress = pct !== null ? clamp(pct / 100, 0, 1) : clamp(warmupPct / 100, 0, 1);
  const start = -Math.PI / 2;
  const end = start + Math.PI * 2 * Math.max(0.02, progress);
  const arcColor =
    pct === null
      ? c.muted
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
  ctx.arc(cx, cy, r, start, end);
  ctx.strokeStyle = grad;
  ctx.lineWidth = trackW + pulse * 2.5;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = c.ink;
  setChartFont(ctx, Math.round(r * 0.56), 'number', 700);
  ctx.fillText(pct !== null ? `${pct}%` : '--', cx, cy - r * 0.09);

  ctx.fillStyle = c.muted;
  setChartFont(ctx, Math.max(10, Math.round(r * 0.14)), 'body', 600);
  ctx.fillText(pct !== null ? 'VALVE CLARITY' : `${Math.round(warmupPct)}% READY`, cx, cy + r * 0.28);
  ctx.restore();
}

function traceSmooth(ctx: CanvasRenderingContext2D, xs: number[], ys: number[]): void {
  if (xs.length === 0) return;
  ctx.moveTo(xs[0], ys[0]);
  if (xs.length === 1) return;
  for (let i = 0; i < xs.length - 1; i++) {
    const xMid = (xs[i] + xs[i + 1]) / 2;
    const yMid = (ys[i] + ys[i + 1]) / 2;
    ctx.quadraticCurveTo(xs[i], ys[i], xMid, yMid);
  }
  ctx.lineTo(xs[xs.length - 1], ys[ys.length - 1]);
}

export function drawSeismicSingleBeatCanvas(
  frame: CanvasDrawContext,
  opts: {
    snap: SeismicRawSnapshot;
    activeBaseline: SeismicBaseline | null;
    isDarkMode: boolean;
  }
): void {
  const { ctx, width: w, height: h, calm } = frame;
  const { snap, activeBaseline } = opts;
  const c = getChartColors();
  ctx.clearRect(0, 0, w, h);

  const compact = w < 440;
  const padL = compact ? 18 : 30;
  const padR = compact ? 18 : 30;
  const padT = 30;
  const padB = 28;
  const plotW = Math.max(60, w - padL - padR);
  const plotH = Math.max(60, h - padT - padB);
  const midY = padT + plotH * 0.52;

  const ens = snap.ensemble;
  if (!ens || !snap.hasData) {
    ctx.save();
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 12, 'body', 500);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const msg = !snap.hasData
      ? 'Waiting for chest strap motion signal...'
      : `Gathering clean heartbeats (${snap.beats} of ${SEISMIC_MIN_WARMUP_BEATS})`;
    fillWrappedCentered(ctx, msg, w / 2, h / 2, Math.max(80, w - 32));
    ctx.restore();
    return;
  }

  let maxAmp = 1e-6;
  for (let k = 0; k < SEISMIC_ENS_POINTS; k++) {
    const a = Math.abs(ens[k]);
    if (a > maxAmp) maxAmp = a;
  }
  for (let t = 0; t < snap.traces.length; t++) {
    const tr = snap.traces[t];
    for (let k = 0; k < SEISMIC_ENS_POINTS; k += 2) {
      const a = Math.abs(tr[k]) * 0.72;
      if (a > maxAmp) maxAmp = a;
    }
  }

  const xOf = (k: number) => padL + (k / (SEISMIC_ENS_POINTS - 1)) * plotW;
  const yOf = (v: number) => midY - (v / maxAmp) * (plotH * 0.43);

  ctx.save();
  // Subtle baseline
  ctx.strokeStyle = c.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, midY);
  ctx.lineTo(padL + plotW, midY);
  ctx.stroke();

  // Shaded lub-to-dub squeeze span
  const aoK = snap.markers.ao;
  const acK = snap.markers.ac;
  if (aoK !== null && acK !== null && acK > aoK) {
    const x1 = xOf(aoK);
    const x2 = xOf(acK);
    const spanGrad = ctx.createLinearGradient(x1, 0, x2, 0);
    spanGrad.addColorStop(0, fade(c.heart, 0.14));
    spanGrad.addColorStop(1, fade(c.heartSoft, 0.14));
    ctx.fillStyle = spanGrad;
    ctx.fillRect(x1, padT, x2 - x1, plotH);

    if (snap.lvetMs !== null && Number.isFinite(snap.lvetMs)) {
      ctx.fillStyle = c.ink;
      setChartFont(ctx, 10, 'number', 600);
      ctx.textAlign = 'center';
      ctx.fillText(calm('squeeze', `${Math.round(snap.lvetMs)} ms squeeze`), (x1 + x2) / 2, padT + plotH - 8, Math.max(40, x2 - x1 + 40));
    }
  }

  // Faint ghost beats
  const xs: number[] = [];
  for (let k = 0; k < SEISMIC_ENS_POINTS; k++) xs.push(xOf(k));
  ctx.strokeStyle = fade(c.heartSoft, 0.20);
  ctx.lineWidth = 1;
  for (let t = 0; t < snap.traces.length; t++) {
    const tr = snap.traces[t];
    const ys: number[] = [];
    for (let k = 0; k < SEISMIC_ENS_POINTS; k++) ys.push(yOf(tr[k]));
    ctx.beginPath();
    traceSmooth(ctx, xs, ys);
    ctx.stroke();
  }

  // Main chest vibration curve
  const meanYs: number[] = [];
  for (let k = 0; k < SEISMIC_ENS_POINTS; k++) meanYs.push(yOf(ens[k]));

  ctx.strokeStyle = c.heart;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  traceSmooth(ctx, xs, meanYs);
  ctx.stroke();

  // Plain-English Lub & Dub markers (anti-overlap)
  const marks: Array<{ k: number; label: string; color: string }> = [];
  if (aoK !== null) marks.push({ k: aoK, label: compact ? 'Lub' : 'First Tap (Lub)', color: c.heart });
  if (acK !== null) marks.push({ k: acK, label: compact ? 'Dub' : 'Second Tap (Dub)', color: c.heartSoft });

  setChartFont(ctx, 10.5, 'body', 600);
  let prevRight = -Infinity;
  for (const m of marks) {
    const x = xOf(m.k);
    const ki = clamp(Math.round(m.k), 0, SEISMIC_ENS_POINTS - 1);
    const y = yOf(ens[ki]);

    ctx.strokeStyle = m.color;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = m.color;
    ctx.fill();
    ctx.strokeStyle = c.surface;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const tw = ctx.measureText(m.label).width;
    let lx = x;
    if (lx - tw / 2 < prevRight + 10) lx = prevRight + 10 + tw / 2;
    lx = clamp(lx, padL + tw / 2, w - padR - tw / 2);
    ctx.fillStyle = c.ink;
    ctx.textAlign = 'center';
    ctx.fillText(m.label, lx, 16);
    prevRight = lx + tw / 2;
  }

  // Optional Saved Calm Reference marker
  if (activeBaseline) {
    ctx.textAlign = 'right';
    ctx.fillStyle = c.ink;
    setChartFont(ctx, 10, 'number', 600);
    ctx.fillText(
      `Saved Calm Ref: ${clarityOf(activeBaseline.valvePct, activeBaseline.consistency, activeBaseline.stillness)}%${activeBaseline.lvetMs ? ` | ${Math.round(activeBaseline.lvetMs)} ms` : ''}`,
      w - padR,
      h - 8,
      Math.max(80, plotW)
    );
  }

  // Left footer time hint
  ctx.textAlign = 'left';
  ctx.fillStyle = c.muted;
  setChartFont(ctx, 10, 'body', 500);
  ctx.fillText(calm('beats', `${snap.beats} clean beats averaged`), padL, h - 8);

  // Axis time anchor at 0 ms
  const zeroK = SEISMIC_ENS_PRE_MS / SEISMIC_ENS_STEP_MS;
  const zeroX = xOf(zeroK);
  ctx.strokeStyle = c.grid;
  ctx.beginPath();
  ctx.moveTo(zeroX, padT);
  ctx.lineTo(zeroX, padT + plotH);
  ctx.stroke();

  ctx.restore();
}

export function drawSeismicIntuitiveTrendCanvas(
  frame: CanvasDrawContext,
  opts: {
    history: SeismicHistoryPoint[];
    activeBaseline: SeismicBaseline | null;
    isDarkMode: boolean;
  }
): void {
  const { ctx, width: w, height: h } = frame;
  const { history, activeBaseline } = opts;
  const c = getChartColors();
  ctx.clearRect(0, 0, w, h);

  const padL = 40;
  const padR = 20;
  const padT = 20;
  const padB = 28;
  const plotW = Math.max(60, w - padL - padR);
  const plotH = Math.max(60, h - padT - padB);

  if (history.length < 2) {
    ctx.save();
    ctx.fillStyle = c.muted;
    setChartFont(ctx, 12, 'body', 500);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    fillWrappedCentered(ctx, 'Your 5-minute valve clarity trend builds as clean beats arrive.', w / 2, h / 2, Math.max(80, w - 32));
    ctx.restore();
    return;
  }

  const yOf = (pct: number) => padT + plotH * (1 - clamp(pct, 0, 100) / 100);
  const xOf = (i: number) => padL + (i / Math.max(1, history.length - 1)) * plotW;

  ctx.save();
  ctx.strokeStyle = c.grid;
  ctx.lineWidth = 1;
  setChartFont(ctx, 10, 'number', 500);
  ctx.fillStyle = c.muted;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const tick of [0, 50, 100]) {
    const ty = yOf(tick);
    ctx.beginPath();
    ctx.moveTo(padL, ty);
    ctx.lineTo(w - padR, ty);
    ctx.stroke();
    ctx.fillText(`${tick}%`, padL - 6, ty);
  }

  if (activeBaseline) {
    const by = yOf(clarityOf(activeBaseline.valvePct, activeBaseline.consistency, activeBaseline.stillness));
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = c.neutral;
    ctx.beginPath();
    ctx.moveTo(padL, by);
    ctx.lineTo(w - padR, by);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const xs = history.map((_, i) => xOf(i));
  const ys = history.map(p => yOf(clarityOf(p.valvePct, p.consistency, p.stillness)));

  const fillGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
  fillGrad.addColorStop(0, fade(c.heart, 0.22));
  fillGrad.addColorStop(1, fade(c.heart, 0));
  ctx.beginPath();
  traceSmooth(ctx, xs, ys);
  ctx.lineTo(xs[xs.length - 1], padT + plotH);
  ctx.lineTo(xs[0], padT + plotH);
  ctx.closePath();
  ctx.fillStyle = fillGrad;
  ctx.fill();

  ctx.beginPath();
  traceSmooth(ctx, xs, ys);
  ctx.strokeStyle = c.heart;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  setChartFont(ctx, 10, 'body', 500);
  ctx.textAlign = 'left';
  ctx.fillStyle = c.muted;
  ctx.fillText('Earlier', padL, h - 10);
  ctx.textAlign = 'right';
  ctx.fillText('Now', w - padR, h - 10);
  ctx.restore();
}
