import { createTierAAudioAdapter } from './moduleAudioFocus.ts';
import type { HysteresisPhase } from './hysteresisEngine.ts';

export interface HysteresisAudioTelemetry {
  phase: HysteresisPhase;
  elasticity: number | null;
  hrvRecovery: number | null;
  riseBpm: number;
  sqiGated: boolean;
}

class HysteresisHarmonicAudio {
  private adapter = createTierAAudioAdapter('hysteresis');

  public isActive(): boolean {
    return this.adapter.isActive();
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public start(): boolean {
    return this.adapter.start();
  }

  public update(telemetry: HysteresisAudioTelemetry): void {
    const elast =
      !telemetry.sqiGated && telemetry.elasticity !== null && Number.isFinite(telemetry.elasticity)
        ? Math.max(0, Math.min(1, telemetry.elasticity / 100))
        : 0.4;
    const isLoad = telemetry.phase === 'LOAD';
    this.adapter.push({
      coherence: elast,
      mayerLock: isLoad ? elast * 0.6 : elast,
      pip: isLoad ? 48 : (1 - elast) * 40,
      summaryText:
        telemetry.elasticity !== null
          ? `Elasticity ${Math.round(telemetry.elasticity)}%`
          : 'Hysteresis Standby'
    });
  }

  public stop(): void {
    this.adapter.stop();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }
}

export const hysteresisHarmonicAudio = new HysteresisHarmonicAudio();
