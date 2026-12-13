/**
 * Superfluid spectrum helpers.
 *
 * The pattern from SuperfluidSpectrumCanvas (Bentov module), pulled out so other
 * spectrum graphs can draw at 60 FPS and glide between analysis updates instead
 * of snapping:
 *  - every frequency bin follows its latest measured value through a critically
 *    damped spring (no overshoot, no invented peaks, it only moves toward data),
 *  - the Y ceiling breathes: it rises quickly so crests never clip and falls slowly,
 *  - curves are drawn as monotone cubic splines, which pass through every bin
 *    without overshooting between them.
 */

export interface SpectrumFluidOptions {
  /** Spring stiffness in rad/s. Higher follows faster. Default 6.2 (as Bentov). */
  omega?: number;
  /** Lowest value a bin may take (0 for power, undefined for dB). */
  floor?: number;
}

const MAX_SUBSTEP = 1 / 120;

export class SpectrumFluid {
  freqs: Float32Array = new Float32Array(0);
  values: Float32Array = new Float32Array(0);
  velocities: Float32Array = new Float32Array(0);
  omega: number;
  floor: number | undefined;
  ceiling = 0;
  private moving = false;

  constructor(opts: SpectrumFluidOptions = {}) {
    this.omega = opts.omega ?? 6.2;
    this.floor = opts.floor;
  }

  get ready(): boolean {
    return this.values.length >= 2;
  }

  /** True while any bin is still travelling toward its target. */
  get isMoving(): boolean {
    return this.moving;
  }

  reset(): void {
    this.freqs = new Float32Array(0);
    this.values = new Float32Array(0);
    this.velocities = new Float32Array(0);
    this.ceiling = 0;
    this.moving = false;
  }

  /** Jump straight to the target (used for frozen views and first data). */
  snap(freqs: ArrayLike<number>, target: ArrayLike<number>): void {
    const n = Math.min(freqs.length, target.length);
    this.freqs = new Float32Array(n);
    this.values = new Float32Array(n);
    this.velocities = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      this.freqs[i] = freqs[i];
      this.values[i] = this.clamp(target[i]);
    }
    this.moving = false;
  }

  /**
   * Advance every bin toward `target` by `dt` seconds. If the frequency grid
   * changed, the current curve is resampled onto the new grid first so the
   * shape carries over instead of jumping.
   */
  step(freqs: ArrayLike<number>, target: ArrayLike<number>, dt: number): void {
    const n = Math.min(freqs.length, target.length);
    if (n < 2) return;
    if (this.values.length < 2) {
      this.snap(freqs, target);
      return;
    }
    if (!this.sameGrid(freqs, n)) this.regrid(freqs, n);

    const w = this.omega;
    const k = w * w;
    const c = 2 * w;
    let remaining = Math.min(0.1, Math.max(0, Number.isFinite(dt) ? dt : 0));
    let moving = false;
    const scale = Math.max(1e-9, this.span());
    while (remaining > 1e-6) {
      const h = Math.min(MAX_SUBSTEP, remaining);
      remaining -= h;
      for (let i = 0; i < n; i++) {
        const t = target[i];
        const goal = Number.isFinite(t) ? this.clamp(t) : this.values[i];
        const v = this.velocities[i] + (k * (goal - this.values[i]) - c * this.velocities[i]) * h;
        let x = this.values[i] + v * h;
        let vv = v;
        if (this.floor !== undefined && x < this.floor) {
          x = this.floor;
          vv = 0;
        }
        this.values[i] = x;
        this.velocities[i] = vv;
      }
    }
    for (let i = 0; i < n; i++) {
      const t = target[i];
      const goal = Number.isFinite(t) ? this.clamp(t) : this.values[i];
      if (Math.abs(goal - this.values[i]) > scale * 1e-3 || Math.abs(this.velocities[i]) > scale * 1e-3) {
        moving = true;
        break;
      }
    }
    this.moving = moving;
  }

  /**
   * Breathing Y ceiling: rises fast (so crests never clip) and falls slowly.
   * Returns the ceiling to draw with.
   */
  stepCeiling(desired: number, dt: number, riseRate = 5.5, fallRate = 1.2): number {
    if (!(desired > 0)) return this.ceiling > 0 ? this.ceiling : 1;
    if (!(this.ceiling > 0)) {
      this.ceiling = desired;
      return desired;
    }
    const rate = desired > this.ceiling ? riseRate : fallRate;
    this.ceiling += (desired - this.ceiling) * (1 - Math.exp(-rate * Math.max(0, dt)));
    return this.ceiling;
  }

  /** Largest drawn value with fMin ≤ f ≤ fMax. */
  maxIn(fMin: number, fMax: number): number {
    let m = -Infinity;
    for (let i = 0; i < this.values.length; i++) {
      const f = this.freqs[i];
      if (f >= fMin && f <= fMax && this.values[i] > m) m = this.values[i];
    }
    return m;
  }

  /** Linear interpolation of the drawn curve at frequency f. */
  sampleAt(f: number): number {
    const n = this.values.length;
    if (n === 0) return 0;
    if (f <= this.freqs[0]) return this.values[0];
    if (f >= this.freqs[n - 1]) return this.values[n - 1];
    for (let i = 0; i < n - 1; i++) {
      if (this.freqs[i] <= f && this.freqs[i + 1] >= f) {
        const d = this.freqs[i + 1] - this.freqs[i];
        const t = d > 0 ? (f - this.freqs[i]) / d : 0;
        return this.values[i] + (this.values[i + 1] - this.values[i]) * t;
      }
    }
    return this.values[n - 1];
  }

  private clamp(v: number): number {
    return this.floor !== undefined && v < this.floor ? this.floor : v;
  }

  private span(): number {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < this.values.length; i++) {
      const v = this.values[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    return Math.max(Math.abs(hi), hi - lo, 1e-6);
  }

  private sameGrid(freqs: ArrayLike<number>, n: number): boolean {
    if (this.freqs.length !== n) return false;
    return Math.abs(this.freqs[0] - freqs[0]) < 1e-9 && Math.abs(this.freqs[n - 1] - freqs[n - 1]) < 1e-9;
  }

  private regrid(freqs: ArrayLike<number>, n: number): void {
    const nextF = new Float32Array(n);
    const nextV = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      nextF[i] = freqs[i];
      nextV[i] = this.sampleAt(freqs[i]);
    }
    this.freqs = nextF;
    this.values = nextV;
    this.velocities = new Float32Array(n);
  }
}

/** Frame-rate independent exponential glide of a scalar toward a target. */
export function glide(current: number, target: number, rate: number, dt: number): number {
  if (!Number.isFinite(target)) return current;
  if (!Number.isFinite(current)) return target;
  return current + (target - current) * (1 - Math.exp(-rate * Math.max(0, dt)));
}

/**
 * Fritsch–Carlson monotone cubic tangents for points (xs, ys) with xs ascending.
 * The curve passes through every point and never overshoots between neighbours.
 */
export function monotoneTangents(xs: ArrayLike<number>, ys: ArrayLike<number>, n: number): Float32Array {
  const m = new Float32Array(n);
  if (n < 2) return m;
  const d = new Float32Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    const x0 = xs[i];
    const x1 = xs[i + 1];
    const y0 = ys[i];
    const y1 = ys[i + 1];
    const dx = x1 - x0;
    const slope =
      Number.isFinite(dx) && dx !== 0 && Number.isFinite(y0) && Number.isFinite(y1)
        ? (y1 - y0) / dx
        : 0;
    d[i] = Number.isFinite(slope) ? slope : 0;
  }
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  return m;
}

interface PathLike {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void;
}

/**
 * Adds a monotone cubic spline through (xs[i], ys[i]) to the current path.
 * With `connect`, the first point is joined with lineTo instead of moveTo.
 */
export function traceMonotoneSpline(
  ctx: PathLike,
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  n: number,
  connect = false
): void {
  if (n <= 0) return;
  if (connect) ctx.lineTo(xs[0], ys[0]);
  else ctx.moveTo(xs[0], ys[0]);
  if (n === 1) return;
  const m = monotoneTangents(xs, ys, n);
  for (let i = 0; i < n - 1; i++) {
    const h = (xs[i + 1] - xs[i]) / 3;
    ctx.bezierCurveTo(xs[i] + h, ys[i] + m[i] * h, xs[i + 1] - h, ys[i + 1] - m[i + 1] * h, xs[i + 1], ys[i + 1]);
  }
}

/**
 * Exact reverse traversal of `traceMonotoneSpline` (from index n-1 down to 0, with xs ascending).
 * Used to close smooth spline-bounded ribbons between two coupled waves (e.g. Heart & Breath).
 */
export function traceMonotoneSplineReverse(
  ctx: PathLike,
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  n: number,
  connect = false
): void {
  if (n <= 0) return;
  if (connect) ctx.lineTo(xs[n - 1], ys[n - 1]);
  else ctx.moveTo(xs[n - 1], ys[n - 1]);
  if (n === 1) return;
  const m = monotoneTangents(xs, ys, n);
  for (let i = n - 2; i >= 0; i--) {
    const h = (xs[i + 1] - xs[i]) / 3;
    ctx.bezierCurveTo(xs[i + 1] - h, ys[i + 1] - m[i + 1] * h, xs[i] + h, ys[i] + m[i] * h, xs[i], ys[i]);
  }
}

/**
 * Local C1 monotone Hermite cubic interpolation of a uniformly-spaced array at
 * floating-point index `pos`. Smooth across samples with strictly zero overshoot.
 */
export function sampleMonotoneCubic(arr: ArrayLike<number>, pos: number): number {
  const n = arr.length;
  if (n === 0 || !Number.isFinite(pos)) return 0;
  const at = (k: number) => (Number.isFinite(arr[k]) ? arr[k] : 0);
  if (n === 1 || pos <= 0) return at(0);
  if (pos >= n - 1) return at(n - 1);

  const i = Math.floor(pos);
  const t = pos - i;
  if (t <= 1e-7) return at(i);

  const y1 = at(i);
  const y2 = at(i + 1);
  const y0 = i > 0 ? at(i - 1) : y1;
  const y3 = i + 2 < n ? at(i + 2) : y2;

  const d0 = y1 - y0;
  const d1 = y2 - y1;
  const d2 = y3 - y2;

  let m1 = i === 0 ? d1 : d0 * d1 <= 0 ? 0 : 0.5 * (d0 + d1);
  let m2 = i + 2 >= n ? d1 : d1 * d2 <= 0 ? 0 : 0.5 * (d1 + d2);

  if (d1 === 0) {
    m1 = 0;
    m2 = 0;
  } else {
    const a = m1 / d1;
    const b = m2 / d1;
    const s = a * a + b * b;
    if (s > 9) {
      const scale = 3 / Math.sqrt(s);
      m1 = scale * a * d1;
      m2 = scale * b * d1;
    }
  }

  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y1 + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * y2 + (t3 - t2) * m2;
}

export interface WaveformFluidOptions {
  /** Number of screen-space columns spanning `windowSec` (e.g. 361 for 90 s @ 0.25 s). */
  columns: number;
  /** Visible scrolling window duration in seconds. */
  windowSec: number;
  /** Critically damped residual morph stiffness in rad/s. Default 12 (~200 ms settle, zero overshoot). */
  omega?: number;
}

/**
 * Continuous 60 FPS scrolling waveform morpher for packet-delivered physiological signals.
 *
 * Instead of freezing between ~1 Hz heartbeat packets and snapping left on arrival:
 *  - historical data is continuously evaluated at exact sub-sample wall-clock age
 *    (zero diffusion, zero steady-state lag),
 *  - when a new packet arrives (replacing the inter-packet bridge or shifting the
 *    detrend baseline), the difference is captured into an advected residual that
 *    decays smoothly to zero through a critically damped spring (zero jump, zero overshoot).
 */
export class WaveformFluid {
  readonly columns: number;
  readonly windowSec: number;
  readonly stepSec: number;
  omega: number;
  values: Float32Array;
  validStart: number;

  private targetBuf: Float32Array;
  private residual: Float32Array;
  private residualVel: Float32Array;
  private advA: Float32Array;
  private advB: Float32Array;
  private lastPacketId = -1;
  private readyFlag = false;

  constructor(opts: WaveformFluidOptions) {
    this.columns = Math.max(8, Math.round(opts.columns));
    this.windowSec = Math.max(1, opts.windowSec);
    this.stepSec = this.windowSec / (this.columns - 1);
    this.omega = opts.omega ?? 12;
    this.values = new Float32Array(this.columns);
    this.targetBuf = new Float32Array(this.columns);
    this.residual = new Float32Array(this.columns);
    this.residualVel = new Float32Array(this.columns);
    this.advA = new Float32Array(this.columns);
    this.advB = new Float32Array(this.columns);
    this.validStart = this.columns;
  }

  get ready(): boolean {
    return this.readyFlag && this.validStart < this.columns - 1;
  }

  ageOf(col: number): number {
    return (this.columns - 1 - col) * this.stepSec;
  }

  reset(): void {
    this.values.fill(0);
    this.targetBuf.fill(0);
    this.residual.fill(0);
    this.residualVel.fill(0);
    this.validStart = this.columns;
    this.lastPacketId = -1;
    this.readyFlag = false;
  }

  private advectInto(src: Float32Array, dst: Float32Array, shiftCells: number, validFrom: number): void {
    const n = this.columns;
    const last = n - 1;
    for (let k = 0; k < n; k++) {
      const pos = k + shiftCells;
      if (pos < validFrom) {
        dst[k] = 0;
        continue;
      }
      if (pos >= last) {
        dst[k] = src[last];
        continue;
      }
      const i0 = Math.floor(pos);
      const frac = pos - i0;
      dst[k] = src[i0] + (src[i0 + 1] - src[i0]) * frac;
    }
  }

  step(
    targetAtAge: (ageSec: number) => number | null,
    dt: number,
    advanceSec: number,
    packetId: number
  ): void {
    const n = this.columns;
    let nextValidStart = n;

    for (let k = 0; k < n; k++) {
      const v = targetAtAge(this.ageOf(k));
      if (v !== null && Number.isFinite(v)) {
        this.targetBuf[k] = v;
        if (nextValidStart === n) nextValidStart = k;
      } else {
        // Mark missing interior/right-edge samples non-finite so the gap filler carries
        // forward the latest confirmed value instead of dropping toward 0.
        this.targetBuf[k] = NaN;
      }
    }

    if (nextValidStart >= n - 1) {
      this.reset();
      return;
    }

    for (let k = 0; k < nextValidStart; k++) {
      this.targetBuf[k] = 0;
    }
    // Fill any interior or right-edge gap cleanly from nearest valid value
    for (let k = nextValidStart + 1; k < n; k++) {
      if (!Number.isFinite(this.targetBuf[k])) this.targetBuf[k] = this.targetBuf[k - 1];
    }

    if (!this.readyFlag) {
      for (let k = nextValidStart; k < n; k++) {
        this.values[k] = this.targetBuf[k];
      }
      this.residual.fill(0);
      this.residualVel.fill(0);
      this.validStart = nextValidStart;
      this.lastPacketId = packetId;
      this.readyFlag = true;
      return;
    }

    const safeDt = Math.min(0.1, Math.max(0, Number.isFinite(dt) ? dt : 0));
    const shiftCells = Math.max(0, Math.min(n - 1, (Number.isFinite(advanceSec) ? advanceSec : 0) / this.stepSec));
    const prevValidStart = this.validStart;

    if (packetId !== this.lastPacketId) {
      // Packet arrived: capture exact C0 continuity residual so the displayed curve never jumps
      this.advectInto(this.values, this.advA, shiftCells, prevValidStart);
      this.advectInto(this.residualVel, this.advB, shiftCells, prevValidStart);
      for (let k = 0; k < n; k++) {
        if (k >= nextValidStart && k + shiftCells >= prevValidStart) {
          this.residual[k] = this.advA[k] - this.targetBuf[k];
          this.residualVel[k] = this.advB[k] * 0.5;
        } else {
          this.residual[k] = 0;
          this.residualVel[k] = 0;
        }
      }
      this.lastPacketId = packetId;
    } else if (shiftCells > 0) {
      this.advectInto(this.residual, this.advA, shiftCells, prevValidStart);
      this.advectInto(this.residualVel, this.advB, shiftCells, prevValidStart);
      this.residual.set(this.advA);
      this.residualVel.set(this.advB);
    }

    // Critically damped decay of residual -> 0 (zero overshoot)
    if (safeDt > 0) {
      const w = this.omega;
      const kSpring = w * w;
      const cDamp = 2 * w;
      let remaining = safeDt;
      while (remaining > 1e-6) {
        const h = Math.min(MAX_SUBSTEP, remaining);
        remaining -= h;
        for (let k = nextValidStart; k < n; k++) {
          const r = this.residual[k];
          const rv = this.residualVel[k];
          if (r === 0 && rv === 0) continue;
          const nextV = rv + (-kSpring * r - cDamp * rv) * h;
          const nextR = r + nextV * h;
          if (Math.abs(nextR) < 1e-4 && Math.abs(nextV) < 1e-3) {
            this.residual[k] = 0;
            this.residualVel[k] = 0;
          } else {
            this.residual[k] = nextR;
            this.residualVel[k] = nextV;
          }
        }
      }
    }

    for (let k = 0; k < nextValidStart; k++) {
      this.values[k] = 0;
      this.residual[k] = 0;
      this.residualVel[k] = 0;
    }
    for (let k = nextValidStart; k < n; k++) {
      this.values[k] = this.targetBuf[k] + this.residual[k];
    }
    this.validStart = nextValidStart;
  }

  sampleAtAge(ageSec: number): number | null {
    if (!this.ready) return null;
    const col = this.columns - 1 - ageSec / this.stepSec;
    if (col < this.validStart || col > this.columns - 1) return null;
    return sampleMonotoneCubic(this.values, col);
  }
}

/**
 * Zero-phase 1D Gaussian visual smoother with reflected boundaries.
 * Preserves ~97.6% amplitude at 0.10 Hz Mayer waves (at fs=4, sigma=1.4 samples = 0.35 s)
 * while removing >90% of >=1 Hz beat quantization jitter. Display-only; never alters DSP.
 */
export function smoothGaussian1D(signal: ArrayLike<number>, sigmaSamples = 1.4): Float64Array {
  const n = signal.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  if (n < 3 || !(sigmaSamples > 0.1)) {
    for (let i = 0; i < n; i++) out[i] = Number.isFinite(signal[i]) ? signal[i] : 0;
    return out;
  }

  const radius = Math.max(1, Math.min(8, Math.ceil(sigmaSamples * 2.5)));
  const kernel = new Float64Array(radius * 2 + 1);
  const inv2s2 = 1 / (2 * sigmaSamples * sigmaSamples);
  let kSum = 0;
  for (let d = -radius; d <= radius; d++) {
    const w = Math.exp(-d * d * inv2s2);
    kernel[d + radius] = w;
    kSum += w;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= kSum;

  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let d = -radius; d <= radius; d++) {
      let idx = i + d;
      if (idx < 0) idx = -idx;
      if (idx >= n) idx = Math.max(0, 2 * n - 2 - idx);
      const s = signal[idx];
      acc += (Number.isFinite(s) ? s : 0) * kernel[d + radius];
    }
    out[i] = acc;
  }
  return out;
}

/**
 * Detects how many new samples were appended to the right end of a sliding resampled array
 * (`prev` -> `next`) by matching the overlapping tail. Works both while the array is growing
 * and after it hits its rolling buffer cap, eliminating horizontal phase-shake on packet arrival.
 */
export function detectSampleShift(
  prev: ArrayLike<number>,
  next: ArrayLike<number>,
  maxShift = 20
): number {
  const np = prev.length;
  const nn = next.length;
  if (np < 8 || nn < 8) return Math.max(0, nn - np);

  const cmpLen = Math.min(24, np - 1, nn - 1);
  const limit = Math.min(maxShift, nn - cmpLen);
  let bestShift = Math.max(0, Math.min(limit, nn - np));
  let bestErr = Infinity;

  for (let s = 0; s <= limit; s++) {
    let err = 0;
    for (let j = 0; j < cmpLen; j++) {
      const a = prev[np - 1 - j];
      const b = next[nn - 1 - s - j];
      err += Math.abs(a - b);
    }
    if (err < bestErr) {
      bestErr = err;
      bestShift = s;
      if (err === 0) break;
    }
  }
  return bestShift;
}
