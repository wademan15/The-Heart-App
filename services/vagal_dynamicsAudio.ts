import { alienAudioEngine } from './alienAudioEngine.ts';
import { audioArbiter } from './audioArbiter.ts';
import { createTierAAudioAdapter } from './moduleAudioFocus.ts';

export interface VagalDroneModulationInput {
  brakeIntensity: number;
  smoothnessPct: number;
  phaseLock01?: number;
  rrIntervalMs?: number;
  sqiClean?: boolean;
}

class VagalDynamicsAudioService {
  private adapter = createTierAAudioAdapter('vagal_dynamics');

  public isDroneActive(): boolean {
    return this.adapter.isActive();
  }

  public subscribeDrone(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public isSoundscapeActive(): boolean {
    return alienAudioEngine.isActive() && !audioArbiter.isMuted();
  }

  public subscribeSoundscape(listener: (active: boolean) => void): () => void {
    let last = this.isSoundscapeActive();
    listener(last);
    const notify = () => {
      const next = this.isSoundscapeActive();
      if (next !== last) {
        last = next;
        listener(next);
      }
    };
    const unsubCfg = alienAudioEngine.subscribeConfig(() => notify());
    const unsubMute = audioArbiter.subscribeMute(() => notify());
    return () => {
      unsubCfg();
      unsubMute();
    };
  }

  public startDrone(): boolean {
    return this.adapter.start();
  }

  public updateDrone(
    params: VagalDroneModulationInput | number,
    legacySmoothness?: number
  ): void {
    const rawBrake = typeof params === 'number' ? params : params.brakeIntensity;
    const rawSmooth = typeof params === 'number' ? (legacySmoothness ?? 50) : params.smoothnessPct;
    const phaseLock = typeof params === 'number' ? undefined : params.phaseLock01;
    const rrMs = typeof params === 'number' ? undefined : params.rrIntervalMs;
    const sqiClean = typeof params === 'number' ? true : params.sqiClean !== false;

    const brake = Math.max(0, Math.min(1, Number.isFinite(rawBrake) ? rawBrake : 0));
    const smooth = Math.max(0, Math.min(1, (Number.isFinite(rawSmooth) ? rawSmooth : 50) / 100));
    const coh = 0.55 * brake + 0.45 * smooth;

    this.adapter.push({
      coherence: coh,
      stillness: smooth,
      pip: (1 - smooth) * 45,
      vagalAirRatio: 0.35 + 0.65 * brake,
      cardioRespPhaseLock:
        typeof phaseLock === 'number' && Number.isFinite(phaseLock)
          ? Math.max(0, Math.min(1, phaseLock))
          : coh,
      rrIntervalMs:
        typeof rrMs === 'number' && Number.isFinite(rrMs) && rrMs >= 300 && rrMs <= 2000
          ? rrMs
          : undefined,
      signalQualityGate: sqiClean ? 0.95 : 0.25,
      summaryText: `Vagal Brake · ${Math.round(smooth * 100)}% smooth`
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
