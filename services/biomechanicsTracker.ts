/**
 * Biomechanics Tracker — module-local accelerometer signal chain for the
 * Thoracic Biomechanics, Posture & Sway instrument.
 *
 * Consumes the raw chest ACC stream (Polar H10 mG @ 200 Hz, or simulator g @ 50 Hz),
 * and derives only quantities that the data window can actually support:
 *  - Signed pitch / roll relative to a calibrated (or auto) gravity reference
 *  - Chest-wall breathing trace (0.08–0.6 Hz band, principal axis), rate, depth, regularity
 *  - Slow postural sway path (< 0.15 Hz) with 95% confidence-ellipse area and path velocity
 *  - Tremor floor (4–12 Hz magnitude RMS, 20th percentile of 0.5 s windows so the
 *    heartbeat/SCG transients do not dominate)
 * Every derived value carries a confidence gate so the UI can say "settling" rather than
 * show a number the window cannot resolve.
 */

export interface RawAccSample {
  t: number;
  x: number;
  y: number;
  z: number;
}

type Vec3 = [number, number, number];

export interface BreathEstimate {
  rateBpm: number | null;
  depthMg: number | null;
  regularity: number | null; // 0..1 (1 − CV of breath intervals)
  confidence: number; // 0..1
}

export interface SwayEstimate {
  areaDeg2: number | null; // 95% confidence ellipse area
  pathDegPerSec: number | null;
  peakHz: number | null;
  mayerLocked: boolean;
  ellipse: { cx: number; cy: number; a: number; b: number; angle: number } | null;
  confidence: number;
}

export interface BiomechSnapshot {
  hasData: boolean;
  seconds: number;
  fsRaw: number;
  moving: boolean;
  motionMg: number;
  referenced: boolean;
  pitchDeg: number;
  rollDeg: number;
  tiltDeg: number;
  breath: BreathEstimate;
  sway: SwayEstimate;
  tremorMg: number | null;
}

const DS_HZ = 25;
const DS_DT = 1000 / DS_HZ;
const TRAIL_HZ = 5;
const BREATH_WINDOW_S = 30;
const SWAY_AREA_WINDOW_S = 30;
const SWAY_FREQ_WINDOW_S = 60;
const MOTION_THRESHOLD_G = 0.04;
const CHI2_95_2DOF = 5.991;

const emaAlpha = (fcHz: number, dtSec: number) => 1 - Math.exp(-2 * Math.PI * fcHz * dtSec);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const norm = (v: Vec3): Vec3 => {
  const m = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / m, v[1] / m, v[2] / m];
};
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
];
const DEG = 180 / Math.PI;

/** Fixed-capacity ring of numbers (oldest dropped). */
class Ring {
  private buf: Float64Array;
  private head = 0;
  private count = 0;
  constructor(public readonly capacity: number) {
    this.buf = new Float64Array(capacity);
  }
  push(v: number) {
    this.buf[this.head] = v;
    this.head = (this.head + 1) % this.capacity;
    if (this.count < this.capacity) this.count++;
  }
  get length() {
    return this.count;
  }
  /** i = 0 is the oldest retained sample. */
  get(i: number) {
    return this.buf[(this.head - this.count + i + this.capacity * 2) % this.capacity];
  }
  tail(n: number): number[] {
    const k = Math.min(n, this.count);
    const out = new Array<number>(k);
    for (let i = 0; i < k; i++) out[i] = this.get(this.count - k + i);
    return out;
  }
  clear() {
    this.head = 0;
    this.count = 0;
  }
}

/** RBJ band-pass biquad (constant 0 dB peak gain). */
class BandPass {
  private b0 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  private fs = 0;
  constructor(private f0: number, private q: number) {}
  design(fs: number) {
    if (Math.abs(fs - this.fs) < fs * 0.1) return;
    this.fs = fs;
    const w0 = (2 * Math.PI * Math.min(this.f0, fs * 0.45)) / fs;
    const alpha = Math.sin(w0) / (2 * this.q);
    const a0 = 1 + alpha;
    this.b0 = alpha / a0;
    this.b2 = -alpha / a0;
    this.a1 = (-2 * Math.cos(w0)) / a0;
    this.a2 = (1 - alpha) / a0;
  }
  step(x: number) {
    const y = this.b0 * x + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return Number.isFinite(y) ? y : 0;
  }
  reset() {
    this.x1 = this.x2 = this.y1 = this.y2 = 0;
  }
}

export class BiomechanicsTracker {
  private lastT = -Infinity;
  private dtEmaMs = 0;
  private firstT = 0;

  // Raw-rate state
  private magLp: number | null = null;
  private motionEma = 0;
  private tremorBp = new BandPass(7, 0.85);
  private tremorAcc = 0;
  private tremorN = 0;
  private tremorWinStart = 0;
  private tremorWindows = new Ring(24);

  // 25 Hz bin accumulator
  private binStart = 0;
  private binSum: Vec3 = [0, 0, 0];
  private binN = 0;
  private dsCount = 0;

  // 25 Hz filters
  private gLp1: Vec3 | null = null;
  private gLp2: Vec3 | null = null;
  private brHpLp: Vec3 | null = null;
  private brLp1: Vec3 = [0, 0, 0];
  private brLp2: Vec3 = [0, 0, 0];
  private swayLp1: [number, number] | null = null;
  private swayLp2: [number, number] | null = null;

  // Reference frame
  private ref: Vec3 | null = null;
  private autoRef: Vec3 | null = null;
  private e1: Vec3 = [1, 0, 0];
  private e2: Vec3 = [0, 0, 1];

  // Principal breathing axis
  private pc: Vec3 = [1, 0, 0];

  // Rings
  private breathVec = { x: new Ring(DS_HZ * 40), y: new Ring(DS_HZ * 40), z: new Ring(DS_HZ * 40) };
  readonly breathScalar = new Ring(DS_HZ * BREATH_WINDOW_S);
  readonly breathTime = new Ring(DS_HZ * BREATH_WINDOW_S);
  readonly trailPitch = new Ring(TRAIL_HZ * 30);
  readonly trailRoll = new Ring(TRAIL_HZ * 30);
  private swayPitch = new Ring(TRAIL_HZ * SWAY_FREQ_WINDOW_S);
  private swayRoll = new Ring(TRAIL_HZ * SWAY_FREQ_WINDOW_S);
  private swayMoving = new Ring(TRAIL_HZ * SWAY_FREQ_WINDOW_S);
  readonly swayPathPitch = new Ring(TRAIL_HZ * SWAY_AREA_WINDOW_S);
  readonly swayPathRoll = new Ring(TRAIL_HZ * SWAY_AREA_WINDOW_S);
  private dsMoving = new Ring(DS_HZ * BREATH_WINDOW_S);

  private live = { pitch: 0, roll: 0, tilt: 0, moving: false };
  /** Indices (into breathScalar tail) of detected breath peaks, refreshed by analyze(). */
  breathPeakTimes: number[] = [];
  latestT = 0;

  reset() {
    const keepRef = this.ref;
    Object.assign(this, new BiomechanicsTracker());
    this.ref = keepRef;
  }

  /** Ingest every new sample from a shared ACC buffer (deduplicated by timestamp). */
  ingest(buffer: RawAccSample[] | undefined | null): number {
    if (!buffer || buffer.length === 0) return 0;
    const newestT = buffer[buffer.length - 1].t;
    if (newestT < this.lastT - 2000) this.reset();
    let n = 0;
    for (let i = 0; i < buffer.length; i++) {
      const s = buffer[i];
      if (!(s.t > this.lastT)) continue;
      this.pushRaw(s);
      n++;
    }
    return n;
  }

  private pushRaw(s: RawAccSample) {
    const rawMag = Math.hypot(s.x, s.y, s.z);
    if (!Number.isFinite(rawMag) || rawMag === 0) return;
    const scale = rawMag > 16 ? 1000 : 1;
    const x = s.x / scale;
    const y = s.y / scale;
    const z = s.z / scale;
    const mag = rawMag / scale;

    if (this.lastT === -Infinity) {
      this.firstT = s.t;
      this.binStart = s.t;
      this.tremorWinStart = s.t;
    } else {
      const dt = s.t - this.lastT;
      if (dt > 0 && dt < 200) this.dtEmaMs = this.dtEmaMs === 0 ? dt : this.dtEmaMs + 0.02 * (dt - this.dtEmaMs);
    }
    this.lastT = s.t;
    this.latestT = s.t;
    const dtSec = (this.dtEmaMs || 5) / 1000;
    const fs = 1 / dtSec;

    // Gross motion: deviation of |a| from its 1 Hz low-pass, smoothed.
    this.magLp = this.magLp === null ? mag : this.magLp + emaAlpha(1, dtSec) * (mag - this.magLp);
    this.motionEma += emaAlpha(0.7, dtSec) * (Math.abs(mag - this.magLp) - this.motionEma);

    // Tremor band (4–12 Hz) on magnitude — requires ≥ 30 Hz sampling.
    if (fs >= 30) {
      this.tremorBp.design(fs);
      const v = this.tremorBp.step(mag);
      this.tremorAcc += v * v;
      this.tremorN++;
      if (s.t - this.tremorWinStart >= 500) {
        if (this.tremorN > 8) this.tremorWindows.push(Math.sqrt(this.tremorAcc / this.tremorN));
        this.tremorAcc = 0;
        this.tremorN = 0;
        this.tremorWinStart = s.t;
      }
    }

    // 25 Hz bin averaging
    this.binSum[0] += x;
    this.binSum[1] += y;
    this.binSum[2] += z;
    this.binN++;
    while (s.t - this.binStart >= DS_DT) {
      if (this.binN > 0) {
        this.pushDownsampled([this.binSum[0] / this.binN, this.binSum[1] / this.binN, this.binSum[2] / this.binN], this.binStart + DS_DT);
      }
      this.binSum = [0, 0, 0];
      this.binN = 0;
      this.binStart += DS_DT;
      if (s.t - this.binStart > 2000) this.binStart = s.t; // gap: resync
    }
  }

  private updateBasis() {
    const r = this.ref ?? this.autoRef;
    if (!r) return;
    const helper: Vec3 = Math.abs(r[0]) < 0.85 ? [1, 0, 0] : [0, 0, 1];
    const h = helper;
    const proj = dot(h, r);
    this.e1 = norm([h[0] - proj * r[0], h[1] - proj * r[1], h[2] - proj * r[2]]);
    this.e2 = norm(cross(r, this.e1));
  }

  private pushDownsampled(a: Vec3, t: number) {
    const dt = DS_DT / 1000;
    this.dsCount++;
    const moving = this.motionEma > MOTION_THRESHOLD_G;

    // Gravity / posture: two cascaded 0.3 Hz poles (smooth, slow dot motion).
    const aG = emaAlpha(0.3, dt);
    if (!this.gLp1 || !this.gLp2) {
      this.gLp1 = [...a] as Vec3;
      this.gLp2 = [...a] as Vec3;
    }
    for (let k = 0; k < 3; k++) {
      this.gLp1[k] += aG * (a[k] - this.gLp1[k]);
      this.gLp2[k] += aG * (this.gLp1[k] - this.gLp2[k]);
    }
    const u = norm(this.gLp2);

    if (!this.ref && !this.autoRef && this.dsCount > DS_HZ * 2) {
      // Auto reference: the sensor axis closest to gravity (absolute tilt from sensor vertical).
      const ax = [Math.abs(u[0]), Math.abs(u[1]), Math.abs(u[2])];
      const i = ax[0] >= ax[1] && ax[0] >= ax[2] ? 0 : ax[1] >= ax[2] ? 1 : 2;
      const v: Vec3 = [0, 0, 0];
      v[i] = Math.sign(u[i]) || 1;
      this.autoRef = v;
      this.updateBasis();
    }
    const r = this.ref ?? this.autoRef;
    if (r) {
      this.live.roll = Math.asin(clamp(dot(u, this.e1), -1, 1)) * DEG;
      this.live.pitch = Math.asin(clamp(dot(u, this.e2), -1, 1)) * DEG;
      this.live.tilt = Math.acos(clamp(dot(u, r), -1, 1)) * DEG;
    }
    this.live.moving = moving;

    // Breathing band: high-pass 0.08 Hz then two 0.6 Hz low-pass poles, per axis.
    const aHp = emaAlpha(0.08, dt);
    const aLp = emaAlpha(0.6, dt);
    if (!this.brHpLp) this.brHpLp = [...a] as Vec3;
    const bp: Vec3 = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      this.brHpLp[k] += aHp * (a[k] - this.brHpLp[k]);
      const hp = a[k] - this.brHpLp[k];
      this.brLp1[k] += aLp * (hp - this.brLp1[k]);
      this.brLp2[k] += aLp * (this.brLp1[k] - this.brLp2[k]);
      bp[k] = this.brLp2[k];
    }
    this.breathVec.x.push(bp[0]);
    this.breathVec.y.push(bp[1]);
    this.breathVec.z.push(bp[2]);
    this.breathScalar.push(dot(bp, this.pc));
    this.breathTime.push(t);
    this.dsMoving.push(moving ? 1 : 0);

    // Sway: pitch/roll through two 0.15 Hz poles, decimated to 5 Hz.
    const aS = emaAlpha(0.15, dt);
    const pr: [number, number] = [this.live.pitch, this.live.roll];
    if (!this.swayLp1 || !this.swayLp2) {
      this.swayLp1 = [...pr] as [number, number];
      this.swayLp2 = [...pr] as [number, number];
    }
    for (let k = 0; k < 2; k++) {
      this.swayLp1[k] += aS * (pr[k] - this.swayLp1[k]);
      this.swayLp2[k] += aS * (this.swayLp1[k] - this.swayLp2[k]);
    }
    if (this.dsCount % (DS_HZ / TRAIL_HZ) === 0 && r) {
      this.trailPitch.push(this.live.pitch);
      this.trailRoll.push(this.live.roll);
      this.swayPitch.push(this.swayLp2[0]);
      this.swayRoll.push(this.swayLp2[1]);
      this.swayMoving.push(moving ? 1 : 0);
      this.swayPathPitch.push(this.swayLp2[0]);
      this.swayPathRoll.push(this.swayLp2[1]);
    }
  }

  /** Capture current gravity direction as the neutral upright reference. */
  calibrate(): boolean {
    if (!this.gLp2) return false;
    this.ref = norm(this.gLp2);
    this.updateBasis();
    this.clearPostureHistory();
    return true;
  }

  clearReference() {
    this.ref = null;
    this.updateBasis();
    this.clearPostureHistory();
  }

  private clearPostureHistory() {
    this.trailPitch.clear();
    this.trailRoll.clear();
    this.swayPitch.clear();
    this.swayRoll.clear();
    this.swayMoving.clear();
    this.swayPathPitch.clear();
    this.swayPathRoll.clear();
    this.swayLp1 = null;
    this.swayLp2 = null;
  }

  get livePose() {
    return this.live;
  }

  private analyzeBreath(): BreathEstimate {
    const n = this.breathVec.x.length;
    const empty: BreathEstimate = { rateBpm: null, depthMg: null, regularity: null, confidence: 0 };
    if (n < DS_HZ * 10) return empty;

    // Principal axis of the band-passed 3-axis signal (power iteration on covariance).
    const w = Math.min(n, DS_HZ * BREATH_WINDOW_S);
    const xs = this.breathVec.x.tail(w);
    const ys = this.breathVec.y.tail(w);
    const zs = this.breathVec.z.tail(w);
    const c = [0, 0, 0, 0, 0, 0]; // xx xy xz yy yz zz
    for (let i = 0; i < w; i++) {
      c[0] += xs[i] * xs[i];
      c[1] += xs[i] * ys[i];
      c[2] += xs[i] * zs[i];
      c[3] += ys[i] * ys[i];
      c[4] += ys[i] * zs[i];
      c[5] += zs[i] * zs[i];
    }
    let v: Vec3 = [...this.pc] as Vec3;
    for (let it = 0; it < 16; it++) {
      v = norm([
        c[0] * v[0] + c[1] * v[1] + c[2] * v[2],
        c[1] * v[0] + c[3] * v[1] + c[4] * v[2],
        c[2] * v[0] + c[4] * v[1] + c[5] * v[2]
      ]);
    }
    if (dot(v, this.pc) < 0) v = [-v[0], -v[1], -v[2]];
    // Slew the projection axis slowly so the drawn trace never jumps.
    this.pc = norm([
      this.pc[0] + 0.3 * (v[0] - this.pc[0]),
      this.pc[1] + 0.3 * (v[1] - this.pc[1]),
      this.pc[2] + 0.3 * (v[2] - this.pc[2])
    ]);

    const s = new Array<number>(w);
    let sd = 0;
    for (let i = 0; i < w; i++) {
      s[i] = xs[i] * this.pc[0] + ys[i] * this.pc[1] + zs[i] * this.pc[2];
      sd += s[i] * s[i];
    }
    sd = Math.sqrt(sd / w);
    if (sd < 0.0002) return empty;

    // Hysteresis peak/trough detection.
    const th = sd * 0.35;
    const times = this.breathTime.tail(w);
    const peaks: { t: number; v: number }[] = [];
    const troughs: number[] = [];
    let state: 'up' | 'down' | 'none' = 'none';
    let extV = 0;
    let extT = 0;
    for (let i = 0; i < w; i++) {
      const val = s[i];
      if (state !== 'up' && val > th) {
        if (state === 'down') troughs.push(extV);
        state = 'up';
        extV = val;
        extT = times[i];
      } else if (state !== 'down' && val < -th) {
        if (state === 'up') peaks.push({ t: extT, v: extV });
        state = 'down';
        extV = val;
        extT = times[i];
      } else if (state === 'up' && val > extV) {
        extV = val;
        extT = times[i];
      } else if (state === 'down' && val < extV) {
        extV = val;
        extT = times[i];
      }
    }
    this.breathPeakTimes = peaks.map(p => p.t);
    const intervals: number[] = [];
    for (let i = 1; i < peaks.length; i++) {
      const d = (peaks[i].t - peaks[i - 1].t) / 1000;
      if (d >= 1.5 && d <= 15) intervals.push(d);
    }
    if (intervals.length < 2) return { ...empty, confidence: 0.15 };
    const sorted = [...intervals].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const mean = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    const cv = Math.sqrt(intervals.reduce((a, b) => a + (b - mean) ** 2, 0) / intervals.length) / (mean || 1);
    const meanPeak = peaks.reduce((a, p) => a + p.v, 0) / peaks.length;
    const meanTrough = troughs.length ? troughs.reduce((a, b) => a + b, 0) / troughs.length : -meanPeak;

    const movingFrac = this.dsMoving.tail(w).reduce((a, b) => a + b, 0) / w;
    const durationOk = w >= DS_HZ * 20 ? 1 : w / (DS_HZ * 20);
    const confidence = clamp(Math.min(1, intervals.length / 4) * durationOk * (movingFrac < 0.2 ? 1 : 0.2), 0, 1);
    return {
      rateBpm: 60 / median,
      depthMg: (meanPeak - meanTrough) * 1000,
      regularity: clamp(1 - cv, 0, 1),
      confidence
    };
  }

  private analyzeSway(): SwayEstimate {
    const empty: SwayEstimate = { areaDeg2: null, pathDegPerSec: null, peakHz: null, mayerLocked: false, ellipse: null, confidence: 0 };
    const nA = this.swayPathPitch.length;
    if (nA < TRAIL_HZ * 10) return empty;
    const p = this.swayPathPitch.tail(nA);
    const r = this.swayPathRoll.tail(nA);
    let mp = 0;
    let mr = 0;
    for (let i = 0; i < nA; i++) {
      mp += p[i];
      mr += r[i];
    }
    mp /= nA;
    mr /= nA;
    let spp = 0;
    let srr = 0;
    let spr = 0;
    let path = 0;
    for (let i = 0; i < nA; i++) {
      const dp = p[i] - mp;
      const dr = r[i] - mr;
      spp += dp * dp;
      srr += dr * dr;
      spr += dp * dr;
      if (i > 0) path += Math.hypot(p[i] - p[i - 1], r[i] - r[i - 1]);
    }
    spp /= nA;
    srr /= nA;
    spr /= nA;
    const det = Math.max(0, spp * srr - spr * spr);
    const area = Math.PI * CHI2_95_2DOF * Math.sqrt(det);
    const tr = spp + srr;
    const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
    const l1 = tr / 2 + disc;
    const l2 = Math.max(0, tr / 2 - disc);
    const angle = 0.5 * Math.atan2(2 * spr, srr - spp); // in (roll=x, pitch=y) plane
    const ellipse = { cx: mr, cy: mp, a: Math.sqrt(CHI2_95_2DOF * l1), b: Math.sqrt(CHI2_95_2DOF * l2), angle };

    // Dominant slow-sway frequency via Goertzel scan on the principal sway axis.
    const nF = this.swayPitch.length;
    let peakHz: number | null = null;
    let prominence = 0;
    if (nF >= TRAIL_HZ * 40) {
      const fp = this.swayPitch.tail(nF);
      const fr = this.swayRoll.tail(nF);
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      let m = 0;
      const proj = new Array<number>(nF);
      for (let i = 0; i < nF; i++) {
        proj[i] = fr[i] * ca + fp[i] * sa;
        m += proj[i];
      }
      m /= nF;
      let best = 0;
      let sum = 0;
      let bins = 0;
      for (let f = 0.02; f <= 0.150001; f += 0.005) {
        let re = 0;
        let im = 0;
        for (let i = 0; i < nF; i++) {
          const ph = (2 * Math.PI * f * i) / TRAIL_HZ;
          const v = proj[i] - m;
          re += v * Math.cos(ph);
          im -= v * Math.sin(ph);
        }
        const pw = re * re + im * im;
        sum += pw;
        bins++;
        if (pw > best) {
          best = pw;
          peakHz = f;
        }
      }
      prominence = sum > 0 ? best / (sum / bins) : 0;
    }

    const movingFrac = this.swayMoving.tail(nA).reduce((a, b) => a + b, 0) / nA;
    const confidence = clamp((nA / (TRAIL_HZ * SWAY_AREA_WINDOW_S)) * (movingFrac < 0.2 ? 1 : 0.2), 0, 1);
    return {
      areaDeg2: area,
      pathDegPerSec: path / (nA / TRAIL_HZ),
      peakHz: prominence > 2 ? peakHz : null,
      mayerLocked: prominence > 2.5 && peakHz !== null && peakHz >= 0.08 && peakHz <= 0.12 && confidence > 0.8,
      ellipse,
      confidence
    };
  }

  private tremorFloor(): number | null {
    const n = this.tremorWindows.length;
    if (n < 8) return null;
    const sorted = this.tremorWindows.tail(n).sort((a, b) => a - b);
    return sorted[Math.floor(n * 0.2)] * 1000;
  }

  analyze(): BiomechSnapshot {
    const hasData = this.dsCount > DS_HZ;
    return {
      hasData,
      seconds: hasData ? (this.lastT - this.firstT) / 1000 : 0,
      fsRaw: this.dtEmaMs > 0 ? 1000 / this.dtEmaMs : 0,
      moving: this.live.moving,
      motionMg: this.motionEma * 1000,
      referenced: this.ref !== null,
      pitchDeg: this.live.pitch,
      rollDeg: this.live.roll,
      tiltDeg: this.live.tilt,
      breath: this.analyzeBreath(),
      sway: this.analyzeSway(),
      tremorMg: this.tremorFloor()
    };
  }
}

// ---------------------------------------------------------------------------
// Stillness session ledger (module-local; does not touch the coherence ledger)
// ---------------------------------------------------------------------------

export interface StillnessSessionRecord {
  id: string;
  timestamp: number;
  durationSec: number;
  score: number;
  postureHoldPct: number;
  stillPct: number;
  swayAreaDeg2: number | null;
  breathRateBpm: number | null;
  breathRegularity: number | null;
  tremorMg: number | null;
}

const LEDGER_KEY = 'heart.biomech.stillness.v1';

export function loadStillnessSessions(): StillnessSessionRecord[] {
  try {
    const raw = localStorage.getItem(LEDGER_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendStillnessSession(rec: Omit<StillnessSessionRecord, 'id' | 'timestamp'>): StillnessSessionRecord[] {
  const now = Date.now();
  const next = [{ ...rec, id: `${now}-${Math.random().toString(36).slice(2, 7)}`, timestamp: now }, ...loadStillnessSessions()].slice(0, 200);
  try {
    localStorage.setItem(LEDGER_KEY, JSON.stringify(next));
  } catch {
    // storage unavailable — keep in memory only
  }
  return next;
}

/** Median sway area of the last 10 sessions (personal baseline), or null. */
export function baselineSwayArea(records: StillnessSessionRecord[]): number | null {
  const vals = records
    .slice(0, 10)
    .map(r => r.swayAreaDeg2)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  if (vals.length < 2) return null;
  return vals[Math.floor(vals.length / 2)];
}
