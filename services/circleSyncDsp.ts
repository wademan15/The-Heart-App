/**
 * Group synchrony for a heart circle.
 *
 * Every heart's RR series goes onto one shared 2 Hz grid in local time, is limited to
 * the 0.04-0.26 Hz rhythm band, and is turned into an instantaneous phase. The Kuramoto
 * order value R is the length of the average phase arrow: 1 when all hearts rise and
 * fall together, near 1/sqrt(N) when N hearts are unrelated, 0 when two are opposite.
 */

import {
  bandAnalytic,
  buildBeatSeries,
  DYADIC_BAND_HZ,
  DYADIC_FS_HZ,
  linearDetrend,
  resampleOnGrid
} from './dyadicSync.ts';
import { DYADIC_MIN_OVERLAP_SEC, rrBufferDurationSec } from './dyadic_syncDsp.ts';

export interface CircleHeart {
  rr: readonly number[];
  /** Local time (ms) of the last beat in `rr`. */
  lastBeatAt: number;
}

export interface CircleSync {
  ready: boolean;
  /** Mean Kuramoto order value over the window, 0..1. */
  r: number;
  /** Mean phase-locking value over all pairs, 0..1. */
  meanPairPlv: number;
  members: number;
  overlapSec: number;
}

export const EMPTY_CIRCLE_SYNC: CircleSync = { ready: false, r: 0, meanPairPlv: 0, members: 0, overlapSec: 0 };

const EDGE_TRIM = 12; // FFT wrap-around, same as the two-heart analysis
const MIN_BAND_BPM = 0.08; // below this a heart has no rhythm to be in phase with

export function computeCircleSync(hearts: readonly CircleHeart[]): CircleSync {
  const members = hearts.length;
  if (members < 2) return { ...EMPTY_CIRCLE_SYNC, members };

  const gridEndMs = Math.min(...hearts.map(h => h.lastBeatAt));
  if (!Number.isFinite(gridEndMs)) return { ...EMPTY_CIRCLE_SYNC, members };
  const startMs = Math.max(...hearts.map(h => h.lastBeatAt - rrBufferDurationSec(h.rr) * 1000));
  const overlapSec = Math.max(0, (gridEndMs - startMs) / 1000);
  if (overlapSec < DYADIC_MIN_OVERLAP_SEC) return { ...EMPTY_CIRCLE_SYNC, members, overlapSec };

  // Only real beats enter the window: 64 s when every heart covers it, otherwise 32 s.
  const count = overlapSec >= 64 ? 128 : 64;
  const phasors: Array<{ re: Float64Array; im: Float64Array }> = [];
  for (const h of hearts) {
    const series = buildBeatSeries(h.rr.slice(-240), (h.lastBeatAt - gridEndMs) / 1000);
    const raw = series && resampleOnGrid(series, 0, count, DYADIC_FS_HZ);
    if (!raw) return { ...EMPTY_CIRCLE_SYNC, members, overlapSec };
    const { re, im } = bandAnalytic(linearDetrend(raw), DYADIC_FS_HZ, DYADIC_BAND_HZ);
    let power = 0;
    for (let i = EDGE_TRIM; i < count - EDGE_TRIM; i++) power += re[i] * re[i] + im[i] * im[i];
    const flat = Math.sqrt(power / (count - 2 * EDGE_TRIM)) < MIN_BAND_BPM;
    for (let i = 0; i < count; i++) {
      const mag = Math.hypot(re[i], im[i]);
      re[i] = flat || mag === 0 ? 0 : re[i] / mag;
      im[i] = flat || mag === 0 ? 0 : im[i] / mag;
    }
    phasors.push({ re, im });
  }

  const samples = count - 2 * EDGE_TRIM;
  let rSum = 0;
  for (let i = EDGE_TRIM; i < count - EDGE_TRIM; i++) {
    let x = 0;
    let y = 0;
    for (const p of phasors) {
      x += p.re[i];
      y += p.im[i];
    }
    rSum += Math.hypot(x, y) / members;
  }

  let plvSum = 0;
  let pairs = 0;
  for (let a = 0; a < members; a++) {
    for (let b = a + 1; b < members; b++) {
      let c = 0;
      let s = 0;
      const A = phasors[a];
      const B = phasors[b];
      for (let i = EDGE_TRIM; i < count - EDGE_TRIM; i++) {
        c += A.re[i] * B.re[i] + A.im[i] * B.im[i];
        s += A.im[i] * B.re[i] - A.re[i] * B.im[i];
      }
      plvSum += Math.hypot(c, s) / samples;
      pairs++;
    }
  }

  return { ready: true, r: rSum / samples, meanPairPlv: plvSum / pairs, members, overlapSec };
}
