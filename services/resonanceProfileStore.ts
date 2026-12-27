/**
 * Shared Personal Resonance Frequency (RF) Profile Store
 * ------------------------------------------------------
 * Single source of truth for the user's calibrated baroreflex resonance pace
 * (typically 4.5–6.5 breaths/min). Sweeps completed in either Mayer Wave or
 * Resonance Tuner publish here so both modules (and Breath Studio) stay in sync.
 *
 * Safe in headless Node/test environments where localStorage is absent.
 */

export interface ResonanceStepSummary {
  rateBpm: number;
  swingBpm: number;
  lockScore: number;
  lfPower: number;
  samples: number;
  composite: number;
}

export interface PersonalResonanceProfile {
  rateBpm: number;
  exhaleRatio?: number;
  source: 'MAYER' | 'RESONANCE_TUNER' | 'MANUAL';
  timestamp: number;
  steps: ResonanceStepSummary[];
}

/** The best pace moves from day to day, so a new check is offered after this long. */
export const PACE_RECHECK_MS = 14 * 24 * 60 * 60 * 1000;

export const isPaceCheckDue = (profile: PersonalResonanceProfile | null, nowMs = Date.now()): boolean =>
  profile !== null && nowMs - profile.timestamp >= PACE_RECHECK_MS;

const CANONICAL_KEY = 'heart.personalResonanceProfile.v1';
const LEGACY_MAYER_KEY = 'heart.mayer.resonanceProfile.v1';

type Listener = (profile: PersonalResonanceProfile | null) => void;

const listeners = new Set<Listener>();
let memoryCache: PersonalResonanceProfile | null | undefined = undefined;

function hasStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage !== null;
  } catch {
    return false;
  }
}

function sanitizeProfile(raw: unknown): PersonalResonanceProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rate = Number(obj.rateBpm);
  if (!Number.isFinite(rate) || rate < 4.0 || rate > 8.0) return null;
  const rawSteps = Array.isArray(obj.steps) ? obj.steps : [];
  const steps: ResonanceStepSummary[] = rawSteps
    .map(s => {
      if (!s || typeof s !== 'object') return null;
      const r = s as Record<string, unknown>;
      const rBpm = Number(r.rateBpm);
      if (!Number.isFinite(rBpm)) return null;
      return {
        rateBpm: rBpm,
        swingBpm: Number.isFinite(Number(r.swingBpm)) ? Number(r.swingBpm) : 0,
        lockScore: Number.isFinite(Number(r.lockScore)) ? Number(r.lockScore) : 0,
        lfPower: Number.isFinite(Number(r.lfPower)) ? Number(r.lfPower) : 0,
        samples: Number.isFinite(Number(r.samples)) ? Number(r.samples) : 0,
        composite: Number.isFinite(Number(r.composite)) ? Number(r.composite) : 0
      };
    })
    .filter((s): s is ResonanceStepSummary => s !== null);

  const src = obj.source;
  const source: PersonalResonanceProfile['source'] =
    src === 'MAYER' || src === 'RESONANCE_TUNER' || src === 'MANUAL' ? src : 'MAYER';

  const exhaleRatio = Number(obj.exhaleRatio);
  const timestamp = Number(obj.timestamp);

  return {
    rateBpm: +rate.toFixed(2),
    exhaleRatio:
      Number.isFinite(exhaleRatio) && exhaleRatio >= 0.4 && exhaleRatio <= 0.75
        ? +exhaleRatio.toFixed(2)
        : undefined,
    source,
    timestamp: Number.isFinite(timestamp) && timestamp > 0 ? timestamp : Date.now(),
    steps
  };
}

export function getPersonalResonanceProfile(): PersonalResonanceProfile | null {
  if (memoryCache !== undefined) return memoryCache;
  if (!hasStorage()) {
    memoryCache = null;
    return null;
  }
  try {
    const primary = localStorage.getItem(CANONICAL_KEY);
    if (primary) {
      const parsed = sanitizeProfile(JSON.parse(primary));
      if (parsed) {
        memoryCache = parsed;
        return parsed;
      }
    }
    // Seamless migration from legacy Mayer-only profile key
    const legacy = localStorage.getItem(LEGACY_MAYER_KEY);
    if (legacy) {
      const parsed = sanitizeProfile(JSON.parse(legacy));
      if (parsed) {
        memoryCache = parsed;
        try {
          localStorage.setItem(CANONICAL_KEY, JSON.stringify(parsed));
        } catch {
          // Ignore storage quota errors
        }
        return parsed;
      }
    }
  } catch {
    // Ignore malformed JSON
  }
  memoryCache = null;
  return null;
}

export function savePersonalResonanceProfile(
  input: PersonalResonanceProfile
): PersonalResonanceProfile | null {
  const clean = sanitizeProfile(input);
  if (!clean) return null;
  memoryCache = clean;
  if (hasStorage()) {
    try {
      const serialized = JSON.stringify(clean);
      localStorage.setItem(CANONICAL_KEY, serialized);
      localStorage.setItem(LEGACY_MAYER_KEY, serialized);
    } catch {
      // Ignore storage quota errors
    }
  }
  listeners.forEach(fn => {
    try {
      fn(clean);
    } catch {
      // Isolate subscriber errors
    }
  });
  return clean;
}

export function clearPersonalResonanceProfile(): void {
  memoryCache = null;
  if (hasStorage()) {
    try {
      localStorage.removeItem(CANONICAL_KEY);
      localStorage.removeItem(LEGACY_MAYER_KEY);
    } catch {
      // Ignore
    }
  }
  listeners.forEach(fn => {
    try {
      fn(null);
    } catch {
      // Ignore
    }
  });
}

export function subscribePersonalResonanceProfile(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
