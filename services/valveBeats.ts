import { TYPICAL_QRS_LEAD_MS } from './beatAverage.ts';
import type { ScgDetectionMode } from './seismicDsp.ts';

/**
 * One beat kept from every visit: the averaged tap of that day's heart. Only a real strap adds one,
 * so twelve visits later the row shows how the person's own beat has changed.
 */
export interface KeptBeat {
  at: number;
  quietSec: number;
  /** The averaged beat from 150 ms before the opening tap, 5 ms apart, scaled so that its top is 1. */
  shape: number[];
  /** Height of the top, in mG. */
  topMg: number;
  bpm: number | null;
  pepMs: number | null;
  ivctMs: number | null;
  lvetMs: number | null;
  beats: number;
  /** Which gating mode produced pepMs ('ECG_GATED' = R->AO, 'TEMPLATE' = IVCT + 34 ms from QRS onset). */
  detectionMode?: ScgDetectionMode;
}

/** Normalizes a stored PEP to QRS-onset -> AO regardless of which gating mode recorded it. */
export function pepFromQrsMs(pepMs: number | null, mode?: ScgDetectionMode): number | null {
  if (pepMs === null || !Number.isFinite(pepMs)) return null;
  return mode === 'TEMPLATE' ? pepMs : pepMs + TYPICAL_QRS_LEAD_MS;
}

export const VALVE_BEATS_KEY = 'heart.valveBeats.v1';
const MAX_KEPT = 120;
/** The calm beat is learned from this many visits. */
export const CALM_VISITS = 3;

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isTime = (v: unknown): boolean => v === null || isNumber(v);

export function parseBeats(raw: string | null): KeptBeat[] {
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter((b): b is KeptBeat => {
      const o = b as KeptBeat;
      return (
        Boolean(o) &&
        [o.at, o.quietSec, o.topMg, o.beats].every(isNumber) &&
        [o.bpm, o.pepMs, o.ivctMs, o.lvetMs].every(isTime) &&
        Array.isArray(o.shape) &&
        o.shape.length > 20 &&
        o.shape.every(isNumber)
      );
    }).map(o => ({
      ...o,
      detectionMode: o.detectionMode === 'TEMPLATE' || o.detectionMode === 'ECG_GATED' ? o.detectionMode : undefined
    }));
  } catch {
    return [];
  }
}

export function shapeOf(ensemble: ArrayLike<number>): { shape: number[]; topMg: number } {
  let top = 0;
  for (let k = 0; k < ensemble.length; k++) top = Math.max(top, Math.abs(ensemble[k]));
  return {
    shape: Array.from(ensemble, v => Number((v / (top || 1)).toFixed(3))),
    topMg: Number((top * 1000).toFixed(1))
  };
}

const middle = (values: (number | null)[]): number | null => {
  const s = values.filter(isNumber).sort((a, b) => a - b);
  return s.length >= CALM_VISITS ? s[s.length >> 1] : null;
};

export interface CalmBeat {
  shape: number[];
  bpm: number | null;
  /** Normalized to R -> AO (pepQrsMs - TYPICAL_QRS_LEAD_MS). */
  pepMs: number | null;
  /** Normalized to QRS onset -> AO (consistent across ECG_GATED and TEMPLATE). */
  pepQrsMs: number | null;
  ivctMs: number | null;
  lvetMs: number | null;
}

/** The person's calm beat: the middle of their visits. Null until there are three. */
export function calmBeat(kept: readonly KeptBeat[]): CalmBeat | null {
  if (kept.length < CALM_VISITS) return null;
  const recent = kept.slice(-12);
  const points = Math.min(...recent.map(b => b.shape.length));
  const shape = Array.from({ length: points }, (_, k) => {
    const s = recent.map(b => b.shape[k]).sort((a, b) => a - b);
    return s[s.length >> 1];
  });
  const pepQrsMs = middle(recent.map(b => pepFromQrsMs(b.pepMs, b.detectionMode)));
  return {
    shape,
    bpm: middle(recent.map(b => b.bpm)),
    pepMs: pepQrsMs !== null ? pepQrsMs - TYPICAL_QRS_LEAD_MS : null,
    pepQrsMs,
    ivctMs: middle(recent.map(b => b.ivctMs)),
    lvetMs: middle(recent.map(b => b.lvetMs))
  };
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function loadBeats(storage: Store | null = safeStorage()): KeptBeat[] {
  try {
    return parseBeats(storage?.getItem(VALVE_BEATS_KEY) ?? null);
  } catch {
    return [];
  }
}

/** Adds this visit's beat, or replaces it while the same visit goes on. */
export function keepBeat(beat: KeptBeat, storage: Store | null = safeStorage()): KeptBeat[] {
  const next = [...loadBeats(storage).filter(b => b.at !== beat.at), beat].sort((a, b) => a.at - b.at).slice(-MAX_KEPT);
  try {
    storage?.setItem(VALVE_BEATS_KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the beat still shows until the page closes
  }
  return next;
}

function safeStorage(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
