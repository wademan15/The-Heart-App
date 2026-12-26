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

export const CHAPTER_META: { id: ModuleChapter; label: string; intuitiveLabel: string }[] = [
  { id: 'SANCTUARY', label: '01. Resonance & Inner Sense', intuitiveLabel: '01. Inner Sense & Breath' },
  { id: 'FRONTIER', label: '02. Frontier Biophysics', intuitiveLabel: '02. 3D Heart, Fields & Sync' },
  { id: 'CLINICAL', label: '03. Clinical ECG & HRV', intuitiveLabel: '03. Heartbeat & Vagal Calm' },
  { id: 'NONLINEAR', label: '04. Nonlinear & Phase', intuitiveLabel: '04. Adaptability & Patterns' },
  { id: 'SOMATIC', label: '05. Acoustic & Somatic', intuitiveLabel: '05. Valves, Posture & Sound' }
];

export const MODULE_CATALOG: ModuleMeta[] = [
  // 01. Eyes-Closed Sanctuary
  {
    id: 'bentov_wave',
    title: 'Bentov Standing Wave',
    shortTitle: 'Bentov Standing Wave',
    chapter: 'SANCTUARY',
    span: 'wide',
    keywords: ['bentov', '7hz', 'aorta', 'standing wave', 'vortex', 'eyes closed', 'binaural', 'acc'],
    eyesClosed: true,
    has3D: true
  },
  {
    id: 'time_dilation',
    title: 'Time-Dilation Lab',
    shortTitle: 'Time-Dilation Lab',
    chapter: 'SANCTUARY',
    span: 'wide',
    keywords: ['time', 'dilation', 'bentov', 'interval', 'psi', 'meditation', 'eyes closed'],
    eyesClosed: true
  },
  {
    id: 'interoception_lab',
    title: 'Interoception & Exhale-HEP',
    shortTitle: 'Interoception & Exhale-HEP',
    chapter: 'SANCTUARY',
    span: 'wide',
    keywords: ['schandry', 'whitehead', 'hep', 'heartbeat', 'counting', 'eyes closed', 'interoception'],
    eyesClosed: true
  },
  {
    id: 'zeropoint',
    title: 'Zero-Point Stillness',
    shortTitle: 'Zero-Point Stillness',
    chapter: 'SANCTUARY',
    span: 'compact',
    keywords: ['diastolic', 'zero point', 'rest', 'isoelectric', 'stillness', 'bentov'],
    eyesClosed: true
  },
  {
    id: 'pacer',
    title: 'Breath Pacer Studio',
    shortTitle: 'Breath Pacer Studio',
    chapter: 'SANCTUARY',
    span: 'wide',
    keywords: ['breath', 'pacer', 'resonance', 'inhale', 'exhale', '0.1hz'],
    eyesClosed: true
  },
  {
    id: 'coherence_memory',
    title: 'Adaptive Coherence Memory',
    shortTitle: 'Adaptive Coherence Memory',
    chapter: 'SANCTUARY',
    span: 'compact',
    keywords: ['memory', 'circadian', 'baseline', 'z-score', 'history', 'export', 'json'],
    eyesClosed: true
  },

  // 02. Frontier Biophysics
  {
    id: 'hvmb_heart',
    title: '3D HVMB Myocardial Band',
    shortTitle: '3D HVMB Myocardial Band',
    chapter: 'FRONTIER',
    span: 'wide',
    keywords: ['hvmb', '3d', 'heart', 'helical', 'torrent-guasp', 'torsion', 'torus'],
    has3D: true
  },
  {
    id: 'dyadic_sync',
    title: 'Dyadic Two-Heart Sync',
    shortTitle: 'Dyadic Two-Heart Sync',
    chapter: 'FRONTIER',
    span: 'wide',
    keywords: ['dyadic', 'two heart', 'partner', 'plv', 'bluetooth', 'sync', 'empathy'],
    eyesClosed: true,
    has3D: true
  },
  {
    id: 'bioinfo_carrier',
    title: '4-Channel Bio-Info Carrier',
    shortTitle: '4-Channel Bio-Info Carrier',
    chapter: 'FRONTIER',
    span: 'wide',
    keywords: ['carrier', '4 channel', 'torsion', 'ecg', 'scg', 'ppg', 'oscilloscope', 'matrix']
  },
  {
    id: 'mcg_dipole',
    title: 'MCG Dipole Simulator',
    shortTitle: 'MCG Dipole Simulator',
    chapter: 'FRONTIER',
    span: 'wide',
    keywords: ['mcg', 'squid', 'dipole', 'magnetic', 'scalar', 'vector potential', 'bentov', '4 inch'],
    has3D: true
  },
  {
    id: 'space_weather',
    title: 'NOAA Space Weather & Kp',
    shortTitle: 'NOAA Space Weather & Kp',
    chapter: 'FRONTIER',
    span: 'compact',
    keywords: ['noaa', 'kp', 'geomagnetic', 'solar wind', 'schumann', 'imf', 'bz']
  },
  {
    id: 'prestimulus_lab',
    title: 'Pre-Stimulus & Heart Field Lab',
    shortTitle: 'Pre-Stimulus & Heart Field Lab',
    chapter: 'FRONTIER',
    span: 'wide',
    keywords: ['prestimulus', 'presentiment', 'anticipatory', 'hrv', 'trial', 'hunch', 'intuition', 'experiment', 'field', 'random']
  },
  {
    id: 'syntropy_wave',
    title: 'Syntropy Wave',
    shortTitle: 'Syntropy Wave',
    chapter: 'FRONTIER',
    span: 'compact',
    keywords: ['syntropy', 'entropy', 'negentropy', 'dfa', 'alpha', 'porta', 'guzik']
  },
  {
    id: 'heart_dna',
    title: 'Heart-DNA Harmonic Braid',
    shortTitle: 'Heart-DNA Harmonic Braid',
    chapter: 'FRONTIER',
    span: 'wide',
    keywords: ['dna', 'harmonic', 'cepstrum', 'phi', 'braid', '3d'],
    has3D: true
  },

  // 03. Clinical ECG & HRV
  {
    id: 'ecg',
    title: '130 Hz Live ECG',
    shortTitle: '130 Hz Live ECG',
    chapter: 'CLINICAL',
    span: 'wide',
    keywords: ['ecg', 'ekg', 'polar h10', 'pqrst', 'waveform', 'voltage']
  },
  {
    id: 'pulse',
    title: 'Pulse & Tachogram',
    shortTitle: 'Pulse & Tachogram',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['bpm', 'heart rate', 'pulse', 'rr', 'tachogram']
  },
  {
    id: 'spectral',
    title: 'Spectral · MBD · CGSA',
    shortTitle: 'Spectral · MBD · CGSA',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['fft', 'vlf', 'lf', 'hf', 'coherence', 'spectrum']
  },
  {
    id: 'mayer',
    title: 'Mayer Wave (0.1 Hz)',
    shortTitle: 'Mayer Wave (0.1 Hz)',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['mayer', 'baroreflex', '0.1hz', 'blood pressure']
  },
  {
    id: 'poincare',
    title: 'Poincare Multi-Lag',
    shortTitle: 'Poincare Multi-Lag',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['poincare', 'sd1', 'sd2', 'scatter', 'vagal']
  },
  {
    id: 'vagal_dynamics',
    title: 'Vagal Brake & PRSA',
    shortTitle: 'Vagal Brake & PRSA',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['vagal', 'prsa', 'deceleration', 'rmssd']
  },
  {
    id: 'vagal_age',
    title: 'Vagal Age & Norms',
    shortTitle: 'Vagal Age & Norms',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['age', 'vagal', 'longevity', 'rmssd']
  },
  {
    id: 'polyvagal',
    title: 'Berntson & O-Info',
    shortTitle: 'Berntson & O-Info',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['polyvagal', 'ventral', 'sympathetic', 'dorsal', 'nervous system', 'berntson', 'o-info', 'autonomic compass']
  },
  {
    id: 'vascular',
    title: 'Vascular Transit (PPG)',
    shortTitle: 'Vascular Transit (PPG)',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['ppg', 'ptt', 'blood pressure', 'camera', 'optical', 'vascular']
  },
  {
    id: 'alternans',
    title: 'T-Wave Alternans',
    shortTitle: 'T-Wave Alternans',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['twa', 'alternans', 'repolarization', 'ecg']
  },
  {
    id: 'cardiopulmonary',
    title: 'Cardiopulmonary ARX',
    shortTitle: 'Cardiopulmonary ARX',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['cpc', 'respiration', 'rsa', 'coupling']
  },
  {
    id: 'telemetry',
    title: 'Hardware Telemetry & SQI',
    shortTitle: 'Hardware Telemetry & SQI',
    chapter: 'CLINICAL',
    span: 'compact',
    keywords: ['battery', 'sqi', 'polar', 'ble', 'artifacts', 'sensor']
  },

  // 04. Nonlinear & Phase Dynamics
  {
    id: 'lorenz',
    title: 'Takens 3D Attractor',
    shortTitle: 'Takens 3D Attractor',
    chapter: 'NONLINEAR',
    span: 'wide',
    keywords: ['takens', 'lorenz', 'chaos', 'attractor', '3d', 'phase space', 'correlation dimension', 'surrogate'],
    has3D: true
  },
  {
    id: 'distribution',
    title: 'Distribution & Baevsky',
    shortTitle: 'Distribution & Baevsky',
    chapter: 'NONLINEAR',
    span: 'compact',
    keywords: ['baevsky', 'histogram', 'tinn', 'hti', 'skewness', 'kurtosis']
  },
  {
    id: 'recurrence',
    title: 'RQA · Symbolic · Topology',
    shortTitle: 'RQA · Symbolic · Topology',
    chapter: 'NONLINEAR',
    span: 'compact',
    keywords: ['rqa', 'recurrence', 'determinism', 'laminarity']
  },
  {
    id: 'resilience',
    title: 'MSE · DDFA · DistEn · CIMVA',
    shortTitle: 'MSE · DDFA · DistEn · CIMVA',
    chapter: 'NONLINEAR',
    span: 'compact',
    keywords: ['mse', 'entropy', 'complexity', 'resilience']
  },
  {
    id: 'hysteresis',
    title: 'Hysteresis & mHRA',
    shortTitle: 'Hysteresis & mHRA',
    chapter: 'NONLINEAR',
    span: 'compact',
    keywords: ['hysteresis', 'elasticity', 'recovery']
  },
  {
    id: 'lens',
    title: 'Costa HRF Lens',
    shortTitle: 'Costa HRF Lens',
    chapter: 'NONLINEAR',
    span: 'compact',
    keywords: ['fragmentation', 'pas', 'inflection', 'costa', 'hrf']
  },
  {
    id: 'strata',
    title: 'Chrono-Strata & 24h',
    shortTitle: 'Chrono-Strata & 24h',
    chapter: 'NONLINEAR',
    span: 'compact',
    keywords: ['wavelet', 'd3', 'd4', 'a4', 'multiresolution']
  },
  {
    id: 'neuro',
    title: 'Neuro Capacitance',
    shortTitle: 'Neuro Capacitance',
    chapter: 'NONLINEAR',
    span: 'compact',
    keywords: ['cognitive', 'capacitance', 'load', 'brain']
  },
  {
    id: 'loop',
    title: 'VCG Phase Loop',
    shortTitle: 'VCG Phase Loop',
    chapter: 'NONLINEAR',
    span: 'compact',
    keywords: ['vcg', 'loop', 'phase', 'ecg']
  },
  {
    id: 'carrier',
    title: 'ECG Carrier Wave',
    shortTitle: 'ECG Carrier Wave',
    chapter: 'NONLINEAR',
    span: 'compact',
    keywords: ['carrier', 'envelope', 'modulation', 'am']
  },

  // 05. Acoustic & Somatic
  {
    id: 'seismic',
    title: 'Seismocardiogram (SCG)',
    shortTitle: 'Seismocardiogram (SCG)',
    chapter: 'SOMATIC',
    span: 'compact',
    keywords: ['scg', 'seismic', 'valve', 'accelerometer', 'mitral', 'aortic']
  },
  {
    id: 'spark',
    title: 'Spark-Thud (PEP)',
    shortTitle: 'Spark-Thud (PEP)',
    chapter: 'SOMATIC',
    span: 'compact',
    keywords: ['pep', 'electromechanical', 'latency', 'contractility']
  },
  {
    id: 'biomechanical',
    title: 'Biomechanics & Step Guard',
    shortTitle: 'Biomechanics & Step Guard',
    chapter: 'SOMATIC',
    span: 'compact',
    keywords: ['posture', 'gait', 'sway', 'tremor', 'acc', 'somatic']
  },
  {
    id: 'sonic',
    title: 'Sonic Voice Mirror',
    shortTitle: 'Sonic Voice Mirror',
    chapter: 'SOMATIC',
    span: 'compact',
    keywords: ['voice', 'microphone', 'formant', 'jitter', 'shimmer', 'hnr']
  },
  {
    id: 'resonance',
    title: 'Resonance Sweeper',
    shortTitle: 'Resonance Sweeper',
    chapter: 'SOMATIC',
    span: 'compact',
    keywords: ['resonance', 'sweeper', 'cadence', 'tuner']
  },
  {
    id: 'tuner',
    title: 'Planetary & Schumann Tuner',
    shortTitle: 'Planetary & Schumann Tuner',
    chapter: 'SOMATIC',
    span: 'compact',
    keywords: ['schumann', 'planetary', 'drone', 'audio', '7.83']
  },
  {
    id: 'harmonics',
    title: 'Cardiac Harmonics & CGSA',
    shortTitle: 'Cardiac Harmonics & CGSA',
    chapter: 'SOMATIC',
    span: 'compact',
    keywords: ['harmonics', 'just intonation', 'pythagorean', 'scale', 'synth']
  },
  {
    id: 'diagnostics',
    title: 'Master Raw DSP Diagnostics',
    shortTitle: 'Master Raw DSP Diagnostics',
    chapter: 'CLINICAL',
    span: 'wide',
    keywords: ['diagnostics', 'system diagnostics', 'raw', 'debug', 'dsp', 'metrics']
  }
];

export const SUITE_CATALOG: ModuleMeta[] = [
  {
    id: 'holistic_dashboard',
    title: 'Holistic Biofeedback Console',
    shortTitle: 'Holistic Biofeedback Console',
    chapter: 'CLINICAL',
    span: 'wide',
    keywords: ['dashboard', 'holistic', 'console', 'biofeedback', 'mayer', 'ddfa', 'c-grasp', 'vagal', 'pacer', 'home']
  },
  {
    id: 'master_vagal_hub',
    title: 'Master Vagal & Autonomic Hub',
    shortTitle: 'Master Vagal & Autonomic Hub',
    chapter: 'CLINICAL',
    span: 'wide',
    keywords: ['vagal', 'master', 'prsa', 'hdig', 'berntson', 'o-info', 'pid', 'poincare', 'hrf', 'hysteresis', 'reflex', 'valsalva', 'age', 'neuro']
  },
  {
    id: 'resonance_suite',
    title: 'Resonance & Cardiopulmonary Suite',
    shortTitle: 'Resonance & Cardiopulmonary Suite',
    chapter: 'CLINICAL',
    span: 'wide',
    keywords: ['mayer', 'resonance', 'spectral', 'mbd', 'ici', 'cgsa', 'cardiopulmonary', 'arx', 'cpc', 'pacer', 'breath']
  },
  {
    id: 'clinical_ecg_suite',
    title: 'Clinical 130 Hz ECG & Electrophysiology',
    shortTitle: 'Clinical 130 Hz ECG & Electrophysiology',
    chapter: 'CLINICAL',
    span: 'wide',
    keywords: ['ecg', 'ekg', 'qtvi', 'pulse', 'twa', 'alternans', 'vcg', 'loop', 'carrier', 'wavelet', 'chronobiology', '24h']
  },
  {
    id: 'nonlinear_suite',
    title: 'Nonlinear Complexity & Phase-Space Suite',
    shortTitle: 'Nonlinear Complexity & Phase-Space Suite',
    chapter: 'NONLINEAR',
    span: 'wide',
    keywords: ['mse', 'ddfa', 'disten', 'cimva', 'maestri', 'takens', 'lorenz', 'rqa', 'symbolic', 'visibility', 'baevsky', 'syntropy'],
    has3D: true
  },
  {
    id: 'mechanics_somatic_suite',
    title: 'Cardiac Mechanics, Vascular & Somatic Suite',
    shortTitle: 'Cardiac Mechanics, Vascular & Somatic Suite',
    chapter: 'SOMATIC',
    span: 'wide',
    keywords: ['scg', 'seismic', 'pep', 'spark', 'vascular', 'ppg', 'ptt', 'posture', 'gait', 'step', 'zeropoint']
  },
  {
    id: 'acoustic_harmonic_suite',
    title: 'Acoustic, Voice & Harmonic Biofeedback',
    shortTitle: 'Acoustic, Voice & Harmonic Biofeedback',
    chapter: 'SOMATIC',
    span: 'wide',
    keywords: ['voice', 'sonic', 'formant', 'schumann', 'planetary', 'tuner', 'harmonics', 'music'],
    eyesClosed: true
  },
  {
    id: 'contemplative_lab_suite',
    title: 'Contemplative & Psychophysics Lab',
    shortTitle: 'Contemplative & Psychophysics Lab',
    chapter: 'SANCTUARY',
    span: 'wide',
    keywords: ['bentov', '7hz', 'interoception', 'hep', 'exhale', 'schandry', 'whitehead', 'time dilation', 'prestimulus', 'oracle'],
    eyesClosed: true,
    has3D: true
  },
  {
    id: 'frontier_3d_suite',
    title: 'Frontier 3D Biophysics & Field Suite',
    shortTitle: 'Frontier 3D Biophysics & Field Suite',
    chapter: 'FRONTIER',
    span: 'wide',
    keywords: ['hvmb', '3d', 'helical', 'mcg', 'dipole', 'heart-dna', 'phi', 'bioinfo', 'carrier'],
    has3D: true
  },
  {
    id: 'dyadic_memory_suite',
    title: 'Dyadic Sync, Space Weather & Personal Memory',
    shortTitle: 'Dyadic Sync, Space Weather & Personal Memory',
    chapter: 'FRONTIER',
    span: 'wide',
    keywords: ['dyadic', 'partner', 'space weather', 'noaa', 'kp', 'coherence memory', 'circadian', 'baseline'],
    eyesClosed: true,
    has3D: true
  },
  {
    id: 'diagnostics_telemetry_suite',
    title: 'System Diagnostics & Hardware Telemetry',
    shortTitle: 'System Diagnostics & Hardware Telemetry',
    chapter: 'CLINICAL',
    span: 'wide',
    keywords: ['telemetry', 'sqi', 'kamath', 'sanitizer', 'hrt', 'diagnostics', 'raw', 'dsp', 'polar h10']
  }
];

export const MODULE_MAP: Record<string, ModuleMeta> = [...SUITE_CATALOG, ...MODULE_CATALOG].reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<string, ModuleMeta>
);

export const ALL_MODULE_IDS = MODULE_CATALOG.map(m => m.id);
export const ALL_SUITE_IDS = SUITE_CATALOG.map(s => s.id);

export const WORKSPACE_PRESETS: WorkspacePreset[] = [
  {
    id: 'alien_temple',
    name: 'Alien Temple (5 Chambers)',
    shortName: 'Alien',
    description: 'Five full-bleed cosmic biofeedback chambers with 25 live 60 fps visual modes, universal eyes-closed meditative audio, and instant access to all 44 instruments.',
    modules: ['alien_temple']
  },
  {
    id: 'holistic_biofeedback',
    name: 'Holistic Biofeedback Console',
    shortName: 'Console',
    description: 'Calm, focused 60 fps heart-breath wave surfer with 3 macro biofeedback indicators and one-tap access to all 10 specialized suites.',
    modules: ['holistic_dashboard']
  },
  {
    id: 'consolidated_observatory',
    name: 'All 11 Consolidated Suites',
    shortName: '11 Suites',
    description: 'Every algorithm, 2024-2026 Frontier discovery, and all 44 labs organized into 11 zero-redundancy tabbed suites.',
    modules: ALL_SUITE_IDS
  },
  {
    id: 'clinical_hrv',
    name: 'Clinical ECG & Vagal',
    shortName: 'Clinical',
    description: 'Holistic Console, Master Vagal Hub, 130 Hz ECG/QTVI, Cardiac Mechanics/PPG, and Hardware Telemetry & SQI.',
    modules: [
      'holistic_dashboard',
      'master_vagal_hub',
      'clinical_ecg_suite',
      'mechanics_somatic_suite',
      'diagnostics_telemetry_suite'
    ]
  },
  {
    id: 'art_sound_3d',
    name: '3D Fields & Acoustic Flow',
    shortName: '3D & Sound',
    description: 'Holistic Console paired with Bentov 7 Hz, Interoception, Acoustic Harmonics, 3D Fields, and Coherence Memory.',
    modules: [
      'holistic_dashboard',
      'contemplative_lab_suite',
      'acoustic_harmonic_suite',
      'dyadic_memory_suite'
    ]
  },
  {
    id: 'frontier_lab',
    name: 'Frontier & Nonlinear Lab',
    shortName: 'Frontier',
    description: '3D HVMB/MCG/DNA Fields, DDFA/DistEn/Takens/RQA Nonlinear Suite, and Contemplative Psychophysics Lab.',
    modules: [
      'holistic_dashboard',
      'frontier_3d_suite',
      'nonlinear_suite',
      'contemplative_lab_suite'
    ]
  },
  {
    id: 'grand_unification',
    name: 'All 44 Individual Labs',
    shortName: 'All 44',
    description: 'Standalone deck displaying all 44 individual instruments separately.',
    modules: ALL_MODULE_IDS.filter(id => id !== 'diagnostics').concat(['diagnostics']),
    minimized: ['diagnostics']
  }
];
