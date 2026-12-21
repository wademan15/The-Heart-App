/**
 * Pure telemetry transforms & 60 fps canvas renderers for the Spectral Coherence
 * Intuitive Bento Dashboard (`Heart Rhythm Equalizer` + `Smooth Coherence Mountain`).
 *
 * Strictly zero DOM/window side effects at import time so Node unit tests import it cleanly.
 */

import { glide, traceMonotoneSpline } from '../../../services/superfluidSpectrum.ts';
import type { MbdCplMetrics } from '../../../types.ts';
import type { SpectralSummary } from '../../../services/spectralWelch.ts';
import type { IntuitiveLiveCoaching } from '../vagalHub/IntuitiveBentoPrimitives.tsx';

export interface RhythmEqualizerState {
  ready: boolean;
  isPreview: boolean;
  coherencePct: number | null;
  statusLabel: 'In Rhythm' | 'Settling' | 'Warming Up' | 'Paused';
  peakWavesPerMin: number | null;
  inSweetSpot: boolean;
  slowDriftPct: number;
  calmZonePct: number;
  fastBreathPct: number;
  purityLabel: string;
}

export interface SpectralIntuitiveAnimState {
  coherence: number;
  slow: number;
  calm: number;
  fast: number;
  peakWpm: number;
  mountainBins: Float32Array;
  primed: boolean;
  mountainPrimed: boolean;
}

const MOUNTAIN_MIN_WPM = 2.0; // 0.033 Hz
const MOUNTAIN_MAX_WPM = 20.0; // 0.333 Hz
const SWEET_SPOT_MIN_WPM = 4.5; // 0.075 Hz
const SWEET_SPOT_MAX_WPM = 7.5; // 0.125 Hz
const MOUNTAIN_BINS = 72;

export function createSpectralIntuitiveAnimState(): SpectralIntuitiveAnimState {
  return {
    coherence: 0,
    slow: 20,
    calm: 50,
    fast: 30,
    peakWpm: 6.0,
    mountainBins: new Float32Array(MOUNTAIN_BINS),
    primed: false,
    mountainPrimed: false
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
}

function normalizeTriple(a: number, b: number, c: number): [number, number, number] {
  const s = Math.max(0, a) + Math.max(0, b) + Math.max(0, c);
  if (!(s > 0)) return [0, 0, 0];
  const pA = Math.round((Math.max(0, a) / s) * 100);
  const pB = Math.round((Math.max(0, b) / s) * 100);
  const pC = Math.max(0, 100 - pA - pB);
  return [pA, pB, pC];
}

export function computeRhythmEqualizerBands(params: {
  summary: SpectralSummary | null;
  mbdCpl?: MbdCplMetrics;
  signalNoisy: boolean;
  isStale: boolean;
  hasBeats: boolean;
  warmupSec: number;
  segmentSec: number;
}): RhythmEqualizerState {
  const { summary, mbdCpl, signalNoisy, isStale, hasBeats } = params;

  if (!hasBeats || isStale || signalNoisy) {
    return {
      ready: false,
      isPreview: false,
      coherencePct: null,
      statusLabel: signalNoisy ? 'Paused' : 'Warming Up',
      peakWavesPerMin: null,
      inSweetSpot: false,
      slowDriftPct: 0,
      calmZonePct: 0,
      fastBreathPct: 0,
      purityLabel: signalNoisy ? 'Adjust strap to resume' : 'Waiting for clean beats'
    };
  }

  if (summary) {
    const [slowDriftPct, calmZonePct, fastBreathPct] = normalizeTriple(
      summary.vlf !== null && Number.isFinite(summary.vlf) ? summary.vlf : 0,
      summary.lf,
      summary.hf
    );
    const peakWavesPerMin =
      summary.peakFreq !== null && Number.isFinite(summary.peakFreq)
        ? Math.round(summary.peakFreq * 60 * 10) / 10
        : null;
    const inSweetSpot =
      peakWavesPerMin !== null &&
      peakWavesPerMin >= SWEET_SPOT_MIN_WPM &&
      peakWavesPerMin <= SWEET_SPOT_MAX_WPM;
    const coherencePct = Math.round(clamp(summary.peakShare * 100, 0, 100));
    const statusLabel: RhythmEqualizerState['statusLabel'] =
      coherencePct >= 50 && inSweetSpot ? 'In Rhythm' : 'Settling';
    const purityLabel =
      coherencePct >= 62
        ? 'Single clean calm wave'
        : coherencePct >= 40
          ? 'Wave gathering smoothly'
          : 'Mixed everyday rhythm';

    return {
      ready: true,
      isPreview: false,
      coherencePct,
      statusLabel,
      peakWavesPerMin,
      inSweetSpot,
      slowDriftPct,
      calmZonePct,
      fastBreathPct,
      purityLabel
    };
  }

  // During initial 64 s Welch warmup, show a gentle live preview from MBD/CPL if ready
  if (mbdCpl?.ready) {
    const calmW = Math.max(0.05, mbdCpl.currentLfHz > 0 ? 1.2 : 0.4);
    const fastW = Math.max(0.05, mbdCpl.currentHfHz > 0 ? 0.6 : 0.4);
    const [slowDriftPct, calmZonePct, fastBreathPct] = normalizeTriple(0.25, calmW, fastW);
    const peakWavesPerMin =
      mbdCpl.currentLfHz > 0 ? Math.round(mbdCpl.currentLfHz * 60 * 10) / 10 : null;
    const inSweetSpot =
      peakWavesPerMin !== null &&
      peakWavesPerMin >= SWEET_SPOT_MIN_WPM &&
      peakWavesPerMin <= SWEET_SPOT_MAX_WPM;
    return {
      ready: true,
      isPreview: true,
      coherencePct: null,
      statusLabel: 'Warming Up',
      peakWavesPerMin,
      inSweetSpot,
      slowDriftPct,
      calmZonePct,
      fastBreathPct,
      purityLabel: 'Early preview while gathering'
    };
  }

  return {
    ready: false,
    isPreview: false,
    coherencePct: null,
    statusLabel: 'Warming Up',
    peakWavesPerMin: null,
    inSweetSpot: false,
    slowDriftPct: 0,
    calmZonePct: 0,
    fastBreathPct: 0,
    purityLabel: 'Gathering heart rhythm'
  };
}

export function buildSpectralIntuitiveCoachingLine(params: {
  hasBeats: boolean;
  signalNoisy: boolean;
  isStale: boolean;
  eq: RhythmEqualizerState;
  warmupSec: number;
  segmentSec: number;
  pacerRunning: boolean;
}): IntuitiveLiveCoaching {
  const { hasBeats, signalNoisy, isStale, eq, warmupSec, segmentSec, pacerRunning } = params;

  if (!hasBeats) {
    return {
      tone: 'neutral',
      text: 'Connect your chest strap (or turn on Demo mode) to see your Heart Rhythm Equalizer.'
    };
  }
  if (signalNoisy) {
    return {
      tone: 'amber',
      text: 'Signal noise detected — adjust your chest strap and stay still briefly. Streaks and bests are paused.'
    };
  }
  if (isStale) {
    return {
      tone: 'neutral',
      text: 'Waiting for fresh heartbeats — holding your last rhythm picture.'
    };
  }
  if (eq.coherencePct === null) {
    const left = Math.max(0, segmentSec - Math.floor(warmupSec));
    return {
      tone: 'sky',
      text: `Gathering your heart rhythm — about ${left} seconds until your full smoothness score settles.`
    };
  }
  if (eq.statusLabel === 'In Rhythm') {
    return {
      tone: 'teal',
      text: `In Rhythm (${eq.coherencePct}%) — your heartbeat has settled into one clean, calm wave inside the sweet spot.`
    };
  }
  if (eq.inSweetSpot) {
    return {
      tone: 'sky',
      text: `Your main wave is right inside the calm zone (${eq.peakWavesPerMin?.toFixed(1) ?? '--'}/min). Soften your exhales to sharpen the peak.`
    };
  }
  return {
    tone: 'neutral',
    text: pacerRunning
      ? 'Follow the 6/min breathing guide gently — scattered energy will gather into one tall calm peak.'
      : 'Tap Start 6/min Breath Guide below to gather scattered rhythm waves into the Calm Sweet Spot.'
  };
}

export function drawRhythmEqualizerDial(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dt: number;
  anim: SpectralIntuitiveAnimState;
  eq: RhythmEqualizerState;
  isDarkMode: boolean;
}): void {
  const { ctx, width, height, dt, anim, eq, isDarkMode } = params;
  ctx.clearRect(0, 0, width, height);

  const cx = width / 2;
  const cy = height / 2 - 2;
  const r = Math.max(54, Math.min(width, height) / 2 - 14);

  const targetCoh = eq.coherencePct ?? 0;
  if (!anim.primed) {
    anim.coherence = targetCoh;
    anim.slow = eq.slowDriftPct;
    anim.calm = eq.calmZonePct;
    anim.fast = eq.fastBreathPct;
    anim.primed = true;
  } else {
    anim.coherence = glide(anim.coherence, targetCoh, 3.6, dt);
    anim.slow = glide(anim.slow, eq.slowDriftPct, 4.0, dt);
    anim.calm = glide(anim.calm, eq.calmZonePct, 4.0, dt);
    anim.fast = glide(anim.fast, eq.fastBreathPct, 4.0, dt);
  }

  const trackCol = isDarkMode ? 'rgba(148,163,184,0.18)' : 'rgba(15,23,42,0.11)';
  const teal = isDarkMode ? '#2dd4bf' : '#0d9488';
  const sky = isDarkMode ? '#38bdf8' : '#0284c7';
  const amber = isDarkMode ? '#fbbf24' : '#d97706';
  const slate = isDarkMode ? '#64748b' : '#94a3b8';
  const inkStrong = isDarkMode ? '#f1f5f9' : '#0f172a';
  const inkSub = isDarkMode ? '#94a3b8' : '#475569';

  const ringCol =
    eq.statusLabel === 'In Rhythm'
      ? teal
      : eq.statusLabel === 'Paused'
        ? amber
        : sky;

  // Background ring
  ctx.strokeStyle = trackCol;
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  // Active calm coherence arc
  const frac = clamp(anim.coherence / 100, 0, 1);
  if (frac > 0.005) {
    ctx.strokeStyle = ringCol;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
    ctx.stroke();
  }

  // Soft interior tint
  const grad = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r - 6);
  grad.addColorStop(
    0,
    isDarkMode ? 'rgba(45,212,191,0.12)' : 'rgba(13,148,136,0.08)'
  );
  grad.addColorStop(1, 'rgba(45,212,191,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 6, 0, Math.PI * 2);
  ctx.fill();

  // Big percentage readout
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = inkStrong;
  ctx.font = '700 30px ui-monospace, SFMono-Regular, Menlo, monospace';
  const mainTxt = eq.coherencePct !== null ? `${Math.round(eq.coherencePct)}%` : '--';
  ctx.fillText(mainTxt, cx, cy - 22);

  ctx.fillStyle = inkSub;
  ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText(eq.statusLabel === 'Paused' ? 'PAUSED' : 'CALM WAVE SHARE', cx, cy - 2);

  // 3 mini equalizer bars inside the lower half of the dial
  const barW = 18;
  const barGap = 10;
  const barBaseY = cy + 44;
  const barMaxH = 34;
  const bars = [
    { val: anim.slow, col: slate, lbl: 'Slow' },
    { val: anim.calm, col: teal, lbl: 'Calm' },
    { val: anim.fast, col: sky, lbl: 'Fast' }
  ];
  const totalW = bars.length * barW + (bars.length - 1) * barGap;
  const startX = cx - totalW / 2;

  bars.forEach((b, idx) => {
    const x = startX + idx * (barW + barGap);
    ctx.fillStyle = trackCol;
    ctx.fillRect(x, barBaseY - barMaxH, barW, barMaxH);
    const bh = Math.max(3, (clamp(b.val, 0, 100) / 100) * barMaxH);
    ctx.fillStyle = b.col;
    ctx.fillRect(x, barBaseY - bh, barW, bh);
    ctx.fillStyle = inkSub;
    ctx.font = '600 9px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(b.lbl, x + barW / 2, barBaseY + 10);
  });
}

function sampleSpectrumPowerAtWpm(
  freqs: ArrayLike<number> | null,
  psd: ArrayLike<number> | null,
  wpm: number,
  logY: boolean
): number {
  if (!freqs || !psd || freqs.length < 2) return 0;
  const hz = wpm / 60;
  let lo = 0;
  let hi = freqs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (freqs[mid] <= hz) lo = mid;
    else hi = mid;
  }
  const f0 = freqs[lo];
  const f1 = freqs[hi];
  const t = f1 > f0 ? clamp((hz - f0) / (f1 - f0), 0, 1) : 0;
  const raw = Math.max(0, psd[lo] + (psd[hi] - psd[lo]) * t);
  return logY ? Math.log10(1 + raw * 0.05) : raw;
}

export function drawCoherenceMountainCanvas(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dt: number;
  anim: SpectralIntuitiveAnimState;
  freqs: ArrayLike<number> | null;
  psd: ArrayLike<number> | null;
  ghostFreqs?: ArrayLike<number> | null;
  ghostPsd?: ArrayLike<number> | null;
  peakWavesPerMin: number | null;
  inSweetSpot: boolean;
  mbdCpl?: MbdCplMetrics;
  logY: boolean;
  signalNoisy: boolean;
  isDarkMode: boolean;
}): void {
  const {
    ctx,
    width,
    height,
    dt,
    anim,
    freqs,
    psd,
    ghostFreqs,
    ghostPsd,
    peakWavesPerMin,
    inSweetSpot,
    mbdCpl,
    logY,
    signalNoisy,
    isDarkMode
  } = params;

  ctx.clearRect(0, 0, width, height);

  const padL = 14;
  const padR = 14;
  const padT = 22;
  const padB = 26;
  const plotW = Math.max(40, width - padL - padR);
  const plotH = Math.max(40, height - padT - padB);
  const baseY = padT + plotH;

  const xOfWpm = (wpm: number) =>
    padL + ((clamp(wpm, MOUNTAIN_MIN_WPM, MOUNTAIN_MAX_WPM) - MOUNTAIN_MIN_WPM) / (MOUNTAIN_MAX_WPM - MOUNTAIN_MIN_WPM)) * plotW;

  const teal = isDarkMode ? '#2dd4bf' : '#0d9488';
  const sky = isDarkMode ? '#38bdf8' : '#0284c7';
  const inkSub = isDarkMode ? '#94a3b8' : '#475569';
  const inkStrong = isDarkMode ? '#f1f5f9' : '#0f172a';
  const gridCol = isDarkMode ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.09)';

  // Highlighted Calm Sweet Spot band (4.5 - 7.5 waves/min)
  const sx0 = xOfWpm(SWEET_SPOT_MIN_WPM);
  const sx1 = xOfWpm(SWEET_SPOT_MAX_WPM);
  ctx.fillStyle = isDarkMode ? 'rgba(45,212,191,0.10)' : 'rgba(13,148,136,0.08)';
  ctx.fillRect(sx0, padT, sx1 - sx0, plotH);
  ctx.strokeStyle = isDarkMode ? 'rgba(45,212,191,0.32)' : 'rgba(13,148,136,0.28)';
  ctx.setLineDash([3, 4]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(sx0, padT);
  ctx.lineTo(sx0, baseY);
  ctx.moveTo(sx1, padT);
  ctx.lineTo(sx1, baseY);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = teal;
  ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Calm Zone', (sx0 + sx1) / 2, padT - 7);

  // Subtle X-axis guide
  ctx.strokeStyle = gridCol;
  ctx.beginPath();
  ctx.moveTo(padL, baseY);
  ctx.lineTo(padL + plotW, baseY);
  ctx.stroke();

  const ticks = [3, 6, 9, 12, 15, 18];
  ctx.fillStyle = inkSub;
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  for (const t of ticks) {
    const tx = xOfWpm(t);
    ctx.strokeStyle = gridCol;
    ctx.beginPath();
    ctx.moveTo(tx, padT);
    ctx.lineTo(tx, baseY);
    ctx.stroke();
    ctx.fillText(`${t}/m`, tx, height - 8);
  }

  // Build target mountain heights normalized to [0..1]
  const rawTargets = new Float32Array(MOUNTAIN_BINS);
  let maxVal = 1e-6;
  const hasRealPsd = Boolean(freqs && psd && freqs.length >= 4 && !signalNoisy);

  if (hasRealPsd) {
    for (let i = 0; i < MOUNTAIN_BINS; i++) {
      const wpm = MOUNTAIN_MIN_WPM + (i / (MOUNTAIN_BINS - 1)) * (MOUNTAIN_MAX_WPM - MOUNTAIN_MIN_WPM);
      const val = sampleSpectrumPowerAtWpm(freqs!, psd!, wpm, logY);
      rawTargets[i] = val;
      if (val > maxVal) maxVal = val;
    }
  } else if (mbdCpl?.ready && !signalNoisy) {
    const lfWpm = mbdCpl.currentLfHz > 0 ? mbdCpl.currentLfHz * 60 : 6.0;
    const hfWpm = mbdCpl.currentHfHz > 0 ? mbdCpl.currentHfHz * 60 : 14.0;
    for (let i = 0; i < MOUNTAIN_BINS; i++) {
      const wpm = MOUNTAIN_MIN_WPM + (i / (MOUNTAIN_BINS - 1)) * (MOUNTAIN_MAX_WPM - MOUNTAIN_MIN_WPM);
      const g1 = Math.exp(-0.5 * ((wpm - lfWpm) / 1.4) ** 2);
      const g2 = 0.42 * Math.exp(-0.5 * ((wpm - hfWpm) / 2.2) ** 2);
      rawTargets[i] = g1 + g2;
      if (rawTargets[i] > maxVal) maxVal = rawTargets[i];
    }
  }

  const bins = anim.mountainBins;
  for (let i = 0; i < MOUNTAIN_BINS; i++) {
    const norm = maxVal > 1e-5 ? clamp(rawTargets[i] / maxVal, 0, 1) : 0;
    if (!anim.mountainPrimed) bins[i] = norm;
    else bins[i] = glide(bins[i], norm, 3.8, dt);
  }
  anim.mountainPrimed = true;

  // Optional paused Ghost outline
  if (ghostFreqs && ghostPsd && ghostFreqs.length >= 4) {
    let gMax = 1e-6;
    const gXs = new Float32Array(MOUNTAIN_BINS);
    const gYs = new Float32Array(MOUNTAIN_BINS);
    const gVals = new Float32Array(MOUNTAIN_BINS);
    for (let i = 0; i < MOUNTAIN_BINS; i++) {
      const wpm = MOUNTAIN_MIN_WPM + (i / (MOUNTAIN_BINS - 1)) * (MOUNTAIN_MAX_WPM - MOUNTAIN_MIN_WPM);
      const v = sampleSpectrumPowerAtWpm(ghostFreqs, ghostPsd, wpm, logY);
      gVals[i] = v;
      if (v > gMax) gMax = v;
    }
    for (let i = 0; i < MOUNTAIN_BINS; i++) {
      gXs[i] = padL + (i / (MOUNTAIN_BINS - 1)) * plotW;
      gYs[i] = baseY - (gVals[i] / gMax) * (plotH * 0.88);
    }
    ctx.save();
    ctx.strokeStyle = isDarkMode ? 'rgba(148,163,184,0.45)' : 'rgba(71,85,105,0.35)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    traceMonotoneSpline(ctx, gXs, gYs, MOUNTAIN_BINS);
    ctx.stroke();
    ctx.restore();
  }

  // Smooth Mountain Curve
  const xs = new Float32Array(MOUNTAIN_BINS);
  const ys = new Float32Array(MOUNTAIN_BINS);
  let hasEnergy = false;
  for (let i = 0; i < MOUNTAIN_BINS; i++) {
    xs[i] = padL + (i / (MOUNTAIN_BINS - 1)) * plotW;
    ys[i] = baseY - bins[i] * (plotH * 0.88);
    if (bins[i] > 0.02) hasEnergy = true;
  }

  if (!hasEnergy) {
    ctx.fillStyle = inkSub;
    ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(signalNoisy ? 'Paused while signal settles...' : 'Gathering heart rhythm wave...', padL + plotW / 2, padT + plotH / 2);
    return;
  }

  const lineCol = inSweetSpot ? teal : sky;
  const fillGrad = ctx.createLinearGradient(0, padT, 0, baseY);
  if (inSweetSpot) {
    fillGrad.addColorStop(0, isDarkMode ? 'rgba(45,212,191,0.42)' : 'rgba(13,148,136,0.28)');
    fillGrad.addColorStop(1, 'rgba(45,212,191,0.03)');
  } else {
    fillGrad.addColorStop(0, isDarkMode ? 'rgba(56,189,248,0.38)' : 'rgba(2,132,199,0.24)');
    fillGrad.addColorStop(1, 'rgba(56,189,248,0.03)');
  }

  ctx.beginPath();
  ctx.moveTo(xs[0], baseY);
  traceMonotoneSpline(ctx, xs, ys, MOUNTAIN_BINS, true);
  ctx.lineTo(xs[MOUNTAIN_BINS - 1], baseY);
  ctx.closePath();
  ctx.fillStyle = fillGrad;
  ctx.fill();

  ctx.beginPath();
  traceMonotoneSpline(ctx, xs, ys, MOUNTAIN_BINS);
  ctx.strokeStyle = lineCol;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Peak beacon
  if (peakWavesPerMin !== null && peakWavesPerMin >= MOUNTAIN_MIN_WPM && peakWavesPerMin <= MOUNTAIN_MAX_WPM) {
    anim.peakWpm = glide(anim.peakWpm, peakWavesPerMin, 4.5, dt);
    const px = xOfWpm(anim.peakWpm);
    const pIdx = clamp(
      Math.round(((anim.peakWpm - MOUNTAIN_MIN_WPM) / (MOUNTAIN_MAX_WPM - MOUNTAIN_MIN_WPM)) * (MOUNTAIN_BINS - 1)),
      0,
      MOUNTAIN_BINS - 1
    );
    const py = ys[pIdx];

    ctx.fillStyle = lineCol;
    ctx.beginPath();
    ctx.arc(px, py, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isDarkMode ? '#0b1220' : '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const lbl = `${peakWavesPerMin.toFixed(1)}/min`;
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = inkStrong;
    ctx.textAlign = px > padL + plotW - 60 ? 'right' : px < padL + 60 ? 'left' : 'center';
    ctx.fillText(lbl, px, Math.max(padT + 10, py - 10));
  }
}
