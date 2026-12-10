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

export interface IntuitiveLiveCoachingLine {
  tone: 'teal' | 'amber' | 'neutral';
  text: string;
}

/**
 * Generates one plain-English live explanation line answering what is happening and what to do now.
 */
export function buildIntuitiveLiveCoachingLine(params: {
  signalNoisy: boolean;
  isSignalStale: boolean;
  hasFreshSignal: boolean;
  isWarmingUp: boolean;
  gameMode: GameMode;
  countdownSec: number;
  dropBpm: number;
  minDropBpm: number;
  deepDropBpm: number;
}): IntuitiveLiveCoachingLine {
  const {
    signalNoisy,
    isSignalStale,
    hasFreshSignal,
    isWarmingUp,
    gameMode,
    countdownSec,
    dropBpm,
    minDropBpm,
    deepDropBpm
  } = params;

  if (signalNoisy) {
    return {
      tone: 'amber',
      text: 'Signal noise detected - adjust your chest strap gently and stay still for a few seconds.'
    };
  }
  if (isSignalStale) {
    return {
      tone: 'neutral',
      text: 'Waiting for the next heartbeat stream from your sensor.'
    };
  }
  if (gameMode === 'COUNTDOWN') {
    return {
      tone: 'amber',
      text: `Starting paced breathing in ${Math.max(1, Math.ceil(countdownSec))}s - relax your shoulders and prepare for a gentle first breath in.`
    };
  }
  if (gameMode === 'PLAYING') {
    return {
      tone: 'teal',
      text: 'Breathe in gently as the orb warms (amber), then exhale slowly (teal) to glide your heart wave into the green calm zone.'
    };
  }
  if (!hasFreshSignal || isWarmingUp) {
    return {
      tone: 'neutral',
      text: 'Breathe comfortably for a few seconds - measuring how much your heart naturally slows down on each exhale.'
    };
  }
  if (dropBpm >= deepDropBpm) {
    return {
      tone: 'teal',
      text: `Strong calming reflex - each slow exhale drops your heart rate ~${Math.round(dropBpm)} bpm, a sign of a flexible, relaxed nervous system.`
    };
  }
  if (dropBpm >= minDropBpm) {
    return {
      tone: 'teal',
      text: `Your calming brake is engaging (-${Math.round(dropBpm)} bpm on exhale) - lengthen your out-breath gently to dip into the -${Math.round(deepDropBpm)} bpm green calm zone.`
    };
  }
  return {
    tone: 'amber',
    text: 'Your heart is barely slowing on exhale yet - soften your shoulders and make your out-breath slightly longer than your in-breath.'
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

export function computeRecentHrSwing(
  beats: number[],
  liveBrake: LiveBrakeState,
  hasFreshSignal: boolean
): { peakHr: number; lowHr: number; dropBpm: number } | null {
  if (!hasFreshSignal) return null;
  const trough = liveBrake.latestExhaleTrough;
  if (trough && trough.peakHr > 0 && trough.troughHr > 0 && trough.peakHr > trough.troughHr) {
    const peakHr = Math.round(trough.peakHr);
    const lowHr = Math.round(trough.troughHr);
    if (peakHr > lowHr) {
      return { peakHr, lowHr, dropBpm: trough.dropBpm };
    }
  }
  const recent = cleanBeats(beats, 24);
  if (recent.length < 6) return null;
  let minRr = Infinity;
  let maxRr = -Infinity;
  for (let i = 0; i < recent.length; i++) {
    if (recent[i] < minRr) minRr = recent[i];
    if (recent[i] > maxRr) maxRr = recent[i];
  }
  if (!(minRr > 0 && maxRr > minRr)) return null;
  const peakHr = Math.round(60000 / minRr);
  const lowHr = Math.round(60000 / maxRr);
  if (peakHr - lowHr < 2) return null;
  return { peakHr, lowHr, dropBpm: 60000 / minRr - 60000 / maxRr };
}

export interface DrawVagalBrakeDialParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dt: number;
  anim: IntuitiveCanvasAnimState;
  beats?: number[];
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
    beats = [],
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
      ? Math.max(liveBrake.activeDropBpm, liveBrake.brakeDropBpm)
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

  // Inner orb gently expands & warms on inhale, settles & cools on exhale
  const targetBreath01 = linkedPacer
    ? clamp(linkedPacer.volume01, 0, 1)
    : hasFreshSignal
      ? liveBrake.isBraking
        ? 0.22
        : 0.84
      : 0.45;
  anim.coreBreath01 = reducedMotion ? targetBreath01 : glide(anim.coreBreath01, targetBreath01, 4.4, dt);

  const cx = width * 0.5;
  const cy = height * 0.5;
  const baseR = Math.max(66, Math.min(96, Math.min(width, height) * 0.37));
  const orbR = reducedMotion ? baseR : baseR * (0.9 + 0.13 * anim.coreBreath01);
  const crossedDeepGoal = hasFreshSignal && anim.displayDrop >= deepDropBpm;

  const amberCol = isDarkMode ? '#f59e0b' : '#d97706';
  const tealCol = isDarkMode ? '#2dd4bf' : '#0d9488';
  const phaseColor = phaseInfo.isExhale ? tealCol : amberCol;
  const textMain = isDarkMode ? '#f8fafc' : '#0f172a';
  const textSub = isDarkMode ? '#94a3b8' : '#475569';

  // 1. Soft breathing outer halo (zero competing rings or ticks)
  ctx.save();
  const haloR = orbR + (crossedDeepGoal && phaseInfo.isExhale ? 26 : 20);
  const haloGrad = ctx.createRadialGradient(cx, cy, orbR * 0.72, cx, cy, haloR);
  if (phaseInfo.isExhale) {
    const glowAlpha = crossedDeepGoal ? (isDarkMode ? 0.28 : 0.2) : isDarkMode ? 0.18 : 0.13;
    haloGrad.addColorStop(0, `rgba(45,212,191,${glowAlpha})`);
    haloGrad.addColorStop(1, 'rgba(45,212,191,0)');
  } else {
    haloGrad.addColorStop(0, isDarkMode ? 'rgba(245,158,11,0.18)' : 'rgba(217,119,6,0.12)');
    haloGrad.addColorStop(1, 'rgba(245,158,11,0)');
  }
  ctx.beginPath();
  ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
  ctx.fillStyle = haloGrad;
  ctx.fill();
  ctx.restore();

  // 2. Single sculpted Living Breath-Heart Orb
  ctx.save();
  const orbFill = ctx.createRadialGradient(cx, cy - orbR * 0.28, 6, cx, cy, orbR);
  if (isDarkMode) {
    orbFill.addColorStop(
      0,
      phaseInfo.isExhale ? 'rgba(20, 66, 70, 0.72)' : 'rgba(72, 50, 20, 0.56)'
    );
    orbFill.addColorStop(1, 'rgba(11, 18, 32, 0.96)');
  } else {
    orbFill.addColorStop(
      0,
      phaseInfo.isExhale ? 'rgba(204, 251, 241, 0.88)' : 'rgba(254, 243, 199, 0.82)'
    );
    orbFill.addColorStop(1, 'rgba(255, 255, 255, 0.98)');
  }
  ctx.beginPath();
  ctx.arc(cx, cy, orbR, 0, Math.PI * 2);
  ctx.fillStyle = orbFill;
  ctx.fill();
  ctx.lineWidth = 1.75;
  ctx.strokeStyle = phaseInfo.isExhale
    ? isDarkMode
      ? crossedDeepGoal
        ? 'rgba(45,212,191,0.68)'
        : 'rgba(45,212,191,0.42)'
      : 'rgba(13,148,136,0.44)'
    : isDarkMode
      ? 'rgba(245,158,11,0.45)'
      : 'rgba(217,119,6,0.42)';
  ctx.stroke();
  ctx.restore();

  // 3. Paced phase progress sweep ONLY when active pacer or countdown is running
  if (phaseInfo.isPaced) {
    const sweepR = orbR + 10;
    const startAngle = -Math.PI * 0.5;
    let phaseFrac = 0;
    if (gameMode === 'COUNTDOWN') {
      phaseFrac = clamp((3 - countdownSec) / 3, 0.08, 1);
    } else if (phaseInfo.isExhale) {
      phaseFrac = clamp(
        (phaseInfo.phase01 - phaseInfo.inhaleRatio) / Math.max(0.05, 1 - phaseInfo.inhaleRatio),
        0,
        1
      );
    } else {
      phaseFrac = clamp(phaseInfo.phase01 / Math.max(0.05, phaseInfo.inhaleRatio), 0, 1);
    }

    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle = isDarkMode ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.10)';
    ctx.beginPath();
    ctx.arc(cx, cy, sweepR, 0, Math.PI * 2);
    ctx.stroke();

    const endAngle = startAngle + phaseFrac * Math.PI * 2;
    ctx.lineCap = 'round';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = phaseColor;
    ctx.beginPath();
    ctx.arc(cx, cy, sweepR, startAngle, endAngle);
    ctx.stroke();

    const dx = cx + Math.cos(endAngle) * sweepR;
    const dy = cy + Math.sin(endAngle) * sweepR;
    ctx.beginPath();
    ctx.arc(dx, dy, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = isDarkMode ? '#f8fafc' : '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = phaseColor;
    ctx.stroke();
    ctx.restore();
  }

  // 4. Inside the Orb — strictly 3 clean centered lines
  // Line 1 (Top): Real heartbeat pulse + plain phase label
  const topLabel = signalNoisy
    ? 'Signal noise'
    : isSignalStale
      ? 'Waiting'
      : gameMode === 'COUNTDOWN'
        ? `Starting · ${Math.max(1, Math.ceil(countdownSec))}s`
        : phaseInfo.isPaced
          ? `${phaseInfo.isExhale ? 'Exhale' : 'Inhale'}${phaseInfo.secLeft > 0 ? ` · ${phaseInfo.secLeft.toFixed(1)}s` : ''}`
          : phaseInfo.isExhale
            ? 'Exhaling'
            : 'Inhaling';

  ctx.save();
  ctx.font = '600 11.5px ui-sans-serif, system-ui, -apple-system, sans-serif';
  const topLabelW = ctx.measureText(topLabel).width;
  const heartR = 6.2 + anim.beatPulse * (reducedMotion ? 0 : 2.3);
  const gap = 8;
  const groupHalf = (heartR * 1.4 + gap + topLabelW) * 0.5;
  const heartX = cx - groupHalf + heartR * 0.7;
  const labelX = cx - groupHalf + heartR * 1.4 + gap;
  const topY = cy - 34;

  const heartColor = isDarkMode ? '#fb7185' : '#e11d48';
  drawHeartGlyph(ctx, heartX, topY, heartR, hasFreshSignal ? heartColor : textSub);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = signalNoisy
    ? amberCol
    : isSignalStale
      ? textSub
      : phaseInfo.isExhale
        ? isDarkMode
          ? '#5eead4'
          : '#0f766e'
        : amberCol;
  ctx.fillText(topLabel, labelX, topY + 0.5);

  // Line 2 (Center): Bold live heart rate + bpm unit
  const hrStr = Number.isFinite(anim.displayHr) ? `${Math.round(anim.displayHr)}` : '--';
  ctx.font = '700 36px ui-sans-serif, system-ui, -apple-system, sans-serif';
  const hrW = ctx.measureText(hrStr).width;
  ctx.font = '600 12px ui-sans-serif, system-ui, -apple-system, sans-serif';
  const unitW = ctx.measureText('bpm').width;
  const centerGroupW = hrW + 5 + unitW;
  const hrX = cx - centerGroupW * 0.5;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = textMain;
  ctx.font = '700 36px ui-sans-serif, system-ui, -apple-system, sans-serif';
  ctx.fillText(hrStr, hrX, cy + 12);

  ctx.fillStyle = textSub;
  ctx.font = '600 12px ui-sans-serif, system-ui, -apple-system, sans-serif';
  ctx.fillText('bpm', hrX + hrW + 5, cy + 12);

  // Line 3 (Bottom): Concrete Peak -> Low swing so drop has instant meaning
  const swing = computeRecentHrSwing(beats, liveBrake, hasFreshSignal);
  const swingText = swing ? `${swing.peakHr} \u2192 ${swing.lowHr} bpm` : 'Settling...';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = textSub;
  ctx.font = '600 11.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(swingText, cx, cy + 38);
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
  const floorLabelRightX = padL + 118;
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
  ctx.fillText(`CALM ZONE (-${Math.round(deepDropBpm)})`, padL + 8, baseY - 6);
  ctx.restore();
}
