import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Orbit,
  Layers,
  Sparkles,
  Play,
  Pause,
  Wind,
  Camera,
  Zap,
  GitBranch,
  Volume2,
  VolumeX,
  ShieldAlert,
  Radio,
  Award
} from 'lucide-react';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import { ThreeStage, ThreeSceneHandles } from '../shared/ThreeStage';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout, ScienceLens } from '../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import { HvmbMetrics } from '../../types';
import { glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import { audioArbiter } from '../../services/audioArbiter';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { breathSessionBridge } from '../../services/breathSessionBridge';
import {
  EMPTY_HVMB_RECORDS,
  HVMB_REFERENCE_TWIST_DEG,
  HVMB_SIGNAL_STALE_MS,
  HVMB_WARMUP_BEATS,
  HvmbCoherentLockState,
  HvmbCycleCurves,
  HvmbPersonalRecords,
  HvmbPhaseId,
  HvmbProvenanceMode,
  HvmbSqiGate,
  INITIAL_HVMB_COHERENT_STATE,
  buildHvmbCycleCurves,
  canPersistHvmbData,
  computeHvmbAccStats,
  computeHvmbPhaseBounds,
  evaluateContractionFrontU,
  evaluateHvmbSqiGate,
  evaluateHvmbWarmup,
  evaluateSystolicEnvelope,
  getHvmbCardiacPhaseId,
  getHvmbStageMidpoint,
  mergeHvmbRecords,
  resolveHvmbProvenance,
  sanitizeHvmbRecords,
  stepHvmbCoherentHysteresis
} from '../../services/hvmb_heartDsp';
import { hvmbHeartAudio } from '../../services/hvmb_heartAudio';
import {
  SegmentFocus,
  createBiventricularStructures,
  createContactShadowTexture,
  createDtMriTractographyGeometry,
  createMyocardialFiberTextures,
  createPersistentHvmbGeometry,
  sampleHvmbPoint,
  updateDtMriTractsInPlace,
  updateHvmbGeometryInPlace,
  updatePurkinjeConductionInPlace
} from './hvmb/hvmbAnatomy';

interface HvmbHeartModuleProps {
  id: string;
  index: number;
  hvmb: HvmbMetrics;
  bpm: number;
  lastBeatTime: number;
  coherenceScore: number;
  /** Optional live 200 Hz 3-axis Polar H10 accelerometer buffer for real-time SCG recoil energy & motion gating. */
  accBuffer?: React.MutableRefObject<{ t: number; x: number; y: number; z: number }[]>;
  /** Optional unified SQI, hardware connection, simulation & central Breath Pacer linkage props. */
  epochRejected?: boolean;
  artifactRate?: number;
  isConnected?: boolean;
  isSimulating?: boolean;
  isAccActive?: boolean;
  chestRespBpm?: number;
  isPacerRunning?: boolean;
  onSetPacerRate?: (rateBpm: number, startIfStopped?: boolean, inhaleFrac?: number) => void;
  onStopPacer?: () => void;
  onOpenBreathPacer?: () => void;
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

type CameraPresetId = 'OBLIQUE' | 'SEPTUM' | 'APEX' | 'BASE' | 'DISSECTION';

interface CameraPreset {
  id: CameraPresetId;
  empiricalLabel: string;
  intuitiveLabel: string;
  pos: [number, number, number];
  target: [number, number, number];
}

const CAMERA_PRESETS: CameraPreset[] = [
  {
    id: 'OBLIQUE',
    empiricalLabel: '3/4',
    intuitiveLabel: '3/4 View',
    pos: [0.52, 0.65, 5.1],
    target: [0.05, -0.05, 0]
  },
  {
    id: 'SEPTUM',
    empiricalLabel: 'Septum +/-60°',
    intuitiveLabel: 'Center Cross',
    pos: [-1.15, 0.25, 3.85],
    target: [0.0, -0.15, 0.12]
  },
  {
    id: 'APEX',
    empiricalLabel: 'Apex Vortex',
    intuitiveLabel: 'From Below',
    pos: [0.75, -4.25, 1.45],
    target: [0.15, -0.35, 0]
  },
  {
    id: 'BASE',
    empiricalLabel: 'Outflow Roots',
    intuitiveLabel: 'Top Vessels',
    pos: [-0.25, 4.35, 1.55],
    target: [0.05, 0.20, 0]
  },
  {
    id: 'DISSECTION',
    empiricalLabel: 'Ribbon',
    intuitiveLabel: 'Unrolled',
    pos: [0, 0.35, 6.2],
    target: [0, 0, 0]
  }
];

interface CardiacPhaseInfo {
  id: HvmbPhaseId;
  intuitiveLabel: string;
  empiricalLabel: string;
  intuitiveShort: string;
  empiricalShort: string;
  intuitiveDesc: string;
  empiricalDesc: string;
}

const CARDIAC_PHASES: CardiacPhaseInfo[] = [
  {
    id: 'IVC',
    intuitiveLabel: 'Gather',
    empiricalLabel: 'IVC Narrowing',
    intuitiveShort: 'Gather',
    empiricalShort: 'IVC',
    intuitiveDesc:
      'An electrical spark sweeps down the center wall and the upper muscle ring tightens as pressure builds.',
    empiricalDesc:
      'His-Purkinje QRS excitation sweeps the septum; basal fibers stiffen and narrow the chamber as ventricular pressure rises.'
  },
  {
    id: 'EJECTION',
    intuitiveLabel: 'Spiral Squeeze',
    empiricalLabel: 'Systolic Wringing',
    intuitiveShort: 'Squeeze',
    empiricalShort: 'Eject',
    intuitiveDesc:
      'Inner and outer spiral layers wring like a towel, twisting the heart tip counter-clockwise and launching blood upward.',
    empiricalDesc:
      'Subendocardial (+60°) and subepicardial (-60°) tracts co-contract; the apex twists CCW (viewed from apex) while the base descends.'
  },
  {
    id: 'IVR',
    intuitiveLabel: 'Elastic Untwist',
    empiricalLabel: 'IVR Suction',
    intuitiveShort: 'Untwist',
    empiricalShort: 'IVR',
    intuitiveDesc:
      'The inner spiral lets go while the outer wrap recoils and untwists, opening the chamber to draw fresh blood inside.',
    empiricalDesc:
      'Subendocardial fibers relax while elastic recoil and residual subepicardial tension untwist the apex CW, creating diastolic suction.'
  },
  {
    id: 'FILLING',
    intuitiveLabel: 'Refill',
    empiricalLabel: 'Rapid Filling',
    intuitiveShort: 'Refill',
    empiricalShort: 'Fill',
    intuitiveDesc: 'Fresh blood rushes in with a gentle swirl and smoothly widens both lower chambers.',
    empiricalDesc:
      'Early diastolic inflow forms a low-loss swirling vortex ring refilling both the conical LV and crescentic RV cavities.'
  },
  {
    id: 'DIASTASIS',
    intuitiveLabel: 'Quiet Pause',
    empiricalLabel: 'Diastasis',
    intuitiveShort: 'Pause',
    empiricalShort: 'Rest',
    intuitiveDesc: 'A brief, still resting pause before the next heartbeat spark fires.',
    empiricalDesc:
      'Isoelectric mechanical stillness prior to the next AV-node and His-Purkinje depolarization wave.'
  }
];

interface HvmbLensCopy {
  subtitle: string;
  segAll: string;
  segBasal: string;
  segApical: string;
  segSeptum: string;
  btnFibers: string;
  btnFibersTitle: string;
  btnSpark: string;
  btnSparkTitle: string;
  btnVortex: string;
  btnVortexTitle: string;
  btnScalar: string;
  btnScalarTitle: string;
  btnOutline: string;
  liveBtn: string;
  pausedBtn: string;
  unwrapLabel: string;
  stageHeading: string;
  stageHint: string;
  resumeLive: string;
  legendRb: string;
  legendLb: string;
  legendDs: string;
  legendAs: string;
  legendRv: string;
  twistScaleNote: string;
  stateStandby: string;
  stateWarmup: string;
  stateNoisy: string;
  statePhaseConjugate: string;
  stateCoiledFlow: string;
  stateTurbulent: string;
  qtcFLabel: string;
  qtcFSub: string;
  qtcFTip: string;
  qtcBLabel: string;
  qtcBSubPrefix: string;
  qtcBTip: string;
  qrsLabel: string;
  qrsSub: string;
  qrsTip: string;
  twistLabel: string;
  twistTip: string;
  loopLabel: string;
  loopTip: string;
  scalarLabel: string;
  scalarTip: string;
  sqiMotionNotice: string;
  sqiArtifactNotice: string;
  pacerStartLabel: string;
  pacerRunningPrefix: string;
  timelineTitle: string;
  timelineHint: string;
  audioTitle: string;
  audioValveTitle: string;
  audioValveDesc: string;
  audioVoiceTitle: string;
  audioVoiceDesc: string;
}

const LENS_COPY: Record<'INTUITIVE' | 'CLASSICAL', HvmbLensCopy> = {
  INTUITIVE: {
    subtitle: 'Spiral Heart Muscle · Electrical Spark & Live Wringing',
    segAll: 'Whole heart',
    segBasal: 'Top ring',
    segApical: 'Bottom spiral',
    segSeptum: 'Center cross',
    btnFibers: 'Muscle fibers',
    btnFibersTitle: 'Show the three criss-crossing muscle fiber layers across the heart wall',
    btnSpark: 'Spark tree',
    btnSparkTitle: 'Show the inner electrical wiring firing down the center wall on each beat',
    btnVortex: 'Blood swirl',
    btnVortexTitle: 'Show the swirling blood inside the main pumping chamber',
    btnScalar: 'Field ring (idea)',
    btnScalarTitle: 'Show an optional experimental field-ring visualization',
    btnOutline: 'Outline',
    liveBtn: 'Live',
    pausedBtn: 'Paused',
    unwrapLabel: 'Unroll muscle',
    stageHeading: 'Inspect Stage',
    stageHint: 'Tap a stage or click the beat strip to pause and look closer',
    resumeLive: 'Back to live',
    legendRb: 'Right outer wrap',
    legendLb: 'Middle ring (0°)',
    legendDs: 'Inner down (+60°)',
    legendAs: 'Outer up (-60°)',
    legendRv: 'Right chamber',
    twistScaleNote: 'Estimated counter-clockwise tip twist',
    stateStandby: 'Waiting for Signal',
    stateWarmup: 'Settling Signal',
    stateNoisy: 'Signal Noisy',
    statePhaseConjugate: 'Smooth Spiral Lock',
    stateCoiledFlow: 'Steady Wringing',
    stateTurbulent: 'Choppy Rhythm',
    qtcFLabel: 'Electrical Recharge',
    qtcFSub: 'Rate-adjusted reset',
    qtcFTip: 'How long the heart muscle takes to electrically reset after each beat, adjusted for speed.',
    qtcBLabel: 'Classic Recharge',
    qtcBSubPrefix: 'Unadjusted',
    qtcBTip: 'The same electrical reset time worked out with a second classic formula, beside the raw time.',
    qrsLabel: 'Spark Speed',
    qrsSub: 'Inner spark wave',
    qrsTip: 'How fast the electrical spark sweeps through the inner wiring of the lower chambers.',
    twistLabel: 'Wringing Twist',
    twistTip: 'Estimated counter-clockwise wringing twist at the heart tip. This is a live model driven by your heartbeat and chest motion, not a direct heart scan.',
    loopLabel: 'Ring vs. Spiral',
    loopTip: 'Estimated balance between the upper squeezing ring and the lower wringing spiral.',
    scalarLabel: 'Spiral Harmony',
    scalarTip: 'Experimental score estimating how evenly the opposing spiral layers work together.',
    sqiMotionNotice:
      'Chest movement detected -- sit still briefly so the chest-motion timing settles cleanly. Streaks and personal baselines are paused.',
    sqiArtifactNotice:
      'Signal noise detected -- adjust your chest strap and stay still briefly. Coherent streaks and saved baselines are paused until beats clean up.',
    pacerStartLabel: 'Slow Breath',
    pacerRunningPrefix: 'Breathing Guide',
    timelineTitle: 'One Heartbeat Timeline',
    timelineHint: 'Click or drag strip to inspect any moment',
    audioTitle: 'Optional Heartbeat Valve Sound & Stage Guide',
    audioValveTitle: 'Soft Lub-Dub & Calm Hum',
    audioValveDesc: 'Gentle harmonic tone with soft valve taps timed to your squeeze and release.',
    audioVoiceTitle: 'Spoken Stage Notes',
    audioVoiceDesc: 'Briefly explains each stage out loud when you click one to pause and inspect.'
  },
  CLASSICAL: {
    subtitle: 'Poveda DT-MRI +/-60° Transmural Tractography · Ventricular Electromechanics',
    segAll: 'All 4 Segments',
    segBasal: 'Basal Loop',
    segApical: 'Apical Loop',
    segSeptum: 'Septum +/-60°',
    btnFibers: 'DT-MRI +/-60°',
    btnFibersTitle: 'Toggle Poveda et al. (2013) transmural DT-MRI helical fiber sheets (-60° Epi / 0° Mid / +60° Endo + RV)',
    btnSpark: 'His-Purkinje',
    btnSparkTitle: 'Toggle His-Purkinje ventricular depolarization tree synchronized to ECG QRS duration',
    btnVortex: 'LV Vortex',
    btnVortexTitle: 'Toggle internal left-ventricular swirling blood streamlines',
    btnScalar: 'Scalar Torus',
    btnScalarTitle: 'Toggle optional exploratory counter-wound scalar torus overlay (non-clinical)',
    btnOutline: 'Wireframe',
    liveBtn: 'Live Phase',
    pausedBtn: 'Scrubbing',
    unwrapLabel: 'Unwrap Band',
    stageHeading: 'Cycle Stages',
    stageHint: 'Click a stage or drag the timeline to pause & inspect',
    resumeLive: 'Resume Live',
    legendRb: 'RB / Pulm.',
    legendLb: 'LB / Mid 0°',
    legendDs: 'DS / Endo +60°',
    legendAs: 'AS / Epi -60°',
    legendRv: 'RV Crescent',
    twistScaleNote: 'Poveda DT-MRI +/-60° · 1x Modeled CCW Twist',
    stateStandby: 'Awaiting Signal',
    stateWarmup: 'Calibrating',
    stateNoisy: 'SQI Gated',
    statePhaseConjugate: 'Coherent Mechanics',
    stateCoiledFlow: 'Steady Torsion',
    stateTurbulent: 'Irregular Coupling',
    qtcFLabel: 'QTc (Fridericia)',
    qtcFSub: 'QT / RR^(1/3)',
    qtcFTip: 'Rate-corrected ventricular repolarization interval using Fridericia cube-root scaling.',
    qtcBLabel: 'QTc (Bazett)',
    qtcBSubPrefix: 'Raw QT',
    qtcBTip: 'Classic Bazett square-root rate-corrected QT interval alongside raw QT duration.',
    qrsLabel: 'QRS Width',
    qrsSub: 'His-Purkinje depol.',
    qrsTip: 'Ventricular depolarization duration driving the His-Purkinje septal-to-apical conduction flash.',
    twistLabel: 'Apical Twist',
    twistTip: 'Forward biomechanical LV torsion model (apex CCW minus base CW) scaled by SCG recoil when live. Direct twist measurement requires cardiac MRI or speckle-tracking echocardiography.',
    loopLabel: 'Basal / Apical',
    loopTip: 'Modeled mechanical balance between basal narrowing collar and apical spiral based on PEP/LVET efficiency and HRV coherence.',
    scalarLabel: 'Symmetry Index',
    scalarTip: 'Exploratory helical-current symmetry score (no clinical reference standard; toggle Scalar Torus to view).',
    sqiMotionNotice:
      'Gross thoracic motion (>0.45 G dynamic RMS) -- SCG recoil modulation, coherent streaks & baseline persistence paused.',
    sqiArtifactNotice:
      'Signal quality gate active (>20% beat artifacts or epoch rejection) -- coherent streaks & hardware baseline persistence paused.',
    pacerStartLabel: 'Pace 6.0/m',
    pacerRunningPrefix: 'Pacer',
    timelineTitle: 'Cardiac Electromechanical Cycle',
    timelineHint: 'Click/drag to scrub phase (ms)',
    audioTitle: 'Opt-In Electromechanical Audio (AudioArbiter Synced)',
    audioValveTitle: 'S1/S2 Valve Cadence & Harmonic Fifth',
    audioValveDesc: 'Beat-locked S1 (PEP) & S2 (PEP + LVET) valve taps over a low-passed 128/192 Hz bed.',
    audioVoiceTitle: 'Spoken Stage Walkthrough',
    audioVoiceDesc: 'Reads the physiological phase mechanism when you select a stage in scrub mode.'
  }
};

interface HvmbAudioPrefs {
  valveAudio: boolean;
  spokenStages: boolean;
}

const DEFAULT_AUDIO_PREFS: HvmbAudioPrefs = {
  valveAudio: false,
  spokenStages: false
};

const RECORDS_STORAGE_KEY = 'heart.hvmb_heart.records.v1';

const loadHvmbRecords = (): HvmbPersonalRecords => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...EMPTY_HVMB_RECORDS };
  }
  try {
    const raw = window.localStorage.getItem(RECORDS_STORAGE_KEY);
    if (!raw) return { ...EMPTY_HVMB_RECORDS };
    return sanitizeHvmbRecords(JSON.parse(raw));
  } catch {
    return { ...EMPTY_HVMB_RECORDS };
  }
};

const saveHvmbRecords = (records: HvmbPersonalRecords): void => {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Storage unavailable
  }
};

const fmtDuration = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// Reusable scratch vectors (ZERO per-frame heap allocations)
const _camGoalPos = new THREE.Vector3();
const _camGoalTarget = new THREE.Vector3();
const _beaconPt = new THREE.Vector3();

// True anatomical cardiac axis tilt in the human thorax (apex inferior, anterior, left)
const THORACIC_TILT_X = 0.22;
const THORACIC_TILT_Y = 0.14;
const THORACIC_TILT_Z = -0.32;

export const HvmbHeartModule: React.FC<HvmbHeartModuleProps> = ({
  id,
  index,
  hvmb,
  bpm,
  lastBeatTime,
  coherenceScore,
  accBuffer,
  epochRejected = false,
  artifactRate = 0,
  isConnected = false,
  isSimulating = false,
  isAccActive,
  chestRespBpm,
  isPacerRunning = false,
  onSetPacerRate,
  onStopPacer,
  onOpenBreathPacer,
  isMinimized,
  isPowered,
  onToggleMinimize,
  onTogglePower,
  onOpenInfo,
  onDragStart,
  onDragOver,
  onDrop,
  isDragOver,
  mode,
  theme,
  isDarkMode = true
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const { focusedModuleId } = useContext(ModuleFocusContext);
  const isHidden = isMinimized && focusedModuleId !== id;

  const isIntuitive = globalLens === 'INTUITIVE';
  const copy = isIntuitive ? LENS_COPY.INTUITIVE : LENS_COPY.CLASSICAL;

  // Anatomical view controls
  const [explodeRatio, setExplodeRatio] = useState(0);
  const [segmentFocus, setSegmentFocus] = useState<SegmentFocus>('ALL');
  const [showDtMri, setShowDtMri] = useState(true);
  const [showPurkinje, setShowPurkinje] = useState(true);
  const [showBloodVortex, setShowBloodVortex] = useState(true);
  const [showScalarField, setShowScalarField] = useState(false);
  const [wireframeMode, setWireframeMode] = useState(false);
  const [animateBeat, setAnimateBeat] = useState(true);
  const [scrubPhase, setScrubPhase] = useState(0.24);
  const [activePreset, setActivePreset] = useState<CameraPresetId>('OBLIQUE');

  // Opt-in audio & unified breath pacer linkage (strictly silent on mount)
  const [audioPrefs, setAudioPrefs] = useState<HvmbAudioPrefs>(DEFAULT_AUDIO_PREFS);
  const [showAudioDrawer, setShowAudioDrawer] = useState(false);
  const [masterMuted, setMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [bridgeSnap, setBridgeSnap] = useState(() => breathSessionBridge.getSnapshot());

  // Warmup, freshness, SQI, coherent lock streak & real-hardware-only records
  const [records, setRecords] = useState<HvmbPersonalRecords>(() => loadHvmbRecords());
  const [liveStatus, setLiveStatus] = useState<{
    hasFreshSignal: boolean;
    cleanBeatCount: number;
    excessiveMotion: boolean;
    hasAccStream: boolean;
    coherentLocked: boolean;
    currentStreakSec: number;
    longestSessionStreakSec: number;
  }>({
    hasFreshSignal: false,
    cleanBeatCount: 0,
    excessiveMotion: false,
    hasAccStream: false,
    coherentLocked: false,
    currentStreakSec: 0,
    longestSessionStreakSec: 0
  });

  const cameraTransitionRef = useRef<{
    active: boolean;
    pos: [number, number, number];
    target: [number, number, number];
  }>({ active: false, pos: [0.52, 0.65, 5.1], target: [0.05, -0.05, 0] });

  const livePhaseRef = useRef(0.24);
  const timelinePlayheadRef = useRef(0.24);
  const timelineDraggingRef = useRef(false);
  const accBufRef = useRef(accBuffer);
  accBufRef.current = accBuffer;
  const audioNoticeTimerRef = useRef<number | null>(null);

  // Freshness, beat-count warmup, hysteresis & persistence refs
  const lastSeenBeatTsRef = useRef<number>(0);
  const lastFreshWallMsRef = useRef<number>(0);
  const cleanBeatCountRef = useRef<number>(0);
  const coherentLockRef = useRef<HvmbCoherentLockState>({ ...INITIAL_HVMB_COHERENT_STATE });
  const streakRef = useRef<{ current: number; longest: number; persistTicks: number }>({
    current: 0,
    longest: 0,
    persistTicks: 0
  });
  const recordsRef = useRef<HvmbPersonalRecords>(records);
  recordsRef.current = records;

  const isHiddenRef = useRef(isHidden);
  isHiddenRef.current = isHidden;
  const isPoweredRef = useRef(isPowered);
  isPoweredRef.current = isPowered;
  const isConnectedRef = useRef(isConnected);
  isConnectedRef.current = isConnected;
  const isSimulatingRef = useRef(isSimulating);
  isSimulatingRef.current = isSimulating;
  const epochRejectedRef = useRef(epochRejected);
  epochRejectedRef.current = epochRejected;
  const artifactRateRef = useRef(artifactRate);
  artifactRateRef.current = Number.isFinite(artifactRate) ? artifactRate : 0;
  const audioPrefsRef = useRef(audioPrefs);
  audioPrefsRef.current = audioPrefs;
  const animateBeatRef = useRef(animateBeat);
  animateBeatRef.current = animateBeat;
  const hvmbRef = useRef(hvmb);
  hvmbRef.current = hvmb;
  const bpmRef = useRef(bpm);
  bpmRef.current = bpm;
  const coherenceRef = useRef(coherenceScore);
  coherenceRef.current = coherenceScore;

  // Precomputed phase bounds & 2D cycle spline curves (cached outside 60 fps draw loops)
  const phaseBounds = useMemo(() => computeHvmbPhaseBounds(hvmb, bpm), [hvmb, bpm]);
  const cycleCurves: HvmbCycleCurves = useMemo(() => buildHvmbCycleCurves(phaseBounds), [phaseBounds]);

  // Derived SQI, Warmup & Provenance
  const sqiGate: HvmbSqiGate = useMemo(
    () =>
      evaluateHvmbSqiGate({
        epochRejected,
        artifactRate,
        excessiveMotion: liveStatus.excessiveMotion
      }),
    [epochRejected, artifactRate, liveStatus.excessiveMotion]
  );

  const warmup = useMemo(
    () =>
      evaluateHvmbWarmup({
        hasFreshSignal: liveStatus.hasFreshSignal,
        bpm,
        cleanBeatCount: liveStatus.cleanBeatCount,
        mobiusState: hvmb.mobiusState,
        minBeats: HVMB_WARMUP_BEATS
      }),
    [liveStatus.hasFreshSignal, bpm, liveStatus.cleanBeatCount, hvmb.mobiusState]
  );

  const provenance = useMemo(
    () =>
      resolveHvmbProvenance({
        isConnected,
        isSimulating,
        hasFreshSignal: warmup.hasActiveSignal,
        qtcFridericia: hvmb.qtcFridericia,
        qrsDuration: hvmb.qrsDuration,
        mechanicalSource: hvmb.mechanicalSource,
        isAccActive: isAccActive ?? liveStatus.hasAccStream
      }),
    [
      isConnected,
      isSimulating,
      warmup.hasActiveSignal,
      hvmb.qtcFridericia,
      hvmb.qrsDuration,
      hvmb.mechanicalSource,
      isAccActive,
      liveStatus.hasAccStream
    ]
  );

  const liveRef = useRef({
    hvmb,
    bpm,
    lastBeatTime,
    coherenceScore,
    phaseBounds,
    cycleCurves,
    explodeRatio,
    segmentFocus,
    showDtMri,
    showPurkinje,
    showBloodVortex,
    showScalarField,
    wireframeMode,
    animateBeat,
    scrubPhase,
    hasActiveSignal: warmup.hasActiveSignal,
    isWarmedUp: warmup.isWarmedUp,
    sqiGated: sqiGate.gated,
    isDarkMode,
    globalLens
  });
  liveRef.current = {
    hvmb,
    bpm,
    lastBeatTime,
    coherenceScore,
    phaseBounds,
    cycleCurves,
    explodeRatio,
    segmentFocus,
    showDtMri,
    showPurkinje,
    showBloodVortex,
    showScalarField,
    wireframeMode,
    animateBeat,
    scrubPhase,
    hasActiveSignal: warmup.hasActiveSignal,
    isWarmedUp: warmup.isWarmedUp,
    sqiGated: sqiGate.gated,
    isDarkMode,
    globalLens
  };

  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (audioNoticeTimerRef.current !== null) window.clearTimeout(audioNoticeTimerRef.current);
    audioNoticeTimerRef.current = window.setTimeout(() => {
      audioNoticeTimerRef.current = null;
      setAudioNotice(null);
    }, 4500);
  }, []);

  // Subscribe to master mute, native HVMB audio engine & unified Breath Pacer bridge
  useEffect(() => {
    const unsubMute = audioArbiter.subscribeMute(muted => {
      setMasterMuted(muted);
      if (muted) {
        setAudioPrefs(prev => {
          if (!prev.valveAudio) return prev;
          const next = { ...prev, valveAudio: false };
          audioPrefsRef.current = next;
          return next;
        });
      }
    });
    const unsubAudio = hvmbHeartAudio.subscribe(st => {
      setAudioPrefs(prev => {
        if (prev.valveAudio === st.active) return prev;
        const next = { ...prev, valveAudio: st.active };
        audioPrefsRef.current = next;
        return next;
      });
    });
    const unsubBridge = breathSessionBridge.subscribe(setBridgeSnap);
    return () => {
      unsubMute();
      unsubAudio();
      unsubBridge();
      if (audioNoticeTimerRef.current !== null) window.clearTimeout(audioNoticeTimerRef.current);
    };
  }, []);

  // Pause audio & speech cleanly when hidden, minimized, powered off, or unmounted
  useEffect(() => {
    if (isHidden || !isPowered) {
      hvmbHeartAudio.stop();
      sensoryCueEngine.cancelSpeech();
    }
    return () => {
      hvmbHeartAudio.stop();
      sensoryCueEngine.cancelSpeech();
    };
  }, [isHidden, isPowered]);

  // Reset freshness anchor cleanly when returning from hidden/standby
  useEffect(() => {
    if (!isHidden && isPowered && bpmRef.current > 30 && lastSeenBeatTsRef.current > 0) {
      lastFreshWallMsRef.current = performance.now();
    }
  }, [isHidden, isPowered]);

  // Track incoming R-peak beats, empty/reset states, and beat-locked S1/S2 audio triggers
  useEffect(() => {
    const validBpm = Number.isFinite(bpm) && bpm > 30 && bpm < 220;
    const accLen = accBufRef.current?.current?.length ?? 0;

    if (!validBpm || lastBeatTime <= 0) {
      lastSeenBeatTsRef.current = 0;
      lastFreshWallMsRef.current = 0;
      cleanBeatCountRef.current = 0;
      coherentLockRef.current = { ...INITIAL_HVMB_COHERENT_STATE };
      streakRef.current = { current: 0, longest: 0, persistTicks: 0 };
      livePhaseRef.current = 0.88;
      timelinePlayheadRef.current = 0.88;
      const accStats = computeHvmbAccStats(accBufRef.current?.current);
      setLiveStatus({
        hasFreshSignal: false,
        cleanBeatCount: 0,
        excessiveMotion: accStats.excessiveMotion,
        hasAccStream: accLen > 0 && accStats.hasAccStream,
        coherentLocked: false,
        currentStreakSec: 0,
        longestSessionStreakSec: 0
      });
      return;
    }

    if (lastBeatTime !== lastSeenBeatTsRef.current) {
      lastSeenBeatTsRef.current = lastBeatTime;
      lastFreshWallMsRef.current = performance.now();

      const accStats = computeHvmbAccStats(accBufRef.current?.current);
      const beatSqi = evaluateHvmbSqiGate({
        epochRejected: epochRejectedRef.current,
        artifactRate: artifactRateRef.current,
        excessiveMotion: accStats.excessiveMotion
      });

      if (!beatSqi.gated) {
        cleanBeatCountRef.current = Math.min(999, cleanBeatCountRef.current + 1);
      }

      // Trigger beat-locked S1 (PEP) -> S2 (PEP + LVET) valve cadence when native audio is opted in
      if (
        !isHiddenRef.current &&
        isPoweredRef.current &&
        animateBeatRef.current &&
        audioPrefsRef.current.valveAudio &&
        !beatSqi.gated
      ) {
        hvmbHeartAudio.triggerBeat(
          hvmbRef.current.pepMs ?? 92,
          hvmbRef.current.lvetMs ?? 285,
          coherenceRef.current
        );
      }

      setLiveStatus(prev =>
        prev.hasFreshSignal &&
        prev.cleanBeatCount === cleanBeatCountRef.current &&
        prev.excessiveMotion === accStats.excessiveMotion &&
        prev.hasAccStream === accStats.hasAccStream
          ? prev
          : {
              ...prev,
              hasFreshSignal: true,
              cleanBeatCount: cleanBeatCountRef.current,
              excessiveMotion: accStats.excessiveMotion,
              hasAccStream: accStats.hasAccStream
            }
      );
    }
  }, [lastBeatTime, bpm, isConnected, isSimulating]);

  // 1 Hz lifecycle-guarded freshness, ACC motion gate, coherent hysteresis & real-hardware-only persistence tick
  useEffect(() => {
    if (isHidden || !isPowered) return;

    const tick = () => {
      const now = performance.now();
      const acc = accBufRef.current?.current;
      const accStats = computeHvmbAccStats(acc);
      const curBpm = bpmRef.current;
      const validBpm = Number.isFinite(curBpm) && curBpm > 30 && curBpm < 220;

      const isStale =
        lastFreshWallMsRef.current === 0 || now - lastFreshWallMsRef.current > HVMB_SIGNAL_STALE_MS;
      const hasFreshSignal = validBpm && !isStale;

      if (!hasFreshSignal && (!acc || acc.length === 0)) {
        cleanBeatCountRef.current = 0;
      }

      const tickSqi = evaluateHvmbSqiGate({
        epochRejected: epochRejectedRef.current,
        artifactRate: artifactRateRef.current,
        excessiveMotion: accStats.excessiveMotion
      });

      const tickWarmup = evaluateHvmbWarmup({
        hasFreshSignal,
        bpm: curBpm,
        cleanBeatCount: cleanBeatCountRef.current,
        mobiusState: hvmbRef.current.mobiusState,
        minBeats: HVMB_WARMUP_BEATS
      });

      const nextLock = stepHvmbCoherentHysteresis(coherentLockRef.current, {
        hasFreshData: hasFreshSignal,
        isWarmedUp: tickWarmup.isWarmedUp,
        sqiGated: tickSqi.gated,
        mobiusState: hvmbRef.current.mobiusState,
        scalarCancellationIndex: hvmbRef.current.scalarCancellationIndex
      });
      coherentLockRef.current = nextLock;

      const allowPersist = canPersistHvmbData({
        isConnected: isConnectedRef.current,
        isSimulating: isSimulatingRef.current,
        hasFreshData: hasFreshSignal,
        isWarmedUp: tickWarmup.isWarmedUp,
        sqiGated: tickSqi.gated
      });

      if (nextLock.locked && !tickSqi.gated && hasFreshSignal && tickWarmup.isWarmedUp) {
        streakRef.current.current += 1;
        streakRef.current.longest = Math.max(streakRef.current.longest, streakRef.current.current);
        streakRef.current.persistTicks += 1;
      } else {
        streakRef.current.current = 0;
      }

      if (allowPersist) {
        const curHvmb = hvmbRef.current;
        const measuredQtcF = curHvmb.qtcFridericia > 0 ? curHvmb.qtcFridericia : undefined;
        const measuredPep =
          curHvmb.mechanicalSource === 'SCG_LIVE' && curHvmb.pepMs ? curHvmb.pepMs : undefined;
        const merged = mergeHvmbRecords(recordsRef.current, {
          currentStreakSec: streakRef.current.current,
          coherentTickIncrement: nextLock.locked ? 1 : 0,
          measuredQtcFMs: measuredQtcF,
          measuredPepMs: measuredPep,
          allowPersist: true
        });
        if (merged.changed) {
          recordsRef.current = merged.records;
          if (merged.newBestStreak || streakRef.current.persistTicks % 5 === 0) {
            saveHvmbRecords(merged.records);
            setRecords(merged.records);
          }
        }
      }

      if (audioPrefsRef.current.valveAudio && hasFreshSignal) {
        hvmbHeartAudio.updateCoherence(coherenceRef.current);
      }

      setLiveStatus({
        hasFreshSignal,
        cleanBeatCount: cleanBeatCountRef.current,
        excessiveMotion: accStats.excessiveMotion,
        hasAccStream: accStats.hasAccStream,
        coherentLocked: nextLock.locked,
        currentStreakSec: streakRef.current.current,
        longestSessionStreakSec: streakRef.current.longest
      });
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [isHidden, isPowered]);

  // Audio preference toggles
  const updateAudioPrefs = useCallback(
    (patch: Partial<HvmbAudioPrefs>) => {
      if (patch.valveAudio === true) {
        if (audioArbiter.isMuted()) {
          flashAudioNotice('Master audio is muted -- unmute global app audio to enable valve sound.');
          return;
        }
        const started = hvmbHeartAudio.start({
          valveCadenceEnabled: true,
          coherencePct: coherenceRef.current
        });
        if (!started) {
          flashAudioNotice('Audio unavailable while muted or blocked by browser autoplay.');
          return;
        }
      } else if (patch.valveAudio === false) {
        hvmbHeartAudio.stop();
      }

      if (patch.spokenStages === false) {
        sensoryCueEngine.cancelSpeech();
      }

      setAudioPrefs(prev => {
        const next = { ...prev, ...patch };
        audioPrefsRef.current = next;
        return next;
      });
    },
    [flashAudioNotice]
  );

  const handleToggleValveAudio = useCallback(() => {
    updateAudioPrefs({ valveAudio: !audioPrefsRef.current.valveAudio });
  }, [updateAudioPrefs]);

  const silenceAllAudio = useCallback(() => {
    hvmbHeartAudio.stop();
    sensoryCueEngine.cancelSpeech();
    setAudioPrefs(DEFAULT_AUDIO_PREFS);
    audioPrefsRef.current = DEFAULT_AUDIO_PREFS;
  }, []);

  // Derived phase & state metadata across all 3 lenses
  const scrubbedPhaseId = useMemo(
    () => getHvmbCardiacPhaseId(scrubPhase, phaseBounds),
    [scrubPhase, phaseBounds]
  );
  const scrubbedPhaseInfo = useMemo(
    () => CARDIAC_PHASES.find(p => p.id === scrubbedPhaseId) ?? CARDIAC_PHASES[0],
    [scrubbedPhaseId]
  );

  const stateMeta = useMemo(() => {
    if (!warmup.hasActiveSignal) {
      return { color: '#94a3b8', label: copy.stateStandby };
    }
    if (sqiGate.gated) {
      return { color: '#f43f5e', label: copy.stateNoisy };
    }
    if (!warmup.isWarmedUp) {
      return { color: '#38bdf8', label: copy.stateWarmup };
    }
    switch (hvmb.mobiusState) {
      case 'PHASE_CONJUGATE':
        return { color: '#22d3ee', label: copy.statePhaseConjugate };
      case 'COILED_FLOW':
        return { color: '#f59e0b', label: copy.stateCoiledFlow };
      case 'TURBULENT_VORTEX':
        return { color: '#fb7185', label: copy.stateTurbulent };
      default:
        return { color: '#94a3b8', label: copy.stateWarmup };
    }
  }, [warmup.hasActiveSignal, warmup.isWarmedUp, sqiGate.gated, hvmb.mobiusState, copy]);

  const provenanceLabel = useMemo(() => {
    const map: Record<HvmbProvenanceMode, { intuitive: string; empirical: string }> = {
      POLAR_ECG_SCG: {
        intuitive: 'Chest strap heart + motion live (twist modeled)',
        empirical: 'Polar H10 ECG + SCG PEP (Measured) · Twist Model'
      },
      POLAR_ECG_ONLY: {
        intuitive: 'Chest strap heartbeat live (motion modeled)',
        empirical: 'Polar H10 ECG (Measured) · Mechanical Model'
      },
      POLAR_HRM_ONLY: {
        intuitive: 'Heart rate strap live (timing modeled)',
        empirical: 'BLE HRM Rate (Measured) · Cycle Timing Model'
      },
      SIMULATOR: {
        intuitive: 'Demo simulator (all values modeled · unsaved)',
        empirical: 'Simulator Demo (All Model · Unsaved)'
      },
      MODEL_STREAM: {
        intuitive: 'Live model feed (unsaved)',
        empirical: 'Live Timing Stream (Model · Unsaved)'
      },
      STANDBY: {
        intuitive: 'No live strap yet -- click any stage to explore',
        empirical: 'Standby · Resting Anatomy (Click any stage to scrub)'
      }
    };
    const entry = map[provenance.mode];
    return isIntuitive ? entry.intuitive : entry.empirical;
  }, [provenance.mode, isIntuitive]);

  const handleSelectCameraPreset = (preset: CameraPreset) => {
    setActivePreset(preset.id);
    cameraTransitionRef.current = {
      active: true,
      pos: preset.pos,
      target: preset.target
    };
    if (preset.id === 'DISSECTION' && explodeRatio < 0.85) {
      setExplodeRatio(1);
    } else if (preset.id !== 'DISSECTION' && explodeRatio > 0.85) {
      setExplodeRatio(0);
    }
    if (preset.id === 'SEPTUM') {
      setSegmentFocus('SEPTUM');
    } else if (segmentFocus === 'SEPTUM') {
      setSegmentFocus('ALL');
    }
  };

  const handleTogglePlay = () => {
    if (animateBeat) {
      const snap = warmup.hasActiveSignal ? livePhaseRef.current : getHvmbStageMidpoint('EJECTION', phaseBounds);
      setScrubPhase(snap);
      setAnimateBeat(false);
    } else {
      setAnimateBeat(true);
    }
  };

  const handleSelectStage = (stage: CardiacPhaseInfo) => {
    const mid = getHvmbStageMidpoint(stage.id, phaseBounds);
    setScrubPhase(mid);
    setAnimateBeat(false);
    if (audioPrefsRef.current.spokenStages && !audioArbiter.isMuted() && !isHiddenRef.current && isPoweredRef.current) {
      const desc = isIntuitive ? stage.intuitiveDesc : stage.empiricalDesc;
      sensoryCueEngine.speak(desc, { interrupt: true, force: true });
    }
  };

  // Single unified Breath Pacer linkage (never spawns an internal pacer)
  const linkedPacerRunning = Boolean(bridgeSnap?.isRunning || isPacerRunning);
  const linkedPacerRate = bridgeSnap?.rateBpm;
  const canLinkPacer = Boolean(onSetPacerRate || onOpenBreathPacer || onStopPacer || bridgeSnap?.onSetRateBpm);

  const handleBreathPacerAction = () => {
    if (linkedPacerRunning) {
      if (onOpenBreathPacer) onOpenBreathPacer();
      else if (onStopPacer) onStopPacer();
      else bridgeSnap?.onToggleRun?.();
      return;
    }
    if (onSetPacerRate) {
      onSetPacerRate(6.0, true, 0.42);
    } else if (bridgeSnap?.onSetRateBpm) {
      bridgeSnap.onSetRateBpm(6.0, true, 0.42);
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  };

  // 3D Three.js Scene Initializer (lifecycle paused automatically via ThreeStage isMinimized={isHidden})
  const handleInitScene = useCallback((handles: ThreeSceneHandles) => {
    const { scene, camera, controls, renderer, isSoftwareGl } = handles;
    const root = new THREE.Group();
    scene.add(root);

    // Heart rig carries the true thoracic oblique anatomical tilt (levels smoothly when unwrapped)
    const heartRig = new THREE.Group();
    heartRig.rotation.set(THORACIC_TILT_X, THORACIC_TILT_Y, THORACIC_TILT_Z);
    root.add(heartRig);

    const onControlStart = () => {
      cameraTransitionRef.current.active = false;
    };
    controls.addEventListener('start', onControlStart);

    // 1. Procedural Striated Myocardial Fiber Textures
    const { albedoMap, bumpMap } = createMyocardialFiberTextures(
      renderer.capabilities.getMaxAnisotropy()
    );
    const shadowTex = createContactShadowTexture();

    // 2. Persistent Volumetric Torrent-Guasp HVMB Band
    const ribbonGeo = createPersistentHvmbGeometry();
    const ribbonMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      map: albedoMap,
      bumpMap,
      bumpScale: 0.028,
      roughness: 0.36,
      metalness: 0.14,
      clearcoat: 0.54,
      clearcoatRoughness: 0.26,
      sheen: 0.32,
      sheenRoughness: 0.58,
      sheenColor: new THREE.Color(0x94a3b8),
      emissive: new THREE.Color(0x0b1628),
      emissiveIntensity: 0.24
    });
    const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
    ribbonMesh.castShadow = !isSoftwareGl;
    ribbonMesh.receiveShadow = !isSoftwareGl;
    heartRig.add(ribbonMesh);

    const initPb = computeHvmbPhaseBounds(liveRef.current.hvmb, liveRef.current.bpm);
    updateHvmbGeometryInPlace(ribbonGeo, 0, 0, 0, 0.88, initPb, 'ALL');

    // 3. Poveda et al. (2013) DT-MRI Transmural Helical Fiber Tractography (-60° / 0° / +60° + RV)
    const dtMriTracts = createDtMriTractographyGeometry();
    const dtMriMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.54,
      depthWrite: false
    });
    const dtMriLines = new THREE.LineSegments(dtMriTracts.geometry, dtMriMat);
    dtMriLines.renderOrder = 3;
    heartRig.add(dtMriLines);

    // 4. Composite Biventricular Anatomy (LV Cavity, RV Crescent, Outflow Roots, Septum, His-Purkinje)
    const biventricular = createBiventricularStructures(isSoftwareGl);
    heartRig.add(biventricular.anatomyGroup);

    // 5. Internal LV Helical Blood Vortex
    const vortexGroup = new THREE.Group();
    vortexGroup.position.set(0.22, 0.0, 0.02);
    const vortexLineMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.42
    });
    for (let strand = 0; strand < 3; strand++) {
      const pts: THREE.Vector3[] = [];
      const baseAngle = (strand / 3) * Math.PI * 2;
      for (let s = 0; s <= 40; s++) {
        const t = s / 40;
        const y = -1.08 + t * 1.65;
        const r = 0.08 + 0.30 * Math.sin(t * Math.PI * 0.9);
        const ang = baseAngle + t * Math.PI * 3.2;
        pts.push(new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r));
      }
      vortexGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), vortexLineMat));
    }

    const bloodCount = 84;
    const bloodPositions = new Float32Array(bloodCount * 3);
    const bloodParams = new Float32Array(bloodCount * 2);
    for (let i = 0; i < bloodCount; i++) {
      bloodParams[i * 2] = Math.random();
      bloodParams[i * 2 + 1] = Math.random() * Math.PI * 2;
    }
    const bloodGeo = new THREE.BufferGeometry();
    bloodGeo.setAttribute('position', new THREE.BufferAttribute(bloodPositions, 3));
    const bloodMat = new THREE.PointsMaterial({
      color: 0x7dd3fc,
      size: 0.046,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    vortexGroup.add(new THREE.Points(bloodGeo, bloodMat));
    heartRig.add(vortexGroup);

    // 6. Active Mechanical Contraction Front Beacon
    const pulseGroup = new THREE.Group();
    const pulseMat = new THREE.MeshStandardMaterial({
      color: 0xfef9c3,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.2,
      roughness: 0.14
    });
    pulseGroup.add(new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 16), pulseMat));
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    pulseGroup.add(new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 16), haloMat));
    heartRig.add(pulseGroup);

    // 7. Optional Exploratory Aharonov-Bohm Counter-Wound Scalar Torus (toggled OFF by default)
    const scalarGroup = new THREE.Group();
    const torusCount = 12;
    const ringMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.24
    });
    for (let k = 0; k < torusCount; k++) {
      const phi = (k / torusCount) * Math.PI * 2;
      const pts: THREE.Vector3[] = [];
      const steps = 44;
      for (let s = 0; s <= steps; s++) {
        const theta = (s / steps) * Math.PI * 2;
        const R = 1.72;
        const r = 1.18;
        pts.push(
          new THREE.Vector3(
            (R + r * Math.cos(theta)) * Math.cos(phi),
            r * Math.sin(theta) * 1.15 - 0.05,
            (R + r * Math.cos(theta)) * Math.sin(phi)
          )
        );
      }
      scalarGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ringMat));
    }

    const particleCount = 140;
    const particlePositions = new Float32Array(particleCount * 3);
    const particleAngles = new Float32Array(particleCount * 2);
    for (let i = 0; i < particleCount; i++) {
      particleAngles[i * 2] = Math.random() * Math.PI * 2;
      particleAngles[i * 2 + 1] = Math.random() * Math.PI * 2;
    }
    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
    const particleMat = new THREE.PointsMaterial({
      color: 0xfbbf24,
      size: 0.05,
      transparent: true,
      opacity: 0.74,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    scalarGroup.add(new THREE.Points(particleGeo, particleMat));
    root.add(scalarGroup);

    // 8. Ground Contact Shadow + Observatory Calibration Ring
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(3.6, 3.6),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.55
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -1.78;
    root.add(shadowPlane);

    const calRingPts: THREE.Vector3[] = [];
    for (let s = 0; s <= 64; s++) {
      const a = (s / 64) * Math.PI * 2;
      calRingPts.push(new THREE.Vector3(Math.cos(a) * 1.62, -1.76, Math.sin(a) * 1.62));
    }
    const calRing = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(calRingPts),
      new THREE.LineBasicMaterial({
        color: 0x334155,
        transparent: true,
        opacity: 0.45
      })
    );
    root.add(calRing);

    // Smoothly damped state variables
    let smoothExplode = 0;
    let smoothTwist = 0;
    let smoothSystole = 0;
    let syntheticPhase = 0.88;
    let lastKnownBeatTs = 0;
    let lastFocus: SegmentFocus = 'ALL';
    let lastPhaseDrawn = -1;
    let lastActiveFlag = false;

    return {
      onFrame: (dt, elapsed) => {
        const state = liveRef.current;
        const safeBpm = state.bpm > 35 && state.bpm < 180 ? state.bpm : 64;
        const beatPeriodSec = 60 / safeBpm;

        // Smooth camera preset damping
        const camTr = cameraTransitionRef.current;
        if (camTr.active) {
          _camGoalPos.set(camTr.pos[0], camTr.pos[1], camTr.pos[2]);
          _camGoalTarget.set(camTr.target[0], camTr.target[1], camTr.target[2]);
          const alpha = 1 - Math.exp(-5.5 * dt);
          camera.position.lerp(_camGoalPos, alpha);
          controls.target.lerp(_camGoalTarget, alpha);
          if (
            camera.position.distanceToSquared(_camGoalPos) < 0.0008 &&
            controls.target.distanceToSquared(_camGoalTarget) < 0.0008
          ) {
            camera.position.copy(_camGoalPos);
            controls.target.copy(_camGoalTarget);
            camTr.active = false;
          }
        }

        // Honest live phase progression: only beats when real or simulated heartbeats arrive;
        // holds quiet diastolic resting anatomy in Standby (while manual scrubbing works anytime).
        const isLiveBeating = state.animateBeat && state.hasActiveSignal;
        if (state.animateBeat) {
          if (state.hasActiveSignal) {
            if (state.lastBeatTime > 0 && state.lastBeatTime !== lastKnownBeatTs) {
              lastKnownBeatTs = state.lastBeatTime;
              if (syntheticPhase > 0.65 || syntheticPhase < 0.15) {
                syntheticPhase = 0.01;
              }
            }
            syntheticPhase = (syntheticPhase + dt / beatPeriodSec) % 1;
          } else {
            lastKnownBeatTs = 0;
            syntheticPhase = 0.90; // Quiet diastasis resting posture when no live feed
          }
        } else {
          syntheticPhase = state.scrubPhase;
        }
        livePhaseRef.current = syntheticPhase;

        const pb = state.phaseBounds;
        const targetSystole =
          state.animateBeat && !state.hasActiveSignal
            ? 0
            : evaluateSystolicEnvelope(syntheticPhase, pb);

        // Real-time 3-axis ACC mechanical recoil modulation (neutral 1.0 when empty or SQI/motion gated)
        let accRecoilBoost = 1.0;
        if (isLiveBeating && !state.sqiGated) {
          const accStats = computeHvmbAccStats(accBufRef.current?.current, 16, 128);
          accRecoilBoost = accStats.recoilBoost;
        }

        // 1.0x modeled net twist (apex CCW, base CW viewed from apex)
        const twistDeg =
          state.hvmb.apicalTwistDeg > 0 ? state.hvmb.apicalTwistDeg : HVMB_REFERENCE_TWIST_DEG;
        const twistAmpRad = (twistDeg * Math.PI) / 180;
        const targetTwist = targetSystole * twistAmpRad * accRecoilBoost;

        smoothExplode = THREE.MathUtils.damp(smoothExplode, state.explodeRatio, 7.5, dt);
        smoothTwist = THREE.MathUtils.damp(smoothTwist, targetTwist, 12, dt);
        smoothSystole = THREE.MathUtils.damp(smoothSystole, targetSystole, 12, dt);

        // Smoothly tilt from thoracic oblique orientation (folded) to level (dissected ribbon)
        const tiltFactor = 1 - smoothExplode;
        heartRig.rotation.set(
          THORACIC_TILT_X * tiltFactor,
          THORACIC_TILT_Y * tiltFactor,
          THORACIC_TILT_Z * tiltFactor
        );

        const needsGeoUpdate =
          Math.abs(smoothExplode - state.explodeRatio) > 0.0005 ||
          Math.abs(smoothSystole - targetSystole) > 0.0005 ||
          Math.abs(syntheticPhase - lastPhaseDrawn) > 0.002 ||
          lastFocus !== state.segmentFocus ||
          lastActiveFlag !== isLiveBeating ||
          isLiveBeating;

        if (needsGeoUpdate) {
          lastPhaseDrawn = syntheticPhase;
          lastFocus = state.segmentFocus;
          lastActiveFlag = isLiveBeating;
          updateHvmbGeometryInPlace(
            ribbonGeo,
            smoothExplode,
            smoothTwist,
            smoothSystole,
            syntheticPhase,
            pb,
            state.segmentFocus
          );
          if (state.showDtMri && smoothExplode < 0.72) {
            updateDtMriTractsInPlace(dtMriTracts, smoothTwist, smoothSystole);
          }
          if (state.showPurkinje && smoothExplode < 0.72) {
            updatePurkinjeConductionInPlace(
              biventricular.purkinjeLines,
              biventricular.purkinjeOrder,
              syntheticPhase,
              pb.qrsEnd
            );
          }
        }

        ribbonMat.wireframe = state.wireframeMode;

        const foldedVis = Math.max(0, 1 - smoothExplode * 1.45);
        dtMriLines.visible = state.showDtMri && foldedVis > 0.03;
        if (dtMriLines.visible) {
          dtMriMat.opacity = (state.segmentFocus === 'SEPTUM' ? 0.74 : 0.50) * foldedVis;
        }

        // Biventricular chambers, outflow tracts, septum & His-Purkinje conduction tree
        biventricular.anatomyGroup.visible = foldedVis > 0.03;
        if (biventricular.anatomyGroup.visible) {
          const squeeze = 1 - smoothSystole * 0.14;
          const baseDrop = smoothSystole * 0.10;
          biventricular.lvMesh.scale.set(squeeze, 1 - smoothSystole * 0.07, squeeze);
          biventricular.lvMesh.position.y = -baseDrop * 0.45;
          biventricular.lvMat.opacity =
            (isSoftwareGl ? 0.16 : 0.25) * foldedVis * (0.82 + smoothSystole * 0.35);

          biventricular.rvMesh.scale.set(
            1 - smoothSystole * 0.11,
            1 - smoothSystole * 0.05,
            1 - smoothSystole * 0.10
          );
          biventricular.rvMesh.position.y = -baseDrop * 0.35;
          biventricular.rvMat.opacity = 0.19 * foldedVis * (0.85 + smoothSystole * 0.3);

          biventricular.vesselsGroup.visible = foldedVis > 0.18;
          biventricular.vesselsGroup.position.y = -baseDrop * 0.65;

          biventricular.septumMesh.visible = state.segmentFocus === 'SEPTUM' || state.showDtMri;
          biventricular.septumMat.opacity =
            (state.segmentFocus === 'SEPTUM' ? 0.18 : 0.06) * foldedVis;

          biventricular.purkinjeLines.visible = state.showPurkinje && foldedVis > 0.05;
          biventricular.purkinjeMat.opacity = 0.85 * foldedVis;
        }

        // Mechanical contraction beacon tracks active segment crest
        const front = evaluateContractionFrontU(syntheticPhase, pb);
        const showBeacon = front.active && (!state.animateBeat || state.hasActiveSignal);
        pulseGroup.visible = showBeacon;
        if (showBeacon) {
          sampleHvmbPoint(front.u, smoothExplode, smoothTwist, smoothSystole, _beaconPt);
          pulseGroup.position.copy(_beaconPt);
          pulseGroup.scale.setScalar(0.75 + smoothSystole * 0.48);
        }

        // LV Blood Vortex synchronized to cardiac phase
        vortexGroup.visible = state.showBloodVortex && foldedVis > 0.05;
        if (vortexGroup.visible) {
          const isEjecting = syntheticPhase >= pb.ivcEnd && syntheticPhase < pb.ejectEnd;
          const flowDir = isEjecting ? 1 : -0.65;
          const motionScale = isLiveBeating ? 1 : 0.12;
          const swirlSpeed = (isEjecting ? 1.45 : 0.72) * motionScale;
          vortexGroup.rotation.y += dt * swirlSpeed * flowDir;
          vortexLineMat.opacity = 0.36 * foldedVis * (0.7 + smoothSystole * 0.5);
          bloodMat.opacity = 0.82 * foldedVis;

          const squeeze = 1 - smoothSystole * 0.14;
          const bAttr = bloodGeo.getAttribute('position') as THREE.BufferAttribute;
          const bArr = bAttr.array as Float32Array;
          for (let i = 0; i < bloodCount; i++) {
            let tVal = bloodParams[i * 2] + dt * 0.55 * flowDir * (isLiveBeating ? 1 : 0.08);
            if (tVal > 1) tVal -= 1;
            if (tVal < 0) tVal += 1;
            bloodParams[i * 2] = tVal;

            const ang = bloodParams[i * 2 + 1] + tVal * Math.PI * 3.6;
            const r = (0.08 + 0.28 * Math.sin(tVal * Math.PI * 0.90)) * squeeze;
            bArr[i * 3] = Math.cos(ang) * r;
            bArr[i * 3 + 1] = -1.06 + tVal * 1.62;
            bArr[i * 3 + 2] = Math.sin(ang) * r;
          }
          bAttr.needsUpdate = true;
        }

        // Optional Exploratory Aharonov-Bohm Scalar Torus
        scalarGroup.visible = state.showScalarField && smoothExplode < 0.85;
        if (scalarGroup.visible) {
          const scalarNorm = state.isWarmedUp
            ? Math.max(0, Math.min(1, state.hvmb.scalarCancellationIndex / 100))
            : 0.35;
          const fade = 1 - smoothExplode;
          ringMat.opacity = Math.min(0.40, 0.10 + scalarNorm * 0.24) * fade;
          particleMat.opacity = Math.min(0.82, 0.35 + scalarNorm * 0.48) * fade;
          scalarGroup.rotation.y = elapsed * 0.12;

          const pAttr = particleGeo.getAttribute('position') as THREE.BufferAttribute;
          const pArr = pAttr.array as Float32Array;
          const speed = (0.5 + scalarNorm * 0.85) * (isLiveBeating ? 1 : 0.15);
          for (let i = 0; i < particleCount; i++) {
            const dir = i % 2 === 0 ? 1 : -1;
            const phi = particleAngles[i * 2] + elapsed * 0.18 * dir;
            particleAngles[i * 2 + 1] += dt * speed * dir;
            const theta = particleAngles[i * 2 + 1];
            const R = 1.72;
            const r = 1.18;
            pArr[i * 3] = (R + r * Math.cos(theta)) * Math.cos(phi);
            pArr[i * 3 + 1] = r * Math.sin(theta) * 1.15 - 0.05;
            pArr[i * 3 + 2] = (R + r * Math.cos(theta)) * Math.sin(phi);
          }
          pAttr.needsUpdate = true;
        }

        shadowPlane.visible = smoothExplode < 0.9;
        calRing.visible = smoothExplode < 0.9;
      },
      onDispose: () => {
        controls.removeEventListener('start', onControlStart);
        albedoMap.dispose();
        bumpMap.dispose();
        shadowTex.dispose();
      }
    };
  }, []);

  // 60 fps 2D Electromechanical Cardiac Cycle Timeline (pre-cached curves + monotone cubic splines)
  const xsScratchRef = useRef<Float32Array>(new Float32Array(0));
  const ysScratchRef = useRef<Float32Array>(new Float32Array(0));

  const drawCycleTimeline = useCallback(({ ctx, width: w, height: h, dt }: CanvasDrawContext) => {
    const st = liveRef.current;
    const dark = st.isDarkMode;
    const pb = st.phaseBounds;
    const curves = st.cycleCurves;
    const n = curves.count;

    if (xsScratchRef.current.length !== n) {
      xsScratchRef.current = new Float32Array(n);
      ysScratchRef.current = new Float32Array(n);
    }
    const xs = xsScratchRef.current;
    const ys = ysScratchRef.current;

    ctx.clearRect(0, 0, w, h);

    const padX = 8;
    const topBand = 16;
    const padB = 8;
    const plotW = Math.max(10, w - padX * 2);
    const plotH = Math.max(10, h - topBand - padB);
    const baseY = topBand + plotH;

    // 5 proportional cardiac phase bands
    const bands: { id: HvmbPhaseId; start: number; end: number; darkFill: string; lightFill: string }[] = [
      { id: 'IVC', start: 0, end: pb.ivcEnd, darkFill: 'rgba(245,158,11,0.11)', lightFill: 'rgba(217,119,6,0.10)' },
      { id: 'EJECTION', start: pb.ivcEnd, end: pb.ejectEnd, darkFill: 'rgba(6,182,212,0.11)', lightFill: 'rgba(8,145,178,0.10)' },
      { id: 'IVR', start: pb.ejectEnd, end: pb.ivrEnd, darkFill: 'rgba(16,185,129,0.10)', lightFill: 'rgba(5,150,105,0.09)' },
      { id: 'FILLING', start: pb.ivrEnd, end: pb.fillEnd, darkFill: 'rgba(99,102,241,0.08)', lightFill: 'rgba(79,70,229,0.07)' },
      { id: 'DIASTASIS', start: pb.fillEnd, end: 1, darkFill: 'rgba(148,163,184,0.04)', lightFill: 'rgba(100,116,139,0.04)' }
    ];

    ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    for (let i = 0; i < bands.length; i++) {
      const b = bands[i];
      const bx = padX + b.start * plotW;
      const bw = Math.max(1, (b.end - b.start) * plotW);
      ctx.fillStyle = dark ? b.darkFill : b.lightFill;
      ctx.fillRect(bx, topBand, bw, plotH);

      if (i > 0) {
        ctx.strokeStyle = dark ? 'rgba(148,163,184,0.18)' : 'rgba(71,85,105,0.18)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(bx, topBand);
        ctx.lineTo(bx, baseY);
        ctx.stroke();
      }

      if (bw >= 30) {
        const phaseMeta = CARDIAC_PHASES[i];
        const shortLbl =
          st.globalLens === 'INTUITIVE'
            ? phaseMeta.intuitiveShort
            : phaseMeta.empiricalShort;
        ctx.fillStyle = dark ? '#94a3b8' : '#475569';
        ctx.fillText(shortLbl, bx + bw / 2, 3);
      }
    }

    // Baseline grid rule
    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.18)' : 'rgba(71,85,105,0.20)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, baseY);
    ctx.lineTo(padX + plotW, baseY);
    ctx.stroke();

    for (let i = 0; i < n; i++) {
      xs[i] = padX + curves.phases[i] * plotW;
    }

    // 1. His-Purkinje QRS electrical wave (amber monotone spline)
    for (let i = 0; i < n; i++) {
      ys[i] = baseY - curves.electrical[i] * plotH * 0.78;
    }
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ys, n);
    ctx.strokeStyle = dark ? 'rgba(251,191,36,0.85)' : 'rgba(217,119,6,0.85)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 2. IVR active elastic untwist / suction impulse (emerald monotone spline)
    for (let i = 0; i < n; i++) {
      ys[i] = baseY - curves.untwist[i] * plotH * 0.62;
    }
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ys, n);
    ctx.strokeStyle = dark ? 'rgba(52,211,153,0.72)' : 'rgba(5,150,105,0.75)';
    ctx.lineWidth = 1.3;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    // 3. Systolic wringing / LV torsion envelope (cyan-rose monotone spline + soft fill)
    for (let i = 0; i < n; i++) {
      ys[i] = baseY - curves.systolic[i] * plotH * 0.88;
    }
    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ys, n);
    ctx.lineTo(xs[n - 1], baseY);
    ctx.lineTo(xs[0], baseY);
    ctx.closePath();
    const fillGrad = ctx.createLinearGradient(0, topBand, 0, baseY);
    fillGrad.addColorStop(0, dark ? 'rgba(34,211,238,0.28)' : 'rgba(8,145,178,0.22)');
    fillGrad.addColorStop(1, dark ? 'rgba(34,211,238,0.02)' : 'rgba(8,145,178,0.02)');
    ctx.fillStyle = fillGrad;
    ctx.fill();

    ctx.beginPath();
    traceMonotoneSpline(ctx, xs, ys, n);
    ctx.strokeStyle = dark ? '#22d3ee' : '#0891b2';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Smooth 60 fps playhead cursor
    const targetPhase = st.animateBeat ? livePhaseRef.current : st.scrubPhase;
    const isLiveBeating = st.animateBeat && st.hasActiveSignal;
    if (!isLiveBeating && st.animateBeat) {
      timelinePlayheadRef.current = 0.90;
    } else if (Math.abs(targetPhase - timelinePlayheadRef.current) > 0.35) {
      // Beat wrap-around jump (avoid dragging backward across the plot)
      timelinePlayheadRef.current = targetPhase;
    } else {
      timelinePlayheadRef.current = glide(timelinePlayheadRef.current, targetPhase, 28, dt);
    }

    const showCursor = !st.animateBeat || st.hasActiveSignal;
    if (showCursor) {
      const ph = Math.max(0, Math.min(0.999, timelinePlayheadRef.current));
      const cx = padX + ph * plotW;
      const envVal = evaluateSystolicEnvelope(ph, pb);
      const cy = baseY - envVal * plotH * 0.88;

      ctx.strokeStyle = st.sqiGated
        ? dark
          ? 'rgba(251,113,133,0.85)'
          : 'rgba(225,29,72,0.85)'
        : dark
          ? 'rgba(248,250,252,0.75)'
          : 'rgba(15,23,42,0.75)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx, topBand);
      ctx.lineTo(cx, baseY);
      ctx.stroke();

      ctx.fillStyle = st.sqiGated ? '#f43f5e' : dark ? '#38bdf8' : '#0284c7';
      ctx.beginPath();
      ctx.arc(cx, cy, 3.6, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Quiet standby hint right over timeline when disconnected
      ctx.fillStyle = dark ? 'rgba(148,163,184,0.85)' : 'rgba(71,85,105,0.85)';
      ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(
        st.globalLens === 'INTUITIVE' ? 'Standby · click to inspect' : 'Standby · click to scrub',
        w - padX - 2,
        baseY - 4
      );
    }
  }, []);

  const scrubTimelineFromPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const padX = 8;
    const plotW = Math.max(1, rect.width - padX * 2);
    const rel = Math.max(0, Math.min(0.99, (e.clientX - rect.left - padX) / plotW));
    setScrubPhase(rel);
    setAnimateBeat(false);
  };

  // Coaching text across Intuitive & Empirical lenses + Standby, Warmup & SQI Gated states
  const coachingText = useMemo(() => {
    if (!warmup.hasActiveSignal) {
      if (isIntuitive) {
        return 'No live heart signal yet. Drag the 3D heart to explore or tap any stage below to watch how the spiral muscle squeezes and refills.';
      }
      return 'Awaiting live ECG / R-peak feed. Orbit the 3D DT-MRI wall or click any cycle stage below to inspect His-Purkinje depolarization and systolic wringing.';
    }
    if (sqiGate.gated) {
      return sqiGate.reason === 'EXCESSIVE_MOTION' ? copy.sqiMotionNotice : copy.sqiArtifactNotice;
    }
    if (!warmup.isWarmedUp) {
      if (isIntuitive) {
        return `Gathering ${warmup.beatsRemaining} more steady beat${warmup.beatsRemaining === 1 ? '' : 's'} (${warmup.beatsCollected}/${warmup.beatsRequired}) to sync the spiral squeeze and electrical reset.`;
      }
      return `Acquiring ${warmup.beatsRemaining} more clean QRS-T complex${warmup.beatsRemaining === 1 ? '' : 'es'} (${warmup.beatsCollected}/${warmup.beatsRequired}) to stabilize Fridericia QTc and cycle timing.`;
    }
    if (explodeRatio > 0.65) {
      if (isIntuitive) {
        return 'Unrolled view: the whole heart muscle opens into one continuous strap from the lung vessel around to the main body vessel.';
      }
      return 'Dissected myocardial strap (RB -> LB -> DS -> AS): drag Unwrap Band back to 0% to restore the transmural +/-60° DT-MRI biventricular wall.';
    }
    if (segmentFocus === 'SEPTUM') {
      if (isIntuitive) {
        return 'Center crossover view: watch how the inner downward spiral and outer upward spiral cross like an X between the two chambers.';
      }
      return 'Interventricular septum crossover: subendocardial (+60°) and subepicardial (-60°) DT-MRI tracts intersect at ~120° (Poveda et al., 2013).';
    }
    if (hvmb.mobiusState === 'PHASE_CONJUGATE') {
      if (isIntuitive) {
        return `Smooth spiral lock (${hvmb.scalarCancellationIndex.toFixed(0)}%) with ~${hvmb.apicalTwistDeg.toFixed(1)}° estimated twist -- your heart is wringing and recoiling smoothly.`;
      }
      return `Coherent helical mechanics (${hvmb.apicalTwistDeg.toFixed(1)}° modeled CCW twist · QTcF ${hvmb.qtcFridericia > 0 ? `${hvmb.qtcFridericia.toFixed(0)} ms` : '--'} · ${provenance.hasMeasuredScg ? `SCG PEP ${hvmb.pepMs} ms` : 'ECG/model timing'}).`;
    }
    if (hvmb.mobiusState === 'TURBULENT_VORTEX') {
      if (isIntuitive) {
        return 'Rhythm feels slightly choppy right now -- try slowing your out-breath with the Breathing Guide so the squeeze and refill settle into one smooth wave.';
      }
      return `Elevated beat-to-beat irregularity disrupting systolic-diastolic timing (${hvmb.apicalTwistDeg.toFixed(1)}° modeled twist); slow resonant breathing (~6/min) stabilizes phase coupling.`;
    }
    if (isIntuitive) {
      return `Steady wringing flow (~${hvmb.apicalTwistDeg.toFixed(1)}° estimated twist). Try From Below to watch the counter-clockwise spiral squeeze.`;
    }
    return `Steady biventricular mechanics (${hvmb.apicalTwistDeg.toFixed(1)}° modeled apical torsion · basal/apical ${hvmb.basalCoilRatio.toFixed(2)}); use Septum +/-60° or Apex Vortex presets to inspect DT-MRI tracts.`;
  }, [
    warmup,
    sqiGate,
    copy,
    explodeRatio,
    segmentFocus,
    hvmb,
    isIntuitive,
    provenance.hasMeasuredScg,
    liveStatus.currentStreakSec
  ]);

  const specLabel = useMemo(() => {
    if (!warmup.hasActiveSignal) {
      return isIntuitive ? 'Spiral Heart · Standby' : 'DT-MRI HVMB · Standby';
    }
    if (!warmup.isWarmedUp) {
      return isIntuitive
        ? `Spiral Heart · Settling (${warmup.beatsCollected}/${warmup.beatsRequired})`
        : `DT-MRI HVMB · Calibrating (${warmup.beatsCollected}/${warmup.beatsRequired})`;
    }
    if (isIntuitive) {
      return `Spiral Heart · Est. ${hvmb.apicalTwistDeg.toFixed(1)}° · ${
        provenance.hasMeasuredScg ? 'Chest-motion synced' : provenance.mode === 'SIMULATOR' ? 'Demo model' : 'Heartbeat synced'
      }`;
    }
    return `DT-MRI HVMB (-60°/0°/+60°) · Model Twist ${hvmb.apicalTwistDeg.toFixed(1)}° CCW`;
  }, [warmup, isIntuitive, hvmb.apicalTwistDeg, provenance.hasMeasuredScg, provenance.mode]);

  const showLiveMetrics = warmup.hasActiveSignal && warmup.isWarmedUp;
  const headerValue = !warmup.hasActiveSignal
    ? '--'
    : !warmup.isWarmedUp
      ? `${warmup.beatsCollected}/${warmup.beatsRequired}`
      : isIntuitive
        ? `${hvmb.apicalTwistDeg.toFixed(1)}°`
        : stateMeta.label;

  const headerLabel = !warmup.hasActiveSignal
    ? stateMeta.label
    : !warmup.isWarmedUp
      ? isIntuitive
        ? 'Settling'
        : 'Warmup'
      : isIntuitive
        ? stateMeta.label
        : hvmb.qtcFridericia > 0
          ? `QTcF ${hvmb.qtcFridericia.toFixed(0)}ms ·`
          : undefined;

  const activeAudioCount = (audioPrefs.valveAudio ? 1 : 0) + (audioPrefs.spokenStages ? 1 : 0);
  const audioButtonLabel = masterMuted
    ? 'Audio: Muted'
    : activeAudioCount === 0
      ? 'Audio: Silent'
      : audioPrefs.valveAudio && audioPrefs.spokenStages
        ? 'Audio: 2 on'
        : audioPrefs.valveAudio
          ? isIntuitive
            ? 'Audio: Lub-Dub'
            : 'Audio: S1/S2'
          : 'Audio: Voice';

  const safeRrMs = bpm > 35 && bpm < 180 ? 60000 / bpm : 938;
  const chestRespValid = typeof chestRespBpm === 'number' && Number.isFinite(chestRespBpm) && chestRespBpm >= 3 && chestRespBpm <= 30;

  // Responsive Dark + Light contrast helpers
  const panelSurface = isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200';
  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const subtleText = isDarkMode ? 'text-slate-500' : 'text-slate-500';
  const strongText = isDarkMode ? 'text-slate-100' : 'text-slate-900';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Your Heart’s Twisting Squeeze',
        empirical: '3D Helical Ventricular Myocardial Band (HVMB)'
      }}
      subtitle={copy.subtitle}
      icon={<Orbit size={16} className="text-rose-400" />}
      isMinimized={isMinimized}
      isPowered={isPowered}
      onToggleMinimize={onToggleMinimize}
      onTogglePower={onTogglePower}
      onOpenInfo={onOpenInfo}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      isDragOver={isDragOver}
      mode={mode}
      theme={theme}
      isDarkMode={isDarkMode}
      headerContent={
        <HeaderStatusReadout
          label={headerLabel}
          value={headerValue}
          accentColor={stateMeta.color}
        />
      }
      audioOverride={{
        active: audioPrefs.valveAudio && !masterMuted,
        onToggle: handleToggleValveAudio,
        onStop: () => updateAudioPrefs({ valveAudio: false }),
        onPreempt: () => updateAudioPrefs({ valveAudio: false }),
        buttonLabel: masterMuted
          ? 'Muted'
          : audioPrefs.valveAudio
            ? isIntuitive
              ? 'Lub-Dub On'
              : 'S1/S2 On'
            : 'Audio',
        profileLabel: isIntuitive
          ? 'Spiral Heart Lub-Dub & Harmonic Tone'
          : 'HVMB S1/S2 Valve Cadence & 128/192 Hz Bed',
        tuningSummary: showLiveMetrics
          ? isIntuitive
            ? `Start ${hvmb.pepMs ?? 92}ms · Push ${hvmb.lvetMs ?? 285}ms`
            : `PEP ${hvmb.pepMs ?? 92}ms · Est. LVET ${hvmb.lvetMs ?? 285}ms`
          : warmup.hasActiveSignal
            ? isIntuitive
              ? 'Settling'
              : 'Calibrating'
            : 'Standby'
      }}
      haloAccentHex={stateMeta.color}
      haloIntensity={
        !warmup.hasActiveSignal || sqiGate.gated
          ? 0.08
          : liveStatus.coherentLocked
            ? 0.65
            : 0.25
      }
      coachingPrefix={stateMeta.label}
      coachingAccentColor={stateMeta.color}
      coachingCue={coachingText}
    >
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* Signal Quality Gate Notice (pauses ACC recoil boost, coherent streaks & hardware baseline persistence) */}
        {sqiGate.gated && warmup.hasActiveSignal && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0 ${
              isDarkMode
                ? 'border-amber-500/45 bg-amber-950/30 text-amber-200'
                : 'border-amber-400 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2 min-w-[min(210px,100%)] flex-1">
              <ShieldAlert
                size={14}
                className={`shrink-0 mt-0.5 ${isDarkMode ? 'text-amber-400' : 'text-amber-700'}`}
              />
              <span className="font-medium leading-snug break-words min-w-0">
                {sqiGate.reason === 'EXCESSIVE_MOTION' ? copy.sqiMotionNotice : copy.sqiArtifactNotice}
              </span>
            </div>
            <span className="font-mono text-[10px] shrink-0">
              {sqiGate.reason === 'EXCESSIVE_MOTION'
                ? isIntuitive
                  ? 'Motion paused'
                  : 'Motion gated'
                : sqiGate.artifactPct > 0
                  ? `${sqiGate.artifactPct}% ${isIntuitive ? 'noise' : 'artifacts'}`
                  : isIntuitive
                    ? 'Window paused'
                    : 'Epoch gated'}
            </span>
          </div>
        )}

        {/* Layer 3: 3D Interactive Three.js Viewport first above the fold on mobile */}
        <ThreeStage
          onInit={handleInitScene}
          cameraPosition={[0.52, 0.65, 5.1]}
          cameraTarget={[0.05, -0.05, 0]}
          backgroundHex={0x070a10}
          fogDensity={0.030}
          isMinimized={isHidden}
          isPowered={isPowered}
          heightClass="h-[380px]"
          specLabel={specLabel}
          controlsDock={
            <>
              <label className={`flex items-center gap-2 text-[11px] font-mono ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                <span className="whitespace-nowrap">{copy.unwrapLabel}</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={explodeRatio}
                  onChange={e => setExplodeRatio(parseFloat(e.target.value))}
                  className="w-24 accent-cyan-500 cursor-pointer"
                />
                <span className={`w-8 text-right tabular-nums ${isDarkMode ? 'text-cyan-300' : 'text-cyan-700 font-semibold'}`}>
                  {Math.round(explodeRatio * 100)}%
                </span>
              </label>

              <span className={`hidden sm:inline ${isDarkMode ? 'text-slate-700' : 'text-slate-300'}`} aria-hidden="true">|</span>

              <div className="flex items-center gap-1 flex-wrap justify-center">
                <Camera size={12} className={`mr-0.5 shrink-0 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`} />
                {CAMERA_PRESETS.map(preset => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectCameraPreset(preset)}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 border ${
                      activePreset === preset.id
                        ? isDarkMode
                          ? 'bg-cyan-500/20 border-cyan-400/45 text-cyan-200'
                          : 'bg-cyan-50 border-cyan-500 text-cyan-900 font-semibold'
                        : isDarkMode
                          ? 'bg-slate-900 border-slate-700/80 text-slate-400 hover:text-slate-200'
                          : 'bg-slate-100 border-slate-300 text-slate-700 hover:text-slate-950'
                    }`}
                  >
                    {isIntuitive ? preset.intuitiveLabel : preset.empiricalLabel}
                  </button>
                ))}
              </div>
            </>
          }
        />

        {/* Layer 2: Anatomical Layer, Isolation, Opt-In Audio & Unified Breath Pacer Controls */}
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl<SegmentFocus>
                options={[
                  { value: 'ALL', label: copy.segAll },
                  { value: 'BASAL', label: copy.segBasal },
                  { value: 'APICAL', label: copy.segApical },
                  { value: 'SEPTUM', label: copy.segSeptum }
                ]}
                value={segmentFocus}
                onChange={setSegmentFocus}
                accent="rose"
                isDarkMode={isDarkMode}
                ariaLabel={isIntuitive ? 'Focus on one part of the heart muscle' : 'Isolate myocardial band segment'}
              />

              <ActionToggleButton
                active={showDtMri}
                onClick={() => setShowDtMri(v => !v)}
                icon={<GitBranch size={12} />}
                label={copy.btnFibers}
                accent="emerald"
                isDarkMode={isDarkMode}
                title={copy.btnFibersTitle}
              />

              <ActionToggleButton
                active={showPurkinje}
                onClick={() => setShowPurkinje(v => !v)}
                icon={<Zap size={12} />}
                label={copy.btnSpark}
                accent="amber"
                isDarkMode={isDarkMode}
                title={copy.btnSparkTitle}
              />

              <ActionToggleButton
                active={showBloodVortex}
                onClick={() => setShowBloodVortex(v => !v)}
                icon={<Wind size={12} />}
                label={copy.btnVortex}
                accent="cyan"
                isDarkMode={isDarkMode}
                title={copy.btnVortexTitle}
              />

              <ActionToggleButton
                active={showScalarField}
                onClick={() => setShowScalarField(v => !v)}
                icon={<Sparkles size={12} />}
                label={copy.btnScalar}
                accent="violet"
                isDarkMode={isDarkMode}
                title={copy.btnScalarTitle}
              />

              <ActionToggleButton
                active={wireframeMode}
                onClick={() => setWireframeMode(v => !v)}
                icon={<Layers size={12} />}
                label={copy.btnOutline}
                accent="violet"
                isDarkMode={isDarkMode}
              />
            </>
          }
          right={
            <>
              {canLinkPacer && (
                <ActionToggleButton
                  active={linkedPacerRunning}
                  onClick={handleBreathPacerAction}
                  icon={<Wind size={12} />}
                  label={
                    linkedPacerRunning
                      ? `${copy.pacerRunningPrefix}${linkedPacerRate ? ` ${linkedPacerRate.toFixed(1)}/m` : ' On'}`
                      : copy.pacerStartLabel
                  }
                  accent="violet"
                  isDarkMode={isDarkMode}
                  title={
                    linkedPacerRunning
                      ? 'Linked to the unified Breath Pacer -- click to open or pause'
                      : 'Start the unified Breath Pacer near 6 breaths/min (0.10 Hz) to stabilize beat-to-beat coupling'
                  }
                />
              )}

              <ActionToggleButton
                active={showAudioDrawer || (activeAudioCount > 0 && !masterMuted)}
                onClick={() => setShowAudioDrawer(v => !v)}
                icon={
                  masterMuted || activeAudioCount === 0 ? <VolumeX size={12} /> : <Volume2 size={12} />
                }
                label={audioButtonLabel}
                accent={masterMuted ? 'rose' : 'emerald'}
                isDarkMode={isDarkMode}
                title="Opt-in S1/S2 valve sound & stage walkthrough -- silent by default"
              />

              <ActionToggleButton
                active={!animateBeat}
                onClick={handleTogglePlay}
                icon={animateBeat ? <Pause size={12} /> : <Play size={12} />}
                label={animateBeat ? copy.liveBtn : copy.pausedBtn}
                accent="emerald"
                isDarkMode={isDarkMode}
                title={
                  isIntuitive
                    ? 'Pause the beat and slide through the squeeze and refill yourself'
                    : 'Pause live beat to scrub manually through QRS excitation, systolic wringing, and IVR suction'
                }
              />
            </>
          }
        />

        {/* Opt-In Audio Drawer (All Audio Starts OFF on Mount; Synced to AudioArbiter & Master Mute) */}
        {showAudioDrawer && (
          <div
            className={`rounded-xl border p-3 flex flex-col gap-2.5 text-[11px] min-w-0 ${
              isDarkMode ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200 bg-white'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col min-w-0">
                <span className={`font-semibold leading-snug break-words ${strongText}`}>{copy.audioTitle}</span>
                <span className={`text-[10px] leading-snug break-words ${mutedText}`}>
                  {masterMuted
                    ? 'Global app master mute is active -- unmute app audio to hear valve cadence or voice notes.'
                    : 'All audio stays off by default. Suspends cleanly when minimized, hidden, or powered off.'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {activeAudioCount > 0 && (
                  <button
                    type="button"
                    onClick={silenceAllAudio}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                      isDarkMode
                        ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
                        : 'border-slate-300 bg-slate-50 text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    <VolumeX size={11} />
                    <span>Silence All</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowAudioDrawer(false)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                    isDarkMode
                      ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
                      : 'border-slate-300 bg-slate-50 text-slate-700 hover:border-slate-400'
                  }`}
                >
                  Done
                </button>
              </div>
            </div>

            {audioNotice && (
              <div
                role="status"
                className={`rounded-lg border px-2.5 py-1.5 text-[10px] font-mono ${
                  isDarkMode
                    ? 'border-amber-500/40 bg-amber-950/30 text-amber-200'
                    : 'border-amber-300 bg-amber-50 text-amber-900'
                }`}
              >
                {audioNotice}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div
                className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 min-w-0 ${
                  audioPrefs.valveAudio && !masterMuted
                    ? isDarkMode
                      ? 'border-emerald-500/40 bg-emerald-950/20'
                      : 'border-emerald-500/50 bg-emerald-50/50'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-950/50'
                      : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <label className="flex items-start gap-2 cursor-pointer min-w-0">
                  <input
                    type="checkbox"
                    checked={audioPrefs.valveAudio && !masterMuted}
                    onChange={e => updateAudioPrefs({ valveAudio: e.target.checked })}
                    className="mt-0.5 accent-emerald-500 shrink-0"
                  />
                  <span className="flex flex-col min-w-0">
                    <span className={`font-semibold leading-snug break-words ${strongText}`}>
                      {copy.audioValveTitle}
                    </span>
                    <span className={`text-[10px] leading-snug mt-0.5 break-words ${mutedText}`}>
                      {copy.audioValveDesc}
                    </span>
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const ok = hvmbHeartAudio.previewValvePair(hvmb.pepMs ?? 92, hvmb.lvetMs ?? 285);
                    if (!ok) {
                      flashAudioNotice('Master audio is muted -- unmute global app audio to preview.');
                    }
                  }}
                  className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-mono shrink-0 transition-colors ${
                    isDarkMode
                      ? 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                      : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                  }`}
                >
                  Hear
                </button>
              </div>

              <div
                className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 min-w-0 ${
                  audioPrefs.spokenStages && !masterMuted
                    ? isDarkMode
                      ? 'border-emerald-500/40 bg-emerald-950/20'
                      : 'border-emerald-500/50 bg-emerald-50/50'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-950/50'
                      : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <label className="flex items-start gap-2 cursor-pointer min-w-0">
                  <input
                    type="checkbox"
                    checked={audioPrefs.spokenStages && !masterMuted}
                    onChange={e => updateAudioPrefs({ spokenStages: e.target.checked })}
                    className="mt-0.5 accent-emerald-500 shrink-0"
                  />
                  <span className="flex flex-col min-w-0">
                    <span className={`font-semibold leading-snug break-words ${strongText}`}>
                      {copy.audioVoiceTitle}
                    </span>
                    <span className={`text-[10px] leading-snug mt-0.5 break-words ${mutedText}`}>
                      {copy.audioVoiceDesc}
                    </span>
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    if (audioArbiter.isMuted()) {
                      flashAudioNotice('Master audio is muted -- unmute global app audio to preview voice.');
                      return;
                    }
                    const previewDesc = isIntuitive
                      ? CARDIAC_PHASES[1].intuitiveDesc
                      : CARDIAC_PHASES[1].empiricalDesc;
                    sensoryCueEngine.speak(previewDesc, { interrupt: true, force: true });
                  }}
                  className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-mono shrink-0 transition-colors ${
                    isDarkMode
                      ? 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                      : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                  }`}
                >
                  Hear
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 60 fps Electromechanical Cycle Timeline + Stage Selector + Honest Provenance & Legend */}
        <div className={`px-3 py-2.5 rounded-lg border flex flex-col gap-2.5 min-w-0 ${panelSurface}`}>
          {/* Cycle Stage Selector Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <div className="flex flex-wrap items-center gap-1 min-w-0">
              <span className={`text-[11px] mr-1 whitespace-nowrap ${mutedText}`}>
                {copy.stageHeading}
              </span>
              {CARDIAC_PHASES.map(stage => {
                const isSelected = !animateBeat && scrubbedPhaseInfo.id === stage.id;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => handleSelectStage(stage)}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 border ${
                      isSelected
                        ? isDarkMode
                          ? 'bg-cyan-500/20 border-cyan-500/45 text-cyan-200'
                          : 'bg-cyan-50 border-cyan-500 text-cyan-900'
                        : isDarkMode
                          ? 'border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                          : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300'
                    }`}
                  >
                    {isIntuitive ? stage.intuitiveLabel : stage.empiricalLabel}
                  </button>
                );
              })}
            </div>

            {animateBeat ? (
              <span className={`text-[11px] font-mono leading-snug break-words ${subtleText}`}>
                {copy.stageHint}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setAnimateBeat(true)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono border transition-colors whitespace-nowrap shrink-0 ${
                  isDarkMode
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                    : 'border-emerald-400 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                }`}
              >
                {copy.resumeLive}
              </button>
            )}
          </div>

          {/* 60 fps Interactive Electromechanical Timeline Canvas (Zero-Allocation Monotone Spline) */}
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] font-mono min-w-0">
              <span className={`leading-snug break-words ${mutedText}`}>{copy.timelineTitle}</span>
              <div className={`flex flex-wrap items-center gap-x-2.5 gap-y-0.5 ${subtleText}`}>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-0.5 bg-amber-400 inline-block" />
                  <span>{isIntuitive ? 'Spark' : 'QRS'}</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-0.5 bg-cyan-400 inline-block" />
                  <span>{isIntuitive ? 'Squeeze' : 'Wringing'}</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-0.5 bg-emerald-400 inline-block" />
                  <span>{isIntuitive ? 'Untwist' : 'IVR Recoil'}</span>
                </span>
              </div>
            </div>
            <div
              className={`w-full h-[68px] rounded-md overflow-hidden border cursor-ew-resize touch-none ${
                isDarkMode ? 'border-slate-800/90 bg-[#05080f]' : 'border-slate-200 bg-white'
              }`}
              onPointerDown={e => {
                timelineDraggingRef.current = true;
                e.currentTarget.setPointerCapture?.(e.pointerId);
                scrubTimelineFromPointer(e);
              }}
              onPointerMove={e => {
                if (timelineDraggingRef.current) scrubTimelineFromPointer(e);
              }}
              onPointerUp={e => {
                timelineDraggingRef.current = false;
                if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              }}
              onPointerCancel={() => {
                timelineDraggingRef.current = false;
              }}
              title={copy.timelineHint}
            >
              <CanvasStage
                mode="continuous"
                maxFps={60}
                onDraw={drawCycleTimeline}
                isMinimized={isHidden}
                isPowered={isPowered}
                ariaLabel={copy.timelineTitle}
              />
            </div>
          </div>

          {/* Scrub Mode Detailed Description + Precision Phase Slider */}
          {!animateBeat && (
            <div
              className={`pt-2 border-t flex flex-col gap-2 ${
                isDarkMode ? 'border-slate-800/70' : 'border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0">
                <span className={`leading-snug break-words min-w-0 ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                  {isIntuitive
                    ? scrubbedPhaseInfo.intuitiveDesc
                    : scrubbedPhaseInfo.empiricalDesc}
                </span>
                <span className={`font-mono tabular-nums shrink-0 ${mutedText}`}>
                  {Math.round(scrubPhase * 100)}% · {Math.round(scrubPhase * safeRrMs)} ms
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={0.99}
                step={0.01}
                value={scrubPhase}
                onChange={e => setScrubPhase(parseFloat(e.target.value))}
                aria-label={isIntuitive ? 'Slide through one heartbeat' : 'Scrub cardiac cycle phase'}
                className="w-full h-1.5 cursor-pointer accent-cyan-400"
              />
            </div>
          )}

          {/* Anatomical Segment Legend + Honest Live Data Provenance & Real-Hardware Records Strip */}
          <div className={`flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono min-w-0 ${mutedText}`}>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-1.5 rounded-xs bg-[#e11d48]" />
                <span>{copy.legendRb}</span>
              </span>
              <span className={subtleText} aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-1.5 rounded-xs bg-[#fb7185]" />
                <span>{copy.legendLb}</span>
              </span>
              <span className={subtleText} aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-1.5 rounded-xs bg-[#06b6d4]" />
                <span>{copy.legendDs}</span>
              </span>
              <span className={subtleText} aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-1.5 rounded-xs bg-[#f59e0b]" />
                <span>{copy.legendAs}</span>
              </span>
              <span className={subtleText} aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-1.5 rounded-xs bg-[#6366f1]" />
                <span>{copy.legendRv}</span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] min-w-0">
              <span
                className={`inline-flex items-center gap-1 leading-snug break-words ${
                  provenance.mode === 'POLAR_ECG_SCG'
                    ? isDarkMode
                      ? 'text-emerald-400'
                      : 'text-emerald-700'
                    : provenance.mode === 'POLAR_ECG_ONLY'
                      ? isDarkMode
                        ? 'text-cyan-400'
                        : 'text-cyan-700'
                      : provenance.mode === 'SIMULATOR'
                        ? isDarkMode
                          ? 'text-amber-400'
                          : 'text-amber-700'
                        : mutedText
                }`}
              >
                <Radio size={10} className="shrink-0" />
                <span>{provenanceLabel}</span>
              </span>
              {chestRespValid && (
                <>
                  <span className={subtleText} aria-hidden="true">·</span>
                  <span className={mutedText}>
                    {isIntuitive ? `Breath ${chestRespBpm!.toFixed(1)}/m` : `Chest Resp ${chestRespBpm!.toFixed(1)}/m`}
                  </span>
                </>
              )}
              {records.longestCoherentStreakSec > 0 && provenance.isRealHardware && (
                <>
                  <span className={subtleText} aria-hidden="true">·</span>
                  <span
                    className={`inline-flex items-center gap-1 ${isDarkMode ? 'text-cyan-300' : 'text-cyan-800'}`}
                    title="Best coherent spiral streak saved strictly from connected real Polar H10 sessions"
                  >
                    <Award size={10} className="shrink-0" />
                    <span>
                      {isIntuitive ? 'Best lock' : 'HW Best'} {fmtDuration(records.longestCoherentStreakSec)}
                    </span>
                  </span>
                </>
              )}
              <span className={subtleText} aria-hidden="true">·</span>
              <span className={`leading-snug break-words ${subtleText}`}>{copy.twistScaleNote}</span>
            </div>
          </div>
        </div>

        {/* Layer 4: Calibrated Telemetry Grid (Honest MEASURED / MODEL / EXPLORATORY Provenance + Warmup Guard) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 min-w-0">
          <MetricReadout
            label={copy.qtcFLabel}
            value={showLiveMetrics && hvmb.qtcFridericia > 0 ? hvmb.qtcFridericia.toFixed(0) : '--'}
            unit="ms"
            sublabel={
              !warmup.hasActiveSignal
                ? copy.stateStandby
                : !warmup.isWarmedUp
                  ? `${warmup.beatsCollected}/${warmup.beatsRequired} ${isIntuitive ? 'beats' : 'QRS'}`
                  : hvmb.qtcFridericia <= 0
                    ? isIntuitive
                      ? 'Needs full strap trace'
                      : 'No raw ECG stream'
                    : records.restingQtcFMs > 0 && provenance.isRealHardware
                      ? `${copy.qtcFSub} · ref ${records.restingQtcFMs}`
                      : copy.qtcFSub
            }
            tooltip={copy.qtcFTip}
            provenance={provenance.ecgProvenance}
            isDarkMode={isDarkMode}
          />

          <MetricReadout
            label={copy.qtcBLabel}
            value={showLiveMetrics && hvmb.qtcBazett > 0 ? hvmb.qtcBazett.toFixed(0) : '--'}
            unit="ms"
            sublabel={
              showLiveMetrics && hvmb.rawQtMs > 0
                ? `${copy.qtcBSubPrefix} ${hvmb.rawQtMs.toFixed(0)} ms`
                : !warmup.hasActiveSignal
                  ? copy.stateStandby
                  : !warmup.isWarmedUp
                    ? copy.stateWarmup
                    : isIntuitive
                      ? 'Needs full strap trace'
                      : 'No raw ECG stream'
            }
            tooltip={copy.qtcBTip}
            provenance={provenance.ecgProvenance}
            isDarkMode={isDarkMode}
          />

          <MetricReadout
            label={copy.qrsLabel}
            value={showLiveMetrics && hvmb.qrsDuration > 0 ? hvmb.qrsDuration.toFixed(0) : '--'}
            unit="ms"
            sublabel={
              !warmup.hasActiveSignal
                ? copy.stateStandby
                : !warmup.isWarmedUp
                  ? copy.stateWarmup
                  : hvmb.qrsDuration <= 0
                    ? isIntuitive
                      ? 'Needs full strap trace'
                      : 'No raw ECG stream'
                    : copy.qrsSub
            }
            tooltip={copy.qrsTip}
            provenance={provenance.ecgProvenance}
            isDarkMode={isDarkMode}
          />

          <MetricReadout
            label={copy.twistLabel}
            value={showLiveMetrics && hvmb.apicalTwistDeg > 0 ? hvmb.apicalTwistDeg.toFixed(1) : '--'}
            unit="°"
            sublabel={
              !showLiveMetrics
                ? !warmup.hasActiveSignal
                  ? copy.stateStandby
                  : copy.stateWarmup
                : provenance.hasMeasuredScg && hvmb.shearThrustRatio
                  ? isIntuitive
                    ? `Counter-clockwise · side sway ${hvmb.shearThrustRatio.toFixed(2)}x`
                    : `SCG-scaled · XY/Z ${hvmb.shearThrustRatio.toFixed(2)}x`
                  : isIntuitive
                    ? 'Counter-clockwise estimate'
                    : 'Modeled CCW (1x scale)'
            }
            tooltip={copy.twistTip}
            provenance={provenance.twistProvenance}
            accentColor="#38bdf8"
            isDarkMode={isDarkMode}
          />

          <MetricReadout
            label={copy.loopLabel}
            value={showLiveMetrics && hvmb.basalCoilRatio > 0 ? hvmb.basalCoilRatio.toFixed(2) : '--'}
            unit={isIntuitive ? undefined : 'ratio'}
            sublabel={
              !showLiveMetrics
                ? !warmup.hasActiveSignal
                  ? copy.stateStandby
                  : copy.stateWarmup
                : hvmb.pepMs && hvmb.lvetMs
                  ? isIntuitive
                    ? `${provenance.hasMeasuredScg ? 'Chest' : 'Est.'} start ${hvmb.pepMs} / push ${hvmb.lvetMs} ms`
                    : `${provenance.hasMeasuredScg ? 'SCG PEP' : 'Model PEP'} ${hvmb.pepMs} / Est. LVET ${hvmb.lvetMs}ms`
                  : isIntuitive
                    ? 'Upper ring vs. spiral'
                    : 'RB+LB vs DS+AS'
            }
            tooltip={copy.loopTip}
            provenance={provenance.loopBalanceProvenance}
            isDarkMode={isDarkMode}
          />

          <MetricReadout
            label={copy.scalarLabel}
            value={showLiveMetrics ? hvmb.scalarCancellationIndex.toFixed(0) : '--'}
            unit="%"
            sublabel={
              !showLiveMetrics
                ? !warmup.hasActiveSignal
                  ? copy.stateStandby
                  : `${warmup.warmupPct}%`
                : liveStatus.currentStreakSec > 0
                  ? `${stateMeta.label} · ${fmtDuration(liveStatus.currentStreakSec)}`
                  : stateMeta.label
            }
            tooltip={copy.scalarTip}
            provenance={provenance.scalarProvenance}
            accentColor={stateMeta.color}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Tri-Lens Scientific Framing */}
        <DualLensPanel
          laymanTitle="Your Heart Squeezes Like Wringing Out a Wet Towel"
          laymanBody="Rather than simply squeezing like a balloon, your heart muscle wraps in opposing spiral layers. On every beat an electrical spark fires down the center wall, the upper ring tightens, the spiral layers wring counter-clockwise to launch blood upward, and then the outer spiral springs back open to pull fresh blood inside. Live chest-strap timing anchors the beat speed and electrical reset, while the wringing angle shown is a live physical model."
          laymanTakeaway="Intuitive cue: Smooth, unhurried exhales steady the timing between beats so the spiral squeeze and elastic refill flow cleanly."
          classicalTitle="DT-MRI Transmural Helical Architecture & Ventricular Mechanics"
          classicalBody="Poveda et al. (2013) used diffusion tensor MRI (DT-MRI) multiresolution tractography to show a continuous biventricular helical myocardial architecture whose fiber helix angle rotates smoothly across the wall from -60° (subepicardium) through 0° (mid-wall) to +60° (subendocardium), crossing at ~120° across the interventricular septum. Electrical excitation sweeps first down the His-Purkinje network during the ECG QRS window, driving basal IVC narrowing, systolic wringing (apex CCW, base CW, base descent toward apex), and elastic recoil during IVR. Connected Polar H10 ECG + 3-axis SCG directly measure QTc/QRS and PEP timing, whereas apical twist degrees and LVET remain forward biomechanical models rather than direct cardiac MRI or speckle-tracking echocardiography."
          classicalFormula="alpha_helix(wall) in [-60° Epi -> 0° Mid -> +60° Endo] · QTcF = QT / RR^(1/3) · Twist_net = theta_apex(CCW) - theta_base(CW)"
          frontierTitle="Torrent-Guasp HVMB & Optional Exploratory Scalar Vortex"
          frontierBody="Francisco Torrent-Guasp’s anatomical dissection unfolds the continuous biventricular myocardium into a single folded band (Right Basal -> Left Basal -> Descending -> Ascending) linking pulmonary and aortic fibrous roots, with Gerald Buckberg’s model linking residual ascending-band recoil to active IVR diastolic suction. As an optional exploratory overlay (toggled off by default and explicitly tagged EXPLORATORY), Oschman & Oschman (2015) speculate that counter-wound +/-60° helical depolarization currents partially cancel far-field vectors in a caduceus-like geometry."
          frontierCitation="Poveda F, Gil D, Marti E et al. (2013), Rev Esp Cardiol 66(10):782-790 · Torrent-Guasp et al. (2001), J Thorac Cardiovasc Surg · Buckberg (2002)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
