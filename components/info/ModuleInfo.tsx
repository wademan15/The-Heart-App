
import React, { useState, useEffect, useContext } from 'react';
import { GlobalLensContext } from '../shared/lens';
import { getModuleIntuitiveCopy } from '../../data/moduleIntuitiveCopy';
import { getModuleLaymanExplanation } from '../../data/moduleLaymanExplanations';
import { X, BookOpen, Activity, Cpu, Sigma, Zap, Layers, Radio, Brain, Gauge, Infinity, Move, Orbit, Music, Globe, Waves, Database, Heart, Wind, Target, PlayCircle, CheckCircle2, Compass, AlertOctagon, RotateCw, AlertTriangle, Footprints, Mic2, Battery, Scale, Triangle, Atom, Shield, Clock, Fuel, Disc, History, Grid, FlaskConical, ShieldCheck, Radar, MousePointer2, Layout, Power, Minimize2, GripVertical, Info, Search, Maximize2, ScatterChart, Scan, ArrowLeft, Camera, Droplet, Sprout, Eye, Dna, Users, Magnet, HeartPulse } from 'lucide-react';
import { DiagnosticsInfo } from './DiagnosticsInfo';

export type InfoLevel = 'CONCEPT' | 'SYSTEM' | 'PHYSICS' | 'PROTOCOL';

export interface MetricInfoData {
  title: string;
  subtitle: string;
  icon: React.ElementType;
  color: string;
  concept: {
    description: string;
    bullet: string;
  };
  system: {
    description: string;
    mechanism: string;
  };
  physics: {
    description: string;
    equation: string;
    variables: { label: string; value: string }[];
  };
  protocol: {
    target: string;
    description: string;
    tips: string[];
  };
}

interface Props {
  moduleId: string | null;
  onClose: () => void;
  theme?: any;
  mode?: any;
}

// --- THE KNOWLEDGE BASE v2.0 ---
const MODULE_DATA: Record<string, MetricInfoData> = {
  holistic_dashboard: {
    title: "Holistic Biofeedback Console",
    subtitle: "Heart-Breath Wave · Rhythm Spectrum · Nervous System Balance · Recovery Zone",
    icon: HeartPulse,
    color: "#2dd4bf",
    concept: {
      description: "Unified live biofeedback console combining heart-breath wave surfing, real-time rhythm spectrum visualization, nervous system balance, recovery strain tracking, and one-click access to all 10 specialized lab suites.",
      bullet: "Breathe smoothly with the live wave while watching your heart rhythm spectrum gather into a calm, coherent peak."
    },
    system: {
      description: "Drives a 60 fps PLL-locked WaveformFluid canvas and live HRV spectrum synced to BreathSessionBridge and Coherence Memory, backed by the unified Web Worker beat pipeline (Kamath 260-2100 ms sanitizer, pre-sanitization arrhythmia screen, DDFA-2, CGSA, PRSA, Costa HRF, Porges-Bohrer RSA, HDIG BAND, and 2-ch/3-ch coupling).",
      mechanism: "Holistic Multi-System Autonomic Biofeedback & Resonance Pacing"
    },
    physics: {
      description: "Combines 0.1 Hz baroreflex resonance tracking, quadratic DDFA-2 scaling alpha(t), Berntson orthogonal autonomic axes, HDIG point-process drive with slow-breathing LF compensation, short-term PRSA deceleration capacity, and bivariate I(RR; ACC) / 3-channel Gaussian O-Information.",
      equation: "Balance = Mode-Aware f(Vagal, Smoothness, MayerLock, Coh, 1/f) · DDFA-2 alpha(t)",
      variables: [
        { label: "Resonance Lock", value: "0–100% 0.1 Hz rhythm coherence, peak alignment & wave purity" },
        { label: "DDFA-2 alpha(t)", value: "Quadratic-detrended fractal scaling vs HRVT1 (0.75) & HRVT2 (0.50)" },
        { label: "Signal Quality", value: "Pre-sanitization arrhythmia screen, 130 Hz parabolic R-peak fit & slow-breath LF compensation" }
      ]
    },
    protocol: {
      target: "Balance Score >= 70 · Smooth Breathing Wave · Clean Sensor Contact",
      description: "Watch the live heart-breath wave and breathing orb for 2-5 minutes of relaxed breathing around 5.5-6.0 breaths/min, or monitor natural resting recovery without a pacer. Switch between Intuitive and Empirical anytime in the top bar.",
      tips: [
        "Slow breathing (< 9 breaths/min) naturally shifts respiratory waves into the 0.10 Hz zone — the console adapts automatically.",
        "Tap any instrument card at the bottom to open full 130 Hz ECG, 3D Heart, Breath Studio, or Nonlinear Labs."
      ]
    }
  },
  master_vagal_hub: {
    title: "Master Vagal & Autonomic Hub",
    subtitle: "7 Vagal Labs · HDIG BAND · Clinical PRSA · Costa HRF · Fixed 3-Ch O-Info · 5-Min Reflex Battery",
    icon: Compass,
    color: "#06b6d4",
    concept: {
      description: "Consolidates all seven vagal and autonomic dynamics instruments alongside the guided 5-minute Provocative Reflex Battery under a persistent clinical telemetry strip.",
      bullet: "Separates true vagal modulation from sinoatrial fragmentation, sympathetic coactivation, and heart-rate mathematical confounding (Sacha cRMSSD)."
    },
    system: {
      description: "Mounts one active vagal sub-instrument at a time while keeping HDIG point-process BAND, Short-Term PRSA DC/AC clinical alerts, Kamath-gated Costa HRF, Porges-Bohrer RSA, and HR-corrected HRV continuously pinned overhead.",
      mechanism: "Unified Parasympathetic Reserve, Bivariate Autonomic & Reflex Diagnostic Hub"
    },
    physics: {
      description: "Pairs bivariate Berntson-Cacioppo autonomic geometry with Kiviniemi saturation-free V_index, beat-aligned 3-channel Gaussian O-Information/PID, multi-lag Poincare HRVF, and Bellavere S/L sympathetic withdrawal.",
      equation: "DC = (X[0]+X[1]−X[−1]−X[−2])/4 · cRMSSD = 100·RMSSD/meanRR · Omega = 0.5·ln(|R_XYZ|/(|R_XY||R_XZ||R_YZ|))",
      variables: [
        { label: "PRSA DC/AC", value: "Deceleration/Acceleration Capacity (clinical watch: DC <= 7 ms)" },
        { label: "HDIG BAND", value: "Instantaneous point-process Vagal & Sympathetic autonomic drive" },
        { label: "Costa HRF", value: "PIP, IALS, PSS, PAS fragmentation & high-RMSSD paradox detection" }
      ]
    },
    protocol: {
      target: "Reciprocal Vagal Quadrant · PRSA DC > 7 ms · Smooth HRF (No Paradox)",
      description: "Use Vagal Brake for live biofeedback, Berntson & O-Info to inspect multi-channel synergy/redundancy, Poincare & Costa HRF to verify sinoatrial smoothness, and the 5-Min Reflex Battery for standardized autonomic challenges.",
      tips: [
        "Toggle Raw vs HR-Corrected HRV when comparing sessions at different resting heart rates.",
        "Run the 5-Min Reflex Battery (Deep Breath, Valsalva, 30:15, Cold Face, Bellavere S/L) with a live chest strap."
      ]
    }
  },
  resonance_suite: {
    title: "Resonance & Cardiopulmonary Suite",
    subtitle: "0.1 Hz Mayer Wave · Sweeper · MBD/ICI/CGSA Spectral Lab · ARX/CPC/Causality · Breath Studio",
    icon: Activity,
    color: "#14b8a6",
    concept: {
      description: "Combines the 0.1 Hz Mayer Wave Gold-Standard Resonator, Personal Resonance Sweeper, non-stationary Time-Frequency Spectral Lab, Cardiopulmonary Coupling (ARX/CPC/Transfer Entropy), and the full 4-mode Breath Pacer Studio.",
      bullet: "Find, lock, and verify your personal resonance frequency with closed-loop baroreflex diagnostics."
    },
    system: {
      description: "Integrates Welch PSD, Modified B-Distribution (MBD) + 10-Connected CPL ridges, Dong Offline ICI + Auto-TFPF, Yamamoto-Hughson CGSA fractal separation, Baselli ARX respiratory partitioning, and de Boer delay tracking.",
      mechanism: "Closed-Loop Baroreflex Resonance & Cardiorespiratory Decomposition"
    },
    physics: {
      description: "Quantifies how strongly respiration entrains the ~0.1 Hz vascular baroreflex loop while separating true periodic harmonic energy from the 1/f^beta fractal background.",
      equation: "S_{t/r}(f) = K^2_{tr}(f)·S_{tt}(f) · f_Mayer ≈ 0.10 Hz · Q = f_0 / FWHM",
      variables: [
        { label: "ARX Split", value: "Respiration-coherent vs non-respiratory HRV power & de Boer delays" },
        { label: "CGSA", value: "Periodic harmonic % vs scale-free 1/f^beta fractal background" },
        { label: "CPC & TE/PSI", value: "HFC/LFC/eLFC sleep stability + Transfer Entropy & Phase Slope direction" }
      ]
    },
    protocol: {
      target: "Single Sharp ~0.1 Hz Peak · High S_{t/r}(f) Coherence · Smooth Extended Exhale",
      description: "Run the Resonance Sweeper to determine your optimal cadence, train on the Mayer Wave 60 fps surfer, and inspect Cardiopulmonary ARX to confirm true breath-driven entrainment.",
      tips: [
        "Use the Detuning Vernier inside Mayer Wave to dial breathing cadence within +/-5 mHz of your baroreflex peak."
      ]
    }
  },
  clinical_ecg_suite: {
    title: "Clinical 130 Hz ECG & Electrophysiology Suite",
    subtitle: "130 Hz ECG · Pulse Tachogram · T-Wave Alternans · VCG Loop · Carrier Wave · Chrono-Strata 24h",
    icon: HeartPulse,
    color: "#10b981",
    concept: {
      description: "Houses every raw 130 Hz electrocardiogram and repolarization instrument in one cohesive electrophysiology workstation, including 24-hour multi-harmonic chronobiology.",
      bullet: "Requires Polar H10 PMD 130 Hz ECG (or ODE Simulator) for beat morphology, QTVI, TWA, and VCG phase loops."
    },
    system: {
      description: "Streams hardware-clocked 130 Hz ECG packets through Pan-Tompkins detection, median beat template averaging, Berger QTVI, Nearing-Verrier MMA T-Wave Alternans, Baselli 4-Pole loop taxonomy, Daubechies wavelet strata, and 24h Cosinor/CUSUM/Morlet CWT.",
      mechanism: "130 Hz Single-Lead Electrophysiology, Repolarization & Chronobiology"
    },
    physics: {
      description: "Tracks PQRST conduction intervals, beat-to-beat QT lability (QTVI), microvolt odd/even T-wave alternans, single-lead QRS slope-range EDR, and circadian/ultradian autonomic rhythms.",
      equation: "QTVI = log10((QT_v / QT_m^2) / (HR_v / HR_m^2)) · QTc_Frid = QT / RR^(1/3)",
      variables: [
        { label: "QTVI / TWA", value: "Ventricular repolarization lability and microvolt odd-even alternans" },
        { label: "Slope EDR", value: "Single-lead QRS upward/downward slope-range respiratory extraction" },
        { label: "Wavelet PVC", value: "D3/D4/A4 multiresolution energy and ectopic morphology index" }
      ]
    },
    protocol: {
      target: "Clean Good-SQI ECG · QTVI <= -0.5 · TWA Below Noise Floor",
      description: "Moisten Polar H10 electrodes before inspecting Live ECG, Alternans, or VCG Loop; use Chrono-Strata to log real-hardware epochs into your 24-hour Cosinor circadian model.",
      tips: [
        "All morphological intervals automatically gate off on BLE HRM RR-only straps or during >20% motion artifact."
      ]
    }
  },
  nonlinear_suite: {
    title: "Nonlinear Complexity & Phase-Space Suite",
    subtitle: "RCMSE · DDFA · DistEn/h-Decay · CIMVA · Maestri · Takens 3D · RQA · Symbolic · Visibility Graph · Syntropy",
    icon: Layers,
    color: "#8b5cf6",
    concept: {
      description: "Unifies all multiscale complexity, dynamical scaling, phase-space attractor, recurrence, symbolic dynamics, visibility-graph topology, distribution, and syntropy instruments.",
      bullet: "Separates genuine multi-scale physiological complexity from white-noise randomness using surrogate null testing."
    },
    system: {
      description: "Combines Refined Composite MSE (19 shuffled surrogates), DDFA alpha(t), threshold-free DistEn + Multiscale Entropy Rate h(tau), 20-scale RC-FuzzyEn, PD2, Hayano lambda_25s, rolling CIMVA Critical Slowing Down, Maestri non-collinear core, Takens IAAFT + Markov info flow, RQA, Porta 0V/1V/2V + LZC, and Horizontal Visibility Graphs.",
      mechanism: "Surrogate-Validated Multiscale Complexity, Criticality & Attractor Dynamics"
    },
    physics: {
      description: "Healthy autonomic dynamics operate near pink 1/f criticality (beta ~ -1, alpha ~ 1.0) with high DistEn complexity and structured cross-scale persistence above shuffled null ensembles.",
      equation: "DistEn = -sum(p_b log2 p_b)/log2(B) · F(n) ~ n^alpha · Det = sum(l>=l_min l·P(l)) / sum(l·P(l))",
      variables: [
        { label: "DDFA & CIMVA", value: "Live effort threshold scaling & 10-min Critical Slowing Down risk" },
        { label: "DistEn & h(t)", value: "Threshold-free complexity & normalization-invariant entropy rate decay" },
        { label: "0V/1V/2V & VG", value: "Porta symbolic autonomic patterns, LZC & Visibility Graph topology" }
      ]
    },
    protocol: {
      target: "RCMSE Above Surrogates · Complex Adaptive DistEn · Pink Criticality (beta ~ -1)",
      description: "Allow >= 120 clean beats for stable nonlinear estimates; use Resilience for DDFA/DistEn/CIMVA, Takens for 3D phase space, and RQA for recurrence + Porta Symbolic + Visibility Graph metrics.",
      tips: [
        "Always check the C-GRASP Short Window (<120 NN) guardrail before interpreting nonlinear indices."
      ]
    }
  },
  mechanics_somatic_suite: {
    title: "Cardiac Mechanics, Vascular & Somatic Suite",
    subtitle: "SCG Valves · Spark-Thud PEP · Optical PPG/PTT · Biomechanics/Step Guard · Diastolic Zero-Point",
    icon: Radio,
    color: "#f59e0b",
    concept: {
      description: "Brings together mechanical cardiac recoil (SCG), electromechanical pre-ejection delay (PEP), optical fingertip Pulse Transit Time (PPG/PTT), thoracic posture/gait biomechanics with step-frequency artifact guarding, and Diastolic Zero-Point stillness.",
      bullet: "Pairs 130 Hz ECG with 200 Hz 3-axis thoracic accelerometry and optional camera PPG."
    },
    system: {
      description: "Fuses zero-phase SCG filtering, ECG-to-AO fiducial latency, camera Beer-Lambert PPG foot detection, Baselli 1-beat mechanical lag (hst1/Windkessel tau), Schafer-Vagedes PRV/HRV divergence checks, step-cadence harmonic filtering, and isoelectric TP-segment stillness.",
      mechanism: "Electromechanical Coupling, Arterial Hemodynamics & Somatic Kinematics"
    },
    physics: {
      description: "Measures the mechanical cascade from electrical ventricular depolarization (QRS) through aortic valve opening (PEP), arterial pulse propagation (PTT = PAT - PEP), and thoracic recoil stillness.",
      equation: "PTT = PAT − PEP · PWV = L / PTT · LMS_cut = 10·log10(P_raw / P_clean)",
      variables: [
        { label: "SCG & PEP", value: "Aortic/mitral recoil crispness and sympathetic contractility delay" },
        { label: "PTT & SI", value: "Beat-to-beat arterial transit time, stiffness index & PRV guardrail" },
        { label: "Step Guard", value: "Locomotor cadence harmonic rejection & gait harmonic ratio" }
      ]
    },
    protocol: {
      target: "Still Posture · Clean SCG/ECG Lock · Optional Cuff-Calibrated PPG",
      description: "Sit quietly for SCG, PEP, and Zero-Point; enable the optical camera only for fingertip Vascular Transit measurements and rely on chest ECG for HRV during stress or posture changes.",
      tips: [
        "Uncalibrated PPG tracks relative delta-PAT/PTT trends honestly and never fabricates mmHg blood pressure."
      ]
    }
  },
  acoustic_harmonic_suite: {
    title: "Acoustic, Voice & Harmonic Biofeedback Suite",
    subtitle: "Sonic Voice Mirror (Cysarz Sync) · Planetary & Schumann Tuner · Cardiac Musical Harmonics",
    icon: Music,
    color: "#38bdf8",
    concept: {
      description: "Integrates live vocal acoustic analysis (YIN pitch, formants, jitter/shimmer, HNR, and Cysarz vocalization cardiorespiratory sync), planetary/Schumann harmonic drones, and musical temperament cardiac interval sonification.",
      bullet: "Use extended-exhale humming or harmonic soundscapes to stabilize slow cardiorespiratory resonance."
    },
    system: {
      description: "Coordinates Web Audio synthesis through the single AudioArbiter while tracking microphone vocal stability, speech-confound alerts, Schumann harmonic octaves, and 6 musical tuning temperaments paired with CGSA.",
      mechanism: "Vocal-Vagal Resonance, Harmonic Lattice & Biophysical Sonification"
    },
    physics: {
      description: "Explores laryngeal vagal efferent stability during low-frequency humming and maps consecutive inter-beat ratios onto acoustic consonance lattices.",
      equation: "ratio = RR_n / RR_{n-1} · cents = 1200·log2(f / f_target)",
      variables: [
        { label: "Cysarz Sync", value: "Vocalization-driven cardiorespiratory synchronization & speech confound flag" },
        { label: "HNR / Formant", value: "Harmonics-to-noise ratio (dB) and vocal resonance steadiness" },
        { label: "Temperament", value: "Just Intonation, Pythagorean, Meantone, Well-Tempered, 12-TET, 19-EDO" }
      ]
    },
    protocol: {
      target: "Steady Low-Jitter Humming on Exhale · High Musical Consonance",
      description: "Hum gently during extended exhalations in Sonic Mirror or enable harmonic drone feedback in Planetary Tuner and Musical Harmonics for eyes-closed sessions.",
      tips: [
        "Active speaking alters respiratory pacing; observe the Speech Confound badge when assessing resting HRV."
      ]
    }
  },
  contemplative_lab_suite: {
    title: "Eyes-Closed Contemplative & Psychophysics Lab",
    subtitle: "Bentov 7 Hz Standing Wave · Exhale-Gated HEP Interoception · Time-Dilation · Pre-Stimulus IG Oracle",
    icon: Eye,
    color: "#6366f1",
    concept: {
      description: "Houses all four eyes-closed contemplative and experimental psychophysics protocols: Bentov's 7 Hz aortic standing wave, PMC11016802 exhale-gated Schandry/Whitehead cardiac interoception, subjective time-dilation estimation, and Pre-Stimulus anticipatory HRV with the full Inverse Gaussian Oracle.",
      bullet: "Audio-guided protocols with hardware-clocked R-peak precision and strict surrogate/SQI controls."
    },
    system: {
      description: "Combines off-main-thread narrowband 4.5–9.5 Hz ACC FFT, exhale-gated cortical HEP trial scheduling, cardiac-phase psychomotor tagging, and MicroLSTM + Inverse Gaussian point-process beat prediction with 90% confidence intervals and KS time-rescaling fit.",
      mechanism: "Eyes-Closed Thoracic Resonance, Interoceptive HEP & Point-Process Forecasting"
    },
    physics: {
      description: "Tests physiological resonance, exhalation-gated baroreceptor/HEP attentional gain, subjective temporal dilation across cardiac phases, and probabilistic beat-arrival hazard rates.",
      equation: "p(t|mu,lambda) = sqrt(lambda/(2pi t^3))·exp(-lambda(t-mu)^2/(2 mu^2 t))",
      variables: [
        { label: "Exhale-HEP", value: "Strict expiratory window gating for peak cortical HEP gain (PMC11016802)" },
        { label: "IG Oracle", value: "Inverse Gaussian mean mu, shape lambda, 90% CI, hazard rate & KS fit" },
        { label: "Bentov 7 Hz", value: "Narrowband thoracic standing-wave gain ratio & rest-point cadence" }
      ]
    },
    protocol: {
      target: "Quiet Eyes-Closed Environment · Audio Prompts On · Real Hardware for Baselines",
      description: "Select a protocol tab, enable spoken audio cues, and complete structured trials while keeping posture calm and unstrained.",
      tips: [
        "Use Exhale-Gated Focus in Interoception Lab to compare your expiratory vs inspiratory heartbeat detection accuracy."
      ]
    }
  },
  frontier_3d_suite: {
    title: "Frontier 3D Biophysics & Field Suite",
    subtitle: "3D Helical Heart (HVMB) · MCG Magnetic Dipole · Heart-DNA Harmonic Braid · 4-Channel Bio-Info Carrier",
    icon: Atom,
    color: "#d946ef",
    concept: {
      description: "Unifies the four 3D biophysical field and carrier-wave visualizers under one tabbed deck so only one heavy WebGL/3D canvas runs at a time.",
      bullet: "Pairs real-time Polar H10 ECG/SCG/PPG telemetry with Torrent-Guasp helical torsion, MCG dipole models, Phi harmonic cascades, and 4-channel matrix coupling."
    },
    system: {
      description: "Drives live anatomical and spectral-field models from verified heart timing (QTc, QRS, SCG PEP/shear thrust, R-wave amplitude, and surrogate-tested Phi/integer harmonic lock).",
      mechanism: "Dual-Lens 3D Anatomical Torsion, Biomagnetic Modeling & Spectral Coupling"
    },
    physics: {
      description: "Maps empirical cardiac electromechanical parameters onto helical ventricular torsion, near-field dipole flux decay (1/r^3), and spectral SNR ratios tested against surrogate null draws.",
      equation: "B(r) ~ (mu_0 / 4pi) · m / r^3 · Phi = (1 + sqrt(5))/2 ≈ 1.618",
      variables: [
        { label: "HVMB Twist", value: "Systolic apical twist, basal coil ratio & SCG shear/thrust balance" },
        { label: "Phi Surrogate", value: "Golden-ratio vs integer harmonic SNR tested against spectral null draws" },
        { label: "4-Ch Matrix", value: "Synchronized ECG, SCG, PPG & Torsion phase-stability matrix" }
      ]
    },
    protocol: {
      target: "Empirical & Intuitive Dual-Lens Exploration · Clean Hardware Stream",
      description: "Switch between Intuitive and Empirical lenses in the top bar to move from plain-language guidance to measured physiological quantities and frontier biophysical models.",
      tips: [
        "Only the active 3D tab renders WebGL, keeping frame rates smooth even on laptops and mobile devices."
      ]
    }
  },
  dyadic_memory_suite: {
    title: "Dyadic Sync, Space Weather & Personal Memory",
    subtitle: "Adaptive Coherence Memory · Dyadic Two-Heart Sync · Live NOAA Space Weather & Geo-HRV Journal",
    icon: Globe,
    color: "#f43f5e",
    concept: {
      description: "Collects longitudinal personal learning, interpersonal physiological synchronization, and environmental geomagnetic tracking in one place.",
      bullet: "Learns your personal optimal breathing cadence via Empirical-Bayes shrinkage while keeping 100% of records private in local storage."
    },
    system: {
      description: "Stores hardware-gated session archives with circadian bucket z-scores, computes two-heart phase locking (PLV) in Dyadic Sync, and fetches keyless NOAA Space Weather Kp/solar-wind streams for Geo-HRV journaling.",
      mechanism: "Empirical-Bayes Longitudinal Personalization, Dyadic PLV & Geomagnetic Logging"
    },
    physics: {
      description: "Estimates individualized cadence rewards weighted by recency and circadian time-of-day, interpersonal phase-locking value, and Kp-stratified HRV deltas.",
      equation: "PLV = |(1/N) sum exp(i·(phi_A - phi_B))| · z_personal = (x - mu_bucket) / sd_bucket",
      variables: [
        { label: "My Optimal", value: "Empirical-Bayes personal resonance cadence synced to Holistic Console" },
        { label: "Dyadic PLV", value: "Cross-subject cardiac coherence and phase-locking index" },
        { label: "NOAA Kp", value: "Real-time planetary geomagnetic index paired with settled HRV windows" }
      ]
    },
    protocol: {
      target: "Log Real-Hardware Sessions Across Morning/Afternoon/Evening Buckets",
      description: "Record paced sessions in Coherence Memory to personalize your My Optimal button on the Holistic Console; log quiet resting windows in Space Weather to inspect personal geomagnetic correlations.",
      tips: [
        "Simulator data is strictly blocked from persisting into personal baselines or journals."
      ]
    }
  },
  diagnostics_telemetry_suite: {
    title: "System Diagnostics & Hardware Telemetry",
    subtitle: "Polar H10 BLE/PMD Telemetry · Kamath Sanitizer & HRT · Master 204-Field Raw DSP Inspector",
    icon: Cpu,
    color: "#94a3b8",
    concept: {
      description: "Pairs real-time acquisition health (Polar H10 130 Hz ECG / 200 Hz ACC packet rates, Kamath Type A/B/spline sanitization, Heart Rate Turbulence) with the Master Raw DSP Diagnostics inspector.",
      bullet: "Full transparency into every raw metric, C-GRASP guardrail, ICI/Maestri solver, and CSV/JSON export."
    },
    system: {
      description: "Inspects the live worker diagnostics object directly alongside Kamath artifact counts, PRV divergence flags, step-frequency guardrails, LMS noise reduction, and raw ML kinematic features.",
      mechanism: "End-to-End Acquisition Telemetry, Sanitizer Verification & Raw DSP Audit"
    },
    physics: {
      description: "Verifies upstream beat reconstruction (>=80% valid NN threshold), Pagani parabolic R-peak timing below 250 Hz, and pre-sanitized PVC Heart Rate Turbulence (TO < 0%, TS > 2.5 ms/RR).",
      equation: "TO = 100·((RR_1+RR_2)-(RR_{-2}+RR_{-1}))/(RR_{-2}+RR_{-1}) · ValidNN% >= 80%",
      variables: [
        { label: "Kamath SQI", value: "Type A double-trigger, Type B missed-beat & spline repair counters" },
        { label: "HRT TO / TS", value: "Pre-sanitized PVC Turbulence Onset (%) and Slope (ms/RR)" },
        { label: "Raw DSP", value: "Searchable glossary & live readout across all physiological layers" }
      ]
    },
    protocol: {
      target: "Valid NN >= 95% · Steady 130 Hz ECG / 200 Hz ACC Stream",
      description: "Check Hardware Telemetry first if SQI gates engage; use Master Raw DSP to audit exact values, compare Raw vs HR-Corrected HRV, or export session telemetry.",
      tips: [
        "Every single metric calculated by the engine is auditable here or in its parent suite tab."
      ]
    }
  },
  bentov_wave: {
    title: "Bentov Aortic Standing-Wave & LV Vortex Lab",
    subtitle: "6.8–7.5 Hz Zero-Phase ACC Narrowband FFT · 3-Stage Eyes-Closed Protocol · 3D LV Vortex",
    icon: Waves,
    color: "#f59e0b",
    concept: {
      description: "Measures thoracic ballistocardiographic resonance in the 4.5–9.5 Hz band from Polar H10 200 Hz 3-axis accelerometry (or simulator), guiding a safe 3-stage eyes-closed protocol with a live filtered standing-wave oscilloscope and 3D LV vortex + iliac bifurcation model.",
      bullet: "Exhale-pauses are strictly capped at 10–20 seconds with Spacebar early release, spoken cues, harmonic chimes, and smooth binaural auto-lock."
    },
    system: {
      description: "Projects 3-axis acceleration onto the gravity-aligned longitudinal and thoracic recoil axes, applies a zero-phase 2nd-order Butterworth bandpass (3.0–10.5 Hz) with transfer-function gain compensation, and runs a Hann-windowed Goertzel DFT with parabolic peak refinement inside the Web Worker.",
      mechanism: "Zero-Phase Thoracic Ballistocardiography & Coupled Resonator Model"
    },
    physics: {
      description: "Half-wavelength aortic standing wave between aortic valve and iliac bifurcation, plus EMA-smoothed binaural beat lock.",
      equation: "f_aorta ≈ c_pwv / (2 · L_aorta) ≈ 6.8–7.5 Hz · Q = f_0 / FWHM · f_beat = |f_R − f_L|",
      variables: [
        { label: "Gain", value: "Settled Exhale-Pause / Baseline RMS Amplitude Ratio (Target ~3×)" },
        { label: "Rest Pts", value: "Sample-Rate-Invariant Zero-Velocity Turning Points (~14/sec at 7 Hz)" },
        { label: "Q / ΔSch", value: "Resonator Q-Factor & Offset from 7.83 Hz Schumann Fundamental" }
      ]
    },
    protocol: {
      target: "Effortless 10–20s Pause · Calm Shallow Sustain",
      description: "Put on headphones, choose your carrier base (136.1 / 216 / 256 Hz), close your eyes, and press Start Eyes-Closed Protocol. Press Spacebar immediately to release breath early at any sign of air hunger.",
      tips: [
        "Click Lock Binaural to smoothly track your parabolic aortic peak frequency without stair-stepping.",
        "Switch to 3D LV Vortex & Aorta to inspect live amplitude-driven ½λ wall oscillation from valve to iliac fork."
      ]
    }
  },
  time_dilation: {
    title: "Subjective Time-Dilation & ψ-Angle Lab",
    subtitle: "Bentov Ch. 4 Spacetime Axis Rotation · Blind Interval & Analog Sweep Drills",
    icon: Clock,
    color: "#06b6d4",
    concept: {
      description: "Operationalizes Itzhak Bentov's Chapter 4 time-perception geometry with eyes-closed blind interval production tests and an analog second-hand absorption drill paired with live HRV coherence and 7 Hz ACC purity.",
      bullet: "Press Spacebar with eyes closed to mark perceived elapsed intervals with spoken and chime feedback."
    },
    system: {
      description: "Hides elapsed timers during blind intervals, computes the exact subjective-to-objective dilation ratio and spacetime rotation angle ψ, and plots historical trial vectors correlated with physiological stillness.",
      mechanism: "Psychophysical Interval Production & Spacetime Rotation Geometry"
    },
    physics: {
      description: "Bentov's cosine projection relating subjective duration expansion to axis rotation angle ψ.",
      equation: "t_subj / t_obj = 1 / cos(ψ) · ψ = arccos(min(1, t_obj / t_subj))",
      variables: [
        { label: "ψ (°)", value: "Subjective Spacetime Axis Rotation Angle" },
        { label: "Ratio", value: "Perceived Target Duration / Actual Objective Seconds" },
        { label: "Coh / 7Hz", value: "Mean HRV Coherence & 7 Hz Purity During Trial" }
      ]
    },
    protocol: {
      target: "Eyes-Closed Blind Calibration · Spacebar Tap",
      description: "Choose 15s, 30s, or 60s, start the trial, close your eyes without counting rigidly, and press Spacebar when the target span feels complete.",
      tips: [
        "Compare your ψ-angle during agitated states versus deep resonant coherence.",
        "Use the Analog Second-Hand Drill to practice Bentov's visual absorption exercise."
      ]
    }
  },
  dyadic_sync: {
    title: "Dyadic Two-Heart Synchronization Lab",
    subtitle: "Dual Web Bluetooth / Remote Circle / Simulated Partner · PLV · Cross-Spectral Coherence · 3D Dual-Torus",
    icon: Users,
    color: "#10b981",
    concept: {
      description: "Measures interpersonal heart-to-heart synchronization between two live Bluetooth HRM straps, between people far apart whose devices exchange beats directly, or with a phase-coupled simulated partner, with a 3D Dual-Torus interference field and eyes-closed stereo Left/Right heartbeat chimes.",
      bullet: "Hear Subject A in the left ear and Partner B in the right ear as both rhythms converge into phase lock."
    },
    system: {
      description: "Resamples both RR tachograms onto a uniform 2 Hz grid to compute band-limited Cross-Spectral Coherence (0.04–0.25 Hz), analytic Phase-Locking Value (PLV), and cross-correlation entrainment lead/lag.",
      mechanism: "Interpersonal Cross-Spectral HRV & Analytic Phase Synchronization"
    },
    physics: {
      description: "Mean resultant length of instantaneous phase differences between two cardiac oscillators.",
      equation: "PLV = (1/N) |Σ exp(i(φ_A − φ_B))| · C_AB(f) = |P_AB| / √(P_AA · P_BB)",
      variables: [
        { label: "PLV", value: "Phase-Locking Value (0.00 independent → 1.00 locked)" },
        { label: "Lag (s)", value: "Positive = A leads B · Negative = B leads A" },
        { label: "Clock ±", value: "Largest possible error of the matched device clocks (half the fastest round trip)" },
        { label: "R", value: "Circle sync: mean Kuramoto order of all live hearts (1 = together, about 1/√N = unrelated)" },
        { label: "Stereo", value: "Left-Ear Subject A · Right-Ear Partner B Audio Cues" }
      ]
    },
    protocol: {
      target: "PLV > 0.70 · Smooth Shared Breathing",
      description: "Pair a second Bluetooth strap or select a Simulated Partner regime, put on headphones, enable Stereo L/R Heart Chimes, and synchronize breath gently with eyes closed.",
      tips: [
        "Spoken alerts announce when dyadic coherence enters Deep Sync.",
        "Watch the two 3D toroidal fields draw together into a bright constructive vesica bridge."
      ]
    }
  },
  bioinfo_carrier: {
    title: "4-Channel Bioinformation Reference Carrier",
    subtitle: "Burleson & Schwartz (2005) Fig. 2 · Torsion · ECG EM · SCG Sound · PPG Pressure",
    icon: Layers,
    color: "#06b6d4",
    concept: {
      description: "Unifies the four primary physical cardiac information channels—helical myocardial torsion, ECG electromagnetic dipole, SCG acoustic valve recoil, and PPG arterial pulse pressure—into a live cross-modal phase oscilloscope and 4×4 coherence matrix.",
      bullet: "Toggle channels individually to inspect electromechanical timing and composite reference carrier SNR (dB)."
    },
    system: {
      description: "Aggregates normalized integrity scores from HVMB torsion, Carrier Wave ECG, Seismocardiography, and Hemodynamics into a pairwise coherence matrix and optional adaptive harmonic carrier bed.",
      mechanism: "Multi-Modal Mechano-Electrical Cardiac Coupling"
    },
    physics: {
      description: "Signal-to-noise ratio of the composite multi-modal cardiac timing scaffold.",
      equation: "SNR_dB = 10 · log10(C_ref² / (1 − 0.94 · C_ref)²)",
      variables: [
        { label: "Torsion", value: "Systolic LV helical wringing & Möbius cancellation" },
        { label: "ECG / SCG", value: "Electrical depolarization & aortic valve acoustic recoil" },
        { label: "PPG", value: "Peripheral vascular pulse-pressure wave arrival" }
      ]
    },
    protocol: {
      target: "Carrier Coherence > 70% · Positive SNR dB",
      description: "Remain relaxed and still so ECG, SCG, and PPG channels stay clean simultaneously; enable Carrier Audio to listen to coherence stability with eyes closed.",
      tips: [
        "Compare pairwise cells in the 4×4 matrix to spot which sensor modality is introducing jitter."
      ]
    }
  },
  interoception_lab: {
    title: "Interoception & Heartbeat-Evoked Potential (HEP) Lab",
    subtitle: "Schandry Heartbeat Counting · Whitehead R+200ms vs R+500ms Discrimination",
    icon: HeartPulse,
    color: "#f43f5e",
    concept: {
      description: "Implements the two gold-standard empirical cardiac interoception tasks: silent eyes-closed heartbeat counting (Schandry) and live R-peak-triggered synchronous vs. delayed tone discrimination (Whitehead).",
      bullet: "Fully operable with eyes closed using spoken cues, harmonic bells, and S / D keyboard responses."
    },
    system: {
      description: "Counts true incoming R-peaks during hidden Schandry windows and schedules exact sub-10ms Web Audio tones at R+200 ms (systolic sync) or R+500 ms (diastolic delay) for Whitehead signal-detection scoring.",
      mechanism: "Psychophysiological Cardiac Interoception & Signal Detection Theory"
    },
    physics: {
      description: "Interoceptive accuracy formula and signal-detection sensitivity index d-prime.",
      equation: "IAcc = 1 − |N_real − N_counted| / N_real · d′ = Z(Hit) − Z(FalseAlarm)",
      variables: [
        { label: "IAcc", value: "Schandry Counting Accuracy (0–100%)" },
        { label: "R+200ms", value: "Synchronous systolic tone offset (perceived in-sync)" },
        { label: "R+500ms", value: "Delayed diastolic tone offset (perceived out-of-phase)" }
      ]
    },
    protocol: {
      target: "IAcc > 75% · Whitehead d′ > 1.0",
      description: "Rest quietly without touching your wrist or neck pulse. Complete three Schandry windows (25s / 35s / 45s) or six Whitehead R-peak trials with eyes closed.",
      tips: [
        "Press S (In-Sync) or D (Delayed) after the eight tones finish without opening your eyes."
      ]
    }
  },
  space_weather: {
    title: "Live Space-Weather & Geomagnetic Coupler",
    subtitle: "NOAA SWPC Planetary Kp · Solar Wind · IMF Bz · 7.83 Hz Schumann Coupling",
    icon: Globe,
    color: "#06b6d4",
    concept: {
      description: "Fetches live public NOAA Space Weather Prediction Center JSON telemetry (Kp index, solar wind speed/density, IMF Bz) with offline storm scenario presets and pairs planetary geomagnetic activity with your live VLF/LF HRV.",
      bullet: "Includes a spoken eyes-closed geomagnetic weather briefing and subtle 7.83 Hz Schumann binaural bed."
    },
    system: {
      description: "Queries NOAA SWPC 1-minute JSON endpoints with a respectful 5-minute local cache and automatic offline fallback, classifying quiet through G4 severe storm states.",
      mechanism: "Magnetospheric Telemetry & Chronobiological HRV Coupling"
    },
    physics: {
      description: "Planetary geomagnetic disturbance scale and southward interplanetary magnetic field coupling.",
      equation: "Kp ∈ [0, 9] · Bz < 0 nT (Southward Reconnection) · f_Schumann ≈ 7.83 Hz",
      variables: [
        { label: "Kp", value: "Planetary Geomagnetic Index (≥5 indicates storm)" },
        { label: "IMF Bz", value: "North–South magnetic orientation (negative increases coupling)" },
        { label: "Wind", value: "Solar wind proton velocity (km/s)" }
      ]
    },
    protocol: {
      target: "Track Autonomic Resilience Across Quiet & Storm Days",
      description: "Click Refresh for live NOAA data or switch presets to compare quiet solar minimum against G2/G4 storm conditions alongside your real-time coherence.",
      tips: [
        "Tap Briefing for a spoken summary before beginning an eyes-closed session."
      ]
    }
  },
  mcg_dipole: {
    title: "Forward-Modeled Dipole Visualization (Not Magnetometry)",
    subtitle: "Inverse-Cube B(r) ∝ 1/r³ Forward ECG Model · Sensor Noise Ladder · E ⊥ B vs. Potential (A, Φ)",
    icon: Magnet,
    color: "#06b6d4",
    concept: {
      description: "Interactive Three.js 3D viewer modeling the heart's inverse-cube magnetic dipole attenuation (~50 pT at chest wall) compared quantitatively to brain MEG (~75 fT) and Earth's field (50 µT), plus a Maxwell E⊥B vs. Vector/Scalar Potential (A, Φ) explorer.",
      bullet: "Scrub the 3D probe sphere from 5 cm to 150 cm and inspect Bentov's 4-inch (10 cm) near-field boundary knee."
    },
    system: {
      description: "Scales cardiac dipole intensity from live ECG R-wave amplitude and renders either 3D dipolar flux loops with a movable distance shell or orthogonal transverse E/B plane waves beside an Aharonov–Bohm toroidal vector potential.",
      mechanism: "Quasi-Static Biomagnetic Dipole Physics & Quantum Potential Geometry"
    },
    physics: {
      description: "Inverse-cube dipole field attenuation and Maxwell transverse radiation equations.",
      equation: "B(r) = B_0 · (r_0 / r)³ · ∇×E = −∂B/∂t · B = ∇×A",
      variables: [
        { label: "B(r)", value: "Modeled Cardiac Magnetic Flux Density (pT / fT)" },
        { label: "4″ Knee", value: "Bentov Fig. 19 near-field electrostatic boundary (~10 cm)" },
        { label: "A, Φ", value: "Electromagnetic Vector & Scalar Potentials (Aharonov–Bohm)" }
      ]
    },
    protocol: {
      target: "Quantitative Biophysics Calibration",
      description: "Drag the Probe Distance slider inside the 3D bottom dock or tap Speak Field Probe to hear the exact modeled picotesla/femtotesla intensity at any distance.",
      tips: [
        "Toggle E⊥B vs. Potential (A, Φ) to compare classical transverse EM radiation with curl-free toroidal vector potentials."
      ]
    }
  },
  coherence_memory: {
    title: "Adaptive Coherence Memory & Circadian Baseline",
    subtitle: "Private Local Storage · Personal Circadian Z-Scores · Learned Optimal Breath Cadence",
    icon: Brain,
    color: "#10b981",
    concept: {
      description: "Stores timestamped biometric snapshots privately inside your browser (with JSON export/import), calculates personal Morning/Afternoon/Evening/Night z-scores, and learns your optimal resonance breathing cadence.",
      bullet: "Apply your learned personal cadence directly to the global Breath Pacer in one click."
    },
    system: {
      description: "Groups stored sessions by circadian time window to compute rolling mean and standard deviation z-scores, then applies a recency-weighted contextual optimizer over recorded cadences.",
      mechanism: "Local Chronobiological Baselines & On-Device Contextual Optimization"
    },
    physics: {
      description: "Circadian-normalized personal z-score and recency-weighted cadence reward.",
      equation: "Z = (Coh_live − μ_window) / σ_window · R = 0.65·Coh + 0.35·Syntropy",
      variables: [
        { label: "Z (σ)", value: "Standard deviations above or below your time-of-day baseline" },
        { label: "Cadence", value: "Learned optimal breathing frequency (4.0–8.0 BPM)" },
        { label: "Ledger", value: "100% private on-device JSON-exportable session history" }
      ]
    },
    protocol: {
      target: "Record 3+ Sessions Across Different Times of Day",
      description: "Click Record Snapshot at the end of any coherent session to update your circadian baseline and refine your personal optimal cadence recommendation.",
      tips: [
        "Export JSON periodically if you want a permanent archive or want to move your profile to another browser."
      ]
    }
  },
  biomechanical: {
    title: "Biomechanical & Somatic Field",
    subtitle: "3-Axis Kinematics · Thoracic Tide · Spinal Sway & Piezoelectric Torus",
    icon: Footprints,
    color: "#10b981",
    concept: {
      description: "Consolidates chest-strap 3-axis accelerometry into one biomechanical workstation: posture inclination, gait symmetry, micro-tremor, mechanical chest-wall breathing tide, and vertical spinal sway.",
      bullet: "Switch seamlessly between Kinematics, Thoracic Tide, and Spinal & Torus views on live 200 Hz ACC streams."
    },
    system: {
      description: "Decomposes triaxial strap accelerometry into low-frequency chest-wall tilt (X-axis), vertical postural/gait harmonic sway (Y-axis), and seismocardiographic Z-axis recoil alongside somatic stillness.",
      mechanism: "Triaxial Inertial Biomechanics & Piezoelectric Matrix Model"
    },
    physics: {
      description: "Tilt angle, gait bilateral symmetry, and fascial piezoelectric stress-potential coupling.",
      equation: "Sym = 100 · (1 − |L − R| / (L + R)) · θ = atan2(a_x, a_y)",
      variables: [
        { label: "θ / Sway", value: "Sagittal Posture (°) & Spinal Oscillation (Hz)" },
        { label: "Resp", value: "Mechanical Chest-Wall Rate (BPM)" },
        { label: "Tremor", value: "High-Frequency Neuromuscular Micro-Jitter (mG)" }
      ]
    },
    protocol: {
      target: "Still Posture · Smooth 5–7 BPM Tide",
      description: "Sit upright with relaxed shoulders to observe clean sinusoidal thoracic excursion on the X-axis and low-amplitude postural micro-sway on the Y-axis.",
      tips: [
        "Walking activates bilateral gait cadence and left/right step symmetry metrics.",
        "In the Empirical Lens, rhythmic mechanical strain also models collagen piezoelectric streaming potentials across the living matrix."
      ]
    }
  },
  cardiopulmonary: {
    title: "Cardiopulmonary Phase Lock & Baselli ARX Split",
    subtitle: "Baselli ARX Partial Spectra · Lissajous Orbit · Cross-Spectral CPC",
    icon: Infinity,
    color: "#ec4899",
    concept: {
      description: "Separates HRV into respiration-coherent partial power S_{t/r}(f) and non-respiratory cardiovascular power S_{t/w_t}(f) using Baselli's bivariate ARX coherence model, alongside the mechanical-cardiac Lissajous phase orbit and cross-spectral CPC.",
      bullet: "Saul & Bernardi note that even a small non-neural mechanical sinoatrial stretch RSA (+90° lung-volume derivative) contributes alongside neural vagal RSA."
    },
    system: {
      description: "Computes cross-spectral squared coherence K²_tr(f) between the RR series and respiratory drive (pacer or chest ACC/EDR) to decompose total RR PSD into breath-driven and intrinsic vasomotor spectra.",
      mechanism: "Baselli Bivariate ARX Decomposition & Phase-Plane CPC"
    },
    physics: {
      description: "Respiration-coherent and non-coherent cardiovascular partial spectra from squared cross-coherence.",
      equation: "S_{t/r}(f) = K²_tr(f)·S_tt(f) · S_{t/w_t}(f) = (1 − K²_tr(f))·S_tt(f)",
      variables: [
        { label: "S_{t/r}", value: "Respiration-Coherent Partial Spectrum" },
        { label: "S_{t/w_t}", value: "Non-Coherent Vasomotor / Mayer Spectrum" },
        { label: "CPC", value: "Cardiopulmonary Coupling Index (0–100%)" }
      ]
    },
    protocol: {
      target: "CPC > 65% · High S_{t/r} Lock at ~0.10 Hz",
      description: "Match your inhalation and exhalation smoothly near your resonance frequency (4.5–6.5 breaths/min) until S_{t/r}(f) dominates the 0.10 Hz peak and the Lissajous orbit forms a clean ellipse.",
      tips: [
        "Switch between Baselli ARX Split, Lissajous Orbit, CPC Spectrum, and Lock Sonar via the view selector.",
        "Non-respiratory S_{t/w_t} peaks near 0.10 Hz reveal intrinsic sympathetic Mayer-wave oscillations."
      ]
    }
  },
  distribution: {
    title: "RR Distribution & Stress Topology",
    subtitle: "Baevsky SI · HTI / TINN · Empirical Gaussian KDE",
    icon: Triangle,
    color: "#fbbf24",
    concept: {
      description: "Consolidates Baevsky's Regulatory Stress Index (SI), Task Force HRV Triangular Index (HTI/TINN), and true empirical Gaussian Kernel Density skewness & kurtosis into one geometric distribution instrument.",
      bullet: "Wide, mildly right-skewed histograms signify deep vagal reserve; narrow tall spikes signify sympathetic constriction."
    },
    system: {
      description: "Bins consecutive RR intervals in standard 50 ms columns, fits a Silverman-bandwidth KDE curve reflecting real asymmetry, and overlays the TINN baseline triangle around the Mode.",
      mechanism: "Geometric & Higher-Order Moment HRV Analysis"
    },
    physics: {
      description: "Baevsky regulatory tension combined with geometric triangular width.",
      equation: "SI = AMo / (2 · Mo · MxDM) · HTI = N_total / N_modal_bin",
      variables: [
        { label: "SI", value: "Baevsky Stress Index (s⁻²)" },
        { label: "HTI / TINN", value: "Triangular Index & Base Width (ms)" },
        { label: "γ₁ / γ₂", value: "Empirical Skewness & Excess Kurtosis" }
      ]
    },
    protocol: {
      target: "SI < 150 · HTI > 15 · Broad Bell",
      description: "Observe how slow, rhythmic exhalations broaden the RR variation range (MxDM) and lower the modal peak amplitude (AMo).",
      tips: [
        "Requires at least 60–120 beats for stable geometric HTI and TINN estimation.",
        "Right-skewed tails (+γ₁) reflect strong beat-to-beat vagal deceleration sweeps."
      ]
    }
  },
  hvmb_heart: {
    title: "3D HVMB Möbius Heart",
    subtitle: "Torrent-Guasp Helical Band · Aharonov–Bohm Scalar Vortex",
    icon: Orbit,
    color: "#22d3ee",
    concept: {
      description: "Models the heart as Francisco Torrent-Guasp's single continuous Helical Ventricular Myocardial Band (HVMB)—unwrappable in 3D—coupled to live QTc repolarization and counter-wound Aharonov–Bohm scalar vortex streamlines.",
      bullet: "Drag to orbit, unwrap the myocardial band, and track real-time systolic apical twist."
    },
    system: {
      description: "Combines live ECG QRS duration, Fridericia & Bazett QTc repolarization, and contractility torsion with Oschman & Oschman's (2015) counter-wound scalar potential cancellation model.",
      mechanism: "Dual-Lens 3D WebGL Electrophysiology & HVMB Topology"
    },
    physics: {
      description: "Rate-corrected repolarization paired with counter-rotating helical current cancellation.",
      equation: "QTcF = QT / RR^(1/3) · QTcB = QT / √RR",
      variables: [
        { label: "QTcF", value: "Fridericia Rate-Corrected QT (ms)" },
        { label: "Twist", value: "Systolic LV Apical Torsion (°)" },
        { label: "Scalar", value: "Phase-Conjugate Cancellation Index (%)" }
      ]
    },
    protocol: {
      target: "Phase-Conjugate Flow (>72%)",
      description: "Breathe smoothly at ~6 breaths/min (0.10 Hz) to stabilize cardiac coherence and observe clean systolic wavefront propagation along the unwrapped band.",
      tips: [
        "Use the Unwrap Band slider to inspect Torrent-Guasp's basal and apical loops.",
        "Single-lead chest strap QTc is an informational research metric, not a clinical diagnosis."
      ]
    }
  },
  prestimulus_lab: {
    title: "Skeptical N=1 Experimental Design & Null-Control Sandbox",
    subtitle: "10,000-Permutation Null Control · Crypto Coin-Flip · Surrogate Heartbeat Assay",
    icon: Eye,
    color: "#f59e0b",
    concept: {
      description: "A self-experimentation harness pairing a live point-process next-beat RR predictor with a blinded Calm vs. Arousing pre-stimulus anticipation protocol inspired by McCraty (2004) and Mossbridge (2012).",
      bullet: "Each stimulus is drawn by an independent crypto coin flip at the instant of reveal, and results stay sealed until the planned trial count is done."
    },
    system: {
      description: "Measures a 6–10 s baseline, a 5 s blind anticipation window, a 3 s still-image reveal and a jittered 3–7 s cooldown, computing beat-accurate ΔHR with ectopic rejection.",
      mechanism: "Blinded Randomized Psychophysiology + Point-Process Forecast"
    },
    physics: {
      description: "Welch t-test, Cohen's d with 95% CI and a 10,000-shuffle permutation test comparing pre-stimulus ΔHR before arousing vs. calm stimuli.",
      equation: "t = (μ_arousing − μ_calm) / √(s²_a/n_a + s²_c/n_c)",
      variables: [
        { label: "Pre-ΔHR", value: "5s Pre-Reveal HR Shift (bpm)" },
        { label: "t / d / p", value: "Welch t, Effect Size, Permutation p" },
        { label: "Oracle", value: "Point-Process Next-Beat RR Forecast (ms)" }
      ]
    },
    protocol: {
      target: "10, 20 or 30 Uninterrupted Blinded Trials",
      description: "Sit quietly, keep your gaze relaxed on the center reticle, and save the record file to carry every session, with its hash chain, to another device.",
      tips: [
        "Avoid speaking or shifting posture during the 5-second anticipation window.",
        "Keep results sealed: only sealed, completed sessions are pooled."
      ]
    }
  },
  syntropy_wave: {
    title: "Syntropy Dual-Wave & Complexity Engine",
    subtitle: "Fantappiè Converging Waves · DFA α1/α2 · Time Irreversibility",
    icon: Waves,
    color: "#22d3ee",
    concept: {
      description: "Maps real nonlinear HRV complexity (DFA α1/α2, Sample Entropy, Lag-1 Mutual Information, Porta & Guzik Time Irreversibility) onto Luigi Fantappiè and Szent-Györgyi's dual-wave Syntropy vs. Entropy model.",
      bullet: "Converging cyan waves indicate negentropic coherence; diverging rose waves indicate stochastic dispersion."
    },
    system: {
      description: "Balances short-term predictive mutual information and 1/f fractal criticality (α1 ≈ 1.0) against entropic dispersion, with local Horizon Snapshot logging and CSV export.",
      mechanism: "Dual-Wave Nonlinear Complexity & Time-Asymmetry"
    },
    physics: {
      description: "Gaussian lag-1 mutual information and multi-scale detrended fluctuation scaling.",
      equation: "I(X_t; X_{t+1}) = -½ ln(1 − r₁²) · Net = Conv − Diverg",
      variables: [
        { label: "α1 / α2", value: "Short & Long-Horizon DFA Slopes" },
        { label: "SampEn", value: "Stochastic Dispersion (nats)" },
        { label: "P / G", value: "Porta & Guzik Asymmetry (%)" }
      ]
    },
    protocol: {
      target: "Syntropic Attractor (Net > +10, α1 ≈ 1.0)",
      description: "Record Horizon Snapshots before and after breathwork sessions to track longitudinal shifts in α2 and net negentropy.",
      tips: [
        "Watch the Time Asymmetry vector compass for shifts away from the 50/50 center.",
        "Export snapshots to CSV to compare across days."
      ]
    }
  },
  heart_dna: {
    title: "Heart–DNA 3D Harmonic Coupler",
    subtitle: "B-DNA Conformational Resonance · Integer vs. Φ Cascade · Cepstrum",
    icon: Dna,
    color: "#f59e0b",
    concept: {
      description: "An interactive 3D B-DNA double-helix standing-wave viewport coupled to your live HRV FFT spectrum—explicitly comparing classical integer overtones (2f₀, 3f₀) against Golden Ratio (Φ = 1.618) cascade alignment and cepstral quefrency.",
      bullet: "Transparently displays both classical Fourier overtones and Golden Mean harmonic ratios side by side."
    },
    system: {
      description: "Samples spectral power around the dominant fundamental f₀ (Mayer 0.10 Hz band), 2f₀/3f₀ integer overtones, Φf₀/Φ²f₀ cascade peaks, cepstral echoes, and 7-band spectral energy.",
      mechanism: "3D WebGL Macromolecular Coupling + FFT/Cepstrum DSP"
    },
    physics: {
      description: "Direct harmonic ratio and cepstral periodicity comparison.",
      equation: "f_n = n·f₀  vs  f_Φ = Φ^k · f₀  ·  C(q) = |IFFT(log|FFT(RR)|)|",
      variables: [
        { label: "f₀", value: "Dominant HRV Fundamental (Hz)" },
        { label: "2f₀/3f₀", value: "Classical Integer Overtone Lock (%)" },
        { label: "Φ Lock", value: "Golden Ratio Cascade Lock (%)" }
      ]
    },
    protocol: {
      target: "0.100 Hz Mayer Fundamental + High Coupling (>65%)",
      description: "Engage 6 breaths/min resonant breathing to anchor f₀ at 0.10 Hz and compare integer vs. Φ overtone emergence on the live PSD plot.",
      tips: [
        "Each helix rung is one spectral slice (0.03 Hz bottom to 0.45 Hz top); colored rungs mark f₀, 2f₀/3f₀ and Φf₀/Φ²f₀.",
        "Only trust a Φ reading when Φ − Control is at least +15 points and confidence is HIGH.",
        "Use Snapshot, then CSV/JSON export, to compare sessions; toggle Still to freeze all motion."
      ]
    }
  },
  resilience: {
    title: "Fractal Resilience & CIMVA Criticality",
    subtitle: "20-Scale FuzzyEn · Skinner PD2 · Hayano λ_25s · Critical Slowing Down",
    icon: Sprout,
    color: "#a855f7",
    concept: {
      description: "Tracks multiscale complexity across 20 coarse-grained Fuzzy Entropy scales (Area 1–5 short, Area 6–20 long), Skinner PD2, Hayano non-Gaussian burstiness (λ_25s), 1/f slope β, and Ahmad & Seely's 10m/2m CIMVA Critical Slowing Down monitor.",
      bullet: "Rising lag-1 autocorrelation + variance against your saved personal CIMVA baseline flags approaching autonomic tipping points."
    },
    system: {
      description: "Replaces hard-threshold SampEn with smooth exponential FuzzyEn across scales 1..20, detects heavy-tailed sympathetic bursts via λ_25s, and anchors post-stress recovery to Weber's RMSSD 35.5 ms split.",
      mechanism: "Multiscale FuzzyEn, Non-Gaussianity & Rolling CIMVA Criticality"
    },
    physics: {
      description: "Area under 20-scale FuzzyEn paired with 1/f spectral slope β and rolling AR(1) critical slowing down.",
      equation: "Area_1–5 = Σ_{1..5} FuzzyEn(τ) · S(f) ∝ 1/f^β · CSD = f(AR1, ΔVar)",
      variables: [
        { label: "FuzzyEn", value: "Short (1–5) & Long (6–20) Multiscale Complexity" },
        { label: "PD2 / λ_25s", value: "Pointwise Correlation Dim & Non-Gaussian Burst Index" },
        { label: "CIMVA", value: "10-Min Rolling Window / 2-Min Step Personal Baseline" }
      ]
    },
    protocol: {
      target: "Balanced 1/f β ≈ 1.0 · Stable CIMVA · Low λ_25s",
      description: "Capture a resting personal CIMVA baseline when calm, then track lag-1 AC, variance, and Weber's 35.5 ms RMSSD recovery split across stress or breathwork.",
      tips: [
        "Switch between FuzzyEn 20 & CSD and Classic RCMSE views anytime.",
        "λ_25s > 0.65 flags intermittent sympathetic bursts even when average HRV looks normal."
      ]
    }
  },
  kinematics: {
    title: "Kinematics Integration",
    subtitle: "Posture • Tremor • Gait",
    icon: Move,
    color: "#3b82f6", 
    concept: {
      description: "The body is the antenna. This module fuses 3-axis accelerometer data to monitor your structural alignment (Posture), nervous tension (Tremor), and movement symmetry (Gait).",
      bullet: "Align the spine to open the channel. Still the body to silence the noise."
    },
    system: {
      description: "Combines Z-Tilt (Gravity Vector), High-Pass Filtered Noise (Tremor), and Step Impact Analysis (Gait) into a unified somatic health stream.",
      mechanism: "3-Axis Accelerometry Fusion"
    },
    physics: {
      description: "Vector decomposition of gravitational and inertial forces.",
      equation: "State = [ θ_tilt, σ_noise, Sym_gait ]",
      variables: [
        { label: "θ", value: "Tilt Angle" },
        { label: "σ", value: "Tremor Variance" },
        { label: "Sym", value: "L/R Balance" }
      ]
    },
    protocol: {
      target: "Upright & Still",
      description: "Sit with the spine unsupported. Imagine a string pulling the crown of the head. Allow the shoulders to drop.",
      tips: [
        "Tilt < 10° for optimal diaphragm function.",
        "Tremor < 0.005g indicates deep relaxation.",
        "Walking symmetry > 95% prevents injury."
      ]
    }
  },
  spark: {
    title: "The Spark & The Thud",
    subtitle: "Pre-Ejection Period (PEP)",
    icon: Zap,
    color: "#facc15", 
    concept: {
        description: "The time delay between the Command (ECG) and the Action (Heart/Acc). Short gap = Adrenaline. Long gap = Zen.",
        bullet: "We want to 'Lengthen the Fuse'."
    },
    system: {
        description: "PEP measures Sympathetic drive. It is the delay between electric onset and mechanical recoil.",
        mechanism: "Beta-Adrenergic Drive"
    },
    physics: {
        description: "Temporal latency between Q-wave and B-point (recoil). *Requires raw stream sync.*",
        equation: "PEP = t(J-Peak) - t(R-Peak)",
        variables: [
            { label: "Spark", value: "R-Peak (ECG)" },
            { label: "Thud", value: "Recoil (Acc)" },
            { label: "Latency", value: "Time Delta (ms)" }
        ]
    },
    protocol: {
        target: "PEP > 100ms",
        description: "To increase PEP (relax), disengage the adrenal drive. 'Let go' of bracing.",
        tips: [
            "Drop shoulders completely.",
            "Unhinge jaw.",
            "Visualize heart softening.",
            "Exhale slowly."
        ]
    }
  },
  vascular: {
    title: "Vascular Transit",
    subtitle: "Pulse Arrival Time (PAT)",
    icon: Droplet,
    color: "#f97316", // Orange
    concept: {
      description: "The Chase. The electrical signal (The Spark) races down the nerve, followed by the mechanical pressure wave (The Surge) in the vessel. We measure the gap between them.",
      bullet: "We want a wide gap. If the Surge is tailgating the Spark, your arteries are stiff."
    },
    system: {
      description: "Calculates the latency between the R-Peak (ECG) and the arrival of the pulse wave at the fingertip (PPG). This measures Arterial Stiffness Index (ASI).",
      mechanism: "Pulse Wave Velocity (PWV)"
    },
    physics: {
      description: "Moens-Korteweg equation. Wave speed is proportional to the square root of the elastic modulus of the vessel wall.",
      equation: "PWV = √(E·h / 2·r·ρ)",
      variables: [
        { label: "E", value: "Stiffness" },
        { label: "Spark", value: "ECG Trigger" },
        { label: "Gap", value: "Transit Time" }
      ]
    },
    protocol: {
      target: "Gap > 200ms (Elastic)",
      description: "To widen the gap, you must soften the vessel walls (Vasodilation). Warmth and slow breathing are the keys.",
      tips: [
        "Warm your hands to dilate capillaries.",
        "Breathe at 6 BPM to trigger baroreflex.",
        "Release tension in the shoulders.",
        "Watch the Red Wave fall back."
      ]
    }
  },
  vagal_age: {
    title: "Bio-Age (Vagal)",
    subtitle: "Biological vs Chronological",
    icon: Brain,
    color: "#2dd4bf", 
    concept: {
      description: "How old is your nervous system? High Vagal Tone is associated with youth and plasticity. Stress ages the system.",
      bullet: "We want your Biological Age to be lower than your Calendar Age."
    },
    system: {
      description: "Compares your logRMSSD against population norms (Umetani et al.). Calculates a Z-Score deviation to determine your 'Vagal Age'.",
      mechanism: "Population Norms"
    },
    physics: {
      description: "Logarithmic regression of HRV decline with age. Z = (Value - Mean) / SD.",
      equation: "Age_bio = 80 - (ln(RMSSD) * 10)",
      variables: [
        { label: "Z-Score", value: "Standard Deviation" },
        { label: "Elite", value: "> +0.5σ" },
        { label: "Stress", value: "< -0.5σ" }
      ]
    },
    protocol: {
      target: "Green Zone (Rejuvenation)",
      description: "To lower your bio-age, you must increase your resting vagal tone. This is a long-term adaptation, not an instant fix.",
      tips: [
        "Consistent resonant breathing (20 min/day).",
        "Cold exposure.",
        "Quality sleep."
      ]
    }
  },
  vagal_dynamics: {
    title: "Vagal Dynamics & Kiviniemi V_index",
    subtitle: "Saturation-Free V_index · Coumel Harmony · ATREC SO/LO · Tracey Reflex",
    icon: Activity,
    color: "#2dd4bf", 
    concept: {
      description: "Monitors real-time vagal braking torque (DC/AC), Kiviniemi's acetylcholine saturation-free V_index (82%–92% max RR linear window), Coumel HR–HRV Harmony, and beat-domain ATREC Short (2–4 beat) vs. Long (8–15 beat) Oscillations.",
      bullet: "Tracey's Cholinergic Anti-Inflammatory Reflex links efferent vagal ACh release to α7nAChR suppression of TNF-α, IL-1β, IL-6, and HMGB1."
    },
    system: {
      description: "Combines PRSA Deceleration Capacity with Kiviniemi V_index and PLF ratio to detect vagal acetylcholine saturation at low resting heart rates.",
      mechanism: "Vagal SA-Node Modulation & Cholinergic Anti-Inflammatory Pathway"
    },
    physics: {
      description: "Linear-window vagal estimation paired with beat-domain oscillation ratios.",
      equation: "V_index = RMSSD(0.82–0.92·RR_max) · PLF = HF / LF_sat · SO(2–4) vs LO(8–15)",
      variables: [
        { label: "V_index", value: "Saturation-Free Vagal Index (ms)" },
        { label: "DC / AC", value: "PRSA Deceleration & Acceleration Capacity" },
        { label: "SO / LO", value: "ATREC Short vs. Long Beat-Domain Oscillations" }
      ]
    },
    protocol: {
      target: "High DC & V_index · Balanced Coumel Harmony",
      description: "Use smooth extended exhalations to engage the vagal brake while watching for saturation warnings when resting RR approaches your personal ceiling.",
      tips: [
        "If the ACh Saturation warning appears at very low resting HR, rely on V_index rather than raw RMSSD.",
        "Observe ATREC SO (respiratory vagal) vs. LO (baroreflex) dynamics beat by beat."
      ]
    }
  },
  polyvagal: {
    title: "Autonomic Compass & Berntson 2D Plane",
    subtitle: "Berntson–Cacioppo Bivariate Geometry · Thayer Neurovisceral Integration",
    icon: Compass,
    color: "#10b981", 
    concept: {
        description: "Plots sympathetic drive (PEP/RPI/pulse-interval) orthogonally against saturation-free vagal tone (Kiviniemi V_index) across Berntson & Cacioppo's four autonomic modes—Reciprocal Vagal, Reciprocal Sympathetic, Coinhibition, and Coactivation—with a classic HR × RMSSD fallback toggle.",
        bullet: "Thayer's Neurovisceral Integration Network links high prefrontal (mPFC/ACC) inhibitory control over the amygdala directly to flexible vagal HRV."
    },
    system: {
        description: "Replaces one-dimensional LF/HF ratios with bivariate autonomic space and flags Tulppo α1 coactivation whenever elevated sympathetic drive coincides with high vagal modulation.",
        mechanism: "Berntson Bivariate Autonomic Space & Neurovisceral Integration"
    },
    physics: {
        description: "Four orthogonal autonomic quadrants in pulse-interval (ms) space rather than nonlinear BPM space.",
        equation: "Mode = f( Sympathetic_PEP/RPI, V_index ) · Alert: Coactivation + α1",
        variables: [
            { label: "X-Axis", value: "Sympathetic Drive (PEP / Pulse-Interval)" },
            { label: "Y-Axis", value: "Parasympathetic Tone (Kiviniemi V_index)" }
        ]
    },
    protocol: {
        target: "Reciprocal Vagal Mode · Prefrontal Flexibility",
        description: "Notice whether arousal shifts are purely reciprocal or coactivated (both axes elevated). Smooth resonance breathing guides the system cleanly into Reciprocal Vagal safety.",
        tips: [
            "Toggle between Berntson 2D Plane and Classic HR × RMSSD at any time.",
            "Tulppo α1 coactivation alerts indicate simultaneous sympathetic surge and vagal braking."
        ]
    }
  },
  resonance: {
    title: "Resonance Tuner",
    subtitle: "Frequency Calibration",
    icon: Radio,
    color: "#f472b6", 
    concept: {
        description: "Just as a wine glass shatters at a specific pitch, your heart rhythm has a 'Resonant Frequency' where the amplitude doubles. Breathing at this exact speed creates a massive surge in Vagal Tone.",
        bullet: "We scan frequencies from 6.5 to 4.5 BPM to find your unique 'Lock'."
    },
    system: {
        description: "The sweep test measures Respiratory Sinus Arrhythmia (RSA) amplitude at each step. The goal is to maximize the difference between peak heart rate (inhalation) and valley heart rate (exhalation).",
        mechanism: "Baroreflex Resonance"
    },
    physics: {
        description: "At resonance, the 0.1Hz Mayer Wave in blood pressure aligns perfectly with the respiratory cycle, creating 0-degree phase coherence.",
        equation: "RF = Max( RSA_Amplitude(f) )",
        variables: [
            { label: "Target", value: "Max RSA" },
            { label: "Range", value: "4.5 - 6.5 BPM" }
        ]
    },
    protocol: {
        target: "Lock Frequency",
        description: "Follow the pacer exactly. Do not force the breath depth; focus on the timing. Once the sweep is complete, the system will lock your daily sessions to this rate.",
        tips: [
            "Keep the breath smooth and continuous.",
            "Relax the abdomen completely.",
            "The winning frequency usually feels 'easiest' to maintain."
        ]
    }
  },
  poincare: {
    title: "Multi-Lag Poincaré, HRVF & Esperer Geometry",
    subtitle: "Lags m=1…8 · Malik–Sosnowski 16×16 HRVF · Esperer 10-Class Morphology",
    icon: ScatterChart,
    color: "#8b5cf6", 
    concept: {
        description: "Extends classic lag-1 Poincaré clouds to multi-lag (m = 1…8) SD1/SD2 curvilinearity, Malik & Sosnowski's 16×16 (0.1 s) 3D Heart Rate Variability Fraction (HRVF) density grid, and Esperer's 10-class morphology taxonomy.",
        bullet: "Comet and Fan morphologies indicate flexible vagal dynamics; Torpedo, Island, or Complex Cluster shapes reveal narrowed or ectopic regimes."
    },
    system: {
        description: "Computes lag-m dispersion ellipses across 1 to 8 beats, quantifies HRVF spatial density across a 16×16 grid, and classifies cloud geometry alongside a Classic Lag-1 toggle.",
        mechanism: "Multi-Lag Phase Geometry & 3D Density Topology"
    },
    physics: {
        description: "Lag-m perpendicular (SD1_m) and longitudinal (SD2_m) dispersion plus curvilinearity slope across lags.",
        equation: "SD1_m = √[0.5 · Var(RR_{n+m} − RR_n)] · HRVF = f(16×16 density)",
        variables: [
            { label: "m = 1…8", value: "Multi-Lag Curvilinearity Slope" },
            { label: "HRVF", value: "Malik & Sosnowski 16×16 Density Fraction (%)" },
            { label: "Esperer", value: "10-Class Geometric Morphology Taxonomy" }
        ]
    },
    protocol: {
        target: "Comet / Fan Morphology · Broad Multi-Lag SD1",
        description: "Compare the Multi-Lag & HRVF view with Classic Lag-1 to observe how resonance breathing expands both immediate vagal width (m=1) and multi-beat memory (m=4–8).",
        tips: [
            "High HRVF density spread across multiple 0.1 s cells reflects resilient beat-to-beat state transitions.",
            "Complex Cluster or Bi-Modal shapes alert you to ectopic beats or rapid state shifts."
        ]
    }
  },
  compass: {
    title: "Asymmetry Compass",
    subtitle: "Time Irreversibility",
    icon: Compass,
    color: "#2dd4bf", 
    concept: {
        description: "A living heart is not a metronome. It should accelerate quickly (fight/flight) and decelerate slowly (rest/digest). If it's symmetrical, it's robotic.",
        bullet: "We want the needle pointing North (Rest)."
    },
    system: {
        description: "Porta's Index measures the prevalence of accelerations vs decelerations. Guzik's Index measures their magnitude. A high Porta (>50) means your heart spends more time relaxing than stressing.",
        mechanism: "Autonomic Reciprocity"
    },
    physics: {
        description: "Asymmetry of the RR-interval distribution over time. Time-Irreversibility is a hallmark of non-equilibrium thermodynamics in living systems.",
        equation: "P = (N_decel / N_total) * 100",
        variables: [
            { label: "Porta", value: "Count Asymmetry" },
            { label: "Guzik", value: "Power Asymmetry" },
            { label: "North", value: "Vagal Bias" }
        ]
    },
    protocol: {
        target: "North (Cyan)",
        description: "To bias the compass North, make your exhalations longer than your inhalations. This physically forces more deceleration beats.",
        tips: [
            "Exhale for 6-8 seconds.",
            "Inhale for 4 seconds.",
            "Feel the 'drop' in your chest on the out-breath."
        ]
    }
  },
  balance: {
    title: "Autonomic Balance",
    subtitle: "Sympathetic vs Vagal",
    icon: Scale,
    color: "#2dd4bf", 
    concept: {
        description: "Are you driving with the gas pedal (Red) or the brake (Blue)? A healthy system leans slightly towards the brake (Parasympathetic) but maintains dynamic equilibrium.",
        bullet: "We want the Blue side heavier than the Red."
    },
    system: {
        description: "Non-linear comparison of CSI (Cardiac Sympathetic Index - SD2/SD1) and CVI (Cardiac Vagal Index - Log(SD1*SD2)).",
        mechanism: "Autonomic Reciprocity"
    },
    physics: {
        description: "Ratio of longitudinal vs transverse dispersion in the Poincaré plot.",
        equation: "Bal = CVI / (CSI + CVI)",
        variables: [
            { label: "CSI", value: "Sympathetic Drive" },
            { label: "CVI", value: "Vagal Tone" },
            { label: "Pivot", value: "Homeostasis" }
        ]
    },
    protocol: {
        target: "Blue Bias",
        description: "To tip the scales blue, extend your exhale. The inhale activates Red (Gas), the exhale activates Blue (Brake).",
        tips: [
            "Make exhale 2x longer than inhale.",
            "Release jaw tension.",
            "Soften the eyes.",
            "Visualize cool water flowing down."
        ]
    }
  },
  baevsky: {
    title: "Baevsky Prism",
    subtitle: "Geometric Stress Index",
    icon: Activity,
    color: "#ef4444", 
    concept: {
        description: "Think of your heart rhythm as a drummer. A stressed heart is like a robot playing a metronome—perfectly rigid. A healthy heart is like a jazz drummer—flexible and adaptable.",
        bullet: "We want a flat 'pancake' distribution (Relaxed). We do NOT want a sharp 'needle' (Stress)."
    },
    system: {
        description: "Developed for Russian Cosmonauts, this metric analyzes the 'rigidity' of the heart rate histogram. High rigidity (High Stress Index) indicates the Sympathetic nervous system is overdriving the natural pacemaker.",
        mechanism: "Sympathetic Adrenal Drive"
    },
    physics: {
        description: "Geometric approximation of the RR-interval histogram. Balances the height of the mode against the width of the distribution.",
        equation: "SI = AMo / (2 * Mo * MxDM)",
        variables: [
            { label: "AMo", value: "Height % (Rigidity)" },
            { label: "Mo", value: "Mode (Dominant Rate)" },
            { label: "MxDM", value: "Width (Variability)" }
        ]
    },
    protocol: {
        target: "Zone: READY / ATHLETE",
        description: "Your engine is running hot. You need to reset the alarm system.",
        tips: [
            "Physiological Sigh: Two sharp inhales (nose), one long exhale (mouth).",
            "Soften the eyes (Panoramic Vision).",
            "Lie down and elevate legs.",
            "Avoid screens for 15 minutes."
        ]
    }
  },
  harmonics: {
    title: "Bio-Harmonics",
    subtitle: "Musical Ratio Analysis",
    icon: Music,
    color: "#10b981", 
    concept: {
        description: "Is your heart singing in tune? The rhythm of your heart creates a frequency. When you relax, these frequencies lock into perfect musical intervals (Just Intonation).",
        bullet: "We check if the jump between your heartbeats matches the Sacred Ratios of music."
    },
    system: {
        description: "Maps the ratio between successive heartbeats to the musical scale. Coherent states often lock into 3:2 (Fifth) or 5:4 (Major Third) ratios due to hydraulic coupling.",
        mechanism: "Baroreflex Resonance"
    },
    physics: {
        description: "Logarithmic measure of pitch difference (Cents) from the perfect harmonic ratio. 1:1 is a Circle. 3:2 is a Fish.",
        equation: "¢ = 1200 * log2( f2 / f1 )",
        variables: [
            { label: "1:1", value: "Unison (0 Cents)" },
            { label: "3:2", value: "Fifth (702 Cents)" },
            { label: "5:4", value: "Maj 3rd (386 Cents)" }
        ]
    },
    protocol: {
        target: "Consonance > 80%",
        description: "You are tuning your body like an instrument. Coherent emotion aligns the heart to integer ratios.",
        tips: [
            "Hum a low, steady tone on the exhale.",
            "Feel the vibration in the center of the chest.",
            "Imagine your heart rate is a melody.",
            "Sync pulse to the hum."
        ]
    }
  },
  pacer: {
    title: "Unified Breath Studio",
    subtitle: "Resonant Pacer · Interactive Timeline Composer · Golden Φ Caduceus",
    icon: Wind,
    color: "#06b6d4",
    concept: {
        description: "Consolidates precision respiratory pacing, drag-and-resize breath sequence composition, and Golden Ratio (Φ = 1.618) Caduceus implosion/expansion breathing into a single audio-coordinated studio.",
        bullet: "Sync directly with your calibrated Resonance Frequency, build custom multi-cycle timelines, or measure a freestyle inhale into a Φ cascade."
    },
    system: {
        description: "Aligns mechanical thoracic pressure swings with the ~10-second arterial baroreflex loop (0.10 Hz) to maximize Respiratory Sinus Arrhythmia (RSA) gain and vagal efferent modulation.",
        mechanism: "Baroreflex Resonance & Coordinated Web Audio Synthesis"
    },
    physics: {
        description: "Sinusoidal respiratory driver and Φ-scaled envelope compression.",
        equation: "f_resp = 1 / (T_in + T_h1 + T_ex + T_h2) · T_{k+1} = T_k / Φ",
        variables: [
            { label: "0.10 Hz", value: "Classic Baroreflex Resonance (~6 BPM)" },
            { label: "I:E Ratio", value: "Exhale-Weighted Vagal Recovery Duty" },
            { label: "Φ = 1.618", value: "Caduceus Implosion / Expansion Scale" }
        ]
    },
    protocol: {
        target: "Smooth Phase Lock (4.5–6.5 BPM)",
        description: "Run the Resonance Frequency Tuner first, then click Sync in Standard Pacer—or compose a progressive Vagal Ramp in Timeline Composer.",
        tips: [
            "In Composer mode, click any lane to place a block, drag to move, drag the right edge to resize, and double-click to delete.",
            "In Caduceus mode, press and hold 'Hold to Measure Inhale' to seed a custom Φ cascade from your natural lung capacity.",
            "Audio automatically yields to the Resonance Tuner so breath cues never overlap."
        ]
    }
  },
  loop: {
    title: "Single-Lead Phase Portrait (Delay-Embedded ECG)",
    subtitle: "Takens Delay Portrait V(t) x V(t - tau) · Not Orthogonal 3-Lead VCG",
    icon: Activity,
    color: "#2dd4bf", 
    concept: {
        description: "A way to see the 'shape' of your heart's electricity. Instead of time flowing left-to-right, we loop the signal back on itself. A perfect heart draws a clean loop.",
        bullet: "Watch for smooth, consistent loops. Fuzziness means electrical noise."
    },
    system: {
        description: "A proxy for a Vectorcardiogram (VCG). By plotting Voltage(t) against Voltage(t - delay), we reconstruct the rotational vector of ventricular depolarization in 2D space.",
        mechanism: "Phase Space Reconstruction"
    },
    physics: {
        description: "Delay Coordinate Embedding of the scalar ECG time series.",
        equation: "v = [ x(t), x(t-τ) ]",
        variables: [
            { label: "τ (Tau)", value: "20-30ms Delay" },
            { label: "Loop", value: "QRS Vector" },
            { label: "Tail", value: "Repolarization" }
        ]
    },
    protocol: {
        target: "Smooth Loops",
        description: "Reduce physical movement to clean up the loop. Muscle tension creates 'fuzz' on the line.",
        tips: [
            "Relax the chest/pectoral muscles.",
            "Breathe slowly to stabilize the baseline.",
            "Watch the loop expand on inhale."
        ]
    }
  },
  carrier: {
    title: "Carrier Wave",
    subtitle: "ECG Morphology",
    icon: Waves,
    color: "#6366f1", 
    concept: {
        description: "The clarity of the broadcast. A clean carrier wave means your heart's electrical spark is strong and precise, like a clear radio station.",
        bullet: "We look for a stable, sharp spike (R-Peak) every time."
    },
    system: {
        description: "Analyzes the shape and consistency of the QRS complex. Jitter or variability here indicates electrical instability or sensor noise.",
        mechanism: "Ventricular Depolarization"
    },
    physics: {
        description: "Cross-correlation of successive QRS waveforms. Measures amplitude modulation (AM) noise on the carrier.",
        equation: "R_xy = Σ (x[i] * y[i])",
        variables: [
            { label: "mV", value: "Millivolts" },
            { label: "Jitter", value: "Amplitude Variance" },
            { label: "QRS", value: "Main Heart Spike" }
        ]
    },
    protocol: {
        target: "Integrity 100%",
        description: "This is a technical quality check. If Integrity is low, the other metrics will be inaccurate.",
        tips: [
            "Moisten the electrodes on your chest strap.",
            "Tighten the strap so it doesn't slide.",
            "Stay still; movement creates EMG (muscle) noise."
        ]
    }
  },
  chakra: {
    title: "Chakra Alignment",
    subtitle: "Bio-Energetic Bands",
    icon: Zap,
    color: "#d946ef", 
    concept: {
        description: "The rainbow body. Mapping the speed of your heart rhythms to the harmonic frequencies associated with different energy centers.",
        bullet: "Full alignment means energy is flowing through all centers, from Root to Crown."
    },
    system: {
        description: "Maps specific frequency bands of the HRV spectrum to the traditional 7-chakra system based on harmonic scaling.",
        mechanism: "Frequency Band Integration"
    },
    physics: {
        description: "Band Power Integration. Root (VLF) to Crown (VHF) based on octave doublings of the fundamental.",
        equation: "P_band = ∫ PSD(f) df [f_low, f_high]",
        variables: [
            { label: "VLF", value: "Root Chakra (0.05Hz)" },
            { label: "HF", value: "Throat/Third Eye" },
            { label: "Octave", value: "Frequency Doubling" }
        ]
    },
    protocol: {
        target: "Alignment > 70%",
        description: "To activate the full spectrum, you need 'Whole Body Breathing'. Imagine the breath moving from the base of the spine all the way to the top of the head.",
        tips: [
            "Straighten your spine to open the energy channel.",
            "Visualize colors ascending the spine with the inhale.",
            "Focus on the specific chakra area you want to boost.",
            "Use the Breath Pacer to drive the fundamental."
        ]
    }
  },
  cpc: {
    title: "Deep Trance Sonar",
    subtitle: "Cardiopulmonary Coupling",
    icon: Radar,
    color: "#8b5cf6", 
    concept: {
        description: "The synchronization between your breathing machinery and your heart's electrical rhythm. When they lock together, you enter a state of 'High Coherence'.",
        bullet: "We want a 'Narrowband' signal. One frequency ruling them all."
    },
    system: {
        description: "Cross-Spectral Analysis of HRV (RSA) and ECG Amplitude (EDR). Distinguishes 'Broadband' (Wake/REM) from 'Narrowband' (Deep Sleep/Trance) coupling.",
        mechanism: "Autonomic-Respiratory Integration"
    },
    physics: {
        description: "Dual-FFT Coherence function. Measures the correlation between the Respiratory Driver and the Cardiac Responder.",
        equation: "Cxy = |Pxy|² / (Pxx * Pyy)",
        variables: [
            { label: "RSA", value: "Heart Rhythm" },
            { label: "EDR", value: "Breath Amplitude" },
            { label: "C", value: "Coherence %" }
        ]
    },
    protocol: {
        target: "High Coupling (Violet)",
        description: "To lock the sonar, your breath must become the pacemaker. You are driving the heart mechanically.",
        tips: [
            "Breathe at exactly 6 breaths per minute.",
            "Keep the depth of breath perfectly consistent.",
            "Do not move a muscle."
        ]
    }
  },
  tank: {
    title: "Efficiency Tank",
    subtitle: "Vagal Efficiency (VE)",
    icon: Fuel,
    color: "#facc15", 
    concept: {
        description: "Your heart's Miles Per Gallon. How much relaxation (Vagal Tone) do you get for every heartbeat? Athletes get massive relaxation from slow beats.",
        bullet: "Fill the tank with blue plasma (High Efficiency)."
    },
    system: {
        description: "The ratio of RMSSD (Vagal Power) to Mean RR (Heart Period). It measures the 'Gain' of the vagal brake.",
        mechanism: "Baroreflex Gain"
    },
    physics: {
        description: "Slope of the relationship between RSA magnitude and heart period.",
        equation: "VE = RMSSD / Mean_RR",
        variables: [
            { label: "High", value: "> 0.06 (Efficient)" },
            { label: "Low", value: "< 0.03 (Wasteful)" },
            { label: "Goal", value: "Maximize Yield" }
        ]
    },
    protocol: {
        target: "Blue Plasma",
        description: "Increase efficiency by slowing your breathing rate to 6 breaths/min. This maximizes the amplitude of the RSA wave without increasing heart rate.",
        tips: [
            "Breathe slower, not deeper.",
            "Reduce friction in the breath.",
            "Relax the muscles of the ribcage."
        ]
    }
  },
  readiness: {
    title: "Fractal Readiness",
    subtitle: "DFA Alpha-1 Complexity",
    icon: Gauge,
    color: "#2dd4bf", 
    concept: {
        description: "Is your energy system brittle or flowing? A score of 1.0 (Pink Noise) is the 'Goldilocks Zone'—stable yet adaptable. Too high is rigid; too low is random.",
        bullet: "Training when your score is 1.0 yields the highest gains with lowest injury risk."
    },
    system: {
        description: "Uses Detrended Fluctuation Analysis to measure the 'roughness' or self-similarity of the heart rate time series. Predicts systemic resilience.",
        mechanism: "Autonomic Homeostasis"
    },
    physics: {
        description: "Calculates the scaling exponent α of the fluctuation function F(n). Determines correlation properties of signal noise.",
        equation: "F(n) ∝ n^α",
        variables: [
            { label: "α = 0.5", value: "White Noise (Random/Exhausted)" },
            { label: "α = 1.0", value: "Pink Noise (Fractal/Healthy)" },
            { label: "α = 1.5", value: "Brown Noise (Rigid/Stressed)" }
        ]
    },
    protocol: {
        target: "Alpha ≈ 1.0 (Flow)",
        description: "If Rigid (>1.2): Shake out limbs, sigh, wiggle spine. If Chaotic (<0.8): Focus eyes, steady breath.",
        tips: [
            "Release control to lower rigidity.",
            "Engage focus to lower chaos.",
            "Light rhythmic movement induces 1/f scaling.",
            "Nature exposure improves fractal readiness."
        ]
    }
  },
  lens: {
    title: "Fragmentation Lens",
    subtitle: "Rhythm Continuity (PAS)",
    icon: Disc,
    color: "#ef4444", 
    concept: {
        description: "Is your rhythm smooth like a wave, or shattered like glass? Fragmentation happens when the heart changes direction too often (choppiness).",
        bullet: "Keep the lens clear. Cracks mean stress or arrhythmia."
    },
    system: {
        description: "Percentage of Alternating Segments (PAS). Measures how often the heart rate switches from accelerating to decelerating.",
        mechanism: "Vagal Withdrawal / Arrhythmia"
    },
    physics: {
        description: "Detection of non-harmonic reversals in the time series.",
        equation: "PAS = N_turns / (N-1)",
        variables: [
            { label: "Smooth", value: "< 10% (Flow)" },
            { label: "Crack", value: "> 30% (Noise)" },
            { label: "Shatter", value: "> 50% (AFib?)" }
        ]
    },
    protocol: {
        target: "Clear Glass",
        description: "To heal the cracks, you must smooth the breath. No jagged pauses. Create a perfect sine wave with your diaphragm.",
        tips: [
            "Connect inhale to exhale seamlessly.",
            "Remove the pause at the top of the breath.",
            "Imagine a rolling ocean wave."
        ]
    }
  },
  recursion: {
    title: "Harmonic Recursion",
    subtitle: "Golden Mean Resonance",
    icon: Infinity,
    color: "#818cf8", 
    concept: {
        description: "Nesting dolls of energy. When your heart harmonics align to the Golden Ratio (Phi), waves can collapse toward the center without losing energy (Implosion).",
        bullet: "This is the definition of love or 'centering'. Energy is gathered, not scattered."
    },
    system: {
        description: "Measures the phase-discipline of the heart's harmonic cascade. Coherent emotion creates a geometric series of frequencies that allows for non-destructive compression.",
        mechanism: "Phase Conjugation / Negentropy"
    },
    physics: {
        description: "Analyzes the ratio between the Fundamental frequency (f) and its first significant harmonic (f1). We look for a Geometric Series.",
        equation: "| f₁ / f - Φ | ≈ 0",
        variables: [
            { label: "Φ (Phi)", value: "1.618033... (Golden Ratio)" },
            { label: "f", value: "Fundamental Frequency" },
            { label: "f₁", value: "First Harmonic Overtone" }
        ]
    },
    protocol: {
        target: "Depth ≥ 2 (Implosive)",
        description: "Recursion is driven by emotion, not just mechanics. You need to feel a sense of centering, gratitude, or 'bliss' to trigger the Golden Mean.",
        tips: [
            "Shift focus from the head to the physical heart space.",
            "Smile internally to the heart.",
            "Feel appreciation for something specific.",
            "Visualize a golden spiral winding into your chest."
        ]
    }
  },
  horizon: {
    title: "Horizon of Memory",
    subtitle: "Long-Range Correlations",
    icon: History,
    color: "#a855f7", 
    concept: {
        description: "Does your heart remember? A healthy heart has 'Long Term Memory'—beats now are related to beats from minutes ago. Stress causes amnesia.",
        bullet: "Build a rolling landscape. Flat is random. Spiky is rigid."
    },
    system: {
        description: "Detrended Fluctuation Analysis (Alpha-2). Measures correlations over hundreds of beats. Indicates structural integrity.",
        mechanism: "Scale-Free Dynamics"
    },
    physics: {
        description: "Scaling exponent of the fluctuation function F(n) for large n.",
        equation: "F(n) ∝ n^α2",
        variables: [
            { label: "1.0", value: "1/f Noise (Healthy)" },
            { label: "0.5", value: "White Noise (Random)" },
            { label: "1.5", value: "Brown Noise (Rigid)" }
        ]
    },
    protocol: {
        target: "Rolling Hills (1.0)",
        description: "This metric takes time to build (5-10 mins). Establish a steady, sustainable rhythm and hold it. You are building a history.",
        tips: [
            "Maintain the rhythm.",
            "Do not check your phone.",
            "Let the mind wander but keep the breath steady."
        ]
    }
  },
  cepstrum: {
    title: "Internal Coherence",
    subtitle: "Cepstral Analysis",
    icon: Layers,
    color: "#facc15", 
    concept: {
        description: "Imagine shouting into a canyon. You hear your voice (the signal), but then you hear the echo returning. A strong echo (Gamnitude) means your body's rhythms are singing in harmony.",
        bullet: "A high score means your heartbeats are nesting perfectly inside each other."
    },
    system: {
        description: "Measures the 'Braiding' of the autonomic nervous system. When HRV locks into a recursive pattern, it creates a standing wave in the vascular system.",
        mechanism: "Implosive Capacitance"
    },
    physics: {
        description: "The Cepstrum is the Inverse FFT of the Log-Spectrum. It detects periodicity within the frequency spectrum itself.",
        equation: "C(q) = | IFFT( log( |FFT(x)| ) ) |",
        variables: [
            { label: "Gamnitude", value: "Echo Strength" },
            { label: "Quefrency", value: "Echo Timing (Seconds)" },
            { label: "Goal", value: "Maximize Gamnitude" }
        ]
    },
    protocol: {
        target: "Gamnitude > 0.30",
        description: "Move from 'Mechanical Breathing' to 'Resonant Breathing'. Create a clean, repeating echo in your nervous system.",
        tips: [
            "Slow your breath to exactly 6 breaths per minute.",
            "Eliminate the pause between inhale and exhale.",
            "Relax your tongue and jaw.",
            "Drop into sensation."
        ]
    }
  },
  mayer: {
    title: "Mayer Wave Resonance",
    subtitle: "0.10Hz Baroreflex Lock",
    icon: Radio,
    color: "#f97316", 
    concept: {
        description: "The blood pressure loop. When you breathe at 6 breaths per minute, your heart, breath, and blood pressure sync up into a single powerful rhythm.",
        bullet: "This is the 'Sweet Spot' of human physiology. Energy efficiency is maximized here."
    },
    system: {
        description: "Traube-Hering-Mayer waves are naturally occurring oscillations in the baroreflex feedback loop (~0.1Hz). Coherence amplifies this signal.",
        mechanism: "Baroreceptor Reflex"
    },
    physics: {
        description: "Spectral power integration in the Low Frequency band (0.04 - 0.15 Hz), specifically peaking at 0.10 Hz.",
        equation: "Res = ∫ P(f) df [0.07, 0.13] / Total_LF",
        variables: [
            { label: "0.10 Hz", value: "Resonant Frequency" },
            { label: "PSD", value: "Power Spectral Density" },
            { label: "Coherence", value: "Signal Purity %" }
        ]
    },
    protocol: {
        target: "Peak @ 0.10Hz",
        description: "You must lock your breath rate to exactly 10 seconds per cycle. This creates a mechanical resonance.",
        tips: [
            "Use the Breath Pacer module set to 5s Inhale / 5s Exhale.",
            "Do not pause at the top or bottom of the breath.",
            "Visualize the air moving all the way down to the belly.",
            "Keep volume normal; do not hyperventilate."
        ]
    }
  },
  hysteresis: {
    title: "Metabolic Hysteresis",
    subtitle: "Recovery Efficiency",
    icon: RotateCw,
    color: "#a855f7", 
    concept: {
        description: "The 'Lag' in your recovery. When you exercise, HR goes up and HRV goes down. When you stop, does HRV bounce back immediately? Or does it lag?",
        bullet: "A tight loop means fast recovery. A wide loop means 'Sympathetic Remnant' (Ghost Stress)."
    },
    system: {
        description: "Plots Heart Rate (Y) vs HRV (X) over the entire session. Hysteresis is the area between the stress curve (onset) and the recovery curve (offset).",
        mechanism: "Metabolite Clearance / Autonomic Refractory Period"
    },
    physics: {
        description: "Path dependence of the autonomic state vector. Measures the viscoelasticity of the nervous system.",
        equation: "Area = ∮ y dx",
        variables: [
            { label: "Y-Axis", value: "Cost (Heart Rate)" },
            { label: "X-Axis", value: "Resource (HRV)" },
            { label: "Area", value: "Recovery Debt" }
        ]
    },
    protocol: {
        target: "Tight Loop (Linear)",
        description: "To close the loop, you must actively 'Dump' the stress after exertion. Don't just sit there; actively downregulate.",
        tips: [
            "Use the 'Physiological Sigh' (Double inhale, long exhale).",
            "Shake the limbs to discharge tension.",
            "Visualize adrenaline leaving the blood.",
            "Return to resonant breathing (6 BPM) immediately."
        ]
    }
  },
  neuro: {
    title: "Neuro-Capacitance",
    subtitle: "Cognitive Reserve",
    icon: Brain,
    color: "#22d3ee", 
    concept: {
        description: "A force field for your mind. When you think too hard, the field contracts. When you enter flow, it expands (High HF).",
        bullet: "Keep the shield thick and Cyan."
    },
    system: {
        description: "Cognitive Load Index (CLI). Detects suppression of Vagal Tone (HF) in the absence of movement. Thinking burns HRV.",
        mechanism: "Cortical Inhibition of Vagus"
    },
    physics: {
        description: "Inverse relationship between HF power and mental effort. Corrected Equation: High Capacity = High Reserve.",
        equation: "Shield = HF_norm",
        variables: [
            { label: "High Load", value: "Thin Red Shield" },
            { label: "Flow", value: "Thick Cyan Shield" }
        ]
    },
    protocol: {
        target: "Thick Shield",
        description: "To recharge the shield, stop processing data. Switch from 'Thinking' to 'Sensing'.",
        tips: [
            "Soften your gaze (Peripheral Vision).",
            "Listen to ambient sounds.",
            "Feel your hands."
        ]
    }
  },
  lissajous: {
    title: "Phase-Lock Lissajous",
    subtitle: "Cardio-Pulmonary Coupling",
    icon: Infinity,
    color: "#22d3ee", 
    concept: {
        description: "The dance between Breath (X) and Heart Rate (Y). When they move perfectly together, they draw a circle. When out of sync, they draw a mess.",
        bullet: "We want a perfect, repeating circle or ellipse. This is 'Phase Locking'."
    },
    system: {
        description: "Plots mechanical respiration (Acc-X) against instantaneous heart rate (RR-Interval). Visualizes the phase delay between diaphragm movement and vagal response.",
        mechanism: "RSA Phase"
    },
    physics: {
        description: "Parametric plot of two oscillating systems. Coherence implies a stable phase relationship.",
        equation: "x(t)=Breath, y(t)=HRV",
        variables: [
            { label: "Circle", value: "90° Phase Shift (Standard)" },
            { label: "Line", value: "0° Phase Shift (Rare)" },
            { label: "Chaos", value: "No Coupling" }
        ]
    },
    protocol: {
        target: "Clean Ellipse",
        description: "Breathe in a continuous circle. No pauses. As you inhale, heart accelerates (Up/Right). As you exhale, it decelerates (Down/Left).",
        tips: [
            "Remove pauses at top/bottom of breath.",
            "Smooth transition from inhale to exhale.",
            "Watch the loop; try to trace same path twice.",
            "Relax abdomen."
        ]
    }
  },
  tuner: {
    title: "Planetary Tuner",
    subtitle: "Bio-Mirror Sonification",
    icon: Globe,
    color: "#06b6d4",
    concept: {
        description: "A psycho-acoustic feedback loop. We transposes your heart's rhythm up 5 octaves to 'sing' against the Earth's frequency (Schumann Resonance).",
        bullet: "If you are coherent, the filter opens, and the sound becomes clear. If stressed, it sounds muffled (underwater)."
    },
    system: {
        description: "Triple-Drone Matrix (Earth, Cosmic, Flow, Insight). Generates binaural beats by transposing infrasonic lattice frequencies up 5 octaves.",
        mechanism: "Harmonic Laddering"
    },
    physics: {
        description: "The 'Aperture' effect is driven by Spectral Coherence. High coherence opens a Low-Pass Filter (LPF) allowing high harmonics to pass.",
        equation: "Cutoff_Hz = 300 + (Coherence% * 150)",
        variables: [
            { label: "Low Coh", value: "Muffled (200Hz)" },
            { label: "High Coh", value: "Clear (15kHz)" },
            { label: "Driver", value: "Spectral Purity" }
        ]
    },
    protocol: {
        target: "Open the Aperture",
        description: "Do not try to 'hear' a specific pitch. Focus on making the sound brighter and clearer. Relax into the drone.",
        tips: [
            "If sound is muffled, slow down breath.",
            "Focus on the sensation of expansion.",
            "Let the high frequencies emerge naturally.",
            "Drift into the clear light."
        ]
    }
  },
  pulse: {
    title: "Pulse Rate",
    subtitle: "Ventricular Rate",
    icon: Heart,
    color: "#ef4444", 
    concept: {
        description: "The speed of the drum. How fast your engine is running. Lower resting pulse usually means a stronger, more efficient heart.",
        bullet: "Consistency is key. Erratic jumps indicate stress."
    },
    system: {
        description: "The number of ventricular contractions per minute. Modulated by the interplay of sympathetic (gas) and parasympathetic (brake) nerves.",
        mechanism: "SA Node Firing Rate"
    },
    physics: {
        description: "Inverse of the mean RR interval.",
        equation: "BPM = 60000 / Mean_RR(ms)",
        variables: [
            { label: "BPM", value: "Beats Per Minute" },
            { label: "RR", value: "Inter-beat Interval" },
            { label: "Hz", value: "Frequency (1 Hz = 60 BPM)" }
        ]
    },
    protocol: {
        target: "Stable Resting Rate",
        description: "To lower your pulse, you need to extend the 'Brake' (Exhale). The heart naturally slows down when you breathe out.",
        tips: [
            "Extend exhalations (e.g. 4s In, 8s Out).",
            "Cool body temperature.",
            "Lie down to reduce gravitational load.",
            "Close eyes to reduce sensory input."
        ]
    },
  },
  pyramid: {
    title: "Pyramid of Resilience",
    subtitle: "Geometric Stability",
    icon: Triangle,
    color: "#22c55e", 
    concept: {
        description: "The shape of your stability. A tall, thin needle is unstable (Stress). A wide, flat pyramid is unshakeable (Resilience).",
        bullet: "Build a Giza, not an Obelisk."
    },
    system: {
        description: "Geometric analysis of the RR histogram. TINN (Width) vs HTI (Height).",
        mechanism: "Histogram Topology"
    },
    physics: {
        description: "Triangular Interpolation of NN intervals.",
        equation: "HTI = Total / Peak",
        variables: [
            { label: "Width", value: "Resilience (TINN)" },
            { label: "Height", value: "Stress (1/HTI)" }
        ]
    },
    protocol: {
        target: "Wide Base",
        description: "Widen the distribution by breathing deeply. This pushes heart rate lower on exhale and higher on inhale, broadening the base.",
        tips: [
            "Maximize Respiratory Sinus Arrhythmia.",
            "Deep, full breaths.",
            "Relax into the exhale."
        ]
    },
  },
  ecg: {
    title: "Raw ECG",
    subtitle: "Electrocardiogram",
    icon: Activity,
    color: "#22c55e", 
    concept: {
        description: "The spark of life. This is the raw electricity moving through your heart muscle. The shape tells the story.",
        bullet: "We look for a clean, sharp spike (R-wave) and a quiet baseline."
    },
    system: {
        description: "Visualizes the depolarization wave moving through the atria and ventricles. 130Hz sampling rate from Polar H10.",
        mechanism: "Myocardial Depolarization"
    },
    physics: {
        description: "Voltage potential over time. Measured in millivolts (mV).",
        equation: "V(t) = Φ_body(t)",
        variables: [
            { label: "P-Wave", value: "Atrial Contraction" },
            { label: "QRS", value: "Ventricular Contraction" },
            { label: "T-Wave", value: "Reset (Repolarization)" }
        ]
    },
    protocol: {
        target: "Clean Waveform",
        description: "The ECG should show distinct, sharp spikes (R-waves). If the line is jagged, there is noise.",
        tips: [
            "Relax chest muscles.",
            "Move electronic devices away (EMF).",
            "Ensure skin is moist under strap.",
            "Sit upright and still."
        ]
    }
  },
  recurrence: {
    title: "Recurrence Texture",
    subtitle: "RQA & Determinism",
    icon: Grid,
    color: "#facc15", 
    concept: {
        description: "A map of your heart's memories. Patterns reveal hidden order. You want long diagonal lines (rhythm), not solid blocks (rigidity).",
        bullet: "Diagonals = Rhythm. Squares = Stuck. Dust = Chaos."
    },
    system: {
        description: "Recurrence Quantification Analysis (RQA). Detects hidden deterministic structures in non-stationary signals.",
        mechanism: "Phase Space Topology"
    },
    physics: {
        description: "Plotting a dot at (i, j) if embedded state vectors x_i and x_j (m = 10 consecutive RR intervals) are closer than ε = √m·SD. DET and LAM are judged against shuffled surrogates.",
        equation: "R_ij = Θ(ε - ||x_i - x_j||)",
        variables: [
            { label: "%REC", value: "Recurrence Rate" },
            { label: "%DET", value: "Determinism (diagonal lines)" },
            { label: "%LAM", value: "Laminarity (vertical lines)" },
            { label: "TT", value: "Trapping Time" },
            { label: "Lmax", value: "Longest Diagonal" }
        ]
    },
    protocol: {
        target: "Periodic Texture (Cyan Diagonals)",
        description: "Breathe rhythmically to create diagonals. Avoid holding breath (blocks).",
        tips: [
            "Use the Breath Pacer.",
            "Watch diagonals build over a minute or two.",
            "Maintain steady rhythm."
        ]
    }
  },
  timer: {
    title: "Repolarization Timer",
    subtitle: "QTc Safety Interval",
    icon: Clock,
    color: "#ef4444", 
    concept: {
        description: "Your heart's recharge clock. If it takes too long to recharge between beats, you are at risk. The timer must reset before the Red Zone.",
        bullet: "Keep it in the Green (<440ms)."
    },
    system: {
        description: "QT Interval corrected for Heart Rate (Bazett's Formula). Measures ventricular repolarization time.",
        mechanism: "Ion Channel Kinetics"
    },
    physics: {
        description: "Time from Q wave start to T wave end, normalized to 60bpm.",
        equation: "QTc = QT / √RR",
        variables: [
            { label: "QT", value: "Raw Interval" },
            { label: "RR", value: "Beat Duration" },
            { label: "Limit", value: "> 10μV is Risk" }
        ]
    },
    protocol: {
        target: "< 440ms",
        description: "Long QTc is often stress-induced. Cooling down helps.",
        tips: [
            "Lower heart rate.",
            "Reduce sympathetic stimulants (caffeine/stress).",
            "Cool body temp."
        ]
    }
  },
  seismic: {
    title: "Seismic Spectrogram",
    subtitle: "Z-Axis Thoracic Resonance",
    icon: Activity,
    color: "#f97316", 
    concept: {
        description: "Your chest wall vibrates like a drum skin with every heartbeat. We visualize these micro-earthquakes to detect mechanical efficiency.",
        bullet: "Clean, sharp snaps mean healthy valves."
    },
    system: {
        description: "High-frequency FFT of the Z-Axis accelerometer (200Hz). Detects 'Lub-Dub' (S1/S2) mechanical sounds as physical vibrations.",
        mechanism: "Phonocardiography via Accelerometry"
    },
    physics: {
        description: "Spectral density of the Z-axis acceleration vector. Highlights frequencies > 20Hz associated with valve snaps.",
        equation: "S(f) = |FFT(Acc_Z)|²",
        variables: [
            { label: "S1", value: "Mitral/Tricuspid" },
            { label: "S2", value: "Aortic/Pulmonic" },
            { label: "Murmur", value: "Turbulent Flow" }
        ]
    },
    protocol: {
        target: "Crisp High-Freq Bands",
        description: "To clear the signal, relax the pectoral muscles. Chanting 'Om' creates a massive resonance band at ~130Hz.",
        tips: [
            "Relax chest wall completely.",
            "Chant low 'Om' to see resonance.",
            "Hold breath to remove resp noise.",
            "Press sensor firmly against sternum."
        ]
    }
  },
  skew: {
    title: "Skewness Topology",
    subtitle: "Statistical Terrain",
    icon: Sigma,
    color: "#0ea5e9", 
    concept: {
        description: "The landscape of your heart rhythm. Are you leaning forward (anxiety) or leaning back (relaxation)?",
        bullet: "We want a rolling landscape, not a spike."
    },
    system: {
        description: "3rd and 4th Moments of the distribution. Skewness (Asymmetry) and Kurtosis (Peakedness).",
        mechanism: "Statistical Moments"
    },
    physics: {
        description: "Shape analysis of the probability density function.",
        equation: "γ = E[(x-μ)³] / σ³",
        variables: [
            { label: "Skew", value: "Lean Direction" },
            { label: "Kurt", value: "Spike Sharpness" }
        ]
    },
    protocol: {
        target: "Rolling Hills",
        description: "High Kurtosis (Spike) means rigid rhythm. Breathe to flatten the hills.",
        tips: [
            "Breathe dynamically.",
            "Allow variation.",
            "Avoid metronomic pacing."
        ]
    }
  },
  somatic: {
    title: "Somatic Core",
    subtitle: "Toroidal Field Generator",
    icon: Move,
    color: "#06b6d4", 
    concept: {
        description: "Your body as a magnet. Tension creates 'static' in your field. Flow creates a smooth, doughnut-shaped energy field (Torus).",
        bullet: "We want Flow (Cyan), not Tension (Red)."
    },
    system: {
        description: "Uses accelerometer to detect micro-movements. 'Jerk' (sudden changes in acceleration) indicates sympathetic tension.",
        mechanism: "Proprioception / Muscle Tone"
    },
    physics: {
        description: "Third derivative of position. High Jerk indicates a non-differentiable (jagged) movement path.",
        equation: "Jerk = d(Acceleration) / dt",
        variables: [
            { label: "Acc", value: "Acceleration Vector" },
            { label: "Jerk", value: "Change in Accel" },
            { label: "Torus", value: "Field Topology" }
        ]
    },
    protocol: {
        target: "Score > 90% (Tuned)",
        description: "Stillness is the key. Any physical fidgeting creates 'noise'.",
        tips: [
            "Plant feet firmly on ground.",
            "Rest hands in lap, palms open.",
            "Relax shoulders away from ears.",
            "Imagine spine is a column of light."
        ]
    }
  },
  noise: {
    title: "Somatic Noise Floor",
    subtitle: "Stillness Horizon",
    icon: Waves,
    color: "#22d3ee", 
    concept: {
        description: "The stillness of a mountain lake. We detect the tiniest shivers (micro-tremors) in your muscles. True power requires a quiet base.",
        bullet: "Can you be so still that the sensor reads zero?"
    },
    system: {
        description: "High-pass filtering of Z-axis accelerometer data to isolate non-voluntary muscle fasciculations (10-30Hz).",
        mechanism: "Muscle Fasciculation / Postural Tone"
    },
    physics: {
        description: "Variance of the acceleration signal above the respiratory band.",
        equation: "Noise = σ( HighPass( Acc_z ) )",
        variables: [
            { label: "Band", value: "> 10 Hz" },
            { label: "Unit", value: "g (Gravity)" },
            { label: "Floor", value: "< 0.005g" }
        ]
    },
    protocol: {
        target: "Floor < 0.005g",
        description: "Become a statue. Visualize your body turning to water.",
        tips: [
            "Scan body for micro-tension.",
            "Relax tongue and eyes.",
            "Ground through sit bones.",
            "Do not hold breath; hold body."
        ]
    }
  },
  spectral: {
    title: "Spectral Coherence",
    subtitle: "Frequency Domain Power",
    icon: Activity,
    color: "#a855f7", 
    concept: {
        description: "The equalizer of your nervous system. Balancing the Bass (Sympathetic) and the Treble (Parasympathetic).",
        bullet: "Coherence happens when all energy focuses into one single, powerful peak."
    },
    system: {
        description: "Decomposes HRV into component frequencies. High Coherence indicates Sympathetic and Parasympathetic systems working in unison.",
        mechanism: "Power Spectral Density (PSD)"
    },
    physics: {
        description: "Fast Fourier Transform (FFT) of the RR-interval tachogram.",
        equation: "Coherence = Peak_Integral / (LF + HF)",
        variables: [
            { label: "LF", value: "Low Frequency" },
            { label: "HF", value: "High Frequency" },
            { label: "FFT", value: "Fast Fourier Transform" }
        ]
    },
    protocol: {
        target: "Coherence > 50%",
        description: "Coherence is 'Laser Focus'. Concentrate all physiological energy into a single frequency (0.1Hz).",
        tips: [
            "Use one-pointed concentration.",
            "Fix gaze on a single point.",
            "Eliminate distractions.",
            "Make breath rhythmic."
        ]
    }
  },
  lorenz: {
    title: "Takens Phase-Space Attractor",
    subtitle: "Delay Embedding & Nonlinear Tests",
    icon: Orbit,
    color: "#22d3ee",
    concept: {
        description: "The shape of your heart rhythm. Each dot is three heartbeats in a row. Slow, even breathing draws the dots into a loop; ordinary rest spreads them into a soft cloud.",
        bullet: "A loop means one steady rhythm is leading your heart. A cloud is normal at rest."
    },
    system: {
        description: "Rebuilds the hidden dynamics of heart-rate control from the beat series alone by plotting each interval against delayed copies of itself.",
        mechanism: "Delay-Coordinate Reconstruction (m = 3, τ by mutual information)"
    },
    physics: {
        description: "Correlation dimension D₂ (Grassberger–Procaccia with a Theiler window), nearest-neighbour prediction error, Rosenstein divergence rate, and a 19-surrogate IAAFT rank test. Finite-sample estimates from 64–256 beats: D₂ is capped at 3 and noise reads about 2.6–2.7.",
        equation: "C(r) ∝ r^D₂ ,  X(n) = [RR(n), RR(n+τ), RR(n+2τ)]",
        variables: [
            { label: "D₂", value: "1 = loop, 3 = space-filling cloud" },
            { label: "τ", value: "Delay in beats (first AMI minimum)" },
            { label: "p", value: "Surrogate rank test; 0.05 = more predictable than all 19 look-alikes" }
        ]
    },
    protocol: {
        target: "Loop during paced breathing (D₂ below 1.6)",
        description: "Use it to see entrainment happen, not as a score to maximise. A cloud at rest is healthy.",
        tips: [
            "Breathe at about six breaths per minute.",
            "Freeze a baseline, change your breathing, then compare.",
            "A passed surrogate test means 'not filtered noise', not proof of chaos."
        ]
    },
  },
  telemetry: {
    title: "System Telemetry",
    subtitle: "Hardware Health",
    icon: Battery,
    color: "#64748b", 
    concept: {
        description: "The health of your sensor. Low battery or weak signal creates 'Noise' that looks like chaos.",
        bullet: "Keep the battery high and the strap tight."
    },
    system: {
        description: "Raw Bluetooth Low Energy (BLE) services for Battery, RSSI, and Temperature.",
        mechanism: "Hardware Diagnostics"
    },
    physics: {
        description: "Voltage and Signal-to-Noise Ratio (SNR).",
        equation: "RSSI (dBm)",
        variables: [
            { label: "> -60dBm", value: "Excellent" },
            { label: "< -90dBm", value: "Packet Loss" },
            { label: "Temp", value: "Internal °C" }
        ]
    },
    protocol: {
        target: "Batt > 20%",
        description: "Signal artifacts increase exponentially as battery drops below 15%.",
        tips: [
            "Wash strap regularly.",
            "Unsnap sensor when not in use.",
            "Keep phone within 2m."
        ]
    }
  },
  alternans: {
    title: "T-Wave Alternans",
    subtitle: "Electrical Instability",
    icon: AlertTriangle,
    color: "#ef4444", 
    concept: {
        description: "Does your heart recharge to the exact same level every beat? If it alternates (Strong-Weak), it's a sign of instability.",
        bullet: "We want ZERO alternation. Consistency is safety."
    },
    system: {
        description: "Microvolt deviations in T-Wave amplitude between even and odd beats. Precursor to arrhythmia.",
        mechanism: "Repolarization Dispersion"
    },
    physics: {
        description: "Magnitude of period-doubling bifurcation in repolarization.",
        equation: "V_alt = | T_even - T_odd |",
        variables: [
            { label: "T-Wave", value: "Recharge Phase" },
            { label: "μV", value: "Microvolts" },
            { label: "Limit", value: "> 10μV is Risk" }
        ]
    },
    protocol: {
        target: "< 5 µV",
        description: "Alternans appear when heart rate exceeds recovery limit. Slow down immediately.",
        tips: [
            "Stop high-intensity exertion.",
            "Engage long, slow exhalations.",
            "Cool body temperature."
        ]
    }
  },
  strata: {
    title: "The Chrono-Strata",
    subtitle: "Wavelet Decomposition",
    icon: Layers,
    color: "#f97316", 
    concept: {
        description: "A geological survey of your heart's energy. Is the energy on the surface (Noise) or deep in the magma (Rhythm)?",
        bullet: "We want a quiet grey surface and a strong orange QRS core."
    },
    system: {
        description: "Orthonormal Haar Discrete Wavelet Transform on ~4 s of raw ECG. Octave bands follow the sample rate and are grouped into Surface (EMG), QRS core, QRS–T slope and slow baseline strata.",
        mechanism: "Multi-Resolution Analysis"
    },
    physics: {
        description: "Energy distribution across Haar wavelet scales (Parseval energy shares).",
        equation: "E_j = Σ |d_j,k|²",
        variables: [
            { label: "Surface (D1–D2)", value: "16–65 Hz @130 Hz (EMG)" },
            { label: "QRS core (D3)", value: "8–16 Hz" },
            { label: "Slope (D4–D5)", value: "2–8 Hz (QRS–T)" },
            { label: "Slow (A5)", value: "0–2 Hz (baseline)" }
        ]
    },
    protocol: {
        target: "Deep Blue Core",
        description: "Relaxed muscles shrink the grey surface layer; stillness and a snug strap keep the blue baseline layer from dominating.",
        tips: [
            "Stop all physical movement.",
            "Breathe rhythmically.",
            "Ground yourself."
        ]
    }
  },
  entropy: {
    title: "The Entropy Engine",
    subtitle: "System Complexity",
    icon: Atom,
    color: "#a855f7", 
    concept: {
        description: "Is your heart a crystal (rigid) or a gas (adaptable)? Life requires chaos. A perfectly regular heart is pathology.",
        bullet: "We want a cloud of gas, not a grid of ice."
    },
    system: {
        description: "Sample Entropy (SampEn) measures unpredictability. Higher entropy correlates with health.",
        mechanism: "Information Theory"
    },
    physics: {
        description: "Negative natural log of conditional probability.",
        equation: "SampEn = -ln(A/B)",
        variables: [
            { label: "High", value: "Complex/Healthy" },
            { label: "Low", value: "Rigid/Stressed" },
            { label: "Zero", value: "Periodic/Dead" }
        ]
    },
    protocol: {
        target: "Gas State (>1.2)",
        description: "Don't try to control the beat. Let go. Allow natural micro-variations.",
        tips: [
            "Release control.",
            "Trust the body.",
            "Do not force the breath."
        ]
    }
  },
  kundalini: {
    title: "The Kundalini Pendulum",
    subtitle: "Resonant Spinal Sway",
    icon: Move,
    color: "#a855f7", 
    concept: {
        description: "The spine is a flexible rod. When you breathe rhythmically, it naturally sways like a pendulum.",
        bullet: "Unlock the spine to unlock the flow."
    },
    system: {
        description: "Detects low-frequency lateral oscillation (Y-Axis) of the torso.",
        mechanism: "Craniosacral Rhythm"
    },
    physics: {
        description: "Spectral peak analysis of Y-axis accelerometer data.",
        equation: "f_sway = Peak( FFT( Acc_y ) )",
        variables: [
            { label: "Axis", value: "Y (Lateral)" },
            { label: "Target", value: "0.10 Hz" },
            { label: "Type", value: "Harmonic Motion" }
        ]
    },
    protocol: {
        target: "Sway ≈ 0.1Hz",
        description: "Allow a subtle, imperceptible rocking motion. Do not force it.",
        tips: [
            "Soften hips and sit bones.",
            "Feel breath moving up/down spine.",
            "Release lower back."
        ]
    }
  },
  sonic: {
    title: "The Sonic Mirror",
    subtitle: "Vocal Entrainment",
    icon: Mic2,
    color: "#22c55e", 
    concept: {
        description: "Your voice can massage your heart. By humming at a low frequency, you vibrate the Vagus Nerve and chest cavity.",
        bullet: "Hum until the bars turn green."
    },
    system: {
        description: "Real-time FFT of microphone input. Low-frequency humming (100-130Hz) maximizes nitric oxide.",
        mechanism: "Vagal Nerve Stimulation (VNS)"
    },
    physics: {
        description: "Audio spectrum analysis focusing on fundamental pitch.",
        equation: "f_voice ≈ n * f_heart",
        variables: [
            { label: "130 Hz", value: "Chest Resonance" },
            { label: "Om", value: "Mantra" },
            { label: "Vagus", value: "Vocal Cords" }
        ]
    },
    protocol: {
        target: "Resonant Hum",
        description: "Take a deep breath and let out a long, low 'Vooooo' sound.",
        tips: [
            "Keep lips barely touching.",
            "Direct sound into heart.",
            "Make exhale audible."
        ]
    }
  },
  vector: {
    title: "The Vector of Alignment",
    subtitle: "Postural Geometry",
    icon: Compass,
    color: "#3b82f6", 
    concept: {
        description: "Is your antenna straight? We measure the angle of your chest to ensure your diaphragm is free to move.",
        bullet: "Stack the bones to float the muscles."
    },
    system: {
        description: "3-Axis Tilt Sensing. Calculates gravity vector relative to sensor plane.",
        mechanism: "Proprioception"
    },
    physics: {
        description: "Trigonometric calculation of Z-axis vector.",
        equation: "θ = arccos( g_z / |g| )",
        variables: [
            { label: "θ", value: "Tilt Angle" },
            { label: "g", value: "Gravity Vector" },
            { label: "Ideal", value: "0° (Vertical)" }
        ]
    },
    protocol: {
        target: "Tilt < 5°",
        description: "Imagine a string pulling the crown of your head upward.",
        tips: [
            "Lift sternum slightly.",
            "Tuck chin.",
            "Elongate neck.",
            "Drop shoulders."
        ]
    }
  },
  tide: {
    title: "Thoracic Tide",
    subtitle: "Mechanical Respiration",
    icon: Wind,
    color: "#22d3ee", 
    concept: {
        description: "Your chest is like the tide. It rises and falls. We measure the physical tilt of your chest.",
        bullet: "Smooth, deep waves indicate relaxed nervous system."
    },
    system: {
        description: "Mechanical detection of respiratory rate via accelerometer tilt. Compares movement to RSA.",
        mechanism: "Thoracic Expansion"
    },
    physics: {
        description: "Low-pass filter of X-Axis accelerometer data.",
        equation: "Resp = LowPass( Acc_x )",
        variables: [
            { label: "Tilt", value: "X-Axis" },
            { label: "Rate", value: "CPM" },
            { label: "Depth", value: "Amplitude" }
        ]
    },
    protocol: {
        target: "6 Breaths/Min",
        description: "Expand the ribcage laterally (to sides) as well as forward.",
        tips: [
            "Breathe into back of lungs.",
            "Feel strap tighten.",
            "Keep spine straight."
        ]
    }
  },
  zeropoint: {
    title: "Zero-Point Vacuum",
    subtitle: "Somatic Stillness",
    icon: FlaskConical,
    color: "#facc15", 
    concept: {
        description: "The silence between the beats. The absolute stillness where the Mind (Electrical) and Body (Mechanical) align.",
        bullet: "We measure how 'quiet' your heart is when resting."
    },
    system: {
        description: "Analyzes noise floor during diastole. High 'Refraction' means noise is preventing connection.",
        mechanism: "Dielectric Capacitance"
    },
    physics: {
        description: "Standard Deviation of ECG and Accelerometer signals during quiet period. *Modified to account for Hardware Truth.*",
        equation: "Vacuum = Stability(RR) * Stillness(Acc)",
        variables: [
            { label: "σ", value: "Std Dev (Noise)" },
            { label: "T-P", value: "Isoelectric Silence" },
            { label: "Refraction", value: "Noise Index" }
        ]
    },
    protocol: {
        target: "Refraction < 10",
        description: "To access Zero Point, relax physical heart muscle and skeletal muscles completely.",
        tips: [
            "Focus on silence BETWEEN beats.",
            "Drop pelvic floor.",
            "Ensure strap is tight.",
            "Stillness is key."
        ]
    }
  }
};

export function getModuleInfoRecord(moduleId: string): MetricInfoData | undefined {
  return MODULE_DATA[moduleId];
}

/** Plain-language summary shown first in the docs window when the global lens is Intuitive. */
const IntuitiveInfoSummary: React.FC<{ moduleId: string; color: string; mode: any }> = ({ moduleId, color, mode }) => {
  const plain = getModuleLaymanExplanation(moduleId);
  const copy = getModuleIntuitiveCopy(moduleId);
  return (
    <div className="rounded-2xl border p-5 space-y-4" style={{ borderColor: `${color}55`, backgroundColor: `${color}0d` }}>
      <span className={`text-[10px] font-bold uppercase tracking-[0.2em] ${mode.muted}`}>In plain words</span>
      <p className={`text-base leading-relaxed ${mode.text}`}>{plain.body}</p>
      {copy && (
        <ol className={`list-decimal pl-5 space-y-1 text-sm ${mode.text}`}>
          {copy.howTo.steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      )}
      <p className={`text-sm ${mode.muted}`}>{plain.takeaway.replace(/^Intuitive cue:\s*/, '')}</p>
      <p className={`text-[11px] ${mode.muted}`}>The tabs below go into the science behind it.</p>
    </div>
  );
};

export const ModuleInfo: React.FC<Props> = ({ moduleId, onClose, theme, mode }) => {
  // If opening a specific module, default to that. If 'info', we start in MENU mode (currentId = null).
  const [currentId, setCurrentId] = useState<string | null>(moduleId === 'info' ? null : moduleId);
  const [activeTab, setActiveTab] = useState<InfoLevel>('CONCEPT');
  const { globalLens } = useContext(GlobalLensContext);
  const isIntuitive = globalLens === 'INTUITIVE';

  // Sync if prop changes externally while open
  useEffect(() => {
      if (moduleId === 'info') setCurrentId(null);
      else if (moduleId !== 'diagnostics') setCurrentId(moduleId);
  }, [moduleId]);

  // DIAGNOSTICS MATRIX (Special Case)
  if (moduleId === 'diagnostics') {
      return (
          <div className={`flex flex-col h-[92vh] relative ${mode.modalBg}`}>
              <div className="flex-1 overflow-hidden">
                  <DiagnosticsInfo mode={mode} theme={theme} onClose={onClose} />
              </div>
          </div>
      );
  }

  // --- SYSTEM GUIDE (The Manual) ---
  // If we are in "info" mode and haven't selected a specific module yet
  if (!currentId) {
      return (
          <div className="flex flex-col h-full relative">
              <div className={`p-6 border-b ${mode.modalBorder} ${mode.modalBg} flex justify-between items-center sticky top-0 z-20 backdrop-blur-md`}>
                  <div className="flex items-center gap-3">
                      <BookOpen className="text-purple-400" size={24} />
                      <div>
                          <h2 className={`text-xl font-bold uppercase tracking-widest ${mode.text}`}>System Guide</h2>
                          <p className={`text-[10px] ${mode.muted} uppercase tracking-wider`}>The he'ART Protocol v2.0</p>
                      </div>
                  </div>
                  <button type="button" aria-label="Close System Guide" onClick={onClose} className={`p-2 rounded-full hover:bg-slate-500/10 ${mode.muted} hover:${mode.text} transition-colors`}><X size={20}/></button>
              </div>
              
              <div className="flex-1 overflow-y-auto p-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {Object.entries(MODULE_DATA).map(([key, data]) => (
                          <button 
                              key={key} 
                              onClick={() => setCurrentId(key)}
                              className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.card} hover:border-opacity-50 transition-all text-left group flex items-start gap-4 hover:scale-[1.02]`}
                              style={{ borderColor: `${data.color}30` }}
                          >
                              <div className={`p-3 rounded-lg shrink-0`} style={{ backgroundColor: `${data.color}15`, color: data.color }}>
                                  <data.icon size={20} />
                              </div>
                              <div className="min-w-0 flex-1">
                                  <h3 className={`text-sm font-bold ${mode.text} group-hover:text-${data.color} transition-colors uppercase tracking-wider break-words`}>{(isIntuitive && getModuleIntuitiveCopy(key)?.title) || data.title}</h3>
                                  <p className={`text-[10px] ${mode.muted} mt-1 leading-relaxed break-words`}>{data.subtitle}</p>
                              </div>
                          </button>
                      ))}
                  </div>
                  
                  <div className="mt-12 text-center opacity-40">
                      <p className="text-[10px] uppercase tracking-widest font-mono">End of Index</p>
                  </div>
              </div>
          </div>
      );
  }

  // --- MODULE DETAIL VIEW ---
  const data = MODULE_DATA[currentId];
  if (!data) {
      return (
          <div className={`p-8 space-y-4 ${mode.modalBg}`}>
              <div className="flex items-center justify-between">
                  <h2 className={`text-lg font-bold uppercase tracking-wider ${mode.text}`}>{currentId}</h2>
                  <button type="button" aria-label="Close System Guide" onClick={onClose} className={`p-2 rounded-full hover:bg-slate-500/10 ${mode.muted}`}>
                      <X size={20} />
                  </button>
              </div>
              <p className={`text-sm ${mode.subtext}`}>
                  Documentation for this instrument is available inside the System Guide index.
              </p>
              <button
                  type="button"
                  onClick={() => setCurrentId(null)}
                  className="px-3 py-1.5 rounded-lg border border-cyan-500/40 text-xs font-mono text-cyan-400 hover:bg-cyan-500/10"
              >
                  Open Full System Guide
              </button>
          </div>
      );
  }

  return (
    <div className="flex flex-col h-full relative">
       {/* Header */}
       <div className={`p-8 pb-0 ${mode.modalBg}`}>
          <div className="flex justify-between items-start mb-6">
              <div className="flex items-center gap-4">
                  {/* Back Button (Only if came from Menu) */}
                  {moduleId === 'info' && (
                      <button onClick={() => setCurrentId(null)} className={`p-2 rounded-full hover:bg-slate-500/10 ${mode.muted} hover:${mode.text} transition-colors mr-2 border ${mode.modalBorder}`}>
                          <ArrowLeft size={16} />
                      </button>
                  )}
                  
                  <div className={`p-4 rounded-2xl bg-opacity-10 border border-opacity-20`} style={{ backgroundColor: `${data.color}10`, borderColor: data.color }}>
                      <data.icon size={32} style={{ color: data.color }} />
                  </div>
                  <div>
                      <h2 className={`text-2xl font-black uppercase tracking-tight ${mode.text}`}>{(isIntuitive && getModuleIntuitiveCopy(currentId)?.title) || data.title}</h2>
                      <span className={`text-xs font-bold uppercase tracking-widest ${mode.muted}`}>{isIntuitive ? getModuleLaymanExplanation(currentId).title : data.subtitle}</span>
                  </div>
              </div>
              <button type="button" aria-label="Close System Guide" onClick={onClose} className={`p-2 rounded-full hover:bg-slate-500/10 ${mode.muted} hover:${mode.text} transition-colors`}>
                  <X size={24} />
              </button>
          </div>

          {/* Tabs */}
          <div className="grid grid-cols-2 md:flex md:gap-8 border-b border-slate-500/20">
              {(['CONCEPT', 'SYSTEM', 'PHYSICS', 'PROTOCOL'] as InfoLevel[]).map(tab => (
                  <button
                      key={tab}
                      onClick={() => setActiveTab(tab)}
                      className={`py-3 md:py-0 md:pb-4 text-[10px] font-bold uppercase tracking-[0.2em] transition-all relative whitespace-nowrap text-center md:text-left ${
                          activeTab === tab ? mode.text : mode.muted
                      }`}
                  >
                      {tab}
                      {activeTab === tab && (
                          <div className="absolute bottom-0 left-0 right-0 h-0.5" style={{ backgroundColor: data.color }} />
                      )}
                  </button>
              ))}
          </div>
       </div>

       {/* Content */}
       <div className="flex-1 overflow-y-auto p-8">
           <div className={`max-w-3xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500`}>

               {isIntuitive && <IntuitiveInfoSummary moduleId={currentId} color={data.color} mode={mode} />}

               {activeTab === 'CONCEPT' && (
                   <div className="space-y-6">
                       <p className={`text-lg md:text-xl font-medium leading-relaxed ${mode.text}`}>
                           {data.concept.description}
                       </p>
                       <div className={`p-6 rounded-2xl border ${mode.modalBorder} bg-opacity-50 ${mode.iconBg} flex gap-4`}>
                           <div className="shrink-0 mt-1">
                               <CheckCircle2 size={20} style={{ color: data.color }} />
                           </div>
                           <div>
                               <span className={`text-[10px] font-bold uppercase tracking-widest ${mode.muted} block mb-2`}>The Goal</span>
                               <p className={`text-sm ${mode.subtext}`}>{data.concept.bullet}</p>
                           </div>
                       </div>
                   </div>
               )}

               {activeTab === 'SYSTEM' && (
                   <div className="space-y-6">
                       <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                           <div className={`p-6 rounded-2xl border ${mode.modalBorder} ${mode.card}`}>
                               <span className={`text-[10px] font-bold uppercase tracking-widest ${mode.muted} block mb-3`}>Architecture</span>
                               <p className={`text-sm leading-relaxed ${mode.subtext}`}>{data.system.description}</p>
                           </div>
                           <div className={`p-6 rounded-2xl border ${mode.modalBorder} ${mode.card}`}>
                               <span className={`text-[10px] font-bold uppercase tracking-widest ${mode.muted} block mb-3`}>Mechanism</span>
                               <div className="flex items-center gap-3">
                                   <Cpu size={20} style={{ color: data.color }} />
                                   <span className={`text-sm font-bold ${mode.text}`}>{data.system.mechanism}</span>
                               </div>
                           </div>
                       </div>
                   </div>
               )}

               {activeTab === 'PHYSICS' && (
                   <div className="space-y-8">
                       <div className={`p-8 rounded-2xl ${mode.iconBg} border ${mode.modalBorder} font-mono text-center`}>
                           <span className={`text-xs ${mode.muted} block mb-4 uppercase tracking-widest`}>Equation</span>
                           <code className={`text-lg md:text-xl ${mode.text}`}>{data.physics.equation}</code>
                       </div>
                       <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                           <div className="space-y-4">
                               <span className={`text-[10px] font-bold uppercase tracking-widest ${mode.muted}`}>Variables</span>
                               <div className="space-y-2">
                                   {data.physics.variables.map((v, i) => (
                                       <div key={i} className={`flex justify-between items-center p-3 rounded-lg border ${mode.modalBorder} ${mode.iconBg}`}>
                                           <span className={`text-xs font-mono font-bold`} style={{ color: data.color }}>{v.label}</span>
                                           <span className={`text-xs ${mode.subtext}`}>{v.value}</span>
                                       </div>
                                   ))}
                               </div>
                           </div>
                           <div>
                               <span className={`text-[10px] font-bold uppercase tracking-widest ${mode.muted} block mb-4`}>Theory</span>
                               <p className={`text-sm leading-relaxed ${mode.subtext}`}>{data.physics.description}</p>
                           </div>
                       </div>
                   </div>
               )}

               {activeTab === 'PROTOCOL' && (
                   <div className="space-y-8">
                       <div className={`p-6 rounded-2xl border-l-4 ${mode.card}`} style={{ borderLeftColor: data.color }}>
                           <div className="flex justify-between items-center mb-2">
                               <span className={`text-[10px] font-bold uppercase tracking-widest ${mode.muted}`}>Target State</span>
                               <Target size={16} style={{ color: data.color }} />
                           </div>
                           <h3 className={`text-xl font-bold ${mode.text}`}>{data.protocol.target}</h3>
                       </div>
                       
                       <p className={`text-sm leading-relaxed ${mode.subtext}`}>
                           {data.protocol.description}
                       </p>

                       <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                           {data.protocol.tips.map((tip, i) => (
                               <div key={i} className={`p-4 rounded-xl border ${mode.modalBorder} ${mode.iconBg} flex items-start gap-3`}>
                                   <div className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5`} style={{ backgroundColor: `${data.color}20` }}>
                                       <span className={`text-[10px] font-bold`} style={{ color: data.color }}>{i+1}</span>
                                   </div>
                                   <p className={`text-xs ${mode.subtext}`}>{tip}</p>
                               </div>
                           ))}
                       </div>
                   </div>
               )}

           </div>
       </div>
    </div>
  );
};
