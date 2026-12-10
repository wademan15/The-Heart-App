import { createTierAAudioAdapter } from './moduleAudioFocus.ts';

export interface PolyvagalAudioTelemetry {
  paraNorm: number;
  sympNorm: number;
  ready: boolean;
  breathVol?: number | null;
}

class PolyvagalHarmonicAudio {
  private adapter = createTierAAudioAdapter('polyvagal');

  public isActive(): boolean {
    return this.adapter.isActive();
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public start(): boolean {
    return this.adapter.start();
  }

  public update(telemetry: PolyvagalAudioTelemetry): void {
    const para = Math.max(0, Math.min(1, telemetry.paraNorm));
    const symp = Math.max(0, Math.min(1, telemetry.sympNorm));
    const safety = telemetry.ready ? Math.max(0, Math.min(1, 0.68 * para + 0.32 * (1 - symp))) : 0.4;
    this.adapter.push({
      coherence: safety,
      pip: telemetry.ready ? symp * 80 : 25,
      stillness: telemetry.ready ? 0.4 + 0.6 * para : 0.5,
      summaryText: telemetry.ready ? `Ventral ${Math.round(safety * 100)}%` : 'Compass Standby'
    });
  }

  public stop(): void {
    this.adapter.stop();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }
}

export const polyvagalHarmonicAudio = new PolyvagalHarmonicAudio();
