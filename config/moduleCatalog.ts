export type ModuleChapter = 'SANCTUARY' | 'FRONTIER' | 'CLINICAL' | 'NONLINEAR' | 'SOMATIC';

export interface ModuleMeta {
  id: string;
  title: string;
  shortTitle: string;
  chapter: ModuleChapter;
  span: 'wide' | 'compact';
  keywords: string[];
  eyesClosed?: boolean;
  has3D?: boolean;
}

export interface WorkspacePreset {
  id: string;
  name: string;
  shortName: string;
  description: string;
  modules: string[];
  minimized?: string[];
}

export const CHAPTER_META: { id: ModuleChapter; label: string }[] = [
  { id: 'SANCTUARY', label: '01. Eyes-Closed Sanctuary' },
  { id: 'FRONTIER', label: '02. Frontier Biophysics' },
  { id: 'CLINICAL', label: '03. Clinical ECG & HRV' },
  { id: 'NONLINEAR', label: '04. Nonlinear & Phase' },
  { id: 'SOMATIC', label: '05. Acoustic & Somatic' }
];

export const MODULE_CATALOG: ModuleMeta[] = [
  // 01. Eyes-Closed Sanctuary
  {
    id: 'bentov_wave',
    title: 'Bentov Aortic Standing-Wave & LV Vortex',
    shortTitle: 'Bentov Standing Wave',
    chapter: 'SANCTUARY',
    span: 'wide',
    keywords: ['bentov', '7hz', 'aorta', 'standing wave', 'vortex', 'eyes closed', 'binaural', 'acc'],
    eyesClosed: true,
    has3D: true
  },
  {
    id: 'time_dilation',
    title: 'Subjective Time-Dilation & Psychomotor Lab',
    shortTitle: 'Time Dilation Lab',
    chapter: 'SANCTUARY',
    span: 'wide',
    keywords: ['time', 'dilation', 'bentov', 'interval', 'psi', 'meditation', 'eyes closed'],
    eyesClosed: true
  },
  {
    id: 'interoception_lab',
    title: 'Interoception & HEP Calibration Lab',
    shortTitle: 'Interoception & HEP',
    chapter: 'SANCTUARY',
    span: 'wide',
    keywords: ['schandry', 'whitehead', 'hep', 'heartbeat', 'counting', 'eyes closed', 'interoception'],
    eyesClosed: true
  },
  {
    id: 'zeropoint',
    title: 'Diastolic Zero-Point & Mechanical Rest',
    shortTitle: 'Zero-Point Stillness',
    chapter: 'SANCTUARY',
    span: 'compact',
    keywords: ['diastolic', 'zero point', 'rest', 'isoelectric', 'stillness', 'bentov'],
    eyesClosed: true
  },
  {
    id: 'pacer',
    title: 'Resonant Breath Pacer Studio',
    shortTitle: 'Breath Pacer',
    chapter: 'SANCTUARY',
    span: 'wide',
    keywords: ['breath', 'pacer', 'resonance', 'inhale', 'exhale', '0.1hz'],
    eyesClosed: true
  },
  {
    id: 'coherence_memory',
    title: 'Adaptive Coherence Memory & Baselines',
    shortTitle: 'Coherence Memory',
    chapter: 'SANCTUARY',
    span: 'compact',
    keywords: ['memory', 'circadian', 'baseline', 'z-score', 'history', 'export', 'json'],
    eyesClosed: true
  },

  // 02. Frontier Biophysics
  {
    id: 'hvmb_heart',
    title: '3D Helical Ventricular Myocardial Band',
    shortTitle: '3D Helical Heart (HVMB)',
    chapter: 'FRONTIER',
    span: 'wide',
    keywords: ['hvmb', '3d', 'heart', 'helical', 'torrent-guasp', 'torsion', 'torus'],
    has3D: true
  },
  {
    id: 'dyadic_sync',
    title: 'Dyadic Two-Heart Synchronization Lab',
    shortTitle: 'Dyadic Two-Heart Sync',
    chapter: 'FRONTIER',
    span: 'wide',
    keywords: ['dyadic', 'two heart', 'partner', 'plv', 'bluetooth', 'sync', 'empathy'],
    eyesClosed: true,
    has3D: true
  },
  {
    id: 'bioinfo_carrier',
    title: 'Multi-Channel Bio-Information Carrier',
    shortTitle: 'Bio-Info 4-Channel',
    chapter: 'FRONTIER',
    span: 'wide',
    keywords: ['carrier', '4 channel', 'torsion', 'ecg', 'scg', 'ppg', 'oscilloscope', 'matrix']
  },
  {
    id: 'mcg_dipole',
    title: 'MCG Magnetic Dipole & Potential Simulator',
    shortTitle: 'MCG Dipole & Field',
    chapter: 'FRONTIER',
    span: 'wide',
    keywords: ['mcg', 'squid', 'dipole', 'magnetic', 'scalar', 'vector potential', 'bentov', '4 inch'],
    has3D: true
  },
  {
    id: 'space_weather',
    title: 'Live Space-Weather & Geomagnetic Coupler',
    shortTitle: 'Space Weather & Kp',
    chapter: 'FRONTIER',
    span: 'compact',
    keywords: ['noaa', 'kp', 'geomagnetic', 'solar wind', 'schumann', 'imf', 'bz']
  },
  {
    id: 'prestimulus_lab',
    title: 'Pre-Stimulus Anticipatory HRV Lab',
    shortTitle: 'Pre-Stimulus Lab',
    chapter: 'FRONTIER',
    span: 'wide',
    keywords: ['prestimulus', 'presentiment', 'anticipatory', 'hrv', 'trial']
  },
  {
    id: 'syntropy_wave',
    title: 'Syntropy & Retrocausal Entropy Wave',
    shortTitle: 'Syntropy Wave',
    chapter: 'FRONTIER',
    span: 'compact',
    keywords: ['syntropy', 'entropy', 'negentropy', 'dfa', 'alpha', 'porta', 'guzik']
  },
  {
    id: 'heart_dna',
    title: 'Heart–DNA Harmonic Braid Coupler',
    shortTitle: 'Heart–DNA Coupler',
    chapter: 'FRONTIER',
    span: 'wide',
    keywords: ['dna', 'harmonic', 'cepstrum', 'phi', 'braid', '3d'],
    has3D: true
  },

  // 03. Clinical ECG & HRV
  {
    id: 'ecg',
    title: 'Live 130 Hz Electrocardiogram (ECG)',
    shortTitle: '130 Hz Live ECG',
    chapter: 'CLINICAL',
    span: 'wide',
    keywords: ['ecg', 'ekg', 'polar h10', 'pqrst', 'waveform', 'voltage']
  },
  {
    id: 'pulse',
    title: 'Live Pulse & Tachogram Monitor',
    shortTitle: 'Pulse & Tachogram',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['bpm', 'heart rate', 'pulse', 'rr', 'tachogram']
  },
  {
    id: 'spectral',
    title: 'Spectral HRV Coherence & Power Bands',
    shortTitle: 'Spectral Coherence',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['fft', 'vlf', 'lf', 'hf', 'coherence', 'spectrum']
  },
  {
    id: 'mayer',
    title: '0.1 Hz Mayer Wave Baroreflex Resonator',
    shortTitle: 'Mayer Wave (0.1 Hz)',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['mayer', 'baroreflex', '0.1hz', 'blood pressure']
  },
  {
    id: 'poincare',
    title: 'Poincaré Return Map (SD1 / SD2)',
    shortTitle: 'Poincaré Map',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['poincare', 'sd1', 'sd2', 'scatter', 'vagal']
  },
  {
    id: 'vagal_dynamics',
    title: 'Vagal Brake Dynamics & PRSA',
    shortTitle: 'Vagal Brake & PRSA',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['vagal', 'prsa', 'deceleration', 'rmssd']
  },
  {
    id: 'vagal_age',
    title: 'Autonomic & Vagal Age Estimator',
    shortTitle: 'Vagal Age',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['age', 'vagal', 'longevity', 'rmssd']
  },
  {
    id: 'polyvagal',
    title: 'Autonomic Polyvagal Compass',
    shortTitle: 'Autonomic Compass',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['polyvagal', 'ventral', 'sympathetic', 'dorsal', 'nervous system']
  },
  {
    id: 'vascular',
    title: 'Vascular Pulse Transit & Optical PPG',
    shortTitle: 'Vascular Transit (PPG)',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['ppg', 'ptt', 'blood pressure', 'camera', 'optical', 'vascular']
  },
  {
    id: 'alternans',
    title: 'T-Wave Alternans (TWA) Microvolt Monitor',
    shortTitle: 'T-Wave Alternans',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['twa', 'alternans', 'repolarization', 'ecg']
  },
  {
    id: 'cardiopulmonary',
    title: 'Cardiopulmonary Coupling (CPC)',
    shortTitle: 'Cardiopulmonary Lock',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['cpc', 'respiration', 'rsa', 'coupling']
  },
  {
    id: 'telemetry',
    title: 'Hardware Telemetry & Signal Quality',
    shortTitle: 'Hardware Telemetry',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['battery', 'sqi', 'polar', 'ble', 'artifacts', 'sensor']
  },

  // 04. Nonlinear & Phase Dynamics
  {
    id: 'lorenz',
    title: 'Takens Phase-Space Attractor',
    shortTitle: 'Takens Attractor',
    chapter: 'NONLINEAR',
    span: 'wide',
    keywords: ['takens', 'lorenz', 'chaos', 'attractor', '3d', 'phase space', 'correlation dimension', 'surrogate'],
    has3D: true
  },
  {
    id: 'distribution',
    title: 'RR Distribution Topology & Baevsky Stress',
    shortTitle: 'Distribution & Baevsky',
    chapter: 'NONLINEAR',
    span: 'compact',
    keywords: ['baevsky', 'histogram', 'tinn', 'hti', 'skewness', 'kurtosis']
  },
  {
    id: 'recurrence',
    title: 'Recurrence Quantification Analysis (RQA)',
    shortTitle: 'Recurrence Plot (RQA)',
    chapter: 'NONLINEAR',
    span: 'compact',
    keywords: ['rqa', 'recurrence', 'determinism', 'laminarity']
  },
  {
    id: 'resilience',
    title: 'Multiscale Entropy (MSE) Resilience',
    shortTitle: 'Multiscale Entropy',
    chapter: 'NONLINEAR',
    span: 'compact',
    keywords: ['mse', 'entropy', 'complexity', 'resilience']
  },
  {
    id: 'hysteresis',
    title: 'Autonomic Recovery Hysteresis Loop',
    shortTitle: 'Recovery Hysteresis',
    chapter: 'NONLINEAR',
    span: 'compact',
    keywords: ['hysteresis', 'elasticity', 'recovery']
  },
  {
    id: 'lens',
    title: 'Heart Rate Fragmentation Lens (PAS)',
    shortTitle: 'Fragmentation Lens',
    chapter: 'NONLINEAR',
    span: 'compact',
    keywords: ['fragmentation', 'pas', 'inflection']
  },
  {
    id: 'strata',
    title: 'Wavelet Chrono-Strata Decomposition',
    shortTitle: 'Chrono-Strata Wavelet',
    chapter: 'NONLINEAR',
    span: 'compact',
    keywords: ['wavelet', 'd3', 'd4', 'a4', 'multiresolution']
  },
  {
    id: 'neuro',
    title: 'Neuro-Cardiac Capacitance Gauge',
    shortTitle: 'Neuro Capacitance',
    chapter: 'NONLINEAR',
    span: 'compact',
    keywords: ['cognitive', 'capacitance', 'load', 'brain']
  },
  {
    id: 'loop',
    title: 'Vectorcardiogram (VCG) Phase Loop',
    shortTitle: 'Cardiac Phase Loop',
    chapter: 'NONLINEAR',
    span: 'compact',
    keywords: ['vcg', 'loop', 'phase', 'ecg']
  },
  {
    id: 'carrier',
    title: 'ECG Envelope Carrier Wave',
    shortTitle: 'Carrier Wave',
    chapter: 'NONLINEAR',
    span: 'compact',
    keywords: ['carrier', 'envelope', 'modulation', 'am']
  },

  // 05. Acoustic & Somatic
  {
    id: 'seismic',
    title: 'Seismocardiogram (SCG) Valve Kinematics',
    shortTitle: 'Seismocardiogram (SCG)',
    chapter: 'SOMATIC',
    span: 'compact',
    keywords: ['scg', 'seismic', 'valve', 'accelerometer', 'mitral', 'aortic']
  },
  {
    id: 'spark',
    title: 'Electromechanical Spark-Thud (PEP)',
    shortTitle: 'Spark-Thud (PEP)',
    chapter: 'SOMATIC',
    span: 'compact',
    keywords: ['pep', 'electromechanical', 'latency', 'contractility']
  },
  {
    id: 'biomechanical',
    title: 'Thoracic Biomechanics, Posture & Sway',
    shortTitle: 'Biomechanical Field',
    chapter: 'SOMATIC',
    span: 'compact',
    keywords: ['posture', 'gait', 'sway', 'tremor', 'acc', 'somatic']
  },
  {
    id: 'sonic',
    title: 'Voice Formant & Acoustic Mirror',
    shortTitle: 'Sonic Voice Mirror',
    chapter: 'SOMATIC',
    span: 'compact',
    keywords: ['voice', 'microphone', 'formant', 'jitter', 'shimmer', 'hnr']
  },
  {
    id: 'resonance',
    title: 'Personal Resonance Frequency Sweeper',
    shortTitle: 'Resonance Sweeper',
    chapter: 'SOMATIC',
    span: 'compact',
    keywords: ['resonance', 'sweeper', 'cadence', 'tuner']
  },
  {
    id: 'tuner',
    title: 'Planetary & Schumann Harmonic Tuner',
    shortTitle: 'Planetary Tuner',
    chapter: 'SOMATIC',
    span: 'compact',
    keywords: ['schumann', 'planetary', 'drone', 'audio', '7.83']
  },
  {
    id: 'harmonics',
    title: 'Cardiac Interval Musical Harmonics',
    shortTitle: 'Musical Harmonics',
    chapter: 'SOMATIC',
    span: 'compact',
    keywords: ['harmonics', 'just intonation', 'pythagorean', 'scale', 'synth']
  },
  {
    id: 'diagnostics',
    title: 'Master System Diagnostics & Raw DSP',
    shortTitle: 'System Diagnostics',
    chapter: 'CLINICAL',
    span: 'wide',
    keywords: ['diagnostics', 'raw', 'debug', 'dsp', 'metrics']
  }
];

export const MODULE_MAP: Record<string, ModuleMeta> = MODULE_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<string, ModuleMeta>
);

export const ALL_MODULE_IDS = MODULE_CATALOG.map(m => m.id);

export const WORKSPACE_PRESETS: WorkspacePreset[] = [
  {
    id: 'flagship_showcase',
    name: 'Flagship Showcase',
    shortName: 'Showcase',
    description: 'Curated 8-instrument introduction blending 3D biophysics, live ECG, Bentov resonance, and eyes-closed guidance.',
    modules: [
      'hvmb_heart',
      'bentov_wave',
      'ecg',
      'pulse',
      'zeropoint',
      'dyadic_sync',
      'pacer',
      'coherence_memory'
    ]
  },
  {
    id: 'eyes_closed_sanctuary',
    name: 'Eyes-Closed Sanctuary',
    shortName: 'Sanctuary',
    description: 'Guided contemplative suite with spoken prompts, harmonic chimes, binaural auto-lock, and peripheral visual halos.',
    modules: [
      'bentov_wave',
      'time_dilation',
      'interoception_lab',
      'dyadic_sync',
      'zeropoint',
      'pacer',
      'coherence_memory',
      'tuner'
    ]
  },
  {
    id: 'frontier_lab',
    name: 'Frontier Biophysics Lab',
    shortName: 'Frontier',
    description: 'Complete Dual-Lens biophysics suite spanning HVMB torsion, Bentov standing waves, MCG dipole, dyadic sync, and space weather.',
    modules: [
      'hvmb_heart',
      'bentov_wave',
      'dyadic_sync',
      'bioinfo_carrier',
      'mcg_dipole',
      'space_weather',
      'syntropy_wave',
      'time_dilation',
      'interoception_lab',
      'prestimulus_lab',
      'heart_dna',
      'coherence_memory'
    ]
  },
  {
    id: 'clinical_hrv',
    name: 'Clinical ECG & HRV',
    shortName: 'Clinical',
    description: 'Empirical electrophysiology, autonomic vagal tone, Poincaré topology, baroreflex Mayer waves, and hardware SQI.',
    modules: [
      'ecg',
      'pulse',
      'spectral',
      'poincare',
      'mayer',
      'vagal_dynamics',
      'vagal_age',
      'polyvagal',
      'vascular',
      'cardiopulmonary',
      'alternans',
      'telemetry'
    ]
  },
  {
    id: 'grand_unification',
    name: 'All 44 Instruments',
    shortName: 'All 44',
    description: 'The complete Grand Unification biophysical observatory organized in an adaptive 2-column Bento grid.',
    modules: ALL_MODULE_IDS.filter(id => id !== 'diagnostics').concat(['diagnostics']),
    minimized: ['diagnostics']
  }
];
