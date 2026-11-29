
import { Database, Sprout, Microscope, Atom, Calculator, Search, Cpu, Brain, Activity, MessageSquare, Network, Wind, Mic2, ArrowRightLeft, ShieldCheck, Unplug, Layers, Radio, Scale, Hash, Compass, Orbit, Music, Zap, Globe, FlaskConical, Waves, Disc, Triangle, Gauge, TrendingUp, Move, Battery, Fuel, Infinity, HeartPulse, Camera, Droplet, AlertTriangle, RotateCw, Fingerprint, Grid, Radar, Key, Sigma } from 'lucide-react';

export const definitions = [
  // 1. TIME DOMAIN (The Foundation)
  {
    category: "Time Domain (The Foundation)",
    icon: Activity,
    metrics: [
      {
        id: "sdnn",
        name: "SDNN",
        module: "Vagal Dynamics",
        b: "The Global Vitality Score. A measure of total power in the system.",
        i: "Standard deviation of all NN intervals. Reflects combined Sympathetic and Parasympathetic activity.",
        a: "Low SDNN (<50ms) correlates with burnout. High SDNN (>100ms) indicates resilience.",
        eq: "σ(NN)"
      },
      {
        id: "rmssd",
        name: "RMSSD",
        module: "Vagal Dynamics",
        b: "The Vagal Tone. The primary metric for Parasympathetic (Rest/Digest) activation.",
        i: "Root Mean Square of Successive Differences. Filters out slow sympathetic arousal, isolating rapid vagal modulation.",
        a: "Target > 40ms. Higher values indicate strong vagal braking and recovery capacity.",
        eq: "√(Σ(ΔNN)²/N)"
      },
      {
        id: "pnn50",
        name: "pNN50",
        module: "Vagal Dynamics",
        b: "The Jump Count. How often does your heart rate jump significantly?",
        i: "Percentage of adjacent intervals differing by >50ms.",
        a: "A sensitive marker for vagal activity. High pNN50 means your heart is dancing, not marching.",
        eq: "(NN50 / Total_NN) * 100"
      },
      {
        id: "cv",
        name: "Coeff. of Variation (CV)",
        module: "Vagal Dynamics",
        b: "Normalized Variability. How bouncy is your rhythm relative to your speed?",
        i: "SDNN divided by Mean RR. Corrects for heart rate differences.",
        a: "Allows comparison between athletes with different resting heart rates.",
        eq: "SDNN / Mean_RR"
      },
      {
        id: "mean_hr",
        name: "Mean Heart Rate",
        module: "Pulse Rate",
        b: "The Idle Speed. How fast the engine runs at rest.",
        i: "Average Beats Per Minute.",
        a: "Lower is generally better (efficient stroke volume), but extreme lows (<40) can indicate blockages.",
        eq: "60 / Mean_RR(s)"
      }
    ]
  },

  // 2. FREQUENCY DOMAIN (The Spectrum)
  {
    category: "Frequency Domain (The Spectrum)",
    icon: Radio,
    metrics: [
      {
        id: "lf_hf",
        name: "LF/HF Ratio",
        module: "Spectral Coherence",
        b: "Sympathovagal Balance. The seesaw between stress and relaxation.",
        i: "Ratio of Low Frequency (Baroreflex) to High Frequency (Vagus) power.",
        a: "High (>2.0) = Sympathetic Dominance (Stress). Low (<1.0) = Parasympathetic Dominance (Recovery).",
        eq: "LF / HF"
      },
      {
        id: "hf_power",
        name: "HF Power",
        module: "Spectral Coherence",
        b: "The Vagal Channel. Pure electrical power of the relaxation response.",
        i: "Power in the 0.15–0.40 Hz band. Driven by respiration.",
        a: "Drop in HF is the first sign of mental load or stress.",
        eq: "∫ PSD(f) df [0.15, 0.4]"
      },
      {
        id: "lf_power",
        name: "LF Power",
        module: "Spectral Coherence",
        b: "The Baroreflex Channel. Blood pressure regulation loop.",
        i: "Power in the 0.04–0.15 Hz band. Mixed Sympathetic/Vagal origin.",
        a: "Spikes during resonance breathing (0.1Hz).",
        eq: "∫ PSD(f) df [0.04, 0.15]"
      },
      {
        id: "vlf_power",
        name: "VLF Power",
        module: "Spectral Coherence",
        b: "The Deep Rhythm. Hormonal and thermoregulatory cycles.",
        i: "Power in the 0.003–0.04 Hz band. Slower than breath.",
        a: "Associated with inflammation and renin-angiotensin system.",
        eq: "∫ PSD(f) df [0.003, 0.04]"
      },
      {
        id: "coherence",
        name: "Coherence Score",
        module: "Spectral Coherence",
        b: "The Laser Beam. How focused is your physiological energy?",
        i: "Percentage of total power concentrated in the dominant peak.",
        a: "Coherence > 50% indicates synchronization of Breath, Heart, and Brain.",
        eq: "Peak_Power / Total_Power"
      },
      {
        id: "main_peak",
        name: "Dominant Frequency",
        module: "Spectral Coherence",
        b: "The Driver. The primary rhythm running your system.",
        i: "Frequency with the highest amplitude in the PSD.",
        a: "Target 0.1Hz (Mayer Wave) for resonance.",
        eq: "argmax(PSD)"
      }
    ]
  },

  // 3. NON-LINEAR DYNAMICS (The Chaos)
  {
    category: "Non-Linear Dynamics (Complexity)",
    icon: Hash,
    metrics: [
      {
        id: "sd1",
        name: "SD1 (Width)",
        module: "The Geometry Lens",
        b: "The Breath Width. Instantaneous beat-to-beat variability.",
        i: "Standard deviation perpendicular to the identity line in Poincaré plot.",
        a: "Pure measure of Vagal Tone independent of slow trends.",
        eq: "Var(RR_{n+1} - RR_n)"
      },
      {
        id: "sd2",
        name: "SD2 (Length)",
        module: "The Geometry Lens",
        b: "The Trend Length. Long-term variability.",
        i: "Standard deviation along the identity line in Poincaré plot.",
        a: "Reflects Sympathetic activation and slow regulatory mechanisms.",
        eq: "Var(RR_{n+1} + RR_n)"
      },
      {
        id: "samp_en",
        name: "Sample Entropy",
        module: "Entropy Engine",
        b: "System Unpredictability. Is your heart a robot or a cloud?",
        i: "Probability that similar patterns in the data remain similar.",
        a: "Low entropy = Rigid/Sick. High entropy = Adaptable/Healthy.",
        eq: "-ln(A/B)"
      },
      {
        id: "alpha1",
        name: "DFA Alpha-1",
        module: "Fractal Readiness",
        b: "Fractal Roughness. The texture of your heart rhythm.",
        i: "Short-term fractal scaling exponent (Detrended Fluctuation Analysis).",
        a: "1.0 = Pink Noise (Optimal/Flow). 0.5 = White Noise (Random). 1.5 = Rigid.",
        eq: "Slope( log(F(n)) )"
      },
      {
        id: "alpha2",
        name: "DFA Alpha-2",
        module: "Horizon of Memory",
        b: "Long-Term Memory. Correlations over hundreds of beats.",
        i: "Long-term fractal scaling exponent.",
        a: "Indicates deep systemic stability.",
        eq: "Slope( log(F(n)) ) [Large N]"
      },
      {
        id: "lyapunov",
        name: "Lyapunov Exponent",
        module: "Entropy Engine",
        b: "Chaos Divergence. How fast does the system become unpredictable?",
        i: "Rate of separation of infinitesimally close trajectories.",
        a: "Positive values indicate chaos (Life). Zero/Negative indicate periodic (Death).",
        eq: "lim(t→∞) ln(d(t)/d0) / t"
      }
    ]
  },

  // 4. GEOMETRIC & ASYMMETRY
  {
    category: "Geometric & Asymmetry",
    icon: Scale,
    metrics: [
      {
        id: "stress_index",
        name: "Baevsky Stress Index",
        module: "Baevsky Prism",
        b: "The Needle. A geometric measure of histogram rigidity.",
        i: "Height of the mode divided by the width of the distribution.",
        a: "SI > 150 indicates high sympathetic stress load.",
        eq: "AMo / (2 * Mo * MxDM)"
      },
      {
        id: "hti",
        name: "HRV Triangular Index",
        module: "Resilience Pyramid",
        b: "The Pyramid Base. Total variance estimate.",
        i: "Total number of intervals divided by the height of the histogram.",
        a: "Geometric equivalent of SDNN. Highly robust to artifacts.",
        eq: "N / Density_max"
      },
      {
        id: "porta",
        name: "Porta's Index",
        module: "Asymmetry Compass",
        b: "The Tilt. Are you speeding up or slowing down?",
        i: "Percentage of heartbeats that are decelerations (longer than previous).",
        a: "High Porta = Vagal Dominance (Restorative Bias).",
        eq: "% Negative ΔRR"
      },
      {
        id: "irreversibility",
        name: "Time Irreversibility",
        module: "Asymmetry Compass",
        b: "The Arrow of Time. Physiological systems are non-reversible.",
        i: "Asymmetry between acceleration and deceleration slopes cubed.",
        a: "Loss of irreversibility is a marker of pathology/aging.",
        eq: "E[ (x_{n+1} - x_n)^3 ]"
      }
    ]
  },

  // 5. STATISTICAL TOPOLOGY
  {
    category: "Statistical Topology",
    icon: Sigma,
    metrics: [
        {
            id: "skewness",
            name: "Skewness",
            module: "Skewness Topology",
            b: "The Lean. Is your rhythm biased towards long or short beats?",
            i: "Third standardized moment of the distribution.",
            a: "Positive skew indicates occasional long recovery beats.",
            eq: "E[(x-μ)³] / σ³"
        },
        {
            id: "kurtosis",
            name: "Kurtosis",
            module: "Skewness Topology",
            b: "The Spike. How heavy are the tails?",
            i: "Fourth standardized moment. Measure of outliers.",
            a: "High kurtosis (Leptokurtic) means prone to 'Black Swan' events.",
            eq: "E[(x-μ)⁴] / σ⁴"
        }
    ]
  },

  // 6. INTERNAL COHERENCE (CEPSTRUM)
  {
    category: "Internal Coherence (Cepstrum)",
    icon: Layers,
    metrics: [
      {
        id: "gamnitude",
        name: "Gamnitude",
        module: "Internal Coherence",
        b: "The Echo Strength. How strongly does the rhythm repeat?",
        i: "Amplitude of the peak in the Cepstral domain.",
        a: "High Gamnitude > 0.12 indicates a self-sustaining standing wave (Resonance).",
        eq: "IFFT( log|FFT| )"
      },
      {
        id: "quefrency",
        name: "Peak Quefrency",
        module: "Internal Coherence",
        b: "The Loop Time. Periodicity of the dominant echo.",
        i: "X-axis value of the Cepstral peak, measured in seconds.",
        a: "Represents the fundamental period of the resonant cycle.",
        eq: "Time Lag (s)"
      }
    ]
  },

  // 7. HARMONIC RECURSION
  {
    category: "Harmonic Recursion",
    icon: Infinity,
    metrics: [
      {
        id: "phi_ratio",
        name: "Phi Ratio",
        module: "Harmonic Recursion",
        b: "The Golden Mean. Are your harmonics nesting perfectly?",
        i: "Ratio between the fundamental frequency and the first harmonic.",
        a: "Target: 1.618 (Φ). Indicates non-destructive wave collapse (Implosion).",
        eq: "f1 / f0"
      },
      {
        id: "implosion",
        name: "Implosion Index",
        module: "Harmonic Recursion",
        b: "Negentropy Score. Is your system gathering or scattering energy?",
        i: "Composite score of harmonic alignment to the Golden Ratio.",
        a: "High index suggests emotional coherence (Love/Gratitude).",
        eq: "1 - |Ratio - Φ|"
      },
      {
        id: "depth",
        name: "Recursion Depth",
        module: "Harmonic Recursion",
        b: "The Fractal Cascade. How many layers down does the order go?",
        i: "Number of consecutive harmonic peaks aligning to Phi.",
        a: "Higher depth = greater energy density and focus.",
        eq: "Count(Φ_n)"
      }
    ]
  },

  // 8. MAYER WAVE RESONANCE
  {
    category: "Mayer Wave Resonance",
    icon: Radio,
    metrics: [
        {
            id: "mayer_power",
            name: "Mayer Power",
            module: "Mayer Wave Analysis",
            b: "Baroreflex Strength. Power of the blood pressure loop.",
            i: "Spectral power in the 0.07-0.13Hz band.",
            a: "Measures the strength of the 10-second rhythm.",
            eq: "P(0.1Hz)"
        },
        {
            id: "mayer_purity",
            name: "Resonance Purity",
            module: "Mayer Wave Analysis",
            b: "Signal Clarity. How much of your LF power is pure Mayer wave?",
            i: "Ratio of Mayer Power to Total LF Power.",
            a: ">80% indicates a clean, resonant lock.",
            eq: "Mayer / LF"
        }
    ]
  },

  // 9. WAVELET STRATA
  {
      category: "Wavelet Chrono-Strata",
      icon: Layers,
      metrics: [
          {
              id: "strata_surface",
              name: "Surface Stratum (EMG)",
              module: "Chrono-Strata",
              b: "Muscle buzz. Fast electrical noise from tense chest muscles.",
              i: "Haar DWT energy share of levels centred ≥ 20 Hz (D1–D2 at 130 Hz, ~16–65 Hz).",
              a: "High share indicates pectoral EMG or electrode noise; relax the chest.",
              eq: "Σ|d1|² + Σ|d2|²"
          },
          {
              id: "strata_qrs",
              name: "QRS Core Stratum",
              module: "Chrono-Strata",
              b: "The beat spike. Electrical power of the QRS complex.",
              i: "Energy share of levels centred 7–20 Hz (D3 at 130 Hz, ~8–16 Hz).",
              a: "A dominant, stable share means R-peaks are easy to detect.",
              eq: "Σ|d3|²"
          },
          {
              id: "strata_slow",
              name: "Slow Stratum (Baseline)",
              module: "Chrono-Strata",
              b: "The drift. Breathing and motion sway of the baseline.",
              i: "Energy share of the final approximation below ~2.5 Hz (A5 at 130 Hz, 0–2 Hz). The 2–8 Hz QRS–T slope layer (D4–D5) is shown separately.",
              a: "Very high share points to baseline wander from motion or a loose strap.",
              eq: "Σ|a5|²"
          }
      ]
  },

  // 10. SOMATIC KINEMATICS
  {
    category: "Somatic Kinematics (Motion)",
    icon: Move,
    metrics: [
      {
        id: "micro_tremor",
        name: "Micro-Tremor",
        module: "Kinematics Integration",
        b: "The Noise Floor. How still can you be?",
        i: "High-frequency variance in Z-axis acceleration (>10Hz).",
        a: "Detects muscular fasciculation and tension holding.",
        eq: "σ(Acc_Z)"
      },
      {
        id: "posture_angle",
        name: "Posture Z-Tilt",
        module: "Kinematics Integration",
        b: "The Antenna Angle. Is your spine vertical?",
        i: "Inclination of the Z-axis vector relative to gravity.",
        a: "Slumping compresses the diaphragm, reducing vagal tone.",
        eq: "acos(g_z)"
      },
      {
        id: "mech_resp",
        name: "Mech. Resp Rate",
        module: "The Thoracic Tide",
        b: "The Chest Tide. Breathing rate derived from movement.",
        i: "Frequency of the X-axis acceleration wave (Chest tilt).",
        a: "Should match the electrical respiratory rate (RSA).",
        eq: "FFT(Acc_X)"
      },
      {
        id: "sway_freq",
        name: "Sway Frequency",
        module: "The Kundalini Pendulum",
        b: "The Spinal Wave. Lateral oscillation of the column.",
        i: "Dominant frequency of Y-axis acceleration.",
        a: "Target 0.1Hz to align spine with breath.",
        eq: "FFT(Acc_Y)"
      },
      {
          id: "vert_osc",
          name: "Vertical Oscillation",
          module: "Kinematics Integration",
          b: "The Bounce. Up/down movement efficiency.",
          i: "Double integration of Y-axis acceleration.",
          a: "High oscillation in walking = Wasted energy.",
          eq: "∬ Acc_Y dt"
      },
      {
          id: "harmonic_ratio",
          name: "Gait Harmonic Ratio",
          module: "Kinematics Integration",
          b: "Stride Smoothness. How rhythmic is your walk?",
          i: "Ratio of even to odd harmonics in stride frequency.",
          a: "Higher ratio = Smoother, more symmetrical gait.",
          eq: "Σ Even / Σ Odd"
      }
    ]
  },

  // 11. ZERO-POINT VACUUM
  {
    category: "Zero-Point Vacuum",
    icon: FlaskConical,
    metrics: [
        {
            id: "vacuum_score",
            name: "Vacuum Score",
            module: "Zero-Point Stability",
            b: "The Stillness. Depth of silence between beats.",
            i: "Composite of electrical silence and mechanical stillness.",
            a: "100% represents absolute zero-point lock.",
            eq: "1 - (Noise + Refraction)"
        },
        {
            id: "refraction",
            name: "Refraction Index",
            module: "Zero-Point Stability",
            b: "Signal Scattering. Noise floor during diastole.",
            i: "Standard deviation of voltage during the TP segment.",
            a: "High refraction prevents phase locking.",
            eq: "σ(V_diastole)"
        },
        {
            id: "noise_level",
            name: "Noise Floor (µV)",
            module: "Zero-Point Stability",
            b: "Static. Background electrical interference.",
            i: "Baseline RMS noise in microvolts.",
            a: "> 20µV indicates poor grounding or muscle tension.",
            eq: "RMS(Noise)"
        }
    ]
  },

  // 12. CARRIER WAVE INTEGRITY
  {
    category: "Carrier Wave Integrity",
    icon: Waves,
    metrics: [
        {
            id: "integrity",
            name: "Integrity Score",
            module: "Carrier Wave Integrity",
            b: "Signal Health. Stability of the QRS morphology.",
            i: "Cross-correlation consistency of successive heartbeats.",
            a: "Low integrity means loose sensor or arrhythmia.",
            eq: "Corr(QRS_n, QRS_{n-1})"
        },
        {
            id: "jitter",
            name: "Amplitude Jitter",
            module: "Carrier Wave Integrity",
            b: "Voltage Fluctuation. Beat-to-beat amplitude change.",
            i: "Variance of R-peak voltages.",
            a: "High jitter can indicate respiration (good) or noise (bad).",
            eq: "Var(R_amp)"
        },
        {
            id: "amplitude",
            name: "Peak Amplitude",
            module: "Carrier Wave Integrity",
            b: "Signal Strength. Voltage of the R-Wave.",
            i: "Max voltage of the QRS complex.",
            a: "Low voltage (<0.5mV) suggests poor contact or impedance.",
            eq: "Max(V)"
        }
    ]
  },

  // 13. VASCULAR TRANSIT
  {
    category: "Vascular Transit",
    icon: Droplet,
    metrics: [
        {
            id: "pat",
            name: "Pulse Arrival Time (PAT)",
            module: "Vascular Transit",
            b: "The Echo Lag. Time from heart spark to finger pulse.",
            i: "Time difference between ECG R-Peak and PPG Foot.",
            a: "< 140ms = Stiff/Stress. > 200ms = Elastic/Relaxed.",
            eq: "t(PPG) - t(ECG)"
        },
        {
            id: "stiffness",
            name: "Arterial Stiffness",
            module: "Vascular Transit",
            b: "Pipe Rigidity. Velocity of the pulse wave.",
            i: "Derived from PAT (inverse relationship).",
            a: "Soft arteries absorb shock. Stiff arteries stress the heart.",
            eq: "1 / PAT"
        },
        {
            id: "bp_est",
            name: "Estimated BP",
            module: "Vascular Transit",
            b: "Cuffless Pressure. Hydraulic load estimation.",
            i: "Derived from PTT using Moens-Korteweg model.",
            a: "Watch the trend, not just the absolute number.",
            eq: "ln(1/PAT)"
        }
    ]
  },

  // 14. METABOLIC RECOVERY
  {
    category: "Metabolic Recovery",
    icon: RotateCw,
    metrics: [
        {
            id: "hysteresis",
            name: "Hysteresis Area",
            module: "Metabolic Hysteresis",
            b: "Recovery Debt. Energy lost to heat during stress cycle.",
            i: "Area inside the HR vs HRV loop.",
            a: "Large loops = slow recovery. Tight loops = high elasticity.",
            eq: "∮ HR d(HRV)"
        },
        {
            id: "elasticity",
            name: "Recovery Elasticity",
            module: "Metabolic Hysteresis",
            b: "The Bounce Back. Speed of return to baseline.",
            i: "Slope of the recovery curve after exertion.",
            a: "Steep slope = elite fitness.",
            eq: "d(HRV)/dt"
        },
        {
            id: "lissajous",
            name: "Lissajous Lock",
            module: "Phase-Lock Lissajous",
            b: "Phase Sync. Circularity of Breath vs Heart.",
            i: "Phase consistency score (0-100%).",
            a: "A circle indicates perfect 90-degree phase offset.",
            eq: "Circularity(Breath, Heart)"
        }
    ]
  },

  // 15. ELECTRICAL STABILITY
  {
    category: "Electrical Stability",
    icon: AlertTriangle,
    metrics: [
        {
            id: "twa_volts",
            name: "T-Wave Alternans",
            module: "T-Wave Alternans",
            b: "The Warning Flicker. Alternating recharge strength.",
            i: "Beat-to-beat variation in T-Wave amplitude.",
            a: "> 10µV indicates high risk of instability.",
            eq: "|T_even - T_odd|"
        },
        {
            id: "qtc",
            name: "QTc Interval",
            module: "Repolarization Timer",
            b: "Recharge Timer. Time to reset the heart.",
            i: "QT interval corrected for heart rate (Bazett).",
            a: "> 450ms is dangerous (Long QT).",
            eq: "QT / √RR"
        },
        {
            id: "qrs",
            name: "QRS Duration",
            module: "Repolarization Timer",
            b: "Spark Width. Speed of ventricular firing.",
            i: "Width of the QRS complex in milliseconds.",
            a: "> 120ms indicates conduction block.",
            eq: "J - Q"
        },
        {
            id: "beat_parity",
            name: "Beat Parity",
            module: "T-Wave Alternans",
            b: "Rhythm Oscillation. Is the heart toggling states?",
            i: "Detection of AB-AB patterning in amplitude.",
            a: "Persistent parity indicates electrical bifurcation.",
            eq: "Pattern(A,B)"
        }
    ]
  },

  // 16. THE BLACK MAGIC (Deep Physics)
  {
    category: "The Black Magic (Deep Physics)",
    icon: ShieldCheck,
    metrics: [
        {
            id: "dc",
            name: "Deceleration Capacity",
            module: "Deceleration Capacity (PRSA)",
            b: "The Vagal Brake. Power to slow the heart.",
            i: "Phase-Rectified Signal Averaging (PRSA) of decelerations.",
            a: "The most robust predictor of mortality. Higher is better.",
            eq: "PRSA(Decel)"
        },
        {
            id: "ac",
            name: "Acceleration Capacity",
            module: "Deceleration Capacity (PRSA)",
            b: "The Gas Pedal. Power to speed the heart.",
            i: "PRSA of accelerations.",
            a: "Should be balanced with DC.",
            eq: "PRSA(Accel)"
        },
        {
            id: "cpc",
            name: "CPC Coherence",
            module: "Cardiopulmonary Coupling",
            b: "Sleep Depth. Coupling of heart and breath amplitude.",
            i: "Coherence between RSA and EDR signals.",
            a: "High CPC indicates deep, restorative trance/sleep.",
            eq: "Coh(RSA, EDR)"
        },
        {
            id: "capacitance",
            name: "Neuro-Capacitance",
            module: "Neuro-Capacitance",
            b: "Brain Battery. Cognitive reserve.",
            i: "Inverse of mental load (Vagal suppression).",
            a: "Low capacitance means you need a break.",
            eq: "1 - Load"
        },
        {
            id: "turb_onset",
            name: "Turbulence Onset",
            module: "Deceleration Capacity (PRSA)",
            b: "The Recoil. Initial acceleration after ectopic beat.",
            i: "Slope of heart rate increase following a VPC.",
            a: "Healthy hearts snap back quickly (High Slope).",
            eq: "Slope(Post-VPC)"
        }
    ]
  },

  // 17. CAUSALITY & TOPOLOGY
  {
      category: "Causality & Topology",
      icon: Network,
      metrics: [
          {
              id: "transfer_entropy",
              name: "Transfer Entropy",
              module: "Causality & Driver",
              b: "The Driver. Who leads: Breath or Heart?",
              i: "Information flow between time series.",
              a: "Detects 'Top-Down' control during resonance.",
              eq: "TE(X->Y)"
          },
          {
              id: "correntropy",
              name: "Correntropy",
              module: "Causality & Driver",
              b: "Non-Linear Similarity. Matching shapes, not just values.",
              i: "Kernel-based similarity measure.",
              a: "Detects hidden synchronization.",
              eq: "E[κ(X-Y)]"
          },
          {
              id: "visibility",
              name: "Visibility Density",
              module: "Network Topology",
              b: "Graph Connectivity. How connected is the timeline?",
              i: "Density of edges in Visibility Graph.",
              a: "Higher density = Scale-free fractal structure.",
              eq: "Edges / Nodes²"
          },
          {
              id: "rich_club",
              name: "Rich Club Coeff.",
              module: "Network Topology",
              b: "The Elite. Do high-energy beats connect to each other?",
              i: "Connectivity between high-degree nodes.",
              a: "Rich club structure prevents system collapse.",
              eq: "ϕ(k)"
          }
      ]
  },

  // 18. BIO-ENERGETICS
  {
    category: "Bio-Energetics (Chakras)",
    icon: Zap,
    metrics: [
      {
        id: "alignment",
        name: "Alignment Score",
        module: "Chakra Alignment",
        b: "Spectral Balance. Are all centers active?",
        i: "Variance of power distribution across harmonic bands.",
        a: "Target > 80% for full system activation.",
        eq: "1 - Var(Bands)"
      },
      {
        id: "root_power",
        name: "Root Power (VLF)",
        module: "Chakra Alignment",
        b: "Grounding. Connection to survival/earth.",
        i: "Power in the 0.003-0.04 Hz band.",
        a: "Foundation of the system.",
        eq: "P(VLF)"
      },
      {
        id: "heart_power",
        name: "Heart Power (Res)",
        module: "Chakra Alignment",
        b: "Compassion. Connection to self/others.",
        i: "Power in the 0.10-0.15 Hz band.",
        a: "Center of the resonant system.",
        eq: "P(LF)"
      },
      {
        id: "crown_power",
        name: "Crown Power (VHF)",
        module: "Chakra Alignment",
        b: "Transcendence. Connection to source.",
        i: "Power in the > 0.40 Hz band (Harmonic).",
        a: "High frequency harmonics indicate meditatve state.",
        eq: "P(VHF)"
      }
    ]
  },
  
  // 19. PLANETARY RESONANCE
  {
    category: "Planetary Resonance",
    icon: Globe,
    metrics: [
      {
        id: "schumann_lock",
        name: "Schumann Lock",
        module: "Planetary Tuner",
        b: "Earth Sync. Alignment with 7.83Hz grid.",
        i: "Harmonic relationship to the Schumann Resonance.",
        a: "Being 'in tune' with the planet's cavity resonance.",
        eq: "f_heart % 7.83"
      },
      {
        id: "harmonic_n",
        name: "Grid Harmonic",
        module: "Planetary Tuner",
        b: "Octave Multiplier. Which rung of the ladder?",
        i: "Integer multiple of the fundamental (7.83Hz).",
        a: "Higher harmonics = Higher energy states.",
        eq: "f / 7.83"
      },
      {
          id: "deviation",
          name: "Frequency Deviation",
          module: "Planetary Tuner",
          b: "Drift. Distance from perfect grid alignment.",
          i: "Hz difference between heart harmonic and earth harmonic.",
          a: "Zero deviation = Phase Lock.",
          eq: "|f - f_target|"
      }
    ]
  },

  // 20. BIO-MUSICALITY
  {
    category: "Bio-Musicality",
    icon: Music,
    metrics: [
      {
        id: "cents",
        name: "Cents Deviation",
        module: "Bio-Harmonics",
        b: "Micro-Tuning. The error from perfection.",
        i: "Logarithmic pitch difference from Just Intonation.",
        a: "< 10 cents is perceptually 'In Tune'.",
        eq: "1200 * log2(f2/f1)"
      },
      {
        id: "ratio",
        name: "Harmonic Ratio",
        module: "Bio-Harmonics",
        b: "The Interval. The musical distance between beats.",
        i: "Frequency ratio of adjacent intervals.",
        a: "3:2 (Fifth) and 5:4 (Major Third) are target states.",
        eq: "RR_n / RR_{n+1}"
      },
      {
        id: "consonance",
        name: "Consonance Score",
        module: "Bio-Harmonics",
        b: "Harmony. Is the chord pleasing?",
        i: "Composite score based on ratio simplicity.",
        a: "High consonance = Stable, peaceful state.",
        eq: "f(Ratio)"
      },
      {
        id: "accuracy",
        name: "Tuning Accuracy",
        module: "Bio-Harmonics",
        b: "Pitch Precision. How close to the note?",
        i: "Inverse of cents deviation.",
        a: "100% = Perfect Pitch.",
        eq: "1/|Cents|"
      }
    ]
  },

  // 21. LORENZ ATTRACTOR
  {
      category: "Strange Attractor",
      icon: Orbit,
      metrics: [
          {
              id: "dimension",
              name: "Fractal Dimension (D2)",
              module: "Strange Attractor",
              b: "Complexity. How much space does the chaos fill?",
              i: "Correlation dimension of the phase space attractor.",
              a: "Higher dimension = More adaptable system.",
              eq: "lim(r→0) log C(r)/log r"
          },
          {
              id: "density",
              name: "Core Density",
              module: "Strange Attractor",
              b: "Stability. How tight is the knot?",
              i: "Concentration of trajectories near the centroid.",
              a: "High density = Return to equilibrium.",
              eq: "N_core / Volume"
          }
      ]
  },

  // 22. SEISMIC SPECTROGRAM
  {
      category: "Seismic Spectrogram",
      icon: Activity,
      metrics: [
          {
              id: "valve_crispness",
              name: "Valve Crispness",
              module: "Seismic Spectrogram",
              b: "The Snap. Sharpness of heart valve closure.",
              i: "High-frequency energy in Z-axis acceleration (S1/S2).",
              a: "Crisp snap = Efficient mechanical action.",
              eq: "HF(Acc_Z)"
          },
          {
              id: "murmur",
              name: "Murmur Index",
              module: "Seismic Spectrogram",
              b: "Turbulence. Leakage or noise in flow.",
              i: "Mid-frequency noise between beats.",
              a: "Low murmur = Laminar flow.",
              eq: "Noise(Diastole)"
          }
      ]
  },

  // 23. SYMBOLIC DYNAMICS
  {
      category: "Symbolic Dynamics",
      icon: MessageSquare,
      metrics: [
          {
              id: "lzc",
              name: "Lempel-Ziv Complexity",
              module: "Symbolic Dynamics",
              b: "Compressibility. How much info is in the signal?",
              i: "Kolmogorov complexity of binary sequence.",
              a: "Harder to compress = Healthier complexity.",
              eq: "LZ(S)"
          },
          {
              id: "zeroV",
              name: "0V Pattern",
              module: "Symbolic Dynamics",
              b: "Monotonicity. Rigid acceleration/deceleration.",
              i: "Percentage of 3-beat patterns with no direction change.",
              a: "High 0V = Sympathetic overdrive.",
              eq: "% (1,1,1) or (0,0,0)"
          },
          {
              id: "twoV",
              name: "2V Pattern",
              module: "Symbolic Dynamics",
              b: "Alternation. Up-Down-Up.",
              i: "Percentage of 3-beat patterns with 2 direction changes.",
              a: "High 2V = Vagal influence.",
              eq: "% (0,1,0) or (1,0,1)"
          },
          {
              id: "forbidden",
              name: "Forbidden Words",
              module: "Symbolic Dynamics",
              b: "Glitches. Patterns that shouldn't exist.",
              i: "Occurrence of statistically rare ordinal patterns.",
              a: "Presence indicates arrhythmia or noise.",
              eq: "Count(Rare)"
          }
      ]
  },

  // 24. BREATH MECHANICS
  {
      category: "Breath Mechanics",
      icon: Wind,
      metrics: [
          {
              id: "rsa_amp",
              name: "RSA Amplitude",
              module: "Breath Mechanics",
              b: "Breath Depth. How much HR changes per breath.",
              i: "Peak-to-Trough difference in heart rate during a breath cycle.",
              a: "Higher amplitude = Better vagal flexibility.",
              eq: "Max(HR) - Min(HR)"
          },
          {
              id: "rsa_gain",
              name: "RSA Gain",
              module: "Breath Mechanics",
              b: "Efficiency. HR change per unit of chest movement.",
              i: "Ratio of RSA Amplitude to Mechanical Amplitude.",
              a: "High gain means sensitive vagus nerve.",
              eq: "RSA / Mech_Amp"
          },
          {
              id: "rsa_lag",
              name: "RSA Phase Lag",
              module: "Breath Mechanics",
              b: "Reaction Time. Delay between breath and heart response.",
              i: "Phase angle between respiration and HRV signals.",
              a: "0 degree lag is perfect coherence.",
              eq: "Φ(Resp) - Φ(HRV)"
          },
          {
              id: "vel_ratio",
              name: "Velocity Ratio",
              module: "Breath Mechanics",
              b: "I:E Power. Balance of Inhale vs Exhale force.",
              i: "Ratio of airflow velocity during phases.",
              a: "Balanced ratio = Smooth breathing.",
              eq: "V_in / V_out"
          }
      ]
  },

  // 25. PSYCHO-ACOUSTICS
  {
      category: "Psycho-Acoustics",
      icon: Mic2,
      metrics: [
          {
              id: "formant",
              name: "Formant Tuning",
              module: "Psycho-Acoustics",
              b: "Resonance Chamber. Tuning the vocal tract.",
              i: "Alignment of vocal formants with heart harmonics.",
              a: "Humming at the right pitch boosts Nitric Oxide.",
              eq: "F_voice ≈ F_heart"
          },
          {
              id: "jitter_voice",
              name: "Voice Jitter",
              module: "Psycho-Acoustics",
              b: "Pitch Stability. Tremor in the voice.",
              i: "Cycle-to-cycle variation in fundamental frequency.",
              a: "Low jitter = Calm nervous system.",
              eq: "Var(F0)"
          },
          {
              id: "shimmer",
              name: "Voice Shimmer",
              module: "Psycho-Acoustics",
              b: "Volume Stability. Tremor in loudness.",
              i: "Cycle-to-cycle variation in amplitude.",
              a: "Steady volume requires breath control.",
              eq: "Var(Amp)"
          },
          {
              id: "hnr",
              name: "HNR (Harmonics/Noise)",
              module: "Psycho-Acoustics",
              b: "Signal Purity. Clear tone vs breathy noise.",
              i: "Ratio of harmonic energy to noise energy.",
              a: "High HNR = Resonant, clear humming.",
              eq: "H / N (dB)"
          }
      ]
  },

  // 26. DEEP LEARNING FEATURES
  {
      category: "Deep Learning Features",
      icon: Cpu,
      metrics: [
          {
              id: "zcr",
              name: "Zero Crossing Rate",
              module: "DL Features",
              b: "Flicker. How fast signal crosses baseline.",
              i: "Rate of sign changes in the signal.",
              a: "High ZCR in ACC = Vibration/Tremor.",
              eq: "Count(SignChange) / T"
          },
          {
              id: "jerk",
              name: "Jerk Metric",
              module: "DL Features",
              b: "Smoothness. Rate of change of acceleration.",
              i: "Third derivative of position.",
              a: "Low jerk = Fluid motion.",
              eq: "d(Acc)/dt"
          },
          {
              id: "kurtosis_ecg",
              name: "ECG Kurtosis",
              module: "DL Features",
              b: "Spikiness. Peakedness of the electrical wave.",
              i: "Fourth moment of the ECG distribution.",
              a: "Detects artifacts vs clean beats.",
              eq: "Kurt(ECG)"
          }
      ]
  },

  // 27. TELEMETRY
  {
      category: "System Telemetry",
      icon: Battery,
      metrics: [
          {
              id: "rssi",
              name: "RSSI",
              module: "System Telemetry",
              b: "Signal Strength. Bluetooth connection quality.",
              i: "Received Signal Strength Indicator in dBm.",
              a: "Keep > -80dBm for reliable data.",
              eq: "dBm"
          },
          {
              id: "battery",
              name: "Battery Level",
              module: "System Telemetry",
              b: "Power. Sensor charge.",
              i: "Percentage of battery remaining.",
              a: "Artifacts increase below 20%.",
              eq: "%"
          }
      ]
  },

  // 28. NON-STATIONARY DSP, BIVARIATE AUTONOMIC & CRITICALITY PHYSIOLOGY
  {
      category: "Non-Stationary, Bivariate & Criticality Physics",
      icon: Waves,
      metrics: [
          {
              id: "tracey_antiinflammatory",
              name: "Cholinergic Anti-Inflammatory Reflex (Tracey)",
              module: "Vagal Dynamics",
              b: "The Vagus Immune Brake. How vagal tone calms systemic inflammation.",
              i: "Efferent vagus nerve acetylcholine binds macrophage α7 nicotinic acetylcholine receptors (α7nAChR), suppressing pro-inflammatory cytokines TNF-α, IL-1β, IL-6, and HMGB1.",
              a: "Sustained resting vagal tone (RMSSD / V_index) provides a physiological index of cholinergic anti-inflammatory signaling.",
              eq: "ACh → α7nAChR ⊣ (TNF-α, IL-1β, IL-6, HMGB1)"
          },
          {
              id: "thayer_neurovisceral",
              name: "Neurovisceral Integration Network (Thayer)",
              module: "Autonomic Compass",
              b: "Brain-Heart Executive Loop. Prefrontal control over threat reactivity.",
              i: "Links medial prefrontal cortex (mPFC) and anterior cingulate cortex (ACC) inhibitory tone over the amygdala through the nucleus tractus solitarius (NTS) and vagal efferents.",
              a: "Higher tonic HRV reflects flexible top-down cognitive and emotional regulation rather than rigid amygdala-driven vigilance.",
              eq: "mPFC/ACC ⊣ Amygdala → NTS → Vagus → HRV"
          },
          {
              id: "saul_stretch_rsa",
              name: "Mechanical Sinoatrial Stretch RSA (Saul & Bernardi)",
              module: "Breath Studio",
              b: "Non-Neural Stretch Wave. Direct mechanical pull on the pacemaker.",
              i: "Even after cardiac denervation, intrathoracic pressure swings stretch the right atrium and sinoatrial node, generating a small residual RSA component leading lung volume by +90° (derivative of volume).",
              a: "Distinguishes neural vagal RSA from purely mechanical atrial stretch during deep paced breathing.",
              eq: "ΔHR_mech ∝ dV_lung / dt (+90° phase lead)"
          },
          {
              id: "mbd_cpl_glossary",
              name: "Modified B-Distribution (MBD) + 10-Connected CPL",
              module: "Spectral Coherence",
              b: "Adaptive Wave Tracker. Follows drifting LF and HF waves beat by beat.",
              i: "Applies the Hilbert analytic signal and lag-independent MBD smoothing kernel (β ∈ [0.01, 0.02]) to eliminate cross-terms, then links spectral ridges via 10-connected directional component linking while excluding VLF (<0.04 Hz).",
              a: "Tracks non-stationary breathing and Mayer-wave drifts without stationary Welch smearing (Dong et al. 2012).",
              eq: "G_β(t) = cosh^(−2β)(t) / ∫ cosh^(−2β)(ζ) dζ"
          },
          {
              id: "tvar_poles_glossary",
              name: "Recursive TV-AR Complex z-Plane Poles",
              module: "Spectral Coherence",
              b: "Resonance Radar. Watches autonomic oscillators sharpen inside the unit circle.",
              i: "Cerutti–Bianchi–Mainardi time-variant autoregressive pole tracking updates conjugate poles z_i on every beat; angle = frequency, radius |z_i| → 1 = resonance sharpening and damping loss.",
              a: "Radial migration toward |z| = 1 directly visualizes baroreflex resonance lock.",
              eq: "a(k) = a(k−1) + K(k)[y(k) − ŷ(k)]"
          },
          {
              id: "baselli_arx_glossary",
              name: "Baselli ARX Respiratory Partial Spectra",
              module: "Cardiopulmonary Phase Lock",
              b: "Breath vs. Vessel Split. Separates respiratory drive from non-respiratory HRV.",
              i: "Uses bivariate cross-spectral squared coherence K²_tr(f) to split RR power into respiration-coherent S_{t/r}(f) and non-coherent cardiovascular Mayer/vasomotor power S_{t/w_t}(f).",
              a: "Reveals whether LF power is driven by slow breathing or intrinsic 0.10 Hz vasomotor waves.",
              eq: "S_{t/r}(f) = K²_tr(f)·S_tt(f) | S_{t/w_t}(f) = (1 − K²_tr(f))·S_tt(f)"
          },
          {
              id: "berntson_kiviniemi_glossary",
              name: "Berntson 2D Plane & Kiviniemi V_index",
              module: "Autonomic Compass",
              b: "Two-Axis Autonomic Map. Brake and accelerator measured independently.",
              i: "Plots sympathetic drive (PEP/RPI/pulse-interval) orthogonally against saturation-free Kiviniemi V_index (RMSSD inside 82%–92% max RR linear window), distinguishing reciprocal modes, coinhibition, and Tulppo α1 coactivation.",
              a: "Overcomes the acetylcholine saturation plateau that flattens resting RMSSD at very low heart rates.",
              eq: "V_index = RMSSD(RR ∈ [0.82, 0.92]·RR_max)"
          },
          {
              id: "markov_scaling_glossary",
              name: "Schmidt–Morfill Scaling α_i & 3D Markov Δ_i",
              module: "Strange Attractor",
              b: "Information Flow in 3D Phase Space. Creation vs. dissipation per beat.",
              i: "Computes pointwise local Scaling Index α_i in 3D Takens space (RR_i, RR_{i+1}, RR_{i+2}) and 40 ms 3D Markov Net Information Flow Δ_i (positive = information creation, negative = dissipation).",
              a: "Quantifies nonlinear dynamical structure and thermodynamic information exchange beat by beat.",
              eq: "Δ_i = I_out(40ms) − I_in(40ms)"
          },
          {
              id: "fuzzy_pd2_hayano_glossary",
              name: "Multiscale FuzzyEn, Skinner PD2 & Hayano λ_25s",
              module: "Fractal Resilience",
              b: "Deep Complexity & Burstiness Suite.",
              i: "Combines 20-scale Fuzzy Entropy (Area 1–5 short, Area 6–20 long), Pointwise Correlation Dimension (PD2), Hayano Non-Gaussianity index λ_25s (sympathetic burst heavy tails), and 1/f spectral slope β.",
              a: "Elevated λ_25s > 0.65 detects intermittent sympathetic bursts invisible to mean RMSSD.",
              eq: "Area_1–5 = Σ_{τ=1..5} FuzzyEn(τ) | S(f) ∝ 1/f^β"
          },
          {
              id: "cimva_csd_glossary",
              name: "CIMVA & Critical Slowing Down (CSD)",
              module: "Fractal Resilience",
              b: "Early-Warning Tipping Point Watch.",
              i: "Ahmad & Seely's 10-minute rolling window (2-minute step) tracks personal baseline deviations in lag-1 autocorrelation, variance, skewness, flickering, and Weber's RMSSD 35.5 ms post-stress recovery split.",
              a: "Rising AR(1) and variance signal slowing recovery before an autonomic regime shift.",
              eq: "CSD = f(AR1_lag1, ΔVar, Flickering, RMSSD ≷ 35.5 ms)"
          },
          {
              id: "kamath_hrt_glossary",
              name: "Kamath Type A/B Reconstruction & PVC HRT (TO/TS)",
              module: "Telemetry & Diagnostics",
              b: "Physiological Beat Repair & Endogenous Baroreflex Bounce.",
              i: "Repairs Type A double-triggers (sum) and Type B missed beats (split), spline-interpolates ≤4-beat runs, rejects 5-min epochs <80% valid, applies Pagani parabolic R-peak fit (<250 Hz), and taps pre-sanitized PVCs for Heart Rate Turbulence (TO < 0%, TS > 2.5 ms/RR).",
              a: "Preserves endogenous turbulence and eliminates oscillatory bias from naive 20% deletion filters.",
              eq: "TO = 100·[(RR1+RR2)−(RR−2+RR−1)]/(RR−2+RR−1)"
          }
      ]
  }
];