/**
 * Autonomic Recovery Hysteresis Engine
 *
 * Turns the per-beat (HR, RMSSD) feed into a smoothed, time-stamped trajectory,
 * tracks a resting baseline, and segments genuine load → recovery episodes.
 *
 * Episode metrics (computed only when an episode exists, never at steady rest):
 *  - HRR30 / HRR60: HR drop (bpm) 30 s / 60 s after peak HR (Cole et al. 1999).
 *  - HR τ / RMSSD τ: time (s) to recover 63 % of the HR drop / RMSSD deficit.
 *  - RMSSD recovery %: share of the vagal deficit regained vs. baseline.
 *  - Elasticity 0–1: ½·(HRR60 ÷ HR rise) + ½·(RMSSD recovery), both clipped to 1.
 *  - Lag index 0–100: shoelace area of the episode loop in baseline-normalised
 *    units (HR: baseline→peak, RMSSD: nadir→baseline), so it is unitless and
 *    comparable across episodes of different size.
 */

export interface TrajPoint {
  t: number; // ms epoch
  hr: number; // bpm (smoothed)
  hrv: number; // RMSSD ms (smoothed)
}

export type HysteresisPhase = 'CALIBRATING' | 'REST' | 'LOAD' | 'RECOVERY';

export interface Baseline {
  hr: number;
  hrv: number;
  hrSd: number;
  hrvSd: number;
  n: number;
}

export interface EpisodeMetrics {
  baseHr: number;
  baseHrv: number;
  peakHr: number;
  nadirHrv: number;
  rise: number;
  hrr30: number | null;
  hrr60: number | null;
  hrTau: number | null;
  hrvTau: number | null;
  /** 0-1.2 share of vagal deficit regained; null while in LOAD or when deficit <= 2 ms. */
  hrvRecovery: number | null;
  /** 0-1 composite elasticity; null while in LOAD or when deficit <= 2 ms. */
  elasticity: number | null;
  /** 0-100 explicit load-vs-recovery branch separation integral; null during unclosed LOAD. */
  lagIndex: number | null;
  /** Signed normalized integral (load minus recovery HRV over HR); positive = classic vagal lag. */
  signedHysteresisArea?: number | null;
  durationLoadS: number;
  durationRecoveryS: number;
}

export interface HysteresisEpisode {
  id: string;
  startedAt: number;
  peakAt: number;
  endedAt: number;
  manual: boolean;
  points: TrajPoint[]; // downsampled, ≤ 160
  metrics: EpisodeMetrics;
}

export interface EngineState {
  traj: TrajPoint[];
  restPool: TrajPoint[];
  baseline: Baseline | null;
  phase: HysteresisPhase;
  episodeStart: number | null;
  peakAt: number | null;
  recoveryStart: number | null;
  manual: boolean;
  phaseSince: number;
  lastRaw: { hr: number; hrv: number } | null;
}

const WINDOW_MS = 10 * 60 * 1000;
const REST_POOL_MS = 3 * 60 * 1000;
const CALIBRATE_MS = 30 * 1000;
const LOAD_RISE_BPM = 10;
const LOAD_SUSTAIN_MS = 5000;
const RECOVERY_DROP_BPM = 3;
const RECOVERY_SUSTAIN_MS = 5000;
const BACK_TO_BASE_BPM = 3;
const BACK_TO_BASE_MS = 20000;
const RECOVERY_TIMEOUT_MS = 5 * 60 * 1000;
const MIN_RISE_FOR_EPISODE = 6;

export const createEngineState = (): EngineState => ({
  traj: [],
  restPool: [],
  baseline: null,
  phase: 'CALIBRATING',
  episodeStart: null,
  peakAt: null,
  recoveryStart: null,
  manual: false,
  phaseSince: Date.now(),
  lastRaw: null
});

const clip = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const meanSd = (vals: number[]) => {
  const n = vals.length;
  if (!n) return { mean: 0, sd: 0 };
  const mean = vals.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
  return { mean, sd };
};

const computeBaseline = (pool: TrajPoint[]): Baseline | null => {
  if (pool.length < 8) return null;
  const h = meanSd(pool.map(p => p.hr));
  const v = meanSd(pool.map(p => p.hrv));
  return { hr: h.mean, hrv: v.mean, hrSd: h.sd, hrvSd: v.sd, n: pool.length };
};

const pointsSince = (traj: TrajPoint[], t0: number) => traj.filter(p => p.t >= t0);

/** Valid raw sample guard. */
export const isValidSample = (hr: number, hrv: number) =>
  Number.isFinite(hr) && Number.isFinite(hrv) && hr > 30 && hr < 220 && hrv >= 0 && hrv < 400;

/**
 * Push one raw (HR, RMSSD) sample. Mutates and returns the state.
 * Returns a completed episode when one closes on this sample.
 */
export function pushSample(
  s: EngineState,
  rawHr: number,
  rawHrv: number,
  now = Date.now()
): HysteresisEpisode | null {
  if (!Number.isFinite(now) || !isValidSample(rawHr, rawHrv)) return null;

  // Gentle EMA smoothing (beat-level jitter would otherwise fake loop area).
  const prev = s.traj[s.traj.length - 1];
  const hr = prev ? prev.hr + 0.25 * (rawHr - prev.hr) : rawHr;
  const hrv = prev ? prev.hrv + 0.3 * (rawHrv - prev.hrv) : rawHrv;
  const pt: TrajPoint = { t: now, hr, hrv };
  s.lastRaw = { hr: rawHr, hrv: rawHrv };
  if (!prev && s.phase === 'CALIBRATING') s.phaseSince = now;
  s.traj.push(pt);
  while (s.traj.length && s.traj[0].t < now - WINDOW_MS) s.traj.shift();

  // Baseline pool only fed while resting / calibrating.
  if (s.phase === 'REST' || s.phase === 'CALIBRATING') {
    s.restPool.push(pt);
    while (s.restPool.length && s.restPool[0].t < now - REST_POOL_MS) s.restPool.shift();
    s.baseline = computeBaseline(s.restPool) ?? s.baseline;
  }

  if (s.phase === 'CALIBRATING') {
    if (now - s.phaseSince >= CALIBRATE_MS && s.baseline) setPhase(s, 'REST', now);
    return null;
  }

  const base = s.baseline;
  if (!base) return null;

  if (s.phase === 'REST') {
    // Sustained rise above baseline → LOAD (backdated to sustain start).
    const recent = pointsSince(s.traj, now - LOAD_SUSTAIN_MS);
    const span = recent.length ? now - recent[0].t : 0;
    if (recent.length >= 3 && span >= LOAD_SUSTAIN_MS * 0.8 && recent.every(p => p.hr > base.hr + LOAD_RISE_BPM)) {
      startLoad(s, recent[0].t, false);
    }
    return null;
  }

  if (s.phase === 'LOAD') {
    const ep = pointsSince(s.traj, s.episodeStart!);
    const peak = ep.reduce((a, b) => (b.hr > a.hr ? b : a), ep[0]);
    s.peakAt = peak.t;
    if (!s.manual) {
      const recent = pointsSince(s.traj, now - RECOVERY_SUSTAIN_MS);
      const span = recent.length ? now - recent[0].t : 0;
      if (recent.length >= 3 && span >= RECOVERY_SUSTAIN_MS * 0.8 && recent.every(p => p.hr < peak.hr - RECOVERY_DROP_BPM)) {
        s.recoveryStart = s.peakAt;
        setPhase(s, 'RECOVERY', now);
      }
    }
    return null;
  }

  if (s.phase === 'RECOVERY') {
    const recent = pointsSince(s.traj, now - BACK_TO_BASE_MS);
    const span = recent.length ? now - recent[0].t : 0;
    const back = recent.length >= 3 && span >= BACK_TO_BASE_MS * 0.8 && recent.every(p => p.hr <= base.hr + BACK_TO_BASE_BPM);
    const timedOut = now - (s.recoveryStart ?? now) > RECOVERY_TIMEOUT_MS;
    if (back || timedOut) return endEpisode(s, now);
  }
  return null;
}

function setPhase(s: EngineState, phase: HysteresisPhase, now: number) {
  s.phase = phase;
  s.phaseSince = now;
}

function startLoad(s: EngineState, t: number, manual: boolean) {
  s.episodeStart = t;
  s.peakAt = t;
  s.recoveryStart = null;
  s.manual = manual;
  setPhase(s, 'LOAD', t);
}

/** Manual "Start Load" (works from REST or CALIBRATING with a baseline). */
export function manualStartLoad(s: EngineState, now = Date.now()) {
  if (!s.baseline) {
    const b = computeBaseline(s.restPool.length ? s.restPool : s.traj.slice(-20));
    if (b) s.baseline = b;
  }
  startLoad(s, now, true);
}

/** Manual "Start Recovery" — recovery measured from the episode's peak HR. */
export function manualStartRecovery(s: EngineState, now = Date.now()) {
  if (s.phase !== 'LOAD') return;
  s.recoveryStart = s.peakAt ?? now;
  setPhase(s, 'RECOVERY', now);
}

/** Manual "End Episode" / auto completion. */
export function endEpisode(s: EngineState, now = Date.now()): HysteresisEpisode | null {
  const start = s.episodeStart;
  const peakAt = s.peakAt;
  const manual = s.manual;
  s.episodeStart = null;
  s.peakAt = null;
  s.recoveryStart = null;
  s.manual = false;
  s.restPool = [];
  setPhase(s, 'CALIBRATING', now);
  // Re-calibrating keeps the previous baseline as a fallback until refreshed.
  if (start == null || peakAt == null || !s.baseline) return null;
  const pts = pointsSince(s.traj, start);
  const metrics = computeEpisodeMetrics(pts, s.baseline, peakAt, now, 'RECOVERY');
  if (!metrics || metrics.rise < MIN_RISE_FOR_EPISODE) return null;
  const actualPeakAt = pts.reduce((a, b) => (b.hr > a.hr ? b : a), pts[0]).t;
  return {
    id: `ep_${start}`,
    startedAt: start,
    peakAt: actualPeakAt,
    endedAt: now,
    manual,
    points: downsample(pts, 160),
    metrics
  };
}

export function downsample(pts: TrajPoint[], max: number): TrajPoint[] {
  if (pts.length <= max) return pts.slice();
  const out: TrajPoint[] = [];
  const step = (pts.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(pts[Math.round(i * step)]);
  return out;
}

const valueAt = (pts: TrajPoint[], t: number): TrajPoint | null => {
  if (!pts.length || pts[pts.length - 1].t < t) return null;
  for (const p of pts) if (p.t >= t) return p;
  return null;
};

const timeToFraction = (
  pts: TrajPoint[],
  t0: number,
  test: (p: TrajPoint) => boolean
): number | null => {
  for (const p of pts) if (p.t >= t0 && test(p)) return (p.t - t0) / 1000;
  return null;
};

/**
 * Interpolate normalized HRV y(x) along a trajectory branch at target normalized HR coordinate `x`.
 * Averages all crossing segments if jitter causes minor non-monotonicity along the branch.
 */
function sampleBranchAtX(branch: { x: number; y: number }[], targetX: number): number | null {
  let sumY = 0;
  let count = 0;
  for (let i = 0; i < branch.length - 1; i++) {
    const a = branch[i];
    const b = branch[i + 1];
    const lo = Math.min(a.x, b.x);
    const hi = Math.max(a.x, b.x);
    if (targetX < lo - 1e-9 || targetX > hi + 1e-9) continue;
    const dx = b.x - a.x;
    if (Math.abs(dx) < 1e-9) {
      sumY += 0.5 * (a.y + b.y);
      count++;
    } else {
      const frac = clip((targetX - a.x) / dx, 0, 1);
      sumY += a.y + (b.y - a.y) * frac;
      count++;
    }
  }
  return count > 0 ? sumY / count : null;
}

/** Live or final metrics for an episode trajectory. */
export function computeEpisodeMetrics(
  rawPts: TrajPoint[],
  base: Baseline,
  _peakAt: number,
  now = Date.now(),
  phase: HysteresisPhase = 'RECOVERY'
): EpisodeMetrics | null {
  const pts = rawPts.filter(
    p => p && Number.isFinite(p.t) && Number.isFinite(p.hr) && Number.isFinite(p.hrv)
  );
  if (
    pts.length < 4 ||
    !base ||
    !Number.isFinite(base.hr) ||
    !Number.isFinite(base.hrv) ||
    !Number.isFinite(now)
  ) {
    return null;
  }
  const peakPt = pts.reduce((a, b) => (b.hr > a.hr ? b : a), pts[0]);
  const peakHr = peakPt.hr;
  const rise = Math.max(0, peakHr - base.hr);
  const post = pts.filter(p => p.t >= peakPt.t);
  const last = pts[pts.length - 1];

  // Align nadirHrv and nadirPt to the exact same post-peak scan (fallback to pts if post empty)
  const nadirPool = post.length > 0 ? post : pts;
  const nadirPt = nadirPool.reduce((a, b) => (b.hrv < a.hrv ? b : a), nadirPool[0]);
  const nadirHrv = nadirPt.hrv;

  const at30 = phase === 'LOAD' ? null : valueAt(post, peakPt.t + 30000);
  const at60 = phase === 'LOAD' ? null : valueAt(post, peakPt.t + 60000);
  const hrr30 = at30 ? peakHr - at30.hr : null;
  const hrr60 = at60 ? peakHr - at60.hr : null;

  const hrTarget = peakHr - 0.632 * rise;
  const hrTau = phase !== 'LOAD' && rise > 1 ? timeToFraction(post, peakPt.t, p => p.hr <= hrTarget) : null;

  const deficit = Math.max(0, base.hrv - nadirHrv);
  const hrvTarget = nadirHrv + 0.632 * deficit;
  const hrvTau = phase !== 'LOAD' && deficit > 2 ? timeToFraction(post, nadirPt.t, p => p.hrv >= hrvTarget) : null;

  // Withhold hrvRecovery and elasticity during LOAD or when RMSSD deficit <= 2 ms (no +0.50 inflation)
  let hrvRecovery: number | null = null;
  let elasticity: number | null = null;
  if (phase !== 'LOAD' && deficit > 2) {
    hrvRecovery = clip((last.hrv - nadirHrv) / deficit, 0, 1.2);
    const hrDropNow = peakHr - last.hr;
    const hrFrac = rise > 1 ? clip((hrr60 ?? hrDropNow) / rise, 0, 1) : 0;
    elasticity = clip(0.5 * hrFrac + 0.5 * Math.min(1, hrvRecovery), 0, 1);
  }

  // Explicit load-branch vs recovery-branch interpolated integral in normalized (HR x HRV) space:
  // Avoids signed figure-8 cancellation and withholds loop area during unclosed LOAD.
  let lagIndex: number | null = null;
  let signedHysteresisArea: number | null = null;
  if (phase !== 'LOAD') {
    const hrSpan = Math.max(4, rise);
    const hrvSpan = Math.max(4, deficit);
    const loadPts = pts
      .filter(p => p.t <= peakPt.t)
      .map(p => ({ x: (p.hr - base.hr) / hrSpan, y: (p.hrv - nadirHrv) / hrvSpan }));
    const recPts = post.map(p => ({ x: (p.hr - base.hr) / hrSpan, y: (p.hrv - nadirHrv) / hrvSpan }));

    if (loadPts.length >= 2 && recPts.length >= 2) {
      let loadMinX = Infinity;
      let loadMaxX = -Infinity;
      for (const p of loadPts) {
        if (p.x < loadMinX) loadMinX = p.x;
        if (p.x > loadMaxX) loadMaxX = p.x;
      }
      let recMinX = Infinity;
      let recMaxX = -Infinity;
      for (const p of recPts) {
        if (p.x < recMinX) recMinX = p.x;
        if (p.x > recMaxX) recMaxX = p.x;
      }
      const uLo = Math.max(loadMinX, recMinX);
      const uHi = Math.min(loadMaxX, recMaxX);
      if (uHi - uLo > 1e-4) {
        const steps = 32;
        const du = (uHi - uLo) / steps;
        let absIntegral = 0;
        let signedIntegral = 0;
        let prevDiff: number | null = null;
        for (let k = 0; k <= steps; k++) {
          const u = uLo + k * du;
          const yL = sampleBranchAtX(loadPts, u);
          const yR = sampleBranchAtX(recPts, u);
          const diff = yL !== null && yR !== null ? yL - yR : null;
          if (prevDiff !== null && diff !== null) {
            absIntegral += 0.5 * (Math.abs(prevDiff) + Math.abs(diff)) * du;
            signedIntegral += 0.5 * (prevDiff + diff) * du;
          }
          prevDiff = diff;
        }
        signedHysteresisArea = signedIntegral;
        // True closed-loop hysteresis requires net signed area rather than symmetric figure-8 cross-ups
        lagIndex = clip((Math.abs(signedIntegral) / 0.5) * 100, 0, 100);
      } else {
        signedHysteresisArea = 0;
        lagIndex = 0;
      }
    }
  }

  return {
    baseHr: base.hr,
    baseHrv: base.hrv,
    peakHr,
    nadirHrv,
    rise,
    hrr30,
    hrr60,
    hrTau,
    hrvTau,
    hrvRecovery,
    elasticity,
    lagIndex,
    signedHysteresisArea,
    durationLoadS: Math.max(0, (peakPt.t - pts[0].t) / 1000),
    durationRecoveryS: phase === 'LOAD' ? 0 : Math.max(0, (now - peakPt.t) / 1000)
  };
}

/** Live metrics for the in-progress episode, if any. */
export function liveEpisodeMetrics(s: EngineState, now = Date.now()): EpisodeMetrics | null {
  if (s.episodeStart == null || !s.baseline || s.peakAt == null) return null;
  return computeEpisodeMetrics(pointsSince(s.traj, s.episodeStart), s.baseline, s.peakAt, now, s.phase);
}

export function currentEpisodePoints(s: EngineState): TrajPoint[] {
  return s.episodeStart == null ? [] : pointsSince(s.traj, s.episodeStart);
}

// ---------------------------------------------------------------------------
// Persistence (last 10 episodes)
// ---------------------------------------------------------------------------

const STORE_KEY = 'heart.hysteresis.episodes.v1';
const GHOST_KEY = 'heart.hysteresis.ghost.v1';
export const MAX_EPISODES = 10;

export function loadEpisodes(): HysteresisEpisode[] {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter(e => e && e.id && Array.isArray(e.points) && e.metrics) : [];
  } catch {
    return [];
  }
}

export function saveEpisodes(eps: HysteresisEpisode[]) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(eps.slice(0, MAX_EPISODES)));
  } catch {
    /* storage unavailable */
  }
}

export function loadGhostId(): string | null {
  try {
    return localStorage.getItem(GHOST_KEY);
  } catch {
    return null;
  }
}

export function saveGhostId(id: string | null) {
  try {
    if (id) localStorage.setItem(GHOST_KEY, id);
    else localStorage.removeItem(GHOST_KEY);
  } catch {
    /* storage unavailable */
  }
}

const n1 = (v: number | null) => (v == null || !Number.isFinite(v) ? '' : v.toFixed(1));
const isoSafe = (ts: number): string =>
  Number.isFinite(ts) && ts >= -8.64e15 && ts <= 8.64e15 ? new Date(ts).toISOString() : '';

export function episodesToCsv(eps: HysteresisEpisode[]): string {
  const head = [
    'started_iso',
    'manual',
    'base_hr',
    'base_rmssd',
    'peak_hr',
    'rise_bpm',
    'nadir_rmssd',
    'hrr30',
    'hrr60',
    'hr_tau_s',
    'rmssd_tau_s',
    'rmssd_recovery_pct',
    'elasticity',
    'lag_index',
    'load_s',
    'recovery_s'
  ].join(',');
  const rows = eps.map(e => {
    const m = e.metrics;
    return [
      isoSafe(e.startedAt),
      e.manual ? 1 : 0,
      n1(m.baseHr),
      n1(m.baseHrv),
      n1(m.peakHr),
      n1(m.rise),
      n1(m.nadirHrv),
      n1(m.hrr30),
      n1(m.hrr60),
      n1(m.hrTau),
      n1(m.hrvTau),
      m.hrvRecovery == null || !Number.isFinite(m.hrvRecovery) ? '' : (m.hrvRecovery * 100).toFixed(0),
      m.elasticity == null || !Number.isFinite(m.elasticity) ? '' : m.elasticity.toFixed(2),
      m.lagIndex == null || !Number.isFinite(m.lagIndex) ? '' : m.lagIndex.toFixed(0),
      Number.isFinite(m.durationLoadS) ? m.durationLoadS.toFixed(0) : '0',
      m.durationRecoveryS.toFixed(0)
    ].join(',');
  });
  return [head, ...rows].join('\n');
}

export function downloadText(filename: string, text: string, mime: string) {
  try {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    /* ignore */
  }
}
