import { HarmonicChannel, KickConfig, LATTICE_CHANNELS, LatticeType } from './planetaryTypes';
import { PlanetaryAudioEngine } from './planetaryAudioEngine';

/** Live inputs the conductor reads on every tick (kept in a ref by the React module). */
export interface ConductorInput {
  externalBpm: number;
  rrIntervals?: number[];
  isSimulatingBpm: boolean;
  localBpm: number;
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
}

/** Slow (≈1 Hz) summary pushed to React for readouts, so text never flickers. */
export interface ConductorSummary {
  hasSignal: boolean;
  smoothBpm: number;
  rrDriven: boolean;
}

// Lock hysteresis: enter tight, leave loose, and hold any chosen mode for a minimum time.
export const LOCK_ENTER = 0.045;
export const LOCK_EXIT = 0.075;
const LOCK_MIN_HOLD_SEC = 2.0;
const LOCK_RELEASE_GRACE_SEC = 0.6;

const TICK_MS = 50;
const LOOKAHEAD_VISIBLE_SEC = 0.15;
const LOOKAHEAD_HIDDEN_SEC = 1.6; // background tabs throttle timers to ~1 s
const RR_FRESH_SEC = 5;
const PRIORITY: LatticeType[] = ['EARTH', 'COSMIC', 'FLOW', 'INSIGHT'];

const nowSec = () => performance.now() / 1000;

export const lockDeviation = (ch: HarmonicChannel, exciterHz: number): number => {
  if (exciterHz <= 0) return 1;
  const ratio = ch.freq / exciterHz;
  return Math.abs(ratio - Math.round(ratio));
};

const isChannelAudible = (ch: HarmonicChannel, input: ConductorInput) =>
  !input.mutes[ch.id] && !input.stackMutes[ch.type];

/**
 * Beat + lock clock for the Planetary tuner. Runs on a timer instead of the canvas rAF loop,
 * so audio keeps time when the module is scrolled away, minimized or the tab is hidden.
 * Kicks are scheduled ahead on the AudioContext clock (Chris Wilson look-ahead pattern).
 */
export class PlanetaryConductor {
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;
  private lastSummaryAt = 0;

  private smoothBpm = 0;
  private rrQueue: number[] = [];
  private recentRr: number[] = [];
  private lastRrArray: number[] | undefined;
  private lastRrAt = -Infinity;

  private nextBeatAt: number | null = null;
  private beatTimes: number[] = [];
  private currentInterval = 1;

  private winnerId: string | null = null;
  private lockedAt = 0;
  private missSince: number | null = null;

  private gateSignature = '';
  private lastAperture = { coherence: -1, active: true, audio: false };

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

  /** Force voice gates and aperture to be re-sent (e.g. right after the audio engine starts). */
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

  /** 0 → 1 progress through the current beat, for gentle visuals. Returns -1 with no signal. */
  beatPhase(at = nowSec()): number {
    if (this.nextBeatAt === null) return -1;
    let last = -Infinity;
    for (const t of this.beatTimes) if (t <= at && t > last) last = t;
    if (!Number.isFinite(last)) return -1;
    return Math.max(0, Math.min(1, (at - last) / Math.max(0.25, this.currentInterval)));
  }

  private ingestRr(rr: number[] | undefined, t: number): void {
    if (!rr || rr === this.lastRrArray) return;
    const prev = this.lastRrArray;
    this.lastRrArray = rr;
    if (rr.length === 0) return;
    let fresh: number[];
    if (!prev) fresh = [rr[rr.length - 1]];
    else if (rr.length > prev.length) fresh = rr.slice(prev.length);
    else if (rr[rr.length - 1] !== prev[prev.length - 1]) fresh = [rr[rr.length - 1]];
    else fresh = [];

    for (const ms of fresh) {
      if (!Number.isFinite(ms) || ms < 300 || ms > 2000) continue;
      this.recentRr.push(ms);
      if (this.recentRr.length > 5) this.recentRr.shift();
      // Reject ectopic-looking jumps against the running median before replaying them.
      const med = [...this.recentRr].sort((a, b) => a - b)[Math.floor(this.recentRr.length / 2)];
      if (Math.abs(ms - med) / med <= 0.3) {
        this.rrQueue.push(ms / 1000);
        if (this.rrQueue.length > 4) this.rrQueue.shift(); // bound latency
      }
      this.lastRrAt = t;
    }
  }

  private rrMedianBpm(): number {
    if (this.recentRr.length === 0) return 0;
    const sorted = [...this.recentRr].sort((a, b) => a - b);
    return 60000 / sorted[Math.floor(sorted.length / 2)];
  }

  private tick(): void {
    const t = nowSec();
    const dt = Math.min(1, Math.max(0, t - this.lastTick));
    this.lastTick = t;
    const input = this.getInput();

    this.ingestRr(input.rrIntervals, t);
    const rrDriven = !input.isSimulatingBpm && t - this.lastRrAt < RR_FRESH_SEC && this.recentRr.length >= 2;

    // --- Smoothed tempo (no more jitter from instant BPM) ---
    const target = input.isSimulatingBpm ? input.localBpm : rrDriven ? this.rrMedianBpm() : input.externalBpm || 0;
    if (target <= 25) {
      this.smoothBpm = 0;
    } else if (this.smoothBpm <= 25) {
      this.smoothBpm = target;
    } else {
      const tau = input.isSimulatingBpm ? 0.35 : 2.5;
      this.smoothBpm += (target - this.smoothBpm) * (1 - Math.exp(-dt / tau));
    }
    const hasSignal = this.smoothBpm > 25;
    const audioLive = input.audioEnabled && this.engine.isRunning;

    // --- Beat scheduling ---
    if (!hasSignal) {
      this.nextBeatAt = null;
      this.beatTimes = [];
      this.rrQueue = [];
    } else {
      if (this.nextBeatAt === null || this.nextBeatAt < t - 1) this.nextBeatAt = t + 0.05;
      const horizon = t + (typeof document !== 'undefined' && document.hidden ? LOOKAHEAD_HIDDEN_SEC : LOOKAHEAD_VISIBLE_SEC);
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

    // --- Harmonic lock with hysteresis ---
    const exciterHz = hasSignal ? this.smoothBpm / 60 : 0;
    let winner = this.winnerId;
    if (!hasSignal) {
      winner = null;
    } else {
      const current = winner ? LATTICE_CHANNELS.find((c) => c.id === winner) : undefined;
      if (current && !isChannelAudible(current, input)) {
        winner = null;
      } else if (current) {
        if (lockDeviation(current, exciterHz) < LOCK_EXIT) {
          this.missSince = null;
        } else {
          if (this.missSince === null) this.missSince = t;
          if (t - this.lockedAt > LOCK_MIN_HOLD_SEC && t - this.missSince > LOCK_RELEASE_GRACE_SEC) winner = null;
        }
      }
      if (!winner) {
        let best: { ch: HarmonicChannel; d: number; p: number } | null = null;
        for (const ch of LATTICE_CHANNELS) {
          if (!isChannelAudible(ch, input)) continue;
          const d = lockDeviation(ch, exciterHz);
          if (d >= LOCK_ENTER) continue;
          const p = PRIORITY.indexOf(ch.type);
          if (!best || p < best.p || (p === best.p && d < best.d)) best = { ch, d, p };
        }
        winner = best ? best.ch.id : null;
      }
    }
    if (winner !== this.winnerId) {
      this.winnerId = winner;
      this.lockedAt = t;
      this.missSince = null;
      this.onWinnerChange(winner);
    }

    // --- Audio parameter updates (only on change; no automation spam) ---
    if (audioLive) {
      const gateVol = winner ? input.volumes[winner] ?? 0.5 : 0;
      const sig = `${winner}|${input.droneMuted}|${gateVol}|${input.attackTime}|${input.releaseTime}`;
      if (sig !== this.gateSignature) {
        this.gateSignature = sig;
        this.engine.updateVoiceGates(input.droneMuted ? null : winner, input.volumes, input.attackTime, input.releaseTime);
      }
      const a = this.lastAperture;
      if (!a.audio || a.active !== input.isApertureActive || Math.abs(a.coherence - input.coherence) >= 1) {
        this.lastAperture = { coherence: input.coherence, active: input.isApertureActive, audio: true };
        this.engine.updateAperture(input.coherence, input.isApertureActive);
      }
    } else if (this.gateSignature) {
      this.invalidateAudio();
    }

    if (t - this.lastSummaryAt >= 1) {
      this.lastSummaryAt = t;
      this.onSummary({ hasSignal, smoothBpm: Math.round(this.smoothBpm * 10) / 10, rrDriven });
    }
  }
}

export interface NearestLockHint {
  channel: HarmonicChannel;
  harmonic: number;
  targetBpm: number;
  deltaBpm: number;
}

/** Closest BPM (40–100) at which any audible mode would lock. Pure; used for coaching text. */
export const findNearestLock = (
  bpm: number,
  mutes: Record<string, boolean>,
  stackMutes: Record<string, boolean>
): NearestLockHint | null => {
  if (bpm <= 25) return null;
  let best: NearestLockHint | null = null;
  for (const ch of LATTICE_CHANNELS) {
    if (mutes[ch.id] || stackMutes[ch.type]) continue;
    const nMin = Math.ceil((ch.freq * 60) / 100);
    const nMax = Math.floor((ch.freq * 60) / 40);
    for (let n = Math.max(1, nMin); n <= nMax; n++) {
      const targetBpm = (ch.freq * 60) / n;
      const deltaBpm = targetBpm - bpm;
      if (!best || Math.abs(deltaBpm) < Math.abs(best.deltaBpm)) best = { channel: ch, harmonic: n, targetBpm, deltaBpm };
    }
  }
  return best;
};
