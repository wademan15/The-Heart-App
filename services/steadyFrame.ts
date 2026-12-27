import { glide } from './superfluidSpectrum.ts';

/** Room left around a curve when its frame is set: 1.3 times its own swing. */
const HEADROOM = 1.3;
/** The frame is set again once the curve comes this close to its edge... */
const NEAR_EDGE = 0.96;
/** ...or once a well-fitting frame would be less than this share of its height. */
const TOO_ROOMY = 0.6;
/** How fast the curve moves into a new frame, per second. */
const GLIDE_RATE = 2;

/**
 * The vertical frame of a scrolling curve, which stands still while the curve moves inside it.
 *
 * A frame that follows the curve's own middle and size moves the whole picture a little with every
 * breath that enters or leaves the window. This one is set again only when the curve would touch
 * its edge or has become much smaller, and then moves there once, smoothly.
 */
export class SteadyFrame {
  /** The value at the middle of the frame, and how far it reaches above and below. */
  mid = NaN;
  half = NaN;

  private toMid = NaN;
  private toHalf = NaN;
  private readonly minHalf: number;
  private readonly maxHalf: number;

  constructor(minHalf: number, maxHalf: number) {
    this.minHalf = minHalf;
    this.maxHalf = maxHalf;
  }

  reset(): void {
    this.mid = this.half = this.toMid = this.toHalf = NaN;
  }

  /** Give it the lowest and highest value in view, once per drawn frame. */
  fit(lowest: number, highest: number, dtSec: number): void {
    if (!Number.isFinite(lowest) || !Number.isFinite(highest)) return;
    const middle = (lowest + highest) / 2;
    const roomy = Math.max(this.minHalf, Math.min(this.maxHalf, ((highest - lowest) / 2) * HEADROOM));
    const first = !Number.isFinite(this.half);

    const reach = Math.max(highest - this.toMid, this.toMid - lowest);
    if (first || reach > this.toHalf * NEAR_EDGE || roomy < this.toHalf * TOO_ROOMY) {
      this.toMid = middle;
      this.toHalf = roomy;
    }

    // Another person or another source: there is nothing to glide from
    if (first || Math.abs(this.toMid - this.mid) > this.maxHalf) {
      this.mid = this.toMid;
      this.half = this.toHalf;
      return;
    }
    this.mid = glide(this.mid, this.toMid, GLIDE_RATE, dtSec);
    this.half = glide(this.half, this.toHalf, GLIDE_RATE, dtSec);
  }

  /** Where a value sits in the frame: -1 at the bottom, 0 in the middle, 1 at the top. */
  place(value: number): number {
    return Math.max(-1, Math.min(1, (value - this.mid) / this.half));
  }
}
