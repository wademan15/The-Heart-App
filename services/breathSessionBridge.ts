import { useState, useEffect } from 'react';

export type DockedBreathMode = 'STANDARD' | 'COMPOSER' | 'CADUCEUS' | 'RETENTION';

export interface DockedBreathSnapshot {
  mode: DockedBreathMode;
  modeLabel: string;
  isRunning: boolean;
  phaseLabel: string;
  orbScale: number; // 0.28..1.0
  progress: number; // 0..1
  timeText: string;
  metaText: string;
  /** Exact numeric breath cadence (breaths/min) when in a periodic paced mode */
  rateBpm?: number;
  accentHex: string;
  sessionRemainingSec: number | null;
  fadeFactor: number; // 0..1 session fade-out multiplier
  onToggleRun: (() => void) | null;
  /** Optional bridge hook allowing other modules (e.g. Mayer RF Finder) to tune and optionally start the pacer */
  onSetRateBpm?: ((rateBpm: number, startIfStopped?: boolean, inhaleFrac?: number) => void) | null;
  secondaryAction?: {
    label: string;
    onClick: () => void;
  } | null;
}

/** The app's one pacer, as instruments steer it. */
export interface CentralPacerController {
  setRate: (rateBpm: number, startIfStopped?: boolean, inhaleFrac?: number) => void;
  stop: () => void;
}

type Listener = (snapshot: DockedBreathSnapshot | null) => void;

class BreathSessionBridge {
  private snapshot: DockedBreathSnapshot | null = null;
  private listeners = new Set<Listener>();

  public getSnapshot(): DockedBreathSnapshot | null {
    return this.snapshot;
  }

  public publish(next: DockedBreathSnapshot | null): void {
    this.snapshot = next;
    this.listeners.forEach(fn => fn(next));
  }

  private controller: CentralPacerController | null = null;

  public setController(controller: CentralPacerController): () => void {
    this.controller = controller;
    return () => {
      if (this.controller === controller) this.controller = null;
    };
  }

  /** Tunes the header pacer, and starts it when asked. False when no pacer is there to steer. */
  public requestRate(rateBpm: number, startIfStopped = false, inhaleFrac = 0.42): boolean {
    if (!this.controller) return false;
    this.controller.setRate(rateBpm, startIfStopped, inhaleFrac);
    return true;
  }

  public requestStop(): void {
    this.controller?.stop();
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const breathSessionBridge = new BreathSessionBridge();

export function useDockedBreathSnapshot(): DockedBreathSnapshot | null {
  const [snap, setSnap] = useState<DockedBreathSnapshot | null>(() =>
    breathSessionBridge.getSnapshot()
  );

  useEffect(() => {
    return breathSessionBridge.subscribe(setSnap);
  }, []);

  return snap;
}
