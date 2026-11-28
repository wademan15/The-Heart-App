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

type MuteListener = (muted: boolean) => void;

const MUTE_STORAGE_KEY = 'heartapp_master_mute_v1';

const loadPersistedMute = (): boolean => {
  try {
    return typeof window !== 'undefined' && window.localStorage?.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};

class AudioArbiterService {
  private channels = new Map<string, RegisteredChannel>();
  private activeIds = new Set<string>();
  private muted = loadPersistedMute();
  private muteListeners = new Set<MuteListener>();
  private contexts = new Set<AudioContext>();

  /** True while the app-wide master mute is on. Nothing (not even `force` cues) may play sound. */
  isMuted(): boolean {
    return this.muted;
  }

  /**
   * App-wide master mute. Muting stops every registered channel, cancels speech and
   * suspends every output AudioContext created through createAudioContext(). Contexts
   * cannot be resumed while muted; engines resume them on their next play after unmute.
   */
  setMuted(next: boolean): void {
    if (next === this.muted) return;
    this.muted = next;
    try {
      window.localStorage?.setItem(MUTE_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // Storage unavailable (private mode); mute still applies for this session
    }
    if (next) {
      this.stopAll();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore
        }
      }
      this.contexts.forEach(ctx => {
        if (ctx.state === 'running') ctx.suspend().catch(() => {});
      });
    }
    this.muteListeners.forEach(fn => fn(next));
  }

  subscribeMute(listener: MuteListener): () => void {
    this.muteListeners.add(listener);
    return () => {
      this.muteListeners.delete(listener);
    };
  }

  /** @internal Called by createAudioContext so master mute can hold every output context silent. */
  trackContext(ctx: AudioContext): void {
    this.contexts.add(ctx);
    const nativeResume = ctx.resume.bind(ctx);
    ctx.resume = () => (this.muted ? Promise.resolve() : nativeResume());
    const nativeClose = ctx.close.bind(ctx);
    ctx.close = () => {
      this.contexts.delete(ctx);
      return nativeClose();
    };
    if (this.muted && ctx.state === 'running') ctx.suspend().catch(() => {});
  }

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
  if (!Ctor) return null;
  const ctx = new Ctor();
  audioArbiter.trackContext(ctx);
  return ctx;
};

/** Convenience guard for code that speaks or plays audio outside an AudioContext (e.g. speechSynthesis). */
export const isMasterMuted = (): boolean => audioArbiter.isMuted();
