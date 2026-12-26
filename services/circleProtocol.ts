/**
 * Wire format for a heart circle: what one device tells another, how incoming
 * messages are checked, and how two device clocks are lined up.
 *
 * Pure functions with no browser dependencies (see tests/circleProtocol.test.ts).
 * All time stamps are milliseconds from `circleNow()` on the device that made them.
 */

export const CIRCLE_VERSION = 1;
export const CIRCLE_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CIRCLE_CODE_LENGTH = 8;
export const CIRCLE_RR_MIN_MS = 320;
export const CIRCLE_RR_MAX_MS = 1800;
export const CIRCLE_MAX_BATCH = 8;
export const CIRCLE_BACKFILL_BEATS = 160;
export const CIRCLE_NAME_MAX = 24;
/** Longest believable silence between two batches before the rhythm counts as broken. */
export const CIRCLE_MAX_GAP_MS = 3000;

export type HeartSource = 'strap' | 'camera' | 'demo' | 'none';

export interface HeartState {
  v: 1;
  name: string;
  source: HeartSource;
  bpm: number;
  coherence01: number;
  lastBeatAt: number;
  updatedAt: number;
}

export interface BeatBatch {
  v: 1;
  /** Changes whenever the sender's rhythm restarts, so old and new beats never join up. */
  stream: number;
  seq: number;
  source: HeartSource;
  lastBeatAt: number;
  rr: number[];
}

export type CircleRequest = { v: 1; kind: 'clock' } | { v: 1; kind: 'backfill' };

/** Monotonic wall clock: immune to the system clock being adjusted mid-session. */
export const circleNow = (): number => performance.timeOrigin + performance.now();

// ---- Room codes -----------------------------------------------------------------------

export function createCircleCode(
  fill: (bytes: Uint8Array) => Uint8Array = bytes => crypto.getRandomValues(bytes)
): string {
  const n = CIRCLE_CODE_ALPHABET.length;
  const limit = 256 - (256 % n); // reject the uneven tail so every letter is equally likely
  let code = '';
  const bytes = new Uint8Array(16);
  while (code.length < CIRCLE_CODE_LENGTH) {
    fill(bytes);
    for (const b of bytes) {
      if (b < limit && code.length < CIRCLE_CODE_LENGTH) code += CIRCLE_CODE_ALPHABET[b % n];
    }
  }
  return code;
}

/** Accepts lower case, spaces and dashes. Returns the bare 8 characters, or null. */
export function parseCircleCode(text: string): string | null {
  const code = text.toUpperCase().replace(/[\s-]/g, '');
  if (code.length !== CIRCLE_CODE_LENGTH) return null;
  for (const ch of code) if (!CIRCLE_CODE_ALPHABET.includes(ch)) return null;
  return code;
}

export const formatCircleCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;

// ---- Validation -----------------------------------------------------------------------

const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const isTime = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0;
const isSource = (x: unknown): x is HeartSource =>
  x === 'strap' || x === 'camera' || x === 'demo' || x === 'none';
const isCount = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;
const isRr = (x: unknown): x is number =>
  typeof x === 'number' && x >= CIRCLE_RR_MIN_MS && x <= CIRCLE_RR_MAX_MS;

export function cleanCircleName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return Array.from(raw.replace(/[\p{C}\p{Z}]+/gu, ' ').trim()).slice(0, CIRCLE_NAME_MAX).join('');
}

export function parseHeartState(raw: unknown): HeartState | null {
  if (!isRecord(raw) || raw.v !== CIRCLE_VERSION || !isSource(raw.source)) return null;
  const { bpm, coherence01, lastBeatAt, updatedAt } = raw;
  if (typeof bpm !== 'number' || !(bpm >= 0 && bpm <= 260)) return null;
  if (typeof coherence01 !== 'number' || !(coherence01 >= 0 && coherence01 <= 1)) return null;
  if (typeof lastBeatAt !== 'number' || !Number.isFinite(lastBeatAt) || lastBeatAt < 0) return null;
  if (!isTime(updatedAt)) return null;
  return { v: 1, name: cleanCircleName(raw.name), source: raw.source, bpm, coherence01, lastBeatAt, updatedAt };
}

export function parseBeatBatch(raw: unknown, maxBeats = CIRCLE_MAX_BATCH): BeatBatch | null {
  if (!isRecord(raw) || raw.v !== CIRCLE_VERSION || !isSource(raw.source)) return null;
  const { stream, seq, lastBeatAt, rr } = raw;
  if (!isCount(stream) || !isCount(seq) || !isTime(lastBeatAt)) return null;
  if (!Array.isArray(rr) || rr.length === 0 || rr.length > maxBeats || !rr.every(isRr)) return null;
  return { v: 1, stream, seq, source: raw.source, lastBeatAt, rr: rr.slice() };
}

export function parseCircleRequest(raw: unknown): CircleRequest | null {
  if (!isRecord(raw) || raw.v !== CIRCLE_VERSION) return null;
  return raw.kind === 'clock' || raw.kind === 'backfill' ? { v: 1, kind: raw.kind } : null;
}

export function parseClockReply(raw: unknown): number | null {
  return isRecord(raw) && isTime(raw.t) ? raw.t : null;
}

// ---- Finding new beats in the app's rolling RR buffer ---------------------------------

/**
 * The app keeps one growing RR array, trimmed from the front once full. Returns the
 * intervals added since `prev`, or `restarted` when the two arrays do not join up.
 */
export function diffRrBuffer(
  prev: readonly number[],
  next: readonly number[]
): { added: number[]; restarted: boolean } {
  if (prev === next || next.length === 0) return { added: [], restarted: next.length === 0 && prev.length > 0 };
  if (prev.length === 0) return { added: next.slice(), restarted: true };
  const matchesAt = (k: number) => {
    const n = Math.min(12, prev.length, next.length - k);
    if (n <= 0) return false;
    for (let i = 1; i <= n; i++) {
      if (prev[prev.length - i] !== next[next.length - k - i]) return false;
    }
    return true;
  };
  // A buffer that is not full yet says exactly how many beats were added.
  const grown = next.length - prev.length;
  if (grown > 0) {
    if (next[0] === prev[0] && matchesAt(grown)) return { added: next.slice(-grown), restarted: false };
  }
  for (let k = 1; k <= CIRCLE_MAX_BATCH * 4 && k < next.length; k++) {
    if (matchesAt(k)) return { added: next.slice(-k), restarted: false };
  }
  return { added: next.slice(), restarted: true };
}

// ---- Clock matching -------------------------------------------------------------------

export interface ClockSample {
  /** Local send time, remote answer time, local receive time (ms). */
  t0: number;
  tRemote: number;
  t1: number;
}

export interface ClockEstimate {
  /** Remote clock minus local clock (ms). */
  offsetMs: number;
  /** Largest possible error of the offset (ms). */
  errorMs: number;
  rttMs: number;
}

const CLOCK_KEEP = 8;

export class ClockEstimator {
  private samples: ClockEstimate[] = [];

  add({ t0, tRemote, t1 }: ClockSample): void {
    const rttMs = t1 - t0;
    if (!Number.isFinite(tRemote) || !(rttMs >= 0)) return;
    const sample = { offsetMs: tRemote - (t0 + t1) / 2, errorMs: rttMs / 2, rttMs };
    // A device that slept has a new offset. Older samples that contradict this one are void.
    this.samples = this.samples.filter(
      s => Math.abs(s.offsetMs - sample.offsetMs) <= s.errorMs + sample.errorMs + 5
    );
    this.samples.push(sample);
    if (this.samples.length > CLOCK_KEEP) this.samples.shift();
  }

  get(): ClockEstimate | null {
    let best: ClockEstimate | null = null;
    for (const s of this.samples) if (!best || s.rttMs <= best.rttMs) best = s;
    return best;
  }

  /** Round trip of the newest sample, for display. */
  latestRttMs(): number | null {
    return this.samples.length > 0 ? this.samples[this.samples.length - 1].rttMs : null;
  }

  toLocalTime(remoteMs: number): number | null {
    const e = this.get();
    return e ? remoteMs - e.offsetMs : null;
  }
}
