/**
 * Numbers that turn over together.
 *
 * Live heart numbers are worked out again on every beat or sensor packet. Painted that often, a
 * screen counts and flickers without saying anything more. So the digits on a screen change at
 * most once per tick, and all on the same tick, which also means that two places showing the
 * same number always agree. Words (a state, a warning, an instruction) are news and change at
 * once; only a state that hovers on a boundary, and wants to go back to the wording it just
 * left, has to stand for a moment first. While a person is touching the app everything is
 * immediate, so no control ever feels late.
 *
 * Pure (no React, no DOM) so it can be unit-tested; the hook lives in hooks/useCalmReadout.ts.
 */

/** Digits turn over at most once per tick. */
export const CALM_TICK_MS = 2000;
/** A wording stands at least this long before the one it replaced may come back. */
export const WORDS_DWELL_MS = 2000;
/** A line of advice stands long enough to be read before the one it replaced may come back. */
export const ADVICE_DWELL_MS = 6000;
/** For this long after a touch or key press every change is shown at once. */
export const TOUCH_LIVE_MS = 1200;

/** What separates two readouts: nothing, the same words with other digits, or other words. */
export type ReadoutChange = 'same' | 'digits' | 'words';

const NUMBER_IN_TEXT = /[-+\u2212\u00b1]?\d+(?:[.,:]\d+)*/g;

/** The wording of a line with every number left out. */
export function wordingOf(text: string): string {
  return text.replace(NUMBER_IN_TEXT, '#');
}

const isPlain = (v: unknown): v is Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || '$$typeof' in v) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

const worse = (a: ReadoutChange, b: ReadoutChange): ReadoutChange =>
  a === 'words' || b === 'words' ? 'words' : a === 'digits' || b === 'digits' ? 'digits' : 'same';

/** Compares two readouts: a number, a line of text, or an object holding several of them. */
export function readoutChange(shown: unknown, next: unknown): ReadoutChange {
  if (Object.is(shown, next)) return 'same';
  if (typeof shown === 'number' && typeof next === 'number') {
    // A number that appears or disappears is news
    return Number.isFinite(shown) === Number.isFinite(next) ? 'digits' : 'words';
  }
  if (typeof shown === 'string' && typeof next === 'string') {
    return wordingOf(shown) === wordingOf(next) ? 'digits' : 'words';
  }
  if (Array.isArray(shown) && Array.isArray(next)) {
    if (shown.length !== next.length) {
      const numbersOnly = [...shown, ...next].every(v => typeof v === 'number');
      return numbersOnly ? 'digits' : 'words';
    }
    let change: ReadoutChange = 'same';
    for (let i = 0; i < shown.length && change !== 'words'; i++) {
      change = worse(change, readoutChange(shown[i], next[i]));
    }
    return change;
  }
  if (isPlain(shown) && isPlain(next)) {
    let change: ReadoutChange = 'same';
    for (const key of new Set([...Object.keys(shown), ...Object.keys(next)])) {
      change = worse(change, readoutChange(shown[key], next[key]));
      if (change === 'words') break;
    }
    return change;
  }
  // Anything that cannot be compared (a function, a picture) is never held back
  return 'words';
}

/** For a whole set of measurements that is only printed: a newer set is not looked into, just taken over on the tick. */
export function newerSet(shown: unknown, next: unknown): ReadoutChange {
  return Object.is(shown, next) ? 'same' : 'digits';
}

/** Holds one readout. Feed it with `update`; it returns what to show. */
export class CalmReadout<T> {
  private shown: { value: T } | null = null;
  private left: { value: T } | null = null;
  private shownTick = -Infinity;
  private wordsAtMs = -Infinity;
  private dueAtMs: number | null = null;
  private readonly compare: (shown: unknown, next: unknown) => ReadoutChange;
  private readonly dwellMs: number;

  constructor(
    compare: (shown: unknown, next: unknown) => ReadoutChange = readoutChange,
    dwellMs = WORDS_DWELL_MS
  ) {
    this.compare = compare;
    this.dwellMs = dwellMs;
  }

  /** When a change that is being held back may be shown, or null when nothing waits. */
  get dueAt(): number | null {
    return this.dueAtMs;
  }

  update(next: T, nowMs: number, sinceTouchMs = Infinity): T {
    const tick = Math.floor(nowMs / CALM_TICK_MS);
    const held = this.shown;
    this.dueAtMs = null;

    if (!held) {
      this.shown = { value: next };
      this.shownTick = tick;
      this.wordsAtMs = nowMs;
      return next;
    }

    const change = this.compare(held.value, next);
    if (change === 'same') return held.value;
    const touched = sinceTouchMs < TOUCH_LIVE_MS;

    if (change === 'digits') {
      if (!touched && tick <= this.shownTick) {
        this.dueAtMs = (this.shownTick + 1) * CALM_TICK_MS;
        return held.value;
      }
    } else {
      const goingBack = this.left !== null && this.compare(this.left.value, next) !== 'words';
      if (!touched && goingBack && nowMs - this.wordsAtMs < this.dwellMs) {
        this.dueAtMs = this.wordsAtMs + this.dwellMs;
        return held.value;
      }
      this.left = held;
      this.wordsAtMs = nowMs;
    }

    this.shown = { value: next };
    this.shownTick = tick;
    return next;
  }
}

/** The live numbers printed inside one picture, each held to the same tick as the rest of the screen. */
export class CalmLabels {
  private readonly held = new Map<string, CalmReadout<string>>();

  /** The text to print for the label called `key`, now that it would read `text`. */
  show(key: string, text: string, nowMs: number, sinceTouchMs = Infinity): string {
    let label = this.held.get(key);
    if (!label) {
      label = new CalmReadout<string>();
      this.held.set(key, label);
    }
    return label.update(text, nowMs, sinceTouchMs);
  }
}
