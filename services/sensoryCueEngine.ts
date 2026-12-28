import { audioArbiter, createAudioContext } from './audioArbiter.ts';
import {
  DEFAULT_VOICE_ID,
  VOICE_SAMPLE_LINE,
  clipIdsFor,
  isVoiceId,
  type VoiceId
} from './voiceCatalog.ts';
import { voicePlayer } from './voicePlayer.ts';

export interface SensoryCueConfig {
  voiceEnabled: boolean;
  chimesEnabled: boolean;
  binauralEnabled: boolean;
  visualPulseEnabled: boolean;
  masterVolume: number;     // 0.0 - 1.0
  voiceId: VoiceId;
  voiceVolume: number;      // 0.10 - 1.00 (relative to masterVolume)
  voiceLeadInChime: boolean;
}

export type ChimeVoice = 'crystal' | 'bowl' | 'tick' | 'lock' | 'release' | 'heartbeat';

const STORAGE_KEY = 'heartapp_sensory_cue_v1';

const DEFAULT_CONFIG: SensoryCueConfig = {
  voiceEnabled: true,
  chimesEnabled: true,
  binauralEnabled: false,
  visualPulseEnabled: true,
  masterVolume: 0.65,
  voiceId: DEFAULT_VOICE_ID,
  voiceVolume: 0.9,
  voiceLeadInChime: false
};

type ConfigListener = (cfg: SensoryCueConfig) => void;
type SpeakingListener = (speaking: boolean) => void;

/** Someone who taps a voice is waiting to hear it. */
const SAMPLE_WAIT_MS = 12_000;

interface SpeakOptions {
  interrupt?: boolean;
  force?: boolean;
  leadIn?: boolean;
  /** How long the line may take to load: a slow phone still speaks lines that are not tied to a moment. */
  waitMs?: number;
}

interface QueuedUtterance {
  waitMs?: number;
  text: string;
  voiceId: VoiceId;
  clipIds: string[];
  leadIn: boolean;
  force: boolean;
}

const clamp = (val: number, min: number, max: number): number =>
  Number.isFinite(val) ? Math.max(min, Math.min(max, val)) : min;

const loadPersistedConfig = (): SensoryCueConfig => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_CONFIG };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw) as Partial<SensoryCueConfig>;
    const voiceVol = clamp(parsed.voiceVolume ?? DEFAULT_CONFIG.voiceVolume, 0.1, 1.0);
    return {
      voiceEnabled:
        typeof parsed.voiceEnabled === 'boolean' ? parsed.voiceEnabled : DEFAULT_CONFIG.voiceEnabled,
      chimesEnabled:
        typeof parsed.chimesEnabled === 'boolean' ? parsed.chimesEnabled : DEFAULT_CONFIG.chimesEnabled,
      binauralEnabled: false, // Never auto-start continuous binaural oscillators on page load
      visualPulseEnabled:
        typeof parsed.visualPulseEnabled === 'boolean'
          ? parsed.visualPulseEnabled
          : DEFAULT_CONFIG.visualPulseEnabled,
      masterVolume: clamp(parsed.masterVolume ?? DEFAULT_CONFIG.masterVolume, 0, 1),
      voiceId: isVoiceId(parsed.voiceId) ? parsed.voiceId : DEFAULT_CONFIG.voiceId,
      voiceVolume: voiceVol,
      voiceLeadInChime:
        typeof parsed.voiceLeadInChime === 'boolean'
          ? parsed.voiceLeadInChime
          : DEFAULT_CONFIG.voiceLeadInChime
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
};

/**
 * Unified Eyes-Closed Sensory Cue Engine
 * Coordinates recorded MP3 spoken voice prompts across five voices,
 * procedural Web Audio harmonic chimes, stereo-panned Left/Right markers,
 * precise R-peak scheduled tones, and adaptive stereo binaural beat synthesis
 * through the shared AudioArbiter.
 */
class SensoryCueEngineService {
  private config: SensoryCueConfig = loadPersistedConfig();
  private listeners = new Set<ConfigListener>();
  private speakingListeners = new Set<SpeakingListener>();

  private isSpeakingNow = false;
  private speechActive = false;
  private speechGen = 0;
  private speechQueue: QueuedUtterance[] = [];
  private leadInTimer: ReturnType<typeof setTimeout> | null = null;
  private warnedTexts = new Set<string>();

  private ctx: AudioContext | null = null;
  private binauralNodes: {
    leftOsc: OscillatorNode;
    rightOsc: OscillatorNode;
    leftPan: StereoPannerNode;
    rightPan: StereoPannerNode;
    masterGain: GainNode;
    filter: BiquadFilterNode;
    baseHz: number;
    beatHz: number;
    ownerId: string;
  } | null = null;

  private lastSpokenText = '';
  private lastSpokenAt = 0;

  constructor() {
    audioArbiter.register('sensory-binaural', 'BINAURAL', () => {
      this.stopBinauralInternal();
      if (this.config.binauralEnabled) {
        this.config.binauralEnabled = false;
        this.listeners.forEach(fn => fn(this.getConfig()));
      }
    });

    // Master mute cancels voice playback and queue without clashing with session-voice's VOICE group
    audioArbiter.subscribeMute(muted => {
      if (muted) {
        this.cancelSpeech();
      }
    });
  }

  private persistConfig(): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      const { binauralEnabled: _omit, ...persistable } = this.config;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(persistable));
    } catch {
      // Ignore storage quota or privacy mode errors
    }
  }

  private notifySpeaking(speaking: boolean, force = false): void {
    if (!force && this.isSpeakingNow === speaking) return;
    this.isSpeakingNow = speaking;
    this.speakingListeners.forEach(fn => fn(speaking));
  }

  private warnOnce(text: string, detail: string): void {
    if (this.warnedTexts.has(text)) return;
    this.warnedTexts.add(text);
    console.warn(`[sensoryCueEngine] ${detail}: "${text}"`);
  }

  public isSpeaking(): boolean {
    return this.isSpeakingNow;
  }

  public subscribeSpeaking(listener: SpeakingListener): () => void {
    this.speakingListeners.add(listener);
    listener(this.isSpeakingNow);
    return () => {
      this.speakingListeners.delete(listener);
    };
  }

  public getConfig(): SensoryCueConfig {
    return { ...this.config };
  }

  public updateConfig(partial: Partial<SensoryCueConfig>): SensoryCueConfig {
    const next: SensoryCueConfig = {
      ...this.config,
      ...partial
    };

    next.masterVolume = clamp(next.masterVolume, 0, 1);
    next.voiceVolume = clamp(next.voiceVolume, 0.1, 1.0);
    next.voiceId = isVoiceId(next.voiceId) ? next.voiceId : this.config.voiceId;

    this.config = next;

    if (!this.config.voiceEnabled) {
      this.cancelSpeech();
    }
    if (!this.config.binauralEnabled && this.binauralNodes) {
      this.stopBinaural();
    } else if (this.binauralNodes && this.ctx) {
      this.binauralNodes.masterGain.gain.setTargetAtTime(
        0.09 * this.config.masterVolume,
        this.ctx.currentTime,
        0.12
      );
    }

    this.persistConfig();
    this.listeners.forEach(fn => fn(this.getConfig()));
    return this.getConfig();
  }

  public resetVoiceDefaults(): SensoryCueConfig {
    return this.updateConfig({
      voiceId: DEFAULT_CONFIG.voiceId,
      voiceVolume: DEFAULT_CONFIG.voiceVolume,
      voiceLeadInChime: DEFAULT_CONFIG.voiceLeadInChime
    });
  }

  public preloadSpeech(texts: readonly string[]): Promise<void> {
    const ids = new Set<string>();
    for (const text of texts) {
      const seq = clipIdsFor(text);
      if (!seq) continue;
      for (const id of seq) ids.add(id);
    }
    if (ids.size === 0) return Promise.resolve();
    return voicePlayer.preload(this.config.voiceId, Array.from(ids));
  }

  public previewVoice(voiceId?: VoiceId): void {
    const targetVoice = voiceId && isVoiceId(voiceId) ? voiceId : this.config.voiceId;
    this.speakWithVoice(VOICE_SAMPLE_LINE, targetVoice, { interrupt: true, force: true, waitMs: SAMPLE_WAIT_MS });
  }

  public subscribe(listener: ConfigListener): () => void {
    this.listeners.add(listener);
    listener(this.getConfig());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = createAudioContext();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /**
   * Spoken eyes-closed voice cue via recorded MP3 clips in the active voice.
   * Cancels stale queued speech when interrupt=true so phase transitions stay crisp.
   */
  public speak(text: string, options?: SpeakOptions): void {
    this.speakWithVoice(text, this.config.voiceId, options);
  }

  private speakWithVoice(
    text: string,
    voiceId: VoiceId,
    options?: SpeakOptions
  ): void {
    if (audioArbiter.isMuted()) return; // Master mute is absolute, even for forced cues
    if (!this.config.voiceEnabled && !options?.force) return;

    const now = Date.now();
    if (!options?.force && text === this.lastSpokenText && now - this.lastSpokenAt < 2500) {
      return;
    }
    this.lastSpokenText = text;
    this.lastSpokenAt = now;

    const clipIds = clipIdsFor(text);
    const interrupt = options?.interrupt !== false;

    if (!clipIds || clipIds.length === 0) {
      this.warnOnce(text, 'Unknown spoken text');
      if (interrupt) {
        this.clearPendingSpeech();
        this.notifySpeaking(false, true);
      } else if (!this.speechActive) {
        this.notifySpeaking(false, true);
      }
      return;
    }

    const item: QueuedUtterance = {
      text,
      voiceId,
      clipIds,
      leadIn: options?.leadIn !== false,
      force: Boolean(options?.force),
      waitMs: options?.waitMs
    };

    if (interrupt) {
      this.clearPendingSpeech();
      this.dispatchSpeechItem(item);
      return;
    }

    if (this.speechActive || this.leadInTimer !== null || voicePlayer.isPlaying()) {
      this.speechQueue.push(item);
      return;
    }

    this.dispatchSpeechItem(item);
  }

  private clearPendingSpeech(): void {
    this.speechGen += 1;
    this.speechQueue.length = 0;
    this.speechActive = false;
    if (this.leadInTimer !== null) {
      clearTimeout(this.leadInTimer);
      this.leadInTimer = null;
    }
    voicePlayer.stop();
  }

  private dispatchSpeechItem(item: QueuedUtterance): void {
    const gen = this.speechGen;
    this.speechActive = true;

    const startPlayback = () => {
      if (gen !== this.speechGen || audioArbiter.isMuted()) {
        this.speechActive = false;
        this.notifySpeaking(false);
        return;
      }

      const volume = Math.max(0.05, Math.min(1, this.config.masterVolume * this.config.voiceVolume));
      let hadError = false;
      voicePlayer.play(item.voiceId, item.clipIds, {
        volume,
        loadTimeoutMs: item.waitMs,
        onStart: () => {
          if (gen === this.speechGen) {
            this.notifySpeaking(true);
          }
        },
        onError: err => {
          hadError = true;
          const msg = err instanceof Error ? err.message : 'Unable to load voice clip';
          this.warnOnce(item.text, msg);
        },
        onEnd: () => {
          if (gen !== this.speechGen) return;
          this.speechActive = false;
          const next = this.speechQueue.shift();
          if (next && !audioArbiter.isMuted()) {
            this.dispatchSpeechItem(next);
          } else {
            this.notifySpeaking(false, hadError);
          }
        }
      });
    };

    if (item.leadIn && this.config.voiceLeadInChime && this.config.chimesEnabled) {
      this.playChime('crystal', { freqHz: 528, gainScale: 0.28, force: item.force });
      this.leadInTimer = setTimeout(() => {
        this.leadInTimer = null;
        startPlayback();
      }, 160);
    } else {
      startPlayback();
    }
  }

  public cancelSpeech(): void {
    this.clearPendingSpeech();
    this.notifySpeaking(false);
  }

  /**
   * Play a procedurally synthesized harmonic chime or tactile marker.
   * Supports stereo panning (-1 left .. +1 right) for Dyadic Sync & spatial orientation.
   */
  public playChime(
    kind: ChimeVoice = 'crystal',
    options?: { freqHz?: number; pan?: number; gainScale?: number; force?: boolean }
  ): void {
    if (audioArbiter.isMuted()) return; // Master mute is absolute, even for forced cues
    if (!this.config.chimesEnabled && !options?.force) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const gainScale =
      typeof options?.gainScale === 'number' && Number.isFinite(options.gainScale) ? options.gainScale : 1;
    const vol = Math.max(0.02, this.config.masterVolume * gainScale);
    const rawPan = typeof options?.pan === 'number' && Number.isFinite(options.pan) ? options.pan : 0;
    const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, rawPan)), now);
      panner.connect(ctx.destination);
    }
    const out = panner || ctx.destination;

    let activePartials = 0;
    const triggerPartial = (
      freq: number,
      peakGain: number,
      attackSec: number,
      decaySec: number,
      type: OscillatorType = 'sine',
      delaySec = 0
    ) => {
      const safeFreq = Number.isFinite(freq) && freq > 0 ? Math.max(40, Math.min(4000, freq)) : 528;
      const safePeak = Number.isFinite(peakGain) && peakGain > 0 ? peakGain : 0.1;
      const safeAtk = Number.isFinite(attackSec) && attackSec >= 0 ? attackSec : 0.015;
      const safeDec = Number.isFinite(decaySec) && decaySec > 0 ? decaySec : 0.5;
      const safeDelay = Number.isFinite(delaySec) && delaySec >= 0 ? delaySec : 0;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(safeFreq, now + safeDelay);

      g.gain.setValueAtTime(0.0001, now + safeDelay);
      g.gain.linearRampToValueAtTime(Math.max(0.0002, safePeak * vol), now + safeDelay + safeAtk);
      g.gain.exponentialRampToValueAtTime(0.0001, now + safeDelay + safeAtk + safeDec);

      osc.connect(g);
      g.connect(out);
      activePartials++;
      osc.onended = () => {
        try {
          osc.disconnect();
          g.disconnect();
        } catch {
          // Already disconnected
        }
        activePartials--;
        if (activePartials <= 0 && panner) {
          try {
            panner.disconnect();
          } catch {
            // Already disconnected
          }
        }
      };
      osc.start(now + safeDelay);
      osc.stop(now + safeDelay + safeAtk + safeDec + 0.04);
    };

    const base =
      typeof options?.freqHz === 'number' && Number.isFinite(options.freqHz) && options.freqHz > 0
        ? options.freqHz
        : undefined;

    switch (kind) {
      case 'bowl': {
        const f = base ?? 216;
        triggerPartial(f, 0.22, 0.035, 2.4, 'sine');
        triggerPartial(f * 2.756, 0.07, 0.02, 1.5, 'sine');
        triggerPartial(f * 1.004, 0.08, 0.04, 2.2, 'sine');
        break;
      }
      case 'crystal': {
        const f = base ?? 528;
        triggerPartial(f, 0.16, 0.012, 1.15, 'sine');
        triggerPartial(f * 2, 0.045, 0.01, 0.7, 'sine');
        break;
      }
      case 'lock': {
        const f = base ?? 396;
        triggerPartial(f, 0.13, 0.02, 1.2, 'sine', 0);
        triggerPartial(f * 1.25, 0.11, 0.02, 1.25, 'sine', 0.07);
        triggerPartial(f * 1.5, 0.12, 0.02, 1.45, 'sine', 0.14);
        break;
      }
      case 'release': {
        const f = base ?? 432;
        triggerPartial(f * 1.25, 0.11, 0.015, 0.7, 'sine', 0);
        triggerPartial(f, 0.14, 0.02, 1.2, 'sine', 0.12);
        break;
      }
      case 'heartbeat': {
        const f = base ?? 164;
        triggerPartial(f, 0.16, 0.008, 0.24, 'triangle');
        triggerPartial(f * 1.5, 0.06, 0.006, 0.16, 'sine', 0.02);
        break;
      }
      case 'tick':
      default: {
        const f = base ?? 660;
        triggerPartial(f, 0.11, 0.005, 0.11, 'sine');
        break;
      }
    }
  }

  /**
   * Schedule an exact acoustic pulse at `offsetMs` from now (used by Whitehead R+200ms / R+500ms HEP task).
   */
  public playScheduledTone(
    offsetMs: number,
    freqHz: number = 587.33,
    durationMs: number = 65,
    pan: number = 0
  ): void {
    if (audioArbiter.isMuted()) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const safeOffset = Number.isFinite(offsetMs) ? Math.max(0, offsetMs) : 0;
    const safeFreq = Number.isFinite(freqHz) && freqHz > 0 ? Math.max(40, Math.min(4000, freqHz)) : 587.33;
    const safeDurMs = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 65;
    const safePan = Number.isFinite(pan) ? Math.max(-1, Math.min(1, pan)) : 0;

    const start = ctx.currentTime + safeOffset / 1000;
    const dur = Math.max(0.02, safeDurMs / 1000);
    const vol = Math.max(0.04, this.config.masterVolume * 0.24);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(safeFreq, start);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(vol, start + Math.min(0.02, dur * 0.4));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    let panner: StereoPannerNode | null = null;
    if (typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(safePan, start);
      osc.connect(gain);
      gain.connect(panner);
      panner.connect(ctx.destination);
    } else {
      osc.connect(gain);
      gain.connect(ctx.destination);
    }

    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
        panner?.disconnect();
      } catch {
        // Already disconnected
      }
    };

    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  /**
   * Start or smoothly retune continuous stereo binaural beat synthesis.
   * Left ear receives `baseHz`, right ear receives `baseHz + beatHz` (f_beat = |f_b - f_a|).
   */
  public startOrUpdateBinaural(ownerId: string, baseHz: number, beatHz: number): void {
    if (audioArbiter.isMuted()) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const safeBase = Number.isFinite(baseHz) ? baseHz : 144;
    const safeBeat = Number.isFinite(beatHz) ? beatHz : 7.0;
    const clampedBase = Math.max(90, Math.min(440, safeBase));
    const clampedBeat = Math.max(0.5, Math.min(20, safeBeat));

    if (!this.config.binauralEnabled) {
      this.config.binauralEnabled = true;
      this.listeners.forEach(fn => fn(this.getConfig()));
    }

    if (this.binauralNodes && this.binauralNodes.ownerId === ownerId) {
      const now = ctx.currentTime;
      this.binauralNodes.leftOsc.frequency.setTargetAtTime(clampedBase, now, 0.15);
      this.binauralNodes.rightOsc.frequency.setTargetAtTime(clampedBase + clampedBeat, now, 0.15);
      this.binauralNodes.baseHz = clampedBase;
      this.binauralNodes.beatHz = clampedBeat;
      return;
    }

    this.stopBinauralInternal();
    audioArbiter.claim('sensory-binaural', 'BINAURAL');

    const now = ctx.currentTime;
    const leftOsc = ctx.createOscillator();
    const rightOsc = ctx.createOscillator();
    leftOsc.type = 'sine';
    rightOsc.type = 'sine';
    leftOsc.frequency.setValueAtTime(clampedBase, now);
    rightOsc.frequency.setValueAtTime(clampedBase + clampedBeat, now);

    const leftPan = ctx.createStereoPanner();
    const rightPan = ctx.createStereoPanner();
    leftPan.pan.setValueAtTime(-0.85, now);
    rightPan.pan.setValueAtTime(0.85, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(620, now);
    filter.Q.setValueAtTime(-3.0103, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(0.09 * this.config.masterVolume, now + 0.6);

    leftOsc.connect(leftPan);
    rightOsc.connect(rightPan);
    leftPan.connect(filter);
    rightPan.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    leftOsc.start(now);
    rightOsc.start(now);

    this.binauralNodes = {
      leftOsc,
      rightOsc,
      leftPan,
      rightPan,
      masterGain,
      filter,
      baseHz: clampedBase,
      beatHz: clampedBeat,
      ownerId
    };
    this.listeners.forEach(fn => fn(this.getConfig()));
  }

  public isBinauralActive(ownerId?: string): boolean {
    if (!this.binauralNodes) return false;
    return ownerId ? this.binauralNodes.ownerId === ownerId : true;
  }

  public getActiveBinauralInfo(): { baseHz: number; beatHz: number; ownerId: string } | null {
    if (!this.binauralNodes) return null;
    return {
      baseHz: this.binauralNodes.baseHz,
      beatHz: this.binauralNodes.beatHz,
      ownerId: this.binauralNodes.ownerId
    };
  }

  private stopBinauralInternal(): void {
    if (!this.binauralNodes) return;
    const nodes = this.binauralNodes;
    this.binauralNodes = null;
    try {
      const ctx = this.ctx;
      if (ctx && ctx.state !== 'closed') {
        const now = ctx.currentTime;
        nodes.masterGain.gain.cancelScheduledValues(now);
        nodes.masterGain.gain.setTargetAtTime(0.0001, now, 0.08);
        setTimeout(() => {
          try {
            nodes.leftOsc.stop();
            nodes.rightOsc.stop();
            nodes.leftOsc.disconnect();
            nodes.rightOsc.disconnect();
            nodes.leftPan.disconnect();
            nodes.rightPan.disconnect();
            nodes.filter.disconnect();
            nodes.masterGain.disconnect();
          } catch {
            // Already stopped
          }
        }, 250);
      } else {
        nodes.leftOsc.stop();
        nodes.rightOsc.stop();
        nodes.leftOsc.disconnect();
        nodes.rightOsc.disconnect();
        nodes.leftPan.disconnect();
        nodes.rightPan.disconnect();
        nodes.filter.disconnect();
        nodes.masterGain.disconnect();
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  public stopBinaural(ownerId?: string): void {
    if (ownerId && this.binauralNodes && this.binauralNodes.ownerId !== ownerId) return;
    this.stopBinauralInternal();
    audioArbiter.release('sensory-binaural');
    if (this.config.binauralEnabled) {
      this.config.binauralEnabled = false;
      this.listeners.forEach(fn => fn(this.getConfig()));
    }
  }
}

export const sensoryCueEngine = new SensoryCueEngineService();
