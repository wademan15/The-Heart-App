import { createTierAAudioAdapter } from './moduleAudioFocus.ts';
import type { StrataQuality, StrataShares } from './strataDsp.ts';

export interface StrataAudioTelemetry {
  hasLiveSignal: boolean;
  isWarmingUp: boolean;
  sqiGated: boolean;
  isStale: boolean;
  quality: StrataQuality;
  shares: StrataShares | null;
  waveletEntropy: number;
}

class StrataHarmonicAudio {
  private adapter = createTierAAudioAdapter('strata');

  public isActive(): boolean {
    return this.adapter.isActive();
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public start(): boolean {
    return this.adapter.start();
  }

  public update(telemetry: StrataAudioTelemetry): void {
    const clean =
      telemetry.hasLiveSignal && !telemetry.isWarmingUp && !telemetry.sqiGated && !telemetry.isStale;
    const purity = clean ? Math.max(0, Math.min(1, 1 - (telemetry.shares?.SURFACE ?? 0.25))) : 0.4;
    this.adapter.push({
      coherence: purity,
      stillness: purity,
      pip: clean ? (1 - purity) * 55 : 25,
      summaryText: clean ? `Strata Clarity ${Math.round(purity * 100)}%` : 'Strata Standby'
    });
  }

  public stop(): void {
    this.adapter.stop();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }
}

export const strataAudio = new StrataHarmonicAudio();
