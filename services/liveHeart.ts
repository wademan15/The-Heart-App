/**
 * Read-only view of the live heart signal for features outside the instrument tree.
 * App.tsx publishes; everyone else reads. `source` is null whenever the beats are not
 * from a real sensor right now (demo, replay, or nothing connected).
 */
export interface LiveHeart {
  source: 'hardware' | 'camera' | null;
  bpm: number;
  /** Raw beat intervals in ms, newest last. */
  rrIntervals: readonly number[];
  /** Arrival time of the newest interval (epoch ms). */
  rrAt: number;
  /** True while a guided breath is setting the pace. */
  isPaced: boolean;
  getBalance: () => number;
}

const IDLE: LiveHeart = { source: null, bpm: 0, rrIntervals: [], rrAt: 0, isPaced: false, getBalance: () => 0 };

let current: LiveHeart = IDLE;
const listeners = new Set<() => void>();

export function publishLiveHeart(next: LiveHeart): void {
  current = next;
  listeners.forEach(fn => fn());
}

export const getLiveHeart = (): LiveHeart => current;

export function subscribeLiveHeart(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
