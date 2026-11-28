import { useEffect, useRef, useState } from 'react';
import { audioArbiter } from '../services/audioArbiter';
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

  useEffect(() => {
    const next = settledRef.current!.update(value, Date.now());
    if (next !== shown) setShown(next);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  return Number.isFinite(shown) ? shown : value;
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
