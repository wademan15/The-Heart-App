/**
 * Beat-to-beat intervals from a fingertip on the camera.
 *
 * Every pulse is timed at its steepest upstroke, on the camera's own frame clock. The slope is a
 * local quadratic fit over the real sample times, so frame jitter and dropped frames need no
 * resampling. Red and green run side by side because a lit fingertip often saturates red.
 * Beats that fail a check are dropped, never replaced: the next good beat then carries the true
 * long interval.
 */
import type { OpticalClock, OpticalFrame } from './opticalGate.ts';

export interface CameraBeat {
  /** Time of the steepest upstroke (epoch ms, frame clock). */
  tMs: number;
  /** Interval from the previous accepted beat. Null when timing has just (re)started. */
  rrMs: number | null;
}

export type CameraPulsePhase = 'cover_lens' | 'searching' | 'reading';

export interface CameraPulseState {
  phase: CameraPulsePhase;
  channel: 'red' | 'green';
  clock: OpticalClock;
  fps: number;
  /** Share of pulses accepted over the last 10 s, scaled by how alike the pulses are, 0..1. */
  quality: number;
  /** Share of pulses accepted over the last minute, 0..1. */
  acceptedShare60s: number;
}

export const CAMERA_RR_MIN_MS = 300;
export const CAMERA_RR_MAX_MS = 3000;

const STEP_MS = 10;
const HALF_WINDOW_MS = 150;
const SIGMA_MS = 60;
/** How far the slope must be known past a peak before that peak is judged. */
const LOOKAHEAD_MS = 200;
const RIVAL_WINDOW_MS = 280;
const RIVAL_SHARE = 0.7;
/** Two maxima closer than this are one upstroke with a ripple on top. */
const SAME_UPSTROKE_MS = 90;
const FRAME_GAP_MS = 250;
const DISTURBED_HOLD_MS = 500;
const KEEP_MS = 4000;
const RECENT_PULSES = 8;
const SHAPE_HALF_MS = 200;
const SHAPE_MATCH = 0.75;
/** With no usable pulse for this long, the size and shape of a normal pulse are learned again. */
const RELEARN_MS = 3500;
const PULSE_SHARE = 0.6;

const median = (xs: readonly number[]): number => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** 70th percentile: stays on the main pulses even while smaller bumps are mixed in. */
const upper = (xs: readonly number[]): number =>
  xs.length ? [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) * 0.7)] : 0;

/** A fingertip over the lens turns the whole patch red. White walls and faces stay well below this. */
export function isFingerOnLens(f: Pick<OpticalFrame, 'avgRed' | 'redness'>): boolean {
  return f.redness >= 0.5 && f.avgRed >= 20;
}

/** Mean-free, unit-length copy, so a dot product of two shapes is their correlation. */
function normalized(xs: readonly number[]): number[] {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const c = xs.map(x => x - mean);
  const len = Math.sqrt(c.reduce((a, b) => a + b * b, 0)) || 1;
  return c.map(x => x / len);
}

/** Slope at time t from a Gaussian-weighted quadratic fit over irregular samples. */
function slopeAt(ts: readonly number[], vs: readonly number[], from: number, t: number): number | null {
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, b0 = 0, b1 = 0, b2 = 0, n = 0;
  const ref = vs[vs.length - 1];
  for (let i = from; i < ts.length; i++) {
    const x = (ts[i] - t) / SIGMA_MS;
    if (x < -HALF_WINDOW_MS / SIGMA_MS) continue;
    if (x > HALF_WINDOW_MS / SIGMA_MS) break;
    const u = (x * SIGMA_MS) / HALF_WINDOW_MS;
    const taper = 1 - u * u; // fades to zero at the edge, so a sample entering the window makes no step
    const w = Math.exp(-0.5 * x * x) * taper * taper;
    const y = vs[i] - ref;
    const x2 = x * x;
    s0 += w; s1 += w * x; s2 += w * x2; s3 += w * x2 * x; s4 += w * x2 * x2;
    b0 += w * y; b1 += w * x * y; b2 += w * x2 * y;
    n++;
  }
  if (n < 5) return null;
  const det = s0 * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s3 * s2) + s2 * (s1 * s3 - s2 * s2);
  if (Math.abs(det) < 1e-9) return null;
  const num = s0 * (b1 * s4 - s3 * b2) - b0 * (s1 * s4 - s3 * s2) + s2 * (s1 * b2 - b1 * s2);
  return num / det / SIGMA_MS;
}

/** Pulse timing on one colour channel. `value` must rise with blood volume. */
export class ChannelPulseDetector {
  private ts: number[] = [];
  private vs: number[] = [];
  private gridT: number[] = [];
  private gridS: number[] = [];
  private nextGridT = 0;
  private judgedUpTo = 0;
  private heights: number[] = [];
  private shapes: number[][] = [];
  private matches: number[] = [];
  private lastGoodMs = 0;
  private outcomes: { t: number; ok: boolean }[] = [];
  private lastBeatMs: number | null = null;
  private disturbedUntil = 0;

  /** Forget the waveform but keep the pulse history and the last beat: used for a short frame gap. */
  private restartWaveform(): void {
    this.ts = [];
    this.vs = [];
    this.gridT = [];
    this.gridS = [];
    this.nextGridT = 0;
  }

  reset(): void {
    this.restartWaveform();
    this.judgedUpTo = 0;
    this.forgetPulse();
    this.outcomes = [];
    this.lastBeatMs = null;
    this.disturbedUntil = 0;
  }

  private forgetPulse(): void {
    this.heights = [];
    this.shapes = [];
    this.matches = [];
    this.lastGoodMs = 0;
  }

  /** How alike successive pulses are, 0..1. Noise has peaks but no repeating shape. */
  steadiness(): number {
    return this.matches.length >= 3 ? Math.max(0, median(this.matches)) : 0;
  }

  /** The next accepted beat starts a new timing chain. */
  breakChain(): void {
    this.lastBeatMs = null;
  }

  share(nowMs: number, windowMs: number): number {
    const recent = this.outcomes.filter(o => o.t >= nowMs - windowMs);
    return recent.length ? recent.filter(o => o.ok).length / recent.length : 0;
  }

  acceptedCount(nowMs: number, windowMs: number): number {
    return this.outcomes.filter(o => o.ok && o.t >= nowMs - windowMs).length;
  }

  push(tMs: number, value: number): CameraBeat[] {
    const last = this.ts.length ? this.ts[this.ts.length - 1] : null;
    if (last !== null && tMs <= last) return [];
    if (last !== null && tMs - last > FRAME_GAP_MS) this.restartWaveform();
    this.ts.push(tMs);
    this.vs.push(value);
    if (this.nextGridT === 0) this.nextGridT = tMs + HALF_WINDOW_MS;

    let from = 0;
    while (from < this.ts.length && this.ts[from] < this.nextGridT - HALF_WINDOW_MS) from++;
    for (; this.nextGridT + HALF_WINDOW_MS <= tMs; this.nextGridT += STEP_MS) {
      const s = slopeAt(this.ts, this.vs, from, this.nextGridT);
      this.gridT.push(this.nextGridT);
      this.gridS.push(s ?? 0);
    }

    const beats = this.judgePeaks();

    const cutoff = tMs - KEEP_MS;
    if (this.ts[0] < cutoff - 1000) {
      const k = this.ts.findIndex(t => t >= cutoff);
      this.ts.splice(0, k);
      this.vs.splice(0, k);
    }
    if (this.gridT.length && this.gridT[0] < cutoff - 1000) {
      const k = this.gridT.findIndex(t => t >= cutoff);
      this.gridT.splice(0, k);
      this.gridS.splice(0, k);
    }
    while (this.outcomes.length && this.outcomes[0].t < tMs - 60_000) this.outcomes.shift();
    return beats;
  }

  private tallestSince(tMs: number): number {
    let top = 0;
    for (let i = this.gridT.length - 1; i >= 0 && this.gridT[i] >= tMs; i--) top = Math.max(top, this.gridS[i]);
    return top;
  }

  private judgePeaks(): CameraBeat[] {
    const { gridT: T, gridS: S } = this;
    const beats: CameraBeat[] = [];
    const reach = Math.round(LOOKAHEAD_MS / STEP_MS);
    const rivalReach = Math.round(RIVAL_WINDOW_MS / STEP_MS);
    let start = S.length - 1;
    while (start > 0 && T[start - 1] > this.judgedUpTo) start--;
    for (let i = Math.max(1, start); i + reach < S.length; i++) {
      this.judgedUpTo = T[i];
      const h = S[i];
      if (this.lastGoodMs > 0 && T[i] - this.lastGoodMs > RELEARN_MS) this.forgetPulse();
      if (!(h > 0 && h >= S[i - 1] && h > S[i + 1])) continue;

      const typical = upper(this.heights);
      const settled = this.heights.length >= 3;
      // The second bump inside each beat can climb half as steeply as the beat itself. Not a pulse.
      if (h < PULSE_SHARE * (settled ? typical : this.tallestSince(T[i] - 2000))) continue;

      let rival = 0;
      let tallerNear = false;
      for (let j = Math.max(1, i - rivalReach); j <= Math.min(S.length - 2, i + reach); j++) {
        if (j === i || !(S[j] >= S[j - 1] && S[j] > S[j + 1])) continue;
        if (S[j] > h) tallerNear = true;
        else if (Math.abs(j - i) * STEP_MS > SAME_UPSTROKE_MS && S[j] > rival) rival = S[j];
      }
      if (tallerNear) continue;

      const den = S[i - 1] - 2 * h + S[i + 1];
      const offset = den < 0 ? Math.max(-0.5, Math.min(0.5, (S[i - 1] - S[i + 1]) / (2 * den))) : 0;
      const tMs = T[i] + offset * STEP_MS;

      const tooTall = settled && h > typical * 2;
      if (tooTall) this.disturbedUntil = tMs + DISTURBED_HOLD_MS;

      const half = Math.round(SHAPE_HALF_MS / STEP_MS);
      const shape = i >= half && i + half < S.length ? normalized(S.slice(i - half, i + half + 1)) : null;
      let match = shape ? 1 : 0;
      if (shape && this.shapes.length >= 2) {
        const typicalShape = normalized(shape.map((_, k) => this.shapes.reduce((a, b) => a + b[k], 0)));
        match = shape.reduce((a, x, k) => a + x * typicalShape[k], 0);
        this.matches.push(match);
        if (this.matches.length > RECENT_PULSES) this.matches.shift();
      }
      if (shape && !tooTall) {
        this.shapes.push(shape);
        if (this.shapes.length > RECENT_PULSES) this.shapes.shift();
      }

      const ok =
        !tooTall &&
        match >= SHAPE_MATCH &&
        tMs >= this.disturbedUntil &&
        rival < h * RIVAL_SHARE &&
        (this.lastBeatMs === null || tMs - this.lastBeatMs >= CAMERA_RR_MIN_MS);

      // Capped, so one shove cannot stretch what counts as a normal pulse, while a real change
      // in pressure still adapts within a few beats.
      this.heights.push(settled ? Math.min(h, typical * 2.5) : h);
      if (this.heights.length > RECENT_PULSES) this.heights.shift();
      this.outcomes.push({ t: tMs, ok });
      if (this.lastGoodMs === 0 || ok) this.lastGoodMs = tMs;
      if (!ok) continue;

      const rr = this.lastBeatMs === null ? null : tMs - this.lastBeatMs;
      this.lastBeatMs = tMs;
      beats.push({ tMs, rrMs: rr !== null && rr <= CAMERA_RR_MAX_MS ? rr : null });
    }
    return beats;
  }
}

const FINGER_ON_FRAMES = 5;
const FINGER_OFF_FRAMES = 4;

export class CameraPulseDetector {
  private readonly red = new ChannelPulseDetector();
  private readonly green = new ChannelPulseDetector();
  private channel: 'red' | 'green' = 'red';
  private epoch: number | null = null;
  private clock: OpticalClock = 'frame';
  private fingerFrames = 0;
  private bareFrames = 0;
  private covered = false;
  private lastFrameMs = 0;
  private frameTimes: number[] = [];
  private lastBeatMs = 0;

  reset(): void {
    this.red.reset();
    this.green.reset();
    this.channel = 'red';
    this.covered = false;
    this.fingerFrames = this.bareFrames = 0;
    this.frameTimes = [];
    this.lastBeatMs = 0;
  }

  push(f: OpticalFrame): CameraBeat[] {
    if (this.epoch !== f.epoch) {
      this.reset();
      this.epoch = f.epoch;
    }
    this.clock = f.clock;
    this.lastFrameMs = f.frameMs;
    this.frameTimes.push(f.frameMs);
    if (this.frameTimes.length > 60) this.frameTimes.shift();

    if (isFingerOnLens(f)) {
      this.fingerFrames++;
      this.bareFrames = 0;
    } else {
      this.bareFrames++;
      this.fingerFrames = 0;
    }
    if (!this.covered && this.fingerFrames >= FINGER_ON_FRAMES) {
      this.covered = true;
      this.red.reset();
      this.green.reset();
    } else if (this.covered && this.bareFrames >= FINGER_OFF_FRAMES) {
      this.covered = false;
      this.red.reset();
      this.green.reset();
    }
    if (!this.covered) return [];

    // More blood absorbs more light, so darker means fuller: flip both channels.
    const beats = { red: this.red.push(f.frameMs, -f.avgRed), green: this.green.push(f.frameMs, -f.avgGreen) };

    const other = this.channel === 'red' ? 'green' : 'red';
    const score = (d: ChannelPulseDetector) => d.share(f.frameMs, 6000) * d.steadiness() * Math.min(1, d.acceptedCount(f.frameMs, 6000) / 4);
    if (score(this[other]) > score(this[this.channel]) + 0.25) {
      this.channel = other;
      this[other].breakChain(); // the two colours peak a few ms apart, so never time across a switch
      return [];
    }
    const out = beats[this.channel];
    if (out.length) this.lastBeatMs = out[out.length - 1].tMs;
    return out;
  }

  getState(): CameraPulseState {
    const d = this[this.channel];
    const n = this.frameTimes.length;
    const span = n > 1 ? this.frameTimes[n - 1] - this.frameTimes[0] : 0;
    const quality = this.covered ? d.share(this.lastFrameMs, 10_000) * d.steadiness() : 0;
    const reading = this.covered && quality >= 0.5 && this.lastFrameMs - this.lastBeatMs < 3000;
    return {
      phase: !this.covered ? 'cover_lens' : reading ? 'reading' : 'searching',
      channel: this.channel,
      clock: this.clock,
      fps: span > 0 ? ((n - 1) * 1000) / span : 0,
      quality,
      acceptedShare60s: this.covered ? d.share(this.lastFrameMs, 60_000) : 0
    };
  }
}
