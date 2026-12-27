import { HarmonicChannel, KickConfig, LATTICE_CHANNELS } from './planetaryTypes';
import { PlanetaryAudioEngine } from './planetaryAudioEngine';
import {
  LOCK_ENTER,
  LOCK_EXIT,
  MAX_LOCK_HARMONIC,
  TUNER_ECTOPIC_REL_TOL,
  TUNER_MAX_RR_MS,
  TUNER_MIN_RR_MS,
  TUNER_MIN_VALID_BPM,
  TUNER_SIGNAL_STALE_MS,
  TUNER_WARMUP_BEATS,
  evaluateHarmonicLockStep,
  findNearestLock as findNearestLockPure,
  lockDeviation as lockDeviationHz,
  type NearestLockHint
} from '../../../services/tunerDsp';
import { averagedHeartRate } from '../../../services/strapHeartRate';

/** Beats the tempo is averaged from: enough that where the average starts no longer shows. */
const TEMPO_BEATS = 60;

export { LOCK_ENTER, LOCK_EXIT, MAX_LOCK_HARMONIC };
export type { NearestLockHint };

/** Live inputs the conductor reads on every tick (kept in a ref by the React module). */
export interface ConductorInput {
  externalBpm: number;
  rrIntervals?: number[];
  isSimulatingBpm: boolean;
  localBpm: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  sqiGated?: boolean;
  volumes: Record<string, number>;
  mutes: Record<string, boolean>;
  stackMutes: Record<string, boolean>;
  attackTime: number;
  releaseTime: number;
  coherence: number;
  isApertureActive: boolean;
  kickConfig: KickConfig;
  audioEnabled: boolean;
  droneMuted: boolean;
  kickMuted: boolean;
  /** Level of the Earth notes, 0 to 1, from the measured size of the field's strongest ripple. */
  earthLevel?: number;
}

/** Slow (~1 Hz or immediate state transition) summary pushed to React so text never flickers. */
export interface ConductorSummary {
  hasSignal: boolean;
  smoothBpm: number;
  rrDriven: boolean;
  validRrCount: number;
  lastSignalWallMs: number;
  isStale: boolean;
}

const TICK_MS = 50;
const LOOKAHEAD_VISIBLE_SEC = 0.15;
const LOOKAHEAD_HIDDEN_SEC = 1.6;
const RR_FRESH_SEC = 5;

const nowSec = () => performance.now() / 1000;

export const lockDeviation = (ch: HarmonicChannel, exciterHz: number): number =>
  lockDeviationHz(ch.freq, exciterHz, MAX_LOCK_HARMONIC);

/**
 * Beat + lock clock for the Planetary & Schumann Harmonic Tuner.
 * - Runs on a controlled timer only while powered and visible (`!isHidden && isPowered`).
 * - Clears all internal RR/beat/lock caches cleanly when `rrIntervals` resets to `[]`.
 * - Respects warmup (`TUNER_WARMUP_BEATS`), staleness, and SQI gating.
 * - Schedules kicks ahead on the AudioContext clock (Chris Wilson look-ahead pattern).
 */
export class PlanetaryConductor {
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;
  private lastSummaryAt = 0;

  private smoothBpm = 0;
  private rrQueue: number[] = [];
  private recentRr: number[] = [];
  private tempoRr: number[] = [];
  private validRrCount = 0;
  private lastRrArray: number[] | undefined;
  private lastRrTail: number | undefined;
  private lastRrLen = 0;
  private lastRrAt = -Infinity;
  private lastSignalWallMs = 0;
  private rrEverObserved = false;

  private nextBeatAt: number | null = null;
  private beatTimes: number[] = [];
  private currentInterval = 1;

  private winnerId: string | null = null;
  private lockedAt = 0;
  private missSince: number | null = null;

  private gateSignature = '';
  private lastAperture = { coherence: -1, active: true, audio: false };
  private lastHasSignal = false;
  private lastManual = false;

  constructor(
    private readonly engine: PlanetaryAudioEngine,
    private readonly getInput: () => ConductorInput,
    private readonly onWinnerChange: (id: string | null) => void,
    private readonly onSummary: (s: ConductorSummary) => void
  ) {}

  start(): void {
    if (this.timer) return;
    this.lastTick = nowSec();
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Clears all buffered RR, beat timing, lock state, and cached audio gates. */
  reset(): void {
    const prevWinner = this.winnerId;
    this.smoothBpm = 0;
    this.rrQueue = [];
    this.recentRr = [];
    this.tempoRr = [];
    this.validRrCount = 0;
    this.lastRrArray = undefined;
    this.lastRrTail = undefined;
    this.lastRrLen = 0;
    this.lastRrAt = -Infinity;
    this.lastSignalWallMs = 0;
    this.rrEverObserved = false;
    this.nextBeatAt = null;
    this.beatTimes = [];
    this.currentInterval = 1;
    this.winnerId = null;
    this.lockedAt = 0;
    this.missSince = null;
    this.lastHasSignal = false;
    this.invalidateAudio();
    if (prevWinner !== null) {
      this.onWinnerChange(null);
    }
    this.onSummary({
      hasSignal: false,
      smoothBpm: 0,
      rrDriven: false,
      validRrCount: 0,
      lastSignalWallMs: 0,
      isStale: false
    });
  }

  /** Force voice gates and aperture to be re-sent (e.g. right after audio starts). */
  invalidateAudio(): void {
    this.gateSignature = '';
    this.lastAperture = { coherence: -1, active: true, audio: false };
  }

  get winner(): string | null {
    return this.winnerId;
  }

  get bpm(): number {
    return this.smoothBpm;
  }

  get cleanRrCount(): number {
    return this.validRrCount;
  }

  /** 0 -> 1 progress through the current beat, for gentle visuals. Returns -1 with no signal. */
  beatPhase(at = nowSec()): number {
    if (this.nextBeatAt === null) return -1;
    let last = -Infinity;
    for (const t of this.beatTimes) if (t <= at && t > last) last = t;
    if (!Number.isFinite(last)) return -1;
    return Math.max(0, Math.min(1, (at - last) / Math.max(0.25, this.currentInterval)));
  }

  private clearRrState(): void {
    this.recentRr = [];
    this.tempoRr = [];
    this.rrQueue = [];
    this.validRrCount = 0;
    this.lastRrAt = -Infinity;
    this.lastRrTail = undefined;
    this.lastRrLen = 0;
    this.lastSignalWallMs = 0;
    this.rrEverObserved = false;
  }

  private ingestRr(rr: number[] | undefined, t: number, nowWallMs: number): boolean {
    if (!rr || rr.length === 0) {
      const hadData = this.recentRr.length > 0 || this.validRrCount > 0 || this.lastRrLen > 0;
      this.lastRrArray = rr;
      if (hadData) {
        this.clearRrState();
        return true; // signal buffer reset
      }
      return false;
    }

    const tail = rr[rr.length - 1];
    if (rr === this.lastRrArray && rr.length === this.lastRrLen && tail === this.lastRrTail) {
      return false;
    }

    const prevLen = this.lastRrLen;
    const prevTail = this.lastRrTail;
    const prevRef = this.lastRrArray;
    this.lastRrArray = rr;
    this.lastRrLen = rr.length;
    this.lastRrTail = tail;

    // Buffer shrunk significantly (e.g., sensor reconnect or simulator switch): re-seed cleanly
    if (rr.length < prevLen) {
      this.recentRr = [];
    this.tempoRr = [];
      this.rrQueue = [];
      this.validRrCount = 0;
      const seedSlice = rr.slice(-TEMPO_BEATS);
      this.consumeFreshRr(seedSlice, t, nowWallMs);
      return true;
    }

    let fresh: number[];
    if (!prevRef || prevLen === 0) {
      // Take over the beats that came before this screen was opened
      fresh = rr.slice(-TEMPO_BEATS);
    } else if (rr.length > prevLen) {
      fresh = rr.slice(prevLen);
    } else if (tail !== prevTail) {
      // Rolling capped array shifted by 1+ beat
      fresh = [tail];
    } else {
      fresh = [];
    }

    if (fresh.length > 0) {
      this.consumeFreshRr(fresh, t, nowWallMs);
    }
    return false;
  }

  private consumeFreshRr(fresh: number[], t: number, nowWallMs: number): void {
    for (const ms of fresh) {
      if (!Number.isFinite(ms) || ms < TUNER_MIN_RR_MS || ms > TUNER_MAX_RR_MS) continue;
      this.recentRr.push(ms);
      if (this.recentRr.length > 5) this.recentRr.shift();
      const sorted = [...this.recentRr].sort((a, b) => a - b);
      const med = sorted[Math.floor(sorted.length / 2)];
      if (this.recentRr.length < 3 || Math.abs(ms - med) / med <= TUNER_ECTOPIC_REL_TOL) {
        this.validRrCount += 1;
        this.tempoRr.push(ms);
        if (this.tempoRr.length > TEMPO_BEATS) this.tempoRr.shift();
        this.rrQueue.push(ms / 1000);
        if (this.rrQueue.length > 4) this.rrQueue.shift();
      }
      this.lastRrAt = t;
      this.lastSignalWallMs = nowWallMs;
      this.rrEverObserved = true;
    }
  }

  private tick(): void {
    const t = nowSec();
    const nowWallMs = Date.now();
    const dt = Math.min(1, Math.max(0, t - this.lastTick));
    this.lastTick = t;
    const input = this.getInput();

    const bufferCleared = this.ingestRr(input.rrIntervals, t, nowWallMs);

    const disconnectedLive =
      !input.isSimulatingBpm && !input.isSimulating && input.isConnected === false;
    if (disconnectedLive && (this.smoothBpm > 0 || this.validRrCount > 0)) {
      this.clearRrState();
      this.smoothBpm = 0;
    }

    const rrDriven =
      !input.isSimulatingBpm &&
      !disconnectedLive &&
      t - this.lastRrAt < RR_FRESH_SEC &&
      this.recentRr.length >= 2;

    // Update freshness for non-RR HRM feeds when connected or unverified live BPM > 25
    if (
      !input.isSimulatingBpm &&
      !disconnectedLive &&
      !this.rrEverObserved &&
      input.externalBpm > TUNER_MIN_VALID_BPM
    ) {
      this.lastSignalWallMs = nowWallMs;
    }

    const isStale =
      !input.isSimulatingBpm &&
      !disconnectedLive &&
      this.lastSignalWallMs > 0 &&
      nowWallMs - this.lastSignalWallMs > TUNER_SIGNAL_STALE_MS;

    // --- Smoothed tempo ---
    const target = input.isSimulatingBpm
      ? input.localBpm
      : disconnectedLive || isStale
        ? 0
        : rrDriven
          ? averagedHeartRate(this.tempoRr) ?? 0
          : input.externalBpm || 0;

    if (target <= TUNER_MIN_VALID_BPM) {
      this.smoothBpm = 0;
    } else if (this.smoothBpm <= TUNER_MIN_VALID_BPM) {
      this.smoothBpm = target;
    } else {
      // The beats are averaged like the rate a strap reports, which is the one in the header. Followed
      // one by one they swing with every breath and slid the lattice in and out of lock.
      const tau = input.isSimulatingBpm ? 0.35 : 2.5;
      this.smoothBpm += (target - this.smoothBpm) * (1 - Math.exp(-dt / tau));
    }

    const hasSignal = this.smoothBpm > TUNER_MIN_VALID_BPM && !isStale && !disconnectedLive;
    const sqiGated = !input.isSimulatingBpm && Boolean(input.sqiGated);
    const warmedUp = input.isSimulatingBpm || !rrDriven || this.validRrCount >= TUNER_WARMUP_BEATS;
    const canLock = hasSignal && warmedUp && !sqiGated;
    const audioLive = input.audioEnabled && this.engine.isRunning;

    // --- Beat scheduling ---
    if (!hasSignal || sqiGated) {
      this.nextBeatAt = null;
      this.beatTimes = [];
      this.rrQueue = [];
    } else {
      if (this.nextBeatAt === null || this.nextBeatAt < t - 1) this.nextBeatAt = t + 0.05;
      const horizon =
        t + (typeof document !== 'undefined' && document.hidden ? LOOKAHEAD_HIDDEN_SEC : LOOKAHEAD_VISIBLE_SEC);
      while (this.nextBeatAt < horizon) {
        const at = this.nextBeatAt;
        if (audioLive && !input.kickMuted) {
          const ctxWhen = this.engine.currentTime + Math.max(0, at - t);
          this.engine.triggerKick(
            input.kickConfig,
            input.volumes['HEART_KICK'] ?? 0.8,
            !!input.stackMutes['HEART'] || !!input.mutes['HEART_KICK'],
            ctxWhen
          );
        }
        this.beatTimes.push(at);
        if (this.beatTimes.length > 4) this.beatTimes.shift();
        const fromRr = rrDriven ? this.rrQueue.shift() : undefined;
        this.currentInterval = fromRr ?? 60 / this.smoothBpm;
        this.nextBeatAt = at + this.currentInterval;
      }
    }

    // --- Harmonic lock with hysteresis (delegated to pure tunerDsp) ---
    const exciterHz = hasSignal ? this.smoothBpm / 60 : 0;
    const lockRes = evaluateHarmonicLockStep({
      exciterHz,
      hasSignal,
      canLock,
      channels: LATTICE_CHANNELS,
      mutes: input.mutes,
      stackMutes: input.stackMutes,
      prevWinnerId: this.winnerId,
      lockedAtSec: this.lockedAt,
      missSinceSec: this.missSince,
      nowSec: t
    });

    this.lockedAt = lockRes.lockedAtSec;
    this.missSince = lockRes.missSinceSec;
    if (lockRes.changed) {
      this.winnerId = lockRes.winnerId;
      this.onWinnerChange(lockRes.winnerId);
    }

    // --- Audio parameter updates (only on change; silence cleanly during SQI gate / stale) ---
    if (audioLive) {
      const effectiveWinner = !canLock || input.droneMuted ? null : this.winnerId;
      const isEarth = LATTICE_CHANNELS.find(c => c.id === effectiveWinner)?.type === 'EARTH';
      const gateVol = effectiveWinner
        ? (input.volumes[effectiveWinner] ?? 0.5) * (isEarth ? input.earthLevel ?? 1 : 1)
        : 0;
      const sig = `${effectiveWinner}|${gateVol}|${input.attackTime}|${input.releaseTime}`;
      if (sig !== this.gateSignature) {
        this.gateSignature = sig;
        if (!canLock) {
          this.engine.silenceAllVoices();
        } else {
          const volumes = effectiveWinner ? { ...input.volumes, [effectiveWinner]: gateVol } : input.volumes;
          this.engine.updateVoiceGates(effectiveWinner, volumes, input.attackTime, input.releaseTime);
        }
      }
      const a = this.lastAperture;
      if (!a.audio || a.active !== input.isApertureActive || Math.abs(a.coherence - input.coherence) >= 1) {
        this.lastAperture = { coherence: input.coherence, active: input.isApertureActive, audio: true };
        this.engine.updateAperture(input.coherence, input.isApertureActive);
      }
    } else if (this.gateSignature) {
      this.invalidateAudio();
    }

    // Emit summary at 1 Hz or immediately on discrete mode/signal transitions
    const transitionOccurred =
      bufferCleared ||
      hasSignal !== this.lastHasSignal ||
      input.isSimulatingBpm !== this.lastManual ||
      lockRes.changed;
    this.lastHasSignal = hasSignal;
    this.lastManual = input.isSimulatingBpm;

    if (transitionOccurred || t - this.lastSummaryAt >= 1) {
      this.lastSummaryAt = t;
      this.onSummary({
        hasSignal,
        smoothBpm: Math.round(this.smoothBpm * 10) / 10,
        rrDriven,
        validRrCount: this.validRrCount,
        lastSignalWallMs: this.lastSignalWallMs,
        isStale
      });
    }
  }
}

/** Closest BPM (40-100) at which any audible mode would lock. Pure; used for coaching text. */
export const findNearestLock = (
  bpm: number,
  mutes: Record<string, boolean>,
  stackMutes: Record<string, boolean>
): NearestLockHint<HarmonicChannel> | null =>
  findNearestLockPure(bpm, LATTICE_CHANNELS, mutes, stackMutes);
