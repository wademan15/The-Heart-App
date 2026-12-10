import { createTierAAudioAdapter } from './moduleAudioFocus.ts';

export interface PoincareAudioTelemetry {
  sd1: number;
  ratio: number;
  ready: boolean;
}

class PoincareHarmonicAudio {
  private adapter = createTierAAudioAdapter('poincare');

  public isActive(): boolean {
    return this.adapter.isActive();
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public start(): boolean {
    return this.adapter.start();
  }

  public update(telemetry: PoincareAudioTelemetry): void {
    const sd1Norm = telemetry.ready ? Math.max(0, Math.min(1, telemetry.sd1 / 55)) : 0.35;
    const ratioNorm = telemetry.ready ? Math.max(0, Math.min(1, telemetry.ratio / 0.85)) : 0.45;
    const coh = 0.6 * sd1Norm + 0.4 * ratioNorm;
    this.adapter.push({
      coherence: coh,
      consonance: coh,
      summaryText: telemetry.ready ? `SD1 ${Math.round(telemetry.sd1)} ms` : 'Poincare Standby'
    });
  }

  public stop(): void {
    this.adapter.stop();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }
}

export const poincareHarmonicAudio = new PoincareHarmonicAudio();
