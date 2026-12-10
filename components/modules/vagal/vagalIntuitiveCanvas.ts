/**
 * Pure telemetry transforms & 60 FPS canvas renderers for the Vagal Brake
 * 30J v2 Intuitive Bento Dashboard (`Breath & Brake Dial` + `4-Breath Exhale Curve`).
 *
 * Strictly zero DOM/window side effects at import time so Node unit tests import it cleanly.
 */

import { glide, traceMonotoneSpline } from '../../../services/superfluidSpectrum.ts';
import type { LinkedPacerState } from '../../../services/vagal_dynamicsDsp.ts';
import { cleanBeats, type LiveBrakeState } from '../vagalDynamicsAnalytics.ts';
import type { GameMode } from './waveSurferEngine.ts';

export interface RecentBreathDrop {
  troughIdx: number;
  dropBpm: number;
  troughHr: number;
  peakHr: number;
  isDeep: boolean;
}

export interface DialPhaseReadout {
  isExhale: boolean;
  phase01: number;
  inhaleRatio: number;
  secLeft: number;
  phaseLabel: string;
  isPaced: boolean;
}

interface CurveBeatSample {
  tSec: number;
  targetHr: number;
  displayHr: number;
  rrMs: number;
}

export interface IntuitiveCanvasAnimState {
  clockSec: number;
  displayHr: number;
  displayDrop: number;
  brakeArc01: number;
  coreBreath01: number;
  beatPulse: number;
  lastSeenBeatTime: number;
  floorPulse: number;
  lastPulseTroughSig: string;
  minHr: number;
  maxHr: number;
  peakRefHr: number;
  windowSec: number;
  unpacedPhase01: number;
  lastBeatsLen: number;
  lastTailSig: string;
  beatSeries: CurveBeatSample[];
  xsBuf: Float32Array;
  ysBuf: Float32Array;
}

const LOG_RMSSD_MIN = Math.log(12);
const LOG_RMSSD_SPAN = Math.log(110) - LOG_RMSSD_MIN;

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Maps real RMSSD, optional vagalEfficiency %, and optional Kiviniemi V_index ACh saturation
 * onto a calm reserve 0-100 gauge. Returns null while warming up or when fresh telemetry is unavailable.
 */
export function computeCalmReservePct(
  rmssdMs: number,
  vagalEfficiencyPct: number,
  hasFreshSignal: boolean,
  options?: { vIndex?: number; satRatio?: number }
): number | null {
  if (!hasFreshSignal || !Number.isFinite(rmssdMs) || rmssdMs <= 0) {
    return null;
  }
  const safeRmssd = Math.max(12, rmssdMs);
  const rmssdNorm = clamp((Math.log(safeRmssd) - LOG_RMSSD_MIN) / LOG_RMSSD_SPAN, 0, 1.08);
  const rawRmssdScore = 15 + rmssdNorm * 79;

  const baseScore =
    Number.isFinite(vagalEfficiencyPct) && vagalEfficiencyPct > 0
      ? clamp(0.82 * rawRmssdScore + 0.18 * clamp(20 + vagalEfficiencyPct * 5.2, 5, 99), 5, 99)
      : clamp(rawRmssdScore, 5, 99);

  if (
    options &&
    typeof options.satRatio === 'number' &&
    options.satRatio > 0.5 &&
    typeof options.vIndex === 'number' &&
    Number.isFinite(options.vIndex) &&
    options.vIndex > 0
  ) {
    const vIndexScore = clamp(30 + ((options.vIndex - 3.5) / 6.0) * 66, 15, 99);
    const w = clamp((options.satRatio - 0.5) / 0.4, 0, 1) * 0.5;
    return Math.round(clamp(Math.max(baseScore, (1 - w) * baseScore + w * vIndexScore), 5, 99));
  }

  return Math.round(baseScore);
}

/**
 * Extracts up to `maxDrops` completed exhale troughs (HR peak -> exhale trough) in chronological order.
 */
export function extractRecentBreathDrops(
  beats: number[],
  deepDropBpm: number,
  maxDrops = 4
): RecentBreathDrop[] {
  const rr = cleanBeats(beats, 300);
  const n = rr.length;
  if (n < 8 || maxDrops <= 0) return [];

  const s = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = rr[Math.max(0, i - 1)];
    const b = rr[i];
    const c = rr[Math.min(n - 1, i + 1)];
    s[i] = (a + b + c) / 3;
  }

  const out: RecentBreathDrop[] = [];
  let lastAcceptedIdx = -10;

  for (let troughIdx = 3; troughIdx <= n - 2; troughIdx++) {
    if (!(s[troughIdx] >= s[troughIdx - 1] && s[troughIdx] > s[troughIdx + 1])) {
      continue;
    }
    if (troughIdx - lastAcceptedIdx < 4) {
      // Keep the deeper slow trough if two micro-bumps sit within 4 beats
      const prev = out[out.length - 1];
      if (prev && rr[troughIdx] > rr[prev.troughIdx]) {
        out.pop();
      } else {
        continue;
      }
    }

    const searchStart = Math.max(0, troughIdx - 16);
    let crestIdx = troughIdx - 1;
    let minRr = rr[crestIdx];
    for (let i = troughIdx - 1; i >= searchStart; i--) {
      if (rr[i] <= minRr) {
        minRr = rr[i];
        crestIdx = i;
      }
      if (i < troughIdx - 3 && s[i] > s[crestIdx] + 22 && s[i] > s[i + 1]) {
        break;
      }
    }

    let maxRr = rr[troughIdx];
    let durMs = 0;
    let hasEctopic = false;
    for (let i = crestIdx; i <= troughIdx; i++) {
      const winStart = Math.max(0, Math.min(Math.max(0, n - 5), i - 2));
      const winEnd = Math.min(n, winStart + 5);
      const localWindow: number[] = [];
      for (let j = winStart; j < winEnd; j++) {
        if (j !== i) localWindow.push(rr[j]);
      }
      const localMed = median(localWindow);
      if (localMed > 0 && (rr[i] > 1.65 * localMed || rr[i] < 0.55 * localMed)) {
        hasEctopic = true;
        break;
      }
      if (rr[i] > maxRr) maxRr = rr[i];
      if (i > crestIdx) durMs += rr[i];
    }
    if (hasEctopic) continue;

    const exhaleDurationSec = durMs / 1000;
    if (exhaleDurationSec < 1.2 || exhaleDurationSec > 14) continue;

    const peakHr = minRr > 0 ? 60000 / minRr : 0;
    const troughHr = maxRr > 0 ? 60000 / maxRr : 0;
    const dropBpm = Math.max(0, peakHr - troughHr);
    if (dropBpm < 1.5 || dropBpm > 45) continue;

    lastAcceptedIdx = troughIdx;
    out.push({
      troughIdx,
      dropBpm,
      troughHr,
      peakHr,
      isDeep: dropBpm >= deepDropBpm
    });
  }

  return out.length > maxDrops ? out.slice(out.length - maxDrops) : out;
}

/**
 * Computes intuitive phase metadata and remaining phase countdown for the Breath & Brake Dial.
 */
export function computeDialPhaseReadout(
  linkedPacer: LinkedPacerState | null,
  liveBrake: LiveBrakeState,
  fallbackCadenceBpm: number,
  fallbackInhaleRatio: number,
  gameMode: GameMode,
  countdownSec: number,
  unpacedPhase01 = 0
): DialPhaseReadout {
  if (gameMode === 'COUNTDOWN') {
    const safeSec = Math.max(1, Math.ceil(countdownSec));
    return {
      isExhale: false,
      phase01: 0,
      inhaleRatio: clamp(fallbackInhaleRatio, 0.2, 0.75),
      secLeft: safeSec,
      phaseLabel: `STARTING IN ${safeSec}s`,
      isPaced: true
    };
  }

  if (linkedPacer) {
    const ratio = clamp(linkedPacer.inhaleRatio, 0.2, 0.75);
    const p01 = ((linkedPacer.phase01 % 1) + 1) % 1;
    const cycleSec = 60 / clamp(linkedPacer.rateBpm, 3.5, 15);
    const isExhale = linkedPacer.isExhale || p01 >= ratio;
    const remFrac = isExhale ? Math.max(0, 1 - p01) : Math.max(0, ratio - p01);
    const secLeft = Math.max(0, Math.round(remFrac * cycleSec * 10) / 10);
    return {
      isExhale,
      phase01: p01,
      inhaleRatio: ratio,
      secLeft,
      phaseLabel: isExhale ? 'PACED EXHALE' : 'PACED INHALE',
      isPaced: true
    };
  }

  const ratio = clamp(fallbackInhaleRatio, 0.2, 0.75);
  const safeRate = clamp(fallbackCadenceBpm, 3.5, 12);
  const cycleSec = 60 / safeRate;
  const p01 = ((unpacedPhase01 % 1) + 1) % 1;
  const isExhale = liveBrake.isBraking;
  const remFrac = isExhale ? Math.max(0, 1 - p01) : Math.max(0, ratio - p01);
  return {
    isExhale,
    phase01: p01,
    inhaleRatio: ratio,
    secLeft: Math.max(0, Math.round(remFrac * cycleSec * 10) / 10),
    phaseLabel: isExhale ? 'EXHALE BRAKE' : 'INHALE RISE',
    isPaced: false
  };
}

export function createIntuitiveCanvasAnimState(): IntuitiveCanvasAnimState {
  return {
    clockSec: 0,
    displayHr: NaN,
    displayDrop: NaN,
    brakeArc01: 0,
    coreBreath01: 0.45,
    beatPulse: 0,
    lastSeenBeatTime: 0,
    floorPulse: 0,
    lastPulseTroughSig: '',
    minHr: NaN,
    maxHr: NaN,
    peakRefHr: NaN,
    windowSec: NaN,
    unpacedPhase01: 0.55,
    lastBeatsLen: 0,
    lastTailSig: '',
    beatSeries: [],
    xsBuf: new Float32Array(0),
    ysBuf: new Float32Array(0)
  };
}

export function resetIntuitiveCanvasAnimState(anim: IntuitiveCanvasAnimState): void {
  anim.clockSec = 0;
  anim.displayHr = NaN;
  anim.displayDrop = NaN;
  anim.brakeArc01 = 0;
  anim.coreBreath01 = 0.45;
  anim.beatPulse = 0;
  anim.lastSeenBeatTime = 0;
  anim.floorPulse = 0;
  anim.lastPulseTroughSig = '';
  anim.minHr = NaN;
  anim.maxHr = NaN;
  anim.peakRefHr = NaN;
  anim.windowSec = NaN;
  anim.unpacedPhase01 = 0.55;
  anim.lastBeatsLen = 0;
  anim.lastTailSig = '';
  anim.beatSeries = [];
}

function drawHeartGlyph(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  fillStyle: string
): void {
  ctx.save();
  ctx.translate(cx, cy);
  const s = size / 10;
  ctx.beginPath();
  ctx.moveTo(0, 3.6 * s);
  ctx.bezierCurveTo(-5.8 * s, -0.8 * s, -6.2 * s, -6.2 * s, -2.5 * s, -6.2 * s);
  ctx.bezierCurveTo(-0.8 * s, -6.2 * s, 0, -4.6 * s, 0, -3.6 * s);
  ctx.bezierCurveTo(0, -4.6 * s, 0.8 * s, -6.2 * s, 2.5 * s, -6.2 * s);
  ctx.bezierCurveTo(6.2 * s, -6.2 * s, 5.8 * s, -0.8 * s, 0, 3.6 * s);
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();
  ctx.restore();
}

export interface DrawVagalBrakeDialParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dt: number;
  anim: IntuitiveCanvasAnimState;
  liveBrake: LiveBrakeState;
  deepDropBpm: number;
  targetCadenceBpm: number;
  fallbackInhaleRatio: number;
  linkedPacer: LinkedPacerState | null;
  gameMode: GameMode;
  countdownSec: number;
  lastBeatTime: number;
  hasFreshSignal: boolean;
  isSignalStale: boolean;
  signalNoisy: boolean;
  isDarkMode: boolean;
  reducedMotion: boolean;
}

export function drawVagalBrakeDial(p: DrawVagalBrakeDialParams): void {
  const {
    ctx,
    width,
    height,
    dt,
    anim,
    liveBrake,
    deepDropBpm,
    targetCadenceBpm,
    fallbackInhaleRatio,
    linkedPacer,
    gameMode,
    countdownSec,
    lastBeatTime,
    hasFreshSignal,
    isSignalStale,
    signalNoisy,
    isDarkMode,
    reducedMotion
  } = p;

  ctx.clearRect(0, 0, width, height);

  // Trigger R-wave heart pulse only when a real hardware beat packet timestamp advances
  if (hasFreshSignal && !isSignalStale && lastBeatTime > 0 && lastBeatTime !== anim.lastSeenBeatTime) {
    anim.lastSeenBeatTime = lastBeatTime;
    anim.beatPulse = 1;
  }
  const beatDecayStep = reducedMotion ? 1 : Math.min(1, dt / 0.26);
  anim.beatPulse = Math.max(0, anim.beatPulse - beatDecayStep);

  if (!linkedPacer && !isSignalStale && hasFreshSignal) {
    const targetFreePhase = liveBrake.isBraking ? 0.72 : 0.22;
    const stepFrac = reducedMotion ? 1 : clamp(dt * 1.4, 0, 1);
    anim.unpacedPhase01 += (targetFreePhase - anim.unpacedPhase01) * stepFrac;
  }

  const phaseInfo = computeDialPhaseReadout(
    linkedPacer,
    liveBrake,
    targetCadenceBpm,
    fallbackInhaleRatio,
    gameMode,
    countdownSec,
    anim.unpacedPhase01
  );

  const rawHr = hasFreshSignal && liveBrake.currentHr > 0 ? liveBrake.currentHr : NaN;
  const activeDrop =
    hasFreshSignal && liveBrake.isBraking && liveBrake.activeDropBpm > 0.8
      ? liveBrake.activeDropBpm
      : hasFreshSignal
        ? liveBrake.brakeDropBpm
        : 0;

  if (Number.isFinite(rawHr)) {
    anim.displayHr = Number.isFinite(anim.displayHr)
      ? reducedMotion
        ? rawHr
        : glide(anim.displayHr, rawHr, 8.5, dt)
      : rawHr;
  } else if (!hasFreshSignal) {
    anim.displayHr = NaN;
  }

  anim.displayDrop = Number.isFinite(anim.displayDrop)
    ? reducedMotion
      ? activeDrop
      : glide(anim.displayDrop, activeDrop, 7.5, dt)
    : activeDrop;

  const arcScaleMax = Math.max(20, deepDropBpm * 1.65);
  const targetArc01 = hasFreshSignal ? clamp(Math.max(0, anim.displayDrop) / arcScaleMax, 0, 1) : 0;
  anim.brakeArc01 = reducedMotion ? targetArc01 : glide(anim.brakeArc01, targetArc01, 7.0, dt);

  // Inner core gently expands on inhale and settles on exhale
  const targetBreath01 = linkedPacer
    ? clamp(linkedPacer.volume01, 0, 1)
    : hasFreshSignal
      ? liveBrake.isBraking
        ? 0.28
        : 0.76
      : 0.45;
  anim.coreBreath01 = reducedMotion ? targetBreath01 : glide(anim.coreBreath01, targetBreath01, 4.8, dt);

  const cx = width * 0.5;
  const footerReserve = 36;
  const maxDim = Math.min(width - 16, height - footerReserve - 10);
  const outerR = Math.max(76, Math.min(134, maxDim * 0.47));
  const cy = Math.max(outerR + 8, (height - footerReserve) * 0.5);
  const tickOuterR = outerR - 8;
  const tickInnerBaseR = outerR - 14;
  const innerArcR = outerR - 23;
  const coreR = Math.max(46, innerArcR - 17 + anim.coreBreath01 * (reducedMotion ? 0 : 4.5));

  const startAngle = -Math.PI * 0.5;
  const splitAngle = startAngle + phaseInfo.inhaleRatio * Math.PI * 2;
  const fullEndAngle = startAngle + Math.PI * 2;

  const amberCol = isDarkMode ? '#f59e0b' : '#d97706';
  const skyCol = isDarkMode ? '#38bdf8' : '#0284c7';
  const tealCol = isDarkMode ? '#2dd4bf' : '#0d9488';
  const mutedTrack = isDarkMode ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.10)';
  const tickStroke = isDarkMode ? 'rgba(148,163,184,0.28)' : 'rgba(71,85,105,0.28)';
  const textMain = isDarkMode ? '#f8fafc' : '#0f172a';
  const textSub = isDarkMode ? '#94a3b8' : '#475569';

  // 1. Subtle outer base ring
  ctx.save();
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = mutedTrack;
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.stroke();

  // Inhale arc (amber) [0 .. inhaleRatio]
  ctx.lineCap = 'round';
  ctx.strokeStyle = amberCol;
  ctx.globalAlpha = phaseInfo.isExhale ? 0.42 : 0.92;
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, startAngle, splitAngle);
  ctx.stroke();

  // Exhale arc (sky -> teal gradient) [inhaleRatio .. 1]
  const exhaleGrad = ctx.createLinearGradient(
    cx + Math.cos(splitAngle) * outerR,
    cy + Math.sin(splitAngle) * outerR,
    cx,
    cy - outerR
  );
  exhaleGrad.addColorStop(0, skyCol);
  exhaleGrad.addColorStop(1, tealCol);
  ctx.strokeStyle = exhaleGrad;
  ctx.globalAlpha = phaseInfo.isExhale ? 0.95 : 0.45;
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, splitAngle, fullEndAngle);
  ctx.stroke();
  ctx.restore();

  // 2. 48 Radial graduation ticks with taller inhale/exhale landmark ticks
  ctx.save();
  const totalTicks = 48;
  const exhaleStartTick = Math.round(phaseInfo.inhaleRatio * totalTicks) % totalTicks;
  for (let i = 0; i < totalTicks; i++) {
    const a = startAngle + (i / totalTicks) * Math.PI * 2;
    const isLandmark = i === 0 || i === exhaleStartTick;
    const isQuarter = i % 12 === 0;
    const r0 = tickOuterR;
    const r1 = isLandmark ? tickInnerBaseR - 4 : isQuarter ? tickInnerBaseR - 1 : tickInnerBaseR + 1.5;
    ctx.strokeStyle =
      i === 0
        ? amberCol
        : i === exhaleStartTick
          ? skyCol
          : tickStroke;
    ctx.lineWidth = isLandmark ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }
  ctx.restore();

  // 3. Inner right-side brake arc track (-90 deg .. +145 deg, 235 deg sweep)
  const brakeStart = -Math.PI * 0.5;
  const brakeSweep = (235 * Math.PI) / 180;
  const deepGoalFrac = clamp(deepDropBpm / arcScaleMax, 0.15, 0.92);
  const crossedDeepGoal = hasFreshSignal && anim.displayDrop >= deepDropBpm;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineWidth = 9;
  ctx.strokeStyle = isDarkMode ? 'rgba(30,41,59,0.75)' : 'rgba(203,213,225,0.75)';
  ctx.beginPath();
  ctx.arc(cx, cy, innerArcR, brakeStart, brakeStart + brakeSweep);
  ctx.stroke();

  if (anim.brakeArc01 > 0.01) {
    const arcGrad = ctx.createLinearGradient(cx, cy - innerArcR, cx, cy + innerArcR);
    arcGrad.addColorStop(0, skyCol);
    arcGrad.addColorStop(1, crossedDeepGoal ? '#34d399' : tealCol);
    ctx.strokeStyle = arcGrad;
    ctx.shadowColor = crossedDeepGoal
      ? isDarkMode
        ? 'rgba(45,212,191,0.45)'
        : 'rgba(13,148,136,0.22)'
      : 'transparent';
    ctx.shadowBlur = crossedDeepGoal ? 10 : 0;
    ctx.beginPath();
    ctx.arc(cx, cy, innerArcR, brakeStart, brakeStart + brakeSweep * anim.brakeArc01);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // Target -12 bpm notch across inner brake track
  const goalAngle = brakeStart + brakeSweep * deepGoalFrac;
  ctx.lineWidth = 2;
  ctx.strokeStyle = crossedDeepGoal
    ? isDarkMode
      ? '#a7f3d0'
      : '#065f46'
    : isDarkMode
      ? 'rgba(226,232,240,0.65)'
      : 'rgba(51,65,85,0.65)';
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(goalAngle) * (innerArcR - 6), cy + Math.sin(goalAngle) * (innerArcR - 6));
  ctx.lineTo(cx + Math.cos(goalAngle) * (innerArcR + 6), cy + Math.sin(goalAngle) * (innerArcR + 6));
  ctx.stroke();
  ctx.restore();

  // 4. Living breathing core circle
  ctx.save();
  const coreFill = ctx.createRadialGradient(cx, cy - coreR * 0.25, 4, cx, cy, coreR);
  if (isDarkMode) {
    coreFill.addColorStop(
      0,
      phaseInfo.isExhale ? 'rgba(20, 62, 68, 0.55)' : 'rgba(66, 48, 22, 0.42)'
    );
    coreFill.addColorStop(1, 'rgba(11, 18, 32, 0.94)');
  } else {
    coreFill.addColorStop(
      0,
      phaseInfo.isExhale ? 'rgba(204, 251, 241, 0.85)' : 'rgba(254, 243, 199, 0.72)'
    );
    coreFill.addColorStop(1, 'rgba(248, 250, 252, 0.96)');
  }
  ctx.beginPath();
  ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
  ctx.fillStyle = coreFill;
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = phaseInfo.isExhale
    ? isDarkMode
      ? 'rgba(45,212,191,0.34)'
      : 'rgba(13,148,136,0.32)'
    : isDarkMode
      ? 'rgba(245,158,11,0.34)'
      : 'rgba(217,119,6,0.34)';
  ctx.stroke();
  ctx.restore();

  // 5. Real R-wave heart pulse icon
  const heartColor = isDarkMode ? '#fb7185' : '#e11d48';
  const heartSize = 7.5 + anim.beatPulse * (reducedMotion ? 0 : 2.8);
  drawHeartGlyph(ctx, cx, cy - 30, heartSize, hasFreshSignal ? heartColor : textSub);

  // 6. Center tabular BPM readout + sublabel
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = textMain;
  ctx.font = '700 34px ui-sans-serif, system-ui, -apple-system, sans-serif';
  const hrText = Number.isFinite(anim.displayHr) ? `${Math.round(anim.displayHr)}` : '--';
  ctx.fillText(hrText, cx, cy - 3);

  ctx.fillStyle = textSub;
  ctx.font = '600 9.5px ui-sans-serif, system-ui, -apple-system, sans-serif';
  ctx.fillText('BEATS PER MINUTE', cx, cy + 20);

  // Brake drop pill inside core
  const pillW = 88;
  const pillH = 22;
  const pillX = cx - pillW * 0.5;
  const pillY = cy + 31;
  drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 11);
  ctx.fillStyle = signalNoisy
    ? isDarkMode
      ? 'rgba(245,158,11,0.16)'
      : 'rgba(254,243,199,0.9)'
    : crossedDeepGoal
      ? isDarkMode
        ? 'rgba(45,212,191,0.16)'
        : 'rgba(204,251,241,0.9)'
      : isDarkMode
        ? 'rgba(30,41,59,0.75)'
        : 'rgba(226,232,240,0.85)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = signalNoisy
    ? amberCol
    : crossedDeepGoal
      ? tealCol
      : isDarkMode
        ? 'rgba(148,163,184,0.28)'
        : 'rgba(100,116,139,0.28)';
  ctx.stroke();

  ctx.fillStyle = signalNoisy
    ? amberCol
    : !hasFreshSignal
      ? textSub
      : crossedDeepGoal
        ? isDarkMode
          ? '#5eead4'
          : '#0f766e'
        : textMain;
  ctx.font = '600 11.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  const pillLabel = signalNoisy
    ? 'Signal noise'
    : !hasFreshSignal
      ? 'Settling'
      : anim.displayDrop > 0.5
        ? `-${anim.displayDrop.toFixed(0)} bpm`
        : 'Observing';
  ctx.fillText(pillLabel, cx, pillY + pillH * 0.5 + 0.5);
  ctx.restore();

  // 7. Orbiting pacer bead (bright glowing halo when active, soft subtle phase indicator when unpaced)
  const beadAngle = startAngle + phaseInfo.phase01 * Math.PI * 2;
  const bx = cx + Math.cos(beadAngle) * outerR;
  const by = cy + Math.sin(beadAngle) * outerR;
  ctx.save();
  if (phaseInfo.isPaced) {
    ctx.beginPath();
    ctx.arc(bx, by, 10, 0, Math.PI * 2);
    ctx.fillStyle = phaseInfo.isExhale
      ? isDarkMode
        ? 'rgba(45,212,191,0.26)'
        : 'rgba(13,148,136,0.20)'
      : isDarkMode
        ? 'rgba(245,158,11,0.28)'
        : 'rgba(217,119,6,0.22)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(bx, by, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = isDarkMode ? '#f8fafc' : '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = phaseInfo.isExhale ? tealCol : amberCol;
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(bx, by, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = phaseInfo.isExhale ? tealCol : amberCol;
    ctx.globalAlpha = 0.72;
    ctx.fill();
  }
  ctx.restore();

  // 8. Bottom phase cue footer
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = phaseInfo.isPaced
    ? phaseInfo.isExhale
      ? isDarkMode
        ? '#5eead4'
        : '#0f766e'
      : amberCol
    : textSub;
  ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  const footerText = isSignalStale
    ? 'WAITING FOR HEARTBEAT'
    : phaseInfo.isPaced
      ? `${phaseInfo.phaseLabel}${phaseInfo.secLeft > 0 && gameMode !== 'COUNTDOWN' ? ` · ${phaseInfo.secLeft.toFixed(1)}s LEFT` : ''}`
      : 'OBSERVING · TAP START TO PACE';
  ctx.fillText(footerText, cx, Math.min(height - 14, cy + outerR + 22));
  ctx.restore();
}

function syncCurveTimeline(
  anim: IntuitiveCanvasAnimState,
  beats: number[],
  lastBeatTime: number,
  dt: number,
  isSignalStale: boolean
): void {
  const n = beats.length;
  if (n < 3) {
    anim.beatSeries = [];
    anim.lastBeatsLen = 0;
    anim.lastTailSig = '';
    return;
  }

  if (!isSignalStale) {
    anim.clockSec += dt;
  }

  const t0 = beats[n - 1] ?? 0;
  const t1 = beats[n - 2] ?? 0;
  const t2 = beats[n - 3] ?? 0;
  const tailSig = `${Math.round(t2)}-${Math.round(t1)}-${Math.round(t0)}`;

  if (anim.beatSeries.length === 0 || n < anim.lastBeatsLen - 5) {
    const keepCount = Math.min(n, 72);
    const startIdx = n - keepCount;
    const seeded: CurveBeatSample[] = [];
    let backSec = 0;
    for (let i = n - 1; i >= startIdx; i--) {
      const rr = beats[i];
      const hr = 60000 / rr;
      seeded.push({
        tSec: anim.clockSec - backSec,
        targetHr: hr,
        displayHr: hr,
        rrMs: rr
      });
      backSec += rr / 1000;
    }
    seeded.reverse();
    anim.beatSeries = seeded;
    anim.lastSeenBeatTime = lastBeatTime;
    anim.lastBeatsLen = n;
    anim.lastTailSig = tailSig;
    return;
  }

  const beatsChanged = n !== anim.lastBeatsLen || tailSig !== anim.lastTailSig;
  if (beatsChanged) {
    let newCount = 0;
    if (n > anim.lastBeatsLen) {
      newCount = Math.min(6, n - anim.lastBeatsLen);
    } else if (anim.beatSeries.length >= 2) {
      const prevLastRr = anim.beatSeries[anim.beatSeries.length - 1].rrMs;
      const prevPrevRr = anim.beatSeries[anim.beatSeries.length - 2].rrMs;
      let matched = 0;
      for (let shift = 1; shift <= Math.min(5, n - 2); shift++) {
        if (
          Math.abs(beats[n - 1 - shift] - prevLastRr) < 0.5 &&
          Math.abs(beats[n - 2 - shift] - prevPrevRr) < 0.5
        ) {
          matched = shift;
          break;
        }
      }
      newCount = matched > 0 ? matched : 1;
    }

    if (newCount > 0) {
      const slice = beats.slice(n - newCount);
      for (let k = 0; k < slice.length; k++) {
        const rr = slice[k];
        const hr = 60000 / rr;
        let offsetFromNow = 0;
        for (let j = k + 1; j < slice.length; j++) offsetFromNow += slice[j] / 1000;
        const prevLast = anim.beatSeries[anim.beatSeries.length - 1];
        const minNextT = prevLast ? prevLast.tSec + 0.14 : anim.clockSec - offsetFromNow;
        const placedT = Math.max(minNextT, anim.clockSec - offsetFromNow);
        anim.beatSeries.push({
          tSec: placedT,
          targetHr: hr,
          displayHr: k === slice.length - 1 && prevLast ? prevLast.displayHr : hr,
          rrMs: rr
        });
      }
      const latest = anim.beatSeries[anim.beatSeries.length - 1];
      if (latest && latest.tSec > anim.clockSec) {
        anim.clockSec = latest.tSec;
      }
    }

    anim.lastSeenBeatTime = lastBeatTime;
    anim.lastBeatsLen = n;
    anim.lastTailSig = tailSig;
  } else if (lastBeatTime !== anim.lastSeenBeatTime) {
    anim.lastSeenBeatTime = lastBeatTime;
  }

  const keepHorizon = anim.clockSec - 50;
  while (anim.beatSeries.length > 6 && anim.beatSeries[0].tSec < keepHorizon) {
    anim.beatSeries.shift();
  }
}

export interface DrawVagalExhaleCurveParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dt: number;
  anim: IntuitiveCanvasAnimState;
  beats: number[];
  lastBeatTime: number;
  liveBrake: LiveBrakeState;
  deepDropBpm: number;
  linkedPacer: LinkedPacerState | null;
  hasFreshSignal: boolean;
  isSignalStale: boolean;
  isDarkMode: boolean;
  reducedMotion: boolean;
}

export function drawVagalExhaleCurve(p: DrawVagalExhaleCurveParams): void {
  const {
    ctx,
    width,
    height,
    dt,
    anim,
    beats,
    lastBeatTime,
    liveBrake,
    deepDropBpm,
    linkedPacer,
    hasFreshSignal,
    isSignalStale,
    isDarkMode,
    reducedMotion
  } = p;

  ctx.clearRect(0, 0, width, height);

  const muted = isDarkMode ? '#94a3b8' : '#64748b';
  const amberCol = isDarkMode ? '#f59e0b' : '#d97706';
  const skyCol = isDarkMode ? '#38bdf8' : '#0284c7';
  const tealCol = isDarkMode ? '#2dd4bf' : '#0d9488';

  const padL = 34;
  const padR = 12;
  const padT = 12;
  const padB = 14;
  const plotW = Math.max(80, width - padL - padR);
  const plotH = Math.max(60, height - padT - padB);
  const baseY = padT + plotH;

  if (!hasFreshSignal || beats.length < 6) {
    ctx.fillStyle = muted;
    ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Warming up your 4-breath wave...', width * 0.5, height * 0.5);
    ctx.textAlign = 'left';
    return;
  }

  syncCurveTimeline(anim, beats, lastBeatTime, dt, isSignalStale);
  const series = anim.beatSeries;
  if (series.length < 4) return;

  // Trigger subtle catch floor glow when a completed exhale trough crosses deepDropBpm
  const troughSig = liveBrake.latestExhaleTrough?.signature ?? '';
  if (
    troughSig &&
    troughSig !== anim.lastPulseTroughSig &&
    (liveBrake.latestExhaleTrough?.dropBpm ?? 0) >= deepDropBpm
  ) {
    anim.lastPulseTroughSig = troughSig;
    anim.floorPulse = 1;
  } else if (troughSig && !anim.lastPulseTroughSig) {
    anim.lastPulseTroughSig = troughSig;
  }
  anim.floorPulse = Math.max(0, anim.floorPulse - (reducedMotion ? 1 : dt / 0.85));

  const nowSec = anim.clockSec;
  const availableSec = Math.max(0, nowSec - series[0].tSec);
  const targetWindowSec = clamp(availableSec + 2.5, 16, 42);
  anim.windowSec = Number.isFinite(anim.windowSec)
    ? reducedMotion
      ? targetWindowSec
      : glide(anim.windowSec, targetWindowSec, 3.5, dt)
    : targetWindowSec;
  const windowSec = clamp(anim.windowSec, 16, 42);
  const tStart = nowSec - windowSec;
  const nowXFrac = linkedPacer ? 0.86 : 0.94;
  const nowX = padL + plotW * nowXFrac;

  let rawMin = Infinity;
  let rawMax = -Infinity;
  for (let i = 0; i < series.length; i++) {
    const pt = series[i];
    pt.displayHr = reducedMotion ? pt.targetHr : glide(pt.displayHr, pt.targetHr, 9.0, dt);
    if (pt.tSec >= tStart - 2) {
      if (pt.displayHr < rawMin) rawMin = pt.displayHr;
      if (pt.displayHr > rawMax) rawMax = pt.displayHr;
    }
  }
  if (!Number.isFinite(rawMin)) {
    rawMin = 54;
    rawMax = 78;
  }
  const peakRefTarget = rawMax;
  anim.peakRefHr = Number.isFinite(anim.peakRefHr)
    ? reducedMotion
      ? peakRefTarget
      : glide(anim.peakRefHr, peakRefTarget, 2.5, dt)
    : peakRefTarget;

  const targetFloorHr = anim.peakRefHr - deepDropBpm;
  const spanMin = Math.min(rawMin, targetFloorHr) - 5;
  const spanMax = Math.max(rawMax + 4, targetFloorHr + Math.max(8, deepDropBpm * 0.7));
  anim.minHr = Number.isFinite(anim.minHr) ? glide(anim.minHr, spanMin, 3.0, dt) : spanMin;
  anim.maxHr = Number.isFinite(anim.maxHr) ? glide(anim.maxHr, spanMax, 3.0, dt) : spanMax;

  const minHr = anim.minHr;
  const maxHr = Math.max(minHr + 10, anim.maxHr);
  const mapX = (tSec: number) => padL + ((tSec - tStart) / windowSec) * (nowX - padL);
  const mapY = (hr: number) => baseY - ((hr - minHr) / (maxHr - minHr)) * plotH;

  const floorY = clamp(mapY(targetFloorHr), padT + Math.round(plotH * 0.3), baseY - 26);

  // 1. Shaded target catch floor zone + dashed line
  ctx.save();
  const floorAlpha = (isDarkMode ? 0.08 : 0.09) + anim.floorPulse * 0.09;
  drawRoundedRectPath(ctx, padL, floorY, width - padL - padR, baseY - floorY, 8);
  ctx.fillStyle = isDarkMode
    ? `rgba(45,212,191,${floorAlpha.toFixed(3)})`
    : `rgba(13,148,136,${floorAlpha.toFixed(3)})`;
  ctx.fill();

  ctx.setLineDash([5, 5]);
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = isDarkMode
    ? `rgba(45,212,191,${(0.45 + anim.floorPulse * 0.4).toFixed(2)})`
    : `rgba(13,148,136,${(0.5 + anim.floorPulse * 0.35).toFixed(2)})`;
  ctx.beginPath();
  ctx.moveTo(padL + 2, floorY);
  ctx.lineTo(width - padR, floorY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // 2. Gather visible timeline points
  let visibleCount = 0;
  if (anim.xsBuf.length < series.length) {
    anim.xsBuf = new Float32Array(series.length);
    anim.ysBuf = new Float32Array(series.length);
  }
  for (let i = 0; i < series.length; i++) {
    const pt = series[i];
    if (pt.tSec < tStart - 2) continue;
    anim.xsBuf[visibleCount] = clamp(mapX(pt.tSec), padL - 20, nowX);
    anim.ysBuf[visibleCount] = clamp(mapY(pt.displayHr), padT + 2, baseY - 4);
    visibleCount++;
  }
  if (visibleCount < 2) return;

  // Clip plot horizontally so pre-window tail never leaks into left axis gutter
  ctx.save();
  ctx.beginPath();
  ctx.rect(padL, padT - 4, width - padL - padR + 4, plotH + 10);
  ctx.clip();

  // Optional dotted look-ahead cosine guide when unified Breath Pacer is running
  if (linkedPacer) {
    const previewSpanPx = width - padR - nowX;
    if (previewSpanPx > 14) {
      const cycleSec = 60 / clamp(linkedPacer.rateBpm, 3.5, 15);
      const previewSec = (previewSpanPx / Math.max(1, nowX - padL)) * windowSec;
      const midHr = (anim.peakRefHr + targetFloorHr) * 0.5;
      const ampHr = Math.max(4, (anim.peakRefHr - targetFloorHr) * 0.52);

      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = isDarkMode ? 'rgba(148,163,184,0.34)' : 'rgba(100,116,139,0.38)';
      ctx.beginPath();
      const steps = 16;
      for (let s = 0; s <= steps; s++) {
        const frac = s / steps;
        const futurePhase = (linkedPacer.phase01 + (frac * previewSec) / cycleSec) % 1;
        const vol =
          futurePhase < linkedPacer.inhaleRatio
            ? 0.5 - 0.5 * Math.cos((Math.PI * futurePhase) / linkedPacer.inhaleRatio)
            : 0.5 +
              0.5 *
                Math.cos(
                  (Math.PI * (futurePhase - linkedPacer.inhaleRatio)) /
                    Math.max(0.1, 1 - linkedPacer.inhaleRatio)
                );
        const guideHr = midHr + (vol * 2 - 1) * ampHr;
        const px = nowX + frac * previewSpanPx;
        const py =
          s === 0
            ? anim.ysBuf[visibleCount - 1]
            : clamp(mapY(guideHr), padT + 4, baseY - 6);
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  // 3. Soft thermal fill & spline stroke (Amber inhale crests -> Sky mid -> Teal exhale brake troughs)
  const thermalGrad = ctx.createLinearGradient(0, padT, 0, baseY);
  thermalGrad.addColorStop(0, amberCol);
  thermalGrad.addColorStop(clamp((floorY - padT) / plotH * 0.72, 0.15, 0.75), skyCol);
  thermalGrad.addColorStop(1, tealCol);

  const areaGrad = ctx.createLinearGradient(0, padT, 0, baseY);
  areaGrad.addColorStop(0, isDarkMode ? 'rgba(245,158,11,0.12)' : 'rgba(217,119,6,0.10)');
  areaGrad.addColorStop(0.55, isDarkMode ? 'rgba(56,189,248,0.10)' : 'rgba(2,132,199,0.08)');
  areaGrad.addColorStop(1, isDarkMode ? 'rgba(45,212,191,0.16)' : 'rgba(13,148,136,0.12)');

  ctx.beginPath();
  ctx.moveTo(anim.xsBuf[0], baseY);
  traceMonotoneSpline(ctx, anim.xsBuf, anim.ysBuf, visibleCount, true);
  ctx.lineTo(anim.xsBuf[visibleCount - 1], baseY);
  ctx.closePath();
  ctx.fillStyle = areaGrad;
  ctx.fill();

  ctx.beginPath();
  traceMonotoneSpline(ctx, anim.xsBuf, anim.ysBuf, visibleCount);
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = thermalGrad;
  ctx.stroke();

  // Leading NOW cursor dot
  const headX = anim.xsBuf[visibleCount - 1];
  const headY = anim.ysBuf[visibleCount - 1];
  ctx.beginPath();
  ctx.arc(headX, headY, 8.5, 0, Math.PI * 2);
  ctx.fillStyle = headY >= floorY
    ? isDarkMode
      ? 'rgba(45,212,191,0.28)'
      : 'rgba(13,148,136,0.22)'
    : isDarkMode
      ? 'rgba(245,158,11,0.25)'
      : 'rgba(217,119,6,0.20)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(headX, headY, 4, 0, Math.PI * 2);
  ctx.fillStyle = isDarkMode ? '#f8fafc' : '#ffffff';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = headY >= floorY ? tealCol : amberCol;
  ctx.stroke();
  ctx.restore();

  // 4. Per-breath trough drop pill badges (-16, -18, -19, -18) mapped cleanly onto timeline
  const recentDrops = extractRecentBreathDrops(beats, deepDropBpm, 4);
  const floorLabelRightX = padL + 82;
  let lastBadgeRightX = floorLabelRightX + 8;

  if (recentDrops.length > 0 && series.length > 0) {
    const cleanLen = cleanBeats(beats, 300).length;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';

    for (const drop of recentDrops) {
      const beatsFromTail = cleanLen - 1 - drop.troughIdx;
      const seriesIdx = series.length - 1 - beatsFromTail;
      if (seriesIdx < 0 || seriesIdx >= series.length) continue;

      const sample = series[seriesIdx];
      if (sample.tSec < tStart + 1.5) continue;

      const bx = mapX(sample.tSec);
      const by = clamp(mapY(sample.displayHr) + 18, floorY + 12, baseY - 12);
      const pillW = 36;
      const pillH = 17;
      const pillLeft = bx - pillW * 0.5;
      if (pillLeft < lastBadgeRightX || bx + pillW * 0.5 > nowX + 4) continue;
      lastBadgeRightX = pillLeft + pillW + 6;

      drawRoundedRectPath(ctx, pillLeft, by - pillH * 0.5, pillW, pillH, 8.5);
      ctx.fillStyle = drop.isDeep
        ? isDarkMode
          ? 'rgba(13, 46, 52, 0.92)'
          : 'rgba(204, 251, 241, 0.96)'
        : isDarkMode
          ? 'rgba(15, 23, 42, 0.88)'
          : 'rgba(241, 245, 249, 0.95)';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = drop.isDeep
        ? tealCol
        : isDarkMode
          ? 'rgba(148,163,184,0.35)'
          : 'rgba(100,116,139,0.35)';
      ctx.stroke();

      ctx.fillStyle = drop.isDeep
        ? isDarkMode
          ? '#5eead4'
          : '#0f766e'
        : muted;
      ctx.fillText(`-${Math.round(drop.dropBpm)}`, bx, by + 0.5);
    }
    ctx.restore();
  }

  // 5. Left axis peak/trough ticks & quiet FLOOR label in bottom-left clear space
  ctx.save();
  ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = muted;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillText(`${Math.round(maxHr)}`, padL - 6, padT);
  ctx.textBaseline = 'bottom';
  ctx.fillText(`${Math.round(minHr)}`, padL - 6, baseY);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = isDarkMode ? '#5eead4' : '#0f766e';
  ctx.fillText(`FLOOR -${Math.round(deepDropBpm)}`, padL + 8, baseY - 6);
  ctx.restore();
}
