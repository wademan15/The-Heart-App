import type {
  BreathPhase,
  DiagnosticsMetrics,
  HarmonicMetrics,
  LorenzMetrics,
  MayerWaveMetrics,
  SpectralMetrics,
  SyntropyMetrics,
  VagalMetrics
} from '../../types';

export type AlienChamberId = 'horizon' | 'cymatic' | 'vessel' | 'mind' | 'peace';
export type AlienLookIndex = 0 | 1 | 2 | 3 | 4;
export type AlienArchitectureId =
  | 'temple_5'
  | 'astrolabe_3'
  | 'star_engine_1'
  | 'dojo_6'
  | 'radial_iris_4';

export interface AlienLookSpec {
  index: AlienLookIndex;
  code: string;
  name: string;
  shortHint: string;
}

export interface AlienChamberSpec {
  id: AlienChamberId;
  roman: string;
  name: string;
  goal: string;
  accentHex: string;
  looks: [AlienLookSpec, AlienLookSpec, AlienLookSpec, AlienLookSpec, AlienLookSpec];
  underlyingModules: string[];
}

export const ALIEN_CHAMBERS: AlienChamberSpec[] = [
  {
    id: 'horizon',
    roman: 'I',
    name: 'The Horizon Harp',
    goal: 'Coherence & Breath Lock',
    accentHex: '#2dd4bf',
    looks: [
      { index: 0, code: 'I-A', name: 'Phase-Lock Ribbon Surfer', shortHint: 'Dual sapphire & gold waves + future crest' },
      { index: 1, code: 'I-B', name: 'Orbital Phase-Sync Astrolabe', shortHint: 'Concentric 2-pi breath & heart phase beads' },
      { index: 2, code: 'I-C', name: 'Resonant Spectral Harp', shortHint: '12 live HRV frequency filaments' },
      { index: 3, code: 'I-D', name: 'Tidal Wave-Canyon', shortHint: 'First-person calming optic-flow glide' },
      { index: 4, code: 'I-E', name: 'Harmonic Lissajous Knot', shortHint: 'Breath-vs-HR golden phase ellipse' }
    ],
    underlyingModules: ['pacer', 'mayer', 'spectral', 'resonance', 'cardiopulmonary', 'vagal_dynamics', 'polyvagal']
  },
  {
    id: 'cymatic',
    roman: 'II',
    name: 'The Cymatic Loom',
    goal: '1/f Pink Fractality',
    accentHex: '#fbbf24',
    looks: [
      { index: 0, code: 'II-A', name: 'Chladni Standing-Wave Plate', shortHint: 'Rigid ice / chaotic sparks / 1/f petals' },
      { index: 1, code: 'II-B', name: 'Living 1/f Dendritic Tree', shortHint: '4-scale recursive self-similar branches' },
      { index: 2, code: 'II-C', name: '3D Strange Attractor Loom', shortHint: 'Lorenz & Poincare orbit + RQA chords' },
      { index: 3, code: 'II-D', name: 'Multiscale Entropy Iris', shortHint: '5 nested temporal rings (tau = 1..5)' },
      { index: 4, code: 'II-E', name: 'Edge-of-Chaos Horizon', shortHint: 'Rigid-left vs chaos-right golden center lens' }
    ],
    underlyingModules: [
      'resilience',
      'poincare',
      'lorenz',
      'recurrence',
      'hysteresis',
      'distribution',
      'lens',
      'syntropy_wave'
    ]
  },
  {
    id: 'vessel',
    roman: 'III',
    name: 'The Living Vessel',
    goal: 'Stillness & Heart-Body Unity',
    accentHex: '#38bdf8',
    looks: [
      { index: 0, code: 'III-A', name: 'Crystal Heart & Double-Torus', shortHint: 'Helical crystal heart inside serene torus' },
      { index: 1, code: 'III-B', name: 'Mirror-Still Liquid Pool', shortHint: 'Obsidian water mirror + 7 Hz reflections' },
      { index: 2, code: 'III-C', name: 'Four-Wave Cascade Totem', shortHint: 'ECG -> Twist -> Valve -> Vascular column' },
      { index: 3, code: 'III-D', name: 'Precision Somatic Gyroscope', shortHint: '3-axis posture gimbal + 7 Hz halo' },
      { index: 4, code: 'III-E', name: 'Glassmorphic Heart-Aorta', shortHint: 'Live septal spark + golden aortic wave' }
    ],
    underlyingModules: [
      'hvmb_heart',
      'mcg_dipole',
      'ecg',
      'pulse',
      'alternans',
      'loop',
      'carrier',
      'bioinfo_carrier',
      'seismic',
      'spark',
      'vascular',
      'biomechanical',
      'zeropoint',
      'bentov_wave'
    ]
  },
  {
    id: 'mind',
    roman: 'IV',
    name: 'The Harmonic Mind Sphere',
    goal: 'Inner Sense & Acoustic Flow',
    accentHex: '#a78bfa',
    looks: [
      { index: 0, code: 'IV-A', name: 'Interoceptive Liquid Sphere', shortHint: 'Tap Space on felt beat to light stars' },
      { index: 1, code: 'IV-B', name: 'Radial Just-Intonation Harp', shortHint: '12 harmonic ratio nodes & laser chords' },
      { index: 2, code: 'IV-C', name: 'Time-Horizon Aperture', shortHint: 'Oracle mist + hold sphere for felt time' },
      { index: 3, code: 'IV-D', name: 'Dual-Halo Voice Interferometer', shortHint: 'Hum into mic to fuse voice & heart halos' },
      { index: 4, code: 'IV-E', name: 'Photonic Reserve Core', shortHint: '5 concentric neuro-capacitance light shells' }
    ],
    underlyingModules: [
      'sonic',
      'tuner',
      'harmonics',
      'interoception_lab',
      'time_dilation',
      'prestimulus_lab',
      'neuro',
      'heart_dna',
      'vagal_age',
      'strata'
    ]
  },
  {
    id: 'peace',
    roman: 'V',
    name: 'The Planetary Peace Loom',
    goal: 'Shared Sync & World Peace',
    accentHex: '#34d399',
    looks: [
      { index: 0, code: 'V-A', name: 'Twin-Torus & Peace Constellation', shortHint: 'Interlocking tori + persistent session stars' },
      { index: 1, code: 'V-B', name: 'Circadian Peace Galaxy', shortHint: '360-degree 24h archive of calm states' },
      { index: 2, code: 'V-C', name: 'Two-Heart Interference Bridge', shortHint: 'Opposing spheres forging a golden bridge' },
      { index: 3, code: 'V-D', name: 'Planetary Schumann Horizon', shortHint: 'Dark-side Earth limb + live polar aurora' },
      { index: 4, code: 'V-E', name: 'Global Peace Ripple Dome', shortHint: 'Every calm breath ripples across Earth' }
    ],
    underlyingModules: ['dyadic_sync', 'space_weather', 'coherence_memory', 'telemetry', 'diagnostics']
  }
];

export type AlienQualityPreset = 'auto' | 'performance' | 'balanced' | 'high' | 'ultra';
export type ResolvedAlienQuality = 'performance' | 'balanced' | 'high' | 'ultra';

const TIER_ORDER: readonly ResolvedAlienQuality[] = ['performance', 'balanced', 'high', 'ultra'];

let cachedConstrainedGpu: boolean | null = null;

/**
 * Cached one-time WebGL probe for integrated or software GPUs where high-DPR
 * HalfFloat post-processing saturates fill-rate. Returns `false` in Node/SSR.
 */
export function detectIntegratedOrConstrainedGpu(): boolean {
  if (cachedConstrainedGpu !== null) return cachedConstrainedGpu;
  if (typeof document === 'undefined') {
    cachedConstrainedGpu = false;
    return false;
  }
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) {
      cachedConstrainedGpu = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedConstrainedGpu = /SwiftShader|llvmpipe|softpipe|Software|Basic Render|UHD Graphics|Iris\(R\) Xe|HD Graphics|Mali-|Adreno \(TM\) [1-5]/i.test(
      gpu
    );
    return cachedConstrainedGpu;
  } catch {
    cachedConstrainedGpu = true;
    return true;
  }
}

export function resolveAlienQuality(preset: AlienQualityPreset): ResolvedAlienQuality {
  if (preset !== 'auto') return preset;
  const hasWindow = typeof window !== 'undefined';
  const hasNav = typeof navigator !== 'undefined';
  const coarsePointer =
    hasWindow &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const narrowPhone = hasWindow && window.innerWidth < 820;
  const narrowTouchscreen = hasWindow && coarsePointer && window.innerWidth < 1024;
  const lowCores = hasNav && typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4;
  return narrowPhone || narrowTouchscreen || lowCores || detectIntegratedOrConstrainedGpu()
    ? 'balanced'
    : 'high';
}

/**
 * Hysteresis-guarded runtime FPS governor for `preset === 'auto'`.
 * Steps down after 3 consecutive 500ms samples < 50 FPS; steps up (up to ceiling)
 * only after 10 consecutive 500ms samples >= 58 FPS with cooldown protection.
 */
export class AdaptiveQualityGovernor {
  private ceiling: ResolvedAlienQuality;
  private tier: ResolvedAlienQuality;
  private lowStreak = 0;
  private highStreak = 0;
  private lastTransitionMs = -Infinity;
  private warmupUntilMs = 0;

  constructor(baseTier: ResolvedAlienQuality = 'high') {
    this.ceiling = baseTier;
    this.tier = baseTier;
  }

  public getTier(): ResolvedAlienQuality {
    return this.tier;
  }

  public setWarmup(untilMs: number) {
    if (Number.isFinite(untilMs)) {
      this.warmupUntilMs = Math.max(this.warmupUntilMs, untilMs);
      this.lowStreak = 0;
      this.highStreak = 0;
    }
  }

  public reset(baseTier: ResolvedAlienQuality, warmupUntilMs = 0) {
    this.ceiling = baseTier;
    this.tier = baseTier;
    this.lowStreak = 0;
    this.highStreak = 0;
    this.lastTransitionMs = -Infinity;
    this.warmupUntilMs = warmupUntilMs;
  }

  public sample(fps: number, nowMs: number, elapsedMs = 500): ResolvedAlienQuality {
    if (nowMs < this.warmupUntilMs || !Number.isFinite(fps) || elapsedMs > 2000 || elapsedMs < 150) {
      this.lowStreak = 0;
      this.highStreak = 0;
      return this.tier;
    }

    const idx = TIER_ORDER.indexOf(this.tier);
    const ceilingIdx = TIER_ORDER.indexOf(this.ceiling);

    if (fps < 50) {
      this.lowStreak++;
      this.highStreak = 0;
      if (this.lowStreak >= 3 && idx > 0 && nowMs - this.lastTransitionMs >= 2500) {
        this.tier = TIER_ORDER[idx - 1];
        this.lowStreak = 0;
        this.lastTransitionMs = nowMs;
      }
    } else if (fps >= 58) {
      this.lowStreak = 0;
      this.highStreak++;
      if (this.highStreak >= 10 && idx < ceilingIdx && nowMs - this.lastTransitionMs >= 6000) {
        this.tier = TIER_ORDER[idx + 1];
        this.highStreak = 0;
        this.lastTransitionMs = nowMs;
      }
    } else {
      this.lowStreak = 0;
      this.highStreak = 0;
    }

    return this.tier;
  }
}

export interface PeaceStarNode {
  id: string;
  hourAngleRad: number; // 0..2*PI circadian angle
  radiusNorm: number; // 0.25..0.95
  coherence: number; // 0..100
  isHardware: boolean;
  timestamp: number;
}

export interface InteroStarNode {
  angle: number;
  radiusFrac: number;
  birthTime: number;
  accuracy: number; // 0..1
}

export interface AlienRenderFrame {
  /** Clock for shimmer, drift and flow. It stands still while motion is calm. */
  nowSec: number;
  /** Real time, for smoothing and for things that happened at a moment. Same as nowSec when left out. */
  clockSec?: number;
  dt: number;
  width: number;
  height: number;
  hasLiveSignal: boolean;
  bpm: number;
  rrMs: number;
  beatPulse: number; // 0..1 decaying fast after each heartbeat
  beatPhase: number; // 0..1 progress within current cardiac cycle
  beatCount: number;
  breathVal: number; // 0..1 smooth breath volume
  breathPhaseRad: number; // 0..2*PI
  breathPhase: BreathPhase;
  breathRateBpm: number;
  pacerActive: boolean;
  // Coherence (Chamber I)
  coherence: number; // 0..1
  mayerLock: number; // 0..1
  rmssd: number; // ms
  pbRsa: number; // ln ms^2
  streakCount: number;
  waveformSmooth: Float64Array;
  hrScrollFrac?: number; // 0..1 exact sub-pixel fractional scroll between ring samples
  waveformSpanSec?: number; // exact wall-clock seconds spanned by waveformSmooth
  breathHistory: Float32Array;
  breathHistoryCount: number;
  spectrum: { f: number; p: number }[];
  // Fractality (Chamber II)
  alphaT: number; // ~0.5 white .. 1.0 pink .. 1.5 brown/rigid
  spectralBeta: number; // ~0 white .. -1 pink .. -2 brown
  fractalPct: number; // 0..1
  distEn: number; // 0..1
  mdeScales: number[]; // 5 scales 0..1
  pip: number; // 0..100
  rqaDet: number; // 0..1
  lorenzPoints: { x: number; y: number; z: number }[];
  // Vessel (Chamber III)
  hvmbTwistDeg: number;
  valveCrispness: number; // 0..1
  postureAngleDeg: number;
  stillness: number; // 0..1 (1 = mirror still)
  pttMs: number;
  rawEcgTail: number[];
  // Mind (Chamber IV)
  harmonicRatio: number; // e.g. 1.5
  consonance: number; // 0..1
  voiceLevel: number; // 0..1
  voiceFormant: number; // 0..1
  oraclePhase: number; // 0..1 predicted next-beat hazard
  neuroCap: number; // 0..1
  interoStars: InteroStarNode[];
  interoArcFlash: number; // 0..1
  interoArcAngle: number;
  blindFeelMode: boolean;
  holdDurationSec: number; // >0 while user is holding Time-Horizon sphere
  lastHoldRatio: number; // felt/target ratio
  // Peace (Chamber V)
  dyadicPlv: number; // 0..1 measured two-heart phase lock, 0 while no second heart is here
  kpIndex: number; // 0..9
  solarWindKms: number;
  peaceStars: PeaceStarNode[];
  peaceRipples: { bornAt: number; strength: number }[];
  syntropy: number; // 0..1
  /** How close this chamber's own goal is, 0..1. Coherence stands in when left out. */
  goal?: number;
  /** One slow swell from 0 to 1 when the goal is reached, 0 the rest of the time */
  arrival?: number;
}

export interface HorizonLook1ATuning {
  // Tube Geometry & Star Pinch Taper
  tubeRadius: number;
  tubeTipRadius: number;
  starTaperSpan: number;
  starTaperCurve: number;
  tubeTaper: number;
  tubeOvalRatio: number;
  // Blown-Glass Optics & Reflections
  glassRimIntensity: number;
  glassStripIntensity: number;
  glassCausticStrength: number;
  glassBackOpacity: number;
  glassBaseAlpha: number;
  // Inner Plasma Core & Cursor Orb
  coreRatio: number;
  coreHdrScale: number;
  historySpeed: number;
  orbRadius: number;
  // NOW Star, Rings, Future Arc & HDR Bloom
  starScale: number;
  starHaloOpacity: number;
  ringOpacity: number;
  ringSpeed: number;
  dashOpacity: number;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  // Wave Motion & Physiological Fluidity
  waveAmplitude: number;
  waveCycles: number;
  hrFluidity: number;
  scatteredDrift: number;
  depthSwing: number;
}

export const DEFAULT_HORIZON_1A_TUNING: HorizonLook1ATuning = {
  tubeRadius: 0.16,
  tubeTipRadius: 0.022,
  starTaperSpan: 0.44,
  starTaperCurve: 1.45,
  tubeTaper: 0.52,
  tubeOvalRatio: 1.12,
  glassRimIntensity: 1.08,
  glassStripIntensity: 1.14,
  glassCausticStrength: 0.50,
  glassBackOpacity: 0.48,
  glassBaseAlpha: 0.03,
  coreRatio: 0.44,
  coreHdrScale: 1.42,
  historySpeed: 1.00,
  orbRadius: 0.065,
  starScale: 1.00,
  starHaloOpacity: 1.00,
  ringOpacity: 1.00,
  ringSpeed: 1.00,
  dashOpacity: 0.65,
  bloomStrength: 0.26,
  bloomRadius: 0.38,
  bloomThreshold: 0.84,
  waveAmplitude: 1.00,
  waveCycles: 2.28,
  hrFluidity: 0.75,
  scatteredDrift: 0.26,
  depthSwing: 0.14
};

/**
 * Computes how far the real heartbeat trail falls back behind the NOW Star meridian
 * when heart rate is decoherent with the breath wave, catching smoothly to 0 at full lock.
 */
export function computeHorizonChaseLagX(
  goldBlend: number,
  spanX: number,
  chaseFactor: number
): number {
  const clampVal = (v: number, lo: number, hi: number) =>
    Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : lo;
  const g = clampVal(goldBlend, 0, 1);
  const span = Math.max(0, Number.isFinite(spanX) ? spanX : 0);
  const cf = clampVal(chaseFactor, 0, 1);
  if (cf <= 0.001 || span <= 0) return 0;
  const t = clampVal((g - 0.18) / (0.88 - 0.18), 0, 1);
  const lockEase = t * t * (3 - 2 * t);
  const maxLag = span * (0.10 + cf * 0.24);
  return (1 - lockEase) * maxLag;
}

/** Coherence at which the heart takes hold of the Star, and the lower one at which it lets go again. */
export const STAR_LOCK_ON = 0.76;
export const STAR_LOCK_OFF = 0.64;

/**
 * Reaching the goal locks the heart onto the Star. Even a heart in step with the breath answers it a moment
 * late, so without this the tip trails the Star up and down forever. Returns 0 (free) to 1 (one with it);
 * it closes and opens slowly, and a wobble at the threshold does not shake it loose.
 */
export function createStarLock(): (coherence: number, dt: number, reset: boolean) => number {
  let held = false;
  let grip = 0;
  return (coherence, dt, reset) => {
    if (reset) held = false;
    held = coherence >= (held ? STAR_LOCK_OFF : STAR_LOCK_ON);
    if (reset) grip = held ? 1 : 0;
    else if (dt > 0) grip = Math.max(0, Math.min(1, grip + (held ? dt / 1.6 : -dt / 2.4)));
    return grip * grip * (3 - 2 * grip);
  };
}

/** How much of the way to the Star each part of the trail is carried: all at the tip, none in the past. */
export function starLockReach(u: number): number {
  const t = Math.max(0, Math.min(1, (u - 0.70) / 0.30));
  return t * t * (3 - 2 * t);
}

/**
 * Pure mathematical heart-rate trajectory for Demo & Tutorial previews (when no physical sensor
 * is connected):
 *  - Coherent (coherence >= 0.88): phase-locked sinus arrhythmia riding the breath curve
 *  - Decoherent (coherence -> 0): phase lag + erratic multi-frequency wander strictly at the live tip,
 *    leaving an authentic unwarped historical trail behind as it falls behind the breath Star.
 */
export function computeDemoHeartRateBpm(
  breathPhaseRad: number,
  coherence: number,
  nowSec: number,
  breathPeriodSec: number
): number {
  const c = Number.isFinite(coherence) ? Math.max(0, Math.min(1, coherence)) : 0.7;
  const t = Math.max(0, Math.min(1, (c - 0.24) / (0.84 - 0.24)));
  const cohEase = t * t * (3 - 2 * t);
  const decoherence = 1 - cohEase;
  const period = Math.max(4, Number.isFinite(breathPeriodSec) ? breathPeriodSec : 10.9);
  const wb = (Math.PI * 2) / period;
  const phaseLag = decoherence * 1.65;
  const rsaComponent = (1 - 0.62 * decoherence) * (-5.0 * Math.cos(breathPhaseRad - phaseLag));
  const driftComponent =
    decoherence *
    (3.1 * Math.sin(wb * nowSec * 0.79 + 0.7) + 1.8 * Math.cos(wb * nowSec * 1.47 - 0.4));
  return 62 + rsaComponent + driftComponent;
}

/**
 * Distance covered at a speed that keeps changing. A running clock multiplied by the latest speed
 * would leap on every change, and further the longer the temple has been open.
 */
export function createTravel(): (clockSec: number, speed: number) => number {
  let travelled = 0;
  let last = NaN;
  return (clockSec, speed) => {
    const step = clockSec - last;
    last = clockSec;
    if (step > 0) travelled += Math.min(0.1, step) * speed;
    return travelled;
  };
}

const TANH_NORM_K = 0.55;
const TANH_NORM_INV = 1 / Math.tanh(TANH_NORM_K);

/**
 * C-infinity smooth tanh normalization calibrated to +-1.00 at +-1 range so coherent
 * peaks plug straight into the Star while larger excursions compress smoothly without clipping.
 */
export function softNormalizeHrOffset(val: number, mean: number, range: number): number {
  const safeVal = Number.isFinite(val) ? val : 0;
  const safeMean = Number.isFinite(mean) ? mean : safeVal;
  const safeRange = Math.max(4.5, Number.isFinite(range) ? range : 4.5);
  const z = (safeVal - safeMean) / safeRange;
  return Math.tanh(z * TANH_NORM_K) * TANH_NORM_INV;
}

export interface AlienStageProps {
  bpm: number;
  rrIntervals: number[];
  lastBeatTime?: number;
  waveform: { i: number; v: number }[];
  spectrum: { f: number; p: number }[];
  rawEcg: number[];
  diagnostics: DiagnosticsMetrics;
  vagal: VagalMetrics;
  spectral: SpectralMetrics;
  mayer: MayerWaveMetrics;
  syntropy: SyntropyMetrics;
  lorenz: LorenzMetrics;
  harmonics: HarmonicMetrics;
  voiceMetrics: { formantTuning: number; jitter: number; shimmer: number; hnr: number };
  resonantFreq: number;
  pacerState: { phase: BreathPhase; progress: number; timeLeft: number; totalProgress: number };
  breathConfig: { inhale: number; holdIn: number; exhale: number; holdOut: number };
  isPacerRunning: boolean;
  onSetPacerRate: (rateBpm: number, startIfStopped?: boolean, inhaleFrac?: number) => void;
  onStopPacer: () => void;
  onOpenModuleInTheater: (moduleId: string) => void;
  onSwitchToLabWorkspace: () => void;
  chestRespBpm?: number;
  isConnected: boolean;
  isSimulating: boolean;
  onToggleSim: () => void;
  onConnectBluetooth: () => void;
  onCancelConnect?: () => void;
  btError?: string | null;
  isConnecting?: boolean;
  onDismissBtError?: () => void;
  onActiveChamberChange?: (chamber: AlienChamberId) => void;
}
