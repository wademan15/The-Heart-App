/**
 * The heart rate a chest strap reports, worked out from its beats.
 *
 * A Polar H10 does not send the rate of the last beat. On its own resting and sleeping recordings
 * (tests/fixtures/polar-h10) the number follows a running average with a 10 s time constant to
 * within about 0.4 bpm, and rounding alone accounts for 0.3. The demo heart reports the same way,
 * so its screens settle and lag exactly as they do on a real strap.
 */
const AVERAGE_SEC = 10;

export class StrapHeartRate {
  private rate = 0;

  /** Takes one beat interval in ms and returns the rate the strap would show, in whole beats per minute. */
  push(rrMs: number): number {
    if (rrMs > 0) {
      const beat = 60_000 / rrMs;
      this.rate = this.rate > 0 ? this.rate + (beat - this.rate) * (1 - Math.exp(-rrMs / 1000 / AVERAGE_SEC)) : beat;
    }
    return Math.round(this.rate);
  }
}
