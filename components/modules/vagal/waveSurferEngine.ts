import { audioArbiter, createAudioContext } from '../../../services/audioArbiter.ts';
import { glide, traceMonotoneSpline } from '../../../services/superfluidSpectrum.ts';
import type { LinkedPacerState } from '../../../services/vagal_dynamicsDsp.ts';
import type { LiveBrakeState } from '../vagalDynamicsAnalytics.ts';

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
  /** Target HR drop (bpm) for a "Deep Brake" bonus. */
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
  /** 0..100 share of active exhale braking that occurred inside the scrolling glowing BRAKE ZONE. */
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
 * Evaluates a completed exhale trough during a drill and returns points, zone-lock bonus,
 * floating canvas label, and exact diagnostic feedback for the coaching bar.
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
      label: `Drop −${drop.toFixed(0)} · Need −${drill.minDropBpm.toFixed(0)}`,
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
// Opt-in Web Audio pentatonic catch chime (Node-safe; delegates to vagalDynamicsAudio when registered)
// ---------------------------------------------------------------------------
type ChimePlayerFn = (combo: number, isDeep: boolean) => boolean;
let externalChimePlayer: ChimePlayerFn | null = null;
let fallbackChimeCtx: AudioContext | null = null;
const PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5]; // C5 D5 E5 G5 A5 C6

export function setWaveCatchChimePlayer(fn: ChimePlayerFn | null) {
  externalChimePlayer = fn;
}

export function playWaveCatchChime(combo: number, isDeep: boolean, masterVolume = 0.65): boolean {
  if (audioArbiter.isMuted()) return false;
  if (externalChimePlayer) {
    return externalChimePlayer(combo, isDeep);
  }
  try {
    if (!fallbackChimeCtx || fallbackChimeCtx.state === 'closed') {
      fallbackChimeCtx = createAudioContext();
    }
    if (!fallbackChimeCtx) return false;
    if (fallbackChimeCtx.state === 'suspended') {
      fallbackChimeCtx.resume().catch(() => {});
    }
    const ctx = fallbackChimeCtx;
    const now = ctx.currentTime;
    const vol = Math.max(0.0001, Math.min(1, masterVolume));
    const noteIdx = Math.max(0, Math.min(PENTATONIC_HZ.length - 1, Math.round(combo) - 1));
    const freq = PENTATONIC_HZ[noteIdx];

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.085 * vol), now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (isDeep ? 0.52 : 0.36));

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        // Already disconnected
      }
      if (ctx.state === 'running') ctx.suspend().catch(() => {});
    };
    osc.start(now);
    osc.stop(now + 0.56);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Wave Surfer 2D Canvas Renderer (zero per-frame heap spikes)
// ---------------------------------------------------------------------------
interface SprayParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  hue: 'teal' | 'amber';
}

export interface FloatingCallout {
  text: string;
  color: string;
  createdAt: number;
  durationMs: number;
}

interface TimelineBeatPoint {
  tSec: number;
  targetHr: number;
  displayHr: number;
  rrMs: number;
}

export interface WaveSurferAnimState {
  minHr: number;
  maxHr: number;
  surferY: number;
  surferPitch: number;
  pacerPhase: number;
  clockSec: number;
  headHr: number;
  headHrVel: number;
  brakeBlend: number;
  /** Per-breath zone alignment accumulators for real brake-zone phase scoring. */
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
  particles: SprayParticle[];
  sprayAcc: number;
}

export function createWaveSurferAnimState(): WaveSurferAnimState {
  const particles: SprayParticle[] = [];
  for (let i = 0; i < 42; i++) {
    particles.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 0.6, size: 2, hue: 'teal' });
  }
  return {
    minHr: NaN,
    maxHr: NaN,
    surferY: NaN,
    surferPitch: 0,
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
    ys: new Float32Array(0),
    particles,
    sprayAcc: 0
  };
}

export function resetWaveSurferAnimState(anim: WaveSurferAnimState) {
  anim.minHr = NaN;
  anim.maxHr = NaN;
  anim.surferY = NaN;
  anim.surferPitch = 0;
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
  anim.sprayAcc = 0;
  for (let i = 0; i < anim.particles.length; i++) {
    anim.particles[i].active = false;
  }
}

/**
 * Aligns the visual pacer phase so a 3-second countdown leads directly into an opening inhale
 * followed by the first glowing BRAKE ZONE arriving right as you begin exhaling.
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

function lerpHexColor(hexA: [number, number, number], hexB: [number, number, number], t: number): string {
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(hexA[0] + (hexB[0] - hexA[0]) * k);
  const g = Math.round(hexA[1] + (hexB[1] - hexA[1]) * k);
  const b = Math.round(hexA[2] + (hexB[2] - hexA[2]) * k);
  return `rgb(${r},${g},${b})`;
}

/**
 * Syncs discrete incoming RR intervals onto a continuous 60 FPS wall-clock timeline
 * so historical beats glide smoothly left every frame and new beats arrive with zero pop.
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

  // Advance continuous 60 FPS clock smoothly every frame unless the heartbeat feed is stalled
  if (!isSignalStale) {
    anim.clockSec += dt;
  }

  // Build quick tail signature of last 4 beats to detect arrivals even at 300-beat buffer cap
  const t0 = beats[n - 1] ?? 0;
  const t1 = beats[n - 2] ?? 0;
  const t2 = beats[n - 3] ?? 0;
  const tailSig = `${Math.round(t2)}-${Math.round(t1)}-${Math.round(t0)}`;

  // Initial seed (or reset after reconnect/jump)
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

  // Detect whether 1+ new beats arrived since the last frame
  const beatArrived =
    (lastBeatTime > 0 && lastBeatTime !== anim.lastBeatTimeSeen) ||
    n !== anim.lastBeatsLen ||
    tailSig !== anim.lastTailSig;

  if (beatArrived) {
    // Determine how many new beats arrived (handles single beats and 2-3 beat BLE packets cleanly)
    let newCount = 1;
    if (n > anim.lastBeatsLen) {
      newCount = Math.min(6, n - anim.lastBeatsLen);
    } else if (anim.beatSeries.length >= 2) {
      // Rolling buffer at cap (n === lastBeatsLen): match previous tail RR back up to 5 slots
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

    // Place newly arrived beat(s) ending right at anim.clockSec with exact relative RR spacing
    const newBeatsSlice = beats.slice(n - newCount);
    let totalBurstSec = 0;
    for (let k = 1; k < newBeatsSlice.length; k++) totalBurstSec += newBeatsSlice[k] / 1000;

    for (let k = 0; k < newBeatsSlice.length; k++) {
      const rr = newBeatsSlice[k];
      const hr = 60000 / rr;
      let offsetFromNow = 0;
      for (let j = k + 1; j < newBeatsSlice.length; j++) offsetFromNow += newBeatsSlice[j] / 1000;
      const prevPt = anim.beatSeries[anim.beatSeries.length - 1];
      const minNextT = prevPt ? prevPt.tSec + 0.12 : anim.clockSec - totalBurstSec;
      const placedT = Math.max(minNextT, anim.clockSec - offsetFromNow);

      // Start displayHr at current headHr so the newly arrived beat never pops vertically!
      const startDisplayHr = Number.isFinite(anim.headHr) ? anim.headHr : hr;
      anim.beatSeries.push({
        tSec: placedT,
        targetHr: hr,
        displayHr: k === newBeatsSlice.length - 1 ? startDisplayHr : hr,
        rrMs: rr
      });
    }

    // Keep clockSec >= newest beat so surfer stays at or ahead of the latest recorded beat
    const latest = anim.beatSeries[anim.beatSeries.length - 1];
    if (latest && latest.tSec > anim.clockSec) {
      anim.clockSec = latest.tSec;
    }

    anim.lastBeatTimeSeen = lastBeatTime;
    anim.lastBeatsLen = n;
    anim.lastTailSig = tailSig;
  }

  // Trim old points outside the 60s rolling history window
  const cutoffSec = anim.clockSec - 60;
  while (anim.beatSeries.length > 4 && anim.beatSeries[1].tSec < cutoffSec) {
    anim.beatSeries.shift();
  }

  // Smoothly morph recently arrived points toward their exact measured targetHr (zero vertical pop)
  for (let i = Math.max(0, anim.beatSeries.length - 6); i < anim.beatSeries.length; i++) {
    const pt = anim.beatSeries[i];
    if (Math.abs(pt.displayHr - pt.targetHr) > 0.01) {
      pt.displayHr = glide(pt.displayHr, pt.targetHr, 11.0, dt);
    } else {
      pt.displayHr = pt.targetHr;
    }
  }

  // Critically-damped 2nd-order spring for the surfer's live leading HR (liquid, zero overshoot)
  const latestPt = anim.beatSeries[anim.beatSeries.length - 1];
  const prevPt = anim.beatSeries.length >= 2 ? anim.beatSeries[anim.beatSeries.length - 2] : latestPt;
  const elapsedSinceBeat = anim.clockSec - latestPt.tSec;

  // Gentle damped trend anticipation during the first 0.55s after a beat, fading back to exact latest HR
  const rawSlopeBpmPerSec =
    latestPt.tSec > prevPt.tSec + 0.15
      ? Math.max(-14, Math.min(14, (latestPt.targetHr - prevPt.targetHr) / (latestPt.tSec - prevPt.tSec)))
      : 0;
  const leadFade = Math.exp(-elapsedSinceBeat * 3.2) * Math.min(0.28, elapsedSinceBeat);
  const targetHeadHr = latestPt.targetHr + rawSlopeBpmPerSec * leadFade * 0.35;

  if (!Number.isFinite(anim.headHr)) {
    anim.headHr = latestPt.targetHr;
    anim.headHrVel = 0;
  } else {
    const omega = 6.8; // smooth critically-damped natural frequency
    const x = anim.headHr - targetHeadHr;
    const e = Math.exp(-omega * dt);
    const nextX = (x + (anim.headHrVel + omega * x) * dt) * e;
    const nextV = (anim.headHrVel - omega * (anim.headHrVel + omega * x) * dt) * e;
    anim.headHr = targetHeadHr + nextX;
    anim.headHrVel = nextV;
  }
}

/**
 * Smooth asymmetric breath guide curve in [-1..+1]:
 *   Rises smoothly from -1 to +1 during inhale (0..inhaleRatio),
 *   Falls smoothly from +1 to -1 during exhale (inhaleRatio..1).
 */
function sampleBreathGuide(phase01: number, inhaleRatio: number): number {
  const p = ((phase01 % 1) + 1) % 1;
  if (p < inhaleRatio) {
    const u = p / inhaleRatio;
    return -Math.cos(u * Math.PI); // -1 -> +1
  }
  const u = (p - inhaleRatio) / Math.max(0.05, 1 - inhaleRatio);
  return Math.cos(u * Math.PI); // +1 -> -1
}

export interface WaveSurferDrawParams {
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
  countdownSec?: number;
  score: number;
  streak: number;
  combo: number;
  remainingSec: number;
  bestScore: number;
  callouts: FloatingCallout[];
  isDarkMode: boolean;
  reducedMotion: boolean;
  anim: WaveSurferAnimState;
  /** Unified Breath Pacer state from App/breathSessionBridge (null when Breath Pacer is stopped). */
  linkedPacer?: LinkedPacerState | null;
  /** True when SQI gate is active (>20% artifacts or epoch rejected). */
  signalNoisy?: boolean;
  /** True when heartbeat feed stalled (>8 s without new beat). */
  isSignalStale?: boolean;
  /** Plain-English intuitive lens mode. */
  isIntuitive?: boolean;
}

export function drawWaveSurferCanvas(p: WaveSurferDrawParams) {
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
    countdownSec = 0,
    score,
    streak,
    combo,
    remainingSec,
    bestScore,
    callouts,
    isDarkMode: dark,
    reducedMotion,
    anim,
    linkedPacer = null,
    signalNoisy = false,
    isSignalStale = false,
    isIntuitive = false
  } = p;

  ctx.clearRect(0, 0, width, height);

  // Subtle deep-ocean nocturnal / daylight coastal backdrop gradient
  const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
  if (dark) {
    bgGrad.addColorStop(0, '#070b14');
    bgGrad.addColorStop(0.6, '#08101c');
    bgGrad.addColorStop(1, '#091722');
  } else {
    bgGrad.addColorStop(0, '#f8fafc');
    bgGrad.addColorStop(1, '#eef6f8');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  const padL = 38;
  const padR = 14;
  const padT = 36;
  const padB = 26;
  const plotW = Math.max(80, width - padL - padR);
  const plotH = Math.max(60, height - padT - padB);
  const baseY = padT + plotH;

  // Surfer rides at 74% across the arena: past 34s trail left, upcoming ~12s scroll in from right
  const surferFrac = 0.74;
  const surferX = padL + plotW * surferFrac;
  const pastWindowSec = 34;
  const futureWindowSec = pastWindowSec * ((1 - surferFrac) / surferFrac);
  const pxPerSec = (plotW * surferFrac) / pastWindowSec;

  // Unified Breath Pacer linkage: NEVER advance an independent internal pacer clock when the pacer is off.
  const hasLinkedPacer = linkedPacer !== null;
  const effectiveCadenceBpm = hasLinkedPacer
    ? linkedPacer.rateBpm
    : Math.max(3.5, Math.min(12, targetCadenceBpm));
  const cycleSec = 60 / Math.max(3.5, Math.min(15, effectiveCadenceBpm));
  const inhaleR = hasLinkedPacer ? linkedPacer.inhaleRatio : drill.inhaleRatio;

  if (hasLinkedPacer) {
    anim.pacerPhase = linkedPacer.phase01;
  } else if (gameMode === 'COUNTDOWN' && countdownSec > 0) {
    // Preview-only lead-in alignment for the unified Breath Pacer that launches at "Go"
    const phaseBack = (countdownSec / cycleSec) % 1;
    anim.pacerPhase = (1 - phaseBack) % 1;
  }

  syncContinuousBeatSeries(anim, beats, lastBeatTime, dt, isSignalStale);

  // Track real-time phase lock ONLY when unified Breath Pacer is active and SQI/feed are clean
  const lagFrac = Math.min(0.22, 1.5 / cycleSec);
  const evalPhase = (anim.pacerPhase - lagFrac + 1) % 1;
  const pacerIsExhaleNow = hasLinkedPacer && evalPhase >= inhaleR;
  const effectiveBraking = liveBrake.isBraking && !signalNoisy && !isSignalStale;
  const isLockedInZone = hasLinkedPacer && effectiveBraking && pacerIsExhaleNow;

  if (hasLinkedPacer && effectiveBraking) {
    if (pacerIsExhaleNow) {
      anim.brakeInZoneSec += dt;
    } else {
      anim.brakeOutZoneSec += dt;
    }
    const tot = anim.brakeInZoneSec + anim.brakeOutZoneSec;
    if (tot > 0.15) {
      anim.liveZoneLockPct = Math.round((anim.brakeInZoneSec / tot) * 100);
    }
  }
  anim.zoneFlashAlpha = glide(anim.zoneFlashAlpha, isLockedInZone ? 1 : 0, 7.0, dt);

  // Smoothly blend brake visual hue (0 = sky-cyan inhale, 1 = sea-teal exhale brake)
  anim.brakeBlend = glide(anim.brakeBlend, effectiveBraking ? 1 : 0, 5.2, dt);

  // Subtle horizontal depth lines
  ctx.strokeStyle = dark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.07)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 3; i++) {
    const y = padT + (plotH * i) / 3;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(width - padR, y);
    ctx.stroke();
  }

  // Empty / warming-up state
  if (anim.beatSeries.length < 3) {
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      isIntuitive
        ? 'Waiting for your pulse - your calm wave starts in a few beats...'
        : 'Acquiring RR beats - Wave Surfer starts after 3 clean beats...',
      width / 2,
      height / 2
    );
    ctx.textAlign = 'left';
    return;
  }

  const tNow = anim.clockSec;
  const tStart = tNow - pastWindowSec;
  const series = anim.beatSeries;
  const nSeries = series.length;

  // Include 1 anchor beat slightly before tStart so the left edge never pops cleanly off-screen
  let startIdx = 0;
  while (startIdx < nSeries - 2 && series[startIdx + 1].tSec < tStart) startIdx++;

  // Compute HR range with smooth damped auto-scaling
  let rawMin = Infinity;
  let rawMax = -Infinity;
  let hrSum = 0;
  let hrCount = 0;
  for (let i = startIdx; i < nSeries; i++) {
    const h = series[i].displayHr;
    if (h < rawMin) rawMin = h;
    if (h > rawMax) rawMax = h;
    hrSum += h;
    hrCount++;
  }
  if (Number.isFinite(anim.headHr)) {
    rawMin = Math.min(rawMin, anim.headHr);
    rawMax = Math.max(rawMax, anim.headHr);
  }
  const meanHr = hrCount ? hrSum / hrCount : 65;
  const targetMin = Math.min(rawMin - 3.5, meanHr - 7.5);
  const targetMax = Math.max(rawMax + 3.5, meanHr + 7.5);
  anim.minHr = glide(anim.minHr, targetMin, 2.2, dt);
  anim.maxHr = glide(anim.maxHr, targetMax, 2.2, dt);
  const minV = Number.isFinite(anim.minHr) ? anim.minHr : targetMin;
  const maxV = Number.isFinite(anim.maxHr) ? anim.maxHr : targetMax;
  const span = Math.max(12, maxV - minV);

  const mapTimeX = (tRelSec: number) => surferX + tRelSec * pxPerSec;
  const mapY = (hrVal: number) => baseY - ((hrVal - minV) / span) * plotH;

  // Clip plot area horizontally so smoothly-scrolling left-edge spline never leaks into Y-axis labels
  ctx.save();
  ctx.beginPath();
  ctx.rect(padL, padT, plotW, plotH);
  ctx.clip();

  // ---- 1. Scrolling Exhale Brake Zones & Target Swell Corridor (ONLY when unified Breath Pacer is active or during countdown preview) ----
  const showPacerCorridor = hasLinkedPacer || (gameMode === 'COUNTDOWN' && countdownSec > 0);
  const currentPhase = anim.pacerPhase;
  if (showPacerCorridor) {
    const guideAmpBpm = Math.max(5.5, Math.min(span * 0.34, drill.deepDropBpm * 0.48));
    const firstCycleOffset = hasLinkedPacer ? -Math.ceil(pastWindowSec / cycleSec) - 1 : 0;
    const lastCycleOffset = Math.ceil(futureWindowSec / cycleSec) + 1;

    for (let c = firstCycleOffset; c <= lastCycleOffset; c++) {
      const exhaleStartRel = (c + inhaleR - currentPhase) * cycleSec;
      const exhaleEndRel = (c + 1 - currentPhase) * cycleSec;
      const x0 = Math.max(padL, mapTimeX(exhaleStartRel));
      const x1 = Math.min(width - padR, mapTimeX(exhaleEndRel));
      if (x1 <= x0 + 2) continue;

      const isUpcomingOrActive = x1 >= surferX - 6;
      const zoneGrad = ctx.createLinearGradient(0, padT, 0, baseY);
      if (dark) {
        zoneGrad.addColorStop(0, isUpcomingOrActive ? 'rgba(45,212,191,0.03)' : 'rgba(45,212,191,0.015)');
        zoneGrad.addColorStop(0.55, isUpcomingOrActive ? 'rgba(45,212,191,0.13)' : 'rgba(45,212,191,0.045)');
        zoneGrad.addColorStop(1, isUpcomingOrActive ? 'rgba(45,212,191,0.04)' : 'rgba(45,212,191,0.01)');
      } else {
        zoneGrad.addColorStop(0, isUpcomingOrActive ? 'rgba(13,148,136,0.04)' : 'rgba(13,148,136,0.02)');
        zoneGrad.addColorStop(0.55, isUpcomingOrActive ? 'rgba(13,148,136,0.14)' : 'rgba(13,148,136,0.05)');
        zoneGrad.addColorStop(1, isUpcomingOrActive ? 'rgba(13,148,136,0.04)' : 'rgba(13,148,136,0.015)');
      }
      ctx.fillStyle = zoneGrad;
      ctx.fillRect(x0, padT, x1 - x0, plotH);

      if (x0 > surferX + 6 && x1 - x0 > 46 && x0 < width - padR - 46) {
        ctx.fillStyle = dark ? 'rgba(94,234,212,0.58)' : 'rgba(15,118,110,0.78)';
        ctx.font = '600 9px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(isIntuitive ? 'EXHALE ZONE' : 'BRAKE ZONE', (x0 + x1) * 0.5, padT + 12);
        ctx.textAlign = 'left';
      }
    }

    // Smooth dashed target swell guide ribbon locked 1:1 to unified Breath Pacer
    const guideSteps = 96;
    ctx.save();
    ctx.beginPath();
    let guideStarted = false;
    for (let i = 0; i <= guideSteps; i++) {
      const frac = i / guideSteps;
      const x = padL + frac * plotW;
      const tRel = (x - surferX) / pxPerSec;
      if (!hasLinkedPacer && tRel < 0) continue;
      const ph = currentPhase + tRel / cycleSec;
      const gVal = meanHr + sampleBreathGuide(ph, inhaleR) * guideAmpBpm;
      const y = mapY(gVal);
      if (!guideStarted) {
        ctx.moveTo(x, y);
        guideStarted = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.setLineDash([4, 5]);
    ctx.strokeStyle = dark ? 'rgba(94,234,212,0.36)' : 'rgba(15,118,110,0.44)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  // Vertical "NOW" horizon line where the surfer rides
  ctx.save();
  ctx.setLineDash([2, 4]);
  ctx.strokeStyle = dark ? 'rgba(148,163,184,0.22)' : 'rgba(71,85,105,0.26)';
  ctx.beginPath();
  ctx.moveTo(surferX, padT);
  ctx.lineTo(surferX, baseY);
  ctx.stroke();
  ctx.restore();

  // ---- 2. Liquid 60 FPS Beat-by-Beat Ocean Swell Curve ----
  const rawVisCount = nSeries - startIdx;
  const maxPts = rawVisCount + 1; // +1 for live spring-damped surfer head point at surferX
  if (anim.xs.length < maxPts) {
    anim.xs = new Float32Array(maxPts);
    anim.ys = new Float32Array(maxPts);
  }

  let nPts = 0;
  let lastX = -Infinity;
  for (let i = startIdx; i < nSeries; i++) {
    const x = mapTimeX(series[i].tSec - tNow);
    // Keep strictly increasing X and strictly left of surferX when appending head point
    if (x <= lastX + 0.5 || x >= surferX - 2.0) continue;
    anim.xs[nPts] = x;
    anim.ys[nPts] = mapY(series[i].displayHr);
    lastX = x;
    nPts++;
  }
  // Always connect smoothly right into the live surfer position at surferX
  const liveHeadY = mapY(anim.headHr);
  anim.xs[nPts] = surferX;
  anim.ys[nPts] = liveHeadY;
  nPts++;

  if (nPts >= 2) {
    const rgbInhale: [number, number, number] = dark ? [56, 189, 248] : [2, 132, 199];
    const rgbBrake: [number, number, number] = dark ? [45, 212, 191] : [13, 148, 136];
    const waveColor = signalNoisy
      ? dark ? '#f59e0b' : '#b45309'
      : lerpHexColor(rgbInhale, rgbBrake, anim.brakeBlend);
    const fillR = signalNoisy ? 217 : Math.round(rgbInhale[0] + (rgbBrake[0] - rgbInhale[0]) * anim.brakeBlend);
    const fillG = signalNoisy ? 119 : Math.round(rgbInhale[1] + (rgbBrake[1] - rgbInhale[1]) * anim.brakeBlend);
    const fillB = signalNoisy ? 6 : Math.round(rgbInhale[2] + (rgbBrake[2] - rgbInhale[2]) * anim.brakeBlend);

    const fillGrad = ctx.createLinearGradient(0, padT, 0, baseY);
    fillGrad.addColorStop(0, `rgba(${fillR},${fillG},${fillB},${dark ? 0.31 : 0.22})`);
    fillGrad.addColorStop(0.7, `rgba(${fillR},${fillG},${fillB},${dark ? 0.075 : 0.06})`);
    fillGrad.addColorStop(1, `rgba(${fillR},${fillG},${fillB},0.01)`);

    ctx.beginPath();
    ctx.moveTo(anim.xs[0], baseY);
    traceMonotoneSpline(ctx, anim.xs, anim.ys, nPts, true);
    ctx.lineTo(anim.xs[nPts - 1], baseY);
    ctx.closePath();
    ctx.fillStyle = fillGrad;
    ctx.fill();

    // Soft outer glow + crisp primary wave crest
    ctx.save();
    ctx.beginPath();
    traceMonotoneSpline(ctx, anim.xs, anim.ys, nPts);
    ctx.strokeStyle = waveColor;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = dark ? 0.24 : 0.16;
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.globalAlpha = isSignalStale ? 0.55 : 1;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.restore();

    // ---- 3. Surfer Rider Craft + Wake Spray ----
    anim.surferY = liveHeadY;

    // Pitch follows smooth live spring velocity (zero stepped jerks!)
    const velPitch = Math.max(-0.52, Math.min(0.58, -anim.headHrVel * 0.045));
    const slopePitch = Math.max(-0.52, Math.min(0.58, -liveBrake.hrSlopeBpm * 0.11));
    const targetPitch = isSignalStale ? 0 : velPitch * 0.65 + slopePitch * 0.35;
    anim.surferPitch = glide(anim.surferPitch, targetPitch, 8.5, dt);

    if (!reducedMotion && !signalNoisy && !isSignalStale && anim.brakeBlend > 0.35 && liveBrake.brakeIntensity > 0.22) {
      anim.sprayAcc += dt * (10 + liveBrake.brakeIntensity * 22);
      while (anim.sprayAcc >= 1) {
        anim.sprayAcc -= 1;
        let slot: SprayParticle | undefined;
        for (let k = 0; k < anim.particles.length; k++) {
          if (!anim.particles[k].active) {
            slot = anim.particles[k];
            break;
          }
        }
        if (slot) {
          slot.active = true;
          slot.x = surferX - 6;
          slot.y = anim.surferY + (Math.random() - 0.5) * 4;
          slot.vx = -38 - Math.random() * 44;
          slot.vy = -16 - Math.random() * 32;
          slot.life = 0;
          slot.maxLife = 0.45 + Math.random() * 0.35;
          slot.size = 1.6 + Math.random() * 2.1;
          slot.hue = combo >= 3 && Math.random() < 0.35 ? 'amber' : 'teal';
        }
      }
    }

    for (let i = 0; i < anim.particles.length; i++) {
      const pt = anim.particles[i];
      if (!pt.active) continue;
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        pt.active = false;
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 46 * dt;
      const alpha = (1 - pt.life / pt.maxLife) * (dark ? 0.78 : 0.72);
      ctx.fillStyle =
        pt.hue === 'amber'
          ? dark
            ? `rgba(251,191,36,${alpha.toFixed(2)})`
            : `rgba(180,83,9,${alpha.toFixed(2)})`
          : dark
            ? `rgba(94,234,212,${alpha.toFixed(2)})`
            : `rgba(13,148,136,${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (1 - (pt.life / pt.maxLife) * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw sleek wave glider craft right on the live head of the swell
    ctx.save();
    ctx.translate(surferX, anim.surferY);
    ctx.rotate(anim.surferPitch);

    if (anim.brakeBlend > 0.08 && !signalNoisy && !isSignalStale) {
      const haloAlpha = (0.32 + anim.zoneFlashAlpha * 0.24) * anim.brakeBlend;
      const haloRadius = 20 + anim.zoneFlashAlpha * 6;
      const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, haloRadius);
      halo.addColorStop(
        0,
        combo >= 3 || anim.zoneFlashAlpha > 0.65
          ? dark
            ? `rgba(251,191,36,${haloAlpha.toFixed(2)})`
            : `rgba(217,119,6,${haloAlpha.toFixed(2)})`
          : dark
            ? `rgba(45,212,191,${haloAlpha.toFixed(2)})`
            : `rgba(13,148,136,${haloAlpha.toFixed(2)})`
      );
      halo.addColorStop(1, 'rgba(45,212,191,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, haloRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp outer lock ring when actively braking inside the glowing BRAKE ZONE
    if (anim.zoneFlashAlpha > 0.2) {
      ctx.beginPath();
      ctx.arc(0, 0, 14.5, 0, Math.PI * 2);
      ctx.strokeStyle = dark
        ? `rgba(94,234,212,${(anim.zoneFlashAlpha * 0.68).toFixed(2)})`
        : `rgba(15,118,110,${(anim.zoneFlashAlpha * 0.72).toFixed(2)})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.quadraticCurveTo(3, -5.5, -10, -3.5);
    ctx.lineTo(-7.5, 0);
    ctx.lineTo(-10, 3.5);
    ctx.quadraticCurveTo(3, 5.5, 12, 0);
    ctx.closePath();
    ctx.fillStyle = dark
      ? lerpHexColor([224, 242, 254], [94, 234, 212], anim.brakeBlend)
      : lerpHexColor([2, 132, 199], [15, 118, 110], anim.brakeBlend);
    ctx.fill();
    ctx.strokeStyle = dark ? '#070b14' : '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(1.5, 0, 2.3, 0, Math.PI * 2);
    ctx.fillStyle = combo >= 3 ? (dark ? '#f59e0b' : '#fef3c7') : dark ? '#0f172a' : '#f8fafc';
    ctx.fill();
    ctx.restore();
  }

  // ---- 4. Floating Catch Callouts ----
  const nowMs = performance.now();
  for (let i = 0; i < callouts.length; i++) {
    const c = callouts[i];
    const age = nowMs - c.createdAt;
    if (age < 0 || age > c.durationMs) continue;
    const prog = age / c.durationMs;
    const alpha = prog < 0.15 ? prog / 0.15 : 1 - (prog - 0.15) / 0.85;
    const yOff = prog * 34;
    const baseCy = Number.isFinite(anim.surferY) ? Math.max(padT + 24, anim.surferY - 18) : height * 0.45;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.font = '600 12px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = c.color;
    ctx.fillText(c.text, Math.min(width - padR - 50, surferX - 8), baseCy - yOff);
    ctx.restore();
  }

  // ---- 4b. Clean 3-2-1 Drill Lead-In Countdown Overlay ----
  if (gameMode === 'COUNTDOWN' && countdownSec > 0) {
    ctx.save();
    ctx.fillStyle = dark ? 'rgba(7,11,20,0.55)' : 'rgba(248,250,252,0.72)';
    ctx.fillRect(padL, padT, plotW, plotH);
    ctx.textAlign = 'center';
    ctx.fillStyle = dark ? '#5eead4' : '#0f766e';
    ctx.font = '700 40px ui-monospace, monospace';
    ctx.fillText(`${countdownSec}`, padL + plotW * 0.5, padT + plotH * 0.46);
    ctx.fillStyle = dark ? '#cbd5e1' : '#334155';
    ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(
      width < 430
        ? 'Gentle inhale on Go, slow exhale in glow'
        : 'Get ready - gentle inhale on Go, then exhale through the glowing zone',
      padL + plotW * 0.5,
      padT + plotH * 0.46 + 26
    );
    ctx.textAlign = 'left';
    ctx.restore();
  }

  // Release horizontal plot clip before drawing outer axis ticks & corner HUD
  ctx.restore();

  // ---- 5. Crisp Y-axis BPM ticks & Non-Overlapping Corner HUD ----
  ctx.font = '10px ui-monospace, monospace';
  ctx.fillStyle = dark ? '#94a3b8' : '#475569';
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(maxV)}`, padL - 6, padT + 8);
  ctx.fillText(`${Math.round(minV)}`, padL - 6, baseY);

  const narrow = width < 440;
  const pacerIsExhale = hasLinkedPacer && linkedPacer.isExhale;
  const displayHr = Number.isFinite(anim.headHr) ? anim.headHr : liveBrake.currentHr;
  const cueText = signalNoisy
    ? narrow
      ? 'SQI Gated'
      : 'SQI Gated · Signal noise'
    : isSignalStale
      ? narrow
        ? 'Feed Paused'
        : 'Feed Paused · Awaiting beats'
      : gameMode === 'COUNTDOWN'
        ? `Syncing Pacer · ${countdownSec}`
        : isLockedInZone
          ? `Zone Lock · ${Math.round(displayHr)} bpm`
          : effectiveBraking
            ? isIntuitive
              ? `Calming Brake · ${Math.round(displayHr)} bpm`
              : `Brake Engaged · ${Math.round(displayHr)} bpm`
            : hasLinkedPacer
              ? pacerIsExhale
                ? narrow
                  ? 'Exhale Slowly'
                  : 'Exhale Slowly · Carve Down'
                : narrow
                  ? 'Inhale Gently'
                  : 'Inhale Gently · Ride Crest'
              : `${Math.round(displayHr)} bpm · Free Observe`;

  ctx.textAlign = 'left';
  ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif';
  ctx.fillStyle = signalNoisy || isSignalStale
    ? dark ? '#fbbf24' : '#b45309'
    : isLockedInZone
      ? dark ? '#fbbf24' : '#b45309'
      : effectiveBraking
        ? dark ? '#5eead4' : '#0f766e'
        : dark ? '#cbd5e1' : '#334155';
  ctx.fillText(cueText, padL, 21);

  ctx.textAlign = 'right';
  ctx.font = '600 11px ui-monospace, monospace';
  if (gameMode === 'PLAYING') {
    const mins = Math.floor(remainingSec / 60);
    const secs = String(remainingSec % 60).padStart(2, '0');
    const comboStr = combo > 1 ? ` · x${combo}` : '';
    const streakStr = !narrow && streak > 0 ? ` · ${streak} streak` : '';
    ctx.fillStyle = combo >= 3 ? (dark ? '#fbbf24' : '#b45309') : dark ? '#e2e8f0' : '#0f172a';
    ctx.fillText(`${score} pts${comboStr}${streakStr} | ${mins}:${secs}`, width - padR, 21);
  } else if (gameMode === 'COUNTDOWN') {
    ctx.fillStyle = dark ? '#5eead4' : '#0f766e';
    ctx.fillText(narrow ? `Start in ${countdownSec}` : `${drill.label} · Start in ${countdownSec}`, width - padR, 21);
  } else if (hasLinkedPacer) {
    ctx.fillStyle = dark ? '#5eead4' : '#0f766e';
    const bestText = !narrow && bestScore > 0 ? `Best ${bestScore} · ` : '';
    ctx.fillText(`${bestText}Pacer ${effectiveCadenceBpm.toFixed(1)}/m`, width - padR, 21);
  } else {
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    const bestText = !narrow && bestScore > 0 ? `Best ${bestScore} pts · ` : '';
    ctx.fillText(`${bestText}Target ${targetCadenceBpm.toFixed(1)}/m`, width - padR, 21);
  }

  ctx.font = '10px ui-monospace, monospace';
  ctx.fillStyle = dark ? '#94a3b8' : '#475569';
  ctx.textAlign = 'left';
  ctx.fillText('<- past wave', padL, height - 8);
  ctx.textAlign = 'right';
  ctx.fillText(
    hasLinkedPacer
      ? isIntuitive
        ? 'linked pacer exhale zones ->'
        : 'unified pacer brake zones ->'
      : gameMode === 'PLAYING'
        ? 'unguided surf'
        : 'link Breath Pacer for brake zones',
    width - padR,
    height - 8
  );
  ctx.textAlign = 'left';
}
