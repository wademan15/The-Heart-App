/**
 * The heart rate a chest strap reports, worked out from its beats.
 *
 * A Polar H10 does not send the rate of the last beat. On its own resting and sleeping recordings
 * (tests/fixtures/polar-h10) the number follows a running average with a 10 s time constant to
 * within about 0.4 bpm, and rounding alone accounts for 0.3. The demo heart reports the same way,
 * so its screens settle and lag exactly as they do on a real strap.
 */
const AVERAGE_SEC = 10;

/** The running average after one more beat. A rate of 0 means there was no beat before it. */
const withBeat = (rate: number, rrMs: number): number => {
  if (!(rrMs > 0)) return rate;
  const beat = 60_000 / rrMs;
  return rate > 0 ? rate + (beat - rate) * (1 - Math.exp(-rrMs / 1000 / AVERAGE_SEC)) : beat;
};

export class StrapHeartRate {
  private rate = 0;

  /** Takes one beat interval in ms and returns the rate the strap would show, in whole beats per minute. */
  push(rrMs: number): number {
    this.rate = withBeat(this.rate, rrMs);
    return Math.round(this.rate);
  }
}

/** The same average over a run of beat intervals (ms, oldest first), not rounded. Null without a beat. */
export function averagedHeartRate(rrMs: readonly number[]): number | null {
  const rate = rrMs.reduce(withBeat, 0);
  return rate > 0 ? rate : null;
}
