/**
 * Diagnostics-local reference data: glossary entries for biomarkers not covered by
 * data/glossary.ts, typical resting reference ranges, plain-language (Intuitive lens)
 * labels, and which rows read 0 when their sensor stream is absent.
 *
 * Kept inside the diagnostics module so it never conflicts with the shared glossary.
 */

export interface LocalMetricDefinition {
  id: string;
  name: string;
  module: string;
  b: string;
  i: string;
  a: string;
  eq: string;
  category: string;
}

const def = (
  id: string,
  name: string,
  category: string,
  b: string,
  i: string,
  a: string,
  eq: string
): LocalMetricDefinition => ({ id, name, module: 'System Diagnostics', category, b, i, a, eq });

export const LOCAL_GLOSSARY: LocalMetricDefinition[] = [
  def(
    'artifact',
    'RR Artifact Ratio',
    'Signal Integrity',
    'How many beats had to be corrected because of movement, a loose strap, or an extra (ectopic) beat.',
    'Each RR interval is compared to its local median; outliers beyond an adaptive threshold are flagged and interpolated before HRV is computed.',
    'Below 5% is clean. Above 5% HRV metrics become unreliable, especially RMSSD and nonlinear indices.',
    'artifact% = flagged_RR / total_RR × 100'
  ),
  def(
    'readiness',
    'ANS Readiness Score',
    'Signal Integrity',
    'A 0–100 summary of how recovered and ready your nervous system looks right now.',
    'Combines short-term fractal scaling (DFA α₁), vagal tone (ln RMSSD) and artifact load into a single composite index.',
    'Higher is better. Treat it as a trend against your own baseline, not an absolute grade.',
    'R = f(α₁, ln RMSSD, artifact%)'
  ),
  def(
    'sdsd',
    'SDSD',
    'Time Domain',
    'How much the beat-to-beat changes themselves vary.',
    'Standard deviation of successive RR differences. Mathematically close to RMSSD and mirrors fast vagal modulation.',
    'Tracks RMSSD closely; values roughly 20–80 ms at rest in healthy adults.',
    'SDSD = σ(RRₙ₊₁ − RRₙ)'
  ),
  def(
    'skew',
    'Skewness / Kurtosis',
    'Time Domain',
    'The shape of your beat-interval distribution: lopsided or peaked.',
    'Third and fourth standardized moments of the RR distribution. Skew shows asymmetry between accelerations and decelerations; kurtosis shows heavy tails or spikes.',
    'Skew near 0 and kurtosis near 3 suggest a balanced, Gaussian-like distribution. Large values often mean artifacts or bursts.',
    'skew = E[(x−μ)³]/σ³ · kurt = E[(x−μ)⁴]/σ⁴'
  ),
  def(
    'totpow',
    'Total Power',
    'Spectral',
    'The total amount of rhythmic variation in your heartbeat across all frequencies.',
    'Integral of the Welch power spectral density of the resampled RR series from 0 to 0.40 Hz.',
    'Scales with overall HRV (similar to SDNN²). Very age- and window-dependent.',
    'TP = ∫₀^0.40 PSD(f) df'
  ),
  def(
    'vlf',
    'VLF Power',
    'Spectral',
    'Very slow swings in heart rate over minutes.',
    'Power in 0.003–0.04 Hz, linked to thermoregulation, the renin–angiotensin system and intrinsic cardiac nervous system activity.',
    'Needs 5+ minutes of data to be meaningful. Short windows under-estimate it.',
    'VLF = ∫₀.₀₀₃^0.04 PSD(f) df'
  ),
  def(
    'lf',
    'LF Power',
    'Spectral',
    'The ~10-second wave driven by your blood-pressure reflex.',
    'Power in 0.04–0.15 Hz, dominated by baroreflex (Mayer wave) oscillations. Rises sharply during slow resonance breathing near 6 breaths/min.',
    'Not a pure sympathetic marker. Interpret together with breathing rate.',
    'LF = ∫₀.₀₄^0.15 PSD(f) df'
  ),
  def(
    'hf',
    'HF Power',
    'Spectral',
    'The heart-rate wave that rides on each breath.',
    'Power in 0.15–0.40 Hz, reflecting respiratory sinus arrhythmia mediated by the vagus nerve.',
    'Higher HF at normal breathing rates indicates stronger vagal tone. Drops when breathing slows below 9/min (energy moves into LF).',
    'HF = ∫₀.₁₅^0.40 PSD(f) df'
  ),
  def(
    'lfhf',
    'LF / HF Ratio',
    'Spectral',
    'A rough balance gauge between the slow reflex wave and the breathing wave.',
    'Ratio of LF to HF band power. Historically called "sympathovagal balance", but this interpretation is contested.',
    'Typical resting values 0.5–3. Strongly affected by breathing rate, so read it with respiration in view.',
    'LF/HF = LF ÷ HF'
  ),
  def(
    'd3',
    'Haar Wavelet Bands',
    'Spectral',
    'A time-localized breakdown of fast, medium and slow heart-rhythm energy.',
    'Discrete Haar wavelet decomposition of the resampled RR series. Detail levels D3/D4 approximate HF and LF; approximation A4 captures slow drift.',
    'Useful for non-stationary segments where a Welch PSD smears transitions.',
    'x = A₄ + Σ Dⱼ · E(Dⱼ) = Σ dⱼ,ₖ²'
  ),
  def(
    'sampen',
    'Sample Entropy',
    'Nonlinear',
    'How unpredictable your heartbeat pattern is. Healthy hearts are complex, not random and not rigid.',
    'Negative log of the conditional probability that sequences matching for m points also match for m+1 points, within tolerance r.',
    'Roughly 1.0–2.2 at rest. Very low values mean rigid, repetitive rhythm; very high values may mean noise.',
    'SampEn = −ln(A/B), m = 2, r = 0.2σ'
  ),
  def(
    'det',
    'RQA Determinism',
    'Nonlinear',
    'How often your heart rhythm repeats recognizable patterns.',
    'Recurrence Quantification Analysis: percentage of recurrence points that form diagonal lines in the recurrence plot.',
    'Higher DET means more structured, deterministic dynamics (e.g. during slow paced breathing).',
    'DET = Σ_{l≥lmin} l·P(l) / Σ l·P(l)'
  ),
  def(
    'pas',
    'Heart Rate Fragmentation (PAS)',
    'Nonlinear',
    'How choppy your beat-to-beat changes are, flipping direction too often.',
    'Percentage of RR intervals in alternation segments (direction changes every beat for ≥4 beats). Linked to aging and sinus node dysregulation.',
    'Lower is better. Rising PAS with falling RMSSD can mean apparent "HRV" is actually fragmentation.',
    'PAS = RR_in_alternation_segments / total_RR × 100'
  ),
  def(
    'mse_ci',
    'Multiscale Entropy Complexity Index',
    'Nonlinear',
    'Complexity measured across several time scales at once.',
    'Sample entropy is computed on coarse-grained series at scales 1…N; the area under the entropy-vs-scale curve is the complexity index.',
    'Higher indicates richer multi-scale regulation. Needs long, clean recordings.',
    'CI = Σ_τ SampEn(τ)'
  ),
  def(
    'twa',
    'T-Wave Alternans Index',
    'Electrophysiology',
    'Tiny beat-to-beat changes in the recovery part of the ECG wave.',
    'Odd/even beat difference in T-wave amplitude, estimated from a single chest lead. Clinically measured at microvolt levels under controlled conditions.',
    'Research indicator only. Consumer single-lead straps are not diagnostic.',
    'TWA = |mean(T_odd) − mean(T_even)|'
  ),
  def(
    'pep',
    'Pre-Ejection Period',
    'Electrophysiology',
    'The delay between the electrical heartbeat and the heart actually pushing blood out.',
    'Interval from ECG Q-onset to aortic valve opening, detected as the SCG AO peak. Shortens with sympathetic (beta-adrenergic) drive.',
    'Typical resting 80–140 ms. Requires simultaneous ECG and chest accelerometer.',
    'PEP = t(AO) − t(Q)'
  ),
  def(
    'valve',
    'Valve Closure Crispness',
    'Biomechanics',
    'How sharp the mechanical "click" of your heart valves looks on the chest accelerometer.',
    'Normalized sharpness of the seismocardiogram Z-axis impulse around aortic/mitral valve events.',
    'Experimental. Depends heavily on strap placement and posture.',
    'crispness = peak / FWHM (normalized)'
  ),
  def(
    'posture',
    'Thoracic Tilt Angle',
    'Biomechanics',
    'How upright or reclined your chest is.',
    'Angle between the low-pass filtered accelerometer gravity vector and the vertical axis.',
    'Posture changes HRV, so log it alongside readings for fair comparisons.',
    'θ = acos(g_z / |g|)'
  ),
  def(
    'gait',
    'Gait Harmonic Symmetry',
    'Biomechanics',
    'How evenly your left and right steps match while walking.',
    'Harmonic ratio of the accelerometer stride signal: even vs. odd harmonics of the stride frequency.',
    'Above 90% is symmetric. Only meaningful while walking.',
    'HR = Σ even harmonics / Σ odd harmonics'
  ),
  def(
    'kamath_sanitizer',
    'Kamath Type A / B Beat Reconstruction',
    'Sanitization',
    'Smart beat repair that distinguishes false double-triggers from missed beats.',
    'Type A (false double-trigger) sums adjacent sub-threshold intervals; Type B (missed R-peak) splits ~2× gaps. Runs of ≤4 anomalous beats are cubic-spline interpolated; 5-minute epochs with <80% valid sinus beats are rejected.',
    'Preserves spectral integrity without the oscillatory bias of blind 20% deletion filters.',
    'Type A: RR_k + RR_{k+1} | Type B: RR_k / 2 | Epoch ≥ 80%'
  ),
  def(
    'hrt_tots',
    'Heart Rate Turbulence (TO & TS)',
    'Endogenous Baroreflex',
    'The natural quick speed-up and recovery bounce right after an ectopic beat.',
    'Captured from a pre-sanitized PVC tap before artifact interpolation. Turbulence Onset (TO < 0%) quantifies early post-PVC acceleration; Turbulence Slope (TS > 2.5 ms/RR) quantifies subsequent vagal baroreflex deceleration.',
    'Paired with Deceleration Capacity (DC), HRT is an endogenous baroreflex stress test.',
    'TO = 100·[(RR1+RR2)−(RR−2+RR−1)]/(RR−2+RR−1) | TS = max 5-beat slope'
  ),
  def(
    'pagani_fit',
    'Pagani Parabolic R-Peak Interpolation',
    'Timing Fidelity',
    'Sub-sample curve fitting that sharpens R-peak timing on <250 Hz chest straps.',
    'At 130 Hz (7.7 ms sample spacing), discrete peak picking adds quantization jitter to HF HRV. Fitting a 3-point parabola around each R-peak recovers sub-millisecond timing.',
    'Automatically engaged whenever ECG sampling rate is below 250 Hz.',
    'δ = 0.5·(y_{−1} − y_{+1}) / (y_{−1} − 2y_0 + y_{+1})'
  ),
  def(
    'prv_divergence',
    'Optical PRV vs. ECG HRV Divergence',
    'Sensor Guardrail',
    'Checks whether fingertip pulse-wave timing is diverging from true chest ECG HRV.',
    'Schäfer & Vagedes showed optical Pulse Rate Variability (PRV) inflates HF/RMSSD under stress or motion due to beat-to-beat Pulse Transit Time (PTT) jitter.',
    'When PRV diverges from chest ECG RR, prefer ECG-derived metrics for vagal assessment.',
    'Ratio = RMSSD_PRV / RMSSD_HRV'
  ),
  def(
    'mbd_cpl',
    'Modified B-Distribution (MBD) + 10-Connected CPL',
    'Non-Stationary DSP',
    'Tracks shifting slow and breath rhythms beat by beat without fixed frequency boxes.',
    'Applies the Hilbert analytic transform and lag-independent MBD kernel (β ∈ [0.01, 0.02]) to suppress Wigner-Ville cross-terms, then extracts continuous LF and HF instantaneous frequency ridges via 10-connected component linking while excluding VLF (<0.04 Hz).',
    'Outperforms stationary Welch PSD during rapid breathing or autonomic transients (Dong et al. 2012).',
    'G_β(t) = cosh^(−2β)(t) / ∫ cosh^(−2β)(ζ) dζ'
  ),
  def(
    'tvar_poles',
    'Recursive TV-AR Complex z-Plane Poles',
    'Non-Stationary DSP',
    'Tracks live resonant oscillators inside the complex unit circle on every beat.',
    'Cerutti–Bianchi–Mainardi time-variant autoregressive pole tracking updates pole angles (oscillator frequency) and radii |z| (resonance sharpness / damping loss) recursively.',
    'As |z| approaches 1.0, the autonomic oscillator locks into narrowband resonance.',
    'a(k) = a(k−1) + K(k)[y(k) − ŷ(k)] | f = arg(z)·fs / (2π)'
  ),
  def(
    'berntson_plane',
    'Berntson 2D Bivariate Autonomic Plane',
    'Autonomic Geometry',
    'Separates sympathetic drive and vagal brake onto two independent axes.',
    'Replaces one-dimensional LF/HF ratios with Berntson & Cacioppo’s four modes (Reciprocal Vagal, Reciprocal Sympathetic, Coinhibition, Coactivation) using Kiviniemi’s saturation-free V_index and PEP/pulse-interval drive, plus Tulppo α1 coactivation detection.',
    'High vagal tone and high sympathetic drive can coexist (coactivation) under stress or cold dive.',
    'V_index = RMSSD in 82%–92% max RR window'
  ),
  def(
    'cimva_csd',
    'CIMVA Rolling Baseline & Critical Slowing Down',
    'Criticality',
    'Watches for early-warning sluggishness before an autonomic state shift.',
    'Ahmad & Seely’s Continuous Individualized Multiorgan Variability Analysis tracks 10-minute rolling windows (2-minute step) against your personal baseline for rising lag-1 autocorrelation, variance shifts, flickering, and Weber’s RMSSD 35.5 ms recovery split.',
    'Rising lag-1 AC + variance signals approaching tipping-point dynamics.',
    'CSD = f(AR1_lag1, ΔVar, Skew, RMSSD < 35.5 ms)'
  )
];

/** Typical healthy-adult resting reference ranges (non-diagnostic, short-term recordings). */
export const REFERENCE_RANGES: Record<string, { low: number; high: number }> = {
  sqi: { low: 80, high: 100 },
  artifact_rate: { low: 0, high: 5 },
  readiness: { low: 50, high: 100 },
  rmssd: { low: 20, high: 80 },
  sdnn: { low: 30, high: 100 },
  pnn50: { low: 3, high: 40 },
  sdsd: { low: 20, high: 80 },
  dc: { low: 4.5, high: 12 },
  cv_rr: { low: 2, high: 8 },
  lf_hf: { low: 0.5, high: 3 },
  dfa_a1: { low: 0.75, high: 1.25 },
  dfa_a2: { low: 0.8, high: 1.2 },
  samp_en: { low: 1.0, high: 2.2 },
  qrs_width: { low: 70, high: 110 },
  qtc: { low: 350, high: 450 },
  edr: { low: 10, high: 20 },
  mech_resp: { low: 10, high: 20 },
  pep: { low: 80, high: 140 },
  gait_sym: { low: 90, high: 100 },
  voice_hnr: { low: 15, high: 30 }
};

/** Rows whose value reads exactly 0 when the underlying sensor stream is absent. */
export const ZERO_MEANS_NO_SOURCE = new Set<string>([
  'qrs_width',
  'qtc',
  'carrier_amp',
  'twa',
  'pep',
  'zp_noise',
  'valve_crisp',
  'contractility',
  'mech_resp',
  'sway',
  'gait_sym',
  'voice_hnr',
  'voice_jitter',
  'edr',
  'hvmb_scalar',
  'hvmb_torsion',
  'hvmb_qtc',
  'dna_phi',
  'dna_coupling',
  'wavelet_bands',
  'mse_ci'
]);

/** Plain-language labels and descriptions for the Intuitive lens. */
export const INTUITIVE_COPY: Record<string, { label: string; desc: string }> = {
  sqi: { label: 'Signal quality', desc: 'How clean the sensor contact is' },
  artifact_rate: { label: 'Corrected beats', desc: 'Beats fixed for movement or glitches' },
  readiness: { label: 'Readiness', desc: 'How recovered your system looks' },
  vagal_eff: { label: 'Calming efficiency', desc: 'How well breathing slows your heart' },
  hysteresis: { label: 'Speed-up / slow-down loop', desc: 'Gap between revving and settling' },
  elasticity: { label: 'Bounce-back speed', desc: 'How fast you recover after effort' },
  cognitive_cap: { label: 'Mental reserve', desc: 'Headroom for focus and stress' },
  rmssd: { label: 'Rest-and-digest tone', desc: 'Beat-to-beat calm variation' },
  sdnn: { label: 'Overall variability', desc: 'Total flexibility of your rhythm' },
  pnn50: { label: 'Big beat jumps', desc: 'How often beats differ by 50 ms+' },
  sdsd: { label: 'Change consistency', desc: 'Spread of beat-to-beat changes' },
  hti: { label: 'Rhythm spread shape', desc: 'Width of your beat-interval histogram' },
  dc: { label: 'Braking strength', desc: 'How strongly your heart can slow' },
  ac: { label: 'Accelerator strength', desc: 'How strongly your heart speeds up' },
  cv_rr: { label: 'Relative variability', desc: 'Variability scaled by heart rate' },
  skew_kurt: { label: 'Rhythm balance', desc: 'Lopsidedness of beat intervals' },
  total_power: { label: 'Total rhythm energy', desc: 'All rhythmic variation combined' },
  vlf: { label: 'Very slow waves', desc: 'Minute-scale drifts in heart rate' },
  lf: { label: '10-second wave', desc: 'Blood-pressure reflex rhythm' },
  hf: { label: 'Breathing wave', desc: 'Heart rate rising and falling with breath' },
  lf_hf: { label: 'Slow vs. breath wave', desc: 'Balance of reflex and breathing rhythms' },
  mayer_band: { label: 'Reflex wave peak', desc: 'Where your 10-second wave sits' },
  cpc: { label: 'Heart–breath sync', desc: 'How locked heart and breath are' },
  wavelet_bands: { label: 'Fast / medium / slow energy', desc: 'Rhythm energy by speed' },
  dfa_a1: { label: 'Healthy complexity', desc: '1.0 is the natural sweet spot' },
  dfa_a2: { label: 'Long-range memory', desc: 'Pattern carry-over across minutes' },
  samp_en: { label: 'Unpredictability', desc: 'Complex, not rigid and not random' },
  lyapunov: { label: 'Sensitivity', desc: 'How quickly patterns diverge' },
  rqa_det: { label: 'Repeating patterns', desc: 'How often the rhythm repeats itself' },
  poincare_sd: { label: 'Short vs. long variation', desc: 'Poincaré cloud width and length' },
  porta_guzik: { label: 'Speed-up / slow-down balance', desc: 'Asymmetry of beat changes' },
  frag_pas: { label: 'Choppiness', desc: 'Too-frequent direction flips' },
  mse_ci: { label: 'Multi-scale complexity', desc: 'Richness across time scales' },
  qrs_width: { label: 'Electrical spread time', desc: 'How long the main spike lasts' },
  qtc: { label: 'Recharge time', desc: 'Heart-rate-adjusted reset period' },
  carrier_amp: { label: 'Signal strength', desc: 'Height of the main ECG spike' },
  twa: { label: 'Recovery wave wobble', desc: 'Odd/even beat recovery difference' },
  edr: { label: 'Breathing rate (from heart)', desc: 'Breaths per minute read from ECG' },
  pep: { label: 'Squeeze delay', desc: 'Time from spark to pumping' },
  zp_noise: { label: 'Quiet floor', desc: 'Noise between beats' },
  valve_crisp: { label: 'Valve click sharpness', desc: 'Crispness of the valve snap' },
  contractility: { label: 'Heartbeat thump', desc: 'Chest-wall recoil from each beat' },
  mech_resp: { label: 'Breathing rate (from motion)', desc: 'Breaths per minute from chest movement' },
  posture: { label: 'Body tilt', desc: 'How upright your chest is' },
  sway: { label: 'Body sway', desc: 'Small balance movements' },
  gait_sym: { label: 'Step evenness', desc: 'Left–right step balance' },
  voice_hnr: { label: 'Voice clarity', desc: 'Tone vs. breathiness' },
  voice_jitter: { label: 'Voice steadiness', desc: 'Tiny pitch and loudness wobbles' },
  hvmb_scalar: { label: 'Twist balance', desc: 'Model of opposing heart-muscle twists' },
  hvmb_torsion: { label: 'Apex twist', desc: 'Modelled wringing motion of the heart' },
  hvmb_qtc: { label: 'Recharge time (model)', desc: 'Heart-rate-adjusted, two formulas' },
  syntropy_idx: { label: 'Order score', desc: 'How organized the rhythm looks' },
  syntropy_net: { label: 'Order minus disorder', desc: 'Net organizing tendency' },
  syntropy_mi: { label: 'Predictability', desc: 'How much the past predicts the next beat' },
  dna_phi: { label: 'Golden-ratio lock', desc: 'Rhythm ratios near 1.618' },
  dna_coupling: { label: 'Harmonic coupling', desc: 'Whole-number rhythm relationships' },
  kamath_repairs: { label: 'Beat repairs (A / B)', desc: 'Double-triggers & missed beats fixed' },
  epoch_validity: { label: '5-min window cleanliness', desc: 'Needs at least 80% normal beats' },
  pagani_fit: { label: 'Sub-millisecond peak fit', desc: 'Sharpens beat timing under 250 Hz' },
  prv_div: { label: 'Optical vs. chest agreement', desc: 'Checks if finger pulse exaggerates HRV' },
  hrt_tots: { label: 'Post-PVC bounce (TO / TS)', desc: 'Natural rebound after an ectopic beat' },
  mbd_if: { label: 'Live slow & breath waves', desc: 'Instant frequencies without fixed boxes' },
  tvar_pole: { label: 'Resonance pole lock', desc: 'How sharp your dominant wave is' },
  arx_resp: { label: 'Breath-driven share', desc: 'How much rhythm comes from breathing' },
  berntson_mode: { label: '2D autonomic mode', desc: 'Brake and gas measured separately' },
  fuzzy_pd2: { label: 'Multi-scale richness', desc: '20-scale FuzzyEn and PD2 dimension' },
  hayano_beta: { label: 'Burstiness & 1/f slope', desc: 'Sudden spikes and fractal scaling' },
  cimva_csd: { label: 'Tipping-point watch', desc: 'Early signs of recovery slowdown' }
};

/** Frontier-lens description overrides that connect classical rows to the frontier models. */
export const FRONTIER_COPY: Record<string, string> = {
  rmssd: 'Vagal carrier depth feeding the converging-wave (syntropic) estimate',
  dfa_a1: 'Fractal 1/f scaling: proxy for critical-state self-organization',
  samp_en: 'Information production rate; inverse feeds net negentropy',
  cpc: 'Cardio-respiratory phase lock: coherent field-coupling proxy',
  lf: 'Baroreflex resonance energy at the ~0.1 Hz coherence carrier',
  hf: 'Respiratory-gated vagal modulation of the cardiac field',
  rqa_det: 'Deterministic recurrence, read as attractor stability',
  porta_guzik: 'Time-irreversibility: arrow-of-time asymmetry in the rhythm'
};
