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
    'How recovered your nervous system looks right now, against people your age. The middle person reads 73.',
    'ln RMSSD as a z-score against the age norm, passed through a normal curve. Held while beats are irregular.',
    '60 and up is recovered, 35 to 60 is the middle of the range, below 35 is low for your age. Your own trend says the most.',
    'R = 100 × Φ(0.6 + 0.75 × z(ln RMSSD, age))'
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
    'ECG Haar Wavelet Bands',
    'Electrophysiology',
    'A time-localized breakdown of fast, mid-band and slow electrical energy in the raw ECG signal.',
    'Discrete Haar wavelet decomposition of the last 4 s of 130 Hz chest ECG. Detail levels D3 (8-16 Hz) and D4 (4-8 Hz) carry most of the QRS; approximation A4 (0-4 Hz) carries the P and T waves and slow drift.',
    'Computed from the raw ECG, not from RR intervals. Each value is that band as a share of the whole ECG energy; the rest sits above 16 Hz.',
    'x_ECG = A4 + sum Dj · share(Dj) = sum d_{j,k}^2 / sum x^2'
  ),
  def(
    'voice_jitter',
    'Vocal Jitter & Shimmer',
    'Biomechanics & Audio',
    'Cycle-to-cycle pitch (jitter) and loudness (shimmer) steadiness of your voice.',
    'Jitter measures micro-variations in vocal fold fundamental period (F0); shimmer measures cycle-to-cycle amplitude perturbations during sustained phonation or humming.',
    'Distinct from ECG R-wave carrier jitter. Low vocal jitter (<1%) and shimmer (<3%) reflect steady laryngeal control during humming.',
    'Jitter% = (1/(N-1)) sum |T_i - T_{i+1}| / mean(T) * 100'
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
    'Step Cadence',
    'Biomechanics',
    'How many steps you take in a minute.',
    'Strongest peak between 1.2 and 3.5 Hz in the size of the chest acceleration, over the last 4 s.',
    'An easy walk is about 100-120, a run 150-180. Blank while you are still.',
    'spm = 60 * argmax PSD(|a|)'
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
  ),
  def(
    'ddfa',
    'Dynamical DFA alpha(t) & HRVT1/HRVT2',
    'Non-Stationary Criticality',
    'Tracks your fractal heart-rhythm scaling live across changing effort and recovery.',
    'Dynamical Detrended Fluctuation Analysis evaluates sliding short-scale DFA-1 windows. Values >= 0.75 reflect aerobic regulation below VT1; 0.50-0.75 marks the VT1-VT2 transition; < 0.50 indicates anaerobic/uncorrelated strain (PMC13778182, PMC10875128).',
    'Sustained alpha(t) < 0.75 flags overexertion/PEM pacing risk in autonomic fatigue.',
    'alpha_tilde(t) = d[log F(n)] / d[log n] over sliding 60-beat windows'
  ),
  def(
    'disten',
    'Distribution Entropy (DistEn)',
    'Nonlinear Complexity',
    'Measures how richly distributed your rhythm patterns are without arbitrary cutoffs.',
    'Computes Shannon entropy of the empirical pairwise Chebyshev distance histogram normalized by [minD, maxD]. Unlike SampEn/FuzzyEn (which measure randomness), DistEn isolates systemic cardiovascular complexity and is invariant to affine scaling (PMC9954876).',
    'Higher DistEn (closer to 1.0) indicates richer multi-state cardiovascular organization.',
    'DistEn = -sum p_b log2(p_b) / log2(B)'
  ),
  def(
    'hdecay',
    'Multiscale Entropy Rate (h) Decay',
    'Nonlinear Complexity',
    'Measures how predictability persists or collapses as beat intervals are averaged across scales.',
    'Quantile-symbolized conditional entropy rate h(tau) across coarse-grained scales tau = 1..5 with Miller-Madow correction. Strictly invariant to linear normalization (r > 0.98) and sensitive to cognitive-stress autonomic shifts (arXiv:2603.04074v1).',
    'Steeper negative slopes indicate faster loss of dynamical complexity across scales.',
    'h(tau) = [H(S_t, S_{t+1}) - H(S_t)] / log2(Q)'
  ),
  def(
    'oinfo',
    'Gaussian O-Information (Omega)',
    'Network Physiology',
    'Reveals whether heart, breath, and blood-pressure waves are acting redundantly or synergistically.',
    'Signed multivariate information metric Omega = TC - DTC over RR, Respiration, and Vascular (PTT or Mayer) channels. Positive Omega signals fault-tolerant redundancy (increased by slow paced breathing); negative Omega signals emergent synergy (PMC10803408).',
    'Use together with PID components to dissect multi-organ coordination.',
    'Omega = 0.5 * ln(det R_XYZ / (det R_XY det R_XZ det R_YZ))'
  ),
  def(
    'pidsyn',
    'Partial Information Decomposition (PID)',
    'Network Physiology',
    'Splits heart-rhythm predictability into breath-only, vascular-only, shared, and synergistic parts.',
    'Barrett Minimum Mutual Information (MMI) Gaussian PID decomposes I(RR; Resp, Vasc) into Redundancy, Synergy, Unique Resp, and Unique Vascular contributions (PMC12511034, PMC7512533).',
    'Slow paced breathing elevates redundancy; autonomic stress alters baroreflex unique share.',
    'I(X; Y, Z) = Red + Unq_Y + Unq_Z + Syn'
  ),
  def(
    'iqrrmssd',
    'Dynamic HRV Dispersion (IQRRMSSD)',
    'Rhythm Stability',
    'Tracks how much your short-term vagal variability swings from window to window.',
    'Interquartile range (Q75 - Q25) of overlapping 20-beat window RMSSD values. Sensitive to low-burden (~1%) premature/ectopic beat clusters that get diluted in global RMSSD (arXiv:2610.35843v2).',
    'Sudden spikes in IQRRMSSD warn of intermittent ectopic bursts.',
    'IQRRMSSD = Q75(RMSSD_win) - Q25(RMSSD_win)'
  ),
  def(
    'cgrasp',
    'C-GRASP Clinical Guardrails',
    'Signal Integrity',
    'Automatically checks for slow-breathing spectral distortion, short windows, and posture shifts.',
    'Applies Clinically-Grounded Reasoning guardrails: prioritizes individualized personal Delta-Z shifts over population norms, flags RSA-in-LF contamination below 9 bpm, warns on optical PRV posture divergence, and enforces the single-ECG perceived-stress exclusion bound (arXiv:2601.10342v1, arXiv:2602.03886v4).',
    'Keep Reliability high before interpreting secondary ratios like LF/HF.',
    'DeltaZ = (ln RMSSD - ln RMSSD_base) / 0.28'
  ),
  def(
    'sqi',
    'Signal Quality Index (SQI)',
    'Signal Integrity',
    'How clean and reliable the live heartbeat sensor contact is right now.',
    'Composite 0-100% contact and artifact integrity score derived from physiological RR plausibility, noise floor, and packet continuity.',
    'Target >= 80% before reading HRV or nonlinear metrics. Below 55% or > 20% beat artifacts triggers the epoch SQI gate.',
    'SQI = 100 * (1 - artifact_load - noise_penalty)'
  ),
  def(
    'vagal_eff',
    'Vagal Efficiency (CV-RMSSD)',
    'Signal Integrity',
    'Beat-to-beat calming variation scaled by your current heart rate.',
    'Normalizes RMSSD by mean RR interval (100 * RMSSD / Mean RR) to reduce mathematical heart-rate dependence when comparing across resting heart rates.',
    'Higher CV-RMSSD indicates stronger parasympathetic braking relative to baseline cycle length.',
    'CV-RMSSD = 100 * RMSSD / Mean_RR (%)'
  ),
  def(
    'edr',
    'Derived Respiration Rate (EDR)',
    'Electrophysiology',
    'Estimated breaths per minute inferred from heartbeat timing and ECG spike height.',
    'Combines respiratory sinus arrhythmia (RSA) modulation and R-wave amplitude shifts driven by thoracic impedance changes during inhalation and exhalation.',
    'Model estimate from ECG/RR; compare against 3-axis accelerometer Mechanical Breath Rate when Polar H10 ACC is active.',
    'EDR = f_peak(RSA_envelope & R_amp) * 60 bpm'
  ),
  def(
    'contractility',
    'Myocardial Impulse (SCG)',
    'Biomechanics',
    'How strongly each heartbeat mechanically taps the chest wall.',
    'Root-mean-square chest-wall acceleration energy (mG) in the seismocardiographic band captured by the sternum-mounted 3-axis accelerometer.',
    'Sensitive to posture, strap snugness, and body motion. Sit still for repeatable readings.',
    'SCG_imp = RMS(bandpass(ACC_z)) [mG]'
  ),
  def(
    'hvmb_scalar',
    'HVMB Scalar Cancellation',
    'Frontier Biophysics',
    'How much of a heartbeat disappears when your average heartbeat is laid upside down on it.',
    'Two equal waves in opposite phase leave nothing. Each ECG beat meets the averaged beat turned over, over 100 ms to either side of the R peak, as counter-wound currents do in the Torrent-Guasp and Oschman picture of the heart.',
    'About 95% at rest with good contact. Movement, noise, deep breaths and extra beats lower it.',
    'SCI = 100 * (1 - rms(beat - average) / rms(average)), median over 20 s'
  ),
  def(
    'hvmb_torsion',
    'HVMB Apical Twist Torsion',
    'Frontier Biophysics',
    'Exploratory model of systolic wringing motion between heart base and apex.',
    'Forward biomechanical proxy scaling ventricular twist angle from live cardiac cycle timing and mechanical impulse.',
    'Exploratory proxy only; direct torsion measurement requires speckle-tracking echocardiography or tagged MRI.',
    'theta_apex = f(RR, SCG_impulse, coil_ratio) [deg]'
  ),
  def(
    'syntropy_idx',
    'Syntropy Index',
    'Frontier Biophysics',
    'Exploratory score balancing healthy rhythm order against chaotic dispersion.',
    'Composite index inspired by Fantappie syntropy combining fractal 1/f scaling, sample entropy, and Porta/Guzik time-irreversibility.',
    'Exploratory model; check underlying empirical DFA alpha1, SampEn, and surrogate tests directly.',
    'S = f(alpha1, 1 - SampEn_norm, time_asymmetry)'
  ),
  def(
    'dna_phi',
    'Heart-DNA Phi Cascade Lock',
    'Frontier Biophysics',
    'Exploratory check for golden-ratio (1.618) spacing between rhythm peaks.',
    'Measures spectral energy alignment at golden-ratio multiples (f0 * phi, f0 * phi^2) relative to a chance-ratio control baseline.',
    'Exploratory hypothesis; check empirical peak frequency and surrogate significance before drawing conclusions.',
    'phi_lock = SNR(f0 * phi^k) vs control ratios'
  ),
  def(
    'dna_coupling',
    'Spectral Coupling Index',
    'Frontier Biophysics',
    'Exploratory gauge of integer and golden-ratio harmonic organization in the HRV spectrum.',
    'Combines Fourier integer harmonic lock (2f, 3f), golden-ratio cascade lock, and cepstral peak quefrency.',
    'Exploratory index; rises naturally during periodic slow breathing as narrowband harmonics sharpen.',
    'CCI = f(integer_lock, phi_lock, cepstral_quefrency)'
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
  voice_hnr: { low: 15, high: 30 },
  ddfa: { low: 0.75, high: 1.15 },
  disten: { low: 0.65, high: 0.98 }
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
  'cadence',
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
  vagal_eff: { label: 'Rate-scaled calm tone', desc: 'Beat-to-beat calm variation scaled by heart rate (CV-RMSSD %)' },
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
  wavelet_bands: { label: 'ECG fast / mid / slow energy', desc: 'How the energy of your ECG splits into fast, middle and slow parts' },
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
  pep: { label: 'Squeeze delay', desc: 'Time from spark to blood leaving' },
  zp_noise: { label: 'Quiet floor', desc: 'Noise between beats' },
  valve_crisp: { label: 'Valve click sharpness', desc: 'Crispness of the valve snap' },
  contractility: { label: 'Heartbeat thump', desc: 'Chest-wall recoil from each beat' },
  mech_resp: { label: 'Breathing rate (from motion)', desc: 'Breaths per minute from chest movement' },
  posture: { label: 'Body tilt', desc: 'How upright your chest is' },
  sway: { label: 'Body sway', desc: 'Small balance movements' },
  cadence: { label: 'Steps a minute', desc: 'Your walking or running pace' },
  voice_hnr: { label: 'Voice clarity', desc: 'Tone vs. breathiness' },
  voice_jitter: { label: 'Voice steadiness', desc: 'Tiny pitch and loudness wobbles' },
  hvmb_scalar: { label: 'Beats cancel', desc: 'How much of a beat your average beat wipes out' },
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
  cimva_csd: { label: 'Tipping-point watch', desc: 'Early signs of recovery slowdown' },
  ddfa: { label: 'Live effort scaling', desc: 'Tracks aerobic vs strain zone live' },
  disten: { label: 'System richness', desc: 'How varied your rhythm patterns are' },
  hdecay: { label: 'Scale persistence', desc: 'How complexity holds across timescales' },
  oinfo: { label: 'Network harmony', desc: 'Shared vs combined organ coordination' },
  pidsyn: { label: 'Combined organ synergy', desc: 'Extra coordination beyond single channels' },
  iqrrmssd: { label: 'Variability swings', desc: 'Flags hidden irregular beat bursts' },
  cgrasp: { label: 'Personal baseline shift', desc: 'Compares today against your own normal' }
};

/** Frontier-lens description overrides that connect classical rows to the frontier models. */
export const FRONTIER_COPY: Record<string, string> = {
  sqi: 'Carrier fidelity gate: clean electromagnetic/RR contact is required before reading frontier models',
  artifact_rate: 'Fraction of raw beats reconstructed before fractal and attractor invariants are evaluated',
  readiness: 'Vagal reserve against the norm for your age',
  rmssd: 'Vagal carrier depth feeding the converging-wave (syntropic) estimate',
  sdnn: 'Total phase-space span available to autonomic self-organization',
  dc: 'PRSA vagal braking impulse driving asymmetric time-irreversibility',
  ac: 'PRSA sympathetic acceleration drive counterbalancing vagal braking',
  total_power: 'Integrated rhythmic energy across all coupled neurocardiac bands',
  lf: 'Baroreflex resonance energy at the ~0.10 Hz coherence carrier',
  hf: 'Respiratory-gated vagal modulation of the cardiac field',
  mayer_band: 'Primary ~0.10 Hz vascular standing-wave carrier peak and purity',
  cpc: 'Cardio-respiratory phase lock: coherent field-coupling proxy',
  dfa_a1: 'Fractal 1/f scaling: proxy for critical-state self-organization',
  dfa_a2: 'Long-range temporal correlation memory across multi-minute scales',
  samp_en: 'Information production rate; inverse feeds net negentropy',
  rqa_det: 'Deterministic recurrence, read as attractor stability',
  porta_guzik: 'Time-irreversibility: arrow-of-time asymmetry in the rhythm',
  mse_ci: 'Multi-scale complexity integral across coarse-grained regulatory horizons',
  carrier_amp: 'Primary 130 Hz ventricular dipole carrier amplitude at the sternum',
  pep: 'Electromechanical phase delay between electrical spark and aortic recoil',
  tvar_pole: 'Complex z-plane resonance pole tracking damping loss toward narrowband lock',
  oinfo: 'Signed multivariate synergy vs. redundancy across heart, breath, and vascular waves',
  pidsyn: 'Partial information split separating shared redundancy from emergent synergy'
};

/**
 * Scientific base provenance per diagnostics row when running on real connected hardware.
 * Note: resolveMetricProvenance() strictly downgrades 'MEASURED' to 'MODEL' whenever
 * the ODE simulator is active, so simulated streams are never labeled Polar H10 MEASURED.
 */
export const METRIC_BASE_PROVENANCE: Record<string, 'MEASURED' | 'MODEL' | 'EXPLORATORY'> = {
  // Signal Integrity & Readiness
  sqi: 'MEASURED',
  artifact_rate: 'MEASURED',
  readiness: 'MODEL',
  vagal_eff: 'MEASURED',
  hysteresis: 'MODEL',
  elasticity: 'MODEL',
  cognitive_cap: 'MODEL',

  // Time-Domain & Geometric HRV
  rmssd: 'MEASURED',
  sdnn: 'MEASURED',
  pnn50: 'MEASURED',
  sdsd: 'MEASURED',
  hti: 'MEASURED',
  dc: 'MEASURED',
  ac: 'MEASURED',
  cv_rr: 'MEASURED',
  skew_kurt: 'MEASURED',

  // Spectral Band Power & Cardiopulmonary Lock
  total_power: 'MEASURED',
  vlf: 'MEASURED',
  lf: 'MEASURED',
  hf: 'MEASURED',
  lf_hf: 'MEASURED',
  mayer_band: 'MEASURED',
  cpc: 'MODEL',
  wavelet_bands: 'MEASURED',

  // Nonlinear Dynamics, Fractals & Entropy
  dfa_a1: 'MEASURED',
  dfa_a2: 'MEASURED',
  samp_en: 'MEASURED',
  lyapunov: 'MODEL',
  rqa_det: 'MEASURED',
  poincare_sd: 'MEASURED',
  porta_guzik: 'MEASURED',
  frag_pas: 'MEASURED',
  mse_ci: 'MEASURED',

  // Single-Lead Electrophysiology (Research Indices)
  qrs_width: 'MODEL',
  qtc: 'MODEL',
  carrier_amp: 'MEASURED',
  twa: 'MODEL',
  edr: 'MODEL',
  pep: 'MODEL',
  zp_noise: 'MEASURED',

  // Seismocardiography, Biomechanics & Voice
  valve_crisp: 'MODEL',
  contractility: 'MEASURED',
  mech_resp: 'MEASURED',
  posture: 'MEASURED',
  sway: 'MEASURED',
  cadence: 'MEASURED',
  voice_hnr: 'MEASURED',
  voice_jitter: 'MEASURED',

  // Frontier Biophysics Models
  hvmb_scalar: 'MEASURED',
  hvmb_torsion: 'EXPLORATORY',
  hvmb_qtc: 'MODEL',
  syntropy_idx: 'EXPLORATORY',
  syntropy_net: 'EXPLORATORY',
  syntropy_mi: 'MODEL',
  dna_phi: 'EXPLORATORY',
  dna_coupling: 'EXPLORATORY',

  // Signal Sanitization, Timing & Endogenous HRT
  kamath_repairs: 'MEASURED',
  epoch_validity: 'MEASURED',
  pagani_fit: 'MEASURED',
  prv_div: 'MEASURED',
  hrt_tots: 'MEASURED',

  // Non-Stationary Ridges, 2D Autonomic & Criticality
  mbd_if: 'MODEL',
  tvar_pole: 'MODEL',
  arx_resp: 'MODEL',
  berntson_mode: 'MODEL',
  fuzzy_pd2: 'MODEL',
  hayano_beta: 'MODEL',
  cimva_csd: 'MODEL',
  ddfa: 'MODEL',
  disten: 'MEASURED',
  hdecay: 'MODEL',
  oinfo: 'MODEL',
  pidsyn: 'MODEL',
  iqrrmssd: 'MEASURED',
  cgrasp: 'MODEL'
};
