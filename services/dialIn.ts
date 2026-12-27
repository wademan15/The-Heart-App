/**
 * Only for the private dial-in copy (built with VITE_DIAL_IN=1): real movement for the demo chest, and a
 * history to look back on. The real app never loads this file.
 */
import { shapeOf, VALVE_BEATS_KEY, type KeptBeat } from './valveBeats.ts';
import { JOURNEY_STORAGE_KEY, type JourneyVisit } from './instrumentJourney.ts';

/** How much the demo person moves, 0 to 1. */
export const dialIn = { move: 0 };

let now = 0;
/** Fidgeting and swaying, in g, for the demo's accelerometer. Goes through the same filters a strap's does. */
export function movementAt(tMs: number): { x: number; y: number; z: number } {
  now += (dialIn.move - now) * 0.02;
  if (now < 0.002) return { x: 0, y: 0, z: 0 };
  const t = (tMs % 3_600_000) / 1000;
  const wave = (hz: number, lag: number) => Math.sin(2 * Math.PI * hz * t + lag);
  const restless = 0.55 + 0.45 * wave(0.13, 0.4) * wave(0.31, 1.7);
  const size = 0.16 * now * now * restless;
  return {
    x: size * (wave(1.7, 0) + 0.7 * wave(3.9, 2) + 0.35 * wave(7.3, 1)),
    y: size * (wave(2.3, 1) + 0.6 * wave(5.1, 0.3) + 0.3 * wave(9.1, 2)),
    z: size * (0.8 * wave(1.3, 2.2) + 0.7 * wave(4.4, 1.1) + 0.4 * wave(8.2, 0.6))
  };
}

/** Eleven earlier visits, twice a week, from a made-up person whose heart slows as they learn to sit still. */
export function exampleHistory(at: number): { beats: KeptBeat[]; visits: JourneyVisit[] } {
  const quiet = [34, 52, 48, 71, 90, 84, 118, 141, 133, 176, 205];
  const tap = (ms: number, center: number, width: number) => Math.exp(-(((ms - center) / width) ** 2));
  const beats = quiet.map((quietSec, i): KeptBeat => {
    const sway = Math.sin(i * 2.4);
    const bpm = Math.round(71 - i * 0.8 + 2 * sway);
    const lvetMs = Math.round(413 - 1.7 * bpm + 5 * Math.cos(i * 1.7));
    const pepMs = Math.round(64 - i * 0.3 + 2 * sway);
    const wave = Float32Array.from({ length: 161 }, (_, k) => {
      const ms = pepMs - 150 + k * 5;
      return (
        0.011 * (tap(ms, pepMs, 7) - 1.05 * tap(ms, pepMs - 15, 8) + 0.28 * tap(ms, 12, 12)) +
        0.0038 * (1 + 0.15 * sway) * (tap(ms, pepMs + lvetMs, 9) - 0.8 * tap(ms, pepMs + lvetMs - 15, 9)) +
        0.0003 * Math.sin(ms / 19 + i)
      );
    });
    return { at: at - (11 - i) * 3.5 * 86_400_000, quietSec, ...shapeOf(wave), bpm, pepMs, ivctMs: pepMs - 5, lvetMs, beats: 22 };
  });
  return { beats, visits: beats.map(b => ({ at: b.at, sec: b.quietSec + 60, value: b.quietSec, holdSec: 0, measure: 1 })) };
}

/** Writes the history of a first or a twelfth visit into this copy's own storage. */
export function setHistory(visit: 'first' | 'twelfth'): void {
  const { beats, visits } = visit === 'first' ? { beats: [], visits: [] } : exampleHistory(Date.now());
  try {
    localStorage.setItem(VALVE_BEATS_KEY, JSON.stringify(beats));
    localStorage.setItem(JOURNEY_STORAGE_KEY, JSON.stringify({ visits: { seismic: visits } }));
  } catch {
    // Storage blocked: the copy stays on its first visit
  }
}
