import { alienAudioEngine } from './alienAudioEngine.ts';
import { createTierAAudioAdapter } from './moduleAudioFocus.ts';

class VagalDynamicsAudioService {
  private adapter = createTierAAudioAdapter('vagal_dynamics');

  public isDroneActive(): boolean {
    return this.adapter.isActive();
  }

  public subscribeDrone(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public startDrone(): boolean {
    return this.adapter.start();
  }

  public updateDrone(brakeIntensity: number, smoothnessPct: number): void {
    const brake = Math.max(0, Math.min(1, Number.isFinite(brakeIntensity) ? brakeIntensity : 0));
    const smooth = Math.max(0, Math.min(1, (Number.isFinite(smoothnessPct) ? smoothnessPct : 50) / 100));
    const coh = 0.55 * brake + 0.45 * smooth;
    this.adapter.push({
      coherence: coh,
      stillness: smooth,
      pip: (1 - smooth) * 45,
      summaryText: `Vagal Smoothness ${Math.round(smooth * 100)}%`
    });
  }

  public stopDrone(): void {
    this.adapter.stop();
  }

  public playCatchChime(combo: number, isDeep: boolean): boolean {
    const boost = Math.min(1, 0.6 + combo * 0.04 + (isDeep ? 0.12 : 0));
    return alienAudioEngine.playKeyLockedCue(isDeep ? 'lock' : 'catch', boost);
  }

  public suspendIfIdle(): void {
    this.adapter.onUnmount();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }

  public stopAll(): void {
    this.adapter.stop();
  }
}

export const vagalDynamicsAudio = new VagalDynamicsAudioService();
