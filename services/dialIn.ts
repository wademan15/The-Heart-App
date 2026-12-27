/**
 * Only for the private dial-in copy (built with VITE_DIAL_IN=1): real movement for the demo
 * chest. The real app never loads this file.
 */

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
