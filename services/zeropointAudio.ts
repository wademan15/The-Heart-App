import { createTierAAudioAdapter } from './moduleAudioFocus.ts';

class ZeroPointStillnessAudio {
  private adapter = createTierAAudioAdapter('zeropoint');

  public isActive(): boolean {
    return this.adapter.isActive();
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public start(): boolean {
    return this.adapter.start();
  }

  public update(vacuumScore: number, isLocked: boolean, isGated: boolean): void {
    const norm = isGated ? 0.35 : Math.max(0, Math.min(1, vacuumScore / 100));
    this.adapter.push({
      stillness: norm,
      coherence: isLocked ? Math.max(0.8, norm) : norm,
      mayerLock: isLocked ? Math.max(0.82, norm) : norm * 0.85,
      pip: isGated ? 40 : (1 - norm) * 35,
      summaryText: isGated
        ? 'Zero-Point SQI Gate'
        : `Stillness ${Math.round(vacuumScore)}%${isLocked ? ' · Locked' : ''}`
    });
  }

  public stop(): void {
    this.adapter.stop();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }
}

export const zeroPointStillnessAudio = new ZeroPointStillnessAudio();
