/**
 * Settled values: shared helpers that keep readouts calm.
 *
 * Live biosignals change on every beat. Showing them raw makes numbers, labels and
 * colours flicker. These helpers give modules three tools:
 *  - emaStep:            exponential smoothing with a time constant (frame-rate independent)
 *  - HysteresisBands:    band labels that only change after crossing a boundary by a margin
 *                        and staying there for a dwell time
 *  - SettledNumber:      smoothed number that is published at most once per interval and
 *                        only when it moved by at least `step`
 *
 * Pure (no React, no DOM) so they can be unit-tested; React hooks live in hooks/useSettled.ts.
 */

/** One exponential-smoothing step. `tauSec` is the time constant; dt and tau in seconds. */
export function emaStep(prev: number, next: number, dtSec: number, tauSec: number): number {
  if (!Number.isFinite(next)) return prev;
  if (!Number.isFinite(prev) || tauSec <= 0) return next;
  const alpha = 1 - Math.exp(-Math.max(0, dtSec) / tauSec);
  return prev + alpha * (next - prev);
}

export interface Band<L extends string = string> {
  /** Lower bound (inclusive) of this band. Bands must be sorted by ascending `min`. */
  min: number;
  label: L;
}

export interface HysteresisOptions {
  /** How far past a boundary the value must go before the band changes. Default 0. */
  margin?: number;
  /** How long (ms) the value must stay in the new band before the change is accepted. Default 0. */
  dwellMs?: number;
}

/** Plain band lookup with no hysteresis. */
export function bandOf<L extends string>(bands: Band<L>[], value: number): L {
  let label = bands[0].label;
  for (const b of bands) {
    if (value >= b.min) label = b.label;
  }
  return label;
}

/**
 * Labels with hysteresis + dwell. Feed it values with `update(value, nowMs)`; read `current`.
 * A change to a higher band needs value >= boundary + margin; to a lower band, value < boundary - margin.
 */
export class HysteresisBands<L extends string = string> {
  private bands: Band<L>[];
  private margin: number;
  private dwellMs: number;
  private currentIdx: number | null = null;
  private pendingIdx: number | null = null;
  private pendingSince = 0;

  constructor(bands: Band<L>[], options: HysteresisOptions = {}) {
    if (bands.length === 0) throw new Error('HysteresisBands needs at least one band');
    this.bands = [...bands].sort((a, b) => a.min - b.min);
    this.margin = Math.max(0, options.margin ?? 0);
    this.dwellMs = Math.max(0, options.dwellMs ?? 0);
  }

  get current(): L | null {
    return this.currentIdx === null ? null : this.bands[this.currentIdx].label;
  }

  private rawIndex(value: number): number {
    let idx = 0;
    for (let i = 0; i < this.bands.length; i++) if (value >= this.bands[i].min) idx = i;
    return idx;
  }

  /** Index the value supports, after applying the margin around the current band. */
  private targetIndex(value: number): number {
    const raw = this.rawIndex(value);
    const cur = this.currentIdx;
    if (cur === null || raw === cur) return raw;
    if (raw > cur) {
      // Moving up: need to clear the next boundary by `margin`
      let idx = cur;
      while (idx + 1 < this.bands.length && value >= this.bands[idx + 1].min + this.margin) idx++;
      return idx;
    }
    // Moving down: need to drop below the current band's floor by `margin`
    let idx = cur;
    while (idx > 0 && value < this.bands[idx].min - this.margin) idx--;
    return idx;
  }

  update(value: number, nowMs: number): L {
    if (!Number.isFinite(value)) return this.current ?? this.bands[0].label;
    if (this.currentIdx === null) {
      this.currentIdx = this.rawIndex(value);
      return this.bands[this.currentIdx].label;
    }
    const target = this.targetIndex(value);
    if (target === this.currentIdx) {
      this.pendingIdx = null;
    } else if (this.pendingIdx !== target) {
      this.pendingIdx = target;
      this.pendingSince = nowMs;
    }
    if (this.pendingIdx !== null && nowMs - this.pendingSince >= this.dwellMs) {
      this.currentIdx = this.pendingIdx;
      this.pendingIdx = null;
    }
    return this.bands[this.currentIdx].label;
  }

  reset(): void {
    this.currentIdx = null;
    this.pendingIdx = null;
  }
}

export interface SettledNumberOptions {
  /** Smoothing time constant in seconds. Default 3. */
  tauSec?: number;
  /** Minimum time between published updates (ms). Default 1000. */
  minIntervalMs?: number;
  /** Only publish when the smoothed value moved at least this much. Default 0. */
  step?: number;
}

/** Smoothed number published at a calm rate. Call `update(raw, nowMs)`; it returns the displayed value. */
export class SettledNumber {
  private tauSec: number;
  private minIntervalMs: number;
  private step: number;
  private smooth = NaN;
  private shown = NaN;
  private lastUpdateMs = 0;
  private lastPublishMs = -Infinity;

  constructor(options: SettledNumberOptions = {}) {
    this.tauSec = options.tauSec ?? 3;
    this.minIntervalMs = options.minIntervalMs ?? 1000;
    this.step = Math.max(0, options.step ?? 0);
  }

  get value(): number {
    return this.shown;
  }

  update(raw: number, nowMs: number): number {
    if (!Number.isFinite(raw)) return this.shown;
    if (!Number.isFinite(this.smooth)) {
      this.smooth = raw;
      this.shown = raw;
      this.lastUpdateMs = nowMs;
      this.lastPublishMs = nowMs;
      return this.shown;
    }
    this.smooth = emaStep(this.smooth, raw, (nowMs - this.lastUpdateMs) / 1000, this.tauSec);
    this.lastUpdateMs = nowMs;
    if (
      nowMs - this.lastPublishMs >= this.minIntervalMs &&
      Math.abs(this.smooth - this.shown) >= this.step
    ) {
      this.shown = this.smooth;
      this.lastPublishMs = nowMs;
    }
    return this.shown;
  }

  reset(): void {
    this.smooth = NaN;
    this.shown = NaN;
  }
}
