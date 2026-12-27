/**
 * Runs `run` with a repeatable Math.random. The demo heart draws its noise from it, so without a seed a
 * test with a limit on that noise fails now and then without anything having changed.
 */
export function withSeed<T>(seed: number, run: () => T): T {
  const kept = Math.random;
  let state = seed;
  Math.random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  try {
    return run();
  } finally {
    Math.random = kept;
  }
}
