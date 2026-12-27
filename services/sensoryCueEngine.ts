import { audioArbiter, createAudioContext } from './audioArbiter.ts';

export type VoicePresetId = 'calm' | 'warm' | 'crisp' | 'whisper' | 'custom';

export interface VoicePresetDefinition {
  id: Exclude<VoicePresetId, 'custom'>;
  label: string;
  description: string;
  rate: number;
  pitch: number;
  volume: number;
}

export const VOICE_PRESETS: VoicePresetDefinition[] = [
  {
    id: 'calm',
    label: 'Calm Guide',
    description: 'Balanced somatic pacing',
    rate: 0.92,
    pitch: 0.96,
    volume: 0.9
  },
  {
    id: 'warm',
    label: 'Warm Deep',
    description: 'Slow, grounded lower timbre',
    rate: 0.84,
    pitch: 0.82,
    volume: 0.95
  },
  {
    id: 'crisp',
    label: 'Crisp Lab',
    description: 'Clear telemetry readout',
    rate: 1.08,
    pitch: 1.04,
    volume: 1.0
  },
  {
    id: 'whisper',
    label: 'Soft Drift',
    description: 'Gentle eyes-closed cueing',
    rate: 0.78,
    pitch: 0.9,
    volume: 0.62
  }
];

export const DEFAULT_VOICE_PREVIEW_PHRASE =
  'Breathe gently. Heart coherence is settling into steady resonance.';

export interface SensoryCueConfig {
  voiceEnabled: boolean;
  chimesEnabled: boolean;
  binauralEnabled: boolean;
  visualPulseEnabled: boolean;
  masterVolume: number;     // 0.0 - 1.0
  voiceRate: number;        // 0.60 - 1.40
  voicePitch: number;       // 0.50 - 1.50
  voiceVolume: number;      // 0.10 - 1.00 (relative to masterVolume)
  voiceURI: string;         // '' = auto-select best natural voice
  voicePreset: VoicePresetId;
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
  voiceRate: 0.92,
  voicePitch: 0.96,
  voiceVolume: 0.9,
  voiceURI: '',
  voicePreset: 'calm',
  voiceLeadInChime: false
};

type ConfigListener = (cfg: SensoryCueConfig) => void;
type VoicesListener = (voices: SpeechSynthesisVoice[]) => void;
type SpeakingListener = (speaking: boolean) => void;

const clamp = (val: number, min: number, max: number): number =>
  Number.isFinite(val) ? Math.max(min, Math.min(max, val)) : min;

const detectMatchingPreset = (rate: number, pitch: number, volume: number): VoicePresetId => {
  const match = VOICE_PRESETS.find(
    p =>
      Math.abs(p.rate - rate) < 0.015 &&
      Math.abs(p.pitch - pitch) < 0.015 &&
      Math.abs(p.volume - volume) < 0.025
  );
  return match ? match.id : 'custom';
};

const loadPersistedConfig = (): SensoryCueConfig => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_CONFIG };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw) as Partial<SensoryCueConfig>;
    const rate = clamp(parsed.voiceRate ?? DEFAULT_CONFIG.voiceRate, 0.6, 1.4);
    const pitch = clamp(parsed.voicePitch ?? DEFAULT_CONFIG.voicePitch, 0.5, 1.5);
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
      voiceRate: rate,
      voicePitch: pitch,
      voiceVolume: voiceVol,
      voiceURI: typeof parsed.voiceURI === 'string' ? parsed.voiceURI : '',
      voicePreset: detectMatchingPreset(rate, pitch, voiceVol),
      voiceLeadInChime:
        typeof parsed.voiceLeadInChime === 'boolean'
          ? parsed.voiceLeadInChime
          : DEFAULT_CONFIG.voiceLeadInChime
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
};

const scoreVoice = (voice: SpeechSynthesisVoice): number => {
  let score = 0;
  const lang = (voice.lang || '').toLowerCase();
  const name = (voice.name || '').toLowerCase();
  if (lang.startsWith('en')) score += 40;
  if (/natural|neural|enhanced|premium|online/.test(name)) score += 30;
  if (/samantha|google us english|google uk english|daniel|karen|ava|allison|serena|aria|jenny/.test(name)) {
    score += 20;
  }
  if (voice.localService) score += 5;
  if (voice.default) score += 3;
  return score;
};

/**
 * Unified Eyes-Closed Sensory Cue Engine
 * Coordinates Web Speech API spoken prompts, customizable voice profiles,
 * procedural Web Audio harmonic chimes, stereo-panned Left/Right markers,
 * precise R-peak scheduled tones, and adaptive stereo binaural beat synthesis
 * through the shared AudioArbiter.
 */
class SensoryCueEngineService {
  private config: SensoryCueConfig = loadPersistedConfig();
  private listeners = new Set<ConfigListener>();
  private voicesListeners = new Set<VoicesListener>();
  private speakingListeners = new Set<SpeakingListener>();

  private cachedVoices: SpeechSynthesisVoice[] = [];
  private isSpeakingNow = false;
  private leadInTimer: ReturnType<typeof setTimeout> | null = null;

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

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.refreshVoices();
      const synth = window.speechSynthesis;
      if (typeof synth.addEventListener === 'function') {
        synth.addEventListener('voiceschanged', () => this.refreshVoices());
      } else {
        synth.onvoiceschanged = () => this.refreshVoices();
      }
    }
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

  private notifySpeaking(speaking: boolean): void {
    if (this.isSpeakingNow === speaking) return;
    this.isSpeakingNow = speaking;
    this.speakingListeners.forEach(fn => fn(speaking));
  }

  public refreshVoices(): SpeechSynthesisVoice[] {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      this.cachedVoices = [];
      return [];
    }
    try {
      const raw = window.speechSynthesis.getVoices() || [];
      const sorted = [...raw].sort((a, b) => {
        const diff = scoreVoice(b) - scoreVoice(a);
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name);
      });
      this.cachedVoices = sorted;
      this.voicesListeners.forEach(fn => fn([...this.cachedVoices]));
      return [...this.cachedVoices];
    } catch {
      return [...this.cachedVoices];
    }
  }

  public getAvailableVoices(): SpeechSynthesisVoice[] {
    if (this.cachedVoices.length === 0) {
      return this.refreshVoices();
    }
    return [...this.cachedVoices];
  }

  public getResolvedVoice(voices?: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
    const list = voices ?? this.getAvailableVoices();
    if (list.length === 0) return null;

    if (this.config.voiceURI) {
      const exact = list.find(v => v.voiceURI === this.config.voiceURI);
      if (exact) return exact;
    }

    return (
      list.find(
        v => /en/i.test(v.lang) && /natural|neural|samantha|google us english|daniel|karen|aria/i.test(v.name)
      ) ||
      list.find(v => /en/i.test(v.lang)) ||
      list[0]
    );
  }

  public subscribeVoices(listener: VoicesListener): () => void {
    this.voicesListeners.add(listener);
    listener(this.getAvailableVoices());
    return () => {
      this.voicesListeners.delete(listener);
    };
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
    next.voiceRate = clamp(next.voiceRate, 0.6, 1.4);
    next.voicePitch = clamp(next.voicePitch, 0.5, 1.5);
    next.voiceVolume = clamp(next.voiceVolume, 0.1, 1.0);

    if (
      partial.voicePreset === undefined &&
      (partial.voiceRate !== undefined ||
        partial.voicePitch !== undefined ||
        partial.voiceVolume !== undefined)
    ) {
      next.voicePreset = detectMatchingPreset(next.voiceRate, next.voicePitch, next.voiceVolume);
    }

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

  public applyVoicePreset(presetId: Exclude<VoicePresetId, 'custom'>): SensoryCueConfig {
    const preset = VOICE_PRESETS.find(p => p.id === presetId);
    if (!preset) return this.getConfig();
    return this.updateConfig({
      voicePreset: preset.id,
      voiceRate: preset.rate,
      voicePitch: preset.pitch,
      voiceVolume: preset.volume
    });
  }

  public resetVoiceDefaults(): SensoryCueConfig {
    return this.updateConfig({
      voiceURI: DEFAULT_CONFIG.voiceURI,
      voiceRate: DEFAULT_CONFIG.voiceRate,
      voicePitch: DEFAULT_CONFIG.voicePitch,
      voiceVolume: DEFAULT_CONFIG.voiceVolume,
      voicePreset: DEFAULT_CONFIG.voicePreset,
      voiceLeadInChime: DEFAULT_CONFIG.voiceLeadInChime
    });
  }

  public previewVoice(customText?: string): void {
    const trimmed = customText?.trim();
    const phrase = trimmed && trimmed.length > 0 ? trimmed : DEFAULT_VOICE_PREVIEW_PHRASE;
    this.speak(phrase, { interrupt: true, force: true });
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
  public speak(text: string, options?: { interrupt?: boolean; force?: boolean; leadIn?: boolean }): void {
    if (audioArbiter.isMuted()) return; // Master mute is absolute, even for forced cues
    if (!this.config.voiceEnabled && !options?.force) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const now = Date.now();
    if (!options?.force && text === this.lastSpokenText && now - this.lastSpokenAt < 2500) {
      return;
    }
    this.lastSpokenText = text;
    this.lastSpokenAt = now;

    if (this.leadInTimer) {
      clearTimeout(this.leadInTimer);
      this.leadInTimer = null;
    }

    const dispatchUtterance = () => {
      try {
        const synth = window.speechSynthesis;
        if (options?.interrupt !== false) {
          synth.cancel();
        }
        const utter = new SpeechSynthesisUtterance(text);
        utter.rate = this.config.voiceRate;
        utter.pitch = this.config.voicePitch;
        utter.volume = Math.max(
          0.05,
          Math.min(1, this.config.masterVolume * this.config.voiceVolume)
        );

        const voices = this.getAvailableVoices();
        const chosen = this.getResolvedVoice(voices);
        if (chosen) {
          utter.voice = chosen;
          if (chosen.lang) utter.lang = chosen.lang;
        }

        utter.onstart = () => this.notifySpeaking(true);
        utter.onend = () => this.notifySpeaking(false);
        utter.onerror = () => this.notifySpeaking(false);

        synth.speak(utter);
      } catch {
        this.notifySpeaking(false);
      }
    };

    if (options?.leadIn !== false && this.config.voiceLeadInChime && this.config.chimesEnabled) {
      this.playChime('crystal', { freqHz: 528, gainScale: 0.28, force: options?.force });
      this.leadInTimer = setTimeout(() => {
        this.leadInTimer = null;
        dispatchUtterance();
      }, 160);
    } else {
      dispatchUtterance();
    }
  }

  public cancelSpeech(): void {
    if (this.leadInTimer) {
      clearTimeout(this.leadInTimer);
      this.leadInTimer = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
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
    gain.gain.linearRampToValueAtTime(vol, start + 0.008);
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
