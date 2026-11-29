
export enum ChakraType {
  CROWN = 'Crown',
  THIRD_EYE = 'Third Eye',
  THROAT = 'Throat',
  HEART = 'Heart',
  SOLAR_PLEXUS = 'Solar Plexus',
  SACRAL = 'Sacral',
  ROOT = 'Root'
}

export interface ChakraData {
  type: ChakraType;
  score: number; // 0 to 1
  status: string;
  metricLabel: string;
  metricValue: string;
  color: string;
  description: string;
}

export interface HRMData {
  bpm: number;
  rrIntervals: number[];
  timestamp: number;
  rrFlagPresent?: boolean;
}

export interface CepstrumPoint {
  q: number; // Quefrency
  a: number; // Amplitude
}

export interface CepstrumMetrics {
  gamitude: number;
  dominantQuefrency: number; // seconds
  state: string;
  description: string;
  graphData: CepstrumPoint[];
}

export interface MayerWaveMetrics {
  power: number;    // ms^2 (Power in 0.07-0.13Hz band)
  peakFreq: number; // Hz (Dominant frequency in band)
  resonanceScore: number; // 0-100% (Mayer Band Power / Total LF Power)
  q?: number;          // Peak sharpness (peakFreq / half-power bandwidth)
  prominence?: number; // Peak density / median 0.02-0.40 Hz density
  lockScore?: number;  // 0-100 composite (band fraction + Q + prominence)
}

export interface RecursionMetrics {
  fundamentalFreq: number; // Hz
  fractalTargets: number[]; // Target Hz values [f*phi, f*phi^2, f*phi^3]
  recursionScore: number; // 0 to 1
  isCoherent: boolean;
  internal: {
    phiRatio: number; // Actual measured ratio between harmonic peaks
    depth: number;    // Number of recursion layers locked
  };
}

export interface VagalMetrics {
  rmssd: number;
  lnRmssd: number; // Natural Log of RMSSD (Scientific Standard)
  sdnn: number; 
  meanRr: number;  
  meanHr: number;  
  
  // Poincaré / Non-Linear
  sd1: number;     
  sd2: number;     
  sd1Sd2Ratio: number; 
  
  // Time Domain Extras
  pnn50: number;   
  sdsd: number;    
  
  zScore: number;        
  physioAge: number;     
  chronologicalAge: number;
  state: string;         
}

export interface BaevskyMetrics {
  si: number;      // Stress Index
  amo: number;     // Amplitude of Mode (%)
  mo: number;      // Mode (s)
  mxdm: number;    // Variation Range (s)
  zone: 'ATHLETE' | 'READY' | 'LOAD' | 'STRESS';
}

export interface MLFeatures {
  zcrAcc: number;
  zcrEcg: number;
  kurtosisAcc: number;
  kurtosisEcg: number;
  skewAcc: number;
  skewEcg: number;
  jerkMetric: number; // Smoothness Index
}

export interface WaveletMetrics {
  d3Energy: number; // 16-32Hz
  d4Energy: number; // 8-16Hz
  a4Energy: number; // 0-8Hz
  pvcIndex: number; // Probability of Ectopic Beat
}

export interface CognitiveMetrics {
  capacitance: number; // Cognitive Reserve (0-100) - WAS cli
  state: 'FOCUSED' | 'OVERLOAD' | 'FLOW' | 'DISENGAGED';
  flowCoherence: number; // Respiratory-RSA Phase Lock
}

export interface FunctionalMetrics {
  hrrTau: number; // Heart Rate Recovery Decay
  orthostaticRatio: number; // 30:15 Ratio
  testState: 'IDLE' | 'EXERCISE_PEAK' | 'RECOVERY' | 'SUPINE' | 'STANDING_TEST';
}

export interface CPCMetrics {
  hfc: number;
  lfc: number;
  elfc: number;
  sleepStability: number;
}

export interface SeismicMetrics {
  zAxisBuffer: number[]; // High freq buffer
  valveCrispness: number; // High freq content
  murmurIndex: number; // Mid-band noise
}

export interface TWATemplates {
  startMs: number; // first grid point, ms after the R peak
  stepMs: number;
  even: number[]; // µV relative to the PR isoelectric line (NaN where not covered)
  odd: number[];
  winStartMs: number; // ST-T analysis window
  winEndMs: number;
  nEven: number;
  nOdd: number;
}

export interface TWAMetrics {
  alternansVolts: number; // µV; noise-corrected ΔV, 0 unless alternans clears the noise floor
  riskScore: number; // legacy, always 0 (no validated single-lead risk score)
  beatParity: 'ODD' | 'EVEN';
  /** NO_ECG = no raw ECG stream; ACQUIRING = collecting beats; TRACKING = estimates valid */
  status?: 'NO_ECG' | 'ACQUIRING' | 'TRACKING';
  verdict?: 'NONE' | 'BELOW_NOISE' | 'BORDERLINE' | 'DETECTED';
  confidence?: 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH';
  deltaUv?: number; // max |median even − median odd| in the ST-T window
  deltaAtMs?: number; // where that maximum sits, ms after R
  noiseUv?: number; // what the same estimator reads from noise alone
  kScore?: number; // (ΔV − surrogate mean) / surrogate SD
  mmaUv?: number; // Nearing–Verrier modified moving average ΔV
  tAmpUv?: number; // T-wave amplitude of the mean template
  validBeats?: number; // accepted beats in the 64-beat window
  rejectRate?: number; // 0..1 over the last 64 beats
  rejectCounts?: Record<string, number>;
  progress?: number; // 0..1 toward the minimum beats per parity
  sampleRate?: number;
  heartRate?: number;
  templates?: TWATemplates;
  trend?: { d: number; n: number }[]; // ΔV and noise floor, one point per 5 s
}

export interface GaitMetrics {
  symmetryIndex: number; // 0 (Asym) to 100 (Perfect)
  leftImpact: number;
  rightImpact: number;
  cadence: number;
  harmonicRatio: number; // NEW: Vertical Harmonic Ratio (Smoothness)
}

export type SensorSource = 'IDLE' | 'POLAR_H10_PMD' | 'BLE_HRM' | 'SIMULATOR';

export type SimPreset =
  | 'RESONANCE_FLOW'
  | 'SYMPATHETIC_SURGE'
  | 'VAGAL_RECOVERY'
  | 'DEEP_SYNTROPY';

export interface TelemetryMetrics {
  batteryLevel: number;
  temperature: number;
  rssi: number; // Signal strength
  source?: SensorSource;
  deviceName?: string;
  ecgSampleRate?: number;
  accSampleRate?: number;
  packetsPerSec?: number;
  hasBattery?: boolean;
}

export interface SyntropyMetrics {
  syntropyIndex: number;        // 0-100 composite negentropic coherence
  entropyDispersion: number;    // 0-100 normalized SampEn dispersion
  convergingGain: number;       // 0-100 advanced / syntropic wave proxy
  retardedDivergence: number;   // 0-100 retarded / entropic wave proxy
  timeAsymmetryBias: number;    // 0-100 Porta/Guzik irreversibility deviation
  predictiveMutualInfo: number; // nats (Gaussian lag-1 MI)
  netNegentropy: number;        // -100..+100 converging - retarded
  /** Beats in the analysis buffer (drives warm-up state). */
  beatCount?: number;
  /** Which complexity inputs had enough beats to be used (others are excluded, not defaulted). */
  inputsReady?: { alpha1: boolean; alpha2: boolean; sampEn: boolean };
  regime:
    | 'CALIBRATING'
    | 'SYNTROPIC_ATTRACTOR'
    | 'BALANCED'
    | 'ENTROPIC_DISPERSION'
    | 'RIGID_LOCK';
}

export interface HvmbMetrics {
  qtcBazett: number;               // ms
  qtcFridericia: number;           // ms
  rawQtMs: number;                 // ms
  qrsDuration: number;             // ms
  apicalTwistDeg: number;          // deg (systolic LV twist model)
  basalCoilRatio: number;          // basal vs apical loop balance
  scalarCancellationIndex: number; // 0-100 Aharonov-Bohm counter-wound cancellation index
  mobiusState:
    | 'CALIBRATING'
    | 'PHASE_CONJUGATE'
    | 'COILED_FLOW'
    | 'TURBULENT_VORTEX';
}

export interface HeartDnaMetrics {
  fundamentalHz: number;
  integerHarmonicLock: number;         // 0-100 (2f, 3f Fourier lock)
  phiCascadeLock: number;              // 0-100 (f*Phi, f*Phi^2 cascade lock)
  measuredPhiRatio: number;
  spectralCoherence: number;           // 0-100
  conformationalCouplingIndex: number; // 0-100
  peakQuefrency: number;               // s
  dominantMode:
    | 'CALIBRATING'
    | 'PHI_CASCADE'
    | 'INTEGER_HARMONIC'
    | 'MAYER_LOCK'
    | 'INCOHERENT';
  /** Mean SNR lock (0-100) at arbitrary control ratios: the chance baseline. */
  controlLock?: number;
  /** Φ lock minus control lock (percentage points). */
  phiAdvantage?: number;
  /** Power at f₀ divided by the median spectral noise floor. */
  fundamentalSnr?: number;
  /** % of 0.04–0.40 Hz power within ±0.015 Hz of f₀. */
  peakPowerFraction?: number;
  /** Median PSD power (0.03–0.45 Hz) used as the SNR reference. */
  noiseFloor?: number;
  confidence?: 'LOW' | 'MODERATE' | 'HIGH';
}

export interface PreStimulusTrial {
  trialIndex: number;
  stimulusType: 'CALM' | 'AROUSING';
  baselineHr: number;
  preStimulusHrDelta: number;    // BPM change in 5s before reveal
  preStimulusRmssdDelta: number; // ms change in 5s before reveal
  postStimulusHrDelta: number;   // BPM change during 3s reveal
  pupilSlope?: number;           // Optional webcam pupillometry slope
  timestamp: number;
}

export interface PreStimulusSummary {
  trialsCompleted: number;
  calmCount: number;
  arousingCount: number;
  meanCalmPreDelta: number;
  meanArousingPreDelta: number;
  effectDifference: number;
  zScore: number;
  pValueApprox: number;
}

export interface RQAMetrics {
  rec: number; // Recurrence Rate %
  det: number; // Determinism %
  lmax: number; // Longest Diagonal (Stability)
  entr: number; // Entropy of diagonal lines
  state: 'CHAOS' | 'LAMINAR' | 'PERIODIC' | 'CALIBRATING';
  matrix: number[][]; // Legacy visual grid (empty; module rebuilds from series)
  lam?: number; // Laminarity % (vertical lines)
  tt?: number; // Trapping time (mean vertical line, beats)
  vmax?: number; // Longest vertical line
  lMean?: number; // Mean diagonal line length
  eps?: number; // Threshold ε used (ms)
  detZ?: number; // DET z-score vs shuffled surrogates
  lamZ?: number; // LAM z-score vs shuffled surrogates
  series?: number[]; // Recent cleaned RR beats (ms) for in-module re-analysis
}

export interface SymbolicMetrics {
  zeroV: number; // % No Variation (Sympathetic)
  oneV: number;  // % 1 Variation
  twoV: number;  // % 2 Variations (Vagal)
  forbiddenWords: number; // Count of impossible patterns
  lzc: number; // Lempel-Ziv Complexity (Compressibility)
}

export interface TopologyMetrics {
  visibilityGraphDensity: number; // Connectivity of time series
  assortativity: number; // Network mixing pattern
  richClub: number; // Hub connectivity
}

export interface BreathMetrics {
  rsaAmplitude: number; // ms
  rsaPhaseLag: number; // degrees or ms
  velocityRatio: number; // Inhale/Exhale power
  rsaGain: number; // NEW: Mechanical Efficiency
}

export interface VoiceMetrics {
  formantTuning: number; // % Alignment
  jitter: number; // Pitch instability
  shimmer: number; // Volume instability
  hnr: number; // Harmonics to Noise Ratio (dB)
}

export interface CausalityMetrics {
    transferEntropy: number; // Information flow magnitude
    phaseSlopeIndex: number; // Direction strength
    direction: 'TOP_DOWN' | 'BOTTOM_UP' | 'BALANCED' | 'CALIBRATING'; // Breath->Heart vs Heart->Breath
}

// === NEW: HEMODYNAMIC METRICS (Vascular Transit) ===
export interface HemodynamicMetrics {
    patMs: number;          // Pulse Arrival Time (R-Peak to PPG Foot)
    pttMs: number;          // True Transit Time (PAT - PEP)
    pepMs: number;          // Pre-Ejection Period
    estSys: number;         // Estimated Systolic
    estDia: number;         // Estimated Diastolic
    stiffnessIndex: number; // Derived from PTT
    ppgSignalQuality: number; // 0-100 (SNR)
    calibrationStatus: 'UNCALIBRATED' | 'CALIBRATED';
    ppgBuffer: number[];    // Raw Red Channel Data
    thermalState: 'NORMAL' | 'WARM' | 'COOLING'; // Torch Guard
    cameraState: 'OFF' | 'SEARCHING' | 'COVER_LENS' | 'MEASURING' | 'COOLDOWN';
    perfusionIndex?: number;      // AC/DC optical perfusion (%)
    pttBeats?: number[];          // Beat-to-beat PTT (ms), oldest first, up to 60
    calibrationPttMs?: number;    // Reference PTT locked with the cuff anchor
    rejectedBeatPct?: number;     // Share of recent beats rejected as outliers (0-100)
}

// NEW: ORACLE METRICS
export interface OracleMetrics {
    nextBeatMs: number;
    confidence: number;
}

export interface HorizonSession {
    id: string;
    timestamp: number;
    durationMinutes: number;
    meanAlpha2: number;
    startAlpha2: number;
    endAlpha2: number;
    quality: number; // Artifact %
    rrData: number[]; // The raw timeline
}

// NEW: MULTI-SCALE ENTROPY
export interface MSEMetrics {
    scales: number[]; // e.g., [1, 2, 3, 4, 5]
    entropy: number[]; // e.g., [1.2, 1.1, 0.9, ...]
    complexityIndex: number; // The area under the curve (Overall Resilience)
    /** Per-scale definedness (false = too few template matches; the value is not meaningful, not zero). */
    valid?: boolean[];
    /** Pooled (m+1)-length template matches per scale (estimate confidence). */
    matches?: number[];
    /** True only when every scale is defined; complexityIndex is 0 otherwise. */
    ciDefined?: boolean;
    /** Shuffled-RR surrogate ensemble: mean, min and max per scale. */
    surrogateEntropy?: number[];
    surrogateLo?: number[];
    surrogateHi?: number[];
    surrogateValid?: boolean[];
    surrogateCount?: number;
    /** One-sided rank p that τ1 entropy is below the shuffles (temporal structure present). */
    structureP?: number;
    /** Least-squares slope of entropy vs scale, real and surrogate mean. */
    scaleSlope?: number;
    surrogateSlope?: number;
    /** One-sided rank p that entropy persists across scales better than the shuffles. */
    persistenceP?: number;
    beatsUsed?: number;
    artifactPct?: number;
    method?: 'MSE' | 'RCMSE';
    /** Epoch ms of the computation (stable between throttled recomputes). */
    computedAt?: number;
}

export interface DiagnosticsMetrics {
  // Time Domain
  sdnn: number;
  rmssd: number;
  sdsd: number; 
  nn50: number;
  pnn50: number;
  meanRr: number;
  meanHr: number;
  sdnnIndex: number;
  
  // Robust Time
  cv: number;          
  rrRange: number;     

  // Frequency Domain
  vlf: number;
  lf: number;
  hf: number;
  lfHfRatio: number;
  totalPower: number;
  lfNu: number; 
  hfNu: number; 
  respRate: number; 
  mainPeak: number;       
  coherenceScore: number; 

  // Non-Linear
  sd1: number;
  sd2: number;
  sd1Sd2Ratio: number;
  cvi: number; 
  csi: number; 
  sampEn: number;
  alpha1: number;
  alpha2: number;
  
  // NEW: Advanced Complexity
  lyapunovExponent: number; // LLE
  multiscaleEntropy: number; // MSE (Scalar approximation)
  mse?: MSEMetrics;          // NEW: Full MSE Vector Object
  correntropy: number; // NEW: Non-Linear Similarity

  // Efficiency
  vagalEfficiency: number;

  // Geometric
  hti: number; 
  tinn: number; 
  stressIndex: number; 

  // Asymmetry & Robustness
  portaIndex: number; 
  guzikIndex: number; 
  mad: number;        
  pas: number;        
  timeIrreversibility: number; // NEW

  // Statistical Topology
  skewness: number;       
  kurtosis: number;       
  turningPointRatio: number; 

  // Internal Coherence (Cepstral)
  cepstralGamitude: number; 
  peakQuefrency: number;    
  spectralEntropy: number;  
  harmonicComplexity: number; 

  // Harmonic Recursion (Implosion Physics)
  fundamentalFreq: number;  
  phiRatio: number;         
  recursionDepth: number;   
  implosionIndex: number;   

  // Resonance (Mayer Wave)
  mayerPower: number;       
  mayerPeak: number;        
  mayerPurity: number;      

  // Bio-Energetics (Harmonic Chakra Bands)
  crownPower: number;       
  crownFreq: number;        
  thirdEyePower: number;    
  thirdEyeFreq: number;     
  throatPower: number;      
  throatFreq: number;       
  heartPower: number;       
  heartFreq: number;        
  solarPower: number;       
  solarFreq: number;        
  sacralPower: number;      
  sacralFreq: number;       
  rootPower: number;        
  rootFreq: number;         
  alignmentScore: number;   

  // Bio-Musicality (Harmonics)
  harmonicRoot: string;
  harmonicInterval: string;
  harmonicRatio: number;
  harmonicCents: number;
  harmonicAccuracy: number;
  harmonicConsonance: number;
  harmonicBaseHz: number;
  harmonicTargetHz: number;
  harmonicTuningSystem: string;

  // Planetary Resonance (Schumann)
  schumannLockScore: number; 
  schumannHarmonic: number;  
  schumannType: 'SCHUMANN' | 'PHI' | 'HARMONIC' | 'NONE';
  schumannTarget: number;    
  schumannDeviation: number; 

  // Zero-Point (Vacuum)
  zpScore: number;       
  zpRefraction: number;  
  zpState: string;       
  zpPhase: string;       
  noise_level_mv: number; 

  // Carrier Wave Integrity
  carrierAmp: number;       
  carrierJitter: number;    
  carrierIntegrity: number; 
  carrierState: string;     

  // Morphological (ECG)
  qtc: number;              
  qrsDuration: number;      
  qtState: 'NORMAL' | 'PROLONGED' | 'SHORT';

  // Somatic Core
  somaticScore: number;     
  somaticJerk: number;      
  somaticState: string;     
  somaticIntegration: number; 

  // Somatic Kinematics (Accelerometer)
  accTotalPower: number;    
  accX: number;             
  accY: number;             
  accZ: number;             
  contractility: number;    
  
  // Kinetic Metrics
  pepLatency: number;       
  mechRespRate: number;     
  mechRespAmp: number;      
  swayFreq: number;         
  swayCoherence: number;    
  swayAmplitude: number;    
  microTremor: number;      
  postureAngle: number;     
  verticalOscillation: number;
  kineticState: string;     
  inspiratoryDutyCycle: number; // NEW: Ratio of Inhale vs Total Breath

  // Vagal Bio-Age & Norms
  vagalLogRmssd: number;
  vagalZScore: number;
  vagalPhysioAge: number;
  vagalState: string;

  // Baevsky Prism
  baevskyMode: number;      
  baevskyAmplitude: number; 
  baevskyRange: number;     
  baevskyZone: string;      

  // Fractal Readiness
  readinessAlpha: number;     
  readinessScore: number;     
  readinessZone: string;      
  readinessArtifacts: number; 

  // Lorenz Phase Space
  lorenzDimension: number; 
  lorenzDensity: number;   
  lorenzState: string;     

  // Signal Processing Metadata
  fftAlgorithm: string;
  fftWindow: string;
  fftDetrend: string;
  fftInterpolation: string;
  signalQualityIndex: number; // NEW: SQI

  // ECG Source Info
  ecgSource: string;
  ecgProtocol: string;
  ecgSampleRate: number;
  ecgGain: number;

  // Deep Metrics
  decelerationCapacity: number; // PRSA DC
  accelerationCapacity: number; // NEW: PRSA AC
  prsaCurve: number[];          
  turbulenceOnset: number;      
  turbulenceSlope: number;      
  cpcCoherence: number;         
  cpcSpectrum: number[];
  pulseTransitTime: number;     // NEW: PTT/PEP Proxy
  
  // NEW: Metabolic Hysteresis & Phase Locking
  hysteresisArea: number;       // Metabolic Recovery Debt
  recoveryElasticity: number;   // Bounce-back rate
  lissajousLock: number;        // Phase-Lock Score (0-100)

  mlFeatures?: MLFeatures;
  wavelet?: WaveletMetrics;
  cognitive?: CognitiveMetrics;
  functional?: FunctionalMetrics;
  cpc?: CPCMetrics;
  lmsNoiseReductionDb?: number;
  
  // New Module Metrics
  twa?: TWAMetrics;
  gait?: GaitMetrics;
  seismic?: SeismicMetrics;
  telemetry?: TelemetryMetrics;
  rqa?: RQAMetrics; 
  symbolic?: SymbolicMetrics; 
  topology?: TopologyMetrics; 
  breathMech?: BreathMetrics; 
  voice?: VoiceMetrics; 
  causality?: CausalityMetrics; 
  hemo?: HemodynamicMetrics; // NEW: VASCULAR TRANSIT
  syntropy?: SyntropyMetrics;
  hvmb?: HvmbMetrics;
  heartDna?: HeartDnaMetrics;
}

export interface VagalVisuals {
  rsaWave: { i: number; bpm: number }[];
  poincare: { x: number; y: number }[];
  avgRr: number;
}

export interface ReadinessMetrics {
  alpha1: number;         
  readinessScore: number; 
  zone: string;           
  message: string;        
  state: string;          
  color: string;          
  bufferSize: number;     
  isReliable: boolean;    
  artifactPercentage: number; 
  statusReason: 'BUFFERING' | 'NOISE' | 'ACTIVE'; 
}

export interface SpectralMetrics {
  lfHfRatio: number;
  totalPower: number;
  vlfPower: number;   
  lfPower: number;
  hfPower: number;
  lfNu: number;       
  hfNu: number;       
  dominantFreq: number;
  coherenceScore: number;
  spectralState: string;
  stateDescription: string;
  stateColor: string;
  noiseFloor: number; 
  respRate: number; 
}

export interface AlphaMetrics {
  schumannScore: number;      
  isLocked: boolean;          
  brainState: string;         
  voiceMessage: string;       
  bestLockType: 'SCHUMANN' | 'PHI' | 'HARMONIC' | 'NONE'; 
  bestLockHarmonic: number;   
  targetFreq: number;         
  currentFreq: number;
  schumannTarget: number;     
  schumannDeviation: number;  
}

export interface SomaticMetrics {
  status: 'CALIBRATING' | 'ACTIVE' | 'BUFFERING';
  progress: number; 
  currentNoise: number; 
  noiseRatio: number;
  score: number; 
  state: 'TUNED' | 'MINOR STATIC' | 'INTERFERENCE' | 'CALIBRATING';
  message: string;
  internal: {
    jerk: number;
    tension: number;
    kinetic: number;
    sway: number;
    resp: number;
    impulse: number; 
  };
}

export interface CarrierWaveMetrics {
  status: 'BUFFERING' | 'ACTIVE' | 'ECTOPIC_IGNORED';
  amplitude_mv: number;
  jitter_percent: number;
  integrity_score: number;
  state: 'LOCKED' | 'JITTER' | 'FRACTURED' | 'BUFFERING';
  message: string;
  envelopeBuffer: number[]; 
  qtc: number; // Added to carrier metrics for internal tracking
  qrsDuration: number;
  /** Beat times (ms) aligned with the tail of envelopeBuffer (clean beats only). */
  envelopeTimes?: number[];
  /** Raw coefficient of variation of R amplitude (includes breathing modulation). */
  cv_percent?: number;
  /** ECG-derived respiration rate (breaths/min); 0 when unresolved. */
  edrBpm?: number;
  /** 0..1 share of envelope variance at the EDR peak. */
  edrPower?: number;
  /** AM modulation depth m = (max − min)/(max + min). */
  modulationIndex?: number;
  /** 0..1 coherence between EDR envelope and RSA (RR) at the breath frequency. */
  rsaCoupling?: number;
  rsaPhaseLagDeg?: number;
  ectopicCount?: number;
  /** 60 s settled mean R amplitude (mV). */
  settledAmp_mv?: number;
  settledBeats?: number;
}

export interface ZeroPointMetrics {
  status: 'ACTIVE' | 'BUFFERING' | 'CALIBRATING';
  zero_score: number; 
  refraction_index: number; 
  raw_score?: number; 
  noise_level_mv: number; 
  target_floor_mv?: number; 
  diastole_duration_ms?: number;
  electrical_stillness?: number;
  mechanical_stillness?: number;
  state: 'ZERO_POINT' | 'RIPPLES' | 'EYE_OF_STORM' | 'UNGROUNDED' | 'TURBULENCE' | 'CALIBRATING';
  message: string;
  bpm?: number;
  mode?: 'SILENCE' | 'VELOCITY_GROUND' | 'ERROR';
  lastBeatTimestamp: number;
  phase: 'IDLE' | 'REFRACTORY' | 'MEASURING';
  orbit_radius: number; 
}

export interface LorenzPoint {
    x: number; 
    y: number; 
    z: number; 
    color?: string;
}

export interface LorenzMetrics {
    points: LorenzPoint[];
    dimensionScore: number; 
    coreDensity: number;    
    state: 'FRACTAL' | 'LINEAR' | 'SCATTERED' | 'CALIBRATING';
}

export type TuningSystem = 'JUST_INTONATION' | 'PYTHAGOREAN' | 'MEANTONE' | 'WELL_TEMPERED' | '12_TET' | '19_EDO';

export interface HarmonicInterval {
    ratio: number;
    name: string;
    cents: number; 
    accuracy: number; 
    baseHz: number;
    targetHz: number;
}

export interface HarmonicMetrics {
    currentInterval: HarmonicInterval | null;
    history: HarmonicInterval[]; 
    consonanceScore: number; 
    rootNote: string; 
    tuningSystem: TuningSystem;
}

export type BreathPhase = 'Inhale' | 'Hold (Full)' | 'Exhale' | 'Hold (Empty)';
export type BellType = 'bowl' | 'bell' | 'chime';
export type NoiseColor = 'brown' | 'pink' | 'green' | 'white' | 'blue' | 'violet' | 'off';

export interface BreathAudioConfig {
  waveVolume: number;
  toneVolume?: number;
  chimeVolume: number;
  inhalePitch: number;
  exhalePitch: number;
  noiseType: NoiseColor;
  bellType: BellType;
  voiceCues?: boolean;
  hapticCues?: boolean;
}

// --- BREATH COMPOSER TYPES ---
export type BreathType = 'INHALE' | 'EXHALE' | 'HOLD_FULL' | 'HOLD_EMPTY';

export interface BreathBlock {
  id: string;
  type: BreathType;
  startTime: number; // in seconds
  duration: number;  // in seconds
}

export interface SavedBreathRoutine {
  id: string;
  name: string;
  blocks: BreathBlock[];
  createdAt: number;
}

export interface RetentionRoundRecord {
  id: string;
  round: number;
  chargeBreaths: number;
  holdSec: number;
  recoverySec: number;
  timestamp: number;
}

export interface BreathSession {
  title: string;
  bpm: number;
  blocks: BreathBlock[];
}
