import { useEffect, useRef, useState } from 'react';
import { audioArbiter } from '../services/audioArbiter';
import { useCalmReadout } from './useCalmReadout';
import {
  Band,
  HysteresisBands,
  HysteresisOptions,
  SettledNumber,
  SettledNumberOptions
} from '../services/settle';

/**
 * Calm numeric readout: EMA-smoothed and re-rendered at most once per `minIntervalMs`.
 * Use for KPIs that otherwise change on every heartbeat.
 */
export function useSettledNumber(value: number, options: SettledNumberOptions = {}): number {
  const settledRef = useRef<SettledNumber | null>(null);
  if (!settledRef.current) settledRef.current = new SettledNumber(options);
  const [shown, setShown] = useState<number>(() => settledRef.current!.update(value, Date.now()));

  const [recheck, setRecheck] = useState(0);
  const { step = 0, minIntervalMs = 1000 } = options;
  useEffect(() => {
    const next = settledRef.current!.update(value, Date.now());
    if (next !== shown) setShown(next);
    // A value that stops changing is still caught up with
    if (!Number.isFinite(value) || Math.abs(value - next) <= Math.max(step, Math.abs(value) * 0.005)) return;
    const t = window.setTimeout(() => setRecheck(n => n + 1), Math.max(100, minIntervalMs));
    return () => window.clearTimeout(t);
  }, [value, recheck]); // eslint-disable-line react-hooks/exhaustive-deps

  return Number.isFinite(shown) ? shown : value;
}

const WHOLE_BEATS: SettledNumberOptions = { tauSec: 0, minIntervalMs: 0, step: 1 };

/** The heart rate a screen shows: whole beats per minute, at most one change every two seconds. Null without a heart. */
export function useShownHeartRate(bpm: number): number | null {
  const steady = useSettledNumber(bpm > 0 ? bpm : NaN, WHOLE_BEATS);
  return useCalmReadout(bpm > 0 ? Math.round(steady) : null);
}

/**
 * Band label (state name, colour key, …) with hysteresis and dwell time so it doesn't flicker
 * when the value hovers at a boundary. `bands` must be stable (define it outside the component
 * or memoise it).
 */
export function useHysteresisLabel<L extends string>(
  value: number,
  bands: Band<L>[],
  options: HysteresisOptions = {}
): L {
  const hystRef = useRef<HysteresisBands<L> | null>(null);
  const bandsRef = useRef(bands);
  if (!hystRef.current || bandsRef.current !== bands) {
    hystRef.current = new HysteresisBands(bands, options);
    bandsRef.current = bands;
  }
  const label = hystRef.current.update(value, Date.now());
  const [, forceTick] = useState(0);

  // A pending change needs time to pass even if the value stops changing; re-check once the dwell elapses
  useEffect(() => {
    if (!options.dwellMs) return;
    const t = window.setTimeout(() => forceTick(n => n + 1), options.dwellMs + 20);
    return () => window.clearTimeout(t);
  }, [value, options.dwellMs]);

  return label;
}

/** App-wide master mute (absolute: blocks every chime, voice prompt and audio engine). */
export function useMasterMute(): [boolean, (next: boolean) => void] {
  const [muted, setMutedState] = useState<boolean>(() => audioArbiter.isMuted());
  useEffect(() => audioArbiter.subscribeMute(setMutedState), []);
  return [muted, (next: boolean) => audioArbiter.setMuted(next)];
}
