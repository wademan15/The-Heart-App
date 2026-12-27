/**
 * Single Coordinated Web Audio Arbiter
 * Prevents overlapping breath/pacer engines from clashing and guarantees
 * clean AudioContext suspension/teardown across modules.
 */

export type AudioChannelGroup =
  | 'PACER'
  | 'SYNTH'
  | 'DRONE'
  | 'SOUNDSCAPE'
  | 'BINAURAL'
  | 'PROBE'
  | 'SOLO_LAB'
  | 'VOICE';

export interface ActiveAudioLayerDescriptor {
  id: string;
  group: AudioChannelGroup;
  label: string;
  moduleId?: string;
}

interface RegisteredChannel {
  id: string;
  group: AudioChannelGroup;
  stop: () => void;
  label: string;
  moduleId?: string;
}

type MuteListener = (muted: boolean) => void;
type LayerListener = (layers: ActiveAudioLayerDescriptor[]) => void;
type DuckListener = (factor: number) => void;
type BlindLockListener = (locked: boolean) => void;

const MUTE_STORAGE_KEY = 'heartapp_master_mute_v1';

const loadPersistedMute = (): boolean => {
  try {
    return typeof window !== 'undefined' && window.localStorage?.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};

/**
 * Determines which active groups a claiming group preempts.
 * - SOUNDSCAPE coexists with BINAURAL & PROBE, while replacing legacy PACER & DRONE.
 * - BINAURAL preempts only other BINAURAL channels (and legacy DRONE).
 * - PROBE preempts only other PROBE channels.
 * - SOLO_LAB preempts other SOLO_LAB and BINAURAL channels (and uses duck/blind-lock for SOUNDSCAPE).
 * - Legacy DRONE preempts only other legacy DRONE channels (never kills SOUNDSCAPE).
 */
function shouldPreemptGroup(claimingGroup: AudioChannelGroup, otherGroup: AudioChannelGroup): boolean {
  if (claimingGroup === 'SOUNDSCAPE') {
    return otherGroup === 'SOUNDSCAPE' || otherGroup === 'PACER' || otherGroup === 'DRONE';
  }
  if (claimingGroup === 'BINAURAL') {
    return otherGroup === 'BINAURAL' || otherGroup === 'DRONE';
  }
  if (claimingGroup === 'PROBE') {
    return otherGroup === 'PROBE';
  }
  if (claimingGroup === 'SOLO_LAB') {
    return otherGroup === 'SOLO_LAB' || otherGroup === 'BINAURAL' || otherGroup === 'DRONE';
  }
  return claimingGroup === otherGroup;
}

class AudioArbiterService {
  private channels = new Map<string, RegisteredChannel>();
  private activeIds = new Set<string>();
  private muted = loadPersistedMute();
  private muteListeners = new Set<MuteListener>();
  private layerListeners = new Set<LayerListener>();
  private duckListeners = new Set<DuckListener>();
  private blindLockListeners = new Set<BlindLockListener>();
  private soundscapeDucks = new Map<string, number>();
  private blindTrialOwners = new Set<string>();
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

  register(
    id: string,
    group: AudioChannelGroup,
    stop: () => void,
    meta?: { label?: string; moduleId?: string }
  ): () => void {
    this.channels.set(id, {
      id,
      group,
      stop,
      label: meta?.label || id,
      moduleId: meta?.moduleId
    });
    return () => {
      const wasActive = this.activeIds.delete(id);
      this.channels.delete(id);
      if (wasActive) this.emitLayers();
    };
  }

  /**
   * Claims audio playback for a channel.
   * Stops competing channels according to layered group coexistence rules.
   */
  claim(id: string, exclusiveGroup?: AudioChannelGroup): void {
    const channel = this.channels.get(id);
    const groupToStop = exclusiveGroup ?? channel?.group;

    if (groupToStop) {
      this.channels.forEach((other, otherId) => {
        if (otherId !== id && shouldPreemptGroup(groupToStop, other.group) && this.activeIds.has(otherId)) {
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
    this.emitLayers();
  }

  release(id: string): void {
    if (this.activeIds.delete(id)) {
      this.emitLayers();
    }
  }

  stopChannel(id: string): void {
    const ch = this.channels.get(id);
    const wasActive = this.activeIds.delete(id);
    if (ch) {
      try {
        ch.stop();
      } catch {
        // Ignore
      }
    }
    if (wasActive) this.emitLayers();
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
    this.soundscapeDucks.clear();
    this.blindTrialOwners.clear();
    this.emitLayers();
    this.emitDuck();
    this.emitBlindLock();
  }

  isActive(id: string): boolean {
    return this.activeIds.has(id);
  }

  getActiveLayers(): ActiveAudioLayerDescriptor[] {
    const out: ActiveAudioLayerDescriptor[] = [];
    this.activeIds.forEach((id) => {
      const ch = this.channels.get(id);
      if (ch) {
        out.push({ id: ch.id, group: ch.group, label: ch.label, moduleId: ch.moduleId });
      }
    });
    return out;
  }

  subscribeLayers(listener: LayerListener): () => void {
    this.layerListeners.add(listener);
    listener(this.getActiveLayers());
    return () => {
      this.layerListeners.delete(listener);
    };
  }

  private emitLayers(): void {
    const snap = this.getActiveLayers();
    this.layerListeners.forEach(fn => fn(snap));
  }

  setSoundscapeDuck(ownerId: string, scale: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(scale) ? scale : 1));
    const prev = this.getSoundscapeDuckFactor();
    if (clamped >= 0.999) {
      this.soundscapeDucks.delete(ownerId);
    } else {
      this.soundscapeDucks.set(ownerId, clamped);
    }
    if (Math.abs(this.getSoundscapeDuckFactor() - prev) > 0.005) {
      this.emitDuck();
    }
  }

  clearSoundscapeDuck(ownerId: string): void {
    if (!this.soundscapeDucks.has(ownerId)) return;
    const prev = this.getSoundscapeDuckFactor();
    this.soundscapeDucks.delete(ownerId);
    if (Math.abs(this.getSoundscapeDuckFactor() - prev) > 0.005) {
      this.emitDuck();
    }
  }

  getSoundscapeDuckFactor(): number {
    let minScale = 1;
    this.soundscapeDucks.forEach(v => {
      if (v < minScale) minScale = v;
    });
    return minScale;
  }

  subscribeDuck(listener: DuckListener): () => void {
    this.duckListeners.add(listener);
    listener(this.getSoundscapeDuckFactor());
    return () => {
      this.duckListeners.delete(listener);
    };
  }

  private emitDuck(): void {
    const factor = this.getSoundscapeDuckFactor();
    this.duckListeners.forEach(fn => fn(factor));
  }

  setBlindTrialLock(ownerId: string, locked: boolean): void {
    const prev = this.isBlindTrialLocked();
    if (locked) {
      this.blindTrialOwners.add(ownerId);
    } else {
      this.blindTrialOwners.delete(ownerId);
    }
    if (this.isBlindTrialLocked() !== prev) {
      this.emitBlindLock();
    }
  }

  isBlindTrialLocked(): boolean {
    return this.blindTrialOwners.size > 0;
  }

  subscribeBlindLock(listener: BlindLockListener): () => void {
    this.blindLockListeners.add(listener);
    listener(this.isBlindTrialLocked());
    return () => {
      this.blindLockListeners.delete(listener);
    };
  }

  private emitBlindLock(): void {
    const locked = this.isBlindTrialLocked();
    this.blindLockListeners.forEach(fn => fn(locked));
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
