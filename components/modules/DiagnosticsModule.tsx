import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Database,
  ShieldAlert,
  Radio,
  Info,
  X,
  BookOpen,
  Search,
  Download,
  FileSpreadsheet,
  Sparkles,
  Volume2,
  Copy,
  Check,
  Lock,
  Unlock,
  Bell,
  BellOff,
  Circle,
  Square,
  Cpu,
  ChevronDown,
  ChevronUp,
  Trash2
} from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import {
  DiagnosticsMetrics,
  TuningSystem,
  HvmbMetrics,
  SyntropyMetrics,
  HeartDnaMetrics,
  SimPreset,
} from '../../types';
import { PolarPmdStats } from '../../services/polarPmd';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { DiagnosticsSpectrogram, SpectrumPoint } from '../DiagnosticsSpectrogram';
import { definitions } from '../../data/glossary';
import { DualLensPanel, GlobalLensContext, ScienceLens } from '../shared/DualLensCard';
import { HeaderStatusReadout, ActionToggleButton, ActionSegmentedControl } from '../shared/ModuleTemplatePrimitives';
import {
  LOCAL_GLOSSARY,
  REFERENCE_RANGES,
  ZERO_MEANS_NO_SOURCE,
  INTUITIVE_COPY,
  FRONTIER_COPY,
} from './diagnostics/diagnosticsCatalog';
import { ProvocativeReflexBattery } from './research/ProvocativeReflexBattery';
import { HrCorrectionToggleStrip, IciPrecisionStrip, MaestriFrontierPanel } from './research/ResearchTelemetryStrips';
import { computeIciPrecisionTfd } from '../../services/advancedNeurocardiologyDsp';
import { loadContextTags, saveContextTags } from '../../services/chronobiologyStore';

interface MetricDefinition {
  id: string;
  name: string;
  module: string;
  b: string;
  i: string;
  a: string;
  eq: string;
  category: string;
}

// Build an O(1) lookup map once at module load instead of scanning nested arrays per row per beat
const GLOSSARY_MAP: Map<string, MetricDefinition> = (() => {
  const map = new Map<string, MetricDefinition>();
  for (const cat of definitions) {
    for (const m of cat.metrics) {
      map.set(m.id, { ...m, category: cat.category });
    }
  }
  // Fill gaps with diagnostics-local definitions so every info icon opens something.
  for (const m of LOCAL_GLOSSARY) {
    if (!map.has(m.id)) map.set(m.id, m);
  }
  return map;
})();

type CategoryFilter =
  | 'all'
  | 'autonomic'
  | 'spectral'
  | 'electrophysiology'
  | 'biomechanics'
  | 'frontier';

const CATEGORY_TABS: { id: CategoryFilter; label: string; plain: string }[] = [
  { id: 'all', label: 'All Metrics', plain: 'Everything' },
  { id: 'autonomic', label: 'Autonomic & HRV', plain: 'Calm & stress' },
  { id: 'spectral', label: 'Spectral & Chaos', plain: 'Rhythm patterns' },
  { id: 'electrophysiology', label: 'Electrophysiology', plain: 'Heartbeat signal' },
  { id: 'biomechanics', label: 'Biomechanics & Audio', plain: 'Body & voice' },
  { id: 'frontier', label: 'Frontier Models', plain: 'Big ideas' },
];

interface MetricRowSpec {
  key: string;
  label: string;
  val: string;
  unit?: string;
  desc: string;
  tone?: 'default' | 'cyan' | 'emerald' | 'amber' | 'violet' | 'rose';
  glossaryId?: string;
}

interface MetricSectionSpec {
  /** Plain-language section title shown in the Intuitive lens. */
  plainTitle?: string;
  id: string;
  category: Exclude<CategoryFilter, 'all'>;
  title: string;
  accent: string;
  rows: MetricRowSpec[];
}

interface Props {
  metrics: DiagnosticsMetrics;
  visualizerData: SpectrumPoint[];
  onSetTuningSystem: (sys: TuningSystem) => void;
  hvmb?: HvmbMetrics;
  syntropy?: SyntropyMetrics;
  heartDna?: HeartDnaMetrics;
  pmdStats?: PolarPmdStats | null;
  isSimulating?: boolean;
  simPreset?: SimPreset;
  rrCount?: number;
  rrIntervals?: number[];
  bpm?: number;
  id: string;
  index: number;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart: (e: React.DragEvent, i: number) => void;
  onDragOver: (e: React.DragEvent, i: number) => void;
  onDrop: (e: React.DragEvent, i: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

type RangeStatus = 'low' | 'typical' | 'high' | 'none';

interface DisplayRow extends MetricRowSpec {
  num: number;
  noSource: boolean;
  status: RangeStatus;
  range?: { low: number; high: number };
}

interface DisplaySection extends Omit<MetricSectionSpec, 'rows'> {
  rows: DisplayRow[];
}

interface RecordedSample {
  t: string;
  bpm: number;
  values: Record<string, string>;
}

const SETTLE_MS = 3000;
const MAX_RECORDS = 5000;
const CHIME_PREF_KEY = 'heart.diagnostics.chimeOn';

function readPref(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === '1';
  } catch {
    return fallback;
  }
}

function writePref(key: string, value: boolean) {
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
}

/** Attach numeric value, source presence, reference-range status and lens copy to a row. */
function decorateRow(r: MetricRowSpec, lens: ScienceLens): DisplayRow {
  const nums = (r.val.match(/-?\d+(\.\d+)?/g) || []).map(Number);
  const num = nums.length ? nums[0] : NaN;
  const noSource =
    nums.length === 0 || (ZERO_MEANS_NO_SOURCE.has(r.key) && nums.every((n) => n === 0));
  const range = REFERENCE_RANGES[r.key];
  let status: RangeStatus = 'none';
  if (range && !noSource && Number.isFinite(num)) {
    status = num < range.low ? 'low' : num > range.high ? 'high' : 'typical';
  }
  let label = r.label;
  let desc = r.desc;
  if (lens === 'INTUITIVE' && INTUITIVE_COPY[r.key]) {
    label = INTUITIVE_COPY[r.key].label;
    desc = INTUITIVE_COPY[r.key].desc;
  } else if (lens === 'FRONTIER' && FRONTIER_COPY[r.key]) {
    desc = FRONTIER_COPY[r.key];
  }
  return { ...r, label, desc, num, noSource, status, range };
}

const fmt = (val: number | undefined | null, digits = 1): string =>
  typeof val === 'number' && Number.isFinite(val) ? val.toFixed(digits) : '--';

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function buildSections(
  metrics: DiagnosticsMetrics,
  hvmb: HvmbMetrics | undefined,
  syntropy: SyntropyMetrics | undefined,
  heartDna: HeartDnaMetrics | undefined,
  isDarkMode: boolean
): MetricSectionSpec[] {
  const sqi = metrics.signalQualityIndex ?? 100;
  const artifact = metrics.readinessArtifacts ?? 0;

  return [
    {
      id: 'signal_integrity',
      category: 'autonomic',
      title: 'Signal Integrity & Readiness',
      plainTitle: 'Signal & readiness',
      accent: isDarkMode ? 'text-cyan-400' : 'text-cyan-700',
      rows: [
        {
          key: 'sqi',
          label: 'Signal Quality Index (SQI)',
          val: fmt(sqi, 0),
          unit: '%',
          desc: 'Sensor Contact & Noise Ratio',
          tone: sqi >= 80 ? 'emerald' : sqi >= 50 ? 'amber' : 'rose',
        },
        {
          key: 'artifact_rate',
          label: 'RR Artifact Ratio',
          val: fmt(artifact, 1),
          unit: '%',
          desc: 'Ectopic / Movement Beat Filter',
          tone: artifact < 5 ? 'emerald' : 'amber',
          glossaryId: 'artifact',
        },
        {
          key: 'readiness',
          label: 'ANS Readiness Score',
          val: fmt(metrics.readinessScore, 0),
          unit: '/100',
          desc: `Zone: ${metrics.readinessZone || 'CALIBRATING'}`,
          tone: 'cyan',
          glossaryId: 'readiness',
        },
        {
          key: 'vagal_eff',
          label: 'Vagal Efficiency',
          val: fmt(metrics.vagalEfficiency, 2),
          unit: 'ms/bpm',
          desc: 'Dynamic RSA-to-Heart-Rate Slope',
          tone: 'emerald',
        },
        {
          key: 'hysteresis',
          label: 'Vagal Hysteresis Area',
          val: fmt(metrics.hysteresisArea, 1),
          unit: 'ms·bpm',
          desc: 'Autonomic Acceleration/Recovery Loop',
          glossaryId: 'hysteresis',
        },
        {
          key: 'elasticity',
          label: 'Recovery Elasticity',
          val: fmt(metrics.recoveryElasticity, 2),
          unit: 'ratio',
          desc: 'Post-Exertion Return Velocity',
        },
        {
          key: 'cognitive_cap',
          label: 'Neuro-Capacitance',
          val: fmt(metrics.cognitive?.capacitance, 0),
          unit: '%',
          desc: `Prefrontal Reserve (${metrics.cognitive?.state || 'OK'})`,
          tone: 'violet',
          glossaryId: 'capacitance',
        },
      ],
    },
    {
      id: 'time_domain',
      category: 'autonomic',
      title: 'Time-Domain & Geometric HRV',
      plainTitle: 'Heartbeat variation',
      accent: isDarkMode ? 'text-emerald-400' : 'text-emerald-700',
      rows: [
        {
          key: 'rmssd',
          label: 'RMSSD',
          val: fmt(metrics.rmssd, 1),
          unit: 'ms',
          desc: `ln(RMSSD): ${fmt(metrics.vagalLogRmssd, 2)} · Bio-Age ${fmt(metrics.vagalPhysioAge, 0)}y`,
          tone: 'emerald',
          glossaryId: 'rmssd',
        },
        {
          key: 'sdnn',
          label: 'SDNN',
          val: fmt(metrics.sdnn, 1),
          unit: 'ms',
          desc: 'Total Global HRV Variance',
          tone: 'cyan',
          glossaryId: 'sdnn',
        },
        {
          key: 'pnn50',
          label: 'pNN50 / NN50',
          val: `${fmt(metrics.pnn50, 1)}%`,
          desc: `${Math.round(metrics.nn50 || 0)} adjacent pairs > 50 ms`,
          glossaryId: 'pnn50',
        },
        {
          key: 'sdsd',
          label: 'SDSD',
          val: fmt(metrics.sdsd, 1),
          unit: 'ms',
          desc: 'Std Dev of Successive RR Diffs',
          glossaryId: 'sdsd',
        },
        {
          key: 'hti',
          label: 'Triangular Index (HTI)',
          val: fmt(metrics.hti, 1),
          unit: 'idx',
          desc: `TINN ${fmt(metrics.tinn, 0)} ms · Baevsky SI ${fmt(metrics.stressIndex, 0)}`,
          glossaryId: 'hti',
        },
        {
          key: 'dc',
          label: 'Deceleration Capacity (DC)',
          val: fmt(metrics.decelerationCapacity, 1),
          unit: 'ms',
          desc: 'PRSA Vagal Braking Gain',
          tone: 'emerald',
          glossaryId: 'dc',
        },
        {
          key: 'ac',
          label: 'Acceleration Capacity (AC)',
          val: fmt(metrics.accelerationCapacity, 1),
          unit: 'ms',
          desc: 'PRSA Sympathetic Drive',
          tone: 'amber',
          glossaryId: 'ac',
        },
        {
          key: 'cv_rr',
          label: 'CV-RR / MAD',
          val: `${fmt(metrics.cv, 2)}%`,
          desc: `Median Abs Dev: ${fmt(metrics.mad, 1)} ms`,
        },
        {
          key: 'skew_kurt',
          label: 'Skewness / Kurtosis',
          val: `${fmt(metrics.skewness, 2)} / ${fmt(metrics.kurtosis, 2)}`,
          desc: 'RR Distribution Shape Moments',
          glossaryId: 'skew',
        },
      ],
    },
    {
      id: 'spectral_domain',
      category: 'spectral',
      title: 'Spectral Band Power & Cardiopulmonary Lock',
      plainTitle: 'Rhythm waves & breathing',
      accent: isDarkMode ? 'text-amber-400' : 'text-amber-700',
      rows: [
        {
          key: 'total_power',
          label: 'Total Power',
          val: fmt(metrics.totalPower, 0),
          unit: 'ms²',
          desc: 'Integrated Variance (0–0.40 Hz)',
          tone: 'amber',
          glossaryId: 'totpow',
        },
        {
          key: 'vlf',
          label: 'VLF Power (0.003–0.04 Hz)',
          val: fmt(metrics.vlf, 0),
          unit: 'ms²',
          desc: 'Thermoregulatory & Intrinsic Cardiac Rhythm',
          glossaryId: 'vlf',
        },
        {
          key: 'lf',
          label: 'LF Power (0.04–0.15 Hz)',
          val: fmt(metrics.lf, 0),
          unit: 'ms²',
          desc: 'Baroreflex / Mayer Loop Energy',
          tone: 'amber',
          glossaryId: 'lf',
        },
        {
          key: 'hf',
          label: 'HF Power (0.15–0.40 Hz)',
          val: fmt(metrics.hf, 0),
          unit: 'ms²',
          desc: 'Respiratory Sinus Arrhythmia (Vagal)',
          tone: 'cyan',
          glossaryId: 'hf',
        },
        {
          key: 'lf_hf',
          label: 'LF / HF Ratio',
          val: fmt(metrics.lfHfRatio, 2),
          unit: 'ratio',
          desc: `Normalized: ${fmt(metrics.lfNu, 0)}% LF / ${fmt(metrics.hfNu, 0)}% HF`,
          glossaryId: 'lfhf',
        },
        {
          key: 'mayer_band',
          label: 'Mayer Peak / Purity',
          val: `${fmt(metrics.mayerPeak, 3)} Hz`,
          desc: `Power ${fmt(metrics.mayerPower, 0)} ms² · Purity ${fmt(metrics.mayerPurity, 0)}%`,
          tone: 'amber',
        },
        {
          key: 'cpc',
          label: 'Cardiopulmonary Coherence',
          val: fmt((metrics.cpcCoherence || 0) * 100, 0),
          unit: '%',
          desc: 'Heart-Respiration Cross-Spectral Lock',
          tone: 'cyan',
          glossaryId: 'cpc',
        },
        {
          key: 'wavelet_bands',
          label: 'Haar Wavelet (D3 / D4 / A4)',
          val: `${fmt(metrics.wavelet?.d3Energy, 0)} / ${fmt(metrics.wavelet?.d4Energy, 0)} / ${fmt(metrics.wavelet?.a4Energy, 0)}`,
          unit: 'ms²',
          desc: 'Fast Vagal / Baroreflex / Slow Drift',
          glossaryId: 'd3',
        },
      ],
    },
    {
      id: 'nonlinear_chaos',
      category: 'spectral',
      title: 'Nonlinear Dynamics, Fractals & Entropy',
      plainTitle: 'Rhythm complexity',
      accent: isDarkMode ? 'text-violet-400' : 'text-violet-700',
      rows: [
        {
          key: 'dfa_a1',
          label: 'DFA Alpha-1 (Short-Range)',
          val: fmt(metrics.alpha1, 2),
          unit: 'α₁',
          desc: 'Fractal Self-Similarity (1.0 ≈ 1/f Pink)',
          tone: 'violet',
          glossaryId: 'alpha1',
        },
        {
          key: 'dfa_a2',
          label: 'DFA Alpha-2 (Long-Range)',
          val: fmt(metrics.alpha2, 2),
          unit: 'α₂',
          desc: 'Macro-Scale Regulatory Memory',
          glossaryId: 'alpha2',
        },
        {
          key: 'samp_en',
          label: 'Sample Entropy',
          val: fmt(metrics.sampEn, 2),
          unit: 'nats',
          desc: `Spectral Entropy: ${fmt(metrics.spectralEntropy, 2)}`,
          tone: 'cyan',
          glossaryId: 'sampen',
        },
        {
          key: 'lyapunov',
          label: 'Largest Lyapunov Exponent',
          val: fmt(metrics.lyapunovExponent, 3),
          unit: 'LLE',
          desc: `Correntropy: ${fmt(metrics.correntropy, 3)}`,
        },
        {
          key: 'rqa_det',
          label: 'RQA Determinism / Recurrence',
          val: `${fmt(metrics.rqa?.det, 1)}%`,
          desc: `REC ${fmt(metrics.rqa?.rec, 1)}% · Lmax ${fmt(metrics.rqa?.lmax, 0)} (${metrics.rqa?.state || 'CALIBRATING'})`,
          tone: 'emerald',
          glossaryId: 'det',
        },
        {
          key: 'poincare_sd',
          label: 'Poincaré SD1 / SD2',
          val: `${fmt(metrics.sd1, 1)} / ${fmt(metrics.sd2, 1)}`,
          unit: 'ms',
          desc: `CVI ${fmt(metrics.cvi, 2)} · CSI ${fmt(metrics.csi, 2)}`,
        },
        {
          key: 'porta_guzik',
          label: 'Porta / Guzik Asymmetry',
          val: `${fmt(metrics.portaIndex, 1)}% / ${fmt(metrics.guzikIndex, 1)}%`,
          desc: `Time Irreversibility: ${fmt(metrics.timeIrreversibility, 2)}`,
          glossaryId: 'porta',
        },
        {
          key: 'frag_pas',
          label: 'Fragmentation (PAS / TPR)',
          val: `${fmt(metrics.pas, 1)}%`,
          desc: `Turning Point Ratio: ${fmt(metrics.turningPointRatio, 2)}`,
          tone: (metrics.pas || 0) > 65 ? 'amber' : 'default',
          glossaryId: 'pas',
        },
        {
          key: 'mse_ci',
          label: 'Multiscale Entropy (CI)',
          val: fmt(metrics.mse?.complexityIndex ?? metrics.multiscaleEntropy, 2),
          unit: 'area',
          desc: 'Cross-Scale Adaptive Complexity Integral',
          glossaryId: 'mse_ci',
        },
      ],
    },
    {
      id: 'electrophysiology',
      category: 'electrophysiology',
      title: 'Single-Lead Electrophysiology (Research Indices)',
      plainTitle: 'Heartbeat signal shape',
      accent: isDarkMode ? 'text-rose-400' : 'text-rose-700',
      rows: [
        {
          key: 'qrs_width',
          label: 'QRS Duration (Est.)',
          val: fmt(metrics.qrsDuration, 0),
          unit: 'ms',
          desc: 'Single-Lead Ventricular Depolarization Width',
          glossaryId: 'qrs',
        },
        {
          key: 'qtc',
          label: 'QTc Interval (Bazett Est.)',
          val: fmt(metrics.qtc, 0),
          unit: 'ms',
          desc: 'Rate-Corrected Repolarization Proxy (Non-Diagnostic)',
          glossaryId: 'qtc',
        },
        {
          key: 'carrier_amp',
          label: 'R-Wave Carrier Amplitude',
          val: fmt(metrics.carrierAmp, 2),
          unit: 'mV',
          desc: `Carrier Integrity ${fmt(metrics.carrierIntegrity, 0)}% · Jitter ${fmt(metrics.carrierJitter, 1)}%`,
          tone: 'cyan',
        },
        {
          key: 'twa',
          label: 'T-Wave Alternans Index',
          val: fmt(metrics.twa?.alternansVolts, 1),
          unit: 'µV',
          desc: `Odd/Even Repolarization Delta (${metrics.twa?.beatParity || 'ODD'}) · Non-Diagnostic`,
          glossaryId: 'twa',
        },
        {
          key: 'edr',
          label: 'Derived Respiration Rate',
          val: fmt(metrics.respRate, 1),
          unit: 'bpm',
          desc: 'RSA & R-Wave Amplitude Modulation Rate',
          tone: 'emerald',
        },
        {
          key: 'pep',
          label: 'Pre-Ejection Period (PEP)',
          val: fmt(metrics.pepLatency, 0),
          unit: 'ms',
          desc: 'ECG Q-Peak to SCG Aortic Valve Opening',
          tone: 'amber',
          glossaryId: 'pep',
        },
        {
          key: 'zp_noise',
          label: 'Diastolic Quiet Floor',
          val: fmt(metrics.noise_level_mv, 3),
          unit: 'mV',
          desc: `Zero-Point Score ${fmt(metrics.zpScore, 0)}% (${metrics.zpState || 'CALIBRATING'})`,
        },
      ],
    },
    {
      id: 'biomechanics',
      category: 'biomechanics',
      title: 'Seismocardiography, Biomechanics & Voice',
      plainTitle: 'Chest taps, posture & voice',
      accent: isDarkMode ? 'text-sky-400' : 'text-sky-700',
      rows: [
        {
          key: 'valve_crisp',
          label: 'Valve Closure Crispness',
          val: fmt(metrics.seismic?.valveCrispness, 0),
          unit: '%',
          desc: 'SCG Z-Axis Acoustic Impulse Sharpness',
          tone: 'cyan',
          glossaryId: 'valve',
        },
        {
          key: 'contractility',
          label: 'Myocardial Impulse (SCG)',
          val: fmt(metrics.contractility, 1),
          unit: 'mG',
          desc: 'Chest-Wall Mechanical Recoil Energy',
        },
        {
          key: 'mech_resp',
          label: 'Mechanical Breath Rate',
          val: fmt(metrics.mechRespRate, 1),
          unit: 'bpm',
          desc: '3-Axis Accelerometer Thoracic Expansion',
        },
        {
          key: 'posture',
          label: 'Thoracic Tilt Angle',
          val: fmt(metrics.postureAngle, 1),
          unit: '°',
          desc: 'Gravity-Vector Trunk Inclination',
          glossaryId: 'posture',
        },
        {
          key: 'sway',
          label: 'Postural Sway Frequency',
          val: fmt(metrics.swayFreq, 2),
          unit: 'Hz',
          desc: `Micro-Tremor: ${fmt(metrics.microTremor, 2)} mG`,
        },
        {
          key: 'gait_sym',
          label: 'Gait Harmonic Symmetry',
          val: fmt(metrics.gait?.symmetryIndex, 0),
          unit: '%',
          desc: `Cadence ${fmt(metrics.gait?.cadence, 0)} spm`,
          glossaryId: 'gait',
        },
        {
          key: 'voice_hnr',
          label: 'Vocal HNR / Formant',
          val: `${fmt(metrics.voice?.hnr, 1)} dB`,
          desc: `Formant Alignment ${fmt(metrics.voice?.formantTuning, 0)}%`,
          tone: 'violet',
          glossaryId: 'hnr',
        },
        {
          key: 'voice_jitter',
          label: 'Vocal Jitter / Shimmer',
          val: `${fmt(metrics.voice?.jitter, 2)}% / ${fmt(metrics.voice?.shimmer, 2)}%`,
          desc: 'Laryngeal Micro-Stability Indices',
          glossaryId: 'jitter',
        },
      ],
    },
    {
      id: 'frontier',
      category: 'frontier',
      title: 'Frontier Biophysics Models (Oschman 2015 / Fantappiè)',
      plainTitle: 'Big-idea models',
      accent: isDarkMode ? 'text-fuchsia-400' : 'text-fuchsia-700',
      rows: [
        {
          key: 'hvmb_scalar',
          label: 'HVMB Scalar Cancellation',
          val: fmt(hvmb?.scalarCancellationIndex, 1),
          unit: '%',
          desc: `Möbius State: ${hvmb?.mobiusState || 'CALIBRATING'}`,
          tone: 'violet',
        },
        {
          key: 'hvmb_torsion',
          label: 'HVMB Apical Twist Torsion',
          val: fmt(hvmb?.apicalTwistDeg, 1),
          unit: '°',
          desc: `Basal/Apical Coil Ratio ${fmt(hvmb?.basalCoilRatio, 2)}`,
          tone: 'cyan',
        },
        {
          key: 'hvmb_qtc',
          label: 'HVMB QTc (Bazett / Frid.)',
          val: `${fmt(hvmb?.qtcBazett, 0)} / ${fmt(hvmb?.qtcFridericia, 0)}`,
          unit: 'ms',
          desc: `Raw QT ${fmt(hvmb?.rawQtMs, 0)} ms · Non-Diagnostic`,
        },
        {
          key: 'syntropy_idx',
          label: 'Syntropy Index',
          val: fmt(syntropy?.syntropyIndex, 1),
          unit: '/100',
          desc: `Regime: ${syntropy?.regime || 'CALIBRATING'}`,
          tone: 'emerald',
        },
        {
          key: 'syntropy_net',
          label: 'Net Negentropy (S − E)',
          val: fmt(syntropy?.netNegentropy, 1),
          unit: 'Δ',
          desc: `Converging ${fmt(syntropy?.convergingGain, 0)} vs. Retarded ${fmt(syntropy?.retardedDivergence, 0)}`,
          tone: (syntropy?.netNegentropy || 0) >= 0 ? 'emerald' : 'amber',
        },
        {
          key: 'syntropy_mi',
          label: 'Predictive Mutual Info',
          val: fmt(syntropy?.predictiveMutualInfo, 3),
          unit: 'nats',
          desc: `Time-Asymmetry Bias ${fmt(syntropy?.timeAsymmetryBias, 1)}%`,
        },
        {
          key: 'dna_phi',
          label: 'Heart–DNA Φ Cascade Lock',
          val: fmt(heartDna?.phiCascadeLock, 1),
          unit: '%',
          desc: `Measured Φ Ratio ${fmt(heartDna?.measuredPhiRatio, 3)} (${heartDna?.dominantMode || 'CALIBRATING'})`,
          tone: 'amber',
        },
        {
          key: 'dna_coupling',
          label: 'Conformational Coupling',
          val: fmt(heartDna?.conformationalCouplingIndex, 1),
          unit: '%',
          desc: `Integer Lock ${fmt(heartDna?.integerHarmonicLock, 0)}% · Quefrency ${fmt(heartDna?.peakQuefrency, 2)} s`,
          tone: 'violet',
        },
      ],
    },
    {
      id: 'sanitization_hrt',
      category: 'autonomic',
      title: 'Signal Sanitization, Timing & Endogenous HRT (Pillar 4)',
      plainTitle: 'Signal cleaning & beat rebound',
      accent: isDarkMode ? 'text-emerald-400' : 'text-emerald-700',
      rows: [
        {
          key: 'kamath_repairs',
          label: 'Kamath Type A / B Repairs',
          val: metrics.sanitizerReport
            ? `${metrics.sanitizerReport.typeACount}A / ${metrics.sanitizerReport.typeBCount}B`
            : '0A / 0B',
          desc: metrics.sanitizerReport
            ? `Spline ≤4: ${metrics.sanitizerReport.splineRepairedCount} · Max ectopic run: ${metrics.sanitizerReport.maxConsecutiveEctopic}`
            : 'Hybrid double-trigger & missed-beat reconstruction',
          tone: 'emerald',
          glossaryId: 'kamath_sanitizer',
        },
        {
          key: 'epoch_validity',
          label: '5-Min Epoch Validity',
          val: metrics.sanitizerReport ? fmt(metrics.sanitizerReport.validEpochPct, 1) : '100.0',
          unit: '%',
          desc: metrics.sanitizerReport?.epochRejected
            ? 'REJECTED (<80% normal sinus beats)'
            : 'Valid sinus epoch (≥80% threshold)',
          tone: metrics.sanitizerReport?.epochRejected ? 'rose' : 'emerald',
          glossaryId: 'kamath_sanitizer',
        },
        {
          key: 'pagani_fit',
          label: 'Pagani Parabolic R-Peak Fit',
          val: metrics.sanitizerReport?.parabolicFitActive ? 'ACTIVE' : 'NATIVE',
          desc: metrics.sanitizerReport
            ? `${fmt(metrics.sanitizerReport.ecgSampleRateHz, 0)} Hz ECG · Sub-ms interpolation ${metrics.sanitizerReport.parabolicFitActive ? 'enabled (<250 Hz)' : 'not needed'}`
            : 'Parabolic vertex refinement below 250 Hz',
          tone: metrics.sanitizerReport?.parabolicFitActive ? 'cyan' : 'default',
          glossaryId: 'pagani_fit',
        },
        {
          key: 'prv_div',
          label: 'Optical PRV vs. ECG HRV',
          val: metrics.sanitizerReport ? fmt(metrics.sanitizerReport.prvDivergenceRatio, 2) : '1.00',
          unit: '×',
          desc: metrics.sanitizerReport?.prvDivergenceFlag
            ? 'Divergence flagged (PTT jitter inflating optical PRV)'
            : 'Optical PRV aligned with chest ECG RR',
          tone: metrics.sanitizerReport?.prvDivergenceFlag ? 'amber' : 'emerald',
          glossaryId: 'prv_divergence',
        },
        {
          key: 'hrt_tots',
          label: 'PVC Turbulence (TO / TS)',
          val:
            metrics.sanitizerReport && metrics.sanitizerReport.pvcCount > 0
              ? `${fmt(metrics.sanitizerReport.turbulenceOnset, 2)}% / ${fmt(metrics.sanitizerReport.turbulenceSlope, 1)}`
              : 'No PVC',
          unit: metrics.sanitizerReport && metrics.sanitizerReport.pvcCount > 0 ? 'ms/RR' : '',
          desc:
            metrics.sanitizerReport && metrics.sanitizerReport.pvcCount > 0
              ? `${metrics.sanitizerReport.pvcCount} PVC · ${metrics.sanitizerReport.hrtValid ? 'HRT valid' : 'provisional'} · DC ${fmt(metrics.decelerationCapacity, 1)} ms`
              : `Pre-sanitized ectopic tap · DC ${fmt(metrics.decelerationCapacity, 1)} ms`,
          tone:
            metrics.sanitizerReport && metrics.sanitizerReport.pvcCount > 0 && (metrics.sanitizerReport.turbulenceOnset >= 0 || metrics.sanitizerReport.turbulenceSlope <= 2.5)
              ? 'rose'
              : metrics.sanitizerReport && metrics.sanitizerReport.pvcCount > 0
              ? 'cyan'
              : 'default',
          glossaryId: 'hrt_tots',
        },
      ],
    },
    {
      id: 'nonstationary_criticality',
      category: 'frontier',
      title: 'Non-Stationary Ridges, 2D Autonomic & Criticality (Pillars 1–3)',
      plainTitle: 'Live wave ridges, 2D balance & early warnings',
      accent: isDarkMode ? 'text-cyan-400' : 'text-cyan-700',
      rows: [
        {
          key: 'mbd_if',
          label: 'MBD + CPL LF / HF Ridge IF',
          val: metrics.mbdCpl
            ? `${fmt(metrics.mbdCpl.currentLfHz, 3)} / ${fmt(metrics.mbdCpl.currentHfHz, 3)}`
            : '-- / --',
          unit: 'Hz',
          desc: metrics.mbdCpl
            ? `SNR ${fmt(metrics.mbdCpl.snrDb, 1)} dB${metrics.mbdCpl.tfpfApplied ? ' · TFPF active' : ''} · VLF excluded (<0.04 Hz)`
            : 'Hilbert analytic MBD + 10-connected CPL',
          tone: 'cyan',
          glossaryId: 'mbd_cpl',
        },
        {
          key: 'tvar_pole',
          label: 'TV-AR Dominant Pole |z|',
          val: metrics.tvArPoles?.dominantPole ? fmt(metrics.tvArPoles.dominantPole.radius, 3) : '--',
          desc: metrics.tvArPoles?.dominantPole
            ? `f = ${fmt(metrics.tvArPoles.dominantPole.freqHz, 3)} Hz · Sharpness ${fmt(metrics.tvArPoles.resonanceSharpness, 0)}%`
            : 'Cerutti–Bianchi–Mainardi z-plane pole radius',
          tone: (metrics.tvArPoles?.dominantPole?.radius ?? 0) > 0.85 ? 'emerald' : 'cyan',
          glossaryId: 'tvar_poles',
        },
        {
          key: 'arx_resp',
          label: 'Baselli ARX Resp. Share',
          val: metrics.arxRespSplit ? fmt(metrics.arxRespSplit.respSharePct, 1) : '--',
          unit: '%',
          desc: metrics.arxRespSplit
            ? `LF Resp Share ${fmt(metrics.arxRespSplit.lfRespSharePct, 0)}% · Non-resp ${fmt(100 - metrics.arxRespSplit.respSharePct, 1)}%`
            : 'Cross-spectral respiratory partial spectrum S_{t/r}',
          tone: 'violet',
        },
        {
          key: 'berntson_mode',
          label: 'Berntson 2D Mode & V_index',
          val: metrics.bivariateAutonomic
            ? `${metrics.bivariateAutonomic.quadrant.replace(/_/g, ' ')} · ${fmt(metrics.bivariateAutonomic.vIndex, 1)}`
            : '--',
          desc: metrics.bivariateAutonomic
            ? `PLF ${fmt(metrics.bivariateAutonomic.plfHz, 3)} Hz · Coumel CV ${fmt(metrics.bivariateAutonomic.coumelCvPct, 1)}%${metrics.bivariateAutonomic.coactivationAlpha1Alert ? ' · Tulppo α1 alert' : ''}`
            : '2D Sympathetic × Kiviniemi Vagal Plane',
          tone: metrics.bivariateAutonomic?.coactivationAlpha1Alert ? 'amber' : 'emerald',
          glossaryId: 'berntson_plane',
        },
        {
          key: 'fuzzy_pd2',
          label: 'FuzzyEn (1–5 / 6–20) · PD2',
          val: metrics.advancedComplexity
            ? `${fmt(metrics.advancedComplexity.fuzzyArea1to5, 1)} / ${fmt(metrics.advancedComplexity.fuzzyArea6to20, 1)} · ${fmt(metrics.advancedComplexity.pd2Median, 2)}`
            : '--',
          desc: metrics.poincareExtended
            ? `HRVF ${fmt(metrics.poincareExtended.hrvf * 100, 1)}% · Esperer: ${metrics.poincareExtended.espererClass}`
            : '20-scale FuzzyEn + Skinner PD2',
          tone: 'violet',
        },
        {
          key: 'hayano_beta',
          label: 'Hayano λ_25s · 1/f Slope β',
          val: metrics.advancedComplexity
            ? `${fmt(metrics.advancedComplexity.nonGaussianityLambda25, 2)} · ${fmt(metrics.advancedComplexity.spectralSlopeBeta, 2)}`
            : '--',
          desc: metrics.takensInfoFlow
            ? `3D Markov Δᵢ ${fmt(metrics.takensInfoFlow.netInfoFlow, 3)} · Scaling αᵢ ${fmt(metrics.takensInfoFlow.meanAlpha, 2)}`
            : 'Non-Gaussian burstiness & 1/f fractal slope',
          tone: (metrics.advancedComplexity?.nonGaussianityLambda25 ?? 0) > 0.65 ? 'amber' : 'cyan',
        },
        {
          key: 'cimva_csd',
          label: 'CIMVA Critical Slowing Down',
          val: metrics.cimvaCsd ? metrics.cimvaCsd.csdRiskLevel.replace(/_/g, ' ') : '--',
          desc: metrics.cimvaCsd
            ? `AR(1) ${fmt(metrics.cimvaCsd.lag1Autocorr, 2)} · Weber split: ${metrics.cimvaCsd.weberFastRecovery ? 'FAST (≥35.5 ms)' : 'DELAYED (<35.5 ms)'}`
            : '10m/2m rolling baseline & tipping-point index',
          tone:
            metrics.cimvaCsd?.csdRiskLevel === 'TIPPING_RISK'
              ? 'rose'
              : metrics.cimvaCsd?.csdRiskLevel === 'EARLY_WARNING'
              ? 'amber'
              : 'emerald',
          glossaryId: 'cimva_csd',
        },
      ],
    },
  ];
}

export const DiagnosticsModule: React.FC<Props> = ({
  metrics,
  visualizerData,
  hvmb,
  syntropy,
  heartDna,
  pmdStats,
  isSimulating = false,
  simPreset,
  rrCount = 0,
  rrIntervals = [],
  bpm = 0,
  isDarkMode = true,
  ...props
}) => {
  const [selectedMetricId, setSelectedMetricId] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [isHeld, setIsHeld] = useState(false);
  const [outOfRangeOnly, setOutOfRangeOnly] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [dspOpen, setDspOpen] = useState(true);
  const [chimeOn, setChimeOn] = useState<boolean>(() => readPref(CHIME_PREF_KEY, false));
  const [isRecording, setIsRecording] = useState(false);
  const [recordEverySec, setRecordEverySec] = useState<number>(15);
  const [recordCount, setRecordCount] = useState(0);
  const recordsRef = useRef<RecordedSample[]>([]);

  const { globalLens } = useContext(GlobalLensContext);
  const isActiveView = props.isPowered && !props.isMinimized;
  const plain = globalLens === 'INTUITIVE';

  // Latest live inputs, read by the settle timer and the recorder without re-subscribing.
  const latestRef = useRef({ metrics, hvmb, syntropy, heartDna });
  latestRef.current = { metrics, hvmb, syntropy, heartDna };

  // Track how often the DSP worker publishes new metrics (for the Raw DSP panel).
  const updateTimesRef = useRef<number[]>([]);
  useEffect(() => {
    const now = Date.now();
    const arr = updateTimesRef.current;
    arr.push(now);
    while (arr.length && now - arr[0] > 60000) arr.shift();
  }, [metrics]);

  // Calm readouts: displayed values settle on a fixed cadence instead of re-rendering every beat.
  const [snap, setSnap] = useState(() => ({ metrics, hvmb, syntropy, heartDna, at: Date.now() }));
  useEffect(() => {
    if (isHeld || !isActiveView) return;
    setSnap({ ...latestRef.current, at: Date.now() });
    const t = window.setInterval(() => setSnap({ ...latestRef.current, at: Date.now() }), SETTLE_MS);
    return () => window.clearInterval(t);
  }, [isHeld, isActiveView]);

  // Session recorder: logs live (unsettled) values at the chosen interval.
  useEffect(() => {
    if (!isRecording) return;
    const capture = () => {
      const l = latestRef.current;
      const rows = buildSections(l.metrics, l.hvmb, l.syntropy, l.heartDna, isDarkMode).flatMap((s) => s.rows);
      const values: Record<string, string> = {};
      for (const r of rows) values[r.key] = r.val;
      recordsRef.current.push({ t: new Date().toISOString(), bpm: latestBpmRef.current, values });
      if (recordsRef.current.length > MAX_RECORDS) recordsRef.current.shift();
      setRecordCount(recordsRef.current.length);
    };
    capture();
    const t = window.setInterval(capture, recordEverySec * 1000);
    return () => window.clearInterval(t);
  }, [isRecording, recordEverySec, isDarkMode]);
  const latestBpmRef = useRef(bpm);
  latestBpmRef.current = bpm;

  const selectedDef = selectedMetricId ? GLOSSARY_MAP.get(selectedMetricId) || null : null;

  const toneClass = (tone?: MetricRowSpec['tone']) => {
    switch (tone) {
      case 'cyan':
        return isDarkMode ? 'text-cyan-400' : 'text-cyan-700';
      case 'emerald':
        return isDarkMode ? 'text-emerald-400' : 'text-emerald-700';
      case 'amber':
        return isDarkMode ? 'text-amber-400' : 'text-amber-700';
      case 'violet':
        return isDarkMode ? 'text-violet-400' : 'text-violet-700';
      case 'rose':
        return isDarkMode ? 'text-rose-400' : 'text-rose-700';
      default:
        return isDarkMode ? 'text-slate-100' : 'text-slate-900';
    }
  };

  const sections: DisplaySection[] = useMemo(() => {
    const base = buildSections(snap.metrics, snap.hvmb, snap.syntropy, snap.heartDna, isDarkMode);
    const ordered =
      globalLens === 'FRONTIER'
        ? [...base.filter((s) => s.category === 'frontier'), ...base.filter((s) => s.category !== 'frontier')]
        : base;
    return ordered.map((sec) => ({
      ...sec,
      rows: sec.rows.map((r) => decorateRow(r, globalLens)),
    }));
  }, [snap, isDarkMode, globalLens]);

  const inactiveCount = useMemo(
    () => sections.reduce((acc, s) => acc + s.rows.filter((r) => r.noSource).length, 0),
    [sections]
  );
  const outOfRangeCount = useMemo(
    () => sections.reduce((acc, s) => acc + s.rows.filter((r) => r.status === 'low' || r.status === 'high').length, 0),
    [sections]
  );

  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sections
      .filter((sec) => activeCategory === 'all' || sec.category === activeCategory)
      .map((sec) => ({
        ...sec,
        rows: sec.rows.filter((r) => {
          if (!showInactive && r.noSource) return false;
          if (outOfRangeOnly && r.status !== 'low' && r.status !== 'high') return false;
          if (!q) return true;
          return (
            r.label.toLowerCase().includes(q) ||
            r.desc.toLowerCase().includes(q) ||
            r.val.toLowerCase().includes(q)
          );
        }),
      }))
      .filter((sec) => sec.rows.length > 0);
  }, [sections, activeCategory, searchQuery, showInactive, outOfRangeOnly]);

  const totalVisibleMetrics = useMemo(
    () => filteredSections.reduce((acc, s) => acc + s.rows.length, 0),
    [filteredSections]
  );

  const handleExportJson = () => {
    const timestamp = new Date().toISOString();
    const offlineIciPrecision =
      rrIntervals && rrIntervals.length >= 20
        ? computeIciPrecisionTfd(rrIntervals)
        : metrics.iciPrecision || null;
    const payload = {
      schemaVersion: '2.1.0',
      exportedAt: timestamp,
      source: {
        mode: isSimulating ? `SIMULATOR:${simPreset || 'RESONANCE_FLOW'}` : pmdStats?.deviceName || 'STANDBY',
        ecgActive: !!pmdStats?.ecgActive,
        accActive: !!pmdStats?.accActive,
        batteryLevel: pmdStats?.batteryLevel ?? null,
        bpm,
        rrBufferLength: rrCount,
      },
      classicalDiagnostics: metrics,
      offlineIciPrecision,
      frontierModels: {
        hvmb: hvmb || null,
        syntropy: syntropy || null,
        heartDna: heartDna || null,
      },
    };
    const stamp = timestamp.replace(/[:.]/g, '-').slice(0, 19);
    triggerDownload(
      `heart-diagnostics-snapshot-${stamp}.json`,
      JSON.stringify(payload, null, 2),
      'application/json'
    );
    setExportFeedback('JSON + Offline ICI saved');
    setTimeout(() => setExportFeedback(null), 2200);
  };

  const handleExportCsv = () => {
    const timestamp = new Date().toISOString();
    const header = ['timestamp', 'category', 'section', 'metric', 'value', 'unit', 'description'];
    const lines = [header.join(',')];
    const esc = (s: string) => `"${String(s).replace(/"/g, '""')}"`;

    for (const sec of sections) {
      for (const r of sec.rows) {
        lines.push(
          [
            esc(timestamp),
            esc(sec.category),
            esc(sec.title),
            esc(r.label),
            esc(r.val),
            esc(r.unit || ''),
            esc(r.desc),
          ].join(',')
        );
      }
    }
    const stamp = timestamp.replace(/[:.]/g, '-').slice(0, 19);
    triggerDownload(
      `heart-diagnostics-snapshot-${stamp}.csv`,
      lines.join('\n'),
      'text/csv;charset=utf-8'
    );
    setExportFeedback('CSV saved');
    setTimeout(() => setExportFeedback(null), 2200);
  };

  const handleCopyJson = async () => {
    const payload = {
      schemaVersion: '2.0.0',
      exportedAt: new Date().toISOString(),
      bpm,
      rrBufferLength: rrCount,
      sqi: metrics.signalQualityIndex ?? 100,
      rmssd: metrics.rmssd,
      sdnn: metrics.sdnn,
      readinessScore: metrics.readinessScore,
      cpcCoherence: metrics.cpcCoherence,
      classicalDiagnostics: metrics,
      frontierModels: {
        hvmb: hvmb || null,
        syntropy: syntropy || null,
        heartDna: heartDna || null
      }
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      handleExportJson();
    }
  };

  const handleSpeakSummary = () => {
    const sqiVal = Math.round(metrics.signalQualityIndex ?? 100);
    const rmssdVal = Number.isFinite(metrics.rmssd) ? Math.round(metrics.rmssd) : 0;
    const readinessVal = Number.isFinite(metrics.readinessScore) ? Math.round(metrics.readinessScore) : 0;
    const cpcPct = Math.round((metrics.cpcCoherence || 0) * 100);
    if (chimeOn) sensoryCueEngine.playChime('crystal', { freqHz: 528, gainScale: 0.5, force: true });
    sensoryCueEngine.speak(
      `Signal quality ${sqiVal} percent. Heart rate ${Math.round(bpm)} beats per minute. R M S S D ${rmssdVal} milliseconds. Cardiopulmonary lock ${cpcPct} percent. Readiness ${readinessVal}.`,
      { interrupt: true }
    );
  };

  const sqi = snap.metrics.signalQualityIndex ?? 100;
  const sqiAccent = sqi >= 80 ? '#34d399' : sqi >= 55 ? '#fbbf24' : '#f43f5e';
  const artifactPct = snap.metrics.readinessArtifacts ?? 0;
  const coachingCue =
    globalLens === 'INTUITIVE'
      ? sqi >= 80
        ? `Your sensor signal is clean. ${outOfRangeCount === 0 ? 'Everything with a normal range looks typical.' : `${outOfRangeCount} reading${outOfRangeCount === 1 ? ' is' : 's are'} outside the usual range; tap one to learn what it means.`}`
        : `The sensor signal is noisy (${fmt(sqi, 0)}% quality). Moisten the strap electrodes and sit still for a minute.`
      : globalLens === 'FRONTIER'
      ? sqi >= 80
        ? `Clean carrier (SQI ${fmt(sqi, 0)}%). Frontier models are listed first; read them alongside the empirical invariants below, not instead of them.`
        : `Carrier integrity low (SQI ${fmt(sqi, 0)}%). Frontier indices are unreliable until the signal is clean.`
      : sqi >= 80
      ? `Clean telemetry (SQI ${fmt(sqi, 0)}%, artifacts ${fmt(artifactPct, 1)}%, RR buffer ${rrCount}). ${outOfRangeCount} of the referenced metrics are outside typical resting ranges.`
      : `Signal quality at ${fmt(sqi, 0)}% (${fmt(artifactPct, 1)}% artifacts). Check electrode moisture or press Speak Summary for an eyes-closed status readout.`;

  const toggleChime = () => {
    setChimeOn((prev) => {
      writePref(CHIME_PREF_KEY, !prev);
      return !prev;
    });
  };

  const exportRecording = (kind: 'csv' | 'json') => {
    const recs = recordsRef.current;
    if (recs.length === 0) return;
    const keys = sections.flatMap((s) => s.rows.map((r) => r.key));
    const labels = Object.fromEntries(sections.flatMap((s) => s.rows.map((r) => [r.key, r.label])));
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    // Automatic Dong Offline ICI + TFPF precision pass on post-session export
    const rrSrc = rrIntervals;
    const offlineIci =
      rrSrc.length >= 28 ? computeIciPrecisionTfd(rrSrc, { mode: 'ICI_OFFLINE' }) : metrics.iciPrecision ?? null;
    if (kind === 'json') {
      triggerDownload(
        `heart-diagnostics-session-${stamp}.json`,
        JSON.stringify(
          {
            schemaVersion: '2.1.0',
            intervalSec: recordEverySec,
            offlinePrecisionMode: 'DONG_ICI_AUTO_TFPF',
            offlineIciPrecision: offlineIci,
            labels,
            samples: recs
          },
          null,
          2
        ),
        'application/json'
      );
    } else {
      const esc = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
      const lines = [
        `# Offline Precision Pass: Dong ICI (h*=${offlineIci?.adaptiveLagWindow ?? 'n/a'}, TFPF=${offlineIci?.tfpfApplied ? 'ON' : 'STANDBY'}, LF=${offlineIci?.lfFreqHz?.toFixed(3) ?? 'n/a'}Hz, HF=${offlineIci?.hfFreqHz?.toFixed(3) ?? 'n/a'}Hz)`,
        ['timestamp', 'bpm', ...keys].map(esc).join(',')
      ];
      for (const r of recs) {
        lines.push([r.t, String(Math.round(r.bpm)), ...keys.map((k) => r.values[k] ?? '')].map(esc).join(','));
      }
      triggerDownload(`heart-diagnostics-session-${stamp}.csv`, lines.join('\n'), 'text/csv;charset=utf-8');
    }
    setExportFeedback(`${recs.length} samples saved (Auto-ICI)`);
    setTimeout(() => setExportFeedback(null), 2600);
  };

  const clearRecording = () => {
    recordsRef.current = [];
    setRecordCount(0);
  };

  // Raw DSP pipeline readouts (refreshed with the settled snapshot, never per beat).
  const dsp = useMemo(() => {
    const now = snap.at;
    const times = updateTimesRef.current;
    const last = times.length ? times[times.length - 1] : 0;
    const perMin = times.filter((t) => now - t <= 60000).length;
    const bins = visualizerData.length;
    const df = bins > 1 ? Math.abs(visualizerData[1].f - visualizerData[0].f) : 0;
    const source = isSimulating
      ? `Simulator · ${simPreset || 'RESONANCE_FLOW'}`
      : pmdStats?.deviceName || 'Standby (no device)';
    return [
      { label: 'Source', value: source },
      {
        label: 'ECG stream',
        value: pmdStats?.ecgActive ? `${fmt(pmdStats.ecgSampleRate, 0)} Hz` : 'off',
      },
      {
        label: 'ACC stream',
        value: pmdStats?.accActive ? `${fmt(pmdStats.accSampleRate, 0)} Hz` : 'off',
      },
      { label: 'BLE packets', value: pmdStats ? `${fmt(pmdStats.packetsPerSec, 0)}/s` : '--' },
      {
        label: 'Battery',
        value: pmdStats?.batteryLevel != null ? `${pmdStats.batteryLevel}%` : '--',
      },
      { label: 'RR buffer', value: `${rrCount}` },
      { label: 'Artifact correction', value: `${fmt(snap.metrics.readinessArtifacts ?? 0, 1)}%` },
      { label: 'Spectrum', value: bins ? `${bins} bins · Δf ${df.toFixed(4)} Hz` : 'waiting' },
      { label: 'Metric updates', value: `${perMin}/min` },
      { label: 'Last update', value: last ? `${Math.max(0, Math.round((now - last) / 1000))} s ago` : '--' },
      { label: 'Display', value: isHeld ? 'Held' : `Settled every ${SETTLE_MS / 1000} s` },
    ];
  }, [snap, visualizerData, isSimulating, simPreset, pmdStats, rrCount, isHeld]);

  const [suiteMode, setSuiteMode] = useState<'LIVE' | 'REFLEX'>('LIVE');
  const [exerciseTag, setExerciseTag] = useState(() => loadContextTags().lastExercise);

  const tagExerciseLoad = (intensity: 'MODERATE' | 'HIGH' | 'MAXIMAL' | 'CLEAR') => {
    const cur = loadContextTags();
    const nextEx =
      intensity === 'CLEAR'
        ? null
        : {
            timestampMs: Date.now(),
            intensity,
            label: intensity === 'MAXIMAL' ? 'Maximal / HIIT (24–48h LF lag)' : intensity === 'HIGH' ? 'Hard Training (24–48h LF lag)' : 'Moderate Session'
          };
    saveContextTags({ ...cur, lastExercise: nextEx });
    setExerciseTag(nextEx);
  };

  return (
    <ModuleWrapper
      title={plain ? 'Behind the Scenes' : 'Master System Diagnostics & Raw DSP'}
      subtitle={plain ? 'Every number the app works out, plus saving your data' : 'Biomarker Matrix, DSP Pipeline, Reflex Battery & Auto-ICI Export'}
      icon={<Database size={16} />}
      headerContent={
        <HeaderStatusReadout
          label={plain ? 'Signal' : 'SQI'}
          value={fmt(sqi, 0)}
          unit="%"
          accentColor={sqiAccent}
        />
      }
      coachingCue={coachingCue}
      coachingPrefix={plain ? 'Signal check' : 'Telemetry'}
      coachingAccentColor={sqiAccent}
      haloAccentHex={sqiAccent}
      isDarkMode={isDarkMode}
      {...props}
    >
      <div className="flex flex-col gap-4 relative">
        {/* Top Segmented Mode Switcher: Live Suite vs Guided 5-Min Reflex Battery */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ActionSegmentedControl<'LIVE' | 'REFLEX'>
            ariaLabel="Diagnostics suite mode"
            options={[
              { value: 'LIVE', label: 'Live Telemetry & DSP' },
              { value: 'REFLEX', label: '5-Min Provocative Reflex Battery' }
            ]}
            value={suiteMode}
            onChange={setSuiteMode}
            accent="cyan"
            isDarkMode={isDarkMode}
          />
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
            <span className="text-slate-500">24–48h Training Load:</span>
            {(['MODERATE', 'HIGH', 'MAXIMAL'] as const).map(lvl => (
              <button
                key={lvl}
                type="button"
                onClick={() => tagExerciseLoad(lvl)}
                className={`px-2 py-0.5 rounded border transition-colors ${
                  exerciseTag?.intensity === lvl
                    ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                    : 'border-slate-300 dark:border-slate-700 text-slate-500 hover:border-slate-400'
                }`}
              >
                {lvl}
              </button>
            ))}
            {exerciseTag && (
              <button
                type="button"
                onClick={() => tagExerciseLoad('CLEAR')}
                className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-slate-400 hover:text-rose-400"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {suiteMode === 'REFLEX' ? (
          <ProvocativeReflexBattery
            metrics={snap.metrics}
            rrIntervals={rrIntervals}
            bpm={bpm}
          />
        ) : (
        <>
        {/* 9-Track Research Telemetry Strips: HR-Corrected HRV, Live CPL vs Offline ICI, HDIG/BAND, Short-Term PRSA, Step-Freq Guard */}
        <HrCorrectionToggleStrip metrics={snap.metrics} />
        <IciPrecisionStrip metrics={snap.metrics} rrIntervals={rrIntervals} />

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 font-mono tabular-nums text-xs">
          {/* Short-Term PRSA DC / AC */}
          <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119] space-y-1">
            <div className="text-[10px] uppercase text-slate-500">Short-Term PRSA (2–5 min)</div>
            <div className="flex items-baseline justify-between">
              <span className="text-slate-500">DC (Alert ≤ 7 ms)</span>
              <span
                className={`font-semibold ${
                  snap.metrics.shortTermPrsa?.dcClinicalAlert
                    ? 'text-rose-500'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {snap.metrics.shortTermPrsa?.ready ? `${snap.metrics.shortTermPrsa.dcMs.toFixed(2)} ms` : '—'}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-slate-500">AC (Alert ≥ −7 ms)</span>
              <span
                className={`font-semibold ${
                  snap.metrics.shortTermPrsa?.acClinicalAlert
                    ? 'text-amber-500'
                    : 'text-cyan-600 dark:text-cyan-400'
                }`}
              >
                {snap.metrics.shortTermPrsa?.ready ? `${snap.metrics.shortTermPrsa.acMs.toFixed(2)} ms` : '—'}
              </span>
            </div>
          </div>

          {/* HDIG Continuous-Time Point-Process + BAND */}
          <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119] space-y-1">
            <div className="text-[10px] uppercase text-slate-500">HDIG Point-Process &amp; BAND</div>
            <div className="flex items-baseline justify-between">
              <span className="text-slate-500">Inst μ_RR / KS Fit</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {snap.metrics.hdigPointProcess?.ready
                  ? `${snap.metrics.hdigPointProcess.instMeanRrMs.toFixed(0)} ms · ${(snap.metrics.hdigPointProcess.ksGoodnessFit * 100).toFixed(0)}%`
                  : '—'}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-slate-500">BAND Symp / Vagal</span>
              <span className="font-semibold text-cyan-600 dark:text-cyan-400">
                {snap.metrics.hdigPointProcess?.ready
                  ? `${snap.metrics.hdigPointProcess.bandSympathetic.toFixed(0)} / ${snap.metrics.hdigPointProcess.bandVagal.toFixed(0)}`
                  : '—'}
              </span>
            </div>
          </div>

          {/* Step-Frequency Artifact & 24-48h Exercise Lag */}
          <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1119] space-y-1">
            <div className="text-[10px] uppercase text-slate-500">Motion &amp; Recovery Guard</div>
            <div className="flex items-baseline justify-between">
              <span className="text-slate-500">Step-Freq Peak</span>
              <span
                className={`font-semibold ${
                  snap.metrics.stepArtifact?.detected ? 'text-amber-500' : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {snap.metrics.stepArtifact?.detected
                  ? `▲ ${snap.metrics.stepArtifact.stepFreqHz.toFixed(2)} Hz`
                  : '● CLEAR'}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-slate-500">24–48h LF Lag</span>
              <span
                className={`font-semibold ${
                  exerciseTag || snap.metrics.stepArtifact?.postExerciseLagActive
                    ? 'text-amber-500'
                    : 'text-slate-400'
                }`}
              >
                {exerciseTag ? `▲ ${exerciseTag.intensity}` : 'NONE'}
              </span>
            </div>
          </div>
        </div>

        <MaestriFrontierPanel metrics={snap.metrics} />

        {/* Top Toolbar: Live Signal Summary + Export Controls */}
        <div
          className={`flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl border ${
            isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div className="flex items-center gap-1.5">
              <Radio
                size={13}
                className={
                  sqi >= 80
                    ? isDarkMode
                      ? 'text-emerald-400'
                      : 'text-emerald-600'
                    : isDarkMode
                    ? 'text-amber-400'
                    : 'text-amber-600'
                }
              />
              <span className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>{plain ? 'Signal' : 'SQI'}</span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  sqi >= 80
                    ? isDarkMode
                      ? 'text-emerald-400'
                      : 'text-emerald-700'
                    : isDarkMode
                    ? 'text-amber-400'
                    : 'text-amber-700'
                }`}
              >
                {fmt(sqi, 0)}%
              </span>
            </div>

            <div className={`h-3.5 w-px ${isDarkMode ? 'bg-slate-800' : 'bg-slate-300'}`} />

            <div className="flex items-center gap-1.5">
              <span className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>{plain ? 'Readings' : 'Metrics'}</span>
              <span className={`font-mono font-bold tabular-nums ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                {totalVisibleMetrics}
              </span>
            </div>

            <div className={`h-3.5 w-px ${isDarkMode ? 'bg-slate-800' : 'bg-slate-300'}`} />

            <div className="flex items-center gap-1.5">
              <span className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>{plain ? 'Heartbeats stored' : 'RR Buffer'}</span>
              <span className={`font-mono font-bold tabular-nums ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                {rrCount}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {exportFeedback && (
              <span
                className={`text-[11px] font-mono ${
                  isDarkMode ? 'text-emerald-400' : 'text-emerald-700'
                }`}
              >
                {exportFeedback}
              </span>
            )}
            <ActionToggleButton
              active={isHeld}
              onClick={() => setIsHeld((h) => !h)}
              icon={isHeld ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              label={isHeld ? 'Held' : 'Hold'}
              accent="amber"
              isDarkMode={isDarkMode}
              title={plain ? (isHeld ? 'Start updating again' : 'Hold the numbers still') : isHeld ? 'Resume settled updates' : `Freeze displayed values (they otherwise settle every ${SETTLE_MS / 1000} s)`}
            />
            <ActionToggleButton
              active={chimeOn}
              onClick={toggleChime}
              icon={chimeOn ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
              label={chimeOn ? 'Chime on' : 'Chime off'}
              accent="violet"
              isDarkMode={isDarkMode}
              title={plain ? 'Soft chime before the spoken summary (off by default)' : 'Toggle the soft chime before Speak Summary (off by default)'}
            />
            <ActionToggleButton
              onClick={handleSpeakSummary}
              icon={<Volume2 className="w-3.5 h-3.5" />}
              label={plain ? 'Read it to me' : 'Speak Summary'}
              accent="cyan"
              isDarkMode={isDarkMode}
              title={plain ? 'Hear a short spoken summary with your eyes closed' : 'Read a live eyes-closed voice summary of SQI, BPM, RMSSD, and readiness'}
            />
            <ActionToggleButton
              active={copiedJson}
              onClick={handleCopyJson}
              icon={copiedJson ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              label={copiedJson ? 'Copied' : plain ? 'Copy data' : 'Copy JSON'}
              accent="emerald"
              isDarkMode={isDarkMode}
              title={plain ? 'Copy all the numbers' : 'Copy full biomarker snapshot JSON to clipboard'}
            />
            <button
              type="button"
              onClick={handleExportJson}
              className={`h-8 sm:h-7 flex items-center gap-1.5 px-2.5 rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap ${
                isDarkMode
                  ? 'bg-slate-900 border-slate-700 text-slate-200 hover:border-cyan-500/60 hover:text-cyan-300'
                  : 'bg-white border-slate-300 text-slate-700 hover:border-cyan-600 hover:text-cyan-700'
              }`}
              title={plain ? 'Save all the numbers as a file' : 'Export full classical & frontier snapshot as JSON'}
            >
              <Download size={12} />
              <span>{plain ? 'Save file' : 'Export JSON'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className={`h-8 sm:h-7 flex items-center gap-1.5 px-2.5 rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap ${
                isDarkMode
                  ? 'bg-slate-900 border-slate-700 text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300'
                  : 'bg-white border-slate-300 text-slate-700 hover:border-emerald-600 hover:text-emerald-700'
              }`}
              title={plain ? 'Save as a spreadsheet' : 'Export biomarker table as CSV'}
            >
              <FileSpreadsheet size={12} />
              <span>{plain ? 'Save spreadsheet' : 'Export CSV'}</span>
            </button>
          </div>
        </div>

        {/* Session Recorder */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2.5 px-3 py-2 rounded-xl border ${
            isDarkMode ? 'bg-slate-900/45 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <ActionToggleButton
              active={isRecording}
              onClick={() => setIsRecording((r) => !r)}
              icon={isRecording ? <Square className="w-3.5 h-3.5" /> : <Circle className="w-3.5 h-3.5" />}
              label={isRecording ? 'Stop recording' : 'Record session'}
              accent="rose"
              isDarkMode={isDarkMode}
              title={plain ? 'Keep saving the numbers every few seconds' : 'Log every biomarker at a fixed interval for time-series export'}
            />
            <ActionSegmentedControl
              options={[
                { value: 5, label: '5 s' },
                { value: 15, label: '15 s' },
                { value: 60, label: '60 s' },
              ]}
              value={recordEverySec}
              onChange={(v) => setRecordEverySec(v)}
              accent="rose"
              isDarkMode={isDarkMode}
              ariaLabel="Recording interval"
            />
            <span className={`text-[11px] font-mono tabular-nums ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
              {recordCount} sample{recordCount === 1 ? '' : 's'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <ActionToggleButton
              onClick={() => exportRecording('csv')}
              icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
              label={plain ? 'Recording as spreadsheet' : 'Session CSV'}
              accent="emerald"
              isDarkMode={isDarkMode}
              disabled={recordCount === 0}
              title={plain ? 'Download your recording as a spreadsheet' : 'Download the recorded time series as CSV (one row per sample)'}
            />
            <ActionToggleButton
              onClick={() => exportRecording('json')}
              icon={<Download className="w-3.5 h-3.5" />}
              label={plain ? 'Recording as file' : 'Session JSON'}
              accent="cyan"
              isDarkMode={isDarkMode}
              disabled={recordCount === 0}
              title={plain ? 'Download your recording as a file' : 'Download the recorded time series as JSON'}
            />
            <ActionToggleButton
              onClick={clearRecording}
              icon={<Trash2 className="w-3.5 h-3.5" />}
              label="Clear"
              accent="rose"
              isDarkMode={isDarkMode}
              disabled={recordCount === 0 || isRecording}
              title={plain ? 'Delete the recording (stop recording first)' : 'Discard recorded samples (stop recording first)'}
            />
          </div>
        </div>

        {/* Raw DSP Pipeline */}
        <div
          className={`rounded-xl border ${isDarkMode ? 'bg-slate-900/45 border-slate-800' : 'bg-white border-slate-200'}`}
        >
          <button
            type="button"
            onClick={() => setDspOpen((o) => !o)}
            aria-expanded={dspOpen}
            className={`w-full flex items-center justify-between px-3.5 py-2 text-[11px] font-bold uppercase tracking-wider ${
              isDarkMode ? 'text-sky-400' : 'text-sky-700'
            }`}
          >
            <span className="flex items-center gap-1.5">
              <Cpu size={12} />
              {plain ? 'How the signal is processed' : 'Raw DSP Pipeline'}
            </span>
            {dspOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
          {dspOpen && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-1.5 px-3.5 pb-3">
              {dsp.map((d) => (
                <div key={d.label} className="flex items-baseline justify-between gap-2 min-w-0">
                  <span className={`text-[10px] truncate ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                    {d.label}
                  </span>
                  <span
                    className={`text-[11px] font-mono tabular-nums truncate ${
                      isDarkMode ? 'text-slate-100' : 'text-slate-900'
                    }`}
                  >
                    {d.value}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Low-SQI Advisory */}
        {sqi < 55 && (
          <div
            className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-xs ${
              isDarkMode
                ? 'bg-amber-950/30 border-amber-500/40 text-amber-300'
                : 'bg-amber-50 border-amber-300 text-amber-800'
            }`}
          >
            <ShieldAlert size={14} className="shrink-0" />
            <span>
              {plain
                ? `The signal is weak (${fmt(sqi, 0)}%). Wet the chest strap, or switch to demo mode to try things out.`
                : `Low signal quality detected (${fmt(sqi, 0)}%). Check chest-strap electrode moisture or switch to an ODE simulator preset for clean baseline testing.`}
            </span>
          </div>
        )}

        {/* DPR-Safe Real-Time MBD+CPL / STFT Waterfall Spectrogram */}
        <DiagnosticsSpectrogram
          spectrum={visualizerData}
          mbdCpl={snap.metrics.mbdCpl}
          isDarkMode={isDarkMode}
          isActive={isActiveView}
          isMinimized={props.isMinimized}
          isPowered={props.isPowered}
        />

        {/* Category Tabs + Search Input */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
          <div
            className={`flex flex-wrap gap-1 p-1 rounded-lg border ${
              isDarkMode ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-100 border-slate-200'
            }`}
          >
            {CATEGORY_TABS.map((tab) => {
              const active = activeCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveCategory(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    active
                      ? isDarkMode
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                        : 'bg-white text-cyan-800 border border-cyan-300 shadow-sm'
                      : isDarkMode
                      ? 'text-slate-400 hover:text-slate-200 border border-transparent'
                      : 'text-slate-600 hover:text-slate-900 border border-transparent'
                  }`}
                >
                  {plain ? tab.plain : tab.label}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-auto sm:min-w-[190px]">
            <Search
              size={13}
              className={`absolute left-2.5 top-1/2 -translate-y-1/2 ${
                isDarkMode ? 'text-slate-500' : 'text-slate-400'
              }`}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={plain ? 'Search readings...' : 'Filter biomarkers...'}
              className={`w-full pl-8 pr-7 py-1.5 rounded-lg text-xs border outline-none transition-colors ${
                isDarkMode
                  ? 'bg-slate-900 border-slate-800 text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/60'
                  : 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-cyan-600'
              }`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className={`absolute right-2 top-1/2 -translate-y-1/2 ${
                  isDarkMode ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-800'
                }`}
                aria-label="Clear filter"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        {/* Range & source filters */}
        <div className="flex flex-wrap items-center gap-1.5 -mt-1">
          <ActionToggleButton
            active={outOfRangeOnly}
            onClick={() => setOutOfRangeOnly((v) => !v)}
            icon={<ShieldAlert className="w-3.5 h-3.5" />}
            label={plain ? `Unusual (${outOfRangeCount})` : `Out of range (${outOfRangeCount})`}
            accent="amber"
            isDarkMode={isDarkMode}
            title={plain ? 'Show only readings outside the usual range for a resting adult (not a diagnosis)' : 'Show only metrics outside typical healthy-adult resting ranges (non-diagnostic)'}
          />
          <ActionToggleButton
            active={showInactive}
            onClick={() => setShowInactive((v) => !v)}
            icon={<Radio className="w-3.5 h-3.5" />}
            label={plain ? (showInactive ? `Showing unused (${inactiveCount})` : `Hidden: unused (${inactiveCount})`) : showInactive ? `Showing no-source (${inactiveCount})` : `Hidden: no source (${inactiveCount})`}
            accent="cyan"
            isDarkMode={isDarkMode}
            title={plain ? 'Readings whose sensor isn’t on right now' : 'Metrics whose sensor stream (ECG, accelerometer, voice, gait) is not active right now'}
          />
          {isHeld && (
            <span className={`text-[10px] font-mono uppercase tracking-wider ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}>
              {plain ? "Numbers paused" : "Values held"}
            </span>
          )}
        </div>

        {/* Structured Biomarker Sections */}
        {filteredSections.length === 0 ? (
          <div
            className={`text-center py-8 text-xs rounded-xl border ${
              isDarkMode
                ? 'bg-slate-900/40 border-slate-800 text-slate-400'
                : 'bg-slate-50 border-slate-200 text-slate-600'
            }`}
          >
            {searchQuery
              ? `No biomarkers match "${searchQuery}".`
              : outOfRangeOnly
              ? 'Every referenced metric is inside its typical range.'
              : 'No biomarkers to show with the current filters.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {filteredSections.map((section) => (
              <div
                key={section.id}
                className={`rounded-xl border p-3.5 flex flex-col gap-1 ${
                  isDarkMode ? 'bg-slate-900/45 border-slate-800' : 'bg-white border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between pb-2 mb-1 border-b border-current/10">
                  <span
                    className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${section.accent}`}
                  >
                    {section.category === 'frontier' && <Sparkles size={11} />}
                    {plain ? section.plainTitle ?? section.title : section.title}
                  </span>
                  <span
                    className={`text-[10px] font-mono tabular-nums ${
                      isDarkMode ? 'text-slate-500' : 'text-slate-400'
                    }`}
                  >
                    {section.rows.length}
                  </span>
                </div>

                {section.rows.map((row) => {
                  const hasGlossary = !!(row.glossaryId && GLOSSARY_MAP.has(row.glossaryId));
                  return (
                    <div
                      key={row.key}
                      onClick={() => {
                        if (hasGlossary && row.glossaryId) setSelectedMetricId(row.glossaryId);
                      }}
                      className={`flex items-baseline justify-between gap-3 py-1.5 px-1.5 rounded-md transition-colors border-b last:border-b-0 ${
                        row.noSource ? 'opacity-45' : ''
                      } ${
                        isDarkMode ? 'border-slate-800/60' : 'border-slate-100'
                      } ${
                        hasGlossary
                          ? isDarkMode
                            ? 'cursor-pointer hover:bg-slate-800/60'
                            : 'cursor-pointer hover:bg-slate-50'
                          : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-xs font-medium truncate ${
                              isDarkMode ? 'text-slate-200' : 'text-slate-800'
                            }`}
                          >
                            {row.label}
                          </span>
                          {hasGlossary && (
                            <Info
                              size={11}
                              className={isDarkMode ? 'text-slate-500 shrink-0' : 'text-slate-400 shrink-0'}
                            />
                          )}
                        </div>
                        <div
                          className={`text-[10px] truncate ${
                            isDarkMode ? 'text-slate-400' : 'text-slate-500'
                          }`}
                        >
                          {row.desc}
                        </div>
                      </div>

                      <div className="flex items-baseline gap-1 shrink-0 font-mono tabular-nums">
                        <span className={`text-xs font-bold ${toneClass(row.tone)}`}>{row.val}</span>
                        {row.unit && (
                          <span
                            className={`text-[10px] ${
                              isDarkMode ? 'text-slate-400' : 'text-slate-500'
                            }`}
                          >
                            {row.unit}
                          </span>
                        )}
                        {row.noSource ? (
                          <span className={`ml-1 text-[9px] uppercase ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>
                            {plain ? 'not on' : 'no source'}
                          </span>
                        ) : row.status !== 'none' && row.range ? (
                          <span
                            title={plain ? `Usual resting range ${row.range.low}–${row.range.high} (not a diagnosis)` : `Typical resting range ${row.range.low}–${row.range.high} (non-diagnostic)`}
                            className={`ml-1 px-1 rounded text-[9px] uppercase border ${
                              row.status === 'typical'
                                ? isDarkMode
                                  ? 'border-emerald-500/30 text-emerald-400/90'
                                  : 'border-emerald-300 text-emerald-700'
                                : isDarkMode
                                ? 'border-amber-500/40 text-amber-300'
                                : 'border-amber-300 text-amber-800'
                            }`}
                          >
                            {plain ? (row.status === 'typical' ? 'usual' : 'unusual') : row.status}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}

        {/* Dual-Lens Scientific Framing */}
        <DualLensPanel
          isDarkMode={isDarkMode}
          laymanTitle="Your heart's full dashboard"
          laymanBody="Every number the app measures about your heart, breathing and body, in one place. Values refresh calmly every few seconds. Chips tell you whether a reading sits in the usual range for a resting adult, and you can record a session to look back on later."
          laymanTakeaway="Start with signal quality. If it's clean, the other numbers are worth reading."
          classicalTitle="Empirical Biomarker Matrix & Snapshot Export"
          classicalBody="Time-domain (RMSSD, SDNN, pNN50, DC/AC), frequency-domain (Welch PSD VLF/LF/HF), nonlinear dynamics (DFA α₁/α₂, Sample Entropy, RQA, MSE), and single-lead ECG/SCG research proxies computed live from the RR, ECG, and accelerometer buffers. Single-lead consumer chest straps are non-diagnostic."
          frontierTitle="Unified Classical + Oschman/Fantappiè Telemetry"
          frontierBody="Logs empirical autonomic invariants alongside experimental HVMB Möbius torsion, Fantappiè converging-wave syntropy, and Φ-harmonic DNA braiding indices in the same timestamped JSON/CSV snapshot for repeatable longitudinal research."
        />

        {/* Interactive Glossary Drawer (O(1) Lookup) */}
        {selectedDef && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            onClick={() => setSelectedMetricId(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`w-full max-w-lg rounded-2xl border p-5 shadow-2xl flex flex-col gap-3 ${
                isDarkMode
                  ? 'bg-slate-950 border-slate-700 text-slate-100'
                  : 'bg-white border-slate-300 text-slate-900'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div
                    className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${
                      isDarkMode ? 'text-cyan-400' : 'text-cyan-700'
                    }`}
                  >
                    <BookOpen size={12} />
                    <span>{selectedDef.category}</span>
                  </div>
                  <h4 className="text-base font-bold mt-0.5">{selectedDef.name}</h4>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMetricId(null)}
                  className={`p-1.5 rounded-lg transition-colors ${
                    isDarkMode
                      ? 'text-slate-400 hover:bg-slate-800 hover:text-white'
                      : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                  aria-label="Close definition"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="space-y-2.5 text-xs leading-relaxed">
                <div>
                  <span className={`font-bold ${isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}`}>
                    Overview:{' '}
                  </span>
                  <span className={isDarkMode ? 'text-slate-300' : 'text-slate-700'}>{selectedDef.b}</span>
                </div>
                <div>
                  <span className={`font-bold ${isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}`}>
                    Physiological Mechanism:{' '}
                  </span>
                  <span className={isDarkMode ? 'text-slate-300' : 'text-slate-700'}>{selectedDef.i}</span>
                </div>
                <div>
                  <span className={`font-bold ${isDarkMode ? 'text-violet-400' : 'text-violet-700'}`}>
                    Mathematical Basis:{' '}
                  </span>
                  <span className={isDarkMode ? 'text-slate-300' : 'text-slate-700'}>{selectedDef.a}</span>
                </div>
                {selectedDef.eq && (
                  <div
                    className={`p-2.5 rounded-lg font-mono text-[11px] border ${
                      isDarkMode
                        ? 'bg-slate-900 border-slate-800 text-amber-300'
                        : 'bg-slate-50 border-slate-200 text-amber-800'
                    }`}
                  >
                    {selectedDef.eq}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
          </>
        )}
      </div>
    </ModuleWrapper>
  );
};