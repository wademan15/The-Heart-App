import { glide, traceMonotoneSpline } from '../../../services/superfluidSpectrum.ts';
import type { LinkedPacerState } from '../../../services/vagal_dynamicsDsp.ts';
import { cleanBeats, type LiveBrakeState } from '../vagalDynamicsAnalytics.ts';
import { extractRecentBreathDrops } from './vagalIntuitiveCanvas.ts';

export type DrillId = 'RESONANCE' | 'DEEP_DROP' | 'STEADY_GLIDE';
export type GameMode = 'FREE_SURF' | 'COUNTDOWN' | 'PLAYING' | 'SUMMARY';
export type CatchMissReason = 'NONE' | 'SHALLOW_DROP' | 'JITTER' | 'OFF_ZONE';

export interface DrillConfig {
  id: DrillId;
  label: string;
  shortDesc: string;
  durationSec: number;
  /** Fraction of breath cycle spent inhaling (lower = longer exhale braking window). */
  inhaleRatio: number;
  /** Default cadence in breaths/min (Resonance overrides with user's resonantFreq). */
  defaultCadenceBpm: number;
  /** Minimum HR drop (bpm) to count as a clean brake catch. */
  minDropBpm: number;
  /** Target HR drop (bpm) for a Deep Brake threshold. */
  deepDropBpm: number;
}

export const DRILL_CONFIGS: Record<DrillId, DrillConfig> = {
  RESONANCE: {
    id: 'RESONANCE',
    label: 'Resonance Surf',
    shortDesc: 'Smooth, even swells near your resonant rhythm',
    durationSec: 120,
    inhaleRatio: 0.45,
    defaultCadenceBpm: 6.0,
    minDropBpm: 5.5,
    deepDropBpm: 12.0
  },
  DEEP_DROP: {
    id: 'DEEP_DROP',
    label: 'Deep Brake Drop',
    shortDesc: 'Short inhale, long slow exhale for maximum drop',
    durationSec: 120,
    inhaleRatio: 0.36,
    defaultCadenceBpm: 5.5,
    minDropBpm: 7.5,
    deepDropBpm: 15.0
  },
  STEADY_GLIDE: {
    id: 'STEADY_GLIDE',
    label: 'Steady Glide',
    shortDesc: 'Low-jitter calm coasting & smooth recovery',
    durationSec: 120,
    inhaleRatio: 0.44,
    defaultCadenceBpm: 6.0,
    minDropBpm: 4.5,
    deepDropBpm: 10.0
  }
};

export const DRILL_ORDER: DrillId[] = ['RESONANCE', 'DEEP_DROP', 'STEADY_GLIDE'];

export interface DrillPersonalBest {
  bestScore: number;
  bestStreak: number;
  maxDropBpm: number;
  sessionsCompleted: number;
}

export type PersonalBestsMap = Record<DrillId, DrillPersonalBest>;

const BESTS_STORAGE_KEY = 'vagal.wavesurfer.bests.v1';

const EMPTY_BEST: DrillPersonalBest = {
  bestScore: 0,
  bestStreak: 0,
  maxDropBpm: 0,
  sessionsCompleted: 0
};

export function loadPersonalBests(): PersonalBestsMap {
  const defaults: PersonalBestsMap = {
    RESONANCE: { ...EMPTY_BEST },
    DEEP_DROP: { ...EMPTY_BEST },
    STEADY_GLIDE: { ...EMPTY_BEST }
  };
  if (typeof window === 'undefined' || !window.localStorage) return defaults;
  try {
    const raw = window.localStorage.getItem(BESTS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PersonalBestsMap>;
    for (const id of DRILL_ORDER) {
      if (parsed[id]) {
        defaults[id] = {
          bestScore: Number(parsed[id]!.bestScore) || 0,
          bestStreak: Number(parsed[id]!.bestStreak) || 0,
          maxDropBpm: Number(parsed[id]!.maxDropBpm) || 0,
          sessionsCompleted: Number(parsed[id]!.sessionsCompleted) || 0
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return defaults;
}

export function savePersonalBests(bests: PersonalBestsMap) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(BESTS_STORAGE_KEY, JSON.stringify(bests));
  } catch {
    // ignore storage errors
  }
}

export interface BreathCatchInput {
  dropBpm: number;
  drill: DrillConfig;
  smoothnessPct: number;
  cadenceLockPct: number;
  /** 0..100 share of active exhale braking that occurred inside the paced exhale window. */
  zoneLockPct: number;
  currentStreak: number;
}

export interface BreathCatchResult {
  caught: boolean;
  points: number;
  nextStreak: number;
  nextCombo: number;
  label: string;
  tier: 'DEEP' | 'SMOOTH' | 'MISS';
  missReason: CatchMissReason;
  inZoneBonus: boolean;
  zoneLockPct: number;
}

/**
 * Evaluates a completed exhale trough during a protocol and returns diagnostic status,
 * deep-threshold match, phase-lock alignment, and backwards-compatible catch metadata.
 */
export function scoreBreathCatch(input: BreathCatchInput): BreathCatchResult {
  const { dropBpm: drop, drill, smoothnessPct, cadenceLockPct, zoneLockPct, currentStreak } = input;
  const smoothFloor = drill.id === 'STEADY_GLIDE' ? 62 : 44;
  const smoothOk = smoothnessPct >= smoothFloor;
  const clampedZone = Math.max(0, Math.min(100, Math.round(zoneLockPct)));

  if (drop < drill.minDropBpm) {
    return {
      caught: false,
      points: 0,
      nextStreak: 0,
      nextCombo: 1,
      label: `Drop -${drop.toFixed(0)} · Need -${drill.minDropBpm.toFixed(0)}`,
      tier: 'MISS',
      missReason: 'SHALLOW_DROP',
      inZoneBonus: false,
      zoneLockPct: clampedZone
    };
  }

  if (!smoothOk) {
    return {
      caught: false,
      points: 0,
      nextStreak: 0,
      nextCombo: 1,
      label: 'Smooth out your breath',
      tier: 'MISS',
      missReason: 'JITTER',
      inZoneBonus: false,
      zoneLockPct: clampedZone
    };
  }

  const inZoneBonus = clampedZone >= 55;
  const offZone = clampedZone < 22;
  const nextStreak = offZone ? currentStreak : currentStreak + 1;
  const nextCombo = Math.min(5, 1 + Math.floor(nextStreak / 2));

  let base = 90 + Math.min(125, Math.round(drop * 6.5));
  if (drill.id === 'RESONANCE') {
    base += Math.round(cadenceLockPct * 0.55 + smoothnessPct * 0.35);
  } else if (drill.id === 'DEEP_DROP') {
    base += Math.round(Math.max(0, drop - drill.minDropBpm) * 10);
  } else {
    base += Math.round(smoothnessPct * 0.95);
  }

  const zoneMultiplier = inZoneBonus ? 1.28 : offZone ? 0.7 : 1.0;
  const points = Math.round(base * zoneMultiplier * (1 + (nextCombo - 1) * 0.25));
  const isDeep = drop >= drill.deepDropBpm && smoothnessPct >= 60 && !offZone;

  const label = offZone
    ? `+${points} Off Zone`
    : isDeep && inZoneBonus
      ? `+${points} Deep Zone Lock`
      : isDeep
        ? `+${points} Deep Brake`
        : inZoneBonus
          ? `+${points} Zone Lock`
          : drill.id === 'STEADY_GLIDE' && smoothnessPct >= 78
            ? `+${points} Silky Glide`
            : `+${points} Smooth Drop`;

  return {
    caught: true,
    points,
    nextStreak,
    nextCombo,
    label,
    tier: isDeep ? 'DEEP' : 'SMOOTH',
    missReason: offZone ? 'OFF_ZONE' : 'NONE',
    inZoneBonus,
    zoneLockPct: clampedZone
  };
}

// ---------------------------------------------------------------------------
// Clinical Tachogram 60 FPS Canvas State & Renderer (zero per-frame heap spikes)
// ---------------------------------------------------------------------------
interface TimelineBeatPoint {
  tSec: number;
  targetHr: number;
  displayHr: number;
  rrMs: number;
}

export interface WaveSurferAnimState {
  minHr: number;
  maxHr: number;
  peakRefHr: number;
  windowSec: number;
  pacerPhase: number;
  clockSec: number;
  headHr: number;
  headHrVel: number;
  brakeBlend: number;
  /** Per-breath zone alignment accumulators for real exhale phase-lock scoring. */
  brakeInZoneSec: number;
  brakeOutZoneSec: number;
  liveZoneLockPct: number;
  zoneFlashAlpha: number;
  lastBeatTimeSeen: number;
  lastBeatsLen: number;
  lastTailSig: string;
  beatSeries: TimelineBeatPoint[];
  xs: Float32Array;
  ys: Float32Array;
}

export function createWaveSurferAnimState(): WaveSurferAnimState {
  return {
    minHr: NaN,
    maxHr: NaN,
    peakRefHr: NaN,
    windowSec: NaN,
    pacerPhase: 0,
    clockSec: 0,
    headHr: NaN,
    headHrVel: 0,
    brakeBlend: 0,
    brakeInZoneSec: 0,
    brakeOutZoneSec: 0,
    liveZoneLockPct: 0,
    zoneFlashAlpha: 0,
    lastBeatTimeSeen: -1,
    lastBeatsLen: 0,
    lastTailSig: '',
    beatSeries: [],
    xs: new Float32Array(0),
    ys: new Float32Array(0)
  };
}

export function resetWaveSurferAnimState(anim: WaveSurferAnimState) {
  anim.minHr = NaN;
  anim.maxHr = NaN;
  anim.peakRefHr = NaN;
  anim.windowSec = NaN;
  anim.clockSec = 0;
  anim.headHr = NaN;
  anim.headHrVel = 0;
  anim.brakeBlend = 0;
  anim.brakeInZoneSec = 0;
  anim.brakeOutZoneSec = 0;
  anim.liveZoneLockPct = 0;
  anim.zoneFlashAlpha = 0;
  anim.lastBeatTimeSeen = -1;
  anim.lastBeatsLen = 0;
  anim.lastTailSig = '';
  anim.beatSeries = [];
}

/**
 * Aligns the visual pacer phase so a 3-second countdown leads directly into an opening inhale
 * followed by the first exhale deceleration window arriving right as you begin exhaling.
 */
export function alignPacerForCountdown(
  anim: WaveSurferAnimState,
  cadenceBpm: number,
  countdownSec = 3
) {
  const cycleSec = 60 / Math.max(3.5, Math.min(12, cadenceBpm));
  const phaseBack = (countdownSec / cycleSec) % 1;
  anim.pacerPhase = (1 - phaseBack) % 1;
  anim.brakeInZoneSec = 0;
  anim.brakeOutZoneSec = 0;
  anim.liveZoneLockPct = 0;
  anim.zoneFlashAlpha = 0;
}

/**
 * Reads the accumulated phase-lock percentage (0..100) for the exhale that just completed
 * and resets the per-breath accumulators for the next breath.
 */
export function consumeBreathZoneLockPct(anim: WaveSurferAnimState): number {
  const total = anim.brakeInZoneSec + anim.brakeOutZoneSec;
  const pct = total > 0.15 ? Math.round((anim.brakeInZoneSec / total) * 100) : anim.liveZoneLockPct;
  anim.brakeInZoneSec = 0;
  anim.brakeOutZoneSec = 0;
  anim.liveZoneLockPct = pct;
  return pct;
}

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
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
 * Syncs discrete incoming RR intervals onto a continuous 60 FPS wall-clock timeline
 * so historical beats glide smoothly left every frame with zero timestamp duplication.
 */
function syncContinuousBeatSeries(
  anim: WaveSurferAnimState,
  beats: number[],
  lastBeatTime: number,
  dt: number,
  isSignalStale = false
) {
  const n = beats.length;
  if (n < 3) {
    resetWaveSurferAnimState(anim);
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
    const seeded: TimelineBeatPoint[] = [];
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
    anim.headHr = seeded[seeded.length - 1].targetHr;
    anim.headHrVel = 0;
    anim.lastBeatTimeSeen = lastBeatTime;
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
      const newBeatsSlice = beats.slice(n - newCount);
      for (let k = 0; k < newBeatsSlice.length; k++) {
        const rr = newBeatsSlice[k];
        const hr = 60000 / rr;
        let offsetFromNow = 0;
        for (let j = k + 1; j < newBeatsSlice.length; j++) offsetFromNow += newBeatsSlice[j] / 1000;
        const prevPt = anim.beatSeries[anim.beatSeries.length - 1];
        const minNextT = prevPt ? prevPt.tSec + 0.14 : anim.clockSec - offsetFromNow;
        const placedT = Math.max(minNextT, anim.clockSec - offsetFromNow);

        const startDisplayHr = Number.isFinite(anim.headHr) ? anim.headHr : hr;
        anim.beatSeries.push({
          tSec: placedT,
          targetHr: hr,
          displayHr: k === newBeatsSlice.length - 1 ? startDisplayHr : hr,
          rrMs: rr
        });
      }

      const latest = anim.beatSeries[anim.beatSeries.length - 1];
      if (latest && latest.tSec > anim.clockSec) {
        anim.clockSec = latest.tSec;
      }
    }

    anim.lastBeatTimeSeen = lastBeatTime;
    anim.lastBeatsLen = n;
    anim.lastTailSig = tailSig;
  } else if (lastBeatTime !== anim.lastBeatTimeSeen) {
    anim.lastBeatTimeSeen = lastBeatTime;
  }

  const cutoffSec = anim.clockSec - 56;
  while (anim.beatSeries.length > 4 && anim.beatSeries[1].tSec < cutoffSec) {
    anim.beatSeries.shift();
  }

  for (let i = Math.max(0, anim.beatSeries.length - 6); i < anim.beatSeries.length; i++) {
    const pt = anim.beatSeries[i];
    if (Math.abs(pt.displayHr - pt.targetHr) > 0.01) {
      pt.displayHr = glide(pt.displayHr, pt.targetHr, 11.0, dt);
    } else {
      pt.displayHr = pt.targetHr;
    }
  }

  const targetHead = anim.beatSeries[anim.beatSeries.length - 1].targetHr;
  anim.headHr = Number.isFinite(anim.headHr) ? glide(anim.headHr, targetHead, 10.5, dt) : targetHead;
}

export interface DrawEmpiricalTachogramParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dt: number;
  beats: number[];
  lastBeatTime?: number;
  liveBrake: LiveBrakeState;
  drill: DrillConfig;
  targetCadenceBpm: number;
  gameMode: GameMode;
  isDarkMode: boolean;
  reducedMotion: boolean;
  anim: WaveSurferAnimState;
  linkedPacer: LinkedPacerState | null;
  signalNoisy?: boolean;
  isSignalStale?: boolean;
}

/**
 * Renders the 60 FPS Clinical Beat-to-Beat Tachogram & RSA Envelope for Empirical & Frontier lenses.
 * Displays left-axis BPM and right-gutter RR (ms), discrete sample dots, target deceleration threshold,
 * paced exhale deceleration corridors, and non-overlapping trough deceleration pills.
 */
export function drawEmpiricalTachogramCanvas(params: DrawEmpiricalTachogramParams): void {
  const {
    ctx,
    width,
    height,
    dt,
    beats,
    lastBeatTime = 0,
    liveBrake,
    drill,
    targetCadenceBpm,
    gameMode,
    isDarkMode,
    reducedMotion,
    anim,
    linkedPacer,
    isSignalStale = false
  } = params;

  ctx.clearRect(0, 0, width, height);

  const muted = isDarkMode ? '#94a3b8' : '#64748b';
  const gridStroke = isDarkMode ? 'rgba(148,163,184,0.10)' : 'rgba(15,23,42,0.08)';
  const tealCol = isDarkMode ? '#2dd4bf' : '#0f766e';
  const skyCol = isDarkMode ? '#38bdf8' : '#0369a1';
  const amberCol = isDarkMode ? '#d9b26a' : '#b45309';

  const padL = 36;
  const padR = 46;
  const padT = 14;
  const padB = 22;
  const plotW = Math.max(80, width - padL - padR);
  const plotH = Math.max(60, height - padT - padB);
  const baseY = padT + plotH;

  if (beats.length < 4) {
    ctx.fillStyle = muted;
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Awaiting continuous RR intervals for beat-to-beat tachogram...', width * 0.5, height * 0.5);
    ctx.textAlign = 'left';
    return;
  }

  syncContinuousBeatSeries(anim, beats, lastBeatTime, dt, isSignalStale);
  const series = anim.beatSeries;
  if (series.length < 3) return;

  // Track unified Breath Pacer phase cleanly when active for exhale corridor rendering
  const activeCadence = linkedPacer ? linkedPacer.rateBpm : targetCadenceBpm;
  const inhaleRatio = linkedPacer ? linkedPacer.inhaleRatio : drill.inhaleRatio;
  if (linkedPacer) {
    anim.pacerPhase = linkedPacer.phase01;
  }

  if (gameMode === 'PLAYING' && liveBrake.isBraking && linkedPacer) {
    if (linkedPacer.isExhale) anim.brakeInZoneSec += dt;
    else anim.brakeOutZoneSec += dt;
    const total = anim.brakeInZoneSec + anim.brakeOutZoneSec;
    if (total > 0.2) anim.liveZoneLockPct = Math.round((anim.brakeInZoneSec / total) * 100);
  }

  const nowSec = anim.clockSec;
  const availableSec = Math.max(0, nowSec - series[0].tSec);
  const targetWindowSec = clamp(availableSec + 2.5, 16, 45);
  anim.windowSec = Number.isFinite(anim.windowSec)
    ? reducedMotion
      ? targetWindowSec
      : glide(anim.windowSec, targetWindowSec, 3.5, dt)
    : targetWindowSec;
  const windowSec = clamp(anim.windowSec, 16, 45);
  const tStart = nowSec - windowSec;
  const nowX = padL + plotW * (linkedPacer ? 0.86 : 0.94);

  let rawMin = Infinity;
  let rawMax = -Infinity;
  for (let i = 0; i < series.length; i++) {
    const pt = series[i];
    if (pt.tSec >= tStart - 2) {
      if (pt.displayHr < rawMin) rawMin = pt.displayHr;
      if (pt.displayHr > rawMax) rawMax = pt.displayHr;
    }
  }
  if (!Number.isFinite(rawMin)) {
    rawMin = 54;
    rawMax = 78;
  }

  anim.peakRefHr = Number.isFinite(anim.peakRefHr)
    ? reducedMotion
      ? rawMax
      : glide(anim.peakRefHr, rawMax, 2.5, dt)
    : rawMax;

  const targetFloorHr = anim.peakRefHr - drill.deepDropBpm;
  const spanMin = Math.min(rawMin, targetFloorHr) - 4;
  const spanMax = Math.max(rawMax + 4, targetFloorHr + Math.max(8, drill.deepDropBpm * 0.7));
  anim.minHr = Number.isFinite(anim.minHr) ? glide(anim.minHr, spanMin, 3.5, dt) : spanMin;
  anim.maxHr = Number.isFinite(anim.maxHr) ? glide(anim.maxHr, spanMax, 3.5, dt) : spanMax;

  const minHr = anim.minHr;
  const maxHr = Math.max(minHr + 10, anim.maxHr);
  const mapX = (tSec: number) => padL + ((tSec - tStart) / windowSec) * (nowX - padL);
  const mapY = (hr: number) => baseY - ((hr - minHr) / (maxHr - minHr)) * plotH;

  // 1. Horizontal reference gridlines
  ctx.save();
  ctx.strokeStyle = gridStroke;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = padT + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(width - padR, y);
    ctx.stroke();
  }
  ctx.restore();

  // 2. Vertical Paced Exhale Corridors (strictly aligned with unified Breath Pacer when running)
  if (linkedPacer && activeCadence > 0) {
    const cycleSec = 60 / clamp(activeCadence, 3.5, 15);
    const totalHorizonSec = (width - padR - padL) / Math.max(1, nowX - padL) * windowSec;
    const tEnd = tStart + totalHorizonSec;
    const cyclePhaseAtNow = anim.pacerPhase;
    const firstCycleStart = nowSec - cyclePhaseAtNow * cycleSec - Math.ceil((nowSec - tStart) / cycleSec) * cycleSec;

    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, width - padL - padR, plotH);
    ctx.clip();
    ctx.fillStyle = isDarkMode ? 'rgba(45,212,191,0.075)' : 'rgba(15,118,110,0.065)';

    for (let cyStart = firstCycleStart; cyStart <= tEnd + cycleSec; cyStart += cycleSec) {
      const exStart = cyStart + inhaleRatio * cycleSec;
      const exEnd = cyStart + cycleSec;
      if (exEnd < tStart || exStart > tEnd) continue;
      const x0 = Math.max(padL, mapX(exStart));
      const x1 = Math.min(width - padR, mapX(exEnd));
      if (x1 > x0) {
        ctx.fillRect(x0, padT, x1 - x0, plotH);
      }
    }
    ctx.restore();
  }

  // 3. Target deep deceleration line
  const targetY = clamp(mapY(targetFloorHr), padT + 14, baseY - 22);
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = isDarkMode ? 'rgba(45,212,191,0.42)' : 'rgba(15,118,110,0.45)';
  ctx.beginPath();
  ctx.moveTo(padL, targetY);
  ctx.lineTo(width - padR, targetY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // 4. Gather visible points & draw clinical spline + beat dots
  let visibleCount = 0;
  if (anim.xs.length < series.length) {
    anim.xs = new Float32Array(series.length);
    anim.ys = new Float32Array(series.length);
  }
  for (let i = 0; i < series.length; i++) {
    const pt = series[i];
    if (pt.tSec < tStart - 2) continue;
    anim.xs[visibleCount] = clamp(mapX(pt.tSec), padL - 20, nowX);
    anim.ys[visibleCount] = clamp(mapY(pt.displayHr), padT + 2, baseY - 4);
    visibleCount++;
  }
  if (visibleCount < 2) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(padL, padT - 4, width - padL - padR + 2, plotH + 8);
  ctx.clip();

  // Look-ahead cosine carrier when pacer is running
  if (linkedPacer) {
    const previewSpanPx = width - padR - nowX;
    if (previewSpanPx > 14) {
      const cycleSec = 60 / clamp(linkedPacer.rateBpm, 3.5, 15);
      const previewSec = (previewSpanPx / Math.max(1, nowX - padL)) * windowSec;
      const midHr = (anim.peakRefHr + targetFloorHr) * 0.5;
      const ampHr = Math.max(4, (anim.peakRefHr - targetFloorHr) * 0.52);

      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = isDarkMode ? 'rgba(148,163,184,0.34)' : 'rgba(100,116,139,0.40)';
      ctx.beginPath();
      const steps = 14;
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
            ? anim.ys[visibleCount - 1]
            : clamp(mapY(guideHr), padT + 4, baseY - 6);
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  // Gradient stroke (amber peaks -> sky -> teal brake troughs)
  const strokeGrad = ctx.createLinearGradient(0, padT, 0, baseY);
  strokeGrad.addColorStop(0, amberCol);
  strokeGrad.addColorStop(0.45, skyCol);
  strokeGrad.addColorStop(1, tealCol);

  ctx.beginPath();
  traceMonotoneSpline(ctx, anim.xs, anim.ys, visibleCount);
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = strokeGrad;
  ctx.stroke();

  // Discrete RR beat sample markers along the curve
  for (let i = 0; i < visibleCount; i++) {
    const bx = anim.xs[i];
    if (bx < padL) continue;
    const by = anim.ys[i];
    ctx.beginPath();
    ctx.arc(bx, by, i === visibleCount - 1 ? 3.5 : 2.1, 0, Math.PI * 2);
    ctx.fillStyle =
      i === visibleCount - 1
        ? isDarkMode
          ? '#f8fafc'
          : '#0f172a'
        : by >= targetY
          ? tealCol
          : skyCol;
    ctx.fill();
  }
  ctx.restore();

  // 5. Clinical per-trough deceleration annotations (-18.2) with collision guard
  const recentDrops = extractRecentBreathDrops(beats, drill.deepDropBpm, 4);
  const cleanLen = cleanBeats(beats, 300).length;
  let lastPillRightX = padL + 78;

  if (recentDrops.length > 0 && series.length > 0) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';

    for (const drop of recentDrops) {
      const beatsFromTail = cleanLen - 1 - drop.troughIdx;
      const seriesIdx = series.length - 1 - beatsFromTail;
      if (seriesIdx < 0 || seriesIdx >= series.length) continue;

      const sample = series[seriesIdx];
      if (sample.tSec < tStart + 1.2) continue;

      const bx = mapX(sample.tSec);
      const by = clamp(mapY(sample.displayHr) + 14, targetY + 10, baseY - 10);
      const pillW = 40;
      const pillH = 15;
      const pillLeft = bx - pillW * 0.5;
      if (pillLeft < lastPillRightX || bx + pillW * 0.5 > nowX + 4) continue;
      lastPillRightX = pillLeft + pillW + 5;

      drawRoundedRectPath(ctx, pillLeft, by - pillH * 0.5, pillW, pillH, 4);
      ctx.fillStyle = drop.isDeep
        ? isDarkMode
          ? 'rgba(13, 46, 52, 0.90)'
          : 'rgba(204, 251, 241, 0.95)'
        : isDarkMode
          ? 'rgba(15, 23, 42, 0.88)'
          : 'rgba(241, 245, 249, 0.95)';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = drop.isDeep ? tealCol : isDarkMode ? 'rgba(148,163,184,0.35)' : 'rgba(100,116,139,0.35)';
      ctx.stroke();

      ctx.fillStyle = drop.isDeep ? (isDarkMode ? '#5eead4' : '#0f766e') : muted;
      ctx.fillText(`-${drop.dropBpm.toFixed(1)}`, bx, by + 0.5);
    }
    ctx.restore();
  }

  // 6. Dual axes: Left BPM + Right RR (ms) + Clean footer target label
  const midHr = (minHr + maxHr) * 0.5;
  ctx.save();
  ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = muted;

  // Left BPM ticks
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillText(`${Math.round(maxHr)}`, padL - 5, padT);
  ctx.textBaseline = 'middle';
  ctx.fillText(`${Math.round(midHr)}`, padL - 5, padT + plotH * 0.5);
  ctx.textBaseline = 'bottom';
  ctx.fillText(`${Math.round(minHr)}`, padL - 5, baseY);

  // Right RR ms ticks
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(`${Math.round(60000 / Math.max(25, maxHr))}ms`, width - padR + 5, padT);
  ctx.textBaseline = 'middle';
  ctx.fillText(`${Math.round(60000 / Math.max(25, midHr))}ms`, width - padR + 5, padT + plotH * 0.5);
  ctx.textBaseline = 'bottom';
  ctx.fillText(`${Math.round(60000 / Math.max(25, minHr))}ms`, width - padR + 5, baseY);

  // Footer timeline hints
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = tealCol;
  ctx.fillText(`Target -${Math.round(drill.deepDropBpm)} bpm`, padL, height - 3);
  ctx.fillStyle = muted;
  ctx.textAlign = 'right';
  ctx.fillText(
    linkedPacer ? 'NOW (+paced lookahead)' : `NOW (-${Math.round(windowSec)}s)`,
    width - padR,
    height - 3
  );
  ctx.restore();
}
