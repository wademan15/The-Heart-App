import { createTierAAudioAdapter } from './moduleAudioFocus.ts';
import { computeDistributionAudioParams } from './distributionDsp.ts';

export interface DistributionAudioTelemetry {
  si: number;
  robustRangeMs: number;
  ready: boolean;
}

class DistributionHarmonicAudio {
  private adapter = createTierAAudioAdapter('distribution');

  public isActive(): boolean {
    return this.adapter.isActive();
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public start(): boolean {
    return this.adapter.start();
  }

  public update(telemetry: DistributionAudioTelemetry): void {
    const p = computeDistributionAudioParams(telemetry.si, telemetry.robustRangeMs, telemetry.ready);
    this.adapter.push({
      coherence: p.openness,
      pip: telemetry.ready ? (1 - p.openness) * 75 : 25,
      consonance: p.openness,
      summaryText: telemetry.ready ? `Baevsky SI ${Math.round(telemetry.si)}` : 'Distribution Standby'
    });
  }

  public stop(): void {
    this.adapter.stop();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }
}

export const distributionHarmonicAudio = new DistributionHarmonicAudio();
