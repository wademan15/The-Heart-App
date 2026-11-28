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
  isNativeOverride: boolean;
}

type StateListener = (state: ModuleAudioState) => void;
type HaloListener = (intensity: number) => void;

type PulsePattern = 'none' | 'single' | 'lub_dub' | 'spark_thud' | 'soft_tick';
type BinauralMode = 'none' | 'fixed' | 'coherence_7hz' | 'schumann_783' | 'phi_beat';

interface ModuleAudioSignature {
  label: string;
  baseHz: number;
  oscTypes: [OscillatorType, OscillatorType, OscillatorType];
  ratios: [number, number, number];
  binauralMode: BinauralMode;
  binauralHz?: number;
  lfoHz: number;
  lfoDepth: number;
  panSpread: number;
  bedScale: number;
  pulsePattern: PulsePattern;
  phaseConverge?: boolean;
  openChime: 'bowl' | 'crystal' | 'lock';
  openChimeHz: number;
}

const CHAPTER_DEFAULT_PROFILES: Record<ModuleChapter, ModuleAudioSignature> = {
  SANCTUARY: {
    label: 'Harmonic Bowl · 0.10 Hz Breath Pad',
    baseHz: 136.1,
    oscTypes: ['sine', 'sine', 'sine'],
    ratios: [1, 1.5, 2.003],
    binauralMode: 'none',
    lfoHz: 0.1,
    lfoDepth: 0.022,
    panSpread: 0.25,
    bedScale: 1.0,
    pulsePattern: 'none',
    openChime: 'bowl',
    openChimeHz: 528
  },
  FRONTIER: {
    label: 'Stereo 7 Hz Phi-Resonance Field',
    baseHz: 144,
    oscTypes: ['sine', 'sine', 'sine'],
    ratios: [1, 1, 1.618],
    binauralMode: 'coherence_7hz',
    lfoHz: 0.1,
    lfoDepth: 0.015,
    panSpread: 0.82,
    bedScale: 0.95,
    pulsePattern: 'none',
    openChime: 'crystal',
    openChimeHz: 432
  },
  CLINICAL: {
    label: 'Live Cardiac Pulse Sonification',
    baseHz: 164,
    oscTypes: ['sine', 'sine', 'sine'],
    ratios: [0.5, 0.75, 1],
    binauralMode: 'none',
    lfoHz: 0.1,
    lfoDepth: 0.01,
    panSpread: 0.2,
    bedScale: 0.55,
    pulsePattern: 'single',
    openChime: 'crystal',
    openChimeHz: 528
  },
  NONLINEAR: {
    label: 'Phase-Space Just-Intonation Triad',
    baseHz: 174,
    oscTypes: ['sine', 'triangle', 'sine'],
    ratios: [1, 1.5, 2.25],
    binauralMode: 'none',
    lfoHz: 0.12,
    lfoDepth: 0.018,
    panSpread: 0.42,
    bedScale: 0.9,
    pulsePattern: 'none',
    phaseConverge: true,
    openChime: 'crystal',
    openChimeHz: 528
  },
  SOMATIC: {
    label: 'Grounding Thoracic Sub-Harmonic',
    baseHz: 108,
    oscTypes: ['sine', 'sine', 'triangle'],
    ratios: [1, 2, 1.5],
    binauralMode: 'none',
    lfoHz: 0.1,
    lfoDepth: 0.025,
    panSpread: 0.24,
    bedScale: 0.85,
    pulsePattern: 'single',
    openChime: 'bowl',
    openChimeHz: 396
  }
};

/**
 * Module-specific biophysical audio signatures keyed by MODULE_CATALOG ID.
 * Any module not explicitly listed cleanly falls back to CHAPTER_DEFAULT_PROFILES[chapter].
 */
const MODULE_AUDIO_PROFILES: Record<string, Partial<ModuleAudioSignature>> = {
  // 01. Eyes-Closed Sanctuary
  bentov_wave: {
    label: '7.0 Hz Bentov Aortic-Cranial Lock',
    baseHz: 136.1,
    ratios: [1, 1, 1.618],
    binauralMode: 'fixed',
    binauralHz: 7.0,
    lfoHz: 0.1,
    panSpread: 0.85,
    openChime: 'bowl',
    openChimeHz: 432
  },
  time_dilation: {
    label: 'Slow Phi Temporal Drift Pad',
    baseHz: 128,
    ratios: [1, 1, 1.618],
    binauralMode: 'phi_beat',
    lfoHz: 0.06,
    lfoDepth: 0.024,
    panSpread: 0.72,
    openChime: 'bowl',
    openChimeHz: 528
  },
  interoception_lab: {
    label: 'Quiet Insular Focus Bed (Masked Beat)',
    baseHz: 136.1,
    ratios: [1, 1.5, 2],
    binauralMode: 'none',
    lfoHz: 0.08,
    lfoDepth: 0.014,
    bedScale: 0.72,
    pulsePattern: 'none', // Never leak beat count during Schandry/Whitehead
    openChime: 'bowl',
    openChimeHz: 396
  },
  zeropoint: {
    label: 'Diastolic Zero-Point Stillness Drone',
    baseHz: 108,
    ratios: [1, 1.5, 2],
    binauralMode: 'fixed',
    binauralHz: 4.5,
    lfoHz: 0.05,
    lfoDepth: 0.012,
    panSpread: 0.5,
    bedScale: 0.75,
    openChime: 'bowl',
    openChimeHz: 256
  },
  coherence_memory: {
    label: 'Circadian Baseline Harmonic Fifth',
    baseHz: 172.06,
    ratios: [1, 1.5, 2],
    lfoHz: 0.1,
    lfoDepth: 0.018
  },

  // 02. Frontier Biophysics
  hvmb_heart: {
    label: 'Helical Torsion · S1/S2 Valve Cadence',
    baseHz: 128,
    ratios: [1, 1.5, 1.618],
    binauralMode: 'none',
    lfoHz: 0.1,
    bedScale: 0.7,
    pulsePattern: 'lub_dub',
    openChime: 'crystal',
    openChimeHz: 432
  },
  dyadic_sync: {
    label: 'Dyadic Stereo Twin-Heart Fifth',
    baseHz: 144,
    ratios: [1, 1.5, 2],
    binauralMode: 'fixed',
    binauralHz: 6.0,
    panSpread: 0.88,
    lfoHz: 0.1
  },
  mcg_dipole: {
    label: 'MCG Toroidal 7.2 Hz Dipole Field',
    baseHz: 144,
    ratios: [1, 1, 1.5],
    binauralMode: 'fixed',
    binauralHz: 7.2,
    panSpread: 0.85,
    lfoHz: 0.1
  },
  space_weather: {
    label: '7.83 Hz Schumann Geomagnetic Bed',
    baseHz: 136.1,
    ratios: [1, 1, 2],
    binauralMode: 'schumann_783',
    lfoHz: 0.08,
    panSpread: 0.86,
    openChime: 'crystal',
    openChimeHz: 432
  },
  prestimulus_lab: {
    label: 'Neutral Anticipation Focus Bed',
    baseHz: 144,
    ratios: [1, 1.5, 2],
    binauralMode: 'none',
    lfoHz: 0.08,
    bedScale: 0.6,
    pulsePattern: 'none'
  },
  syntropy_wave: {
    label: 'Negentropic Phi-Convergence Field',
    baseHz: 174,
    ratios: [1, 1, 1.618],
    binauralMode: 'phi_beat',
    phaseConverge: true,
    panSpread: 0.78
  },
  heart_dna: {
    label: 'Heart–DNA 528/132 Hz Harmonic Braid',
    baseHz: 132,
    ratios: [1, 1.5, 2],
    binauralMode: 'fixed',
    binauralHz: 7.83,
    panSpread: 0.84,
    openChime: 'crystal',
    openChimeHz: 528
  },

  // 03. Clinical ECG & HRV
  ecg: {
    label: '130 Hz ECG · Crisp R-Peak Spark Pulse',
    baseHz: 164,
    bedScale: 0.45,
    pulsePattern: 'spark_thud',
    openChimeHz: 528
  },
  pulse: {
    label: 'Live Tachogram Heartbeat Cadence',
    baseHz: 156,
    bedScale: 0.48,
    pulsePattern: 'soft_tick'
  },
  spectral: {
    label: '0.10 Hz Spectral Coherence Swell',
    baseHz: 136.1,
    ratios: [1, 1.5, 2],
    lfoHz: 0.1,
    lfoDepth: 0.032,
    bedScale: 0.88,
    pulsePattern: 'none',
    openChime: 'bowl',
    openChimeHz: 432
  },
  mayer: {
    label: '0.10 Hz Mayer Baroreflex Wave (10s)',
    baseHz: 136.1,
    ratios: [1, 1.25, 1.5],
    lfoHz: 0.1,
    lfoDepth: 0.038,
    panSpread: 0.35,
    bedScale: 0.92,
    pulsePattern: 'none',
    openChime: 'bowl',
    openChimeHz: 396
  },
  cardiopulmonary: {
    label: '0.10 Hz Cardiopulmonary RSA Swell',
    baseHz: 144,
    ratios: [1, 1.5, 2],
    lfoHz: 0.1,
    lfoDepth: 0.036,
    bedScale: 0.9,
    pulsePattern: 'none',
    openChime: 'bowl',
    openChimeHz: 432
  },
  poincare: {
    label: 'Poincaré SD1/SD2 Convergent Triad',
    baseHz: 174,
    oscTypes: ['sine', 'triangle', 'sine'],
    ratios: [1, 1.5, 2],
    lfoHz: 0.1,
    bedScale: 0.88,
    pulsePattern: 'none',
    phaseConverge: true
  },
  vagal_dynamics: {
    label: 'Vagal Brake Exhale Tonic Drone',
    baseHz: 128,
    ratios: [1, 1.5, 2],
    lfoHz: 0.1,
    lfoDepth: 0.028,
    bedScale: 0.82,
    pulsePattern: 'soft_tick'
  },
  vagal_age: {
    label: 'Vagal Longevity Warm Fifth Pad',
    baseHz: 136.1,
    ratios: [1, 1.5, 2],
    lfoHz: 0.09,
    lfoDepth: 0.022,
    bedScale: 0.8,
    pulsePattern: 'none'
  },
  polyvagal: {
    label: 'Ventral Vagal Safety Resonance',
    baseHz: 136.1,
    ratios: [1, 1.25, 1.5],
    lfoHz: 0.1,
    lfoDepth: 0.025,
    bedScale: 0.85,
    pulsePattern: 'none',
    openChime: 'bowl',
    openChimeHz: 396
  },
  vascular: {
    label: 'Vascular Pulse Wave Transit Cadence',
    baseHz: 148,
    bedScale: 0.5,
    pulsePattern: 'soft_tick'
  },
  alternans: {
    label: 'Repolarization Microvolt Pulse Monitor',
    baseHz: 172,
    bedScale: 0.45,
    pulsePattern: 'soft_tick'
  },
  telemetry: {
    label: 'Hardware SQI Soft Heartbeat Monitor',
    baseHz: 160,
    bedScale: 0.4,
    pulsePattern: 'soft_tick'
  },
  diagnostics: {
    label: 'DSP Reference 432/108 Hz Calibration',
    baseHz: 108,
    ratios: [1, 2, 4],
    bedScale: 0.55,
    pulsePattern: 'soft_tick'
  },

  // 04. Nonlinear & Phase Dynamics
  lorenz: {
    label: '3D Lorenz Attractor Convergent Chord',
    baseHz: 162,
    oscTypes: ['sine', 'triangle', 'sine'],
    ratios: [1, 1.5, 2.25],
    phaseConverge: true,
    panSpread: 0.6
  },
  recurrence: {
    label: 'RQA Determinism Harmonic Lock',
    baseHz: 174,
    ratios: [1, 1.333, 2],
    phaseConverge: true,
    panSpread: 0.48
  },
  resilience: {
    label: 'Multiscale Entropy Complexity Pad',
    baseHz: 164,
    ratios: [1, 1.5, 1.875],
    phaseConverge: true,
    panSpread: 0.52
  },
  hysteresis: {
    label: 'Autonomic Elasticity Loop Swell',
    baseHz: 152,
    ratios: [1, 1.5, 2],
    lfoHz: 0.09,
    lfoDepth: 0.028,
    phaseConverge: true
  },
  loop: {
    label: 'VCG Phase Loop · S1/S2 Beat Pair',
    baseHz: 144,
    bedScale: 0.65,
    pulsePattern: 'lub_dub',
    phaseConverge: false
  },

  // 05. Acoustic & Somatic
  seismic: {
    label: 'SCG Valve Kinematics · S1/S2 Lub-Dub',
    baseHz: 96,
    ratios: [1, 1.5, 2],
    bedScale: 0.52,
    pulsePattern: 'lub_dub',
    openChime: 'bowl',
    openChimeHz: 256
  },
  spark: {
    label: 'Electromechanical Spark→Thud (PEP)',
    baseHz: 108,
    ratios: [1, 1.5, 2],
    bedScale: 0.48,
    pulsePattern: 'spark_thud',
    openChime: 'crystal',
    openChimeHz: 528
  },
  biomechanical: {
    label: '0.10 Hz Spinal Sway Grounding Sub',
    baseHz: 108,
    ratios: [1, 1.5, 2],
    lfoHz: 0.1,
    lfoDepth: 0.03,
    bedScale: 0.85,
    pulsePattern: 'none',
    openChime: 'bowl',
    openChimeHz: 256
  }
};

function resolveSignature(moduleId: string, chapter: ModuleChapter): ModuleAudioSignature {
  const base = CHAPTER_DEFAULT_PROFILES[chapter];
  const override = MODULE_AUDIO_PROFILES[moduleId];
  if (!override) return base;
  return { ...base, ...override };
}

function resolveBinauralBeatHz(sig: ModuleAudioSignature, cohNorm: number): number {
  if (sig.binauralMode === 'fixed') return sig.binauralHz ?? 7.0;
  if (sig.binauralMode === 'schumann_783') return 7.83;
  if (sig.binauralMode === 'phi_beat') return 6.18 + cohNorm * 0.62;
  if (sig.binauralMode === 'coherence_7hz') return 6.8 + cohNorm * 1.03;
  return 0;
}

/**
 * Universal Biophysical Audio Mode Engine across all 44 instruments.
 * Coordinates exclusively through AudioArbiter and respects sensoryCueEngine's
 * Voice, Audio Cues (chimes/sonification), and Master Volume controls.
 */
class ModuleAudioEngineService {
  private ctx: AudioContext | null = null;
  private activeModuleId: string | null = null;
  private activeChapter: ModuleChapter | null = null;
  private activeSignature: ModuleAudioSignature | null = null;
  private nativeAudio: {
    moduleId: string;
    profileLabel: string;
    tuningSummary: string;
    onPreempt?: () => void;
  } | null = null;
  private listeners = new Set<StateListener>();
  private haloListeners = new Set<HaloListener>();
  private lastQuantizedHalo = 0.7;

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
    const bedScale = this.activeSignature?.bedScale ?? 1.0;
    // Gentle listening level so voice prompts remain effortlessly intelligible
    return Math.max(0.0001, 0.11 * vol * bedScale);
  }

  private applyVolume(targetGain: number): void {
    if (!this.nodes || !this.ctx || this.ctx.state === 'closed') return;
    this.nodes.masterGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.15);
  }

  public getState(): ModuleAudioState {
    if (this.activeModuleId && this.activeChapter && this.activeSignature) {
      const meta = MODULE_MAP[this.activeModuleId];
      const sig = this.activeSignature;
      const cohNorm = Math.max(0, Math.min(1, this.telemetry.coherenceScore / 100));
      const bpmStr = this.telemetry.bpm > 0 ? `${Math.round(this.telemetry.bpm)} BPM` : 'Standby';
      const cohStr = `${Math.round(this.telemetry.coherenceScore)}% Coh`;

      let tuningSummary = `${bpmStr} · ${cohStr}`;
      if (sig.binauralMode !== 'none') {
        const beatHz = resolveBinauralBeatHz(sig, cohNorm).toFixed(sig.binauralMode === 'schumann_783' ? 2 : 1);
        tuningSummary = `${beatHz} Hz Beat · ${cohStr}`;
      } else if (sig.pulsePattern === 'lub_dub') {
        tuningSummary = `S1/S2 · ${bpmStr}`;
      } else if (sig.pulsePattern === 'spark_thud') {
        tuningSummary = `PEP 95ms · ${bpmStr}`;
      } else if (sig.lfoHz === 0.1 && sig.lfoDepth >= 0.03) {
        tuningSummary = `0.10 Hz Swell · ${cohStr}`;
      } else if (sig.phaseConverge) {
        const detune = ((1 - cohNorm) * 2.2).toFixed(1);
        tuningSummary = `Δ${detune} Hz · ${cohStr}`;
      }

      return {
        activeModuleId: this.activeModuleId,
        activeModuleTitle: meta?.shortTitle || this.activeModuleId,
        profileLabel: sig.label,
        tuningSummary,
        chapter: this.activeChapter,
        isNativeOverride: false
      };
    }

    if (this.nativeAudio) {
      const meta = MODULE_MAP[this.nativeAudio.moduleId];
      return {
        activeModuleId: this.nativeAudio.moduleId,
        activeModuleTitle: meta?.shortTitle || this.nativeAudio.moduleId,
        profileLabel: this.nativeAudio.profileLabel,
        tuningSummary: this.nativeAudio.tuningSummary,
        chapter: meta?.chapter || null,
        isNativeOverride: true
      };
    }

    return {
      activeModuleId: null,
      activeModuleTitle: '',
      profileLabel: '',
      tuningSummary: '',
      chapter: null,
      isNativeOverride: false
    };
  }

  /**
   * Synchronizes a module's native audio engine (e.g. Planetary Synth, Harmonic Drone, Breath Studio)
   * with the global audio indicator and stops any running universal drone to prevent overlap.
   */
  public setNativeActive(
    moduleId: string,
    active: boolean,
    meta?: { profileLabel?: string; tuningSummary?: string; onPreempt?: () => void }
  ): void {
    if (active) {
      if (this.activeModuleId) {
        this.stopInternal(false);
        audioArbiter.release('universal-module-audio');
      }
      // If another continuous native synth was active and registered a preempt hook, stop it cleanly
      if (this.nativeAudio && this.nativeAudio.moduleId !== moduleId && this.nativeAudio.onPreempt) {
        const prevPreempt = this.nativeAudio.onPreempt;
        this.nativeAudio = null;
        try {
          prevPreempt();
        } catch {
          // Ignore cleanup errors
        }
      }
      this.nativeAudio = {
        moduleId,
        profileLabel: meta?.profileLabel || 'Native Instrument Audio',
        tuningSummary: meta?.tuningSummary || '',
        onPreempt: meta?.onPreempt
      };
      this.emit();
    } else if (this.nativeAudio?.moduleId === moduleId) {
      this.nativeAudio = null;
      this.emit();
    }
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getHaloIntensity(): number {
    return this.lastQuantizedHalo;
  }

  /**
   * Quantized (5% step) HRV coherence halo subscription for Eyes-Closed peripheral luminance.
   * Prevents per-beat React churn across idle cards while giving active/focused instruments
   * smooth visual breathing feedback legible through closed eyelids.
   */
  public subscribeHalo(listener: HaloListener): () => void {
    this.haloListeners.add(listener);
    listener(this.lastQuantizedHalo);
    return () => {
      this.haloListeners.delete(listener);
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
    const sig = resolveSignature(moduleId, chapter);

    // Explicitly activating a module's Audio Mode ensures Audio Cues are audible
    const cfg = sensoryCueEngine.getConfig();
    if (!cfg.chimesEnabled) {
      sensoryCueEngine.updateConfig({ chimesEnabled: true });
    }

    // Preempt any active continuous native synth before starting universal audio
    if (this.nativeAudio?.onPreempt) {
      const preempt = this.nativeAudio.onPreempt;
      this.nativeAudio = null;
      try {
        preempt();
      } catch {
        // Ignore cleanup errors
      }
    } else {
      this.nativeAudio = null;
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
    const baseHz = sig.baseHz;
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
    filter.frequency.setValueAtTime(320 + cohNorm * 340, now);
    filter.Q.setValueAtTime(0.85, now);

    osc1.type = sig.oscTypes[0];
    osc2.type = sig.oscTypes[1];
    osc3.type = sig.oscTypes[2];

    const beatHz = resolveBinauralBeatHz(sig, cohNorm);
    const phaseDetune = sig.phaseConverge ? (1 - cohNorm) * 2.2 : 0;

    osc1.frequency.setValueAtTime(baseHz * sig.ratios[0], now);
    osc2.frequency.setValueAtTime(
      sig.binauralMode !== 'none' ? baseHz + beatHz : baseHz * sig.ratios[1],
      now
    );
    osc3.frequency.setValueAtTime(baseHz * sig.ratios[2] + phaseDetune, now);

    lfo.frequency.setValueAtTime(sig.lfoHz, now);
    lfoGain.gain.setValueAtTime(sig.lfoDepth, now);

    shimmerGain.gain.setValueAtTime(0.12 + cohNorm * 0.25, now);

    const g1 = ctx.createGain();
    const g2 = ctx.createGain();
    g1.gain.setValueAtTime(sig.pulsePattern !== 'none' ? 0.36 : 0.55, now);
    g2.gain.setValueAtTime(sig.pulsePattern !== 'none' ? 0.24 : 0.42, now);

    osc1.connect(g1);
    osc2.connect(g2);
    osc3.connect(shimmerGain);

    if (typeof ctx.createStereoPanner === 'function') {
      const p1 = ctx.createStereoPanner();
      const p2 = ctx.createStereoPanner();
      p1.pan.setValueAtTime(-sig.panSpread, now);
      p2.pan.setValueAtTime(sig.panSpread, now);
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

    this.activeSignature = sig;
    const targetGain = this.computeTargetGain(sensoryCueEngine.getConfig().masterVolume);
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(targetGain, now + 0.65);

    // Subtle breathing / Mayer wave modulation on master gain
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

    // Schedule live BPM-synced biophysical pulse pattern if enabled on this signature
    if (sig.pulsePattern !== 'none') {
      this.scheduleNextPulse();
    }

    // Play a soft opening chime & optional calm voice orientation
    sensoryCueEngine.playChime(sig.openChime, {
      freqHz: sig.openChimeHz,
      gainScale: 0.72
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
    const sig = this.activeSignature;
    if (!this.activeModuleId || !sig || sig.pulsePattern === 'none') {
      return;
    }
    const bpm = Math.max(44, Math.min(130, this.telemetry.bpm || 64));
    const intervalMs = Math.round(60000 / bpm);

    this.pulseTimer = window.setTimeout(() => {
      if (!this.activeModuleId || !this.activeSignature) return;
      const cfg = sensoryCueEngine.getConfig();
      if (cfg.chimesEnabled && cfg.masterVolume > 0.02) {
        const cohNorm = Math.max(0, Math.min(1, this.telemetry.coherenceScore / 100));
        const pattern = this.activeSignature.pulsePattern;

        if (pattern === 'lub_dub') {
          // Acoustic S1 mitral closure ("lub") followed ~280ms later by S2 aortic closure ("dub")
          sensoryCueEngine.playChime('heartbeat', { freqHz: 106 + cohNorm * 16, gainScale: 0.6 });
          sensoryCueEngine.playScheduledTone(Math.min(280, Math.round(intervalMs * 0.34)), 162 + cohNorm * 22, 48, 0);
        } else if (pattern === 'spark_thud') {
          // Crisp electrical QRS "spark" click followed ~95ms later by aortic mechanical "thud"
          sensoryCueEngine.playScheduledTone(0, 880 + cohNorm * 120, 22, 0);
          sensoryCueEngine.playScheduledTone(95, 118 + cohNorm * 18, 65, 0);
        } else if (pattern === 'soft_tick') {
          sensoryCueEngine.playScheduledTone(0, 220 + cohNorm * 80, 34, 0);
        } else {
          const pitch =
            this.activeChapter === 'CLINICAL'
              ? 155 + cohNorm * 65
              : 112 + cohNorm * 38;
          sensoryCueEngine.playChime('heartbeat', {
            freqHz: pitch,
            gainScale: 0.55
          });
        }
      }
      this.scheduleNextPulse();
    }, intervalMs);
  }

  public updateTelemetry(next: LiveAudioTelemetry): void {
    this.telemetry = next;

    // Emit quantized halo intensity only when coherence visibly moves (>= 5%)
    const quantized = Math.round(Math.max(0, Math.min(100, next.coherenceScore)) / 5) * 0.05;
    if (Math.abs(quantized - this.lastQuantizedHalo) >= 0.049) {
      this.lastQuantizedHalo = quantized;
      this.haloListeners.forEach(fn => fn(quantized));
    }

    if (!this.activeModuleId || !this.activeSignature || !this.nodes || !this.ctx || this.ctx.state === 'closed') {
      return;
    }

    const now = this.ctx.currentTime;
    const cohNorm = Math.max(0, Math.min(1, next.coherenceScore / 100));
    const cfg = sensoryCueEngine.getConfig();
    const sig = this.activeSignature;

    // Smoothly open harmonic brightness and shimmer as coherence rises
    this.nodes.filter.frequency.setTargetAtTime(300 + cohNorm * 380, now, 0.45);
    this.nodes.shimmerGain.gain.setTargetAtTime(0.1 + cohNorm * 0.28, now, 0.45);

    if (sig.binauralMode !== 'none') {
      const beatHz = resolveBinauralBeatHz(sig, cohNorm);
      this.nodes.osc2.frequency.setTargetAtTime(sig.baseHz + beatHz, now, 0.4);
    }

    if (sig.phaseConverge) {
      // Phase-space detune settles smoothly into pure just-intonation unison as coherence rises
      const phaseDetune = (1 - cohNorm) * 2.2;
      this.nodes.osc3.frequency.setTargetAtTime(sig.baseHz * sig.ratios[2] + phaseDetune, now, 0.45);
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
    this.activeSignature = null;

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

  public stopQuiet(): void {
    this.stopInternal(false);
    audioArbiter.release('universal-module-audio');
  }

  public stop(): void {
    this.stopInternal(true);
    audioArbiter.release('universal-module-audio');
  }
}

export const moduleAudioEngine = new ModuleAudioEngineService();
