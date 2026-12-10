import { alienAudioEngine } from './alienAudioEngine.ts';
import { audioArbiter } from './audioArbiter.ts';
import { createTierAAudioAdapter } from './moduleAudioFocus.ts';

export interface HeartDnaAudioState {
  active: boolean;
  muted: boolean;
  baseHz: number;
  integerBlend: number;
  phiBlend: number;
}

class HeartDnaBraidAudio {
  private adapter = createTierAAudioAdapter('heart_dna');
  private lastIntegerNorm = 0;
  private lastPhiNorm = 0;
  private stateListeners = new Set<(state: HeartDnaAudioState) => void>();

  constructor() {
    this.adapter.subscribe(() => this.notify());
    audioArbiter.subscribeMute(() => this.notify());
    alienAudioEngine.subscribeConfig(() => this.notify());
  }

  public isActive(): boolean {
    return this.adapter.isActive();
  }

  public getState(): HeartDnaAudioState {
    return {
      active: this.adapter.isActive(),
      muted: audioArbiter.isMuted(),
      baseHz: alienAudioEngine.getActiveRootHz(),
      integerBlend: this.lastIntegerNorm,
      phiBlend: this.lastPhiNorm
    };
  }

  public subscribe(listener: (state: HeartDnaAudioState) => void): () => void {
    this.stateListeners.add(listener);
    listener(this.getState());
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  private notify(): void {
    const snap = this.getState();
    this.stateListeners.forEach((fn) => {
      try {
        fn(snap);
      } catch {
        // Isolate subscriber errors
      }
    });
  }

  public start(): boolean {
    return this.adapter.start();
  }

  public update(params: {
    couplingIndex: number;
    integerLock: number;
    phiLock: number;
    sqiGated?: boolean;
    isReady?: boolean;
    breathScale?: number | null;
  }): void {
    const gated = Boolean(params.sqiGated) || params.isReady === false;
    const couplingNorm = gated
      ? 0.25
      : Math.max(0, Math.min(1, (Number.isFinite(params.couplingIndex) ? params.couplingIndex : 0) / 100));
    this.lastIntegerNorm = gated
      ? 0.1
      : Math.max(0, Math.min(1, (Number.isFinite(params.integerLock) ? params.integerLock : 0) / 100));
    this.lastPhiNorm = gated
      ? 0.1
      : Math.max(0, Math.min(1, (Number.isFinite(params.phiLock) ? params.phiLock : 0) / 100));

    this.adapter.push({
      coherence: couplingNorm,
      mayerLock: this.lastPhiNorm,
      consonance: Math.max(this.lastIntegerNorm, this.lastPhiNorm),
      pip: gated ? 50 : (1 - couplingNorm) * 40,
      summaryText: gated ? 'Braid Standby' : `Phi Lock ${Math.round(this.lastPhiNorm * 100)}%`
    });
  }

  public stop(): void {
    this.adapter.stop();
  }

  public onUnmount(): void {
    this.adapter.onUnmount();
  }
}

export const heartDnaAudio = new HeartDnaBraidAudio();
