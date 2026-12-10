import { alienAudioEngine } from './alienAudioEngine.ts';
import { audioArbiter } from './audioArbiter.ts';

export type CoherenceMemoryCueKind = 'snapshot' | 'cadence' | 'sync' | 'export';

class CoherenceMemoryAudioService {
  private enabled = false;
  private listeners = new Set<(enabled: boolean) => void>();

  constructor() {
    audioArbiter.subscribeMute((muted) => {
      if (muted && this.enabled) {
        this.enabled = false;
        this.emit();
      }
    });
  }

  private emit(): void {
    this.listeners.forEach((fn) => fn(this.enabled));
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public subscribe(listener: (enabled: boolean) => void): () => void {
    this.listeners.add(listener);
    listener(this.enabled);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public enable(): boolean {
    if (audioArbiter.isMuted()) return false;
    this.enabled = true;
    this.emit();
    return true;
  }

  public disable(): void {
    if (!this.enabled) return;
    this.enabled = false;
    this.emit();
  }

  public suspendIfIdle(): void {
    // No persistent standalone context to suspend; Sound Studio handles shared cue voice cleanup
  }

  public playCue(kind: CoherenceMemoryCueKind): boolean {
    if (!this.enabled || audioArbiter.isMuted()) return false;
    const mapped = kind === 'sync' ? 'lock' : kind === 'cadence' ? 'step' : 'save';
    return alienAudioEngine.playKeyLockedCue(mapped, 0.72);
  }
}

export const coherenceMemoryAudio = new CoherenceMemoryAudioService();
