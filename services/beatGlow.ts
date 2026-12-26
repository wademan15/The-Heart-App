/**
 * When the heart last beat, for the rings and halos that beat along with it.
 *
 * A ring on its own timer beats at nobody's rate, so everything that pulses "with the heart"
 * reads this instead: it swells after each beat the app actually receives, and lies still
 * without a heart and while motion is calm.
 */
import { isMotionCalm } from './motionPreference.ts';

const RISE_MS = 110;
let lastBeatMs = -Infinity;

export const noteBeat = (atMs: number = performance.now()): void => {
  lastBeatMs = atMs;
};

/** Milliseconds since the last beat; Infinity when nothing should pulse. */
export const msSinceBeat = (nowMs: number = performance.now()): number =>
  isMotionCalm() ? Infinity : nowMs - lastBeatMs;

/** 0 to 1: swells within about a tenth of a second of a beat and fades before the next one. */
export function beatGlow(nowMs: number = performance.now()): number {
  const x = msSinceBeat(nowMs) / RISE_MS;
  return x > 0 && x < 20 ? x * Math.exp(1 - x) : 0;
}
