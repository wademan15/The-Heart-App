/**
 * Puts the person's own beats on the picture of the heart. The picture knows one beat, in its own
 * milliseconds from the R peak; every real beat is stretched onto it so that each valve shuts on the
 * screen, and in the sound, at the moment it was measured to shut.
 */

/** The picture's own beat: mitral shuts, aortic opens, aortic shuts, mitral opens. */
export const MC = 28;
export const AO = 62;
export const AC = 371;
export const MO = 430;
/** The picture's beat starts this long before the R peak, with the atria topping up. */
const LEAD_IN = 180;
const CYCLE = 950;
/** A quiet moment between beats, where the picture rests when no beat arrives. */
export const REST_MS = 700;

export const ramp = (from: number, to: number, x: number): number => {
  const f = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return f * f * (3 - 2 * f);
};

/** When the valves move after the R peak, in real milliseconds. */
export interface ValveTimes {
  mc: number;
  ao: number;
  ac: number;
}

/** Usual times for this heart rate, until the person's own are measured (Weissler's ejection time). */
export function usualValveTimes(bpm: number | null): ValveTimes {
  const ejection = 413 - 1.7 * Math.max(40, Math.min(150, bpm ?? 65));
  return { mc: 25, ao: 65, ac: 65 + ejection };
}

/** The person's own times where they were measured, usual ones where not. */
export function valveTimesOf(m: {
  bpm: number | null;
  pepMs: number | null;
  ivctMs: number | null;
  lvetMs: number | null;
}): ValveTimes {
  const usual = usualValveTimes(m.bpm);
  const ao = m.pepMs ?? usual.ao;
  return {
    mc: m.ivctMs !== null ? ao - m.ivctMs : ao - (usual.ao - usual.mc),
    ao,
    ac: ao + (m.lvetMs ?? usual.ac - usual.ao)
  };
}

const typicalGap = (beats: readonly number[]): number => {
  const gaps: number[] = [];
  for (let i = Math.max(1, beats.length - 12); i < beats.length; i++) {
    const d = beats[i] - beats[i - 1];
    if (d > 300 && d < 2000) gaps.push(d);
  }
  gaps.sort((a, b) => a - b);
  return gaps.length ? gaps[gaps.length >> 1] : 920;
};

/** The place in the picture's beat for a moment of the stream. Rests between beats when none arrives. */
export function pictureMs(at: number, beats: readonly number[], times: ValveTimes): number {
  let k = beats.length - 1;
  while (k >= 0 && beats[k] > at) k--;
  const gap = typicalGap(beats);
  const next = k + 1 < beats.length ? beats[k + 1] : k >= 0 ? beats[k] + gap : Infinity;
  const leadIn = Math.min(LEAD_IN, gap * 0.2);
  if (k + 1 < beats.length && at >= next - leadIn) return ((at - next) / leadIn) * LEAD_IN;
  if (k < 0) return REST_MS;
  const since = at - beats[k];
  if (k === beats.length - 1) {
    if (since > gap * 1.6) return REST_MS;
    if (since >= gap - leadIn) return Math.min(0, ((since - gap) / leadIn) * LEAD_IN);
  }
  const span = Math.min(next - beats[k], gap * 1.6) - leadIn;
  const moReal = Math.min(times.ac + 59, Math.max(times.ac + 8, span - 12));
  const length = Math.max(moReal + 10, span);
  const real = [0, Math.max(4, times.mc), times.ao, times.ac, moReal, length];
  const drawn = [0, MC, AO, AC, MO, CYCLE - LEAD_IN];
  for (let i = 1; i < real.length; i++) {
    if (since <= real[i]) {
      const f = (since - real[i - 1]) / Math.max(1, real[i] - real[i - 1]);
      return drawn[i - 1] + f * (drawn[i] - drawn[i - 1]);
    }
  }
  return drawn[drawn.length - 1];
}

/** The two sounds of the heart between two moments of the stream: valves shutting. */
export function valveSounds(
  from: number,
  to: number,
  beats: readonly number[],
  times: ValveTimes
): { kind: 'lub' | 'dub'; at: number }[] {
  const out: { kind: 'lub' | 'dub'; at: number }[] = [];
  for (const beat of beats) {
    if (beat + times.mc > from && beat + times.mc <= to) out.push({ kind: 'lub', at: beat + times.mc });
    if (beat + times.ac > from && beat + times.ac <= to) out.push({ kind: 'dub', at: beat + times.ac });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** How far the heart should open: it follows how still the chest is, once its beats read clearly. */
export function openTarget(stillness: number, readsClearly: boolean): number {
  return readsClearly ? ramp(38, 74, stillness) : 0;
}

/** Quiet counts from here on. */
export const QUIET_FROM = 0.72;

/** One step toward the target: about six seconds to open, a little less to close. Never a jump. */
export function easeOpen(open: number, target: number, dtSec: number): number {
  const pace = target > open ? 0.5 : 0.7;
  return open + (target - open) * (1 - Math.exp(-pace * Math.max(0, Math.min(0.25, dtSec))));
}

/** From the picture's beat back to real milliseconds after the R peak, for the one-beat strip. */
export function realMs(ms: number, times: ValveTimes): number {
  const drawn = [0, MC, AO, AC, MO];
  const real = [0, times.mc, times.ao, times.ac, times.ac + 59];
  if (ms <= 0) return ms;
  for (let i = 1; i < drawn.length; i++) {
    if (ms <= drawn[i]) return real[i - 1] + ((ms - drawn[i - 1]) / (drawn[i] - drawn[i - 1])) * (real[i] - real[i - 1]);
  }
  return times.ac + 59 + (ms - MO);
}

/** And the other way, for a finger on the strip. */
export function pictureFromReal(ms: number, times: ValveTimes): number {
  if (ms <= 0) return Math.max(-LEAD_IN, ms);
  const drawn = [0, MC, AO, AC, MO];
  const real = [0, times.mc, times.ao, times.ac, times.ac + 59];
  for (let i = 1; i < real.length; i++) {
    if (ms <= real[i]) {
      return drawn[i - 1] + ((ms - real[i - 1]) / Math.max(1, real[i] - real[i - 1])) * (drawn[i] - drawn[i - 1]);
    }
  }
  return Math.min(CYCLE - LEAD_IN, MO + ms - real[4]);
}

export const PICTURE_START = -LEAD_IN;
export const PICTURE_END = CYCLE - LEAD_IN;

/** The picture runs this far behind the sensor, so every beat it shows has already been measured. */
export const PICTURE_LAG_MS = 1200;

/** A steady clock over a stream that arrives in packets. Holds still when the stream does. */
export class StreamClock {
  private cursor = 0;
  private wall = 0;

  at(wallMs: number, latestMs: number): number {
    const dt = Math.max(0, wallMs - this.wall);
    this.wall = wallMs;
    const target = latestMs - PICTURE_LAG_MS;
    if (latestMs <= 0 || Math.abs(target - this.cursor) > 2500) this.cursor = target;
    else this.cursor += dt + (target - this.cursor - dt) * (1 - Math.exp(-dt / 1600));
    this.cursor = Math.min(this.cursor, latestMs - 150);
    return this.cursor;
  }
}

/**
 * How well the heart is tuned in, 0 to 1: the ear and the eye both follow it. The picture opens slowly, so the way in is slow too, but a
 * movement drifts off it at once, exactly as it hides the valves from the sensor.
 */
export function clarityOf(motionMg: number, open: number): number {
  const louder = Math.max(0, Math.min(1, Math.log(Math.max(motionMg, 1) / 12) / Math.log(150 / 12)));
  const way = Math.max(0, Math.min(1, open)) * (1 - louder) ** 1.5;
  return way * way * (3 - 2 * way);
}
