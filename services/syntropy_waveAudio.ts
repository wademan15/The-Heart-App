import { createTierAAudioAdapter } from './moduleAudioFocus.ts';

class SyntropyWaveAudio {
  private adapter = createTierAAudioAdapter('syntropy_wave');

  public isActive(): boolean {
    return this.adapter.isActive();
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public start(): boolean {
    return this.adapter.start();
  }

  public update(
    syntropyPct: number,
    netNegentropy: number,
    ready: boolean,
    _breathVol?: number | null
  ): void {
    const syn = ready ? Math.max(0, Math.min(1, syntropyPct / 100)) : 0.35;
    const neg = ready ? Math.max(0, Math.min(1, (netNegentropy + 1) * 0.5)) : 0.5;
    this.adapter.push({
      coherence: syn,
      mayerLock: Math.max(syn * 0.8, neg * 0.6),
      consonance: syn,
      pip: ready ? (1 - syn) * 50 : 25,
      summaryText: ready ? `Syntropy ${Math.round(syntropyPct)}%` : 'Syntropy Standby'
    });
  }

  public stop(): void {
    this.adapter.stop();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }
}

export const syntropyWaveAudio = new SyntropyWaveAudio();
