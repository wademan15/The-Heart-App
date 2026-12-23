import type { BreathPhase } from '../types.ts';

export const PALM_HAPTICS_STORAGE_KEY = 'heartapp_palm_haptics_v1';

type HapticsListener = (enabled: boolean) => void;

export function getVibrationPatternForPhase(phase: BreathPhase): number[] {
  if (phase === 'Inhale') return [18, 45, 24];
  if (phase === 'Exhale') return [32];
  return [12];
}

class PalmHapticsManager {
  private enabled = false;
  private listeners = new Set<HapticsListener>();

  constructor() {
    this.enabled = this.load();
  }

  private load(): boolean {
    try {
      if (typeof localStorage === 'undefined') return false;
      return localStorage.getItem(PALM_HAPTICS_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  isSupported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(next: boolean): void {
    this.enabled = Boolean(next);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(PALM_HAPTICS_STORAGE_KEY, this.enabled ? '1' : '0');
      }
    } catch {
      // Ignore storage errors
    }
    this.listeners.forEach(cb => {
      try {
        cb(this.enabled);
      } catch {
        // Ignore listener errors
      }
    });
  }

  subscribe(cb: HapticsListener): () => void {
    this.listeners.add(cb);
    cb(this.enabled);
    return () => {
      this.listeners.delete(cb);
    };
  }

  onBreathPhase(phase: BreathPhase): void {
    if (!this.enabled || !this.isSupported()) return;
    try {
      navigator.vibrate(getVibrationPatternForPhase(phase));
    } catch {
      // Some browsers block vibration without direct user activation
    }
  }
}

export const palmHaptics = new PalmHapticsManager();
