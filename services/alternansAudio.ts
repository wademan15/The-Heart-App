import { createTierAAudioAdapter } from './moduleAudioFocus.ts';
import type { AlternansEffectiveVerdict } from './alternansDsp.ts';

export interface AlternansAudioTelemetry {
  tracking: boolean;
  sqiGated: boolean;
  stale: boolean;
  deltaUv: number;
  noiseUv: number;
  kScore: number;
  verdict: AlternansEffectiveVerdict;
}

class AlternansHarmonicAudio {
  private adapter = createTierAAudioAdapter('alternans');

  public isActive(): boolean {
    return this.adapter.isActive();
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public start(): boolean {
    return this.adapter.start();
  }

  public update(telemetry: AlternansAudioTelemetry): void {
    const clean = telemetry.tracking && !telemetry.sqiGated && !telemetry.stale;
    // Noise alone reads up to about K 2.5, so the tone only moves once a pattern climbs past that
    const kNorm = clean ? Math.max(0, Math.min(1, (telemetry.kScore - 2.5) / 3.5)) : 0;
    const steady = clean ? Math.max(0.2, 1 - kNorm * 0.75) : 0.45;
    this.adapter.push({
      coherence: steady,
      consonance: steady,
      pip: clean ? kNorm * 65 : 20,
      summaryText: clean ? `TWA K=${telemetry.kScore.toFixed(1)}` : 'TWA Standby'
    });
  }

  public stop(): void {
    this.adapter.stop();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }
}

export const alternansAudio = new AlternansHarmonicAudio();
