import { useEffect, useRef, useState } from 'react';
import {
  ADVICE_DWELL_MS,
  CalmLabels,
  CalmReadout,
  newerSet,
  ReadoutChange,
  readoutChange,
  wordingOf,
  WORDS_DWELL_MS
} from '../services/calmReadout';

let touchedAt = -Infinity;
let listening = false;

/** Notes when the person last touched, typed or dragged, so that controls answer at once. */
function listenForTouch(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  const note = () => {
    touchedAt = performance.now();
  };
  const noteDrag = (e: PointerEvent) => {
    if (e.buttons !== 0) note();
  };
  const options = { capture: true, passive: true };
  window.addEventListener('pointerdown', note, options);
  window.addEventListener('pointerup', note, options);
  window.addEventListener('pointermove', noteDrag, options);
  window.addEventListener('keydown', note, options);
  window.addEventListener('input', note, options);
}

/**
 * The number, line or group of numbers and lines to show right now. Digits change at most once
 * every two seconds, on the same tick everywhere; words change at once (services/calmReadout.ts).
 * Give it what is printed, not what feeds a live trace, a countdown to act on, or a breathing cue.
 */
export function useCalmReadout<T>(value: T): T {
  return useHeld(value, readoutChange);
}

/** The same for a line of advice, which stays long enough to be read. */
export function useCalmAdvice<T>(advice: T): T {
  return useHeld(advice, readoutChange, ADVICE_DWELL_MS);
}

/**
 * A whole set of measurements as of the last tick, for a panel that only prints them. Nothing in
 * the set is compared, so its words wait for the tick as well (two seconds at most).
 */
export function useCalmSnapshot<T>(measurements: T): T {
  return useHeld(measurements, newerSet);
}

function useHeld<T>(
  value: T,
  compare: (shown: unknown, next: unknown) => ReadoutChange,
  dwellMs = WORDS_DWELL_MS
): T {
  const calm = useRef<CalmReadout<T> | null>(null);
  if (!calm.current) {
    calm.current = new CalmReadout<T>(compare, dwellMs);
    listenForTouch();
  }
  const [looks, lookAgain] = useState(0);
  // Not the wall clock: that one can be set back, and the numbers would stand still until it catches up
  const now = performance.now();
  const shown = calm.current.update(value, now, now - touchedAt);
  const dueAt = calm.current.dueAt;

  // A change that waits is shown when its moment comes, even if nothing else happens by then
  useEffect(() => {
    if (dueAt === null) return;
    const t = window.setTimeout(() => lookAgain(n => n + 1), Math.max(0, dueAt - performance.now()) + 4);
    return () => window.clearTimeout(t);
  }, [dueAt, looks]);

  return shown;
}

/** What a canvas prints for its live numbers: `calm(key, text)` holds each label to the same tick. */
export function useCalmLabels(): (key: string, text: string) => string {
  const calm = useRef<((key: string, text: string) => string) | null>(null);
  if (!calm.current) {
    const labels = new CalmLabels();
    calm.current = (key, text) => {
      const now = performance.now();
      return labels.show(key, text, now, now - touchedAt);
    };
    listenForTouch();
  }
  return calm.current;
}

/** The same line for a screen reader: read out again only when its words change, not its digits. */
export function useSpokenLine(text: string): string {
  const spoken = useRef(text);
  if (wordingOf(spoken.current) !== wordingOf(text)) spoken.current = text;
  return spoken.current;
}
