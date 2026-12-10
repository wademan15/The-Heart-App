import { alienAudioEngine } from './alienAudioEngine.ts';
import { audioArbiter } from './audioArbiter.ts';
import { createTierAAudioAdapter } from './moduleAudioFocus.ts';

export interface CardiopulmonaryAudioTelemetry {
  cpcPct: number | null;
  stabilityPct: number | null;
  breathHz: number | null;
  locked: boolean;
  signalNoisy: boolean;
}

class CardiopulmonaryAudioService {
  private adapter = createTierAAudioAdapter('cardiopulmonary');
  private chimeArmed = false;
  private chimeListeners = new Set<(armed: boolean) => void>();

  constructor() {
    audioArbiter.subscribeMute((muted) => {
      if (muted && this.chimeArmed) {
        this.chimeArmed = false;
        this.chimeListeners.forEach((fn) => fn(false));
      }
    });
  }

  public isActive(): boolean {
    return this.adapter.isActive();
  }

  public isChimeArmed(): boolean {
    return this.chimeArmed;
  }

  public subscribe(listener: (active: boolean) => void): () => void {
    return this.adapter.subscribe(listener);
  }

  public subscribeChime(listener: (armed: boolean) => void): () => void {
    this.chimeListeners.add(listener);
    listener(this.chimeArmed);
    return () => {
      this.chimeListeners.delete(listener);
    };
  }

  public setChimeArmed(armed: boolean): boolean {
    if (armed && audioArbiter.isMuted()) {
      return false;
    }
    this.chimeArmed = armed;
    this.chimeListeners.forEach((fn) => fn(this.chimeArmed));
    return true;
  }

  public start(): boolean {
    return this.adapter.start();
  }

  public update(telemetry: CardiopulmonaryAudioTelemetry): void {
    const cpcNorm =
      telemetry.cpcPct !== null && Number.isFinite(telemetry.cpcPct)
        ? Math.max(0, Math.min(1, telemetry.cpcPct / 100))
        : 0.2;
    const stabNorm =
      telemetry.stabilityPct !== null && Number.isFinite(telemetry.stabilityPct)
        ? Math.max(0, Math.min(1, telemetry.stabilityPct / 100))
        : cpcNorm;
    const lock = telemetry.signalNoisy ? 0.25 : 0.6 * cpcNorm + 0.4 * stabNorm;
    this.adapter.push({
      coherence: lock,
      mayerLock: telemetry.locked ? Math.max(0.82, lock) : lock,
      pip: telemetry.signalNoisy ? 60 : (1 - lock) * 45,
      summaryText: telemetry.locked
        ? `CPC Locked · ${Math.round(lock * 100)}%`
        : `CPC ${Math.round(lock * 100)}%`
    });
  }

  public playLockChime(): void {
    if (!this.chimeArmed || audioArbiter.isMuted()) return;
    alienAudioEngine.playKeyLockedCue('lock', 0.72);
  }

  public stop(): void {
    this.adapter.stop();
  }

  public pauseForVisibility(): void {
    this.adapter.pauseForVisibility();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }
}

export const cardiopulmonaryAudio = new CardiopulmonaryAudioService();
