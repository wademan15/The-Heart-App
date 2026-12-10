import { createTierAAudioAdapter } from './moduleAudioFocus.ts';

class CarrierEnvelopeAudio {
  private adapter = createTierAAudioAdapter('carrier');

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
    integrityPct: number,
    rsaCoupling: number,
    _swell01: number | null,
    isGated: boolean
  ): void {
    const intNorm = isGated ? 0.3 : Math.max(0, Math.min(1, integrityPct / 100));
    const cohNorm = isGated ? 0 : Math.max(0, Math.min(1, rsaCoupling));
    const lock = 0.5 * intNorm + 0.5 * cohNorm;
    this.adapter.push({
      coherence: lock,
      mayerLock: cohNorm,
      pip: isGated ? 55 : (1 - intNorm) * 45,
      summaryText: isGated ? 'Carrier SQI Gate' : `Carrier ${Math.round(integrityPct)}%`
    });
  }

  public stop(): void {
    this.adapter.stop();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }
}

export const carrierEnvelopeAudio = new CarrierEnvelopeAudio();
