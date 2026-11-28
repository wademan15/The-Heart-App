import { audioArbiter, createAudioContext } from './audioArbiter';

export interface SensoryCueConfig {
  voiceEnabled: boolean;
  chimesEnabled: boolean;
  binauralEnabled: boolean;
  visualPulseEnabled: boolean;
  masterVolume: number; // 0.0 - 1.0
  voiceRate: number;    // 0.75 - 1.15
}

export type ChimeVoice = 'crystal' | 'bowl' | 'tick' | 'lock' | 'release' | 'heartbeat';

const DEFAULT_CONFIG: SensoryCueConfig = {
  voiceEnabled: true,
  chimesEnabled: true,
  binauralEnabled: false,
  visualPulseEnabled: true,
  masterVolume: 0.65,
  voiceRate: 0.92
};

type ConfigListener = (cfg: SensoryCueConfig) => void;

/**
 * Unified Eyes-Closed Sensory Cue Engine
 * Coordinates Web Speech API spoken prompts, procedural Web Audio harmonic chimes,
 * stereo-panned Left/Right markers, precise R-peak scheduled tones, and
 * adaptive stereo binaural beat synthesis through the shared AudioArbiter.
 */
class SensoryCueEngineService {
  private config: SensoryCueConfig = { ...DEFAULT_CONFIG };
  private listeners = new Set<ConfigListener>();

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
    audioArbiter.register('sensory-binaural', 'DRONE', () => {
      this.stopBinauralInternal();
    });
  }

  public getConfig(): SensoryCueConfig {
    return { ...this.config };
  }

  public updateConfig(partial: Partial<SensoryCueConfig>): SensoryCueConfig {
    this.config = { ...this.config, ...partial };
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
    this.listeners.forEach(fn => fn(this.getConfig()));
    return this.getConfig();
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
   * Spoken eyes-closed voice cue via browser Web Speech API.
   * Cancels stale queued speech when interrupt=true so phase transitions stay crisp.
   */
  public speak(text: string, options?: { interrupt?: boolean; force?: boolean }): void {
    if (!this.config.voiceEnabled && !options?.force) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const now = Date.now();
    if (!options?.force && text === this.lastSpokenText && now - this.lastSpokenAt < 2500) {
      return;
    }
    this.lastSpokenText = text;
    this.lastSpokenAt = now;

    try {
      const synth = window.speechSynthesis;
      if (options?.interrupt !== false) {
        synth.cancel();
      }
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = this.config.voiceRate;
      utter.pitch = 0.96;
      utter.volume = Math.max(0.1, Math.min(1, this.config.masterVolume));

      const voices = synth.getVoices();
      const preferred =
        voices.find(v => /en/i.test(v.lang) && /natural|samantha|google us english|daniel|karen/i.test(v.name)) ||
        voices.find(v => /en/i.test(v.lang));
      if (preferred) utter.voice = preferred;

      synth.speak(utter);
    } catch {
      // Gracefully ignore speech synthesis errors in restricted environments
    }
  }

  public cancelSpeech(): void {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
  }

  /**
   * Play a procedurally synthesized harmonic chime or tactile marker.
   * Supports stereo panning (-1 left .. +1 right) for Dyadic Sync & spatial orientation.
   */
  public playChime(
    kind: ChimeVoice = 'crystal',
    options?: { freqHz?: number; pan?: number; gainScale?: number; force?: boolean }
  ): void {
    if (!this.config.chimesEnabled && !options?.force) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const vol = Math.max(0.02, this.config.masterVolume * (options?.gainScale ?? 1));
    const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, options?.pan ?? 0)), now);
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
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + delaySec);

      g.gain.setValueAtTime(0.0001, now + delaySec);
      g.gain.linearRampToValueAtTime(peakGain * vol, now + delaySec + attackSec);
      g.gain.exponentialRampToValueAtTime(0.0001, now + delaySec + attackSec + decaySec);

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
      osc.start(now + delaySec);
      osc.stop(now + delaySec + attackSec + decaySec + 0.04);
    };

    const base = options?.freqHz;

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
    const ctx = this.ensureContext();
    if (!ctx) return;

    const start = ctx.currentTime + Math.max(0, offsetMs) / 1000;
    const dur = Math.max(0.02, durationMs / 1000);
    const vol = Math.max(0.04, this.config.masterVolume * 0.24);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqHz, start);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(vol, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    let panner: StereoPannerNode | null = null;
    if (typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), start);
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
    const ctx = this.ensureContext();
    if (!ctx) return;

    const clampedBase = Math.max(90, Math.min(440, baseHz));
    const clampedBeat = Math.max(0.5, Math.min(20, beatHz));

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
    audioArbiter.claim('sensory-binaural', 'DRONE');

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
