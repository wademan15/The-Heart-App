
export const ChakraType = {
  CROWN: 'Crown',
  THIRD_EYE: 'Third Eye',
  THROAT: 'Throat',
  HEART: 'Heart',
  SOLAR_PLEXUS: 'Solar Plexus',
  SACRAL: 'Sacral',
  ROOT: 'Root'
} as const;

export type ChakraType = (typeof ChakraType)[keyof typeof ChakraType];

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
  /** The sensor sends heart rate without the time between beats, so `rrIntervals` stays empty. */
  heartRateOnly?: boolean;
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
  state: 'CALIBRATING' | 'FOCUSED' | 'OVERLOAD' | 'FLOW' | 'DISENGAGED';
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
  /** DETECTED = held for 16 beats; WHOLE_BEAT = the R waves alternate too, so the chest is moving, not the T wave */
  verdict?: 'NONE' | 'BELOW_NOISE' | 'BORDERLINE' | 'DETECTED' | 'WHOLE_BEAT';
  heldBeats?: number; // beats for which the same alternation has stood clear of the noise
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
  trend?: { d: number; n: number; t?: number }[]; // ΔV, noise floor and T-wave height, one point per 5 s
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
  | 'DEEP_SYNTROPY'
  | 'DONG_CHIRP_BENCHMARK'
  | 'PVC_ECTOPIC_STRESS';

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
  /** Surrogate-tested Porta/Guzik time-irreversibility z-score vs shuffled RR null. */
  asymZScore?: number;
  /** Empirical one-sided p-value (0..1) that live asymmetry exceeds shuffled RR surrogates. */
  asymPValue?: number;
  /** True when time-irreversibility clears the p < 0.05 surrogate threshold. */
  asymSignificant?: boolean;
  /** Surrogate z-score for lag-1 mutual information vs shuffled RR null. */
  miZScore?: number;
  /** Number of surrogates evaluated in the null test. */
  surrogateCount?: number;
  /** Directional breath <-> heart coupling derived from Polar H10 ACC/EDR & RR causality. */
  breathHeartDirection?: 'BREATH_TO_HEART' | 'HEART_TO_BREATH' | 'BALANCED' | 'CALIBRATING';
  /** Strength (0-100) of directional breath <-> heart information flow. */
  breathHeartStrength?: number;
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
  /** Pre-Ejection Period (ms) anchored to SCG AO peak when available, else physiological estimate. */
  pepMs?: number;
  /** Left Ventricular Ejection Time (ms) derived from SCG/contractility & Weissler rate scaling. */
  lvetMs?: number;
  /** Lateral X/Y thoracic shear relative to Z-axis recoil thrust (dimensionless). */
  shearThrustRatio?: number;
  /** Provenance of mechanical timing: live Polar H10 SCG vs ECG-only timing model vs RR-only abstention. */
  mechanicalSource?: 'SCG_LIVE' | 'ECG_MODEL' | 'RR_ONLY';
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
  /** Surrogate z-score of Φ cascade lock against spectral null ensemble. */
  phiZScore?: number;
  /** Empirical p-value (0..1) of Φ cascade lock exceeding spectral null draws. */
  phiPValue?: number;
  /** Surrogate z-score of integer harmonic lock against spectral null ensemble. */
  integerZScore?: number;
  /** Empirical p-value (0..1) of integer harmonic lock exceeding spectral null draws. */
  integerPValue?: number;
  /** Mean surrogate lock score (0-100) across the spectral null ensemble. */
  surrogateNullMean?: number;
  /** True when Φ lock clears the empirical surrogate null (p < 0.05 and positive Φ advantage). */
  surrogateSignificant?: boolean;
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
  f0Hz?: number; // Live vocal fundamental frequency (Hz) when mic active
}

export interface CausalityMetrics {
    transferEntropy: number; // Information flow magnitude
    phaseSlopeIndex: number; // Direction strength
    direction: 'TOP_DOWN' | 'BOTTOM_UP' | 'BALANCED' | 'CALIBRATING'; // Breath->Heart vs Heart->Breath
}

// === NEW: HEMODYNAMIC METRICS (Vascular Transit) ===
export interface HemodynamicMetrics {
    patMs: number;          // Pulse Arrival Time (R-Peak to PPG Foot)
    pttMs: number;          // True Transit Time (PAT - valve delay)
    valveDelayMs: number;   // R-Peak to the aortic valve opening (0 when the chest push is not measured)
    estSys: number;         // Estimated Systolic (0 when uncalibrated)
    estDia: number;         // Estimated Diastolic (0 when uncalibrated)
    stiffnessIndex: number; // Derived from PTT
    ppgSignalQuality: number; // 0-100 (SNR)
    calibrationStatus: 'UNCALIBRATED' | 'CALIBRATED';
    ppgBuffer: number[];    // Optical PPG trace (inverted Beer-Lambert absorbance)
    thermalState: 'NORMAL' | 'WARM' | 'COOLING'; // Torch Guard
    cameraState: 'OFF' | 'SEARCHING' | 'COVER_LENS' | 'MEASURING' | 'COOLDOWN';
    perfusionIndex?: number;      // AC/DC optical perfusion (%)
    pttBeats?: number[];          // Beat-to-beat PTT (ms), oldest first, up to 60
    calibrationPatMs?: number;    // Pulse arrival time (PAT) locked with the cuff anchor
    rejectedBeatPct?: number;     // Share of recent beats rejected as outliers (0-100)
    deltaPatMs?: number;          // Relative PAT shift vs session baseline (ms)
    deltaPttMs?: number;          // Relative PTT shift vs session baseline (ms)
    pepMeasured?: boolean;        // True only when the valve delay came from live SCG AO peak
}

// NEW: ORACLE METRICS
export interface OracleMetrics {
    nextBeatMs: number;
    confidence: number;
    igMeanMs?: number;
    igLambdaMs?: number;
    ci90LowMs?: number;
    ci90HighMs?: number;
    hazardRateHz?: number;
    ksStat?: number;
    ksGoodnessFit?: number; // 0..1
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
  /** Breaths/min read from the shape of the heartbeats, or null while no rate is clear. */
  ecgBreathBpm?: number | null;
  /** The breath at the newest beat: 0 lungs empty, pi lungs full. Null while the beats don't show it. */
  breathPhase?: { rad: number; atMs: number } | null;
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
  qtState: 'CALIBRATING' | 'NORMAL' | 'PROLONGED' | 'SHORT';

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
  pepLatency: number;       // Start of the QRS to the aortic valve opening (ms)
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

  // === FOUR-PILLAR ADVANCED PHYSIOLOGICAL FRAMEWORKS ===
  mbdCpl?: MbdCplMetrics;
  tvArPoles?: TvArPoleMetrics;
  arxRespSplit?: ArxRespSplitMetrics;
  bivariateAutonomic?: BerntsonAutonomicMetrics;
  takensInfoFlow?: TakensInfoFlowMetrics;
  advancedComplexity?: AdvancedComplexityMetrics;
  poincareExtended?: PoincareExtendedMetrics;
  cimvaCsd?: CimvaCsdMetrics;
  sanitizerReport?: SanitizerReport;

  // === 9-TRACK NEUROCARDIOLOGY & RESEARCH DSP SUITE ===
  iciPrecision?: IciPrecisionMetrics;
  hdigPointProcess?: HdigPointProcessMetrics;
  shortTermPrsa?: ShortTermPrsaMetrics;
  stepArtifact?: StepArtifactMetrics;
  costaHrf?: CostaHrfMetrics;
  multiscaleHra?: MultiscaleHraMetrics;
  cgsa?: CgsaMetrics;
  cardioPulmonary?: CardioPulmonaryCouplingMetrics;
  hrCorrectedHrv?: HrCorrectedHrvMetrics;
  porgesBohrerRsa?: PorgesBohrerRsaMetrics;
  baselliClosedLoop?: BaselliClosedLoopMetrics;
  qtvi?: QtviMetrics;
  maestriNonlinear?: MaestriNonlinearMetrics;

  // === 2024-2026 FRONTIER HRV DISCOVERIES ===
  ddfa?: DdfaMetrics;
  distEntropy?: DistEntropyMetrics;
  highOrderInfo?: HighOrderInfoMetrics;
  dynamicHrvGuardrails?: DynamicHrvGuardrailMetrics;

  // === SHORT-HORIZON & HARDWARE CLOCK METADATA (Biofeedback Accuracy Upgrades) ===
  rmssd30s?: number;         // 30-beat Kamath-cleaned rolling RMSSD for reactive loops
  meanHr30s?: number;        // 30-beat Kamath-cleaned rolling HR for hysteresis parity
  coherence60s?: number;     // Same value as coherenceScore: how steady the last 60 s were
  alpha1Ready?: boolean;     // True only when DFA alpha1 actually executed on >= 64 beats
  alpha2Ready?: boolean;     // True only when DFA alpha2 actually executed on >= 150 beats
  pmdEcgRPeakMs?: number;    // Latest hardware-clocked physical R-peak timestamp (ms)
  pmdEcgActive?: boolean;    // True when 130 Hz PMD ECG or 130 Hz sim ECG drives R-peaks
  readinessContract?: ReadinessContract;
  isExercising?: boolean;    // Heart rate or steps show effort; effort zones apply only then
  effortPct?: number;        // Recent heart rate as a share of the age-predicted maximum
}

export interface ReadinessContract {
  cardiacReady: boolean;
  spectralReady: boolean;
  nonlinearReady: boolean;
  respirationIndependent: boolean;
  somaticReady: boolean;
  hemodynamicReady: boolean;
  mechanicalSource: 'SCG_LIVE' | 'ECG_MODEL' | 'RR_ONLY';
  warmupProgress01: number;
}

// --- 9-TRACK NEUROCARDIOLOGY & ADVANCED DSP INTERFACES ---
export interface IciPrecisionMetrics {
  ready: boolean;
  mode: 'CPL_LIVE' | 'ICI_OFFLINE';
  adaptiveLagWindow: number;
  snrDb: number;
  tfpfApplied: boolean;
  lfFreqHz: number;
  hfFreqHz: number;
  lfPowerMs2: number;
  hfPowerMs2: number;
  estimatedMseLf: number;
  estimatedMseHf: number;
  confidenceIntersectionPct: number;
}

export interface HdigPointProcessMetrics {
  ready: boolean;
  instMeanRrMs: number;
  instVarianceMs2: number;
  instLfPower: number;
  instHfPower: number;
  bandSympathetic: number; // 0..100 BAND instantaneous sympathetic drive
  bandVagal: number;       // 0..100 BAND instantaneous vagal drive
  ksGoodnessFit: number;   // 0..1 time-rescaling fit quality
  sympatheticGatedSlowBreath?: boolean; // True when resp < 9 bpm moves RSA into LF
  history: { tSec: number; meanRrMs: number; bandSymp: number; bandVagal: number }[];
}

export interface ShortTermPrsaMetrics {
  ready: boolean;
  dcMs: number;
  acMs: number;
  dcClinicalAlert: boolean; // DC <= 7 ms
  acClinicalAlert: boolean; // AC >= -7 ms
  anchorCount: number;
  windowBeats: number;
  prsaCurve: number[];
}

export interface StepArtifactMetrics {
  detected: boolean;
  stepFreqHz: number;
  cadenceSpm: number;
  filteredPowerPct: number;
  postExerciseLagActive: boolean;
  hoursSinceExercise: number | null;
  exerciseLoadLabel: string;
}

export interface CostaHrfMetrics {
  ready: boolean;
  pip: number;  // % inflection points
  ials: number; // inverse average length of acceleration/deceleration segments
  pss: number;  // % short segments (< 3 beats)
  pas: number;  // % alternating segments
  paradoxFlag: boolean; // High RMSSD/HF yet fragmented sinoatrial dynamics
  paradoxReason: string;
  kamathTypeARepaired: number;
  kamathTypeBRepaired: number;
  validNnPct: number;
}

export interface MultiscaleHraEntry {
  lagOrScale: number;
  portaPi: number;  // %
  guzikGi: number;  // %
  ehlersEi: number; // Skewness of delta-RR (asymmetry)
}

export interface MultiscaleHraMetrics {
  ready: boolean;
  byLag: MultiscaleHraEntry[];   // lags m = 1..4
  byScale: MultiscaleHraEntry[]; // coarse-grained scales tau = 1..4
  pressorGainSlope: number;      // Upward RR deceleration response
  depressorGainSlope: number;    // Downward RR acceleration response
  baroreflexHysteresisRatio: number; // pressor / depressor asymmetry
}

export interface CgsaMetrics {
  ready: boolean;
  freqsHz: number[];
  totalPsd: number[];
  fractalPsd: number[];
  harmonicPsd: number[];
  fractalPowerPct: number;   // ~85% awake, ~40% deep NREM
  harmonicPowerPct: number;  // True periodic oscillatory share
  spectralBeta: number;      // 1/f^beta exponent
  harmonicPeakHz: number;
  stateNote: string;
}

export interface CardioPulmonaryCouplingMetrics {
  ready: boolean;
  lockingRatioLabel: string; // e.g. '4:1', '5:1', 'UNLOCKED'
  integerN: number;
  phaseLockIndex: number;    // 0..1 Galletly & Larsen locking strength
  dornhorstLagBeats: number; // ~2-3 beat pulmonary vascular capacitance lag
  dornhorstLagSec: number;
  vocalizationSyncScore: number; // Cysarz vocalization cardiorespiratory sync 0..100
  speechConfoundActive: boolean;
}

export interface HrCorrectedHrvMetrics {
  ready: boolean;
  rawRmssdMs: number;
  rawSdnnMs: number;
  correctedRmssd: number; // Sacha / de Geus CV-normalized RMSSD (cRMSSD %)
  correctedSdnn: number;  // Sacha / de Geus CV-normalized SDNN (cSDNN %)
  rmssdPerIbiPct: number; // 100 * RMSSD / meanRR
  sdnnPerIbiPct: number;  // 100 * SDNN / meanRR
  meanRrMs: number;
}

export interface PorgesBohrerRsaMetrics {
  ready: boolean;
  pbRsaLnMs2: number;      // Porges-Bohrer moving-polynomial filtered RSA ln(ms^2)
  p2tRsaMs: number;        // Peak-to-Trough RSA (ms)
  driftRemovedPct: number; // Share of slow baseline variance stripped by PB filter
  mfAttentionPower: number; // Mid-frequency (0.08-0.15 Hz) normalized power
  mfWorkloadState: 'LOW_LOAD' | 'MODERATE_LOAD' | 'HIGH_COGNITIVE_LOAD' | 'CALIBRATING';
  rsaInLfBand?: boolean;
  activeRsaBandHz?: [number, number];
}

export interface BaselliPole {
  freqHz: number;
  radius: number;
  powerPct: number;
  poleClass: 'dl' | 'ut' | 'us' | 'r'; // baroreflex, central sinus, peripheral vasomotor, respiratory
  label: string;
}

export interface BaselliClosedLoopMetrics {
  ready: boolean;
  poles: BaselliPole[];
  hst1: number; // 1-beat mechanical lag (<0 diastolic arterial depletion, >0 Frank-Starling filling)
  hst1Regime: 'FRANK_STARLING' | 'ARTERIAL_DEPLETION' | 'BALANCED';
  hss1: number; // Arterial Windkessel time constant proxy (0..1 persistence)
  windkesselTauSec: number;
  ppgFootVsPeakDeltaMs: number;
}

export interface QtviMetrics {
  ready: boolean;
  qtvi: number;       // log10((QTv / QTm^2) / (HRv / HRm^2))
  qtMeanMs: number;
  qtVarMs2: number; // the heart's own part: noise variance already taken off
  qtNoiseMs?: number; // spread that noise alone puts on one QT reading
  rrMeanMs: number;
  rrVarMs2: number;
  beatCount: number;
  /** TOO_NOISY = the spread seen could be noise; NOT_AT_REST = heart rate above 100 */
  riskBand: 'NORMAL' | 'BORDERLINE' | 'ELEVATED' | 'CALIBRATING' | 'TOO_NOISY' | 'NOT_AT_REST';
  exploratorySingleLead?: boolean;
}

export interface MaestriNonlinearMetrics {
  ready: boolean;
  imai2: number;            // EMD mode-1 below LF1 power ratio (independent non-collinear)
  symbolic1VP: number;      // % 1-variation symbolic dynamics (independent non-collinear)
  saaRatio: number;         // Sample Asymmetry Analysis (R2 / R1 deceleration vs acceleration tail)
  saaR1: number;
  saaR2: number;
  zipfTauMax: number;       // Longest low-variability run length (beats)
  zipfExponent: number;
  rqaLaminarityPct: number;
  hurstObserved: number;
  hurstSurrogateMean: number;
  hurstSurrogateZ: number;
  surrogateValidated: boolean;
}

// --- 2024-2026 FRONTIER HRV DISCOVERIES ---
export interface DdfaMetrics {
  ready: boolean;
  alphaT: number;
  alphaSlopePerMin: number;
  hrvtZone:
    | 'CALIBRATING'
    | 'RESTING' // not exercising, so effort zones do not apply
    | 'RIGID_OVERLOAD'
    | 'AEROBIC_BELOW_VT1'
    | 'TRANSITION_VT1_VT2'
    | 'ANAEROBIC_ABOVE_VT2';
  pemOverexertionRisk: boolean;
  belowVt1Pct: number;
  detrendOrder?: 1 | 2;
  zoneSuppressedByPacing?: boolean;
  provisionalWindow?: boolean;
  trajectory: { tSec: number; alpha: number }[];
}

export interface DistEntropyMetrics {
  ready: boolean;
  distEn: number;
  scales: number[];
  mde: number[];
  entropyRateScales: number[];
  entropyRateH: number[];
  entropyRateDecaySlope: number;
  quantizationFloorWarning?: boolean;
  uniqueRrLevels?: number;
  provisionalWindow?: boolean;
  quadrant:
    | 'CALIBRATING'
    | 'COMPLEX_ADAPTIVE'
    | 'COMPLEX_ORDERED'
    | 'RANDOM_DECOUPLED'
    | 'RIGID_COLLAPSED';
}

export interface HighOrderInfoMetrics {
  ready: boolean;
  source: 'TRIVARIATE_PTT' | 'TRIVARIATE_MAYER_PROXY' | 'BIVARIATE_RESP_MI';
  independentChannels?: 1 | 2 | 3;
  isSurrogateProxy?: boolean;
  bivariateRespReady?: boolean;
  bivariateRespMiNats?: number;
  provisionalWindow?: boolean;
  oInfoNats: number;
  gradRr: number;
  gradResp: number;
  gradVascular: number;
  pidUniqueResp: number;
  pidUniqueVascular: number;
  pidRedundancy: number;
  pidSynergy: number;
  totalTargetInfo: number;
  regime: 'CALIBRATING' | 'REDUNDANCY_DOMINANT' | 'SYNERGY_DOMINANT' | 'BALANCED' | 'DECOUPLED';
}

export interface DynamicHrvGuardrailMetrics {
  ready: boolean;
  iqrRmssdMs: number;
  medianWindowRmssdMs: number;
  windowCount: number;
  lowBurdenEctopyAlert: boolean;
  zScorePriorityActive: boolean;
  personalDeltaZRmssd: number | null;
  rsaInLfContaminated: boolean;
  shortWindowNonlinearInvalid: boolean;
  prvPostureDivergenceWarning: boolean;
  stressExclusionActive: boolean;
  reliabilityScore: number;
  activeWarnings: string[];
}

export type DyadicContextTag = 'CO_BREATHING' | 'CONVERSATION' | 'NOVEL_TASK' | 'HIGH_SOCIAL_LOAD';
export type ThermalContextTag = 'NEUTRAL' | 'SAUNA_HEAT' | 'COLD_EXPOSURE' | 'CONTRAST_CYCLE';


// --- PILLAR 1: NON-STATIONARY WAVE MECHANICS & RIDGE TRACKING ---
export interface MbdRidgePoint {
  tSec: number;
  freqHz: number;
  ampMs: number;
}

export interface MbdCplMetrics {
  ready: boolean;
  beta: number;
  lagWindow: number;
  timesSec: number[];
  freqsHz: number[];
  /** Downsampled [timeIdx][freqIdx] normalized energy matrix (0..1), excluding VLF < 0.04 Hz */
  surface: number[][];
  lfRidge: MbdRidgePoint[];
  hfRidge: MbdRidgePoint[];
  currentLfHz: number;
  currentLfAmpMs: number;
  currentHfHz: number;
  currentHfAmpMs: number;
  snrDb: number;
  tfpfApplied: boolean;
  vlfExcluded: boolean;
}

export interface TvArPole {
  re: number;
  im: number;
  radius: number;
  freqHz: number;
  deltaRadius: number;
  band: 'VLF' | 'LF' | 'HF';
}

export interface TvArPoleMetrics {
  ready: boolean;
  order: number;
  forgettingFactor: number;
  poles: TvArPole[];
  dominantPole: TvArPole | null;
  /** Trail of dominant LF/HF pole positions in complex z-plane */
  trail: { re: number; im: number; radius: number; freqHz: number }[];
  resonanceSharpness: number; // 0..100 mapped from |z_i| -> 1
  dampingLossFlag: boolean;
}

export interface ArxRespSplitMetrics {
  ready: boolean;
  source: 'PACER' | 'AUDIO' | 'CHEST_ACC' | 'NONE';
  freqs: number[];
  totalPsd: number[];        // S_tt(f)
  respCoherentPsd: number[]; // S_{t/r}(f) = K^2_tr(f) * S_tt(f)
  nonCoherentPsd: number[];  // S_{t/wt}(f) = [1 - K^2_tr(f)] * S_tt(f)
  coherenceSq: number[];     // K^2_tr(f)
  respSharePct: number;      // % of LF+HF power driven by respiration
  lfRespSharePct: number;    // % of LF band power actually respiration-driven
  baroreflexEntrained: boolean;
  slowBreathMasqueradeFlag: boolean;
  deBoerVagalDelaySec: number;
  deBoerVascularDelaySec: number;
  gatingWindow: 'EARLY_EXPIRATION_PEAK' | 'INSPIRATION_GATED' | 'TRANSITION';
}

// --- PILLAR 2: BIVARIATE AUTONOMIC GEOMETRY & MULTI-SENSOR FUSION ---
export type BerntsonQuadrant =
  | 'RECIPROCAL_VAGAL'
  | 'RECIPROCAL_SYMPATHETIC'
  | 'COINHIBITION'
  | 'COACTIVATION'
  | 'CALIBRATING';

export interface BerntsonAutonomicMetrics {
  ready: boolean;
  sympatheticAxis: number;     // 0..100 orthogonal sympathetic drive
  parasympatheticAxis: number; // 0..100 orthogonal vagal drive
  sympatheticSource: 'PEP_RPI' | 'PEP' | 'RPI' | 'PULSE_INTERVAL';
  quadrant: BerntsonQuadrant;
  coactivationAlpha1Alert: boolean;
  /** Kiviniemi saturation-free V_index (ms^2 / ln-scaled in 82%-92% max RR window) */
  vIndex: number;
  vIndexRawHf: number;
  vagalSaturationRatio: number; // 0..1 (>0.7 indicates ACh receptor saturation plateau)
  plfHz: number;                // Prevalent Low Frequency (Hz)
  /** Pulse-interval (ms) space deltas & Coumel HR-HRV Harmony */
  meanPulseIntervalMs: number;
  coumelHarmonyR: number;       // Correlation between RR cycle length and HRV amplitude
  coumelHarmonySlope: number;   // Linear ms-HRV per ms-RR slope
  coumelCvPct: number;
  /** ATREC beat-domain Short (2-4 beats) vs Long (8-15 beats) Oscillations */
  atrecSoMs: number;
  atrecLoMs: number;
  atrecRatio: number;
}

// --- PILLAR 3: PHASE-SPACE INFORMATION FLOW, MULTISCALE COMPLEXITY & CRITICALITY ---
export interface TakensInfoFlowMetrics {
  ready: boolean;
  /** Pointwise scaling index alpha_i per delay vector (Schmidt & Morfill) */
  pointAlphas: number[];
  meanAlpha: number;
  deltaAlpha: number; // Spread separating sinus core from ectopic/arrhythmic clusters
  ectopicClusterCount: number;
  /** Per-point Markov Net Information Flow Delta_i in 40 ms coarse-grained 3D cube */
  pointDeltaI: number[];
  netInfoFlow: number;       // Overall mean Delta_i (bits)
  creationFlow: number;      // Sum of positive Delta_i (active perturbation)
  dissipationFlow: number;   // Magnitude of negative Delta_i (return-to-attractor relaxation)
  occupiedCells: number;
  cellSizeMs: number;
}

export interface AdvancedComplexityMetrics {
  ready: boolean;
  /** Multiscale Fuzzy Entropy (scales 1..20) */
  fuzzyScales: number[];
  fuzzyEntropy: number[];
  fuzzyArea1to5: number;
  fuzzyArea6to20: number;
  /** Skinner & Vybiral non-stationary Point Correlation Dimension (PD2) */
  pd2Median: number;
  pd2Min: number;
  pd2Max: number;
  /** Hayano Non-Gaussianity Index lambda_25s (leptokurtic fat-tail bursts) */
  nonGaussianityLambda25: number;
  fatTailBurstFlag: boolean;
  /** 1/f spectral scaling slope beta (~ -1 pink, -2 brown, 0 white) */
  spectralSlopeBeta: number;
  criticalityRegime: 'PINK_CRITICAL' | 'BROWN_RIGID' | 'WHITE_ERRATIC' | 'CALIBRATING';
}

export type EspererMorphologyClass =
  | 'COMET'
  | 'TORPEDO'
  | 'FAN'
  | 'ISLAND'
  | 'SIDE_LOBE'
  | 'COMPLEX_CLUSTER'
  | 'DOUBLE_SIDE_LOBE'
  | 'NARROW_CIGAR'
  | 'CIRCULAR_CLOUD'
  | 'DIFFUSE_SCATTER'
  | 'CALIBRATING';

export interface PoincareLagEntry {
  lag: number; // m = 1..8
  sd1: number;
  sd2: number;
  sd12: number;
}

export interface PoincareExtendedMetrics {
  ready: boolean;
  lags: PoincareLagEntry[]; // m = 1..8
  curvilinearitySlope: number; // Curvature of lag-response (flattens when uncoupled)
  hrvf: number;                // Malik & Sosnowski 3D box density HRV Fraction (0..1)
  grid16x16: number[];         // Flattened 256-bin (0.1 s) normalized histogram heights
  espererClass: EspererMorphologyClass;
  espererDescription: string;
}

export interface CimvaWindowPoint {
  ts: number;
  meanRr: number;
  rmssd: number;
  lag1Ac: number;
  variance: number;
  skewness: number;
  flickering: number;
}

export interface CimvaCsdMetrics {
  ready: boolean;
  windowMinutes: number;
  stepMinutes: number;
  lag1Autocorr: number;
  varianceShiftPct: number;
  skewnessShift: number;
  flickeringIndex: number;
  postPerturbationRecoveryRate: number;
  weberFastRecovery: boolean; // RMSSD >= 35.5 ms split
  csdRiskLevel: 'STABLE' | 'EARLY_WARNING' | 'TIPPING_RISK' | 'CALIBRATING';
  baselineCapturedAt: number | null;
  personalRmssdDeltaPct: number | null;
  personalAcDeltaPct: number | null;
  windowsCount: number;
  history: CimvaWindowPoint[];
}

// --- PILLAR 4: SIGNAL SANITIZATION, TURBULENCE & ARTIFACT-IMMUNE GEOMETRY ---
export interface SanitizerReport {
  totalRawBeats: number;
  validNnBeats: number;
  validEpochPct: number;
  epochRejected: boolean; // true if 5-min window < 80% valid NN
  typeACount: number;     // False T-wave double-triggers summed
  typeBCount: number;     // Missed-trigger 2x modal intervals subdivided
  splineRepairedCount: number;
  maxConsecutiveEctopic: number;
  parabolicFitActive: boolean; // Active when ECG sample rate < 200-250 Hz
  ecgSampleRateHz: number;
  prvDivergenceFlag: boolean;  // Schafer & Vagedes optical stress inflation flag
  prvDivergenceRatio: number;
  /** Pre-sanitized PVC Heart Rate Turbulence */
  pvcCount: number;
  turbulenceOnset: number; // TO (%) — normal < 0%
  turbulenceSlope: number; // TS (ms/RR over 15 beats) — normal > 2.5 ms/RR
  hrtValid: boolean;
  /** Artifact-immune geometry extras */
  bimodalFlag: boolean;
  negExpDecayTauMs: number;
  /** Upstream pre-sanitization rhythm irregularity & ectopy screen */
  irregularRhythmDetected?: boolean;
  rhythmPattern?: 'NORMAL_SINUS' | 'ECTOPY_BIGEMINY' | 'IRREGULAR_AFIB_LIKE' | 'ELECTRODE_NOISE';
  turningPointRatio?: number;
  bigeminyScore?: number;
  ecgHighFreqNoiseFlag?: boolean;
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
