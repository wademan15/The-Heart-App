/**
 * The Polar H10 takes slow drift out of the ECG inside the strap, before anything is sent. The same
 * filter drags the trace below the line after every heartbeat, so a T wave arrives about a third
 * smaller and ends about 20 ms early.
 *
 * It behaves as a one-pole high-pass, and its corner can be read off a recording: the line between
 * the end of T and the next P is flat in the body, and it is flat again once the right corner is
 * undone. On real recordings of two people that corner is 0.55 Hz and 0.40 to 0.50 Hz.
 */
export const STRAP_CORNER_HZ = 0.5;

/** Below this the body and the strap contact drift on their own, so nothing is brought back there. */
const RESTORE_FROM_HZ = 0.05;

/** Gives the ECG back the slow part that the strap removed. Feed it every sample in order. */
export class StrapFilterUndo {
  private readonly gain: number;
  private readonly keep: number;
  private sum = 0;

  constructor(fs: number) {
    this.gain = (2 * Math.PI * (STRAP_CORNER_HZ - RESTORE_FROM_HZ)) / fs;
    this.keep = Math.exp((-2 * Math.PI * RESTORE_FROM_HZ) / fs);
  }

  process(x: number): number {
    this.sum = this.sum * this.keep + x;
    return x + this.gain * this.sum;
  }
}

/** What the strap does to the ECG, so the demo heart sends the same trace a real strap would. */
export class StrapFilter {
  private readonly keep: number;
  private lastIn: number | null = null;
  private out = 0;

  constructor(fs: number) {
    this.keep = Math.exp((-2 * Math.PI * STRAP_CORNER_HZ) / fs);
  }

  process(x: number): number {
    this.out = this.keep * (this.out + x - (this.lastIn ?? x));
    this.lastIn = x;
    return this.out;
  }
}
