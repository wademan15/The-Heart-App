
import React, { useState, useEffect } from 'react';
import { X, BookOpen, Activity, Cpu, Sigma, Zap, Layers, Radio, Brain, Gauge, Infinity, Move, Orbit, Music, Globe, Waves, Database, Heart, Wind, Target, PlayCircle, CheckCircle2, Compass, AlertOctagon, RotateCw, AlertTriangle, Footprints, Mic2, Battery, Scale, Triangle, Atom, Shield, Clock, Fuel, Disc, History, Grid, FlaskConical, ShieldCheck, Radar, MousePointer2, Layout, Power, Minimize2, GripVertical, Info, Search, Maximize2, ScatterChart, Scan, ArrowLeft, Camera, Droplet, Sprout } from 'lucide-react';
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
  resilience: {
    title: "Fractal Resilience",
    subtitle: "Multi-Scale Entropy (MSE)",
    icon: Sprout,
    color: "#a855f7",
    concept: {
      description: "Is your heart brittle (old) or lush (young)? A healthy heart has complexity at every time scale, like a fractal tree. Stress prunes the branches.",
      bullet: "Grow a forest, not a telephone pole."
    },
    system: {
      description: "Calculates Sample Entropy (SampEn) across multiple coarse-grained time scales. Distinguishes 'Complex' variability (Healthy) from 'Random' variability (Fibrillation).",
      mechanism: "Multi-Scale Complexity Analysis"
    },
    physics: {
      description: "Integration of entropy across scales. Area under the MSE curve.",
      equation: "CI = Σ SampEn(τ)",
      variables: [
        { label: "τ", value: "Time Scale Factor" },
        { label: "SampEn", value: "Predictability" },
        { label: "CI", value: "Complexity Index" }
      ]
    },
    protocol: {
      target: "CI > 5.0 (Lush)",
      description: "Complexity is built through diverse movement and adaptability. Avoid rigid patterns.",
      tips: [
        "Vary your breath rate slightly.",
        "Engage in play or creative thought.",
        "Allow the mind to wander (Default Mode Network)."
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
    title: "Vagal Dynamics",
    subtitle: "Real-Time Physics",
    icon: Activity,
    color: "#2dd4bf", 
    concept: {
      description: "The engine room. Monitors the real-time physics of your autonomic nervous system: The Reservoir (Capacity), The Torque (Braking Power), and The Mileage (Efficiency).",
      bullet: "Lifting line (Up) = Exhale = Recharging."
    },
    system: {
      description: "Integrates Time-Domain (RMSSD), Frequency-Domain (RSA), and Non-Linear (Phase Space) analyses into a single coherent visual stream.",
      mechanism: "Vagal Modulation of the SA Node"
    },
    physics: {
      description: "Unified calculation of Variance (Tone), Signal Slope (Brake), and Metabolic Efficiency.",
      equation: "Vagal_Index = ∫(RMSSD, DC, VE)",
      variables: [
        { label: "Tone", value: "RMSSD (Capacity)" },
        { label: "Torque", value: "Decel Capacity" },
        { label: "Mileage", value: "Vagal Efficiency" }
      ]
    },
    protocol: {
      target: "All Green/Cyan",
      description: "Focus on the visual trace. Make the line go UP and glow Cyan by extending your exhale. The higher it goes, the more you are recharging.",
      tips: [
        "Exhale slowly to lift the line.",
        "Watch the Aperture close (Focus).",
        "Fill the Tank with blue plasma."
      ]
    }
  },
  polyvagal: {
    title: "Autonomic Compass",
    subtitle: "Polyvagal State Map",
    icon: Compass,
    color: "#10b981", 
    concept: {
        description: "Your nervous system is not a simple 'Stress vs. Relax' switch. It is a hierarchy. This map plots exactly where you are: engaged (Safe), mobilized (Fight), or shut down (Freeze).",
        bullet: "We want to be in the bottom-right corner: High Energy Capacity (HRV) with Calm Arousal (HR)."
    },
    system: {
        description: "Maps Heart Rate (Y-Axis) against Vagal Tone (X-Axis). This distinguishes between 'Calm' (Low HR/High HRV) and 'Burnout' (Low HR/Low HRV).",
        mechanism: "Polyvagal Hierarchy (Porges)"
    },
    physics: {
        description: "Ventral Vagal = Low HR + High HRV. Sympathetic = High HR + Low HRV. Dorsal Vagal = Low HR + Low HRV.",
        equation: "State = f( BPM, RMSSD )",
        variables: [
            { label: "Y-Axis", value: "Arousal (BPM)" },
            { label: "X-Axis", value: "Safety (RMSSD)" }
        ]
    },
    protocol: {
        target: "Navigate to Ventral Vagal",
        description: "If you are in the Red (Fight), extend the exhale to slow the heart. If you are in the Grey (Freeze), use gentle movement or rhythmic breathing to mobilize energy back to safety.",
        tips: [
            "Red Zone: Use long exhalations (4s in, 8s out) to brake.",
            "Grey Zone: Stand up, shake the limbs, or use a slightly faster breath (4s in, 4s out).",
            "Green Zone: Maintain flow with resonant breathing."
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
    title: "The Geometry Lens",
    subtitle: "Poincaré Plot Topology",
    icon: ScatterChart,
    color: "#8b5cf6", 
    concept: {
        description: "Numbers can lie, but shapes tell the truth. By plotting every heartbeat against the next one, we reveal the hidden 'cloud' of your nervous system.",
        bullet: "We want a 'Torpedo' or 'Fan'. We do not want a 'Stick' or a 'Point'."
    },
    system: {
        description: "The width of the cloud (SD1) measures pure Vagal Tone. The length (SD2) measures total variability. The shape instantly diagnoses burnout vs. flow.",
        mechanism: "Non-Linear Autonomic Dynamics"
    },
    physics: {
        description: "SD1 represents dispersion perpendicular to the identity line (Parasympathetic). SD2 represents dispersion along the line (Sympathetic + Parasympathetic).",
        equation: "SD1 = √[0.5 * Var(RR_{n+1} - RR_n)]",
        variables: [
            { label: "SD1", value: "Width (Vagal)" },
            { label: "SD2", value: "Length (Total)" },
            { label: "Ratio", value: "Balance" }
        ]
    },
    protocol: {
        target: "Shape: Torpedo / Fan",
        description: "To expand the cloud (increase SD1), you must engage the Vagal Brake. Deep, slow exhalations push the points away from the center diagonal.",
        tips: [
            "Target the 'Fan' shape: High Vagal Tone creates a wide spread.",
            "Avoid the 'Point': A tight knot means the system is rigid/stressed.",
            "The 'Comet' is the ideal balance of stability and adaptability.",
            "Breathe at 6 BPM to maximize the width (SD1)."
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
    title: "Breath Pacer",
    subtitle: "Resonant Driver",
    icon: Wind,
    color: "#3b82f6", 
    concept: {
        description: "The conductor's baton. By controlling your breath, you control your heart. 6 breaths a minute (0.1 Hz) is the magic number for blood pressure resonance.",
        bullet: "Sync your breath with the visual to force your heart into coherence."
    },
    system: {
        description: "Induces Respiratory Sinus Arrhythmia (RSA). Breathing at 0.1Hz maximizes the gain of the baroreflex loop.",
        mechanism: "Baroreflex Gain"
    },
    physics: {
        description: "Creates a sinusoidal driver function for the autonomic nervous system.",
        equation: "f_target = 0.1 Hz (6 BPM)",
        variables: [
            { label: "Inhale", value: "Accelerate HR" },
            { label: "Exhale", value: "Decelerate HR" },
            { label: "0.1 Hz", value: "Resonance Frequency" }
        ]
    },
    protocol: {
        target: "Synchrony (Phase Lock)",
        description: "The goal is 'Phase Locking'. Your breath should turn exactly when the pacer turns.",
        tips: [
            "Do not anticipate the turn; follow it.",
            "Keep the breath smooth and circular, no holding.",
            "If you get dizzy, breathe shallower but keep the rhythm.",
            "Sync your exhale to the contracting sphere."
        ]
    }
  },
  loop: {
    title: "Cardiac Loop",
    subtitle: "Vector Phase Space",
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
        description: "Plotting a dot at (i, j) if state vectors x_i and x_j are close.",
        equation: "R_ij = Θ(ε - ||x_i - x_j||)",
        variables: [
            { label: "%REC", value: "Recurrence Rate" },
            { label: "%DET", value: "Determinism" },
            { label: "Lmax", value: "Max Stability" }
        ]
    },
    protocol: {
        target: "Periodic Texture (Teal)",
        description: "Breathe rhythmically to create diagonals. Avoid holding breath (squares).",
        tips: [
            "Use the Breath Pacer.",
            "Watch diagonals form in real-time.",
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
    title: "Strange Attractor",
    subtitle: "Chaos Topology",
    icon: Orbit,
    color: "#f472b6", 
    concept: {
        description: "The shape of your heartbeat. A healthy heart looks like a beautiful cloud (flexible). A stressed heart looks like a line or knot.",
        bullet: "We want a 'Torpedo' or 'Fan' shape. This is called a Strange Attractor."
    },
    system: {
        description: "Plots each heartbeat against the next in 3D space. Reveals hidden geometry of the autonomic nervous system.",
        mechanism: "Phase Space Reconstruction"
    },
    physics: {
        description: "Poincaré plot extension into 3 dimensions. Measures Correlation Dimension (D2).",
        equation: "D2 = lim(r→0) [ log C(r) / log r ]",
        variables: [
            { label: "D2", value: "Fractal Complexity" },
            { label: "Density", value: "Central Stability" },
            { label: "Topology", value: "Shape Class" }
        ]
    },
    protocol: {
        target: "Shape: Fan / Torpedo",
        description: "A healthy attractor requires both structure and flexibility.",
        tips: [
            "Allow breath to vary slightly naturally.",
            "Release control.",
            "Long sighs help expand the shape."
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
        bullet: "We want calm surface (Grey) and powerful deep flow (Blue)."
    },
    system: {
        description: "Discrete Wavelet Transform (Db4) separates signal into frequency bands. D3 (Noise), D4 (QRS), A4 (Autonomic).",
        mechanism: "Multi-Resolution Analysis"
    },
    physics: {
        description: "Energy distribution across Daubechies wavelet scales.",
        equation: "E_j = Σ |d_j,k|²",
        variables: [
            { label: "D3", value: "16-32Hz (Noise)" },
            { label: "D4", value: "8-16Hz (Heart)" },
            { label: "A4", value: "0-8Hz (Flow)" }
        ]
    },
    protocol: {
        target: "Deep Blue Core",
        description: "Stillness reduces the top grey layer. Rhythmic breathing amplifies the bottom blue layer.",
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

export const ModuleInfo: React.FC<Props> = ({ moduleId, onClose, theme, mode }) => {
  // If opening a specific module, default to that. If 'info', we start in MENU mode (currentId = null).
  const [currentId, setCurrentId] = useState<string | null>(moduleId === 'info' ? null : moduleId);
  const [activeTab, setActiveTab] = useState<InfoLevel>('CONCEPT');

  // Sync if prop changes externally while open
  useEffect(() => {
      if (moduleId === 'info') setCurrentId(null);
      else if (moduleId !== 'diagnostics') setCurrentId(moduleId);
  }, [moduleId]);

  // DIAGNOSTICS MATRIX (Special Case)
  if (moduleId === 'diagnostics') {
      return (
          <div className="flex flex-col h-[92vh] relative bg-[#020617]">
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
                  <button onClick={onClose} className={`p-2 rounded-full hover:bg-slate-500/10 ${mode.muted} hover:${mode.text} transition-colors`}><X size={20}/></button>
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
                              <div>
                                  <h3 className={`text-sm font-bold ${mode.text} group-hover:text-${data.color} transition-colors uppercase tracking-wider`}>{data.title}</h3>
                                  <p className={`text-[10px] ${mode.muted} mt-1 line-clamp-2 leading-relaxed`}>{data.subtitle}</p>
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
  if (!data) return null; // Should not happen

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
                      <h2 className={`text-2xl font-black uppercase tracking-tight ${mode.text}`}>{data.title}</h2>
                      <span className={`text-xs font-bold uppercase tracking-widest ${mode.muted}`}>{data.subtitle}</span>
                  </div>
              </div>
              <button onClick={onClose} className={`p-2 rounded-full hover:bg-slate-500/10 ${mode.muted} hover:${mode.text} transition-colors`}>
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
                       <div className={`p-8 rounded-2xl bg-black/20 border border-white/5 font-mono text-center`}>
                           <span className={`text-xs text-slate-500 block mb-4 uppercase tracking-widest`}>Equation</span>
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
