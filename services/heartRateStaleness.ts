import type { HeartLinkState } from './heartLink.ts';

/** Matches the app-wide beat staleness window (8 s without fresh beats). */
export const HEART_RATE_STALE_MS = 8_000;

export interface HeartRateFreshnessInput {
  bpm: number;
  lastBeatAtMs: number;
  nowMs: number;
  isConnected: boolean;
  btState: HeartLinkState;
  isSimulating: boolean;
  isReplaying: boolean;
  isPulseTapMode?: boolean;
  /** Beat timestamp recorded at strap dropout; stays set until a newer beat arrives. */
  dropoutBeatAtMs?: number | null;
}

/**
 * Tracks the last beat timestamp seen when a live strap drops out so the heart rate
 * remains dimmed across a reconnect until a genuinely new beat arrives.
 */
export function nextDropoutBeatMark(
  prevMark: number | null,
  state: Pick<
    HeartRateFreshnessInput,
    'bpm' | 'lastBeatAtMs' | 'isConnected' | 'btState' | 'isSimulating' | 'isReplaying' | 'isPulseTapMode'
  >
): number | null {
  if (!Number.isFinite(state.bpm) || state.bpm <= 0) return null;
  if (state.isSimulating || state.isReplaying || state.isPulseTapMode) return null;
  if (state.btState === 'reconnecting' || !state.isConnected) {
    return prevMark ?? state.lastBeatAtMs;
  }
  if (prevMark !== null && state.lastBeatAtMs > prevMark) {
    return null;
  }
  return prevMark;
}

/**
 * True when the displayed heart rate is a stale last reading after a strap dropout
 * or prolonged beat silence. Never dims during demo, replay, pulse tap, normal live beats,
 * or when values have been cleared (`bpm <= 0`).
 */
export function isHeartRateStale(input: HeartRateFreshnessInput): boolean {
  if (!Number.isFinite(input.bpm) || input.bpm <= 0) return false;
  if (input.isSimulating || input.isReplaying || input.isPulseTapMode) return false;
  if (input.btState === 'reconnecting') return true;
  if (!input.isConnected) return true;
  if (
    typeof input.dropoutBeatAtMs === 'number' &&
    input.dropoutBeatAtMs >= 0 &&
    input.lastBeatAtMs <= input.dropoutBeatAtMs
  ) {
    return true;
  }
  if (input.lastBeatAtMs > 0 && input.nowMs - input.lastBeatAtMs > HEART_RATE_STALE_MS) {
    return true;
  }
  return false;
}

export function formatStaleHeartRateAriaLabel(bpm: number | string): string {
  return `${bpm} beats per minute, last reading`;
}
