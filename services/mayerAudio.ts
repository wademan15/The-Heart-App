import { createTierAAudioAdapter } from './moduleAudioFocus.ts';

class MayerHarmonicAudio {
  private adapter = createTierAAudioAdapter('mayer');

  public isActive(): boolean {
    return this.adapter.isActive();
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public start(): boolean {
    return this.adapter.start();
  }

  public update(lockPct: number, _phaseDeg: number | null, _breathVol?: number | null): void {
    const lockNorm = Math.max(0, Math.min(1, Number.isFinite(lockPct) ? lockPct / 100 : 0));
    this.adapter.push({
      mayerLock: lockNorm,
      coherence: lockNorm,
      consonance: lockNorm,
      summaryText: `Mayer Lock ${Math.round(lockNorm * 100)}%`
    });
  }

  public stop(): void {
    this.adapter.stop();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }
}

export const mayerHarmonicAudio = new MayerHarmonicAudio();
