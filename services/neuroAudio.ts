import { createTierAAudioAdapter } from './moduleAudioFocus.ts';
import type { NeuroTier } from './neuroDsp.ts';

export interface NeuroAudioTelemetry {
  capacitance: number;
  reserveGate: number;
  tier: NeuroTier;
  calibrating: boolean;
  isOffline: boolean;
  sqiGated: boolean;
  breathVol?: number | null;
}

class NeuroCapacitanceAudio {
  private adapter = createTierAAudioAdapter('neuro');

  public isActive(): boolean {
    return this.adapter.isActive();
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public start(): boolean {
    return this.adapter.start();
  }

  public update(telemetry: NeuroAudioTelemetry): void {
    const gated = telemetry.isOffline || telemetry.sqiGated || telemetry.calibrating;
    const capNorm = gated ? 0.35 : Math.max(0, Math.min(1, telemetry.capacitance / 100));
    const aboveGate = gated ? 0.5 : telemetry.capacitance >= telemetry.reserveGate ? 1 : 0.65;
    this.adapter.push({
      coherence: Math.max(0, Math.min(1, capNorm * aboveGate)),
      pip: gated ? 25 : Math.max(5, (1 - capNorm) * 65),
      summaryText: gated ? 'Focus Standby' : `Focus Reserve ${Math.round(telemetry.capacitance)}%`
    });
  }

  public stop(): void {
    this.adapter.stop();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }
}

export const neuroCapacitanceAudio = new NeuroCapacitanceAudio();
