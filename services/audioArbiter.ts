/**
 * Single Coordinated Web Audio Arbiter
 * Prevents overlapping breath/pacer engines from clashing and guarantees
 * clean AudioContext suspension/teardown across modules.
 */

export type AudioChannelGroup = 'PACER' | 'SYNTH' | 'DRONE';

interface RegisteredChannel {
  id: string;
  group: AudioChannelGroup;
  stop: () => void;
}

class AudioArbiterService {
  private channels = new Map<string, RegisteredChannel>();
  private activeIds = new Set<string>();

  register(id: string, group: AudioChannelGroup, stop: () => void): () => void {
    this.channels.set(id, { id, group, stop });
    return () => {
      this.activeIds.delete(id);
      this.channels.delete(id);
    };
  }

  /**
   * Claims audio playback for a channel.
   * Stops any other active channels in the same exclusive group (e.g. 'PACER' stops competing pacers).
   */
  claim(id: string, exclusiveGroup?: AudioChannelGroup): void {
    const channel = this.channels.get(id);
    const groupToStop = exclusiveGroup ?? channel?.group;

    if (groupToStop) {
      this.channels.forEach((other, otherId) => {
        if (otherId !== id && other.group === groupToStop && this.activeIds.has(otherId)) {
          this.activeIds.delete(otherId);
          try {
            other.stop();
          } catch {
            // Ignore cleanup errors from already-closed contexts
          }
        }
      });
    }

    this.activeIds.add(id);
  }

  release(id: string): void {
    this.activeIds.delete(id);
  }

  stopAll(): void {
    this.channels.forEach((ch) => {
      try {
        ch.stop();
      } catch {
        // Ignore
      }
    });
    this.activeIds.clear();
  }

  isActive(id: string): boolean {
    return this.activeIds.has(id);
  }
}

export const audioArbiter = new AudioArbiterService();

export const createAudioContext = (): AudioContext | null => {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  return Ctor ? new Ctor() : null;
};
