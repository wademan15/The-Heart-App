import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  BellOff,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  Copy,
  Cpu,
  Database,
  Download,
  FileSpreadsheet,
  FlaskConical,
  Info,
  Lock,
  Radio,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
  Wind,
  X
} from 'lucide-react';
import { ModuleFocusContext, ModuleWrapper } from '../ModuleWrapper';
import {
  BreathPhase,
  DiagnosticsMetrics,
  HeartDnaMetrics,
  HvmbMetrics,
  SimPreset,
  SyntropyMetrics,
  TuningSystem
} from '../../types';
import { PolarPmdStats } from '../../services/polarPmd';
import { audioArbiter } from '../../services/audioArbiter';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { breathSessionBridge, useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import { DiagnosticsSpectrogram, SpectrumPoint } from '../DiagnosticsSpectrogram';
import { CanvasDrawContext, CanvasStage } from '../shared/CanvasStage';
import { SpectrumFluid, glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { definitions } from '../../data/glossary';
import {
  DualLensPanel,
  GlobalLensContext,
  MetricProvenance,
  MetricReadout
} from '../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import {
  INTUITIVE_COPY,
  LOCAL_GLOSSARY,
  METRIC_BASE_PROVENANCE,
  REFERENCE_RANGES,
  ZERO_MEANS_NO_SOURCE
} from './diagnostics/diagnosticsCatalog';
import {
  DiagnosticsProvenance,
  DiagnosticsRangeStatus,
  DiagnosticsRecordedSample,
  DiagnosticsSignalSource,
  DiagnosticsSpectrumSummary,
  EMPTY_SPECTRUM_SUMMARY,
  SIGNAL_STALE_MS,
  WarmupStatus,
  analyzeDiagnosticsSpectrum,
  buildDiagnosticsCsv,
  buildSessionRecordingCsv,
  canPersistRealHardware,
  classifyMetricRow,
  evaluateDiagnosticsSqi,
  evaluateWarmupStatus,
  resolveMetricProvenance,
  resolveSignalSource
} from '../../services/diagnosticsDsp';
import { ProvocativeReflexBattery } from './research/ProvocativeReflexBattery';
import { HrCorrectionToggleStrip, IciPrecisionStrip, MaestriFrontierPanel } from './research/ResearchTelemetryStrips';
import { CGraspGuardrailBanner } from './research/Frontier2026Strips';
import { computeIciPrecisionTfd } from '../../services/advancedNeurocardiologyDsp';
import { reconstructBeatsKamath } from '../../services/beatReconstruction';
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
  for (const m of LOCAL_GLOSSARY) {
    if (!map.has(m.id)) map.set(m.id, m);
  }
  return map;
})();

type ViewMode = 'FOCUS' | 'LAB' | 'REFLEX';
type SpectralViewMode = 'LIVE_PSD' | 'WATERFALL';
type ProvenanceFilter = 'ALL' | DiagnosticsProvenance;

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
  { id: 'frontier', label: 'Frontier Models', plain: 'Big ideas' }
];

interface MetricRowSpec {
  key: string;
  label: string;
  val: string;
  unit?: string;
  desc: string;
  tone?: 'default' | 'cyan' | 'emerald' | 'amber' | 'violet' | 'rose';
  glossaryId?: string;
  isWarmup?: boolean;
}

interface MetricSectionSpec {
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
  isConnected?: boolean;
  isSimulating?: boolean;
  simPreset?: SimPreset;
  epochRejected?: boolean;
  artifactRate?: number;
  chestRespBpm?: number;
  rrCount?: number;
  rrIntervals?: number[];
  bpm?: number;
  /** Optional linked central Breath Pacer state & controls (Diagnostics never runs a duplicate internal pacer). */
  pacerState?: {
    phase: BreathPhase;
    progress: number;
    timeLeft: number;
    totalProgress: number;
  };
  isPacerRunning?: boolean;
  onSetPacerRate?: (rateBpm: number, startIfStopped?: boolean, inhaleFrac?: number) => void;
  onStopPacer?: () => void;
  onOpenBreathPacer?: () => void;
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

interface DisplayRow extends MetricRowSpec {
  num: number;
  noSource: boolean;
  isWarmup: boolean;
  status: DiagnosticsRangeStatus;
  range?: { low: number; high: number };
  provenance: DiagnosticsProvenance;
}

interface DisplaySection extends Omit<MetricSectionSpec, 'rows'> {
  rows: DisplayRow[];
}

const SETTLE_MS = 3000;
const MAX_RECORDS = 5000;
const PSD_MAX_FREQ_HZ = 0.45;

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

function sourceDisplayLabel(source: DiagnosticsSignalSource, simPreset?: SimPreset, deviceName?: string): string {
  switch (source) {
    case 'SIMULATOR':
      return `ODE Simulator · ${simPreset || 'RESONANCE_FLOW'}`;
    case 'POLAR_H10_PMD':
      return deviceName ? `${deviceName} (PMD)` : 'Polar H10 PMD';
    case 'BLE_HRM':
      return deviceName ? `${deviceName} (BLE HRM)` : 'BLE Heart Rate Strap';
    default:
      return 'Standby (No Device)';
  }
}

function decorateRow(
  r: MetricRowSpec,
  lens: 'INTUITIVE' | 'CLASSICAL',
  source: DiagnosticsSignalSource,
  metrics: DiagnosticsMetrics
): DisplayRow {
  const classified = classifyMetricRow({
    key: r.key,
    val: r.val,
    isWarmup: r.isWarmup,
    zeroMeansNoSource: ZERO_MEANS_NO_SOURCE,
    referenceRanges: REFERENCE_RANGES
  });

  const provenance = resolveMetricProvenance({
    key: r.key,
    baseProvenance: METRIC_BASE_PROVENANCE[r.key] ?? 'MODEL',
    source,
    isSurrogateProxy: metrics.highOrderInfo?.isSurrogateProxy,
    independentChannels: metrics.highOrderInfo?.independentChannels
  });

  let label = r.label;
  let desc = r.desc;
  if (lens === 'INTUITIVE' && INTUITIVE_COPY[r.key]) {
    label = INTUITIVE_COPY[r.key].label;
    if (!classified.isWarmup && !classified.noSource) {
      desc = INTUITIVE_COPY[r.key].desc;
    }
  }

  return {
    ...r,
    label,
    desc,
    num: classified.num,
    noSource: classified.noSource,
    isWarmup: classified.isWarmup,
    status: classified.status,
    range: classified.range,
    provenance
  };
}

function buildSections(
  metrics: DiagnosticsMetrics,
  hvmb: HvmbMetrics | undefined,
  syntropy: SyntropyMetrics | undefined,
  heartDna: HeartDnaMetrics | undefined,
  isDarkMode: boolean,
  isOffline: boolean,
  rrCount: number,
  warmup: WarmupStatus,
  chestRespBpm?: number
): MetricSectionSpec[] {
  const sqi = isOffline ? Number.NaN : metrics.signalQualityIndex;
  const artifact = isOffline ? Number.NaN : (metrics.readinessArtifacts ?? 0);
  const off = (s: string) => (isOffline ? '--' : s);
  const timeReady = warmup.timeDomainReady;
  const specReady = warmup.spectralReady;
  const nlReady = warmup.nonlinearReady;
  const hasSanitizer = !isOffline && Boolean(metrics.sanitizerReport && metrics.sanitizerReport.totalRawBeats > 0);
  const ppgMeasuring = !isOffline && metrics.hemo?.cameraState === 'MEASURING';
  const hasGait = !isOffline && Boolean(metrics.gait && metrics.gait.cadence > 0);
  const hasHvmb = !isOffline && Boolean(hvmb && hvmb.mobiusState !== 'CALIBRATING');
  const resolvedMechResp =
    typeof chestRespBpm === 'number' && Number.isFinite(chestRespBpm) && chestRespBpm > 0
      ? chestRespBpm
      : metrics.mechRespRate;

  const hrvVal = (s: string) => (isOffline || !timeReady ? '--' : s);
  const specVal = (s: string) => (isOffline || !specReady ? '--' : s);
  const nlVal = (s: string) => (isOffline || !nlReady ? '--' : s);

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
          val: isOffline ? 'NO SIGNAL' : fmt(sqi, 0),
          unit: isOffline ? undefined : '%',
          desc: isOffline ? 'No live sensor connected' : 'Sensor Contact & Noise Ratio',
          tone: isOffline ? 'default' : sqi >= 80 ? 'emerald' : sqi >= 55 ? 'amber' : 'rose',
          glossaryId: 'sqi'
        },
        {
          key: 'artifact_rate',
          label: 'RR Artifact Ratio',
          val: off(fmt(artifact, 1)),
          unit: '%',
          desc: isOffline ? 'No live signal' : 'Ectopic / Movement Beat Filter',
          tone: isOffline ? 'default' : artifact < 5 ? 'emerald' : artifact <= 20 ? 'amber' : 'rose',
          glossaryId: 'artifact'
        },
        {
          key: 'readiness',
          label: 'ANS Readiness Score',
          val: hrvVal(fmt(metrics.readinessScore, 0)),
          unit: timeReady ? '/100' : undefined,
          isWarmup: !isOffline && !timeReady,
          desc: isOffline
            ? 'NO SIGNAL'
            : !timeReady
              ? `Warming up (${rrCount}/10 beats)`
              : `Zone: ${metrics.readinessZone || 'CALIBRATING'}`,
          tone: isOffline || !timeReady ? 'default' : 'cyan',
          glossaryId: 'readiness'
        },
        {
          key: 'vagal_eff',
          label: 'Vagal Efficiency (CV-RMSSD)',
          val: hrvVal(fmt(metrics.vagalEfficiency, 2)),
          unit: timeReady ? '%' : undefined,
          isWarmup: !isOffline && !timeReady,
          desc: !isOffline && !timeReady ? `Warming up (${rrCount}/10 beats)` : 'Heart-Rate-Normalized RMSSD (100 * RMSSD / Mean RR)',
          tone: isOffline || !timeReady ? 'default' : 'emerald',
          glossaryId: 'vagal_eff'
        },
        {
          key: 'hysteresis',
          label: 'Vagal Hysteresis Area',
          val: hrvVal(fmt(metrics.hysteresisArea, 1)),
          unit: timeReady ? 'ms·bpm' : undefined,
          isWarmup: !isOffline && !timeReady,
          desc: !isOffline && !timeReady ? `Warming up (${rrCount}/10 beats)` : 'Autonomic Acceleration/Recovery Loop',
          glossaryId: 'hysteresis'
        },
        {
          key: 'elasticity',
          label: 'Recovery Elasticity',
          val: hrvVal(fmt(metrics.recoveryElasticity, 2)),
          unit: timeReady ? 'ratio' : undefined,
          isWarmup: !isOffline && !timeReady,
          desc: !isOffline && !timeReady ? `Warming up (${rrCount}/10 beats)` : 'Post-Exertion Return Velocity',
          glossaryId: 'elasticity'
        },
        {
          key: 'cognitive_cap',
          label: 'Neuro-Capacitance',
          val: isOffline || !timeReady || !metrics.cognitive ? '--' : fmt(metrics.cognitive.capacitance, 0),
          unit: timeReady && metrics.cognitive ? '%' : undefined,
          isWarmup: !isOffline && !timeReady,
          desc: isOffline
            ? 'NO SIGNAL'
            : !timeReady
              ? `Warming up (${rrCount}/10 beats)`
              : `Prefrontal Reserve (${metrics.cognitive?.state || 'CALIBRATING'})`,
          tone: isOffline || !timeReady ? 'default' : 'violet',
          glossaryId: 'capacitance'
        }
      ]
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
          val: hrvVal(fmt(metrics.rmssd, 1)),
          unit: timeReady ? 'ms' : undefined,
          isWarmup: !isOffline && !timeReady,
          desc: isOffline
            ? 'NO SIGNAL'
            : !timeReady
              ? `Warming up (${rrCount}/10 beats)`
              : `ln(RMSSD): ${fmt(metrics.vagalLogRmssd, 2)} · Bio-Age ${fmt(metrics.vagalPhysioAge, 0)}y`,
          tone: isOffline || !timeReady ? 'default' : 'emerald',
          glossaryId: 'rmssd'
        },
        {
          key: 'sdnn',
          label: 'SDNN',
          val: hrvVal(fmt(metrics.sdnn, 1)),
          unit: timeReady ? 'ms' : undefined,
          isWarmup: !isOffline && !timeReady,
          desc: !isOffline && !timeReady ? `Warming up (${rrCount}/10 beats)` : 'Total Global HRV Variance',
          tone: isOffline || !timeReady ? 'default' : 'cyan',
          glossaryId: 'sdnn'
        },
        {
          key: 'pnn50',
          label: 'pNN50 / NN50',
          val: hrvVal(`${fmt(metrics.pnn50, 1)}%`),
          isWarmup: !isOffline && !timeReady,
          desc: isOffline
            ? 'NO SIGNAL'
            : !timeReady
              ? `Warming up (${rrCount}/10 beats)`
              : `${Math.round(metrics.nn50 || 0)} adjacent pairs > 50 ms`,
          glossaryId: 'pnn50'
        },
        {
          key: 'sdsd',
          label: 'SDSD',
          val: hrvVal(fmt(metrics.sdsd, 1)),
          unit: timeReady ? 'ms' : undefined,
          isWarmup: !isOffline && !timeReady,
          desc: !isOffline && !timeReady ? `Warming up (${rrCount}/10 beats)` : 'Std Dev of Successive RR Diffs',
          glossaryId: 'sdsd'
        },
        {
          key: 'hti',
          label: 'Triangular Index (HTI)',
          val: hrvVal(fmt(metrics.hti, 1)),
          unit: timeReady ? 'idx' : undefined,
          isWarmup: !isOffline && !timeReady,
          desc: isOffline
            ? 'NO SIGNAL'
            : !timeReady
              ? `Warming up (${rrCount}/10 beats)`
              : `TINN ${fmt(metrics.tinn, 0)} ms · Baevsky SI ${fmt(metrics.stressIndex, 0)}`,
          glossaryId: 'hti'
        },
        {
          key: 'dc',
          label: 'Deceleration Capacity (DC)',
          val: hrvVal(fmt(metrics.decelerationCapacity, 1)),
          unit: timeReady ? 'ms' : undefined,
          isWarmup: !isOffline && !timeReady,
          desc: !isOffline && !timeReady ? `Warming up (${rrCount}/10 beats)` : 'PRSA Vagal Braking Gain',
          tone: isOffline || !timeReady ? 'default' : 'emerald',
          glossaryId: 'dc'
        },
        {
          key: 'ac',
          label: 'Acceleration Capacity (AC)',
          val: hrvVal(fmt(metrics.accelerationCapacity, 1)),
          unit: timeReady ? 'ms' : undefined,
          isWarmup: !isOffline && !timeReady,
          desc: !isOffline && !timeReady ? `Warming up (${rrCount}/10 beats)` : 'PRSA Sympathetic Drive',
          tone: isOffline || !timeReady ? 'default' : 'amber',
          glossaryId: 'ac'
        },
        {
          key: 'cv_rr',
          label: 'CV-RR / MAD',
          val: hrvVal(`${fmt(metrics.cv, 2)}%`),
          isWarmup: !isOffline && !timeReady,
          desc: isOffline
            ? 'NO SIGNAL'
            : !timeReady
              ? `Warming up (${rrCount}/10 beats)`
              : `Median Abs Dev: ${fmt(metrics.mad, 1)} ms`,
          glossaryId: 'cv'
        },
        {
          key: 'skew_kurt',
          label: 'Skewness / Kurtosis',
          val: hrvVal(`${fmt(metrics.skewness, 2)} / ${fmt(metrics.kurtosis, 2)}`),
          isWarmup: !isOffline && !timeReady,
          desc: !isOffline && !timeReady ? `Warming up (${rrCount}/10 beats)` : 'RR Distribution Shape Moments',
          glossaryId: 'skew'
        }
      ]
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
          val: specVal(fmt(metrics.totalPower, 0)),
          unit: specReady ? 'ms²' : undefined,
          isWarmup: !isOffline && !specReady,
          desc: !isOffline && !specReady ? `Warming up (${rrCount}/30 beats for Welch PSD)` : 'Integrated Variance (0-0.40 Hz)',
          tone: isOffline || !specReady ? 'default' : 'amber',
          glossaryId: 'totpow'
        },
        {
          key: 'vlf',
          label: 'VLF Power (0.003-0.04 Hz)',
          val: specVal(fmt(metrics.vlf, 0)),
          unit: specReady ? 'ms²' : undefined,
          isWarmup: !isOffline && !specReady,
          desc: !isOffline && !specReady ? `Warming up (${rrCount}/30 beats)` : 'Thermoregulatory & Intrinsic Cardiac Rhythm',
          glossaryId: 'vlf'
        },
        {
          key: 'lf',
          label: 'LF Power (0.04-0.15 Hz)',
          val: specVal(fmt(metrics.lf, 0)),
          unit: specReady ? 'ms²' : undefined,
          isWarmup: !isOffline && !specReady,
          desc: !isOffline && !specReady ? `Warming up (${rrCount}/30 beats)` : 'Baroreflex / Mayer Loop Energy',
          tone: isOffline || !specReady ? 'default' : 'amber',
          glossaryId: 'lf'
        },
        {
          key: 'hf',
          label: 'HF Power (0.15-0.40 Hz)',
          val: specVal(fmt(metrics.hf, 0)),
          unit: specReady ? 'ms²' : undefined,
          isWarmup: !isOffline && !specReady,
          desc: !isOffline && !specReady ? `Warming up (${rrCount}/30 beats)` : 'Respiratory Sinus Arrhythmia (Vagal)',
          tone: isOffline || !specReady ? 'default' : 'cyan',
          glossaryId: 'hf'
        },
        {
          key: 'lf_hf',
          label: 'LF / HF Ratio',
          val: specVal(fmt(metrics.lfHfRatio, 2)),
          unit: specReady ? 'ratio' : undefined,
          isWarmup: !isOffline && !specReady,
          desc: isOffline
            ? 'NO SIGNAL'
            : !specReady
              ? `Warming up (${rrCount}/30 beats)`
              : `Normalized: ${fmt(metrics.lfNu, 0)}% LF / ${fmt(metrics.hfNu, 0)}% HF`,
          glossaryId: 'lfhf'
        },
        {
          key: 'mayer_band',
          label: 'Mayer Peak / Purity',
          val: specVal(`${fmt(metrics.mayerPeak, 3)} Hz`),
          isWarmup: !isOffline && !specReady,
          desc: isOffline
            ? 'NO SIGNAL'
            : !specReady
              ? `Warming up (${rrCount}/30 beats)`
              : `Power ${fmt(metrics.mayerPower, 0)} ms² · Purity ${fmt(metrics.mayerPurity, 0)}%`,
          tone: isOffline || !specReady ? 'default' : 'amber',
          glossaryId: 'mayer_power'
        },
        {
          key: 'cpc',
          label: 'Cardiopulmonary Coherence',
          val: specVal(fmt((metrics.cpcCoherence || 0) * 100, 0)),
          unit: specReady ? '%' : undefined,
          isWarmup: !isOffline && !specReady,
          desc: !isOffline && !specReady ? `Warming up (${rrCount}/30 beats)` : 'Heart-Respiration Cross-Spectral Lock',
          tone: isOffline || !specReady ? 'default' : 'cyan',
          glossaryId: 'cpc'
        },
        {
          key: 'wavelet_bands',
          label: 'ECG Haar Wavelet (D3 / D4 / A4)',
          val:
            isOffline || !metrics.wavelet
              ? '--'
              : `${fmt(metrics.wavelet.d3Energy, 2)} / ${fmt(metrics.wavelet.d4Energy, 2)} / ${fmt(metrics.wavelet.a4Energy, 2)}`,
          unit: !isOffline && metrics.wavelet ? 'mV²' : undefined,
          desc: '130 Hz ECG Sub-Bands: 16-32 Hz / 8-16 Hz / 0-8 Hz',
          glossaryId: 'd3'
        }
      ]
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
          val: isOffline || !warmup.dfa1Ready ? '--' : fmt(metrics.alpha1, 2),
          unit: warmup.dfa1Ready ? 'a1' : undefined,
          isWarmup: !isOffline && !warmup.dfa1Ready,
          desc:
            !isOffline && !warmup.dfa1Ready
              ? `Warming up (${rrCount}/64 beats for DFA alpha-1)`
              : 'Fractal Self-Similarity (1.0 ~= 1/f Pink)',
          tone: isOffline || !warmup.dfa1Ready ? 'default' : 'violet',
          glossaryId: 'alpha1'
        },
        {
          key: 'dfa_a2',
          label: 'DFA Alpha-2 (Long-Range)',
          val: isOffline || !warmup.dfa2Ready ? '--' : fmt(metrics.alpha2, 2),
          unit: warmup.dfa2Ready ? 'a2' : undefined,
          isWarmup: !isOffline && !warmup.dfa2Ready,
          desc:
            !isOffline && !warmup.dfa2Ready
              ? `Warming up (${rrCount}/150 beats for DFA alpha-2)`
              : 'Macro-Scale Regulatory Memory',
          glossaryId: 'alpha2'
        },
        {
          key: 'samp_en',
          label: 'Sample Entropy',
          val: nlVal(fmt(metrics.sampEn, 2)),
          unit: nlReady ? 'nats' : undefined,
          isWarmup: !isOffline && !nlReady,
          desc: isOffline
            ? 'NO SIGNAL'
            : !nlReady
              ? `Warming up (${rrCount}/32 beats)`
              : `Spectral Entropy: ${fmt(metrics.spectralEntropy, 2)}`,
          tone: isOffline || !nlReady ? 'default' : 'cyan',
          glossaryId: 'sampen'
        },
        {
          key: 'lyapunov',
          label: 'Largest Lyapunov Exponent',
          val: nlVal(fmt(metrics.lyapunovExponent, 3)),
          unit: nlReady ? 'LLE' : undefined,
          isWarmup: !isOffline && !nlReady,
          desc: isOffline
            ? 'NO SIGNAL'
            : !nlReady
              ? `Warming up (${rrCount}/32 beats)`
              : `Correntropy: ${fmt(metrics.correntropy, 3)}`,
          glossaryId: 'lyapunov'
        },
        {
          key: 'rqa_det',
          label: 'RQA Determinism / Recurrence',
          val: isOffline || !metrics.rqa || metrics.rqa.state === 'CALIBRATING' ? '--' : `${fmt(metrics.rqa.det, 1)}%`,
          isWarmup: !isOffline && (!metrics.rqa || metrics.rqa.state === 'CALIBRATING'),
          desc: isOffline
            ? 'NO SIGNAL'
            : `REC ${fmt(metrics.rqa?.rec, 1)}% · Lmax ${fmt(metrics.rqa?.lmax, 0)} (${metrics.rqa?.state || 'CALIBRATING'})`,
          tone: isOffline || !metrics.rqa || metrics.rqa.state === 'CALIBRATING' ? 'default' : 'emerald',
          glossaryId: 'det'
        },
        {
          key: 'poincare_sd',
          label: 'Poincare SD1 / SD2',
          val: hrvVal(`${fmt(metrics.sd1, 1)} / ${fmt(metrics.sd2, 1)}`),
          unit: timeReady ? 'ms' : undefined,
          isWarmup: !isOffline && !timeReady,
          desc: isOffline
            ? 'NO SIGNAL'
            : !timeReady
              ? `Warming up (${rrCount}/10 beats)`
              : `CVI ${fmt(metrics.cvi, 2)} · CSI ${fmt(metrics.csi, 2)}`,
          glossaryId: 'sd1'
        },
        {
          key: 'porta_guzik',
          label: 'Porta / Guzik Asymmetry',
          val: timeReady ? `${fmt(metrics.portaIndex, 1)}% / ${fmt(metrics.guzikIndex, 1)}%` : '--',
          isWarmup: !isOffline && !timeReady,
          desc: timeReady
            ? `Time Irreversibility: ${fmt(metrics.timeIrreversibility, 2)}`
            : isOffline
              ? 'NO SIGNAL — awaiting >=10 beats'
              : `Warming up (${rrCount}/10 beats)`,
          glossaryId: 'porta'
        },
        {
          key: 'frag_pas',
          label: 'Fragmentation (PAS / TPR)',
          val: nlVal(`${fmt(metrics.pas, 1)}%`),
          isWarmup: !isOffline && !nlReady,
          desc: isOffline
            ? 'NO SIGNAL'
            : !nlReady
              ? `Warming up (${rrCount}/32 beats)`
              : `Turning Point Ratio: ${fmt(metrics.turningPointRatio, 2)}`,
          tone: !isOffline && nlReady && (metrics.pas || 0) > 65 ? 'amber' : 'default',
          glossaryId: 'pas'
        },
        {
          key: 'mse_ci',
          label: 'Multiscale Entropy (CI)',
          val: nlVal(fmt(metrics.mse?.complexityIndex ?? metrics.multiscaleEntropy, 2)),
          unit: nlReady ? 'area' : undefined,
          isWarmup: !isOffline && !nlReady,
          desc: !isOffline && !nlReady ? `Warming up (${rrCount}/32 beats)` : 'Cross-Scale Adaptive Complexity Integral',
          glossaryId: 'mse_ci'
        }
      ]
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
          val: off(fmt(metrics.qrsDuration, 0)),
          unit: 'ms',
          desc: 'Single-Lead Ventricular Depolarization Width',
          glossaryId: 'qrs'
        },
        {
          key: 'qtc',
          label: 'QTc Interval (Bazett Est.)',
          val: off(fmt(metrics.qtc, 0)),
          unit: 'ms',
          desc: 'Rate-Corrected Repolarization Proxy (Non-Diagnostic)',
          glossaryId: 'qtc'
        },
        {
          key: 'carrier_amp',
          label: 'R-Wave Carrier Amplitude',
          val: off(fmt(metrics.carrierAmp, 2)),
          unit: 'mV',
          desc: isOffline
            ? 'NO SIGNAL'
            : `Carrier Integrity ${fmt(metrics.carrierIntegrity, 0)}% · Jitter ${fmt(metrics.carrierJitter, 1)}%`,
          tone: isOffline ? 'default' : 'cyan',
          glossaryId: 'amplitude'
        },
        {
          key: 'twa',
          label: 'T-Wave Alternans Index',
          val: off(fmt(metrics.twa?.alternansVolts, 1)),
          unit: 'uV',
          desc: isOffline
            ? 'NO SIGNAL'
            : `Odd/Even Repolarization Delta (${metrics.twa?.beatParity || 'ODD'}) · Non-Diagnostic`,
          glossaryId: 'twa'
        },
        {
          key: 'edr',
          label: 'Derived Respiration Rate',
          val: off(fmt(metrics.respRate, 1)),
          unit: 'bpm',
          desc: 'RSA & R-Wave Amplitude Modulation Rate',
          tone: isOffline ? 'default' : 'emerald',
          glossaryId: 'edr'
        },
        {
          key: 'pep',
          label: 'Pre-Ejection Period (PEP)',
          val: off(fmt(metrics.pepLatency, 0)),
          unit: 'ms',
          desc: 'ECG Q-Peak to SCG Aortic Valve Opening',
          tone: isOffline ? 'default' : 'amber',
          glossaryId: 'pep'
        },
        {
          key: 'zp_noise',
          label: 'Diastolic Quiet Floor',
          val: off(fmt(metrics.noise_level_mv, 3)),
          unit: 'mV',
          desc: isOffline
            ? 'NO SIGNAL'
            : `Zero-Point Score ${fmt(metrics.zpScore, 0)}% (${metrics.zpState || 'CALIBRATING'})`,
          glossaryId: 'noise_level'
        }
      ]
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
          val: off(fmt(metrics.seismic?.valveCrispness, 0)),
          unit: '%',
          desc: 'SCG Z-Axis Acoustic Impulse Sharpness',
          tone: isOffline ? 'default' : 'cyan',
          glossaryId: 'valve'
        },
        {
          key: 'contractility',
          label: 'Myocardial Impulse (SCG)',
          val: off(fmt(metrics.contractility, 1)),
          unit: 'mG',
          desc: 'Chest-Wall Mechanical Recoil Energy',
          glossaryId: 'contractility'
        },
        {
          key: 'mech_resp',
          label: 'Mechanical Breath Rate',
          val: isOffline || !(resolvedMechResp > 0) ? '--' : fmt(resolvedMechResp, 1),
          unit: 'bpm',
          desc: '3-Axis Accelerometer Thoracic Expansion (breaths/min)',
          glossaryId: 'mech_resp'
        },
        {
          key: 'posture',
          label: 'Thoracic Tilt Angle',
          val: off(fmt(metrics.postureAngle, 1)),
          unit: 'deg',
          desc: 'Gravity-Vector Trunk Inclination',
          glossaryId: 'posture'
        },
        {
          key: 'sway',
          label: 'Postural Sway Frequency',
          val: off(fmt(metrics.swayFreq, 2)),
          unit: 'Hz',
          desc: isOffline ? 'NO SIGNAL' : `Micro-Tremor: ${fmt(metrics.microTremor, 2)} mG`,
          glossaryId: 'sway_freq'
        },
        {
          key: 'gait_sym',
          label: 'Gait Harmonic Symmetry',
          val: hasGait ? fmt(metrics.gait?.symmetryIndex, 0) : '--',
          unit: '%',
          desc: hasGait ? `Cadence ${fmt(metrics.gait?.cadence, 0)} spm` : 'No active walking cadence',
          glossaryId: 'gait'
        },
        {
          key: 'voice_hnr',
          label: 'Vocal HNR / Formant',
          val: isOffline || !metrics.voice?.hnr ? '--' : `${fmt(metrics.voice?.hnr, 1)} dB`,
          desc: isOffline ? 'NO SIGNAL' : `Formant Alignment ${fmt(metrics.voice?.formantTuning, 0)}%`,
          tone: isOffline ? 'default' : 'violet',
          glossaryId: 'hnr'
        },
        {
          key: 'voice_jitter',
          label: 'Vocal Jitter / Shimmer',
          val:
            isOffline || (!metrics.voice?.jitter && !metrics.voice?.shimmer)
              ? '--'
              : `${fmt(metrics.voice?.jitter, 2)}% / ${fmt(metrics.voice?.shimmer, 2)}%`,
          desc: 'Laryngeal Micro-Stability Indices (Pitch & Amplitude)',
          glossaryId: 'voice_jitter'
        }
      ]
    },
    {
      id: 'frontier',
      category: 'frontier',
      title: 'Frontier Biophysics Models (Oschman 2015 / Fantappie)',
      plainTitle: 'Big-idea models',
      accent: isDarkMode ? 'text-fuchsia-400' : 'text-fuchsia-700',
      rows: [
        {
          key: 'hvmb_scalar',
          label: 'HVMB Scalar Cancellation',
          val: hasHvmb ? fmt(hvmb?.scalarCancellationIndex, 1) : '--',
          unit: hasHvmb ? '%' : undefined,
          isWarmup: !isOffline && !hasHvmb,
          desc: isOffline ? 'NO SIGNAL' : `Mobius State: ${hvmb?.mobiusState || 'CALIBRATING'}`,
          tone: hasHvmb ? 'violet' : 'default',
          glossaryId: 'hvmb_scalar'
        },
        {
          key: 'hvmb_torsion',
          label: 'HVMB Apical Twist Torsion',
          val: hasHvmb ? fmt(hvmb?.apicalTwistDeg, 1) : '--',
          unit: hasHvmb ? 'deg' : undefined,
          isWarmup: !isOffline && !hasHvmb,
          desc: hasHvmb ? `Basal/Apical Coil Ratio ${fmt(hvmb?.basalCoilRatio, 2)}` : 'Calibrating cardiac cycle',
          tone: hasHvmb ? 'cyan' : 'default',
          glossaryId: 'hvmb_torsion'
        },
        {
          key: 'hvmb_qtc',
          label: 'HVMB QTc (Bazett / Frid.)',
          val: hasHvmb ? `${fmt(hvmb?.qtcBazett, 0)} / ${fmt(hvmb?.qtcFridericia, 0)}` : '--',
          unit: hasHvmb ? 'ms' : undefined,
          isWarmup: !isOffline && !hasHvmb,
          desc: hasHvmb ? `Raw QT ${fmt(hvmb?.rawQtMs, 0)} ms · Non-Diagnostic` : 'Calibrating cardiac cycle',
          glossaryId: 'qtc'
        },
        {
          key: 'syntropy_idx',
          label: 'Syntropy Index',
          val: isOffline || !syntropy || syntropy.regime === 'CALIBRATING' ? '--' : fmt(syntropy.syntropyIndex, 1),
          unit: !isOffline && syntropy && syntropy.regime !== 'CALIBRATING' ? '/100' : undefined,
          isWarmup: !isOffline && (!syntropy || syntropy.regime === 'CALIBRATING'),
          desc: isOffline ? 'NO SIGNAL' : `Regime: ${syntropy?.regime || 'CALIBRATING'}`,
          tone: isOffline || !syntropy || syntropy.regime === 'CALIBRATING' ? 'default' : 'emerald',
          glossaryId: 'syntropy_idx'
        },
        {
          key: 'syntropy_net',
          label: 'Net Negentropy (S - E)',
          val: isOffline || !syntropy || syntropy.regime === 'CALIBRATING' ? '--' : fmt(syntropy.netNegentropy, 1),
          unit: !isOffline && syntropy && syntropy.regime !== 'CALIBRATING' ? 'delta' : undefined,
          isWarmup: !isOffline && (!syntropy || syntropy.regime === 'CALIBRATING'),
          desc: isOffline
            ? 'NO SIGNAL'
            : `Converging ${fmt(syntropy?.convergingGain, 0)} vs. Retarded ${fmt(syntropy?.retardedDivergence, 0)}`,
          tone:
            isOffline || !syntropy || syntropy.regime === 'CALIBRATING'
              ? 'default'
              : (syntropy?.netNegentropy || 0) >= 0
                ? 'emerald'
                : 'amber',
          glossaryId: 'syntropy_idx'
        },
        {
          key: 'syntropy_mi',
          label: 'Lag-1 RSA Autocorrelation (MI)',
          val: isOffline || !syntropy || syntropy.regime === 'CALIBRATING' ? '--' : fmt(syntropy.predictiveMutualInfo, 3),
          unit: !isOffline && syntropy && syntropy.regime !== 'CALIBRATING' ? 'nats' : undefined,
          isWarmup: !isOffline && (!syntropy || syntropy.regime === 'CALIBRATING'),
          desc: isOffline ? 'NO SIGNAL' : `Time-Asymmetry Bias ${fmt(syntropy?.timeAsymmetryBias, 1)}%`,
          glossaryId: 'syntropy_idx'
        },
        {
          key: 'dna_phi',
          label: 'Heart-DNA Phi Cascade Lock',
          val: isOffline || !heartDna || heartDna.dominantMode === 'CALIBRATING' ? '--' : fmt(heartDna.phiCascadeLock, 1),
          unit: !isOffline && heartDna && heartDna.dominantMode !== 'CALIBRATING' ? '%' : undefined,
          isWarmup: !isOffline && (!heartDna || heartDna.dominantMode === 'CALIBRATING'),
          desc: isOffline
            ? 'NO SIGNAL'
            : `Measured Phi Ratio ${fmt(heartDna?.measuredPhiRatio, 3)} (${heartDna?.dominantMode || 'CALIBRATING'})`,
          tone: isOffline || !heartDna || heartDna.dominantMode === 'CALIBRATING' ? 'default' : 'amber',
          glossaryId: 'dna_phi'
        },
        {
          key: 'dna_coupling',
          label: 'Spectral Coupling Index (Heuristic)',
          val:
            isOffline || !heartDna || heartDna.dominantMode === 'CALIBRATING'
              ? '--'
              : fmt(heartDna.conformationalCouplingIndex, 1),
          unit: !isOffline && heartDna && heartDna.dominantMode !== 'CALIBRATING' ? '%' : undefined,
          isWarmup: !isOffline && (!heartDna || heartDna.dominantMode === 'CALIBRATING'),
          desc: isOffline
            ? 'NO SIGNAL'
            : `Integer Lock ${fmt(heartDna?.integerHarmonicLock, 0)}% · Quefrency ${fmt(heartDna?.peakQuefrency, 2)} s`,
          tone: isOffline || !heartDna || heartDna.dominantMode === 'CALIBRATING' ? 'default' : 'violet',
          glossaryId: 'dna_coupling'
        }
      ]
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
          val:
            hasSanitizer && metrics.sanitizerReport
              ? `${metrics.sanitizerReport.typeACount}A / ${metrics.sanitizerReport.typeBCount}B`
              : '--',
          desc:
            hasSanitizer && metrics.sanitizerReport
              ? `Spline <=4: ${metrics.sanitizerReport.splineRepairedCount} · Max ectopic run: ${metrics.sanitizerReport.maxConsecutiveEctopic}`
              : 'NO SIGNAL — awaiting beat stream',
          tone: hasSanitizer ? 'emerald' : 'default',
          glossaryId: 'kamath_sanitizer'
        },
        {
          key: 'epoch_validity',
          label: '5-Min Epoch Validity',
          val: hasSanitizer && metrics.sanitizerReport ? fmt(metrics.sanitizerReport.validEpochPct, 1) : '--',
          unit: hasSanitizer ? '%' : undefined,
          desc: !hasSanitizer
            ? 'NO SIGNAL — awaiting beat stream'
            : metrics.sanitizerReport?.epochRejected
              ? 'REJECTED (<80% normal sinus beats)'
              : 'Valid sinus epoch (>=80% threshold)',
          tone: !hasSanitizer ? 'default' : metrics.sanitizerReport?.epochRejected ? 'rose' : 'emerald',
          glossaryId: 'kamath_sanitizer'
        },
        {
          key: 'pagani_fit',
          label: 'Pagani Parabolic R-Peak Fit',
          val: !hasSanitizer ? '--' : metrics.sanitizerReport?.parabolicFitActive ? 'ACTIVE' : 'NATIVE',
          desc:
            hasSanitizer && metrics.sanitizerReport
              ? `${fmt(metrics.sanitizerReport.ecgSampleRateHz, 0)} Hz ECG · Sub-ms interpolation ${metrics.sanitizerReport.parabolicFitActive ? 'enabled (<250 Hz)' : 'not needed'}`
              : 'NO SIGNAL — awaiting ECG stream',
          tone: hasSanitizer && metrics.sanitizerReport?.parabolicFitActive ? 'cyan' : 'default',
          glossaryId: 'pagani_fit'
        },
        {
          key: 'prv_div',
          label: 'Optical PRV vs. ECG HRV',
          val:
            hasSanitizer && ppgMeasuring && metrics.sanitizerReport
              ? fmt(metrics.sanitizerReport.prvDivergenceRatio, 2)
              : '--',
          unit: hasSanitizer && ppgMeasuring ? 'x' : undefined,
          desc: !hasSanitizer
            ? 'NO SIGNAL'
            : !ppgMeasuring
              ? 'Optical PPG camera inactive'
              : metrics.sanitizerReport?.prvDivergenceFlag
                ? 'Divergence flagged (PTT jitter inflating optical PRV)'
                : 'Optical PRV aligned with chest ECG RR',
          tone:
            !hasSanitizer || !ppgMeasuring
              ? 'default'
              : metrics.sanitizerReport?.prvDivergenceFlag
                ? 'amber'
                : 'emerald',
          glossaryId: 'prv_divergence'
        },
        {
          key: 'hrt_tots',
          label: 'PVC Turbulence (TO / TS)',
          val: !hasSanitizer
            ? '--'
            : metrics.sanitizerReport && metrics.sanitizerReport.pvcCount > 0
              ? `${fmt(metrics.sanitizerReport.turbulenceOnset, 2)}% / ${fmt(metrics.sanitizerReport.turbulenceSlope, 1)}`
              : 'No PVC',
          unit: hasSanitizer && metrics.sanitizerReport && metrics.sanitizerReport.pvcCount > 0 ? 'ms/RR' : '',
          desc: !hasSanitizer
            ? 'NO SIGNAL'
            : metrics.sanitizerReport && metrics.sanitizerReport.pvcCount > 0
              ? `${metrics.sanitizerReport.pvcCount} PVC · ${metrics.sanitizerReport.hrtValid ? 'HRT valid' : 'provisional'} · DC ${fmt(metrics.decelerationCapacity, 1)} ms`
              : `Pre-sanitized ectopic tap · DC ${fmt(metrics.decelerationCapacity, 1)} ms`,
          tone: !hasSanitizer
            ? 'default'
            : metrics.sanitizerReport &&
                metrics.sanitizerReport.pvcCount > 0 &&
                (metrics.sanitizerReport.turbulenceOnset >= 0 || metrics.sanitizerReport.turbulenceSlope <= 2.5)
              ? 'rose'
              : metrics.sanitizerReport && metrics.sanitizerReport.pvcCount > 0
                ? 'cyan'
                : 'default',
          glossaryId: 'hrt_tots'
        }
      ]
    },
    {
      id: 'nonstationary_criticality',
      category: 'frontier',
      title: 'Non-Stationary Ridges, 2D Autonomic & Criticality (Pillars 1-3)',
      plainTitle: 'Live wave ridges, 2D balance & early warnings',
      accent: isDarkMode ? 'text-cyan-400' : 'text-cyan-700',
      rows: [
        {
          key: 'mbd_if',
          label: 'MBD + CPL LF / HF Ridge IF',
          val:
            !isOffline && metrics.mbdCpl?.ready
              ? `${fmt(metrics.mbdCpl.currentLfHz, 3)} / ${fmt(metrics.mbdCpl.currentHfHz, 3)}`
              : '-- / --',
          unit: !isOffline && metrics.mbdCpl?.ready ? 'Hz' : undefined,
          isWarmup: !isOffline && !metrics.mbdCpl?.ready,
          desc:
            !isOffline && metrics.mbdCpl?.ready
              ? `SNR ${fmt(metrics.mbdCpl.snrDb, 1)} dB${metrics.mbdCpl.tfpfApplied ? ' · TFPF active' : ''} · VLF excluded (<0.04 Hz)`
              : 'Hilbert analytic MBD + 10-connected CPL (buffering)',
          tone: isOffline || !metrics.mbdCpl?.ready ? 'default' : 'cyan',
          glossaryId: 'mbd_cpl'
        },
        {
          key: 'tvar_pole',
          label: 'TV-AR Dominant Pole |z|',
          val: !isOffline && metrics.tvArPoles?.dominantPole ? fmt(metrics.tvArPoles.dominantPole.radius, 3) : '--',
          isWarmup: !isOffline && !metrics.tvArPoles?.dominantPole,
          desc:
            !isOffline && metrics.tvArPoles?.dominantPole
              ? `f = ${fmt(metrics.tvArPoles.dominantPole.freqHz, 3)} Hz · Sharpness ${fmt(metrics.tvArPoles.resonanceSharpness, 0)}%`
              : 'Cerutti-Bianchi-Mainardi z-plane pole radius',
          tone:
            isOffline || !metrics.tvArPoles?.dominantPole
              ? 'default'
              : (metrics.tvArPoles?.dominantPole?.radius ?? 0) > 0.85
                ? 'emerald'
                : 'cyan',
          glossaryId: 'tvar_poles'
        },
        {
          key: 'arx_resp',
          label: 'Baselli ARX Resp. Share',
          val: !isOffline && metrics.arxRespSplit?.ready ? fmt(metrics.arxRespSplit.respSharePct, 1) : '--',
          unit: !isOffline && metrics.arxRespSplit?.ready ? '%' : undefined,
          isWarmup: !isOffline && !metrics.arxRespSplit?.ready,
          desc:
            !isOffline && metrics.arxRespSplit?.ready
              ? `LF Resp Share ${fmt(metrics.arxRespSplit.lfRespSharePct, 0)}% · Non-resp ${fmt(100 - metrics.arxRespSplit.respSharePct, 1)}%`
              : 'Cross-spectral respiratory partial spectrum S_{t/r}',
          tone: isOffline || !metrics.arxRespSplit?.ready ? 'default' : 'violet',
          glossaryId: 'baselli_arx_glossary'
        },
        {
          key: 'berntson_mode',
          label: 'Berntson 2D Mode & V_index',
          val:
            !isOffline && metrics.bivariateAutonomic?.ready
              ? `${metrics.bivariateAutonomic.quadrant.replace(/_/g, ' ')} · ${fmt(metrics.bivariateAutonomic.vIndex, 1)}`
              : '--',
          isWarmup: !isOffline && !metrics.bivariateAutonomic?.ready,
          desc:
            !isOffline && metrics.bivariateAutonomic?.ready
              ? `PLF ${fmt(metrics.bivariateAutonomic.plfHz, 3)} Hz · Coumel CV ${fmt(metrics.bivariateAutonomic.coumelCvPct, 1)}%${metrics.bivariateAutonomic.coactivationAlpha1Alert ? ' · Tulppo a1 alert' : ''}`
              : '2D Sympathetic x Kiviniemi Vagal Plane',
          tone:
            isOffline || !metrics.bivariateAutonomic?.ready
              ? 'default'
              : metrics.bivariateAutonomic?.coactivationAlpha1Alert
                ? 'amber'
                : 'emerald',
          glossaryId: 'berntson_plane'
        },
        {
          key: 'fuzzy_pd2',
          label: 'FuzzyEn (1-5 / 6-20) · PD2',
          val:
            !isOffline && metrics.advancedComplexity?.ready
              ? `${fmt(metrics.advancedComplexity.fuzzyArea1to5, 1)} / ${fmt(metrics.advancedComplexity.fuzzyArea6to20, 1)} · ${fmt(metrics.advancedComplexity.pd2Median, 2)}`
              : '--',
          isWarmup: !isOffline && !metrics.advancedComplexity?.ready,
          desc:
            !isOffline && metrics.poincareExtended?.ready
              ? `HRVF ${fmt(metrics.poincareExtended.hrvf * 100, 1)}% · Esperer: ${metrics.poincareExtended.espererClass}`
              : '20-scale FuzzyEn + Skinner PD2',
          tone: isOffline || !metrics.advancedComplexity?.ready ? 'default' : 'violet',
          glossaryId: 'fuzzy_pd2_hayano_glossary'
        },
        {
          key: 'hayano_beta',
          label: 'Hayano lambda_25s · 1/f Slope beta',
          val:
            !isOffline && metrics.advancedComplexity?.ready
              ? `${fmt(metrics.advancedComplexity.nonGaussianityLambda25, 2)} · ${fmt(metrics.advancedComplexity.spectralSlopeBeta, 2)}`
              : '--',
          isWarmup: !isOffline && !metrics.advancedComplexity?.ready,
          desc:
            !isOffline && metrics.takensInfoFlow?.ready
              ? `3D Markov delta ${fmt(metrics.takensInfoFlow.netInfoFlow, 3)} · Scaling alpha ${fmt(metrics.takensInfoFlow.meanAlpha, 2)}`
              : 'Non-Gaussian burstiness & 1/f fractal slope',
          tone:
            isOffline || !metrics.advancedComplexity?.ready
              ? 'default'
              : (metrics.advancedComplexity?.nonGaussianityLambda25 ?? 0) > 0.65
                ? 'amber'
                : 'cyan',
          glossaryId: 'fuzzy_pd2_hayano_glossary'
        },
        {
          key: 'cimva_csd',
          label: 'CIMVA Critical Slowing Down',
          val: !isOffline && metrics.cimvaCsd?.ready ? metrics.cimvaCsd.csdRiskLevel.replace(/_/g, ' ') : '--',
          isWarmup: !isOffline && !metrics.cimvaCsd?.ready,
          desc:
            !isOffline && metrics.cimvaCsd?.ready
              ? `AR(1) ${fmt(metrics.cimvaCsd.lag1Autocorr, 2)} · Weber split: ${metrics.cimvaCsd.weberFastRecovery ? 'FAST (>=35.5 ms)' : 'DELAYED (<35.5 ms)'}`
              : '10m/2m rolling baseline & tipping-point index',
          tone:
            isOffline || !metrics.cimvaCsd?.ready
              ? 'default'
              : metrics.cimvaCsd?.csdRiskLevel === 'TIPPING_RISK'
                ? 'rose'
                : metrics.cimvaCsd?.csdRiskLevel === 'EARLY_WARNING'
                  ? 'amber'
                  : 'emerald',
          glossaryId: 'cimva_csd'
        },
        {
          key: 'ddfa',
          label: 'DDFA alpha(t) & HRVT Zone',
          val: !isOffline && metrics.ddfa?.ready ? fmt(metrics.ddfa.alphaT, 2) : '--',
          isWarmup: !isOffline && !metrics.ddfa?.ready,
          desc:
            !isOffline && metrics.ddfa?.ready
              ? `${metrics.ddfa.hrvtZone.replace(/_/g, ' ')} · Slope ${metrics.ddfa.alphaSlopePerMin >= 0 ? '+' : ''}${fmt(metrics.ddfa.alphaSlopePerMin, 2)}/m`
              : 'Sliding short-scale DFA (VT1=0.75, VT2=0.50)',
          tone: isOffline || !metrics.ddfa?.ready ? 'default' : metrics.ddfa?.pemOverexertionRisk ? 'rose' : 'cyan',
          glossaryId: 'ddfa'
        },
        {
          key: 'disten',
          label: 'Distribution Entropy (DistEn)',
          val: !isOffline && metrics.distEntropy?.ready ? fmt(metrics.distEntropy.distEn, 3) : '--',
          isWarmup: !isOffline && !metrics.distEntropy?.ready,
          desc:
            !isOffline && metrics.distEntropy?.ready
              ? `${metrics.distEntropy.quadrant.replace(/_/g, ' ')} · Threshold-free complexity`
              : 'Normalized pairwise Chebyshev distance entropy',
          tone: isOffline || !metrics.distEntropy?.ready ? 'default' : 'emerald',
          glossaryId: 'disten'
        },
        {
          key: 'hdecay',
          label: 'Entropy Rate (h) Decay Slope',
          val: !isOffline && metrics.distEntropy?.ready ? fmt(metrics.distEntropy.entropyRateDecaySlope, 3) : '--',
          isWarmup: !isOffline && !metrics.distEntropy?.ready,
          desc: 'Quantile-symbolized multiscale h(tau) slope (normalization-invariant)',
          tone: isOffline || !metrics.distEntropy?.ready ? 'default' : 'violet',
          glossaryId: 'hdecay'
        },
        {
          key: 'oinfo',
          label: 'O-Information (Omega)',
          val: !isOffline && metrics.highOrderInfo?.ready ? fmt(metrics.highOrderInfo.oInfoNats, 3) : '--',
          unit: !isOffline && metrics.highOrderInfo?.ready ? 'nats' : undefined,
          isWarmup: !isOffline && !metrics.highOrderInfo?.ready,
          desc:
            !isOffline && metrics.highOrderInfo?.ready
              ? `${metrics.highOrderInfo.regime.replace(/_/g, ' ')} (${metrics.highOrderInfo.isSurrogateProxy || (metrics.highOrderInfo.independentChannels ?? 1) < 3 ? 'RR Proxy' : '3-Ch Live'})`
              : 'Trivariate RR x Resp x Vascular interaction',
          tone:
            isOffline || !metrics.highOrderInfo?.ready
              ? 'default'
              : (metrics.highOrderInfo?.oInfoNats ?? 0) >= 0
                ? 'emerald'
                : 'violet',
          glossaryId: 'oinfo'
        },
        {
          key: 'pidsyn',
          label: 'PID Redundancy / Synergy',
          val:
            !isOffline && metrics.highOrderInfo?.ready
              ? `${fmt(metrics.highOrderInfo.pidRedundancy, 3)} / ${fmt(metrics.highOrderInfo.pidSynergy, 3)}`
              : '-- / --',
          unit: !isOffline && metrics.highOrderInfo?.ready ? 'nats' : undefined,
          isWarmup: !isOffline && !metrics.highOrderInfo?.ready,
          desc:
            !isOffline && metrics.highOrderInfo?.ready
              ? `Unique Resp ${fmt(metrics.highOrderInfo.pidUniqueResp, 2)} · Unique Vasc ${fmt(metrics.highOrderInfo.pidUniqueVascular, 2)}`
              : 'MMI Partial Information Decomposition',
          tone: isOffline || !metrics.highOrderInfo?.ready ? 'default' : 'cyan',
          glossaryId: 'pidsyn'
        },
        {
          key: 'iqrrmssd',
          label: 'Dynamic Dispersion (IQRRMSSD)',
          val: !isOffline && metrics.dynamicHrvGuardrails?.ready ? fmt(metrics.dynamicHrvGuardrails.iqrRmssdMs, 1) : '--',
          unit: !isOffline && metrics.dynamicHrvGuardrails?.ready ? 'ms' : undefined,
          isWarmup: !isOffline && !metrics.dynamicHrvGuardrails?.ready,
          desc:
            !isOffline && metrics.dynamicHrvGuardrails?.lowBurdenEctopyAlert
              ? 'Low-burden ectopic dispersion alert active'
              : 'Window-level RMSSD interquartile range',
          tone: !isOffline && metrics.dynamicHrvGuardrails?.lowBurdenEctopyAlert ? 'amber' : 'default',
          glossaryId: 'iqrrmssd'
        },
        {
          key: 'cgrasp',
          label: 'C-GRASP Personal dZ & Reliability',
          val:
            !isOffline && metrics.dynamicHrvGuardrails
              ? `${metrics.dynamicHrvGuardrails.personalDeltaZRmssd !== null ? `${metrics.dynamicHrvGuardrails.personalDeltaZRmssd >= 0 ? '+' : ''}${fmt(metrics.dynamicHrvGuardrails.personalDeltaZRmssd, 2)} SD` : 'No Base'} · ${metrics.dynamicHrvGuardrails.reliabilityScore}%`
              : '--',
          desc:
            !isOffline && metrics.dynamicHrvGuardrails && metrics.dynamicHrvGuardrails.activeWarnings.length > 0
              ? metrics.dynamicHrvGuardrails.activeWarnings[0]
              : 'Individualized Delta-Z priority & spectral/PRV guardrails',
          tone:
            isOffline
              ? 'default'
              : (metrics.dynamicHrvGuardrails?.reliabilityScore ?? 100) < 75
                ? 'amber'
                : 'emerald',
          glossaryId: 'cgrasp'
        }
      ]
    }
  ];
}

export const DiagnosticsModule: React.FC<Props> = ({
  metrics,
  visualizerData,
  onSetTuningSystem: _onSetTuningSystem,
  hvmb,
  syntropy,
  heartDna,
  pmdStats,
  isConnected,
  isSimulating = false,
  simPreset,
  epochRejected,
  artifactRate,
  chestRespBpm,
  rrCount = 0,
  rrIntervals = [],
  bpm = 0,
  pacerState,
  isPacerRunning = false,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer,
  isDarkMode = true,
  ...props
}) => {
  // Pillar 1: Focus Theater visibility & power lifecycle
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = props.isMinimized && focusedModuleId !== props.id;
  const isActiveView = props.isPowered && !isHidden;
  const plain = globalLens === 'INTUITIVE';
  const lens: 'INTUITIVE' | 'CLASSICAL' = plain ? 'INTUITIVE' : 'CLASSICAL';

  // View & workbench state
  const [viewMode, setViewMode] = useState<ViewMode>('FOCUS');
  const [spectralView, setSpectralView] = useState<SpectralViewMode>('LIVE_PSD');
  const [selectedMetricId, setSelectedMetricId] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('all');
  const [provenanceFilter, setProvenanceFilter] = useState<ProvenanceFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [outOfRangeOnly, setOutOfRangeOnly] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [dspOpen, setDspOpen] = useState(false);
  const [researchOpen, setResearchOpen] = useState(true);
  const [isHeld, setIsHeld] = useState(false);

  // Pillar 6: Strictly opt-in audio (OFF by default on mount) + mute & speech sync
  const [chimeOn, setChimeOn] = useState<boolean>(false);
  const [masterMuted, setMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());
  const [isSpeaking, setIsSpeaking] = useState<boolean>(() => sensoryCueEngine.isSpeaking());
  const [audioNotice, setAudioNotice] = useState<string | null>(null);

  // Export & session recording state
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordEverySec, setRecordEverySec] = useState<number>(15);
  const [recordCount, setRecordCount] = useState(0);
  const [recordedGatedCount, setRecordedGatedCount] = useState(0);
  const recordsRef = useRef<DiagnosticsRecordedSample[]>([]);

  // Pillar 4: Real-hardware-only exercise tag persistence (session-local fallback when simulating/disconnected)
  const [exerciseTag, setExerciseTag] = useState(() => loadContextTags().lastExercise);
  const [exercisePersisted, setExercisePersisted] = useState<boolean>(true);

  // Pillar 5: Single unified Breath Pacer linkage via shared bridge
  const dockedBreath = useDockedBreathSnapshot();

  // Timers cleaned up cleanly on unmount
  const exportTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const audioNoticeTimerRef = useRef<number | null>(null);

  // Signal source & persistence eligibility
  const sourceMode = useMemo(
    () => resolveSignalSource({ isSimulating, isConnected, pmdStats, bpm, rrCount }),
    [isSimulating, isConnected, pmdStats, bpm, rrCount]
  );
  const isOffline = sourceMode === 'OFFLINE' || (!isSimulating && bpm <= 0 && rrCount === 0);
  const hardwarePersistenceAllowed = useMemo(
    () => canPersistRealHardware({ isSimulating, isConnected, pmdStats, bpm, rrCount }),
    [isSimulating, isConnected, pmdStats, bpm, rrCount]
  );

  // Latest live inputs refs
  const latestRef = useRef({ metrics, hvmb, syntropy, heartDna });
  latestRef.current = { metrics, hvmb, syntropy, heartDna };
  const latestBpmRef = useRef(bpm);
  latestBpmRef.current = bpm;
  const latestMetaRef = useRef({ isOffline, rrCount, sourceMode, chestRespBpm });
  latestMetaRef.current = { isOffline, rrCount, sourceMode, chestRespBpm };

  // Track packet arrival rate & freshness
  const updateTimesRef = useRef<number[]>([]);
  const lastFreshAtRef = useRef<number>(0);

  useEffect(() => {
    if (isOffline || !isActiveView) return;
    const now = Date.now();
    lastFreshAtRef.current = now;
    const arr = updateTimesRef.current;
    arr.push(now);
    while (arr.length && now - arr[0] > 60000) arr.shift();
  }, [metrics, rrIntervals, isOffline, isActiveView]);

  // Pillar 2: Pre-compute spectrum band summary OUTSIDE the 60 fps canvas draw loop
  const spectrumSummary = useMemo(
    () => (isOffline ? EMPTY_SPECTRUM_SUMMARY : analyzeDiagnosticsSpectrum(visualizerData, PSD_MAX_FREQ_HZ)),
    [visualizerData, isOffline]
  );
  const specCacheRef = useRef<DiagnosticsSpectrumSummary>(spectrumSummary);
  specCacheRef.current = spectrumSummary;

  const specFluidRef = useRef<SpectrumFluid>(new SpectrumFluid({ omega: 6.4, floor: 0 }));
  const specHoverFracRef = useRef<number | null>(null);
  const specXsRef = useRef<Float32Array>(new Float32Array(256));
  const specYsRef = useRef<Float32Array>(new Float32Array(256));
  const peakGlideHzRef = useRef<number>(0);

  // Reset key to wipe DiagnosticsSpectrogram's internal offscreen STFT canvas on disconnect/empty buffer/source switch
  const [spectrogramResetKey, setSpectrogramResetKey] = useState(0);
  const prevResetSigRef = useRef<string>('');
  const prevRrLenRef = useRef<number>(rrIntervals.length);
  const prevSpecLenRef = useRef<number>(visualizerData.length);

  // Calm settled snapshot (3 s cadence while visible & unheld)
  const [snap, setSnap] = useState(() => ({ metrics, hvmb, syntropy, heartDna, at: Date.now() }));

  // Pillar 3: Empty-buffer, offline, and source-switch cache reset
  useEffect(() => {
    const emptyFeed = isOffline || (rrIntervals.length === 0 && visualizerData.length === 0);
    const rrCleared = prevRrLenRef.current > 0 && rrIntervals.length === 0;
    const specCleared = prevSpecLenRef.current > 0 && visualizerData.length === 0;
    prevRrLenRef.current = rrIntervals.length;
    prevSpecLenRef.current = visualizerData.length;

    const sig = `${sourceMode}|${simPreset || ''}|${emptyFeed ? 'EMPTY' : 'LIVE'}`;
    const sigChanged = prevResetSigRef.current !== '' && prevResetSigRef.current !== sig;
    prevResetSigRef.current = sig;

    if (specCleared || rrCleared || sigChanged) {
      specFluidRef.current.reset();
      peakGlideHzRef.current = 0;
      updateTimesRef.current = [];
      lastFreshAtRef.current = emptyFeed ? 0 : Date.now();
      setSpectrogramResetKey((k) => k + 1);
      setSnap({ ...latestRef.current, at: Date.now() });
    } else if (emptyFeed) {
      specFluidRef.current.reset();
      peakGlideHzRef.current = 0;
    }
  }, [isOffline, rrIntervals.length, visualizerData.length, sourceMode, simPreset]);

  useEffect(() => {
    if (isHeld || !isActiveView) return;
    setSnap({ ...latestRef.current, at: Date.now() });
    const t = window.setInterval(() => {
      setSnap({ ...latestRef.current, at: Date.now() });
    }, SETTLE_MS);
    return () => window.clearInterval(t);
  }, [isHeld, isActiveView]);

  // Pillar 3: Warmup & SQI evaluation
  const warmup = useMemo(
    () =>
      evaluateWarmupStatus({
        isOffline,
        rrCount,
        spectrumBins: spectrumSummary.binCount,
        alpha1Ready: snap.metrics.alpha1Ready,
        alpha2Ready: snap.metrics.alpha2Ready
      }),
    [isOffline, rrCount, spectrumSummary.binCount, snap.metrics.alpha1Ready, snap.metrics.alpha2Ready]
  );

  const lastUpdateAgeMs =
    !isOffline && lastFreshAtRef.current > 0 ? Math.max(0, snap.at - lastFreshAtRef.current) : 0;

  const sqiEval = useMemo(
    () =>
      evaluateDiagnosticsSqi({
        isOffline,
        sqi: snap.metrics.signalQualityIndex,
        readinessArtifactsPct: snap.metrics.readinessArtifacts,
        artifactRateProp: artifactRate,
        epochRejectedProp: epochRejected,
        sanitizerReport: snap.metrics.sanitizerReport,
        lastUpdateAgeMs,
        staleThresholdMs: SIGNAL_STALE_MS
      }),
    [
      isOffline,
      snap.metrics.signalQualityIndex,
      snap.metrics.readinessArtifacts,
      artifactRate,
      epochRejected,
      snap.metrics.sanitizerReport,
      lastUpdateAgeMs
    ]
  );

  const sqiEvalRef = useRef(sqiEval);
  sqiEvalRef.current = sqiEval;
  const warmupRef = useRef(warmup);
  warmupRef.current = warmup;

  // Pillar 6: AudioArbiter & speech lifecycle hygiene
  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
    audioNoticeTimerRef.current = window.setTimeout(() => setAudioNotice(null), 4500);
  }, []);

  useEffect(() => {
    const unreg = audioArbiter.register('diagnostics-voice', 'SYNTH', () => {
      sensoryCueEngine.cancelSpeech();
    });
    const unsubMute = audioArbiter.subscribeMute((muted) => {
      setMasterMuted(muted);
      if (muted) sensoryCueEngine.cancelSpeech();
    });
    const unsubSpeak = sensoryCueEngine.subscribeSpeaking((speaking) => {
      setIsSpeaking(speaking);
      if (!speaking) audioArbiter.release('diagnostics-voice');
    });
    return () => {
      unreg();
      unsubMute();
      unsubSpeak();
    };
  }, []);

  useEffect(() => {
    if (isHidden || !props.isPowered) {
      sensoryCueEngine.cancelSpeech();
      audioArbiter.release('diagnostics-voice');
    }
  }, [isHidden, props.isPowered]);

  useEffect(() => {
    return () => {
      sensoryCueEngine.cancelSpeech();
      audioArbiter.release('diagnostics-voice');
      if (exportTimerRef.current) window.clearTimeout(exportTimerRef.current);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      if (audioNoticeTimerRef.current) window.clearTimeout(audioNoticeTimerRef.current);
    };
  }, []);

  // Pillar 1 & 3: Session recorder pauses when hidden or powered off; tags each sample with source & SQI validity
  useEffect(() => {
    if (!isRecording || !isActiveView) return;
    const capture = () => {
      const l = latestRef.current;
      const meta = latestMetaRef.current;
      const curWarmup = warmupRef.current;
      const curSqi = sqiEvalRef.current;
      const rows = buildSections(
        l.metrics,
        l.hvmb,
        l.syntropy,
        l.heartDna,
        isDarkMode,
        meta.isOffline,
        meta.rrCount,
        curWarmup,
        meta.chestRespBpm
      ).flatMap((s) => s.rows);
      const values: Record<string, string> = {};
      for (const r of rows) values[r.key] = r.val;
      const sqiValid = !meta.isOffline && !curSqi.epochRejected && !curSqi.isStale;
      recordsRef.current.push({
        t: new Date().toISOString(),
        bpm: latestBpmRef.current,
        source: meta.sourceMode,
        sqiValid,
        values
      });
      if (recordsRef.current.length > MAX_RECORDS) recordsRef.current.shift();
      setRecordCount(recordsRef.current.length);
      setRecordedGatedCount(recordsRef.current.filter((r) => !r.sqiValid).length);
    };
    capture();
    const t = window.setInterval(capture, recordEverySec * 1000);
    return () => window.clearInterval(t);
  }, [isRecording, isActiveView, recordEverySec, isDarkMode]);

  // Keep live draw metadata in a ref so the 60 fps canvas never rebinds on beat updates
  const drawMetaRef = useRef({
    isOffline,
    isHeld,
    rrCount,
    plain,
    sqiGateActive: sqiEval.sqiGateActive,
    mbdReady: Boolean(snap.metrics.mbdCpl?.ready),
    mbdLfHz: snap.metrics.mbdCpl?.currentLfHz ?? 0,
    mbdHfHz: snap.metrics.mbdCpl?.currentHfHz ?? 0
  });
  drawMetaRef.current = {
    isOffline,
    isHeld,
    rrCount,
    plain,
    sqiGateActive: sqiEval.sqiGateActive,
    mbdReady: Boolean(snap.metrics.mbdCpl?.ready),
    mbdLfHz: snap.metrics.mbdCpl?.currentLfHz ?? 0,
    mbdHfHz: snap.metrics.mbdCpl?.currentHfHz ?? 0
  };

  // High-contrast theme palette for the 60 fps Spectral Canvas
  const canvasPal = useMemo(
    () =>
      isDarkMode
        ? {
            bg: '#060a12',
            grid: 'rgba(148,163,184,0.14)',
            text: '#94a3b8',
            textStrong: '#e2e8f0',
            vlfFill: 'rgba(148,163,184,0.06)',
            lfFill: 'rgba(251,191,36,0.08)',
            mayerFill: 'rgba(251,191,36,0.16)',
            hfFill: 'rgba(34,211,238,0.08)',
            stroke: '#38bdf8',
            strokeGated: '#f59e0b',
            fillTop: 'rgba(56,189,248,0.34)',
            fillBottom: 'rgba(56,189,248,0.01)',
            mayerAccent: '#fbbf24',
            hfAccent: '#22d3ee',
            probeBg: 'rgba(15,23,42,0.94)',
            probeBorder: 'rgba(148,163,184,0.38)'
          }
        : {
            bg: '#f8fafc',
            grid: 'rgba(15,23,42,0.10)',
            text: '#475569',
            textStrong: '#0f172a',
            vlfFill: 'rgba(100,116,139,0.07)',
            lfFill: 'rgba(217,119,6,0.08)',
            mayerFill: 'rgba(217,119,6,0.15)',
            hfFill: 'rgba(2,132,199,0.08)',
            stroke: '#0284c7',
            strokeGated: '#d97706',
            fillTop: 'rgba(2,132,199,0.24)',
            fillBottom: 'rgba(2,132,199,0.02)',
            mayerAccent: '#b45309',
            hfAccent: '#0e7490',
            probeBg: 'rgba(255,255,255,0.96)',
            probeBorder: 'rgba(15,23,42,0.22)'
          },
    [isDarkMode]
  );

  // Pillar 2: Fluid 60 fps Real-Data Spectral Canvas (SpectrumFluid + traceMonotoneSpline)
  const drawLiveSpectrum = useCallback(
    ({ ctx, width, height, dt }: CanvasDrawContext) => {
      const meta = drawMetaRef.current;
      const spec = specCacheRef.current;
      const fluid = specFluidRef.current;

      ctx.fillStyle = canvasPal.bg;
      ctx.fillRect(0, 0, width, height);

      const padL = 12;
      const padR = 12;
      const padT = 18;
      const padB = 22;
      const w = Math.max(10, width - padL - padR);
      const h = Math.max(10, height - padT - padB);
      const xOf = (f: number) => padL + (Math.max(0, Math.min(PSD_MAX_FREQ_HZ, f)) / PSD_MAX_FREQ_HZ) * w;

      // Shaded physiological frequency bands (VLF / LF / Mayer / HF)
      ctx.fillStyle = canvasPal.vlfFill;
      ctx.fillRect(xOf(0.003), padT, Math.max(1, xOf(0.04) - xOf(0.003)), h);
      ctx.fillStyle = canvasPal.lfFill;
      ctx.fillRect(xOf(0.04), padT, Math.max(1, xOf(0.15) - xOf(0.04)), h);
      ctx.fillStyle = canvasPal.mayerFill;
      ctx.fillRect(xOf(0.08), padT, Math.max(1, xOf(0.12) - xOf(0.08)), h);
      ctx.fillStyle = canvasPal.hfFill;
      ctx.fillRect(xOf(0.15), padT, Math.max(1, xOf(0.4) - xOf(0.15)), h);

      // Vertical frequency grid & axis labels
      const ticks = [
        { f: 0.04, label: '0.04' },
        { f: 0.1, label: '0.10' },
        { f: 0.15, label: '0.15' },
        { f: 0.25, label: '0.25' },
        { f: 0.4, label: '0.40 Hz' }
      ];
      ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
      ctx.lineWidth = 1;
      for (const tk of ticks) {
        const x = Math.round(xOf(tk.f)) + 0.5;
        ctx.strokeStyle = tk.f === 0.1 ? canvasPal.mayerAccent : canvasPal.grid;
        ctx.globalAlpha = tk.f === 0.1 ? 0.45 : 1;
        ctx.setLineDash(tk.f === 0.1 ? [] : [3, 3]);
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + h);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;

        ctx.fillStyle = tk.f === 0.1 ? canvasPal.mayerAccent : canvasPal.text;
        ctx.textAlign = tk.f === 0.4 ? 'right' : 'center';
        ctx.fillText(tk.label, tk.f === 0.4 ? x - 2 : x, height - 6);
      }

      // Top band identifiers
      ctx.textAlign = 'center';
      ctx.fillStyle = canvasPal.text;
      ctx.fillText('VLF', (xOf(0.003) + xOf(0.04)) * 0.5, padT - 5);
      ctx.fillStyle = canvasPal.mayerAccent;
      ctx.fillText(meta.plain ? '10s Wave (LF)' : 'LF · Mayer', (xOf(0.04) + xOf(0.15)) * 0.5, padT - 5);
      ctx.fillStyle = canvasPal.hfAccent;
      ctx.fillText(meta.plain ? 'Breath (HF)' : 'HF · RSA', (xOf(0.15) + xOf(0.4)) * 0.5, padT - 5);

      // Baseline
      ctx.strokeStyle = canvasPal.grid;
      ctx.beginPath();
      ctx.moveTo(padL, padT + h + 0.5);
      ctx.lineTo(padL + w, padT + h + 0.5);
      ctx.stroke();

      if (meta.isOffline || !spec.ready) {
        ctx.textAlign = 'center';
        ctx.font = '500 11px "JetBrains Mono", ui-monospace, monospace';
        ctx.fillStyle = canvasPal.text;
        const msg = meta.isOffline
          ? meta.plain
            ? 'Connect a chest strap or turn on Demo mode to see live rhythm waves'
            : 'NO SIGNAL — Connect Polar H10 / BLE HRM or enable ODE Simulator'
          : meta.plain
            ? `Collecting heartbeats for rhythm spectrum (${meta.rrCount}/30 beats)...`
            : `Warming up Welch PSD buffer (${meta.rrCount}/30 beats)...`;
        ctx.fillText(msg, padL + w * 0.5, padT + h * 0.52);
        return;
      }

      // Advance critically damped superfluid spectrum (freezes completely when Held)
      const stepDt = meta.isHeld ? 0 : dt;
      if (!(meta.isHeld && fluid.ready)) {
        fluid.step(spec.freqs, spec.powers, stepDt);
      }
      if (!fluid.ready) return;

      const visibleMax = Math.max(1e-3, fluid.maxIn(0, PSD_MAX_FREQ_HZ));
      const ceiling = meta.isHeld && fluid.ceiling > 0
        ? fluid.ceiling
        : fluid.stepCeiling(visibleMax * 1.15, stepDt, 5.5, 1.3);
      const yOf = (p: number) => padT + h - Math.max(0, Math.min(1, p / Math.max(1e-6, ceiling))) * (h - 4);

      const n = fluid.values.length;
      if (specXsRef.current.length < n) {
        specXsRef.current = new Float32Array(n);
        specYsRef.current = new Float32Array(n);
      }
      const xs = specXsRef.current;
      const ys = specYsRef.current;
      for (let i = 0; i < n; i++) {
        xs[i] = xOf(fluid.freqs[i]);
        ys[i] = yOf(fluid.values[i]);
      }

      // Smooth area fill under monotone cubic spline
      const strokeColor = meta.sqiGateActive ? canvasPal.strokeGated : canvasPal.stroke;
      const grad = ctx.createLinearGradient(0, padT, 0, padT + h);
      grad.addColorStop(0, meta.sqiGateActive ? 'rgba(245,158,11,0.32)' : canvasPal.fillTop);
      grad.addColorStop(1, canvasPal.fillBottom);

      ctx.save();
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, ys, n);
      ctx.lineTo(xs[n - 1], padT + h);
      ctx.lineTo(xs[0], padT + h);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      traceMonotoneSpline(ctx, xs, ys, n);
      ctx.stroke();
      ctx.restore();

      // Glided dominant peak indicator (0.04-0.40 Hz)
      if (spec.peakHz > 0) {
        peakGlideHzRef.current =
          peakGlideHzRef.current > 0
            ? glide(peakGlideHzRef.current, spec.peakHz, 7, stepDt)
            : spec.peakHz;
        const px = xOf(peakGlideHzRef.current);
        const py = yOf(fluid.sampleAt(peakGlideHzRef.current));
        ctx.save();
        ctx.fillStyle = strokeColor;
        ctx.beginPath();
        ctx.arc(px, py, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = canvasPal.bg;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }

      // Live MBD LF/HF ridge markers along top edge when ready
      if (meta.mbdReady) {
        const drawTick = (fHz: number, color: string) => {
          if (fHz <= 0.04 || fHz > PSD_MAX_FREQ_HZ) return;
          const tx = xOf(fHz);
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(tx, padT + 6);
          ctx.lineTo(tx - 3.5, padT);
          ctx.lineTo(tx + 3.5, padT);
          ctx.closePath();
          ctx.fill();
        };
        drawTick(meta.mbdLfHz, canvasPal.mayerAccent);
        drawTick(meta.mbdHfHz, canvasPal.hfAccent);
      }

      // Interactive hover probe
      const hoverFrac = specHoverFracRef.current;
      if (hoverFrac !== null && hoverFrac >= 0 && hoverFrac <= 1) {
        const f = hoverFrac * PSD_MAX_FREQ_HZ;
        const p = fluid.sampleAt(f);
        const px = xOf(f);
        const py = yOf(p);

        ctx.save();
        ctx.strokeStyle = canvasPal.text;
        ctx.globalAlpha = 0.45;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(px, padT);
        ctx.lineTo(px, padT + h);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;

        ctx.fillStyle = strokeColor;
        ctx.beginPath();
        ctx.arc(px, py, 3.4, 0, Math.PI * 2);
        ctx.fill();

        const band = f < 0.04 ? 'VLF' : f < 0.15 ? 'LF' : f <= 0.4 ? 'HF' : '>HF';
        const label = `${f.toFixed(3)} Hz · ${p.toFixed(1)} ms²/Hz · ${band}`;
        ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
        const boxW = ctx.measureText(label).width + 12;
        const bx = Math.min(padL + w - boxW - 2, Math.max(padL + 2, px + 8));
        const by = padT + 4;
        ctx.fillStyle = canvasPal.probeBg;
        ctx.strokeStyle = canvasPal.probeBorder;
        ctx.fillRect(bx, by, boxW, 18);
        ctx.strokeRect(bx, by, boxW, 18);
        ctx.fillStyle = canvasPal.textStrong;
        ctx.textAlign = 'left';
        ctx.fillText(label, bx + 6, by + 12);
        ctx.restore();
      }
    },
    [canvasPal]
  );

  const handleSpecPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const padL = 12;
    const padR = 12;
    const w = Math.max(1, r.width - padL - padR);
    specHoverFracRef.current = Math.max(0, Math.min(1, (e.clientX - r.left - padL) / w));
  }, []);

  // Build decorated biomarker matrix sections
  const sections: DisplaySection[] = useMemo(() => {
    const base = buildSections(
      snap.metrics,
      snap.hvmb,
      snap.syntropy,
      snap.heartDna,
      isDarkMode,
      isOffline,
      rrCount,
      warmup,
      chestRespBpm
    );
    return base.map((sec) => ({
      ...sec,
      rows: sec.rows.map((r) => decorateRow(r, lens, sourceMode, snap.metrics))
    }));
  }, [snap, isDarkMode, lens, isOffline, rrCount, warmup, chestRespBpm, sourceMode]);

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
          if (provenanceFilter !== 'ALL' && r.provenance !== provenanceFilter) return false;
          if (!q) return true;
          return (
            r.label.toLowerCase().includes(q) ||
            r.desc.toLowerCase().includes(q) ||
            r.val.toLowerCase().includes(q) ||
            r.provenance.toLowerCase().includes(q)
          );
        })
      }))
      .filter((sec) => sec.rows.length > 0);
  }, [sections, activeCategory, searchQuery, showInactive, outOfRangeOnly, provenanceFilter]);

  const totalVisibleMetrics = useMemo(
    () => filteredSections.reduce((acc, s) => acc + s.rows.length, 0),
    [filteredSections]
  );

  const selectedDef = selectedMetricId ? GLOSSARY_MAP.get(selectedMetricId) || null : null;

  // Export & clipboard handlers with explicit provenance & SQI metadata
  const flashExportNote = useCallback((msg: string, ms = 2400) => {
    setExportFeedback(msg);
    if (exportTimerRef.current) window.clearTimeout(exportTimerRef.current);
    exportTimerRef.current = window.setTimeout(() => setExportFeedback(null), ms);
  }, []);

  const handleExportJson = () => {
    const timestamp = new Date().toISOString();
    const cleanNn = rrIntervals && rrIntervals.length >= 20 ? reconstructBeatsKamath(rrIntervals).nnIntervals : [];
    const offlineIciPrecision =
      cleanNn.length >= 28 ? computeIciPrecisionTfd(cleanNn, { mode: 'ICI_OFFLINE' }) : metrics.iciPrecision || null;
    const payload = {
      schemaVersion: '2.2.0',
      exportedAt: timestamp,
      provenance: {
        signalSource: sourceMode,
        isSimulating,
        isConnected: isConnected ?? null,
        realHardwareVerified: hardwarePersistenceAllowed,
        sqiTier: sqiEval.tier,
        epochRejected: sqiEval.epochRejected,
        artifactPct: Number(sqiEval.artifactPct.toFixed(2)),
        warmupStage: warmup.stage
      },
      source: {
        mode: isSimulating ? `SIMULATOR:${simPreset || 'RESONANCE_FLOW'}` : pmdStats?.deviceName || 'STANDBY',
        ecgActive: !!pmdStats?.ecgActive,
        accActive: !!pmdStats?.accActive,
        batteryLevel: pmdStats?.batteryLevel ?? null,
        bpm,
        rrBufferLength: rrCount
      },
      classicalDiagnostics: metrics,
      offlineIciPrecision,
      frontierModels: {
        hvmb: hvmb || null,
        syntropy: syntropy || null,
        heartDna: heartDna || null
      }
    };
    const stamp = timestamp.replace(/[:.]/g, '-').slice(0, 19);
    triggerDownload(
      `heart-diagnostics-snapshot-${stamp}.json`,
      JSON.stringify(payload, null, 2),
      'application/json'
    );
    flashExportNote('JSON + Offline ICI saved');
  };

  const handleExportCsv = () => {
    const timestamp = new Date().toISOString();
    const csv = buildDiagnosticsCsv({
      timestamp,
      sourceMode,
      isSimulating,
      simPreset,
      sqiTier: sqiEval.tier,
      epochRejected: sqiEval.epochRejected,
      rows: sections.flatMap((sec) =>
        sec.rows.map((r) => ({
          category: sec.category,
          section: sec.title,
          label: r.label,
          val: r.val,
          unit: r.unit,
          provenance: r.provenance,
          status: r.status,
          desc: r.desc
        }))
      )
    });
    const stamp = timestamp.replace(/[:.]/g, '-').slice(0, 19);
    triggerDownload(`heart-diagnostics-snapshot-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
    flashExportNote('CSV saved');
  };

  const handleCopyJson = async () => {
    const payload = {
      schemaVersion: '2.2.0',
      exportedAt: new Date().toISOString(),
      provenance: {
        signalSource: sourceMode,
        isSimulating,
        isConnected: isConnected ?? null,
        sqiTier: sqiEval.tier,
        epochRejected: sqiEval.epochRejected
      },
      bpm,
      rrBufferLength: rrCount,
      sqi: isOffline ? null : (metrics.signalQualityIndex ?? null),
      rmssd: isOffline || !warmup.timeDomainReady ? null : metrics.rmssd,
      sdnn: isOffline || !warmup.timeDomainReady ? null : metrics.sdnn,
      readinessScore: isOffline || !warmup.timeDomainReady ? null : metrics.readinessScore,
      cpcCoherence: isOffline || !warmup.spectralReady ? null : metrics.cpcCoherence,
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
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      handleExportJson();
    }
  };

  const handleSpeakSummary = () => {
    if (isSpeaking) {
      sensoryCueEngine.cancelSpeech();
      audioArbiter.release('diagnostics-voice');
      return;
    }
    if (audioArbiter.isMuted()) {
      flashAudioNotice(
        plain
          ? 'App audio is muted. Unmute master audio in the top bar to hear spoken summaries.'
          : 'Master audio muted — unmute global audio arbiter to hear spoken diagnostics.'
      );
      return;
    }
    audioArbiter.claim('diagnostics-voice', 'SYNTH');

    if (isOffline) {
      sensoryCueEngine.speak(
        'No live sensor signal detected. Connect a chest strap or start the simulator.',
        { interrupt: true, force: true }
      );
      return;
    }
    const sourceSpoken = isSimulating ? 'Simulator mode.' : 'Live hardware sensor.';
    const sqiVal = Number.isFinite(sqiEval.sqiPct) ? Math.round(sqiEval.sqiPct) : 0;
    const rmssdPart = warmup.timeDomainReady && Number.isFinite(metrics.rmssd)
      ? `R M S S D ${Math.round(metrics.rmssd)} milliseconds.`
      : `Warming up, ${rrCount} beats collected.`;
    const gatePart = sqiEval.epochRejected
      ? 'Warning: artifact rate exceeds 20 percent.'
      : '';
    const cpcPart = warmup.spectralReady
      ? `Cardiopulmonary lock ${Math.round((metrics.cpcCoherence || 0) * 100)} percent.`
      : '';

    if (chimeOn) {
      sensoryCueEngine.playChime('crystal', { freqHz: 528, gainScale: 0.45, force: true });
    }
    sensoryCueEngine.speak(
      `${sourceSpoken} Signal quality ${sqiVal} percent. Heart rate ${Math.round(bpm)} beats per minute. ${rmssdPart} ${cpcPart} ${gatePart}`,
      { interrupt: true, force: true }
    );
  };

  const exportRecording = (kind: 'csv' | 'json') => {
    const recs = recordsRef.current;
    if (recs.length === 0) return;
    const keys = sections.flatMap((s) => s.rows.map((r) => r.key));
    const labels = Object.fromEntries(sections.flatMap((s) => s.rows.map((r) => [r.key, r.label])));
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const cleanNn = rrIntervals.length >= 28 ? reconstructBeatsKamath(rrIntervals).nnIntervals : [];
    const offlineIci =
      cleanNn.length >= 28 ? computeIciPrecisionTfd(cleanNn, { mode: 'ICI_OFFLINE' }) : metrics.iciPrecision ?? null;

    if (kind === 'json') {
      triggerDownload(
        `heart-diagnostics-session-${stamp}.json`,
        JSON.stringify(
          {
            schemaVersion: '2.2.0',
            intervalSec: recordEverySec,
            sourceMode,
            isSimulating,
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
      const iciComment = `# Offline Precision Pass: Dong ICI (h*=${offlineIci?.adaptiveLagWindow ?? 'n/a'}, TFPF=${offlineIci?.tfpfApplied ? 'ON' : 'STANDBY'}, LF=${offlineIci?.lfFreqHz?.toFixed(3) ?? 'n/a'}Hz, HF=${offlineIci?.hfFreqHz?.toFixed(3) ?? 'n/a'}Hz)`;
      const csv = buildSessionRecordingCsv({ keys, samples: recs, iciComment });
      triggerDownload(`heart-diagnostics-session-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
    }
    flashExportNote(`${recs.length} samples saved (Auto-ICI)`, 2600);
  };

  const clearRecording = () => {
    recordsRef.current = [];
    setRecordCount(0);
    setRecordedGatedCount(0);
  };

  // Pillar 4: Real-hardware-only persistence for 24-48h training load tag
  const tagExerciseLoad = (intensity: 'MODERATE' | 'HIGH' | 'MAXIMAL' | 'CLEAR') => {
    const nextEx =
      intensity === 'CLEAR'
        ? null
        : {
            timestampMs: Date.now(),
            intensity,
            label:
              intensity === 'MAXIMAL'
                ? 'Maximal / HIIT (24-48h LF lag)'
                : intensity === 'HIGH'
                  ? 'Hard Training (24-48h LF lag)'
                  : 'Moderate Session'
          };
    setExerciseTag(nextEx);
    if (hardwarePersistenceAllowed) {
      const cur = loadContextTags();
      saveContextTags({ ...cur, lastExercise: nextEx });
      setExercisePersisted(true);
    } else {
      setExercisePersisted(false);
    }
  };

  // Pillar 5: Linked unified Breath Pacer actions (never spawns a duplicate internal pacer)
  const linkedPacerRunning = Boolean(isPacerRunning || dockedBreath?.isRunning);
  const handleStartReflexPacer = () => {
    if (onSetPacerRate) {
      onSetPacerRate(6.0, true, 0.5);
    } else if (dockedBreath?.onSetRateBpm) {
      dockedBreath.onSetRateBpm(6.0, true, 0.5);
    } else {
      breathSessionBridge.getSnapshot()?.onSetRateBpm?.(6.0, true, 0.5);
    }
  };
  const handleStopLinkedPacer = () => {
    if (onStopPacer) {
      onStopPacer();
    } else if (dockedBreath?.isRunning && dockedBreath.onToggleRun) {
      dockedBreath.onToggleRun();
    }
  };

  // Raw DSP pipeline readouts
  const dsp = useMemo(() => {
    const now = snap.at;
    const times = updateTimesRef.current;
    const last = times.length ? times[times.length - 1] : 0;
    const perMin = times.filter((t) => now - t <= 60000).length;
    const bins = spectrumSummary.binCount;
    const df = spectrumSummary.dfHz;
    return [
      { label: 'Source', value: sourceDisplayLabel(sourceMode, simPreset, pmdStats?.deviceName) },
      { label: 'ECG stream', value: pmdStats?.ecgActive ? `${fmt(pmdStats.ecgSampleRate, 0)} Hz` : 'off' },
      { label: 'ACC stream', value: pmdStats?.accActive ? `${fmt(pmdStats.accSampleRate, 0)} Hz` : 'off' },
      { label: 'BLE packets', value: pmdStats && !isSimulating ? `${fmt(pmdStats.packetsPerSec, 0)}/s` : '--' },
      { label: 'Battery', value: pmdStats?.batteryLevel != null && !isSimulating ? `${pmdStats.batteryLevel}%` : '--' },
      { label: 'RR buffer', value: `${rrCount} beats` },
      { label: 'Artifact gate', value: `${fmt(sqiEval.artifactPct, 1)}% (${sqiEval.tier})` },
      { label: 'Spectrum', value: bins ? `${bins} bins · df ${df.toFixed(4)} Hz` : 'warming up' },
      { label: 'Metric cadence', value: isOffline ? '--' : `${perMin}/min` },
      { label: 'Freshness', value: last && !isOffline ? `${Math.max(0, Math.round((now - last) / 1000))} s ago` : '--' },
      { label: 'Display', value: isHeld ? 'Held' : `Settled every ${SETTLE_MS / 1000} s` },
      { label: 'Persistence', value: hardwarePersistenceAllowed ? 'Real hardware enabled' : 'Locked (Sim / Standby)' }
    ];
  }, [
    snap.at,
    spectrumSummary.binCount,
    spectrumSummary.dfHz,
    sourceMode,
    simPreset,
    pmdStats,
    isSimulating,
    rrCount,
    sqiEval.artifactPct,
    sqiEval.tier,
    isOffline,
    isHeld,
    hardwarePersistenceAllowed
  ]);

  // Accent & coaching copy across Tri-Lens
  const sqiAccent = isOffline
    ? '#94a3b8'
    : sqiEval.tier === 'REJECTED'
      ? '#f43f5e'
      : sqiEval.tier === 'DEGRADED' || sqiEval.tier === 'STALE'
        ? '#fbbf24'
        : '#34d399';

  const coachingCue = isOffline
    ? plain
      ? 'No sensor connected yet. Put on a chest strap or switch on the simulator to see live readings.'
      : 'NO SIGNAL — Connect a Polar H10 / BLE heart-rate strap or enable the ODE simulator.'
    : sqiEval.sqiGateActive
      ? plain
        ? `${sqiEval.reason}. Sit still and check strap contact while noisy beats settle.`
        : `SQI gate active: ${sqiEval.reason}. Hardware persistence paused and recorded samples marked GATED.`
      : plain
        ? `Your signal is clean (${fmt(sqiEval.sqiPct, 0)}%). ${outOfRangeCount === 0 ? 'Readings with a normal range look typical.' : `${outOfRangeCount} reading${outOfRangeCount === 1 ? ' is' : 's are'} outside the usual range; tap any card to learn why.`}`
        : `Clean telemetry (SQI ${fmt(sqiEval.sqiPct, 0)}%, artifacts ${fmt(sqiEval.artifactPct, 1)}%, ${rrCount} beats). ${outOfRangeCount} referenced metrics sit outside typical resting ranges.`;

  // Theme helper tokens (explicit isDarkMode — zero broken Tailwind dark: mismatches)
  const cardCls = isDarkMode ? 'bg-slate-900/50 border-slate-800/90' : 'bg-white border-slate-200';
  const subCardCls = isDarkMode ? 'bg-slate-950/60 border-slate-800/80' : 'bg-slate-50 border-slate-200';
  const headingCls = isDarkMode ? 'text-slate-100' : 'text-slate-900';
  const mutedCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const subtleCls = isDarkMode ? 'text-slate-500' : 'text-slate-500';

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

  const provPillStyle = (p: DiagnosticsProvenance) => {
    if (p === 'MEASURED') {
      return isDarkMode
        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
        : 'border-emerald-300 bg-emerald-50 text-emerald-800';
    }
    if (p === 'EXPLORATORY') {
      return isDarkMode
        ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
        : 'border-amber-300 bg-amber-50 text-amber-800';
    }
    return isDarkMode
      ? 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300'
      : 'border-cyan-300 bg-cyan-50 text-cyan-800';
  };

  const kpiProvenance = (key: string, base: MetricProvenance): MetricProvenance | undefined =>
    isOffline ? undefined : resolveMetricProvenance({ key, baseProvenance: base, source: sourceMode });

  // Reusable Unified Spectral Stage (ZERO duplication: single switchable 60 fps PSD or MBD+STFT Waterfall)
  const renderSpectralStage = () => (
    <div className={`rounded-xl border p-3 flex flex-col gap-2.5 min-w-0 ${cardCls}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <div className={`text-xs font-semibold leading-snug break-words ${headingCls}`}>
            {spectralView === 'LIVE_PSD'
              ? plain
                ? 'Live Rhythm Wave Spectrum (60 fps)'
                : 'Live Welch Spectral Density Monitor (0-0.45 Hz)'
              : plain
                ? 'Rhythm History Waterfall'
                : 'MBD + 10-Connected CPL / STFT Time-Frequency Waterfall'}
          </div>
          <div className={`text-[10px] font-mono tabular-nums leading-snug break-words ${mutedCls}`}>
            {isOffline
              ? 'Standby — connect hardware or simulator'
              : spectrumSummary.ready
                ? `Peak ${spectrumSummary.peakHz.toFixed(3)} Hz · VLF ${spectrumSummary.vlfPct.toFixed(0)}% · LF ${spectrumSummary.lfPct.toFixed(0)}% · HF ${spectrumSummary.hfPct.toFixed(0)}%`
                : `Acquiring spectral buffer (${rrCount}/30 beats)`}
          </div>
        </div>

        <ActionSegmentedControl<SpectralViewMode>
          ariaLabel="Diagnostics spectral visualization mode"
          value={spectralView}
          onChange={setSpectralView}
          accent="cyan"
          isDarkMode={isDarkMode}
          options={[
            { value: 'LIVE_PSD', label: plain ? 'Live Wave' : 'Live PSD (60 fps)' },
            { value: 'WATERFALL', label: plain ? 'History' : 'T-F Waterfall' }
          ]}
        />
      </div>

      {spectralView === 'LIVE_PSD' ? (
        <div
          className={`relative w-full h-40 rounded-lg overflow-hidden border cursor-crosshair ${
            isDarkMode ? 'bg-[#060a12] border-slate-800' : 'bg-slate-50 border-slate-200'
          }`}
          onPointerMove={handleSpecPointerMove}
          onPointerLeave={() => {
            specHoverFracRef.current = null;
          }}
        >
          <CanvasStage
            mode="continuous"
            maxFps={60}
            onDraw={drawLiveSpectrum}
            isMinimized={isHidden}
            isPowered={props.isPowered}
            ariaLabel="Live 60 fps heart-rate variability power spectrum across VLF, LF, Mayer, and HF bands"
          />
        </div>
      ) : (
        <DiagnosticsSpectrogram
          key={`diag-spec-${spectrogramResetKey}`}
          spectrum={visualizerData}
          mbdCpl={snap.metrics.mbdCpl}
          isDarkMode={isDarkMode}
          isActive={isActiveView}
          isMinimized={isHidden}
          isPowered={props.isPowered}
        />
      )}

      {/* Compact band-share ratio bar */}
      {!isOffline && spectrumSummary.ready && (
        <div className="space-y-1">
          <div className={`flex h-1.5 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
            <div style={{ width: `${spectrumSummary.vlfPct}%` }} className="bg-slate-400" title="VLF 0.003-0.04 Hz" />
            <div style={{ width: `${spectrumSummary.lfPct}%` }} className="bg-amber-400" title="LF 0.04-0.15 Hz" />
            <div style={{ width: `${spectrumSummary.hfPct}%` }} className="bg-cyan-400" title="HF 0.15-0.40 Hz" />
          </div>
          <div className={`flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums ${subtleCls}`}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <span>VLF {spectrumSummary.vlfPct.toFixed(0)}%</span>
              <span className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>LF {spectrumSummary.lfPct.toFixed(0)}%</span>
              <span className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}>HF {spectrumSummary.hfPct.toFixed(0)}%</span>
            </div>
            <span>
              {isSimulating ? 'Simulated Spectrum · MODEL' : 'Hardware RR Spectrum · MEASURED'}
            </span>
          </div>
        </div>
      )}
    </div>
  );

  // Reusable Collapsible Raw DSP Pipeline Card
  const renderRawDspPanel = () => (
    <div className={`rounded-xl border min-w-0 ${cardCls}`}>
      <button
        type="button"
        onClick={() => setDspOpen((o) => !o)}
        aria-expanded={dspOpen}
        className={`w-full flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-[11px] font-bold uppercase tracking-wider ${
          isDarkMode ? 'text-sky-400' : 'text-sky-700'
        }`}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <Cpu size={12} className="shrink-0" />
          <span className="break-words">{plain ? 'How the signal is processed' : 'Raw DSP Pipeline & Hardware Telemetry'}</span>
        </span>
        <span className="flex items-center gap-2 shrink-0 font-mono text-[10px] normal-case font-normal">
          <span className={mutedCls}>{sourceDisplayLabel(sourceMode, simPreset, pmdStats?.deviceName)}</span>
          {dspOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </span>
      </button>
      {dspOpen && (
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-2 px-3.5 pb-3 pt-2 border-t ${
            isDarkMode ? 'border-slate-800/70' : 'border-slate-200/80'
          }`}
        >
          {dsp.map((d) => (
            <div key={d.label} className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
              <span className={`text-[10px] leading-snug break-words ${mutedCls}`}>{d.label}</span>
              <span className={`text-[11px] font-mono tabular-nums leading-snug break-words ${headingCls}`}>
                {d.value}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <ModuleWrapper
      title={
        plain
          ? 'Behind the Scenes'
          : 'Master System Diagnostics & Raw DSP'
      }
      subtitle={
        plain
          ? 'Every number the app works out, signal health, and saving your data'
          : 'Biomarker Matrix · Provenance Audit · 60 fps Spectral Monitor · Auto-ICI Export'
      }
      icon={<Database size={16} />}
      headerContent={
        <HeaderStatusReadout
          label={plain ? 'Signal' : 'SQI'}
          value={isOffline ? 'STANDBY' : fmt(sqiEval.sqiPct, 0)}
          unit={isOffline ? undefined : '%'}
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
      <div className="flex flex-col gap-3.5 relative min-w-0">
        {/* Layer 2 Canonical Top Action Strip: Focus / Lab / Reflex + Hold + Opt-In Audio */}
        <ModuleActionStrip
          left={
            <ActionSegmentedControl<ViewMode>
              ariaLabel="Diagnostics view mode"
              value={viewMode}
              onChange={setViewMode}
              accent="cyan"
              isDarkMode={isDarkMode}
              options={[
                { value: 'FOCUS', label: plain ? 'Overview' : 'Focus' },
                { value: 'LAB', label: plain ? 'All Readings' : 'Lab Inspector' },
                { value: 'REFLEX', label: plain ? 'Reflex Tests' : 'Reflex Battery' }
              ]}
            />
          }
          right={
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <ActionToggleButton
                active={isHeld}
                onClick={() => setIsHeld((h) => !h)}
                icon={isHeld ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                label={isHeld ? 'Held' : 'Hold'}
                accent="amber"
                isDarkMode={isDarkMode}
                title={
                  plain
                    ? isHeld
                      ? 'Start updating again'
                      : 'Hold the numbers still'
                    : isHeld
                      ? 'Resume 3 s settled updates'
                      : `Freeze displayed readouts and spectrum (otherwise settled every ${SETTLE_MS / 1000} s)`
                }
              />
              <ActionToggleButton
                active={chimeOn}
                onClick={() => setChimeOn((prev) => !prev)}
                icon={chimeOn ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                label={chimeOn ? 'Chime On' : 'Chime Off'}
                accent="violet"
                isDarkMode={isDarkMode}
                title="Opt-in soft chime before Speak Summary (starts OFF by default)"
              />
              <ActionToggleButton
                active={isSpeaking}
                onClick={handleSpeakSummary}
                icon={masterMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                label={
                  isSpeaking
                    ? 'Stop Voice'
                    : masterMuted
                      ? 'Muted'
                      : plain
                        ? 'Read to me'
                        : 'Speak Summary'
                }
                accent={masterMuted ? 'amber' : 'cyan'}
                isDarkMode={isDarkMode}
                title={
                  masterMuted
                    ? 'Global audio is muted — unmute app audio to use Speak Summary'
                    : 'Read an eyes-closed voice summary of source, SQI, BPM, RMSSD, and lock'
                }
              />
            </div>
          }
        />

        {/* Source & Provenance Audit Bar (Zero ambiguity between Polar H10 hardware vs ODE Simulator vs Standby) */}
        <div
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${subCardCls}`}
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
            <span
              className={`inline-flex items-center gap-1.5 font-mono font-semibold ${
                sourceMode === 'POLAR_H10_PMD'
                  ? isDarkMode
                    ? 'text-emerald-400'
                    : 'text-emerald-700'
                  : sourceMode === 'BLE_HRM'
                    ? isDarkMode
                      ? 'text-cyan-400'
                      : 'text-cyan-700'
                    : sourceMode === 'SIMULATOR'
                      ? isDarkMode
                        ? 'text-amber-400'
                        : 'text-amber-700'
                      : mutedCls
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  sourceMode === 'POLAR_H10_PMD'
                    ? 'bg-emerald-400'
                    : sourceMode === 'BLE_HRM'
                      ? 'bg-cyan-400'
                      : sourceMode === 'SIMULATOR'
                        ? 'bg-amber-400'
                        : 'bg-slate-400'
                }`}
                aria-hidden="true"
              />
              <span className="break-words">{sourceDisplayLabel(sourceMode, simPreset, pmdStats?.deviceName)}</span>
            </span>

            <span className={`text-[10px] font-mono leading-snug break-words ${mutedCls}`}>
              {sourceMode === 'SIMULATOR'
                ? 'Simulated ODE stream — direct readouts tagged MODEL (never Polar H10 MEASURED); persistence locked.'
                : sourceMode === 'OFFLINE'
                  ? 'No active hardware sensor — connect Polar H10 / BLE HRM or enable Simulator.'
                  : 'Live hardware telemetry — direct ECG/RR/ACC metrics tagged MEASURED; models & frontier tagged explicitly.'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-[10px] shrink-0">
            <span className={mutedCls}>RR {rrCount}</span>
            {isHeld && (
              <span className={isDarkMode ? 'text-amber-400 font-semibold' : 'text-amber-700 font-semibold'}>
                HELD
              </span>
            )}
            {exportFeedback && (
              <span className={isDarkMode ? 'text-emerald-400 font-semibold' : 'text-emerald-700 font-semibold'}>
                {exportFeedback}
              </span>
            )}
          </div>
        </div>

        {/* Audio Mute / Notice Banner (zero UI desync when master mute blocks speech) */}
        {audioNotice && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${
              isDarkMode
                ? 'border-amber-500/40 bg-amber-950/30 text-amber-200'
                : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            <span className="leading-snug break-words">{audioNotice}</span>
            <button
              type="button"
              onClick={() => setAudioNotice(null)}
              className="text-[10px] font-mono underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Pillar 3: SQI / Artifact (>20%) / Stale Stream Gate Banner */}
        {!isOffline && sqiEval.sqiGateActive && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
              sqiEval.tier === 'REJECTED'
                ? isDarkMode
                  ? 'border-rose-500/45 bg-rose-950/30 text-rose-200'
                  : 'border-rose-300 bg-rose-50 text-rose-900'
                : isDarkMode
                  ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <ShieldAlert size={14} className="shrink-0 mt-0.5" />
              <span className="leading-snug break-words">
                {plain
                  ? `Signal check warning: ${sqiEval.reason}. Moisten strap electrodes and stay still briefly; noisy epochs are flagged so baselines stay clean.`
                  : `SQI Gate Active (${sqiEval.tier}): ${sqiEval.reason}. Check strap contact; recorded samples are tagged GATED until valid sinus beats return.`}
              </span>
            </div>
            <span className="font-mono text-[10px] tabular-nums shrink-0">
              SQI {fmt(sqiEval.sqiPct, 0)}% · Artifacts {fmt(sqiEval.artifactPct, 1)}%
            </span>
          </div>
        )}

        {/* Pillar 3: Explicit Warmup Progress Bar (never misleads with 0.0 during buffer fill) */}
        {!isOffline && warmup.stage !== 'READY' && (
          <div className={`rounded-xl border px-3 py-2 flex flex-col gap-1.5 ${subCardCls}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className={`font-medium leading-snug break-words ${headingCls}`}>
                {warmup.stage === 'ACQUIRING_HRV'
                  ? plain
                    ? `Gathering first heartbeats (${rrCount}/10 beats)...`
                    : `Warming up time-domain HRV (${rrCount}/10 beats) · Welch PSD at 30 · DFA-1 at 64`
                  : warmup.stage === 'ACQUIRING_SPECTRAL'
                    ? plain
                      ? `HRV ready — gathering beats for rhythm spectrum (${rrCount}/30 beats)...`
                      : `Time-domain HRV active · warming up Welch PSD (${rrCount}/30 beats) & DFA-1 (${rrCount}/64)`
                    : plain
                      ? `Spectrum ready — finishing complexity calibration (${rrCount}/64 beats)...`
                      : `HRV & Welch PSD active · warming up DFA alpha-1 (${rrCount}/64 beats)`}
              </span>
              <span className={`font-mono tabular-nums text-[10px] shrink-0 ${mutedCls}`}>
                {Math.min(64, rrCount)} / 64 beats ({warmup.overallPct}%)
              </span>
            </div>
            <div className={`h-1.5 w-full rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-800' : 'bg-slate-200'}`}>
              <div
                className="h-full bg-cyan-500 transition-all duration-500"
                style={{ width: `${Math.max(4, warmup.overallPct)}%` }}
              />
            </div>
          </div>
        )}

        {/* ======================== FOCUS VIEW ======================== */}
        {viewMode === 'FOCUS' && (
          <div className="flex flex-col gap-3.5 min-w-0">
            {/* 6 Precision MetricReadout KPIs with explicit MEASURED / MODEL / EXPLORATORY provenance */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              <MetricReadout
                label={plain ? 'Signal Quality' : 'Signal Quality (SQI)'}
                value={isOffline ? '--' : fmt(sqiEval.sqiPct, 0)}
                unit={isOffline ? undefined : '%'}
                provenance={kpiProvenance('sqi', 'MEASURED')}
                sublabel={
                  isOffline
                    ? 'Awaiting live stream'
                    : `${sqiEval.tier} · Artifacts ${fmt(sqiEval.artifactPct, 1)}%`
                }
                tooltip="Live electrode contact & beat plausibility score. Below 55% or >20% artifacts triggers the SQI gate."
                accentColor={sqiAccent}
                isDarkMode={isDarkMode}
                onClick={() => setSelectedMetricId('sqi')}
              />

              <MetricReadout
                label={plain ? 'Heart Rate' : 'Heart Rate & Buffer'}
                value={isOffline || bpm <= 0 ? '--' : Math.round(bpm)}
                unit={isOffline || bpm <= 0 ? undefined : 'bpm'}
                provenance={kpiProvenance('rmssd', 'MEASURED')}
                sublabel={
                  isOffline
                    ? 'No beats buffered'
                    : `${rrCount} RR beats · ${pmdStats?.ecgActive ? `${fmt(pmdStats.ecgSampleRate, 0)} Hz ECG` : isSimulating ? 'ODE clock' : 'BLE RR'}`
                }
                accentColor={isDarkMode ? '#38bdf8' : '#0284c7'}
                isDarkMode={isDarkMode}
                onClick={() => setSelectedMetricId('mean_hr')}
              />

              <MetricReadout
                label={plain ? 'Rest-and-Digest Tone' : 'Vagal Tone (RMSSD)'}
                value={isOffline || !warmup.timeDomainReady ? '--' : fmt(snap.metrics.rmssd, 1)}
                unit={isOffline || !warmup.timeDomainReady ? undefined : 'ms'}
                provenance={kpiProvenance('rmssd', 'MEASURED')}
                sublabel={
                  isOffline
                    ? 'Standby'
                    : !warmup.timeDomainReady
                      ? `Warmup: ${rrCount}/10 beats`
                      : `SDNN ${fmt(snap.metrics.sdnn, 1)} ms · DC ${fmt(snap.metrics.decelerationCapacity, 1)} ms`
                }
                accentColor={isDarkMode ? '#34d399' : '#059669'}
                isDarkMode={isDarkMode}
                onClick={() => setSelectedMetricId('rmssd')}
              />

              <MetricReadout
                label={plain ? '5-Min Cleanliness' : 'Epoch Validity & Artifacts'}
                value={
                  isOffline
                    ? '--'
                    : snap.metrics.sanitizerReport && snap.metrics.sanitizerReport.totalRawBeats > 0
                      ? fmt(snap.metrics.sanitizerReport.validEpochPct, 1)
                      : fmt(Math.max(0, 100 - sqiEval.artifactPct), 1)
                }
                unit={isOffline ? undefined : '%'}
                provenance={kpiProvenance('epoch_validity', 'MEASURED')}
                sublabel={
                  isOffline
                    ? 'Awaiting Kamath sanitizer'
                    : sqiEval.epochRejected
                      ? 'EPOCH REJECTED (<80% valid NN)'
                      : `Kamath ${snap.metrics.sanitizerReport?.typeACount ?? 0}A / ${snap.metrics.sanitizerReport?.typeBCount ?? 0}B repairs`
                }
                accentColor={sqiEval.epochRejected ? '#f43f5e' : isDarkMode ? '#34d399' : '#059669'}
                isDarkMode={isDarkMode}
                onClick={() => setSelectedMetricId('kamath_sanitizer')}
              />

              <MetricReadout
                label={plain ? 'Recovery & Confidence' : 'ANS Readiness · C-GRASP'}
                value={isOffline || !warmup.timeDomainReady ? '--' : fmt(snap.metrics.readinessScore, 0)}
                unit={isOffline || !warmup.timeDomainReady ? undefined : '/100'}
                provenance={kpiProvenance('readiness', 'MODEL')}
                sublabel={
                  isOffline
                    ? 'Standby'
                    : !warmup.timeDomainReady
                      ? `Warmup: ${rrCount}/10 beats`
                      : `${snap.metrics.readinessZone || 'CALIBRATING'} · Reliability ${snap.metrics.dynamicHrvGuardrails?.reliabilityScore ?? '--'}%`
                }
                accentColor={isDarkMode ? '#a78bfa' : '#6d28d9'}
                isDarkMode={isDarkMode}
                onClick={() => setSelectedMetricId('readiness')}
              />

              <MetricReadout
                label={plain ? 'Heart-Breath Sync' : 'Mayer Peak & CPC Lock'}
                value={isOffline || !warmup.spectralReady ? '--' : fmt((snap.metrics.cpcCoherence || 0) * 100, 0)}
                unit={isOffline || !warmup.spectralReady ? undefined : '%'}
                provenance={kpiProvenance('cpc', 'MODEL')}
                sublabel={
                  isOffline
                    ? 'Standby'
                    : !warmup.spectralReady
                      ? `Warmup: ${rrCount}/30 beats`
                      : `Peak ${fmt(snap.metrics.mayerPeak, 3)} Hz · LF/HF ${fmt(snap.metrics.lfHfRatio, 2)}`
                }
                accentColor={isDarkMode ? '#fbbf24' : '#b45309'}
                isDarkMode={isDarkMode}
                onClick={() => setSelectedMetricId('cpc')}
              />
            </div>

            {/* C-GRASP Clinical Guardrail Banner */}
            <CGraspGuardrailBanner metrics={snap.metrics} isDarkMode={isDarkMode} />

            {/* Unified 60 fps Spectral Monitor / Waterfall Stage (Zero Duplication) */}
            {renderSpectralStage()}

            {/* Collapsible Hardware & DSP Pipeline Strip */}
            {renderRawDspPanel()}

            {/* Quiet Focus Action Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <ActionToggleButton
                  active={copiedJson}
                  onClick={handleCopyJson}
                  icon={copiedJson ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  label={copiedJson ? 'Copied' : plain ? 'Copy data' : 'Copy JSON'}
                  accent="emerald"
                  isDarkMode={isDarkMode}
                />
                <ActionToggleButton
                  onClick={handleExportJson}
                  icon={<Download className="w-3.5 h-3.5" />}
                  label={plain ? 'Save JSON' : 'Export JSON'}
                  accent="cyan"
                  isDarkMode={isDarkMode}
                />
                <ActionToggleButton
                  onClick={handleExportCsv}
                  icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
                  label={plain ? 'Save CSV' : 'Export CSV'}
                  accent="emerald"
                  isDarkMode={isDarkMode}
                />
              </div>

              <button
                type="button"
                onClick={() => setViewMode('LAB')}
                className={`text-[11px] font-medium hover:underline ${isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}`}
              >
                {plain
                  ? 'Open All Readings, Recorder & Details ->'
                  : 'Open Lab Inspector (Full Biomarker Matrix, Recorder & Research DSP) ->'}
              </button>
            </div>

            {/* Tri-Lens Scientific Framing */}
            <DualLensPanel
              isDarkMode={isDarkMode}
              laymanTitle="Your heart's full dashboard"
              laymanBody="Every number the app measures about your heart, breathing, and body in one transparent place. Values settle calmly every 3 seconds, badges tell you what is directly measured versus modeled, and noisy epochs are flagged automatically."
              laymanTakeaway="Check Signal Quality first. When it is clean and real hardware is connected, the rest of the readings are trustworthy."
              classicalTitle="Empirical Biomarker Matrix, Provenance & Auto-ICI Pipeline"
              classicalBody="Integrates Kamath Type A/B beat sanitization, Pagani sub-millisecond parabolic R-peak fitting, time-domain HRV (RMSSD, SDNN, PRSA DC/AC), 60 fps Welch spectral density, MBD+CPL ridges, nonlinear complexity (DFA a1/a2, SampEn, DistEn, RQA), and single-lead research electrophysiology with explicit MEASURED / MODEL / EXPLORATORY provenance."
              classicalFormula="SQI Gate: artifact% > 20% or validEpoch < 80% | CV-RMSSD = 100 * RMSSD / Mean_RR | TP = integral PSD(f) df [0.003-0.40 Hz]"
              frontierTitle="Unified Classical + Oschman/Fantappie Telemetry Audit"
              frontierBody="Logs empirical autonomic invariants alongside experimental HVMB Mobius torsion, Fantappie converging-wave syntropy, O-Information/PID network synergy, and Phi-harmonic cascade indices in the same provenance-stamped JSON/CSV archive."
              frontierCitation="Task Force (1996) · Kamath & Fallen (1995) · Dong et al. (2012) · Maestri et al. · Oschman (2015)"
            />
          </div>
        )}

        {/* ======================== LAB INSPECTOR VIEW ======================== */}
        {viewMode === 'LAB' && (
          <div className="flex flex-col gap-3.5 min-w-0">
            <CGraspGuardrailBanner metrics={snap.metrics} isDarkMode={isDarkMode} />

            {/* Unified 60 fps Spectral Monitor / Waterfall Stage */}
            {renderSpectralStage()}

            {/* Session Recorder & Snapshot Export Strip */}
            <div className={`rounded-xl border p-3 flex flex-col gap-2.5 min-w-0 ${cardCls}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <ActionToggleButton
                    active={isRecording}
                    onClick={() => setIsRecording((r) => !r)}
                    icon={isRecording ? <Square className="w-3.5 h-3.5" /> : <Circle className="w-3.5 h-3.5" />}
                    label={isRecording ? 'Stop Recording' : 'Record Session'}
                    accent="rose"
                    isDarkMode={isDarkMode}
                    title="Log every biomarker at a fixed interval with per-sample provenance and SQI validity"
                  />
                  <ActionSegmentedControl
                    options={[
                      { value: 5, label: '5 s' },
                      { value: 15, label: '15 s' },
                      { value: 60, label: '60 s' }
                    ]}
                    value={recordEverySec}
                    onChange={setRecordEverySec}
                    accent="rose"
                    isDarkMode={isDarkMode}
                    ariaLabel="Recording interval"
                  />
                  <span className={`text-[11px] font-mono tabular-nums ${mutedCls}`}>
                    {recordCount} sample{recordCount === 1 ? '' : 's'}
                    {recordedGatedCount > 0 ? ` (${recordedGatedCount} gated)` : ''}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <ActionToggleButton
                    active={copiedJson}
                    onClick={handleCopyJson}
                    icon={copiedJson ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    label={copiedJson ? 'Copied' : 'Copy JSON'}
                    accent="emerald"
                    isDarkMode={isDarkMode}
                  />
                  <ActionToggleButton
                    onClick={handleExportJson}
                    icon={<Download className="w-3.5 h-3.5" />}
                    label="Snapshot JSON"
                    accent="cyan"
                    isDarkMode={isDarkMode}
                  />
                  <ActionToggleButton
                    onClick={handleExportCsv}
                    icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
                    label="Snapshot CSV"
                    accent="emerald"
                    isDarkMode={isDarkMode}
                  />
                  <ActionToggleButton
                    onClick={() => exportRecording('csv')}
                    icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
                    label="Session CSV"
                    accent="emerald"
                    isDarkMode={isDarkMode}
                    disabled={recordCount === 0}
                  />
                  <ActionToggleButton
                    onClick={() => exportRecording('json')}
                    icon={<Download className="w-3.5 h-3.5" />}
                    label="Session JSON"
                    accent="cyan"
                    isDarkMode={isDarkMode}
                    disabled={recordCount === 0}
                  />
                  <ActionToggleButton
                    onClick={clearRecording}
                    icon={<Trash2 className="w-3.5 h-3.5" />}
                    label="Clear"
                    accent="rose"
                    isDarkMode={isDarkMode}
                    disabled={recordCount === 0 || isRecording}
                  />
                </div>
              </div>
            </div>

            {/* Collapsible Raw DSP Pipeline */}
            {renderRawDspPanel()}

            {/* Category Tabs + Search Input (zero truncation, clean wrapping) */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 min-w-0">
              <div
                className={`flex flex-wrap gap-1 p-1 rounded-lg border min-w-0 ${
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
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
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

              <div className="relative w-full sm:w-auto sm:min-w-[200px]">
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
                  placeholder={plain ? 'Search readings...' : 'Filter biomarkers or provenance...'}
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

            {/* Range, Provenance & Source Filters */}
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <ActionSegmentedControl<ProvenanceFilter>
                  ariaLabel="Filter biomarkers by provenance"
                  value={provenanceFilter}
                  onChange={setProvenanceFilter}
                  accent="emerald"
                  isDarkMode={isDarkMode}
                  options={[
                    { value: 'ALL', label: 'All Sources' },
                    { value: 'MEASURED', label: 'Measured' },
                    { value: 'MODEL', label: 'Model' },
                    { value: 'EXPLORATORY', label: 'Exploratory' }
                  ]}
                />
                <ActionToggleButton
                  active={outOfRangeOnly}
                  onClick={() => setOutOfRangeOnly((v) => !v)}
                  icon={<ShieldAlert className="w-3.5 h-3.5" />}
                  label={plain ? `Unusual (${outOfRangeCount})` : `Out of range (${outOfRangeCount})`}
                  accent="amber"
                  isDarkMode={isDarkMode}
                />
                <ActionToggleButton
                  active={showInactive}
                  onClick={() => setShowInactive((v) => !v)}
                  icon={<Radio className="w-3.5 h-3.5" />}
                  label={
                    showInactive
                      ? `Showing no-source (${inactiveCount})`
                      : `Hidden: no source (${inactiveCount})`
                  }
                  accent="cyan"
                  isDarkMode={isDarkMode}
                />
              </div>

              <span className={`text-[11px] font-mono tabular-nums ${mutedCls}`}>
                {totalVisibleMetrics} visible metric{totalVisibleMetrics === 1 ? '' : 's'}
              </span>
            </div>

            {/* Structured Biomarker Sections (Zero Truncation, Zero Overlap) */}
            {filteredSections.length === 0 ? (
              <div className={`text-center py-8 px-4 text-xs rounded-xl border ${subCardCls} ${mutedCls}`}>
                {searchQuery
                  ? `No biomarkers match "${searchQuery}".`
                  : isOffline && !showInactive
                    ? 'NO SIGNAL — Connect a Polar H10 / BLE heart-rate strap or enable the ODE simulator to populate live biomarkers.'
                    : provenanceFilter === 'MEASURED' && isSimulating
                      ? 'ODE Simulator is active: simulated readouts are tagged MODEL (never Polar H10 MEASURED). Switch provenance filter to Model or All Sources.'
                      : outOfRangeOnly
                        ? 'Every referenced metric is inside its typical resting range.'
                        : 'No biomarkers match the current filters.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 min-w-0">
                {filteredSections.map((section) => (
                  <div
                    key={section.id}
                    className={`rounded-xl border p-3.5 flex flex-col gap-1 min-w-0 ${cardCls}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-1 border-b border-current/10 min-w-0">
                      <span
                        className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 leading-snug break-words min-w-0 ${section.accent}`}
                      >
                        {section.category === 'frontier' && <Sparkles size={11} className="shrink-0" />}
                        <span>
                          {plain
                            ? section.plainTitle ?? section.title
                            : section.title}
                        </span>
                      </span>
                      <span className={`text-[10px] font-mono tabular-nums shrink-0 ${subtleCls}`}>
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
                          className={`flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-1.5 px-1.5 rounded-md transition-colors border-b last:border-b-0 min-w-0 ${
                            row.noSource ? 'opacity-50' : ''
                          } ${isDarkMode ? 'border-slate-800/60' : 'border-slate-100'} ${
                            hasGlossary
                              ? isDarkMode
                                ? 'cursor-pointer hover:bg-slate-800/60'
                                : 'cursor-pointer hover:bg-slate-50'
                              : ''
                          }`}
                        >
                          <div className="min-w-[160px] flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={`text-xs font-medium leading-snug break-words ${headingCls}`}>
                                {row.label}
                              </span>
                              {hasGlossary && (
                                <Info
                                  size={11}
                                  className={isDarkMode ? 'text-slate-500 shrink-0' : 'text-slate-400 shrink-0'}
                                />
                              )}
                            </div>
                            <div className={`text-[10px] leading-snug break-words ${mutedCls}`}>{row.desc}</div>
                          </div>

                          <div className="flex flex-wrap items-baseline justify-end gap-x-1.5 gap-y-0.5 font-mono tabular-nums max-w-full min-w-0">
                            <span className={`text-xs font-bold break-words ${toneClass(row.tone)}`}>{row.val}</span>
                            {row.unit && <span className={`text-[10px] ${mutedCls}`}>{row.unit}</span>}

                            {!isOffline && !row.noSource && (
                              <span
                                className={`px-1 py-px rounded text-[9px] uppercase border leading-tight ${provPillStyle(row.provenance)}`}
                                title={
                                  isSimulating && row.provenance === 'MODEL'
                                    ? 'ODE Simulator output — tagged MODEL (not live Polar H10 hardware)'
                                    : `${row.provenance} provenance`
                                }
                              >
                                {row.provenance === 'MEASURED'
                                  ? 'Measured'
                                  : row.provenance === 'EXPLORATORY'
                                    ? 'Exploratory'
                                    : isSimulating
                                      ? 'Sim·Model'
                                      : 'Model'}
                              </span>
                            )}

                            {row.isWarmup ? (
                              <span
                                className={`px-1 py-px rounded text-[9px] uppercase border leading-tight ${
                                  isDarkMode
                                    ? 'border-sky-500/35 text-sky-300'
                                    : 'border-sky-300 text-sky-700'
                                }`}
                              >
                                warmup
                              </span>
                            ) : row.noSource ? (
                              <span className={`text-[9px] uppercase ${subtleCls}`}>
                                {plain ? 'not on' : 'no source'}
                              </span>
                            ) : row.status !== 'none' && row.range ? (
                              <span
                                title={`Typical resting range ${row.range.low}-${row.range.high} (non-diagnostic)`}
                                className={`px-1 py-px rounded text-[9px] uppercase border leading-tight ${
                                  row.status === 'typical'
                                    ? isDarkMode
                                      ? 'border-emerald-500/30 text-emerald-400'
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

            {/* Collapsible Research Neurocardiology & 24-48h Load Workbench */}
            <div className={`rounded-xl border min-w-0 ${cardCls}`}>
              <button
                type="button"
                onClick={() => setResearchOpen((o) => !o)}
                aria-expanded={researchOpen}
                className={`w-full flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-[11px] font-bold uppercase tracking-wider ${
                  isDarkMode ? 'text-cyan-400' : 'text-cyan-700'
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <FlaskConical size={12} className="shrink-0" />
                  <span className="break-words">
                    {plain
                      ? 'Advanced Heart-Rate Adjustments & Research Tools'
                      : '9-Track Neurocardiology Research DSP & Training Load Guard'}
                  </span>
                </span>
                {researchOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>

              {researchOpen && (
                <div
                  className={`p-3.5 pt-2.5 border-t flex flex-col gap-3 min-w-0 ${
                    isDarkMode ? 'border-slate-800/70' : 'border-slate-200/80'
                  }`}
                >
                  {/* 24-48h Exercise Load Context Tagger (Real-hardware-only persistence) */}
                  <div className={`rounded-lg border p-2.5 flex flex-wrap items-center justify-between gap-2 min-w-0 ${subCardCls}`}>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono min-w-0">
                      <span className={mutedCls}>24-48h Training Load:</span>
                      {(['MODERATE', 'HIGH', 'MAXIMAL'] as const).map((lvl) => {
                        const active = exerciseTag?.intensity === lvl;
                        return (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => tagExerciseLoad(lvl)}
                            className={`px-2 py-0.5 rounded border transition-colors ${
                              active
                                ? isDarkMode
                                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                                  : 'border-amber-500 bg-amber-50 text-amber-800'
                                : isDarkMode
                                  ? 'border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                                  : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400 hover:text-slate-900'
                            }`}
                          >
                            {lvl}
                          </button>
                        );
                      })}
                      {exerciseTag && (
                        <button
                          type="button"
                          onClick={() => tagExerciseLoad('CLEAR')}
                          className={`px-2 py-0.5 rounded border transition-colors ${
                            isDarkMode
                              ? 'border-slate-700 text-slate-400 hover:text-rose-400'
                              : 'border-slate-300 text-slate-600 hover:text-rose-600'
                          }`}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <span className={`text-[10px] font-mono ${subtleCls}`}>
                      {hardwarePersistenceAllowed
                        ? 'Persists to local context log (real hardware)'
                        : exercisePersisted
                          ? 'Real-hardware required to persist changes'
                          : 'Session-only preview (Simulator / Standby)'}
                    </span>
                  </div>

                  <HrCorrectionToggleStrip metrics={snap.metrics} />
                  <IciPrecisionStrip metrics={snap.metrics} rrIntervals={rrIntervals} />

                  {/* Explicit isDarkMode PRSA / HDIG / Motion & Recovery Guard Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 font-mono tabular-nums text-xs min-w-0">
                    <div className={`p-3 rounded-lg border space-y-1.5 min-w-0 ${subCardCls}`}>
                      <div className={`text-[10px] uppercase leading-snug break-words ${mutedCls}`}>
                        {plain ? 'Short-Term Brake & Gas (PRSA)' : 'Short-Term PRSA (2-5 min)'}
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
                        <span className={mutedCls}>DC (Alert &lt;= 7 ms)</span>
                        <span
                          className={`font-semibold ${
                            snap.metrics.shortTermPrsa?.dcClinicalAlert
                              ? 'text-rose-500'
                              : isDarkMode
                                ? 'text-emerald-400'
                                : 'text-emerald-700'
                          }`}
                        >
                          {!isOffline && snap.metrics.shortTermPrsa?.ready
                            ? `${snap.metrics.shortTermPrsa.dcMs.toFixed(2)} ms`
                            : '--'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
                        <span className={mutedCls}>AC (Alert &gt;= -7 ms)</span>
                        <span
                          className={`font-semibold ${
                            snap.metrics.shortTermPrsa?.acClinicalAlert
                              ? 'text-amber-500'
                              : isDarkMode
                                ? 'text-cyan-400'
                                : 'text-cyan-700'
                          }`}
                        >
                          {!isOffline && snap.metrics.shortTermPrsa?.ready
                            ? `${snap.metrics.shortTermPrsa.acMs.toFixed(2)} ms`
                            : '--'}
                        </span>
                      </div>
                    </div>

                    <div className={`p-3 rounded-lg border space-y-1.5 min-w-0 ${subCardCls}`}>
                      <div className={`text-[10px] uppercase leading-snug break-words ${mutedCls}`}>
                        {plain ? 'Instant Point-Process Fit' : 'HDIG Point-Process & BAND'}
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
                        <span className={mutedCls}>Inst mu_RR / KS Fit</span>
                        <span className={`font-semibold ${headingCls}`}>
                          {!isOffline && snap.metrics.hdigPointProcess?.ready
                            ? `${snap.metrics.hdigPointProcess.instMeanRrMs.toFixed(0)} ms · ${(snap.metrics.hdigPointProcess.ksGoodnessFit * 100).toFixed(0)}%`
                            : '--'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
                        <span className={mutedCls}>BAND Symp / Vagal</span>
                        <span className={`font-semibold ${isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}`}>
                          {!isOffline && snap.metrics.hdigPointProcess?.ready
                            ? `${snap.metrics.hdigPointProcess.bandSympathetic.toFixed(0)} / ${snap.metrics.hdigPointProcess.bandVagal.toFixed(0)}`
                            : '--'}
                        </span>
                      </div>
                    </div>

                    <div className={`p-3 rounded-lg border space-y-1.5 min-w-0 ${subCardCls}`}>
                      <div className={`text-[10px] uppercase leading-snug break-words ${mutedCls}`}>
                        {plain ? 'Movement & Recovery Check' : 'Motion & Recovery Guard'}
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
                        <span className={mutedCls}>Step-Freq Peak</span>
                        <span
                          className={`font-semibold ${
                            isOffline
                              ? subtleCls
                              : snap.metrics.stepArtifact?.detected
                                ? isDarkMode
                                  ? 'text-amber-400'
                                  : 'text-amber-700'
                                : isDarkMode
                                  ? 'text-emerald-400'
                                  : 'text-emerald-700'
                          }`}
                        >
                          {isOffline
                            ? 'NO SIGNAL'
                            : snap.metrics.stepArtifact?.detected
                              ? `${snap.metrics.stepArtifact.stepFreqHz.toFixed(2)} Hz`
                              : 'CLEAR'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-w-0">
                        <span className={mutedCls}>24-48h LF Lag</span>
                        <span
                          className={`font-semibold ${
                            exerciseTag || snap.metrics.stepArtifact?.postExerciseLagActive
                              ? isDarkMode
                                ? 'text-amber-400'
                                : 'text-amber-700'
                              : subtleCls
                          }`}
                        >
                          {exerciseTag ? `ACTIVE (${exerciseTag.intensity})` : 'NONE'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <MaestriFrontierPanel metrics={snap.metrics} />
                </div>
              )}
            </div>

            {/* Dual-Lens Scientific Framing */}
            <DualLensPanel
              isDarkMode={isDarkMode}
              laymanTitle="Your heart's full dashboard"
              laymanBody="Every number the app measures about your heart, breathing, and body in one place. Values settle calmly every 3 seconds, tags distinguish direct sensor readings from models, and you can record a session to export later."
              laymanTakeaway="Start with signal quality. When SQI is high and real hardware is connected, every reading below is reliable."
              classicalTitle="Empirical Biomarker Matrix & Snapshot Export"
              classicalBody="Time-domain (RMSSD, SDNN, pNN50, DC/AC), frequency-domain (Welch PSD VLF/LF/HF), nonlinear dynamics (DFA a1/a2, Sample Entropy, RQA, MSE, DistEn), and single-lead ECG/SCG research proxies computed live from RR, ECG, and accelerometer buffers. Single-lead consumer chest straps are non-diagnostic."
              classicalFormula="Kamath NN -> Welch PSD (0.003-0.40 Hz) | Dong Offline ICI + TFPF (SNR <= 0 dB) on Export"
              frontierTitle="Unified Classical + Oschman/Fantappie Telemetry"
              frontierBody="Logs empirical autonomic invariants alongside experimental HVMB Mobius torsion, Fantappie converging-wave syntropy, and Phi-harmonic DNA braiding indices in the same timestamped JSON/CSV snapshot for repeatable longitudinal research."
              frontierCitation="Task Force (1996) · Kamath & Fallen (1995) · Dong et al. (2012) · Oschman (2015)"
            />
          </div>
        )}

        {/* ======================== REFLEX BATTERY VIEW ======================== */}
        {viewMode === 'REFLEX' && (
          <div className="flex flex-col gap-3 min-w-0">
            {/* Pillar 5: Single Unified Breath Pacer Linkage (for 6 BPM Deep Breath Test) */}
            <div className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2.5 min-w-0 ${cardCls}`}>
              <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
                <Activity size={14} className={isDarkMode ? 'text-cyan-400 shrink-0 mt-0.5' : 'text-cyan-700 shrink-0 mt-0.5'} />
                <div className="min-w-0">
                  <div className={`text-xs font-semibold leading-snug break-words ${headingCls}`}>
                    {plain ? 'Linked Central Breathing Guide' : 'Unified Breath Pacer Linkage (Deep Breath 6.0 BPM)'}
                  </div>
                  <div className={`text-[11px] leading-snug break-words ${mutedCls}`}>
                    {linkedPacerRunning
                      ? `Central Breath Pacer running${dockedBreath?.rateBpm ? ` at ${dockedBreath.rateBpm.toFixed(1)} breaths/min` : ''}${pacerState?.phase ? ` · ${pacerState.phase}` : ''}.`
                      : 'Drive the shared central Breath Pacer at 6.0 breaths/min (5s inhale / 5s exhale) for Step 1 instead of running a separate timer.'}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {!linkedPacerRunning ? (
                  <ActionToggleButton
                    onClick={handleStartReflexPacer}
                    icon={<Wind className="w-3.5 h-3.5" />}
                    label="Pace 6.0 /min"
                    accent="emerald"
                    isDarkMode={isDarkMode}
                    disabled={!onSetPacerRate && !dockedBreath?.onSetRateBpm}
                    title="Start the shared Breath Pacer at 6.0 breaths/min (50/50 split)"
                  />
                ) : (
                  <ActionToggleButton
                    active
                    onClick={handleStopLinkedPacer}
                    icon={<Square className="w-3.5 h-3.5" />}
                    label="Stop Pacer"
                    accent="amber"
                    isDarkMode={isDarkMode}
                  />
                )}
                {onOpenBreathPacer && (
                  <ActionToggleButton
                    onClick={onOpenBreathPacer}
                    icon={<Wind className="w-3.5 h-3.5" />}
                    label="Breath Studio"
                    accent="cyan"
                    isDarkMode={isDarkMode}
                  />
                )}
              </div>
            </div>

            <div className="min-w-0">
              <ProvocativeReflexBattery metrics={snap.metrics} rrIntervals={rrIntervals} bpm={bpm} />
            </div>
          </div>
        )}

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
                <div className="min-w-0">
                  <div
                    className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${
                      isDarkMode ? 'text-cyan-400' : 'text-cyan-700'
                    }`}
                  >
                    <BookOpen size={12} className="shrink-0" />
                    <span className="break-words">{selectedDef.category}</span>
                  </div>
                  <h4 className="text-base font-bold mt-0.5 leading-snug break-words">{selectedDef.name}</h4>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMetricId(null)}
                  className={`p-1.5 rounded-lg transition-colors shrink-0 ${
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
                    Interpretation &amp; Basis:{' '}
                  </span>
                  <span className={isDarkMode ? 'text-slate-300' : 'text-slate-700'}>{selectedDef.a}</span>
                </div>
                {selectedDef.eq && (
                  <div
                    className={`p-2.5 rounded-lg font-mono text-[11px] border break-words ${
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
      </div>
    </ModuleWrapper>
  );
};
