import { alienAudioEngine } from './alienAudioEngine.ts';
import { createTierAAudioAdapter } from './moduleAudioFocus.ts';

export interface ResonanceAudioTelemetry {
  smoothness01: number;
  breathVolume01?: number | null;
  signalNoisy?: boolean;
}

class ResonanceAudioService {
  private adapter = createTierAAudioAdapter('resonance');

  public isActive(): boolean {
    return this.adapter.isActive();
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public start(): boolean {
    return this.adapter.start();
  }

  public update(telemetry: ResonanceAudioTelemetry): void {
    const smooth = Number.isFinite(telemetry.smoothness01)
      ? Math.max(0, Math.min(1, telemetry.smoothness01))
      : 0;
    const effective = telemetry.signalNoisy ? smooth * 0.3 : smooth;
    this.adapter.push({
      coherence: effective,
      mayerLock: effective,
      consonance: effective,
      pip: telemetry.signalNoisy ? 60 : (1 - effective) * 45,
      summaryText: telemetry.signalNoisy
        ? 'Sweeper SQI Gate'
        : `Resonance ${Math.round(effective * 100)}%`
    });
  }

  public playBreathTick(_isInhale: boolean, _customPitchHz?: number): boolean {
    return alienAudioEngine.playKeyLockedCue('tick', 0.55);
  }

  public playStepChime(isComplete = false): boolean {
    return alienAudioEngine.playKeyLockedCue(isComplete ? 'lock' : 'step', 0.72);
  }

  public stop(): void {
    this.adapter.stop();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }

  public suspendIfIdle(): void {
    this.adapter.onUnmount();
  }

  public stopAll(): void {
    this.adapter.stop();
  }
}

export const resonanceAudio = new ResonanceAudioService();
