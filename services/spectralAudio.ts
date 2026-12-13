import { createTierAAudioAdapter } from './moduleAudioFocus.ts';

export interface SpectralAudioTelemetry {
  coherenceNorm: number;
  peakFreqHz: number | null;
  signalNoisy?: boolean;
}

class SpectralCoherenceAudio {
  private adapter = createTierAAudioAdapter('spectral');

  public isActive(): boolean {
    return this.adapter.isActive();
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public start(): boolean {
    return this.adapter.start();
  }

  public update(telemetry: SpectralAudioTelemetry): void {
    const coh = Number.isFinite(telemetry.coherenceNorm)
      ? Math.max(0, Math.min(1, telemetry.coherenceNorm))
      : 0;
    const eff = telemetry.signalNoisy ? coh * 0.35 : coh;
    this.adapter.push({
      coherence: eff,
      mayerLock: eff,
      pip: telemetry.signalNoisy ? 58 : (1 - eff) * 50,
      summaryText:
        telemetry.peakFreqHz !== null && Number.isFinite(telemetry.peakFreqHz)
          ? `Peak ${telemetry.peakFreqHz.toFixed(2)} Hz · ${Math.round(eff * 100)}%`
          : `Spectral ${Math.round(eff * 100)}%`
    });
  }

  public stop(): void {
    this.adapter.stop();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }
}

export const spectralCoherenceAudio = new SpectralCoherenceAudio();
