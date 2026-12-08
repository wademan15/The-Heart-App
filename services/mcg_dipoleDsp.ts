/**
 * Pure Biophysics, Forward Dipole Modeling, SQI Gating, and Geometry DSP
 * for the 3D Cardio-Magnetic (MCG) Dipole & Wave-Physics Explorer (`mcg_dipole`).
 *
 * Strictly pure TypeScript (zero DOM / React / Three.js imports) so all physics,
 * forward ECG-to-dipole projection, SQI guards, warmup state, and coordinate
 * transforms can be unit tested directly under Node.
 */

export type McgExplorerMode = 'MCG_DIPOLE' | 'WAVE_PHYSICS';
export type McgMotionMode = 'CALM' | 'STILL';

export interface EcgSample {
  i: number;
  v: number;
}

export interface AccSample {
  t: number;
  x: number;
  y: number;
  z: number;
}

export interface SensorSpec {
  key: 'squid' | 'opm' | 'fluxgate' | 'phone';
  name: string;
  shortName: string;
  floorPt: number;
  /** High-contrast stroke/text color on dark backgrounds. */
  color: string;
  /** High-contrast stroke/text color on light backgrounds. */
  lightColor: string;
  /** Hex integer for Three.js materials. */
  hex: number;
  note: string;
}

export interface SensorReachSpec extends SensorSpec {
  reachCm: number | null;
}

export interface FormattedField {
  value: string;
  unit: 'fT' | 'pT' | 'nT';
  spoken: string;
}

export interface DipoleFieldMetrics {
  b0Pt: number;
  fieldPt: number;
  fieldFt: number;
  formatted: FormattedField;
  kneePct: number;
  probeIn: number;
  sensorReach: SensorReachSpec[];
  detectingHere: SensorReachSpec[];
  vsMeg: number;
  earthLog: number;
  phoneRatioLog: number;
}

export interface EcgDipoleFrame {
  valid: boolean;
  sampleCount: number;
  lastI: number;
  meanV: number;
  maxAbs: number;
  envelope: number;
  estimatedRWaveMv: number;
  traceCount: number;
}

export interface RespiratoryTiltResult {
  tiltRad: number;
  source: 'ACC' | 'PACER' | 'RESP_RATE' | 'NONE';
}

export type McgSqiReason = 'NONE' | 'EPOCH_REJECTED' | 'HIGH_ARTIFACT';

export interface McgSqiGate {
  gated: boolean;
  reason: McgSqiReason;
  artifactPct: number;
}

export type McgSignalMode = 'LIVE_ECG' | 'WARMING_UP' | 'HR_ONLY' | 'REFERENCE';

export interface McgSignalSourceState {
  mode: McgSignalMode;
  isSimulated: boolean;
  warmupPct: number;
  effectiveBpm: number;
  hasLiveBpm: boolean;
  /** All magnetic field outputs are derived models (ECG/HR -> dipole), never direct MCG hardware. */
  provenanceKind: 'MODEL';
}

export interface ProbeAudioParams {
  carrierHz: number;
  harmonicHz: number;
  filterHz: number;
  pulseGain: number;
}

/* ------------------------------------------------------------------------- */
/* Physical constants                                                        */
/* ------------------------------------------------------------------------- */

/** Distance from myocardial dipole center to the anterior chest wall (cm). */
export const R0_CM = 5.0;
/** Bentov Fig. 19 near-field knee (cm, ~4 inches). */
export const KNEE_CM = 10;
export const PROBE_MIN_CM = 5;
export const PROBE_MAX_CM = 150;
/** 3D scene scale: one scene unit equals this many centimetres. */
export const CM_PER_UNIT = 25;
/** Typical cortical MEG signal (fT). */
export const MEG_REF_FT = 75;
/** Earth's geomagnetic field (pT; ~50 uT). */
export const EARTH_PT = 5e7;
/** Mean frontal-plane heart electrical axis (~55 deg below horizontal, toward left). */
export const HEART_AXIS_TILT_RAD = 0.62;
/** Normative resting Lead-I/chest-strap R-wave amplitude reference (mV). */
export const REF_CARRIER_AMP_MV = 1.15;
/** Reference resting heart rate used strictly in illustrative reference mode (BPM). */
export const REF_BPM = 64;

/** Minimum ECG ring-buffer samples needed for stable detrended forward dipole projection. */
export const ECG_MIN_LIVE_SAMPLES = 64;
/** Maximum ECG timestamp idle window before stream is considered stale (ms). */
export const ECG_STALE_MS = 3500;
/** Minimum 3-axis ACC samples for detrended thoracic respiratory axis tilt. */
export const ACC_MIN_TILT_SAMPLES = 48;
/** SQI beat-artifact threshold above which live dipole amplitude scaling holds last clean value. */
export const MCG_ARTIFACT_GATE_THRESHOLD = 0.20;

/** Practical single-beat detection floors (shielded room for SQUID/OPM). */
export const SENSORS: readonly SensorSpec[] = [
  {
    key: 'squid',
    name: 'SQUID (shielded room)',
    shortName: 'SQUID',
    floorPt: 0.002,
    color: '#a78bfa',
    lightColor: '#6d28d9',
    hex: 0xa78bfa,
    note: '~2 fT'
  },
  {
    key: 'opm',
    name: 'Optically-pumped magnetometer',
    shortName: 'OPM',
    floorPt: 0.01,
    color: '#34d399',
    lightColor: '#047857',
    hex: 0x34d399,
    note: '~10 fT'
  },
  {
    key: 'fluxgate',
    name: 'Fluxgate',
    shortName: 'Fluxgate',
    floorPt: 100,
    color: '#fbbf24',
    lightColor: '#b45309',
    hex: 0xfbbf24,
    note: '~100 pT'
  },
  {
    key: 'phone',
    name: 'Phone magnetometer',
    shortName: 'Phone',
    floorPt: 1e5,
    color: '#f87171',
    lightColor: '#b91c1c',
    hex: 0xf87171,
    note: '~0.1 uT'
  }
] as const;

/* ------------------------------------------------------------------------- */
/* Dipole field equations                                                    */
/* ------------------------------------------------------------------------- */

/** Peak R-wave field at the chest wall, scaled from live R-wave amplitude (pT). */
export function peakChestFieldPt(rWaveMv: number): number {
  const effectiveMv =
    Number.isFinite(rWaveMv) && rWaveMv > 0.1 ? rWaveMv : REF_CARRIER_AMP_MV;
  const ampScale = Math.max(0.4, Math.min(2.2, effectiveMv / REF_CARRIER_AMP_MV));
  return 50 * ampScale; // ~50 pT at anterior chest wall (Baule & McFee; SQUID MCG norms)
}

/** Inverse-cube magnetic dipole attenuation B(r) = B0 * (r0 / r)^3 (pT). */
export function fieldAtPt(distanceCm: number, b0Pt: number): number {
  if (!Number.isFinite(b0Pt) || b0Pt <= 0) return 0;
  const r = Number.isFinite(distanceCm) ? Math.max(R0_CM, distanceCm) : R0_CM;
  return b0Pt * Math.pow(R0_CM / r, 3);
}

/** Bentov Fig. 19 two-zone capacitive coupling curve (sharp knee near 10 cm, tail past 45 cm). */
export function bentovBoundaryPct(distanceCm: number): number {
  const d = Number.isFinite(distanceCm) ? distanceCm : R0_CM;
  const nearZone = 82 * Math.exp(-Math.max(0, d - 3) / 6.5);
  const farTail = 18 * Math.exp(-Math.max(0, d - 3) / 28);
  return Math.max(0.5, Math.min(100, nearZone + farTail));
}

/** Farthest distance (cm) at which a sensor floor still resolves peak B(r); null if never. */
export function maxDetectCm(floorPt: number, b0Pt: number): number | null {
  if (!Number.isFinite(floorPt) || floorPt <= 0) return null;
  if (!Number.isFinite(b0Pt) || b0Pt <= floorPt) return null;
  return R0_CM * Math.cbrt(b0Pt / floorPt);
}

const gauss = (x: number, mu: number, sig: number): number =>
  Math.exp(-0.5 * ((x - mu) / sig) ** 2);

/**
 * Synthetic normalized magnetocardiogram (P-QRS-T) vs. seconds since beat onset.
 * Timing is in absolute seconds so QRS width remains physiological at any heart rate.
 */
export function mcgWaveform(tSec: number): number {
  if (!Number.isFinite(tSec) || tSec < 0) return 0;
  return (
    0.1 * gauss(tSec, 0.08, 0.022) -
    0.1 * gauss(tSec, 0.185, 0.008) +
    1.0 * gauss(tSec, 0.2, 0.01) -
    0.22 * gauss(tSec, 0.222, 0.009) +
    0.32 * gauss(tSec, 0.42, 0.042)
  );
}

/** Format magnetic flux density in picotesla into SI fT / pT / nT display and speech strings. */
export function formatField(pt: number): FormattedField {
  const safePt = Number.isFinite(pt) && pt > 0 ? pt : 0;
  if (safePt >= 1000) {
    const nt = safePt / 1000;
    return {
      value: nt.toFixed(nt >= 10000 ? 0 : 1),
      unit: 'nT',
      spoken: `${nt.toFixed(1)} nanotesla`
    };
  }
  if (safePt >= 1) {
    return {
      value: safePt >= 10 ? safePt.toFixed(1) : safePt.toFixed(2),
      unit: 'pT',
      spoken: `${safePt.toFixed(1)} picotesla`
    };
  }
  const ft = safePt * 1000;
  return {
    value: ft >= 10 ? ft.toFixed(0) : ft.toFixed(1),
    unit: 'fT',
    spoken: `${ft.toFixed(0)} femtotesla`
  };
}

/** Compute the complete derived dipole telemetry bundle at `probeCm` for `carrierAmpMv`. */
export function computeDipoleMetrics(probeCm: number, carrierAmpMv: number): DipoleFieldMetrics {
  const clampedProbe = Number.isFinite(probeCm)
    ? Math.max(PROBE_MIN_CM, Math.min(PROBE_MAX_CM, probeCm))
    : KNEE_CM;
  const b0Pt = peakChestFieldPt(carrierAmpMv);
  const fieldPt = fieldAtPt(clampedProbe, b0Pt);
  const fieldFt = fieldPt * 1000;
  const formatted = formatField(fieldPt);
  const kneePct = bentovBoundaryPct(clampedProbe);
  const probeIn = clampedProbe / 2.54;
  const sensorReach: SensorReachSpec[] = SENSORS.map(s => ({
    ...s,
    reachCm: maxDetectCm(s.floorPt, b0Pt)
  }));
  const detectingHere = sensorReach.filter(s => fieldPt > s.floorPt);
  const vsMeg = fieldFt / MEG_REF_FT;
  const earthLog = Math.round(Math.log10(EARTH_PT / Math.max(1e-6, fieldPt)));
  const phoneRatioLog = Math.round(Math.log10(SENSORS[3].floorPt / Math.max(1e-6, b0Pt)));

  return {
    b0Pt,
    fieldPt,
    fieldFt,
    formatted,
    kneePct,
    probeIn,
    sensorReach,
    detectingHere,
    vsMeg,
    earthLog,
    phoneRatioLog
  };
}

/* ------------------------------------------------------------------------- */
/* Cached ECG / ACC forward modeling DSP                                     */
/* ------------------------------------------------------------------------- */

/**
 * Extract detrended, normalized forward-dipole ECG frame and optional extremum-preserving
 * trace projection for 60 fps canvas rendering. Designed to be cached per ECG packet
 * advance rather than re-scanned every animation frame.
 */
export function extractEcgDipoleFrame(
  buf: readonly EcgSample[] | null | undefined,
  outTrace?: Float32Array,
  traceCols?: number
): EcgDipoleFrame {
  if (!buf || buf.length < ECG_MIN_LIVE_SAMPLES) {
    return {
      valid: false,
      sampleCount: buf?.length ?? 0,
      lastI: buf && buf.length > 0 && Number.isFinite(buf[buf.length - 1].i) ? buf[buf.length - 1].i : -1,
      meanV: 0,
      maxAbs: 0.2,
      envelope: 0,
      estimatedRWaveMv: 0,
      traceCount: 0
    };
  }

  const n = buf.length;
  const win = Math.min(480, n);
  const start = n - win;

  let sum = 0;
  let finiteCount = 0;
  for (let k = start; k < n; k++) {
    const v = buf[k].v;
    if (Number.isFinite(v)) {
      sum += v;
      finiteCount++;
    }
  }
  if (finiteCount < ECG_MIN_LIVE_SAMPLES) {
    return {
      valid: false,
      sampleCount: finiteCount,
      lastI: Number.isFinite(buf[n - 1].i) ? buf[n - 1].i : -1,
      meanV: 0,
      maxAbs: 0.2,
      envelope: 0,
      estimatedRWaveMv: 0,
      traceCount: 0
    };
  }

  const meanV = sum / finiteCount;
  let rawMaxAbs = 0;
  for (let k = start; k < n; k++) {
    const v = buf[k].v;
    if (!Number.isFinite(v)) continue;
    const a = Math.abs(v - meanV);
    if (a > rawMaxAbs) rawMaxAbs = a;
  }
  const maxAbs = Math.max(0.2, rawMaxAbs);

  // Instantaneous dipole excitation envelope from the most recent finite sample
  let latestV = meanV;
  for (let k = n - 1; k >= start; k--) {
    if (Number.isFinite(buf[k].v)) {
      latestV = buf[k].v;
      break;
    }
  }
  const envelope = Math.min(1, (Math.abs(latestV - meanV) / maxAbs) * 1.15);

  // Extremum-preserving projection onto fixed screen-space columns so narrow QRS peaks never flatten
  let traceCount = 0;
  if (outTrace) {
    const cols = Math.max(2, Math.min(outTrace.length, traceCols ?? outTrace.length));
    traceCount = cols;
    if (win >= cols) {
      for (let c = 0; c < cols; c++) {
        const i0 = start + Math.floor((c / cols) * win);
        const i1 = Math.min(n, start + Math.max(i0 - start + 1, Math.floor(((c + 1) / cols) * win)));
        let chosen = 0;
        let bestAbs = -1;
        for (let k = i0; k < i1; k++) {
          const v = buf[k].v;
          if (!Number.isFinite(v)) continue;
          const norm = (v - meanV) / maxAbs;
          const absNorm = Math.abs(norm);
          if (absNorm > bestAbs) {
            bestAbs = absNorm;
            chosen = norm;
          }
        }
        outTrace[c] = Math.max(-1.1, Math.min(1.15, chosen));
      }
    } else {
      for (let c = 0; c < cols; c++) {
        const pos = (c / (cols - 1)) * (win - 1);
        const idx0 = Math.floor(pos);
        const idx1 = Math.min(win - 1, idx0 + 1);
        const frac = pos - idx0;
        const v0 = Number.isFinite(buf[start + idx0].v) ? buf[start + idx0].v : meanV;
        const v1 = Number.isFinite(buf[start + idx1].v) ? buf[start + idx1].v : meanV;
        const norm = (v0 + (v1 - v0) * frac - meanV) / maxAbs;
        outTrace[c] = Math.max(-1.1, Math.min(1.15, norm));
      }
    }
  }

  return {
    valid: true,
    sampleCount: n,
    lastI: Number.isFinite(buf[n - 1].i) ? buf[n - 1].i : -1,
    meanV,
    maxAbs,
    envelope,
    estimatedRWaveMv: rawMaxAbs,
    traceCount
  };
}

/** Fill a Float32Array with the canonical synthetic QRS vector loop (used on reset / fallback). */
export function buildSyntheticVectorLoop(out: Float32Array, vertexCount: number): void {
  const n = Math.min(vertexCount, Math.floor(out.length / 3));
  if (n < 2) return;
  for (let i = 0; i < n; i++) {
    const a = (i / (n - 1)) * Math.PI * 2;
    const x = 0.1 + Math.cos(a) * 0.16;
    const y = -0.42 + Math.sin(a) * 0.38;
    out[i * 3] = x * Math.cos(0.25) - y * Math.sin(0.25) * 0.2;
    out[i * 3 + 1] = y;
    out[i * 3 + 2] = Math.sin(a) * 0.06;
  }
}

/**
 * Populate a 3D delay-embedded 1D ECG phase-space loop `(dV/dt, -V(t), V(t-tau))`.
 * Returns false if buffer has too few samples (leaving caller to restore synthetic loop).
 */
export function buildEcgVectorLoop(
  buf: readonly EcgSample[] | null | undefined,
  meanV: number,
  maxAbs: number,
  out: Float32Array,
  vertexCount: number,
  tau = 4
): boolean {
  if (!buf || buf.length < vertexCount + tau + 2) return false;
  const safeMax = Number.isFinite(maxAbs) && maxAbs > 0 ? maxAbs : 0.2;
  const safeMean = Number.isFinite(meanV) ? meanV : 0;
  const n = Math.min(vertexCount, Math.floor(out.length / 3));
  if (n < 2) return false;

  const baseIdx = buf.length - n;
  for (let i = 0; i < n; i++) {
    const idx = baseIdx + i;
    const raw0 = buf[idx].v;
    const rawPrev = buf[Math.max(0, idx - 1)].v;
    const rawLag = buf[Math.max(0, idx - tau)].v;
    const v0 = Number.isFinite(raw0) ? (raw0 - safeMean) / safeMax : 0;
    const vPrev = Number.isFinite(rawPrev) ? (rawPrev - safeMean) / safeMax : v0;
    const vLag = Number.isFinite(rawLag) ? (rawLag - safeMean) / safeMax : v0;
    const dv = (v0 - vPrev) * 2.2;
    out[i * 3] = Math.max(-0.45, Math.min(0.45, dv * 0.32));
    out[i * 3 + 1] = -0.32 - Math.max(-0.55, Math.min(0.65, v0 * 0.48));
    out[i * 3 + 2] = Math.max(-0.28, Math.min(0.28, vLag * 0.24));
  }
  return true;
}

/**
 * Compute anatomical diaphragmatic cardiac dipole tilt (approx +/- 5 degrees).
 * Priority: live 3-axis ACC chest excursion -> central Breath Pacer orb -> respRate sinusoid.
 */
export function computeRespiratoryAxisTiltRad(params: {
  acc?: readonly AccSample[] | null;
  respRateBpm?: number;
  breathPhaseRad?: number;
  dockedOrbScale?: number | null;
}): RespiratoryTiltResult {
  const { acc, respRateBpm = 0, breathPhaseRad = 0, dockedOrbScale = null } = params;

  if (acc && acc.length >= ACC_MIN_TILT_SAMPLES) {
    const an = acc.length;
    const tFirst = acc[0].t;
    const tLast = acc[an - 1].t;
    const dtSpan = tLast - tFirst;
    const fsEst =
      an > 2 && Number.isFinite(dtSpan) && dtSpan > 50
        ? Math.max(20, Math.min(400, ((an - 1) * 1000) / dtSpan))
        : 200;
    const span = Math.min(an, Math.max(200, Math.round(fsEst * 15)));
    let zSum = 0;
    let zCount = 0;
    for (let k = an - span; k < an; k++) {
      if (Number.isFinite(acc[k].z)) {
        zSum += acc[k].z;
        zCount++;
      }
    }
    if (zCount >= ACC_MIN_TILT_SAMPLES) {
      const zMean = zSum / zCount;
      const rSpan = Math.min(an, Math.max(8, Math.round(fsEst * 0.15)));
      let zRecentSum = 0;
      let zRecentCount = 0;
      for (let k = an - rSpan; k < an; k++) {
        if (Number.isFinite(acc[k].z)) {
          zRecentSum += acc[k].z;
          zRecentCount++;
        }
      }
      if (zRecentCount > 0) {
        const zDev = Math.max(-0.08, Math.min(0.08, zRecentSum / zRecentCount - zMean));
        return { tiltRad: (zDev / 0.08) * 0.085, source: 'ACC' };
      }
    }
  }

  if (dockedOrbScale !== null && Number.isFinite(dockedOrbScale)) {
    // Docked breath pacer orb spans ~0.28 (empty) to 1.0 (full inhale)
    const centered = Math.max(-1, Math.min(1, ((dockedOrbScale - 0.28) / 0.72) * 2 - 1));
    return { tiltRad: centered * 0.075, source: 'PACER' };
  }

  if (Number.isFinite(respRateBpm) && respRateBpm > 3 && respRateBpm < 35) {
    const phase = Number.isFinite(breathPhaseRad) ? breathPhaseRad : 0;
    return { tiltRad: Math.sin(phase) * 0.075, source: 'RESP_RATE' };
  }

  return { tiltRad: 0, source: 'NONE' };
}

/* ------------------------------------------------------------------------- */
/* SQI gate, warmup & provenance resolution                                  */
/* ------------------------------------------------------------------------- */

/** Evaluate signal quality gate: triggers on rejected epoch or beat artifact rate > 20%. */
export function evaluateMcgSqiGate(params: {
  epochRejected?: boolean;
  artifactRate?: number;
}): McgSqiGate {
  const safeRate =
    typeof params.artifactRate === 'number' && Number.isFinite(params.artifactRate)
      ? Math.max(0, Math.min(1, params.artifactRate))
      : 0;
  const artifactPct = Math.round(safeRate * 100);

  if (params.epochRejected) {
    return { gated: true, reason: 'EPOCH_REJECTED', artifactPct };
  }
  if (safeRate > MCG_ARTIFACT_GATE_THRESHOLD) {
    return { gated: true, reason: 'HIGH_ARTIFACT', artifactPct };
  }
  return { gated: false, reason: 'NONE', artifactPct };
}

/**
 * Determine honest input provenance and warmup state for the MCG dipole model.
 * Prevents simulated data or disconnected fallbacks from ever posing as live hardware.
 */
export function resolveMcgSignalSource(params: {
  isConnected?: boolean;
  isSimulating?: boolean;
  ecgSampleCount: number;
  ecgFresh: boolean;
  bpm: number;
}): McgSignalSourceState {
  const isSimulated = Boolean(params.isSimulating);
  const explicitlyDisconnected = params.isConnected === false && !isSimulated;
  const validBpm = Number.isFinite(params.bpm) && params.bpm > 30 && params.bpm < 220;

  if (explicitlyDisconnected) {
    return {
      mode: 'REFERENCE',
      isSimulated: false,
      warmupPct: 0,
      effectiveBpm: REF_BPM,
      hasLiveBpm: false,
      provenanceKind: 'MODEL'
    };
  }

  if (params.ecgFresh && params.ecgSampleCount >= ECG_MIN_LIVE_SAMPLES) {
    return {
      mode: 'LIVE_ECG',
      isSimulated,
      warmupPct: 100,
      effectiveBpm: validBpm ? params.bpm : REF_BPM,
      hasLiveBpm: validBpm,
      provenanceKind: 'MODEL'
    };
  }

  if (params.ecgFresh && params.ecgSampleCount > 0 && params.ecgSampleCount < ECG_MIN_LIVE_SAMPLES) {
    return {
      mode: 'WARMING_UP',
      isSimulated,
      warmupPct: Math.max(1, Math.min(99, Math.round((params.ecgSampleCount / ECG_MIN_LIVE_SAMPLES) * 100))),
      effectiveBpm: validBpm ? params.bpm : REF_BPM,
      hasLiveBpm: validBpm,
      provenanceKind: 'MODEL'
    };
  }

  if (validBpm) {
    return {
      mode: 'HR_ONLY',
      isSimulated,
      warmupPct: 100,
      effectiveBpm: params.bpm,
      hasLiveBpm: true,
      provenanceKind: 'MODEL'
    };
  }

  if (params.isConnected === true) {
    return {
      mode: 'WARMING_UP',
      isSimulated: false,
      warmupPct: 0,
      effectiveBpm: REF_BPM,
      hasLiveBpm: false,
      provenanceKind: 'MODEL'
    };
  }

  return {
    mode: 'REFERENCE',
    isSimulated,
    warmupPct: 0,
    effectiveBpm: REF_BPM,
    hasLiveBpm: false,
    provenanceKind: 'MODEL'
  };
}

/** Real-hardware-only persistence guard (never persist during simulation, disconnect, or SQI gate). */
export function canPersistMcgData(params: {
  isConnected?: boolean;
  isSimulating?: boolean;
  sqiGated?: boolean;
}): boolean {
  return params.isConnected === true && !params.isSimulating && !params.sqiGated;
}

/* ------------------------------------------------------------------------- */
/* Log-log attenuation chart geometry                                        */
/* ------------------------------------------------------------------------- */

export const CHART_PAD = { l: 48, r: 40, t: 14, b: 22 } as const;
export const Y_LOG_MIN = -0.5; // log10 fT (~0.316 fT)
export const Y_LOG_MAX = 6; // log10 fT (1 nT)
export const X_LOG_MIN = Math.log10(PROBE_MIN_CM);
export const X_LOG_MAX = Math.log10(PROBE_MAX_CM);

export const Y_TICKS: readonly { log: number; label: string }[] = [
  { log: 0, label: '1 fT' },
  { log: 1, label: '10 fT' },
  { log: 2, label: '100 fT' },
  { log: 3, label: '1 pT' },
  { log: 4, label: '10 pT' },
  { log: 5, label: '100 pT' },
  { log: 6, label: '1 nT' }
] as const;

export const X_TICKS_WIDE: readonly number[] = [5, 10, 20, 50, 100, 150];
export const X_TICKS_COMPACT: readonly number[] = [5, 10, 20, 50, 150];

export function chartXForCm(cm: number, w: number): number {
  const safeCm = Math.max(PROBE_MIN_CM, Math.min(PROBE_MAX_CM, Number.isFinite(cm) ? cm : R0_CM));
  const f = (Math.log10(safeCm) - X_LOG_MIN) / (X_LOG_MAX - X_LOG_MIN);
  return CHART_PAD.l + f * Math.max(1, w - CHART_PAD.l - CHART_PAD.r);
}

export function chartCmForX(x: number, w: number): number {
  const f = (x - CHART_PAD.l) / Math.max(1, w - CHART_PAD.l - CHART_PAD.r);
  const cm = Math.pow(10, X_LOG_MIN + Math.max(0, Math.min(1, f)) * (X_LOG_MAX - X_LOG_MIN));
  return Math.round(Math.max(PROBE_MIN_CM, Math.min(PROBE_MAX_CM, cm)));
}

export function chartYForFt(ft: number, h: number): number {
  const f = (Math.log10(Math.max(1e-3, Number.isFinite(ft) ? ft : 1e-3)) - Y_LOG_MIN) / (Y_LOG_MAX - Y_LOG_MIN);
  return h - CHART_PAD.b - f * Math.max(1, h - CHART_PAD.t - CHART_PAD.b);
}

export function chartYForPct(pct: number, h: number): number {
  const clamped = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0;
  return h - CHART_PAD.b - (clamped / 100) * Math.max(1, h - CHART_PAD.t - CHART_PAD.b);
}

/* ------------------------------------------------------------------------- */
/* Acoustic proximity mapping                                                */
/* ------------------------------------------------------------------------- */

/**
 * Pure acoustic mapping from modeled magnetic field strength (fT) and beat envelope
 * to warm harmonic drone parameters for opt-in audio exploration.
 */
export function computeProbeAudioParams(
  fieldFt: number,
  envelope: number,
  explorerMode: McgExplorerMode
): ProbeAudioParams {
  const safeEnv = Number.isFinite(envelope) ? Math.max(0, Math.min(1, envelope)) : 0.3;
  if (explorerMode === 'WAVE_PHYSICS') {
    return {
      carrierHz: 162,
      harmonicHz: 243,
      filterHz: 420,
      pulseGain: 0.9
    };
  }
  const safeFt = Number.isFinite(fieldFt) && fieldFt > 0 ? fieldFt : 1;
  // Normalize log10(fT) across [0..5] (1 fT .. 100 pT)
  const norm = Math.max(0, Math.min(1, Math.log10(Math.max(1, safeFt)) / 5));
  const carrierHz = 110 + norm * 146; // 110 Hz (far) -> 256 Hz (chest wall)
  const harmonicHz = carrierHz * 1.5; // consonant perfect fifth
  const filterHz = 260 + norm * 420 + safeEnv * 140;
  const pulseGain = 0.78 + 0.34 * safeEnv;
  return { carrierHz, harmonicHz, filterHz, pulseGain };
}
