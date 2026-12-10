import { createTierAAudioAdapter } from './moduleAudioFocus.ts';

export interface ResilienceAudioTelemetry {
  meanSe: number;
  persistence: number | null;
  ready: boolean;
  unstructured: boolean;
  sqiGated: boolean;
}

class ResilienceCanopyAudio {
  private adapter = createTierAAudioAdapter('resilience');

  public isActive(): boolean {
    return this.adapter.isActive();
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public start(): boolean {
    return this.adapter.start();
  }

  public update(telemetry: ResilienceAudioTelemetry): void {
    const clean = telemetry.ready && !telemetry.sqiGated && !telemetry.unstructured;
    const seNorm = clean ? Math.max(0.15, Math.min(1, telemetry.meanSe / 1.8)) : 0.35;
    const alphaT =
      telemetry.persistence !== null && Number.isFinite(telemetry.persistence)
        ? Math.max(0.5, Math.min(1.5, telemetry.persistence))
        : 1.0;
    this.adapter.push({
      coherence: seNorm,
      alphaT,
      distEn: seNorm,
      pip: telemetry.unstructured ? 62 : (1 - seNorm) * 40,
      summaryText: clean ? `MSE ${telemetry.meanSe.toFixed(2)}` : 'Resilience Standby'
    });
  }

  public stop(): void {
    this.adapter.stop();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }
}

export const resilienceCanopyAudio = new ResilienceCanopyAudio();
