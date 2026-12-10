import { createTierAAudioAdapter } from './moduleAudioFocus.ts';
import type { RecurrenceEffectiveState } from './recurrenceDsp.ts';

export interface RecurrenceAudioTelemetry {
  state: RecurrenceEffectiveState;
  det: number;
  lam: number;
  trapping: number;
  surrogateSignificant: boolean;
  ready: boolean;
  sqiGated: boolean;
  stale: boolean;
}

class RecurrenceHarmonicAudio {
  private adapter = createTierAAudioAdapter('recurrence');

  public isActive(): boolean {
    return this.adapter.isActive();
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public start(): boolean {
    return this.adapter.start();
  }

  public update(telemetry: RecurrenceAudioTelemetry): void {
    const clean = telemetry.ready && !telemetry.sqiGated && !telemetry.stale;
    const det = clean ? Math.max(0, Math.min(1, telemetry.det / 100)) : 0.35;
    const lam = clean ? Math.max(0, Math.min(1, telemetry.lam / 100)) : 0.5;
    this.adapter.push({
      coherence: det,
      stillness: lam,
      mayerLock: telemetry.surrogateSignificant ? Math.max(0.75, det) : det,
      pip: clean ? (1 - det) * 55 : 25,
      summaryText: clean ? `RQA DET ${Math.round(telemetry.det)}%` : 'RQA Standby'
    });
  }

  public stop(): void {
    this.adapter.stop();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }
}

export const recurrenceAudio = new RecurrenceHarmonicAudio();
