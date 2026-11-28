import { audioArbiter, createAudioContext } from './audioArbiter';
import { sensoryCueEngine } from './sensoryCueEngine';
import { MODULE_MAP, ModuleChapter } from '../config/moduleCatalog';

export interface LiveAudioTelemetry {
  bpm: number;
  coherenceScore: number;
  rmssd: number;
  syntropyIndex: number;
}

export interface ModuleAudioState {
  activeModuleId: string | null;
  activeModuleTitle: string;
  profileLabel: string;
  tuningSummary: string;
  chapter: ModuleChapter | null;
}

type StateListener = (state: ModuleAudioState) => void;

const PROFILE_META: Record<ModuleChapter, { label: string; baseHz: number }> = {
  SANCTUARY: { label: 'Harmonic Bowl · 0.1 Hz Breath Pad', baseHz: 136.1 },
  FRONTIER: { label: 'Stereo 7 Hz Phi-Resonance Field', baseHz: 144 },
  CLINICAL: { label: 'Live Cardiac Pulse Sonification', baseHz: 164 },
  NONLINEAR: { label: 'Phase-Space Harmonic Chord', baseHz: 174 },
  SOMATIC: { label: 'Grounding Thoracic Sub-Harmonic', baseHz: 108 }
};

/**
 * Universal Biophysical Audio Mode Engine across all 44 instruments.
 * Coordinates exclusively through AudioArbiter and respects sensoryCueEngine's
 * Voice, Audio Cues (chimes/sonification), and Master Volume controls.
 */
class ModuleAudioEngineService {
  private ctx: AudioContext | null = null;
  private activeModuleId: string | null = null;
  private activeChapter: ModuleChapter | null = null;
  private listeners = new Set<StateListener>();

  private telemetry: LiveAudioTelemetry = {
    bpm: 64,
    coherenceScore: 72,
    rmssd: 52,
    syntropyIndex: 68
  };

  private nodes: {
    osc1: OscillatorNode;
    osc2: OscillatorNode;
    osc3: OscillatorNode;
    lfo: OscillatorNode;
    lfoGain: GainNode;
    shimmerGain: GainNode;
    filter: BiquadFilterNode;
    masterGain: GainNode;
    panners: StereoPannerNode[];
  } | null = null;

  private pulseTimer: number | null = null;
  private lastMilestoneAt = 0;

  constructor() {
    audioArbiter.register('universal-module-audio', 'DRONE', () => {
      this.stopInternal(false);
    });

    sensoryCueEngine.subscribe(cfg => {
      if (!this.activeModuleId) return;
      if (!cfg.chimesEnabled) {
        // Mute gain smoothly while cues are turned off
        this.applyVolume(0.0001);
      } else {
        this.applyVolume(this.computeTargetGain(cfg.masterVolume));
      }
      this.emit();
    });
  }

  private computeTargetGain(masterVolume: number): number {
    const vol = Math.max(0, Math.min(1, masterVolume));
    // Gentle listening level so voice prompts remain effortlessly intelligible
    return Math.max(0.0001, 0.11 * vol);
  }

  private applyVolume(targetGain: number): void {
    if (!this.nodes || !this.ctx || this.ctx.state === 'closed') return;
    this.nodes.masterGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.15);
  }

  public getState(): ModuleAudioState {
    if (!this.activeModuleId || !this.activeChapter) {
      return {
        activeModuleId: null,
        activeModuleTitle: '',
        profileLabel: '',
        tuningSummary: '',
        chapter: null
      };
    }
    const meta = MODULE_MAP[this.activeModuleId];
    const prof = PROFILE_META[this.activeChapter];
    const bpmStr = this.telemetry.bpm > 0 ? `${Math.round(this.telemetry.bpm)} BPM` : 'Standby';
    const cohStr = `${Math.round(this.telemetry.coherenceScore)}% Coh`;
    const beatHz = (6.8 + (this.telemetry.coherenceScore / 100) * 1.03).toFixed(1);
    const tuningSummary =
      this.activeChapter === 'FRONTIER'
        ? `${beatHz} Hz Beat · ${cohStr}`
        : `${bpmStr} · ${cohStr}`;

    return {
      activeModuleId: this.activeModuleId,
      activeModuleTitle: meta?.shortTitle || this.activeModuleId,
      profileLabel: prof.label,
      tuningSummary,
      chapter: this.activeChapter
    };
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snapshot = this.getState();
    this.listeners.forEach(fn => fn(snapshot));
  }

  public toggle(moduleId: string): boolean {
    if (this.activeModuleId === moduleId) {
      this.stop();
      return false;
    }
    this.start(moduleId);
    return true;
  }

  public start(moduleId: string): void {
    const meta = MODULE_MAP[moduleId];
    const chapter: ModuleChapter = meta?.chapter || 'SANCTUARY';

    // Explicitly activating a module's Audio Mode ensures Audio Cues are audible
    const cfg = sensoryCueEngine.getConfig();
    if (!cfg.chimesEnabled) {
      sensoryCueEngine.updateConfig({ chimesEnabled: true });
    }

    this.stopInternal(false);
    audioArbiter.claim('universal-module-audio', 'DRONE');

    if (typeof window === 'undefined') return;
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = createAudioContext();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    const ctx = this.ctx;
    if (!ctx) return;

    const now = ctx.currentTime;
    const baseHz = PROFILE_META[chapter].baseHz;
    const cohNorm = Math.max(0, Math.min(1, this.telemetry.coherenceScore / 100));

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const osc3 = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const shimmerGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const masterGain = ctx.createGain();
    const panners: StereoPannerNode[] = [];

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340 + cohNorm * 320, now);
    filter.Q.setValueAtTime(0.8, now);

    // Configure chapter-specific synthesis voice
    if (chapter === 'FRONTIER') {
      const beatHz = 6.8 + cohNorm * 1.03;
      osc1.type = 'sine';
      osc2.type = 'sine';
      osc3.type = 'sine';
      osc1.frequency.setValueAtTime(baseHz, now);
      osc2.frequency.setValueAtTime(baseHz + beatHz, now);
      osc3.frequency.setValueAtTime(baseHz * 1.618, now); // Golden ratio phi overtone
      lfo.frequency.setValueAtTime(0.1, now);
      lfoGain.gain.setValueAtTime(0.015, now);
    } else if (chapter === 'NONLINEAR') {
      osc1.type = 'sine';
      osc2.type = 'triangle';
      osc3.type = 'sine';
      osc1.frequency.setValueAtTime(baseHz, now);
      osc2.frequency.setValueAtTime(baseHz * 1.5, now); // Open fifth
      osc3.frequency.setValueAtTime(baseHz * 2.25, now); // Major 9th harmonic
      lfo.frequency.setValueAtTime(0.12, now);
      lfoGain.gain.setValueAtTime(0.018, now);
    } else if (chapter === 'SOMATIC') {
      osc1.type = 'sine';
      osc2.type = 'sine';
      osc3.type = 'triangle';
      osc1.frequency.setValueAtTime(baseHz, now);
      osc2.frequency.setValueAtTime(baseHz * 2, now);
      osc3.frequency.setValueAtTime(baseHz * 1.5, now);
      lfo.frequency.setValueAtTime(0.1, now);
      lfoGain.gain.setValueAtTime(0.025, now);
    } else if (chapter === 'CLINICAL') {
      // Very quiet warm bed beneath rhythmic cardiac pulse ticks
      osc1.type = 'sine';
      osc2.type = 'sine';
      osc3.type = 'sine';
      osc1.frequency.setValueAtTime(baseHz * 0.5, now);
      osc2.frequency.setValueAtTime(baseHz * 0.75, now);
      osc3.frequency.setValueAtTime(baseHz, now);
      lfo.frequency.setValueAtTime(0.1, now);
      lfoGain.gain.setValueAtTime(0.01, now);
    } else {
      // SANCTUARY: Singing bowl fifth + gentle 0.1 Hz resonant wave
      osc1.type = 'sine';
      osc2.type = 'sine';
      osc3.type = 'sine';
      osc1.frequency.setValueAtTime(baseHz, now);
      osc2.frequency.setValueAtTime(baseHz * 1.5, now);
      osc3.frequency.setValueAtTime(baseHz * 2.003, now);
      lfo.frequency.setValueAtTime(0.1, now);
      lfoGain.gain.setValueAtTime(0.022, now);
    }

    shimmerGain.gain.setValueAtTime(0.12 + cohNorm * 0.25, now);

    const g1 = ctx.createGain();
    const g2 = ctx.createGain();
    g1.gain.setValueAtTime(chapter === 'CLINICAL' ? 0.28 : 0.55, now);
    g2.gain.setValueAtTime(chapter === 'CLINICAL' ? 0.16 : 0.42, now);

    osc1.connect(g1);
    osc2.connect(g2);
    osc3.connect(shimmerGain);

    if (typeof ctx.createStereoPanner === 'function') {
      const p1 = ctx.createStereoPanner();
      const p2 = ctx.createStereoPanner();
      p1.pan.setValueAtTime(chapter === 'FRONTIER' ? -0.82 : -0.22, now);
      p2.pan.setValueAtTime(chapter === 'FRONTIER' ? 0.82 : 0.22, now);
      g1.connect(p1);
      g2.connect(p2);
      p1.connect(filter);
      p2.connect(filter);
      panners.push(p1, p2);
    } else {
      g1.connect(filter);
      g2.connect(filter);
    }
    shimmerGain.connect(filter);

    const targetGain = this.computeTargetGain(sensoryCueEngine.getConfig().masterVolume);
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(targetGain, now + 0.65);

    // Subtle 0.1 Hz breathing modulation on master gain
    lfo.connect(lfoGain);
    lfoGain.connect(masterGain.gain);

    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    lfo.start(now);

    this.nodes = {
      osc1,
      osc2,
      osc3,
      lfo,
      lfoGain,
      shimmerGain,
      filter,
      masterGain,
      panners
    };
    this.activeModuleId = moduleId;
    this.activeChapter = chapter;

    // Schedule gentle live BPM-synced cardiac / somatic pulse ticks for CLINICAL & SOMATIC profiles
    if (chapter === 'CLINICAL' || chapter === 'SOMATIC') {
      this.scheduleNextPulse();
    }

    // Play a soft opening chime & optional calm voice orientation
    sensoryCueEngine.playChime(chapter === 'SANCTUARY' ? 'bowl' : 'crystal', {
      freqHz: chapter === 'FRONTIER' ? 432 : 528,
      gainScale: 0.75
    });

    const title = meta?.shortTitle || 'Instrument';
    const bpmText =
      this.telemetry.bpm > 0 ? `Heart rate ${Math.round(this.telemetry.bpm)}, ` : '';
    sensoryCueEngine.speak(
      `${title} audio active. ${bpmText}coherence ${Math.round(this.telemetry.coherenceScore)} percent.`,
      { interrupt: true }
    );

    this.emit();
  }

  private scheduleNextPulse(): void {
    if (this.pulseTimer !== null) {
      window.clearTimeout(this.pulseTimer);
      this.pulseTimer = null;
    }
    if (!this.activeModuleId || (this.activeChapter !== 'CLINICAL' && this.activeChapter !== 'SOMATIC')) {
      return;
    }
    const bpm = Math.max(44, Math.min(130, this.telemetry.bpm || 64));
    const intervalMs = Math.round(60000 / bpm);

    this.pulseTimer = window.setTimeout(() => {
      if (!this.activeModuleId) return;
      const cfg = sensoryCueEngine.getConfig();
      if (cfg.chimesEnabled && cfg.masterVolume > 0.02) {
        const cohNorm = Math.max(0, Math.min(1, this.telemetry.coherenceScore / 100));
        const pitch =
          this.activeChapter === 'CLINICAL'
            ? 155 + cohNorm * 65
            : 112 + cohNorm * 38;
        sensoryCueEngine.playChime('heartbeat', {
          freqHz: pitch,
          gainScale: 0.55
        });
      }
      this.scheduleNextPulse();
    }, intervalMs);
  }

  public updateTelemetry(next: LiveAudioTelemetry): void {
    this.telemetry = next;
    if (!this.activeModuleId || !this.nodes || !this.ctx || this.ctx.state === 'closed') return;

    const now = this.ctx.currentTime;
    const cohNorm = Math.max(0, Math.min(1, next.coherenceScore / 100));
    const cfg = sensoryCueEngine.getConfig();

    // Smoothly open harmonic brightness and shimmer as coherence rises
    this.nodes.filter.frequency.setTargetAtTime(300 + cohNorm * 380, now, 0.45);
    this.nodes.shimmerGain.gain.setTargetAtTime(0.1 + cohNorm * 0.28, now, 0.45);

    if (this.activeChapter === 'FRONTIER') {
      const baseHz = PROFILE_META.FRONTIER.baseHz;
      const beatHz = 6.8 + cohNorm * 1.03;
      this.nodes.osc2.frequency.setTargetAtTime(baseHz + beatHz, now, 0.4);
    }

    // Calm coherence lock milestone cue (at most once per 45 seconds)
    const ts = Date.now();
    if (
      next.coherenceScore >= 82 &&
      ts - this.lastMilestoneAt > 45000 &&
      (cfg.chimesEnabled || cfg.voiceEnabled)
    ) {
      this.lastMilestoneAt = ts;
      if (cfg.chimesEnabled) {
        sensoryCueEngine.playChime('lock', { freqHz: 396, gainScale: 0.6 });
      }
      if (cfg.voiceEnabled) {
        sensoryCueEngine.speak(`Coherence lock at ${Math.round(next.coherenceScore)} percent.`, {
          interrupt: false
        });
      }
    }
  }

  private stopInternal(playRelease: boolean): void {
    if (this.pulseTimer !== null) {
      window.clearTimeout(this.pulseTimer);
      this.pulseTimer = null;
    }

    const hadActive = !!this.activeModuleId;
    this.activeModuleId = null;
    this.activeChapter = null;

    if (this.nodes) {
      const n = this.nodes;
      this.nodes = null;
      try {
        if (this.ctx && this.ctx.state !== 'closed') {
          const now = this.ctx.currentTime;
          n.masterGain.gain.cancelScheduledValues(now);
          n.masterGain.gain.setTargetAtTime(0.0001, now, 0.08);
          window.setTimeout(() => {
            try {
              n.osc1.stop();
              n.osc2.stop();
              n.osc3.stop();
              n.lfo.stop();
              n.osc1.disconnect();
              n.osc2.disconnect();
              n.osc3.disconnect();
              n.lfo.disconnect();
              n.lfoGain.disconnect();
              n.shimmerGain.disconnect();
              n.filter.disconnect();
              n.masterGain.disconnect();
              n.panners.forEach(p => p.disconnect());
            } catch {
              // Already disconnected
            }
          }, 260);
        }
      } catch {
        // Ignore teardown errors
      }
    }

    if (hadActive && playRelease && sensoryCueEngine.getConfig().chimesEnabled) {
      sensoryCueEngine.playChime('release', { freqHz: 432, gainScale: 0.5 });
    }
    this.emit();
  }

  public stop(): void {
    this.stopInternal(true);
    audioArbiter.release('universal-module-audio');
  }
}

export const moduleAudioEngine = new ModuleAudioEngineService();
