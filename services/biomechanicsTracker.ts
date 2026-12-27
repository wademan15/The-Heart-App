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
  /** The same three angles averaged over the last whole breath: how the person sits, without the chest going up and down. */
  posture: { pitchDeg: number; rollDeg: number; tiltDeg: number };
  breath: BreathEstimate;
  sway: SwayEstimate;
  tremorMg: number | null;
}

const DS_HZ = 25;
const DS_DT = 1000 / DS_HZ;
const TRAIL_HZ = 5;
const BREATH_WINDOW_S = 30;
/** A breath as slow as 4 a minute needs this long to show the three peaks a rate takes. */
const SLOW_BREATH_WINDOW_S = 55;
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
  public readonly capacity: number;
  private buf: Float64Array;
  private head = 0;
  private count = 0;
  constructor(capacity: number) {
    this.capacity = capacity;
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
  private f0: number;
  private q: number;
  private b0 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  private fs = 0;
  constructor(f0: number, q: number) {
    this.f0 = f0;
    this.q = q;
  }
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
  // 200 ms diastolic-resolving sub-windows (40 bins = 8 s) so cardiac SCG above 75 BPM is separated from micro-tremor
  private tremorWindows = new Ring(40);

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
  private swayBrLp1 = 0;
  private swayBrLp2 = 0;

  // Reference frame
  private ref: Vec3 | null = null;
  private autoRef: Vec3 | null = null;
  private e1: Vec3 = [0, 1, 0];
  private e2: Vec3 = [0, 0, 1];

  // Principal breathing axis
  private pc: Vec3 = [1, 0, 0];

  // Rings
  private breathVec = {
    x: new Ring(DS_HZ * SLOW_BREATH_WINDOW_S),
    y: new Ring(DS_HZ * SLOW_BREATH_WINDOW_S),
    z: new Ring(DS_HZ * SLOW_BREATH_WINDOW_S),
    t: new Ring(DS_HZ * SLOW_BREATH_WINDOW_S)
  };
  readonly breathScalar = new Ring(DS_HZ * BREATH_WINDOW_S);
  readonly breathTime = new Ring(DS_HZ * BREATH_WINDOW_S);
  readonly trailPitch = new Ring(TRAIL_HZ * 30);
  readonly trailRoll = new Ring(TRAIL_HZ * 30);
  private swayPitch = new Ring(TRAIL_HZ * SWAY_FREQ_WINDOW_S);
  private swayRoll = new Ring(TRAIL_HZ * SWAY_FREQ_WINDOW_S);
  private swayBreath = new Ring(TRAIL_HZ * SWAY_FREQ_WINDOW_S);
  private swayMoving = new Ring(TRAIL_HZ * SWAY_FREQ_WINDOW_S);
  readonly swayPathPitch = new Ring(TRAIL_HZ * SWAY_AREA_WINDOW_S);
  readonly swayPathRoll = new Ring(TRAIL_HZ * SWAY_AREA_WINDOW_S);
  private swayPathBreath = new Ring(TRAIL_HZ * SWAY_AREA_WINDOW_S);
  private dsMoving = new Ring(DS_HZ * BREATH_WINDOW_S);

  private live = { pitch: 0, roll: 0, tilt: 0, moving: false };
  /** Indices (into breathScalar tail) of detected breath peaks, refreshed by analyze(). */
  breathPeakTimes: number[] = [];
  latestT = 0;

  reset() {
    const keepRef = this.ref;
    Object.assign(this, new BiomechanicsTracker());
    this.ref = keepRef;
    if (this.ref) this.updateBasis();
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

    // Tremor band (4–12 Hz) on magnitude — requires >= 30 Hz sampling.
    // 200 ms sub-windows separate cardiac diastolic pauses from S1/S2 SCG bursts even above 75 BPM.
    if (fs >= 30) {
      this.tremorBp.design(fs);
      const v = this.tremorBp.step(mag);
      this.tremorAcc += v * v;
      this.tremorN++;
      if (s.t - this.tremorWinStart >= 200) {
        if (this.tremorN > 4) this.tremorWindows.push(Math.sqrt(this.tremorAcc / this.tremorN));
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
    const ax = Math.abs(r[0]);
    const ay = Math.abs(r[1]);
    const az = Math.abs(r[2]);
    // Detect dominant resting gravity axis so pitch & roll are NOT swapped 90 deg on real Polar H10:
    // - Polar H10 upright (gravity on X): Y = mediolateral roll, Z = anteroposterior pitch
    // - Standard Y-up / simulator (gravity on Y): X = mediolateral roll, Z = anteroposterior pitch
    // - Supine (gravity on Z): Y = mediolateral roll, X = cranial-caudal pitch
    const rollHelper: Vec3 =
      ax >= ay && ax >= az
        ? [0, 1, 0]
        : ay >= az
          ? [1, 0, 0]
          : [0, 1, 0];
    const proj = dot(rollHelper, r);
    this.e1 = norm([
      rollHelper[0] - proj * r[0],
      rollHelper[1] - proj * r[1],
      rollHelper[2] - proj * r[2]
    ]);
    let e2 = norm(cross(r, this.e1));
    const pitchRef: Vec3 = az > ax && az > ay ? [1, 0, 0] : [0, 0, 1];
    if (dot(e2, pitchRef) < 0) e2 = [-e2[0], -e2[1], -e2[2]];
    this.e2 = e2;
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
    const breathVal = dot(bp, this.pc);
    this.breathVec.x.push(bp[0]);
    this.breathVec.y.push(bp[1]);
    this.breathVec.z.push(bp[2]);
    this.breathVec.t.push(t);
    this.breathScalar.push(breathVal);
    this.breathTime.push(t);
    this.dsMoving.push(moving ? 1 : 0);

    // Sway: pitch/roll (plus parallel breath trace) through two 0.15 Hz poles, decimated to 5 Hz.
    const aS = emaAlpha(0.15, dt);
    const pr: [number, number] = [this.live.pitch, this.live.roll];
    if (!this.swayLp1 || !this.swayLp2) {
      this.swayLp1 = [...pr] as [number, number];
      this.swayLp2 = [...pr] as [number, number];
      this.swayBrLp1 = breathVal;
      this.swayBrLp2 = breathVal;
    }
    for (let k = 0; k < 2; k++) {
      this.swayLp1[k] += aS * (pr[k] - this.swayLp1[k]);
      this.swayLp2[k] += aS * (this.swayLp1[k] - this.swayLp2[k]);
    }
    this.swayBrLp1 += aS * (breathVal - this.swayBrLp1);
    this.swayBrLp2 += aS * (this.swayBrLp1 - this.swayBrLp2);
    if (this.dsCount % (DS_HZ / TRAIL_HZ) === 0 && r) {
      this.trailPitch.push(this.live.pitch);
      this.trailRoll.push(this.live.roll);
      this.swayPitch.push(this.swayLp2[0]);
      this.swayRoll.push(this.swayLp2[1]);
      this.swayBreath.push(this.swayBrLp2);
      this.swayMoving.push(moving ? 1 : 0);
      this.swayPathPitch.push(this.swayLp2[0]);
      this.swayPathRoll.push(this.swayLp2[1]);
      this.swayPathBreath.push(this.swayBrLp2);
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
    this.swayBreath.clear();
    this.swayMoving.clear();
    this.swayPathPitch.clear();
    this.swayPathRoll.clear();
    this.swayPathBreath.clear();
    this.swayLp1 = null;
    this.swayLp2 = null;
    this.swayBrLp1 = 0;
    this.swayBrLp2 = 0;
  }

  get livePose() {
    return this.live;
  }

  private analyzeBreath(): BreathEstimate {
    const n = this.breathVec.x.length;
    const empty: BreathEstimate = { rateBpm: null, depthMg: null, regularity: null, confidence: 0 };
    if (n < DS_HZ * 10) return empty;

    // Principal axis of the band-passed 3-axis signal (power iteration on covariance).
    const w = n;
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
    const times = this.breathVec.t.tail(w);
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
    // The last half minute of breaths, or the last three when breathing is slower than that shows
    const recent = peaks.filter(p => p.t >= times[w - 1] - BREATH_WINDOW_S * 1000);
    const breaths = recent.length >= 3 ? recent : peaks.slice(-3);
    const intervals: number[] = [];
    for (let i = 1; i < breaths.length; i++) {
      const d = (breaths[i].t - breaths[i - 1].t) / 1000;
      if (d >= 1.5 && d <= 15) intervals.push(d);
    }
    if (intervals.length < 2) return { ...empty, confidence: 0.15 };
    const sorted = [...intervals].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const mean = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    const cv = Math.sqrt(intervals.reduce((a, b) => a + (b - mean) ** 2, 0) / intervals.length) / (mean || 1);
    const meanPeak = breaths.reduce((a, p) => a + p.v, 0) / breaths.length;
    const meanTrough = troughs.length ? troughs.reduce((a, b) => a + b, 0) / troughs.length : -meanPeak;

    const movingFrac = this.dsMoving.tail(w).reduce((a, b) => a + b, 0) / w;
    const durationOk = w >= DS_HZ * 20 ? 1 : w / (DS_HZ * 20);
    // Four breaths, or 20 s of them: slow breathing shows only two whole breaths in that time
    const seen = Math.min(1, Math.max(intervals.length / 4, (mean * intervals.length) / 20));
    const confidence = clamp(seen * durationOk * (movingFrac < 0.2 ? 1 : 0.2), 0, 1);
    return {
      rateBpm: 60 / median,
      depthMg: (meanPeak - meanTrough) * 1000,
      regularity: clamp(1 - cv, 0, 1),
      confidence
    };
  }

  private analyzeSway(breath: BreathEstimate): SwayEstimate {
    const empty: SwayEstimate = { areaDeg2: null, pathDegPerSec: null, peakHz: null, mayerLocked: false, ellipse: null, confidence: 0 };
    const nA = this.swayPathPitch.length;
    if (nA < TRAIL_HZ * 10) return empty;
    const pRaw = this.swayPathPitch.tail(nA);
    const rRaw = this.swayPathRoll.tail(nA);
    const bRaw = this.swayPathBreath.tail(nA);

    let mp = 0;
    let mr = 0;
    let mb = 0;
    for (let i = 0; i < nA; i++) {
      mp += pRaw[i];
      mr += rRaw[i];
      mb += bRaw[i];
    }
    mp /= nA;
    mr /= nA;
    mb /= nA;

    // Orthogonal projection: strip 0.08–0.15 Hz chest-wall respiration bleed from postural sway
    let bVar = 0;
    let covPb = 0;
    let covRb = 0;
    for (let i = 0; i < nA; i++) {
      const db = bRaw[i] - mb;
      bVar += db * db;
      covPb += (pRaw[i] - mp) * db;
      covRb += (rRaw[i] - mr) * db;
    }
    const betaP = bVar > 1e-10 ? covPb / bVar : 0;
    const betaR = bVar > 1e-10 ? covRb / bVar : 0;
    const p = new Array<number>(nA);
    const r = new Array<number>(nA);
    let spp = 0;
    let srr = 0;
    let spr = 0;
    let path = 0;
    for (let i = 0; i < nA; i++) {
      const db = bRaw[i] - mb;
      const dp = pRaw[i] - mp - betaP * db;
      const dr = rRaw[i] - mr - betaR * db;
      p[i] = dp;
      r[i] = dr;
      spp += dp * dp;
      srr += dr * dr;
      spr += dp * dr;
      if (i > 0) path += Math.hypot(dp - p[i - 1], dr - r[i - 1]);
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

    // Dominant non-respiratory slow-sway frequency via Goertzel scan on respiration-residualized principal axis.
    const nF = this.swayPitch.length;
    let peakHz: number | null = null;
    let prominence = 0;
    if (nF >= TRAIL_HZ * 40) {
      const fp = this.swayPitch.tail(nF);
      const fr = this.swayRoll.tail(nF);
      const fb = this.swayBreath.tail(nF);
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      let mProj = 0;
      let mFb = 0;
      const projRaw = new Array<number>(nF);
      for (let i = 0; i < nF; i++) {
        projRaw[i] = fr[i] * ca + fp[i] * sa;
        mProj += projRaw[i];
        mFb += fb[i];
      }
      mProj /= nF;
      mFb /= nF;
      let fbVar = 0;
      let fbCov = 0;
      for (let i = 0; i < nF; i++) {
        const db = fb[i] - mFb;
        fbVar += db * db;
        fbCov += (projRaw[i] - mProj) * db;
      }
      const betaProj = fbVar > 1e-10 ? fbCov / fbVar : 0;
      const proj = new Array<number>(nF);
      for (let i = 0; i < nF; i++) {
        proj[i] = projRaw[i] - mProj - betaProj * (fb[i] - mFb);
      }
      let best = 0;
      let sum = 0;
      let bins = 0;
      for (let f = 0.02; f <= 0.150001; f += 0.005) {
        let re = 0;
        let im = 0;
        for (let i = 0; i < nF; i++) {
          const ph = (2 * Math.PI * f * i) / TRAIL_HZ;
          const v = proj[i];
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

    // Gate mayerLocked so paced slow respiration in 0.08–0.15 Hz cannot mimic Mayer-wave sway
    const breathHz = breath.rateBpm !== null && breath.confidence >= 0.45 ? breath.rateBpm / 60 : null;
    const breathConfounded =
      breathHz !== null && peakHz !== null && Math.abs(peakHz - breathHz) <= 0.025;

    const movingFrac = this.swayMoving.tail(nA).reduce((a, b) => a + b, 0) / nA;
    const confidence = clamp((nA / (TRAIL_HZ * SWAY_AREA_WINDOW_S)) * (movingFrac < 0.2 ? 1 : 0.2), 0, 1);
    return {
      areaDeg2: area,
      pathDegPerSec: path / (nA / TRAIL_HZ),
      peakHz: prominence > 2 ? peakHz : null,
      mayerLocked:
        !breathConfounded &&
        prominence > 2.5 &&
        peakHz !== null &&
        peakHz >= 0.08 &&
        peakHz <= 0.12 &&
        confidence > 0.8,
      ellipse,
      confidence
    };
  }

  private tremorFloor(): number | null {
    const n = this.tremorWindows.length;
    if (n < 12) return null;
    const sorted = this.tremorWindows.tail(n).sort((a, b) => a - b);
    // 15th percentile of 200 ms bins selects cardiac-quiet diastolic pauses above 75 BPM
    return sorted[Math.floor(n * 0.15)] * 1000;
  }

  private settledPosture(breathBpm: number | null): BiomechSnapshot['posture'] {
    const { pitch, roll, tilt } = this.live;
    const breathSec = breathBpm ? clamp(60 / breathBpm, 3, 12) : 5;
    const p = this.trailPitch.tail(Math.round(breathSec * TRAIL_HZ));
    const r = this.trailRoll.tail(p.length);
    // Lying down against an upright reference is no wobble around it
    if (p.length === 0 || tilt > 60) return { pitchDeg: pitch, rollDeg: roll, tiltDeg: tilt };
    const pitchDeg = p.reduce((a, v) => a + v, 0) / p.length;
    const rollDeg = r.reduce((a, v) => a + v, 0) / r.length;
    const lean = Math.hypot(Math.sin(pitchDeg / DEG), Math.sin(rollDeg / DEG));
    return { pitchDeg, rollDeg, tiltDeg: Math.asin(Math.min(1, lean)) * DEG };
  }

  analyze(): BiomechSnapshot {
    const hasData = this.dsCount > DS_HZ;
    const breath = this.analyzeBreath();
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
      posture: this.settledPosture(breath.rateBpm),
      breath,
      sway: this.analyzeSway(breath),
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
    return Array.isArray(parsed)
      ? parsed.filter(
          (r: unknown): r is StillnessSessionRecord =>
            Boolean(r) &&
            typeof r === 'object' &&
            typeof (r as StillnessSessionRecord).timestamp === 'number' &&
            Number.isFinite((r as StillnessSessionRecord).timestamp)
        )
      : [];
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
    .map(r => (r && typeof r === 'object' ? r.swayAreaDeg2 : null))
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  if (vals.length < 2) return null;
  return vals[Math.floor(vals.length / 2)];
}
