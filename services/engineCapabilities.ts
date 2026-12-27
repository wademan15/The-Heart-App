/**
 * Capability-Based Engine Demand Resolver & Consolidated Suite Registry.
 *
 * Replaces brittle 44-module hardcoded `isPowered(id)` checks so consolidated
 * super-instruments (Primary Holistic Dashboard, Master Vagal Hub, and the 9
 * themed suites) automatically unlock every required DSP, 4-Pillar, 9-Track,
 * and 2024-2026 Frontier algorithm without starving any calculation.
 */

export type ConsolidatedSuiteId =
  | 'holistic_dashboard'
  | 'master_vagal_hub'
  | 'resonance_suite'
  | 'clinical_ecg_suite'
  | 'nonlinear_suite'
  | 'mechanics_somatic_suite'
  | 'acoustic_harmonic_suite'
  | 'contemplative_lab_suite'
  | 'frontier_3d_suite'
  | 'dyadic_memory_suite'
  | 'diagnostics_telemetry_suite';

export interface ConsolidatedSuiteSpec {
  id: ConsolidatedSuiteId;
  title: string;
  shortTitle: string;
  subtitle: string;
  chapter: 'CONSOLE' | 'CLINICAL' | 'NONLINEAR' | 'SOMATIC' | 'SANCTUARY' | 'FRONTIER';
  /** Legacy catalog module IDs hosted as tabs (or synthesized in the Holistic Dashboard). */
  memberModuleIds: string[];
  /** Additional synthetic tabs hosted inside this suite (e.g. reflex_battery). */
  extraTabIds?: string[];
  /** Always-on engine dependencies needed even before clicking secondary tabs. */
  engineDependencies: string[];
}

export const CONSOLIDATED_SUITE_SPECS: ConsolidatedSuiteSpec[] = [
  {
    id: 'holistic_dashboard',
    title: 'Holistic Biofeedback Console',
    shortTitle: 'Biofeedback Console',
    subtitle: 'Unified 60 fps Mayer/RSA wave surfer, DDFA HRVT1/HRVT2, Berntson/HDIG drive, PRSA/HRF & O-Info',
    chapter: 'CONSOLE',
    memberModuleIds: [],
    engineDependencies: [
      'mayer',
      'spectral',
      'vagal_dynamics',
      'vagal_age',
      'polyvagal',
      'resilience',
      'lens',
      'cardiopulmonary',
      'coherence_memory',
      'pacer',
      'syntropy_wave'
    ]
  },
  {
    id: 'master_vagal_hub',
    title: 'Master Vagal & Autonomic Hub',
    shortTitle: 'Master Vagal Hub',
    subtitle: 'Vagal Brake/PRSA, Berntson + O-Info/PID Compass, Multi-Lag Poincare, Costa HRF, Hysteresis/HRA, Vagal Age, Reflex Battery',
    chapter: 'CLINICAL',
    memberModuleIds: ['vagal_dynamics', 'polyvagal', 'lens', 'hysteresis', 'vagal_age', 'neuro'],
    extraTabIds: ['reflex_battery'],
    engineDependencies: ['vagal_dynamics', 'polyvagal', 'poincare', 'lens', 'hysteresis', 'vagal_age', 'neuro', 'resilience']
  },
  {
    id: 'resonance_suite',
    title: 'Resonance & Cardiopulmonary Suite',
    shortTitle: 'Resonance & Breath',
    subtitle: '0.1 Hz Mayer Resonator, Resonance Sweeper, MBD/ICI/CGSA Spectral Lab, ARX Cardiopulmonary Coupling & Breath Studio',
    chapter: 'CLINICAL',
    memberModuleIds: ['mayer', 'resonance', 'spectral', 'cardiopulmonary', 'pacer'],
    engineDependencies: ['mayer', 'resonance', 'spectral', 'cardiopulmonary', 'pacer', 'harmonics']
  },
  {
    id: 'clinical_ecg_suite',
    title: 'Clinical 130 Hz ECG & Electrophysiology',
    shortTitle: '130 Hz ECG Suite',
    subtitle: 'Live 130 Hz ECG/QTVI/EDR, Pulse Tachogram, T-Wave Alternans, VCG Loop/Baselli 4-Pole, Envelope Carrier & Chrono-Strata 24h',
    chapter: 'CLINICAL',
    memberModuleIds: ['ecg', 'pulse', 'alternans', 'loop', 'carrier', 'strata'],
    engineDependencies: ['ecg', 'pulse', 'alternans', 'loop', 'carrier', 'strata']
  },
  {
    id: 'nonlinear_suite',
    title: 'Nonlinear Complexity & Phase-Space Suite',
    shortTitle: 'Nonlinear & Phase',
    subtitle: 'RCMSE + DDFA + DistEn/h-Decay + CIMVA/Maestri, Takens 3D Attractor, RQA + Symbolic/Visibility Graph, Distribution & Syntropy',
    chapter: 'NONLINEAR',
    memberModuleIds: ['resilience', 'poincare', 'lorenz', 'recurrence', 'distribution', 'syntropy_wave'],
    engineDependencies: ['poincare', 'resilience', 'lorenz', 'recurrence', 'distribution', 'syntropy_wave']
  },
  {
    id: 'mechanics_somatic_suite',
    title: 'Cardiac Mechanics, Vascular & Somatic Suite',
    shortTitle: 'Mechanics & Somatic',
    subtitle: 'SCG Valve Kinematics, Electromechanical PEP, Vascular PPG/PTT & Baselli Loop, Biomechanics/Step Guard & Diastolic Zero-Point',
    chapter: 'SOMATIC',
    memberModuleIds: ['seismic', 'spark', 'vascular', 'biomechanical', 'zeropoint'],
    engineDependencies: ['seismic', 'spark', 'vascular', 'biomechanical', 'zeropoint', 'bentov_wave']
  },
  {
    id: 'acoustic_harmonic_suite',
    title: 'Acoustic, Voice & Harmonic Biofeedback',
    shortTitle: 'Acoustic & Harmonics',
    subtitle: 'Sonic Voice Formant Mirror (Cysarz Vocal Sync), Planetary/Schumann Tuner & Cardiac Musical Temperaments + CGSA',
    chapter: 'SOMATIC',
    memberModuleIds: ['sonic', 'tuner', 'harmonics'],
    engineDependencies: ['sonic', 'tuner', 'harmonics', 'spectral']
  },
  {
    id: 'contemplative_lab_suite',
    title: 'Contemplative & Psychophysics Lab',
    shortTitle: 'Contemplative Lab',
    subtitle: 'Bentov 7 Hz Aortic Standing Wave, Exhale-Gated HEP Interoception, Subjective Time-Dilation & Pre-Stimulus Oracle Lab',
    chapter: 'SANCTUARY',
    memberModuleIds: ['bentov_wave', 'interoception_lab', 'time_dilation', 'prestimulus_lab'],
    engineDependencies: ['bentov_wave', 'interoception_lab', 'time_dilation', 'prestimulus_lab', 'cardiopulmonary']
  },
  {
    id: 'frontier_3d_suite',
    title: 'Frontier 3D Biophysics & Field Suite',
    shortTitle: 'Frontier 3D Fields',
    subtitle: '3D Helical Heart (HVMB), MCG Magnetic Dipole, Heart-DNA Harmonic Braid & 4-Channel Bio-Information Carrier',
    chapter: 'FRONTIER',
    memberModuleIds: ['hvmb_heart', 'mcg_dipole', 'heart_dna', 'bioinfo_carrier'],
    engineDependencies: ['hvmb_heart', 'mcg_dipole', 'heart_dna', 'bioinfo_carrier', 'carrier', 'seismic']
  },
  {
    id: 'dyadic_memory_suite',
    title: 'Dyadic Sync, Space Weather & Personal Memory',
    shortTitle: 'Dyadic & Memory',
    subtitle: 'Two-Heart Dyadic Synchronization, Live NOAA Space-Weather Geo-HRV Journal & Adaptive Empirical-Bayes Coherence Memory',
    chapter: 'FRONTIER',
    memberModuleIds: ['dyadic_sync', 'space_weather', 'coherence_memory'],
    engineDependencies: ['dyadic_sync', 'space_weather', 'coherence_memory', 'tuner', 'spectral']
  },
  {
    id: 'diagnostics_telemetry_suite',
    title: 'System Diagnostics & Hardware Telemetry',
    shortTitle: 'Diagnostics & SQI',
    subtitle: 'Polar H10 BLE/PMD Telemetry, Kamath Sanitizer/HRT, Master Raw DSP Inspector, C-GRASP Guardrails & Maestri Frontier Core',
    chapter: 'CLINICAL',
    memberModuleIds: ['telemetry', 'diagnostics'],
    engineDependencies: ['telemetry', 'diagnostics']
  }
];

export const CONSOLIDATED_SUITE_MAP: Record<ConsolidatedSuiteId, ConsolidatedSuiteSpec> =
  CONSOLIDATED_SUITE_SPECS.reduce((acc, spec) => {
    acc[spec.id] = spec;
    return acc;
  }, {} as Record<ConsolidatedSuiteId, ConsolidatedSuiteSpec>);

export const ALL_CONSOLIDATED_SUITE_IDS: ConsolidatedSuiteId[] = CONSOLIDATED_SUITE_SPECS.map(s => s.id);

/** Reverse lookup: maps any legacy 44-module ID (or extra tab ID like reflex_battery) to its parent consolidated suite. */
export const LEGACY_TO_SUITE_MAP: Record<string, ConsolidatedSuiteId> = (() => {
  const map: Record<string, ConsolidatedSuiteId> = {};
  for (const spec of CONSOLIDATED_SUITE_SPECS) {
    for (const mid of spec.memberModuleIds) {
      map[mid] = spec.id;
    }
    for (const tid of spec.extraTabIds ?? []) {
      map[tid] = spec.id;
    }
  }
  return map;
})();

export function isConsolidatedSuiteId(id: string): id is ConsolidatedSuiteId {
  return Object.prototype.hasOwnProperty.call(CONSOLIDATED_SUITE_MAP, id);
}

export function getParentSuiteId(moduleOrTabId: string): ConsolidatedSuiteId | null {
  return LEGACY_TO_SUITE_MAP[moduleOrTabId] ?? null;
}

export interface EngineCapabilities {
  carrierAndEcg: boolean;
  vascular: boolean;
  zeroPoint: boolean;
  hysteresis: boolean;
  mse: boolean;
  oracle: boolean;
  tvArPoles: boolean;
  arxRespSplit: boolean;
  bivariateAutonomic: boolean;
  poincareExtended: boolean;
  cimvaCsd: boolean;
  ddfa: boolean;
  highOrderInfo: boolean;
  mbdAndIci: boolean;
  cgsa: boolean;
  nonlinearHeavy: boolean; // advancedComplexity, maestriNonlinear, distEntropy
  takensInfoFlow: boolean;
  bentovAcc: boolean;
}

/**
 * Expands any active consolidated suite IDs in `poweredModules` into their
 * constituent legacy module IDs so both `signalProcessing.ts` and `beatPipeline.ts`
 * unlock every needed DSP solver with zero starvation.
 */
export function expandPoweredModules(
  poweredModules: Record<string, boolean> = {}
): Record<string, boolean> {
  const keys = Object.keys(poweredModules);
  if (keys.length === 0) return {};

  const expanded: Record<string, boolean> = { ...poweredModules };
  for (const spec of CONSOLIDATED_SUITE_SPECS) {
    if (poweredModules[spec.id] === true) {
      for (const dep of spec.engineDependencies) {
        expanded[dep] = true;
      }
      for (const mid of spec.memberModuleIds) {
        expanded[mid] = true;
      }
    }
  }
  return expanded;
}

/**
 * Resolves explicit capability demand flags from `poweredModules` (supporting
 * both legacy 44-module IDs and the 11 consolidated suite IDs).
 */
export function resolveEngineCapabilities(
  poweredModules: Record<string, boolean> = {}
): EngineCapabilities {
  const expanded = expandPoweredModules(poweredModules);
  const hasKeys = Object.keys(expanded).length > 0;
  const on = (...ids: string[]) =>
    !hasKeys || ids.some(id => expanded[id] === true);

  return {
    carrierAndEcg: on('carrier', 'hvmb_heart', 'alternans', 'bioinfo_carrier', 'mcg_dipole', 'ecg', 'diagnostics', 'clinical_ecg_suite'),
    vascular: on('vascular', 'mechanics_somatic_suite', 'diagnostics'),
    zeroPoint: on('zeropoint', 'mechanics_somatic_suite', 'diagnostics'),
    hysteresis: on('hysteresis', 'master_vagal_hub', 'diagnostics'),
    mse: on('resilience', 'nonlinear_suite', 'holistic_dashboard', 'diagnostics'),
    oracle: on('prestimulus_lab', 'contemplative_lab_suite', 'diagnostics'),
    tvArPoles: on('spectral', 'mayer', 'pacer', 'loop', 'resonance_suite', 'holistic_dashboard', 'diagnostics'),
    arxRespSplit: on('cardiopulmonary', 'interoception_lab', 'resonance_suite', 'contemplative_lab_suite', 'holistic_dashboard', 'diagnostics'),
    bivariateAutonomic: on('polyvagal', 'vagal_dynamics', 'master_vagal_hub', 'holistic_dashboard', 'diagnostics'),
    poincareExtended: on('poincare', 'master_vagal_hub', 'nonlinear_suite', 'diagnostics'),
    cimvaCsd: on('resilience', 'hysteresis', 'master_vagal_hub', 'nonlinear_suite', 'holistic_dashboard', 'diagnostics'),
    ddfa: on('resilience', 'nonlinear_suite', 'holistic_dashboard', 'master_vagal_hub', 'diagnostics'),
    highOrderInfo: on('polyvagal', 'cardiopulmonary', 'master_vagal_hub', 'resonance_suite', 'holistic_dashboard', 'diagnostics'),
    mbdAndIci: on('spectral', 'mayer', 'resonance_suite', 'diagnostics'),
    cgsa: on('harmonics', 'spectral', 'mayer', 'resonance_suite', 'acoustic_harmonic_suite', 'holistic_dashboard', 'diagnostics'),
    nonlinearHeavy: on('resilience', 'lens', 'syntropy_wave', 'recurrence', 'nonlinear_suite', 'master_vagal_hub', 'holistic_dashboard', 'diagnostics'),
    takensInfoFlow: on('lorenz', 'syntropy_wave', 'nonlinear_suite', 'diagnostics'),
    bentovAcc: on('bentov_wave', 'time_dilation', 'zeropoint', 'contemplative_lab_suite', 'mechanics_somatic_suite')
  };
}
