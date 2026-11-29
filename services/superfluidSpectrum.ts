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
    const dx = xs[i + 1] - xs[i];
    d[i] = dx !== 0 ? (ys[i + 1] - ys[i]) / dx : 0;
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
