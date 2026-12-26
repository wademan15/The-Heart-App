/**
 * How much the screen may move.
 *
 * Calm motion holds decoration still: pulsing dots and halos, glows on every beat, orbiting
 * particles, drifting cameras. What carries information keeps moving: live traces, the
 * breathing guide, needles and numbers.
 *
 * Until the person chooses, the device's own Reduce Motion setting decides. The answer is also
 * on <html data-motion="calm">, which index.css reads.
 */
export const MOTION_STORAGE_KEY = 'heartapp_motion_v1';

type Choice = 'calm' | 'full';

interface MotionHost {
  read(): string | null;
  write(value: string): void;
  deviceWantsCalm(): boolean;
  onDeviceChange(fn: () => void): void;
  mark(calm: boolean): void;
}

export class MotionPreference {
  private choice: Choice | null;
  private calm: boolean;
  private readonly listeners = new Set<() => void>();
  private readonly host: MotionHost;

  constructor(host: MotionHost) {
    this.host = host;
    const saved = host.read();
    this.choice = saved === 'calm' || saved === 'full' ? saved : null;
    this.calm = this.resolve();
    host.mark(this.calm);
    host.onDeviceChange(() => this.refresh());
  }

  isCalm(): boolean {
    return this.calm;
  }

  /** The person's own choice; from here on it wins over the device setting. */
  setCalm(on: boolean): void {
    this.choice = on ? 'calm' : 'full';
    this.host.write(this.choice);
    this.refresh();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private resolve(): boolean {
    return this.choice ? this.choice === 'calm' : this.host.deviceWantsCalm();
  }

  private refresh(): void {
    const next = this.resolve();
    if (next === this.calm) return;
    this.calm = next;
    this.host.mark(next);
    this.listeners.forEach(fn => fn());
  }
}

const reduceMotion =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

export const motionPreference = new MotionPreference({
  read: () => {
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(MOTION_STORAGE_KEY) : null;
    } catch {
      return null;
    }
  },
  write: value => {
    try {
      localStorage.setItem(MOTION_STORAGE_KEY, value);
    } catch {
      // Storage is full or blocked: the choice still holds for this visit
    }
  },
  deviceWantsCalm: () => reduceMotion?.matches ?? false,
  onDeviceChange: fn => reduceMotion?.addEventListener?.('change', fn),
  mark: calm => {
    if (typeof document === 'undefined') return;
    if (calm) document.documentElement.dataset.motion = 'calm';
    else delete document.documentElement.dataset.motion;
  }
});

/** For draw loops, which ask on every frame. */
export const isMotionCalm = (): boolean => motionPreference.isCalm();

/** Seconds to add to a clock that only drives decoration: none while motion is calm. */
export const decorDt = (dtSec: number): number => (motionPreference.isCalm() ? 0 : dtSec);
