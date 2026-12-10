import { createTierAAudioAdapter } from './moduleAudioFocus.ts';
import { mapLorenzAudioParams, type LorenzAudioTelemetry } from './lorenzDsp.ts';

export type { LorenzAudioTelemetry };

class LorenzHarmonicAudio {
  private adapter = createTierAAudioAdapter('lorenz');

  public isActive(): boolean {
    return this.adapter.isActive();
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public start(): boolean {
    return this.adapter.start();
  }

  public update(telemetry: LorenzAudioTelemetry): void {
    const p = mapLorenzAudioParams(telemetry);
    this.adapter.push({
      coherence: Math.max(0, Math.min(1, p.convergence)),
      consonance: Math.max(0, Math.min(1, p.warmth)),
      pip: Math.max(0, Math.min(100, p.detuneHz * 35)),
      summaryText:
        telemetry.d2 !== null && Number.isFinite(telemetry.d2)
          ? `Attractor D2 ${telemetry.d2.toFixed(2)}`
          : 'Attractor Standby'
    });
  }

  public stop(): void {
    this.adapter.stop();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }
}

export const lorenzHarmonicAudio = new LorenzHarmonicAudio();
