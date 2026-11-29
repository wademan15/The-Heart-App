/**
 * Module-local Seismocardiogram (SCG) DSP for the `seismic` instrument.
 *
 * - Ingests only NEW Z-axis accelerometer samples (de-duplicated by timestamp),
 *   so the spectrogram advances with real sample time, not with frame rate.
 * - Measures the true ACC sample rate, so the frequency axis spans 0..fs/2.
 * - Valve-band metrics: 15–45 Hz (S1/S2 closure energy) vs. 1–8 Hz floor
 *   (breathing / body sway / ballistic recoil).
 * - Self-gated beat ensemble: detects the dominant systolic (AO) burst on a
 *   jerk-energy envelope and averages the last beats aligned on it, then marks
 *   MC (mitral closure), AO (aortic opening) and AC (aortic closure).
 *
 * Self-gating is used instead of BLE heart-rate timestamps because those are
 * notification-arrival times (~1 Hz, jittery), not R-peak times.
 */
import { fftRadix2 } from '../../../services/signalProcessing';

export interface AccSample {
  t: number;
  x: number;
  y: number;
  z: number;
}

export const HISTORY_COLS = 140;
export const MAX_BINS = 32;
export const VALVE_LO_HZ = 15;
export const VALVE_HI_HZ = 45;

/** Ensemble window around the AO fiducial, in ms. */
export const ENS_PRE_MS = 150;
export const ENS_POST_MS = 650;
export const ENS_STEP_MS = 5;
export const ENS_POINTS = Math.round((ENS_PRE_MS + ENS_POST_MS) / ENS_STEP_MS) + 1;
const MAX_ENSEMBLE_BEATS = 24;
const KEEP_MS = 32000;

export interface ScgSnapshot {
  hasData: boolean;
  fs: number;
  nyquist: number;
  fftN: number;
  bandSupported: boolean;
  /** 0..1 share of valve-band (15–45 Hz) energy vs. valve + 1–8 Hz floor */
  valveIndex: number;
  /** 0..100: how still the chest is (low motion RMS = high) */
  stillness: number;
  motionRmsMg: number;
  beats: number;
  /** 0..100 mean beat-to-ensemble correlation */
  consistency: number;
  /** MC→AO interval (isovolumic contraction proxy), ms */
  ivctMs: number | null;
  /** AO→AC interval (systolic ejection / S1–S2 proxy), ms */
  lvetMs: number | null;
  /** Pre-ejection period (Q/R→AO in ECG-gated mode or electromechanical delay + IVCT in template mode), ms */
  pepMs: number | null;
  /** PEP/LVET contractility & stroke-volume ratio (normal ~0.28–0.40; lower = stronger contractility) */
  pepLvetRatio: number | null;
  detectionMode: 'TEMPLATE' | 'ECG_GATED';
  bpm: number | null;
  ensemble: Float32Array | null;
  traces: Float32Array[];
  markers: { mc: number | null; ao: number | null; ac: number | null };
  version: number;
}

export const emptySnapshot = (): ScgSnapshot => ({
  hasData: false,
  fs: 0,
  nyquist: 0,
  fftN: 64,
  bandSupported: false,
  valveIndex: 0,
  stillness: 0,
  motionRmsMg: 0,
  beats: 0,
  consistency: 0,
  ivctMs: null,
  lvetMs: null,
  pepMs: null,
  pepLvetRatio: null,
  detectionMode: 'TEMPLATE',
  bpm: null,
  ensemble: null,
  traces: [],
  markers: { mc: null, ao: null, ac: null },
  version: 0
});

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export class ScgAnalyzer {
  private t: number[] = [];
  private z: number[] = [];
  /** absolute index of z[0] */
  private base = 0;
  private lastT = -Infinity;

  fs = 0;
  fftN = 64;
  private nextWinStart = 0; // absolute sample index

  // Spectrogram column ring
  readonly cols: Float32Array[] = Array.from({ length: HISTORY_COLS }, () => new Float32Array(MAX_BINS));
  colCount = 0;
  colHead = 0; // index where the next column is written
  colBins = 32;

  private re = new Float64Array(64);
  private im = new Float64Array(64);
  private hann = new Float64Array(64);
  private prevCol = new Float32Array(MAX_BINS);
  private topLog = -Infinity;
  private floorLog = Infinity;

  private valveEma = 0;
  private hasValveEma = false;

  snapshot: ScgSnapshot = emptySnapshot();

  reset() {
    this.t = [];
    this.z = [];
    this.base = 0;
    this.lastT = -Infinity;
    this.fs = 0;
    this.nextWinStart = 0;
    this.colCount = 0;
    this.colHead = 0;
    this.topLog = -Infinity;
    this.floorLog = Infinity;
    this.prevCol.fill(0);
    this.hasValveEma = false;
    this.valveEma = 0;
    this.snapshot = emptySnapshot();
  }

  /** Pull new samples from the shared ACC buffer. Returns number of new samples. */
  ingest(buf: AccSample[] | null | undefined): number {
    if (!buf || buf.length === 0) return 0;
    let first = buf.length;
    while (first > 0 && buf[first - 1].t > this.lastT) first--;
    let added = 0;
    for (let i = first; i < buf.length; i++) {
      const s = buf[i];
      if (!Number.isFinite(s.t) || !Number.isFinite(s.z) || s.t <= this.lastT) continue;
      const mag = Math.sqrt(s.x * s.x + s.y * s.y + s.z * s.z);
      const scale = mag > 16 ? 1 / 1000 : 1; // Polar mG vs simulator G
      this.t.push(s.t);
      this.z.push(s.z * scale);
      this.lastT = s.t;
      added++;
    }
    // Large gap (stream restart) → start fresh so the time axis stays honest.
    const n = this.t.length;
    if (added > 0 && n - added > 0 && this.t[n - added] - this.t[n - added - 1] > 2000) {
      const keepT = this.t.slice(n - added);
      const keepZ = this.z.slice(n - added);
      const keepLast = this.lastT;
      this.reset();
      this.t = keepT;
      this.z = keepZ;
      this.lastT = keepLast;
    }
    this.trim();
    this.updateRate();
    return added;
  }

  private trim() {
    const n = this.t.length;
    if (n < 2) return;
    const cutoff = this.t[n - 1] - KEEP_MS;
    let k = 0;
    while (k < n && this.t[k] < cutoff) k++;
    if (k > 256) {
      this.t.splice(0, k);
      this.z.splice(0, k);
      this.base += k;
    }
  }

  private updateRate() {
    const n = this.t.length;
    if (n < 20) return;
    const m = Math.min(n, 400);
    const dt = (this.t[n - 1] - this.t[n - m]) / 1000;
    if (dt <= 0) return;
    const est = (m - 1) / dt;
    this.fs = this.fs > 0 ? this.fs * 0.9 + est * 0.1 : est;
    const wantN = this.fs >= 120 ? 64 : 32;
    if (wantN !== this.fftN) {
      this.fftN = wantN;
      this.colCount = 0;
      this.colHead = 0;
      this.prevCol.fill(0);
    }
    if (this.hann.length !== this.fftN || this.hann[1] === 0) {
      this.re = new Float64Array(this.fftN);
      this.im = new Float64Array(this.fftN);
      this.hann = Float64Array.from(
        { length: this.fftN },
        (_, i) => 0.5 * (1 - Math.cos((2 * Math.PI * i) / (this.fftN - 1)))
      );
    }
  }

  /** Compute any spectrogram columns whose windows are now complete. */
  updateSpectrogram(gain: number) {
    const N = this.fftN;
    const hop = N >> 1;
    const end = this.base + this.z.length;
    if (this.fs <= 0 || this.z.length < N) return;
    if (this.nextWinStart < this.base) this.nextWinStart = Math.max(this.base, end - N * 4);
    const bins = N >> 1;
    this.colBins = bins;
    const nyq = this.fs / 2;
    const hzPerBin = nyq / bins;
    const { re, im, hann } = this;

    let guard = 0;
    while (this.nextWinStart + N <= end && guard++ < 64) {
      const off = this.nextWinStart - this.base;
      let mean = 0;
      for (let i = 0; i < N; i++) mean += this.z[off + i];
      mean /= N;
      for (let i = 0; i < N; i++) {
        re[i] = (this.z[off + i] - mean) * hann[i];
        im[i] = 0;
      }
      fftRadix2(re, im);

      const col = this.cols[this.colHead];
      let valveP = 0;
      let lowP = 0;
      let colMax = -Infinity;
      let colMin = Infinity;
      for (let k = 0; k < bins; k++) {
        const p = (re[k] * re[k] + im[k] * im[k]) / (N * N);
        const f = k * hzPerBin;
        if (f >= VALVE_LO_HZ && f <= VALVE_HI_HZ) valveP += p;
        else if (f >= 1 && f <= 8) lowP += p;
        const lp = Math.log10(p + 1e-14);
        col[k] = lp;
        if (k > 0) {
          if (lp > colMax) colMax = lp;
          if (lp < colMin) colMin = lp;
        }
      }
      // Slow auto-ranging (prevents brightness pumping / flashing)
      if (!Number.isFinite(this.topLog)) {
        this.topLog = colMax;
        this.floorLog = colMin;
      } else {
        this.topLog += (colMax - this.topLog) * (colMax > this.topLog ? 0.08 : 0.01);
        this.floorLog += (colMin - this.floorLog) * 0.02;
      }
      const span = Math.max(1.5, this.topLog - this.floorLog);
      const g = Math.log10(gain) * 1.0; // each 2× gain lifts ~0.3 decades
      for (let k = 0; k < bins; k++) {
        const v = clamp01((col[k] - this.floorLog + g) / span);
        // gentle temporal smoothing between adjacent columns
        const sm = this.prevCol[k] * 0.45 + v * 0.55;
        col[k] = sm;
        this.prevCol[k] = sm;
      }
      for (let k = bins; k < MAX_BINS; k++) col[k] = 0;

      if (nyq > VALVE_LO_HZ + 5) {
        const ratio = valveP + lowP > 0 ? valveP / (valveP + lowP) : 0;
        this.valveEma = this.hasValveEma ? this.valveEma * 0.88 + ratio * 0.12 : ratio;
        this.hasValveEma = true;
      }

      this.colHead = (this.colHead + 1) % HISTORY_COLS;
      if (this.colCount < HISTORY_COLS) this.colCount++;
      this.nextWinStart += hop;
    }
  }

  /** Iterate spectrogram columns oldest → newest. */
  forEachColumn(fn: (col: Float32Array, slot: number) => void) {
    const start = (this.colHead - this.colCount + HISTORY_COLS) % HISTORY_COLS;
    const offset = HISTORY_COLS - this.colCount;
    for (let i = 0; i < this.colCount; i++) fn(this.cols[(start + i) % HISTORY_COLS], offset + i);
  }

  /** Recompute stillness + beat ensemble (call ~1 Hz). Supports ECG-gated or template-independent AO/MC mode. */
  updateEnsemble(mode: 'TEMPLATE' | 'ECG_GATED' = 'TEMPLATE', externalPepMs?: number): ScgSnapshot {
    const prev = this.snapshot;
    const n = this.z.length;
    const fs = this.fs;
    const nyq = fs / 2;
    const snap: ScgSnapshot = {
      ...emptySnapshot(),
      fs,
      nyquist: nyq,
      fftN: this.fftN,
      bandSupported: nyq >= VALVE_LO_HZ + 7,
      valveIndex: this.hasValveEma ? this.valveEma : 0,
      detectionMode: mode,
      version: prev.version + 1
    };
    if (n < 40 || fs <= 0) {
      this.snapshot = snap;
      return snap;
    }
    snap.hasData = true;

    const t = this.t;
    const z = this.z;

    // Stillness from last ~1 s motion RMS
    const m = Math.min(n, Math.max(10, Math.round(fs)));
    let mu = 0;
    for (let i = n - m; i < n; i++) mu += z[i];
    mu /= m;
    let ss = 0;
    for (let i = n - m; i < n; i++) ss += (z[i] - mu) * (z[i] - mu);
    const rms = Math.sqrt(ss / m);
    snap.motionRmsMg = rms * 1000;
    const lo = Math.log10(0.012);
    const hi = Math.log10(0.15);
    snap.stillness = Math.round(100 * clamp01(1 - (Math.log10(Math.max(rms, 1e-5)) - lo) / (hi - lo)));

    // Baseline-removed signal: z minus centered ~100 ms moving average
    const half = Math.max(1, Math.round((fs * 0.05)));
    const hp = new Float32Array(n);
    let acc = 0;
    let cnt = 0;
    // running window [i-half, i+half]
    for (let i = 0; i < Math.min(n, half); i++) {
      acc += z[i];
      cnt++;
    }
    for (let i = 0; i < n; i++) {
      const add = i + half;
      if (add < n) {
        acc += z[add];
        cnt++;
      }
      const rem = i - half - 1;
      if (rem >= 0) {
        acc -= z[rem];
        cnt--;
      }
      hp[i] = z[i] - acc / Math.max(1, cnt);
    }

    // Jerk-energy envelope (~40 ms smoothing)
    const env = new Float32Array(n);
    const w = Math.max(2, Math.round(fs * 0.04));
    let es = 0;
    for (let i = 1; i < n; i++) {
      const d = hp[i] - hp[i - 1];
      es += d * d;
      if (i - w >= 1) {
        const d0 = hp[i - w] - hp[i - w - 1];
        es -= d0 * d0;
      }
      env[i] = es / w;
    }

    // Threshold from robust high percentile of envelope
    const sorted = Array.from(env).sort((a, b) => a - b);
    const p98 = sorted[Math.floor(sorted.length * 0.98)] || 0;
    const thr = p98 * 0.3;
    const refr = 450;

    const peaks: number[] = [];
    for (let i = 1; i < n - 1; i++) {
      const v = env[i];
      if (v < thr || v < env[i - 1] || v < env[i + 1]) continue;
      const last = peaks.length ? peaks[peaks.length - 1] : -1;
      if (last >= 0 && t[i] - t[last] < refr) {
        if (v > env[last]) peaks[peaks.length - 1] = i;
      } else {
        peaks.push(i);
      }
    }
    // Refine each fiducial to the max |hp| within ±30 ms (AO is a sharp extremum)
    const fid: number[] = [];
    for (const p of peaks) {
      let best = p;
      let bv = 0;
      for (let j = p; j >= 0 && t[p] - t[j] <= 30; j--) {
        if (Math.abs(hp[j]) > bv) {
          bv = Math.abs(hp[j]);
          best = j;
        }
      }
      for (let j = p; j < n && t[j] - t[p] <= 30; j++) {
        if (Math.abs(hp[j]) > bv) {
          bv = Math.abs(hp[j]);
          best = j;
        }
      }
      fid.push(best);
    }

    // Heart rate from fiducial spacing (median)
    if (fid.length >= 3) {
      const ivs: number[] = [];
      for (let i = 1; i < fid.length; i++) ivs.push(t[fid[i]] - t[fid[i - 1]]);
      ivs.sort((a, b) => a - b);
      const med = ivs[Math.floor(ivs.length / 2)];
      if (med > 300 && med < 2000) snap.bpm = Math.round(60000 / med);
    }

    // Build ensemble
    const tEnd = t[n - 1];
    const tStart = t[0];
    const usable = fid.filter(i => t[i] - ENS_PRE_MS >= tStart && t[i] + ENS_POST_MS <= tEnd).slice(-MAX_ENSEMBLE_BEATS);
    const traces: Float32Array[] = [];
    for (const fi of usable) {
      const tr = new Float32Array(ENS_POINTS);
      const t0 = t[fi] - ENS_PRE_MS;
      let j = fi;
      while (j > 0 && t[j] > t0) j--;
      for (let k = 0; k < ENS_POINTS; k++) {
        const tk = t0 + k * ENS_STEP_MS;
        while (j < n - 2 && t[j + 1] < tk) j++;
        const ta = t[j];
        const tb = t[j + 1];
        const a = tb > ta ? clamp01((tk - ta) / (tb - ta)) : 0;
        tr[k] = hp[j] * (1 - a) + hp[j + 1] * a;
      }
      traces.push(tr);
    }
    snap.beats = traces.length;
    if (traces.length >= 4) {
      const mean = new Float32Array(ENS_POINTS);
      for (const tr of traces) for (let k = 0; k < ENS_POINTS; k++) mean[k] += tr[k];
      for (let k = 0; k < ENS_POINTS; k++) mean[k] /= traces.length;

      // Consistency: mean Pearson r of each beat vs ensemble
      let mm = 0;
      for (let k = 0; k < ENS_POINTS; k++) mm += mean[k];
      mm /= ENS_POINTS;
      let sumR = 0;
      for (const tr of traces) {
        let tm = 0;
        for (let k = 0; k < ENS_POINTS; k++) tm += tr[k];
        tm /= ENS_POINTS;
        let num = 0;
        let da = 0;
        let db = 0;
        for (let k = 0; k < ENS_POINTS; k++) {
          const a = tr[k] - tm;
          const b = mean[k] - mm;
          num += a * b;
          da += a * a;
          db += b * b;
        }
        sumR += da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
      }
      snap.consistency = Math.round(100 * clamp01(sumR / traces.length));

      // Fiducial markers on the ensemble
      const idx = (ms: number) => Math.round((ms + ENS_PRE_MS) / ENS_STEP_MS);
      const argAbs = (a: number, b: number) => {
        let bi = -1;
        let bv = 0;
        for (let k = Math.max(0, a); k <= Math.min(ENS_POINTS - 1, b); k++) {
          const v = Math.abs(mean[k]);
          if (v > bv) {
            bv = v;
            bi = k;
          }
        }
        return { i: bi, v: bv };
      };
      const ao = argAbs(idx(-40), idx(40));
      if (ao.i >= 0) {
        const aoMs = ao.i * ENS_STEP_MS - ENS_PRE_MS;
        const mc = argAbs(idx(aoMs - 130), idx(aoMs - 15));
        const ac = argAbs(idx(aoMs + 200), idx(aoMs + 500));
        snap.markers.ao = ao.i;
        if (mc.i >= 0 && mc.v > ao.v * 0.15) {
          snap.markers.mc = mc.i;
          snap.ivctMs = Math.round((ao.i - mc.i) * ENS_STEP_MS);
        }
        if (ac.i >= 0 && ac.v > ao.v * 0.15) {
          snap.markers.ac = ac.i;
          snap.lvetMs = Math.round((ac.i - ao.i) * ENS_STEP_MS);
        }
        // Compute PEP and PEP/LVET systolic contractility ratio
        const electromechanicalDelayMs = 34; // Q-to-MC delay when ECG-independent
        const derivedPep =
          mode === 'ECG_GATED' && typeof externalPepMs === 'number' && externalPepMs > 30 && externalPepMs < 200
            ? Math.round(externalPepMs)
            : snap.ivctMs !== null
              ? Math.round(snap.ivctMs + electromechanicalDelayMs)
              : null;
        snap.pepMs = derivedPep;
        if (derivedPep !== null && snap.lvetMs !== null && snap.lvetMs > 120) {
          snap.pepLvetRatio = Number((derivedPep / snap.lvetMs).toFixed(3));
        }
      }
      snap.ensemble = mean;
      snap.traces = traces.slice(-12);
    }

    this.snapshot = snap;
    return snap;
  }
}

/** Calm perceptual "ember" colormap LUT (black → violet → rose → amber → cream). */
export const buildEmberLut = (): string[] => {
  const stops: [number, number, number, number][] = [
    [0.0, 5, 8, 15],
    [0.25, 52, 20, 92],
    [0.5, 140, 41, 129],
    [0.7, 222, 73, 104],
    [0.87, 254, 159, 109],
    [1.0, 252, 236, 190]
  ];
  const lut: string[] = [];
  for (let i = 0; i < 64; i++) {
    const v = i / 63;
    let s = 0;
    while (s < stops.length - 2 && v > stops[s + 1][0]) s++;
    const [a, r1, g1, b1] = stops[s];
    const [b, r2, g2, b2] = stops[s + 1];
    const f = (v - a) / (b - a);
    lut.push(
      `rgb(${Math.round(r1 + (r2 - r1) * f)},${Math.round(g1 + (g2 - g1) * f)},${Math.round(b1 + (b2 - b1) * f)})`
    );
  }
  return lut;
};
