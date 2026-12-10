import { createTierAAudioAdapter } from './moduleAudioFocus.ts';
import { computeLensAudioParams } from './lensDsp.ts';

export interface LensAudioTelemetry {
  pas: number;
  pip: number;
  ready: boolean;
}

class LensFluencyAudio {
  private adapter = createTierAAudioAdapter('lens');

  public isActive(): boolean {
    return this.adapter.isActive();
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public start(): boolean {
    return this.adapter.start();
  }

  public update(telemetry: LensAudioTelemetry): void {
    const params = computeLensAudioParams(telemetry.pas, telemetry.pip, telemetry.ready);
    this.adapter.push({
      coherence: params.fluency,
      pip: telemetry.ready ? Math.max(0, Math.min(100, telemetry.pip)) : 30,
      consonance: params.fluency,
      summaryText: telemetry.ready ? `Fluency ${Math.round(params.fluency * 100)}%` : 'HRF Standby'
    });
  }

  public stop(): void {
    this.adapter.stop();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }
}

export const lensFluencyAudio = new LensFluencyAudio();
