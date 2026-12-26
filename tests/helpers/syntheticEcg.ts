/**
 * A made-up ECG with known timings, sent through the same filter a Polar H10 applies.
 * Every wave has a definite start and end, so the app's readings can be compared with the truth.
 */
import { StrapFilter } from '../../services/strapFilter.ts';

type PerBeat = number | ((beat: number) => number);
const at = (v: PerBeat, beat: number): number => (typeof v === 'function' ? v(beat) : v);

/** Repeatable noise, so a failure can be reproduced. */
export function gaussianNoise(seed: number): () => number {
  let s = seed;
  const uniform = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
}

const QRS_MS = 90;
const T_FALL_MS = 90;
/** At a QT of 390 ms, the steepest tangent of T meets the baseline this long before the wave ends. */
export const TANGENT_BEFORE_END_MS = T_FALL_MS * (0.5 - 1 / Math.PI);

const bump = (x: number, center: number, rise: number, fall: number): number => {
  const width = x < center ? rise : fall;
  return Math.abs(x - center) < width ? 0.5 * (1 + Math.cos((Math.PI * (x - center)) / width)) : 0;
};

/** Millivolts at `x` ms from the R peak. */
function beatAt(x: number, rMv: number, tMv: number, qtMs: number): number {
  const half = QRS_MS / 2;
  let v = 0;
  if (x > -half && x <= 0) v += rMv * (1 + x / half);
  else if (x > 0 && x < half) v += rMv * (x < 0.6 * half ? 1 - x / (0.5 * half) : -0.2 * ((half - x) / (0.4 * half)));
  // A longer QT is the same ST segment and T wave, stretched from the start of the QRS.
  v += tMv * bump(((x + half) * 390) / qtMs, 390 - T_FALL_MS, 120, T_FALL_MS);
  return v + 0.12 * bump(x, -half - 110, 50, 50);
}

export interface SyntheticEcg {
  samples: { i: number; v: number; hwT: number }[];
  rTimes: number[];
}

export function syntheticEcg(o: {
  beats: number;
  rrMs?: PerBeat;
  qtMs?: PerBeat;
  rMv?: PerBeat;
  tMv?: PerBeat;
  noiseMv?: number;
  seed?: number;
}): SyntheticEcg {
  const noise = gaussianNoise(o.seed ?? 1);
  const start = 1_700_000_000_000;
  const rTimes: number[] = [];
  let t = 800;
  for (let b = 0; b < o.beats; b++) {
    rTimes.push(t);
    t += at(o.rrMs ?? 900, b);
  }
  const strap = new StrapFilter(130);
  const samples: SyntheticEcg['samples'] = [];
  let first = 0;
  for (let k = 0; (k * 1000) / 130 < t; k++) {
    const x = (k * 1000) / 130;
    while (first < rTimes.length - 1 && rTimes[first] + 700 < x) first++;
    let v = 0;
    for (let b = first; b < rTimes.length && rTimes[b] - 400 < x; b++) {
      v += beatAt(x - rTimes[b], at(o.rMv ?? 1.2, b), at(o.tMv ?? 0.3, b), at(o.qtMs ?? 390, b));
    }
    const sent = strap.process(v) + (o.noiseMv ?? 0.01) * noise();
    samples.push({ i: start + x, v: Math.round(sent * 1000) / 1000, hwT: start + x });
  }
  return { samples, rTimes: rTimes.map(r => start + r) };
}

/** Feeds samples to a processor in the strap's packets of 73. */
export function inPackets<T>(samples: readonly T[], packet: (window: T[]) => void): void {
  const ring: T[] = [];
  samples.forEach((s, i) => {
    ring.push(s);
    if ((i + 1) % 73 !== 0) return;
    if (ring.length > 1300) ring.splice(0, ring.length - 1000);
    packet(ring);
  });
}
