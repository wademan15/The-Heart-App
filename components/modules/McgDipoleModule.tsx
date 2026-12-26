import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { McgIntuitiveBento } from './mcg/McgIntuitiveBento';
import { McgEmpiricalBento } from './mcg/McgEmpiricalBento';
import {
  buildMcgIntuitiveCoaching,
  computeMcgIntuitiveSummary
} from './mcg/mcgIntuitiveCanvas';
import { Magnet } from 'lucide-react';
import { ModuleWrapper, ModuleFocusContext } from '../ModuleWrapper';
import type { ThreeSceneHandles } from '../shared/ThreeStage';
import type { CanvasDrawContext } from '../shared/CanvasStage';
import { GlobalLensContext } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { BreathPhase } from '../../types';
import { audioArbiter } from '../../services/audioArbiter';
import { useDockedBreathSnapshot } from '../../services/breathSessionBridge';
import { glide, traceMonotoneSpline } from '../../services/superfluidSpectrum';
import {
  AccSample,
  CHART_PAD,
  CM_PER_UNIT,
  ECG_STALE_MS,
  EcgDipoleFrame,
  EcgSample,
  HEART_AXIS_TILT_RAD,
  KNEE_CM,
  McgExplorerMode,
  McgMotionMode,
  PROBE_MAX_CM,
  PROBE_MIN_CM,
  R0_CM,
  REF_BPM,
  REF_CARRIER_AMP_MV,
  SENSORS,
  X_LOG_MAX,
  X_LOG_MIN,
  X_TICKS_COMPACT,
  X_TICKS_WIDE,
  Y_LOG_MAX,
  Y_TICKS,
  bentovBoundaryPct,
  buildEcgVectorLoop,
  buildSyntheticVectorLoop,
  chartCmForX,
  chartXForCm,
  chartYForFt,
  chartYForPct,
  computeDipoleMetrics,
  computeRespiratoryAxisTiltRad,
  evaluateMcgSqiGate,
  extractEcgDipoleFrame,
  fieldAtPt,
  formatField,
  maxDetectCm,
  mcgWaveform,
  resolveMcgSignalSource
} from '../../services/mcg_dipoleDsp';
import { mcgDipoleAudio } from '../../services/mcg_dipoleAudio';

interface McgDipoleModuleProps {
  id: string;
  index: number;
  bpm: number;
  carrierAmpMv: number;
  coherenceScore: number;
  /** Optional live raw ECG ring buffer ({ i: ms, v: mV }) for forward Biot-Savart dipole modeling. */
  ecgBuffer?: React.MutableRefObject<EcgSample[]>;
  /** Optional live 3-axis ACC ring buffer ({ t, x, y, z }) for respiratory dipole axis tilt. */
  accBuffer?: React.MutableRefObject<AccSample[]>;
  /** Live respiratory rate (breaths/min) for diaphragmatic cardiac axis modulation. */
  respRate?: number;
  /** Optional mechanical chest respiratory rate from ACC (preferred when present). */
  chestRespBpm?: number;
  /** Optional flag indicating active 3-axis thoracic accelerometer stream. */
  isAccActive?: boolean;
  /** Optional SQI epoch rejection flag from central sanitizer. */
  epochRejected?: boolean;
  /** Optional beat artifact fraction (0..1) from central sanitizer; >0.20 activates SQI hold. */
  artifactRate?: number;
  /** Optional live hardware connection status. */
  isConnected?: boolean;
  /** Optional simulation mode flag (never labeled as measured hardware). */
  isSimulating?: boolean;
  /** Optional linked central Breath Pacer state (no duplicate internal pacer). */
  pacerState?: {
    phase: BreathPhase;
    progress: number;
    timeLeft: number;
    totalProgress: number;
  };
  /** Optional flag indicating whether the central Breath Pacer is currently running. */
  isPacerRunning?: boolean;
  /** Optional jump handler to open the unified central Breath Pacer. */
  onOpenBreathPacer?: () => void;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

const SUP: Record<string, string> = {
  '-': '⁻',
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹'
};
const sup = (n: number): string =>
  String(n)
    .split('')
    .map(c => SUP[c] ?? c)
    .join('');

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

const TRACE_WINDOW_SEC = 4;
const TRACE_COLS = 180;
const LOOP_VERTS = 97;
const CHART_CURVE_POINTS = 96;

const EMPTY_ECG_FRAME: EcgDipoleFrame = {
  valid: false,
  sampleCount: 0,
  lastI: -1,
  meanV: 0,
  maxAbs: 0.2,
  envelope: 0,
  estimatedRWaveMv: 0,
  traceCount: 0
};

export const McgDipoleModule: React.FC<McgDipoleModuleProps> = ({
  id,
  index,
  bpm,
  carrierAmpMv,
  coherenceScore: _coherenceScore,
  ecgBuffer,
  accBuffer,
  respRate = 0,
  chestRespBpm,
  isAccActive = false,
  epochRejected = false,
  artifactRate = 0,
  isConnected,
  isSimulating = false,
  pacerState,
  isPacerRunning = false,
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
  const lens: 'INTUITIVE' | 'CLASSICAL' = globalLens === 'INTUITIVE' ? 'INTUITIVE' : 'CLASSICAL';
  const plain = lens === 'INTUITIVE';

  const dockedBreath = useDockedBreathSnapshot();
  const pacerActive = Boolean(dockedBreath?.isRunning || isPacerRunning);
  const dockedOrbScaleRef = useRef<number | null>(null);
  dockedOrbScaleRef.current =
    dockedBreath?.isRunning && Number.isFinite(dockedBreath.orbScale)
      ? dockedBreath.orbScale
      : isPacerRunning && pacerState
        ? pacerState.phase === 'Inhale'
          ? 0.28 + 0.72 * pacerState.progress
          : pacerState.phase === 'Hold (Full)'
            ? 1.0
            : pacerState.phase === 'Exhale'
              ? 1.0 - 0.72 * pacerState.progress
              : 0.28
        : null;

  const [explorerMode, setExplorerMode] = useState<McgExplorerMode>('MCG_DIPOLE');
  const [probeCm, setProbeCm] = useState<number>(KNEE_CM);
  const [motion, setMotion] = useState<McgMotionMode>(() => (prefersReducedMotion() ? 'STILL' : 'CALM'));
  const [showVectorLoop, setShowVectorLoop] = useState(false);
  const [hoverCm, setHoverCm] = useState<number | null>(null);
  const [audioActive, setAudioActive] = useState<boolean>(() => mcgDipoleAudio.isActive());
  const [masterMuted, setMasterMuted] = useState<boolean>(() => audioArbiter.isMuted());
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [ecgStreamUi, setEcgStreamUi] = useState<{ count: number; fresh: boolean; tiltSource: string }>({
    count: 0,
    fresh: false,
    tiltSource: 'NONE'
  });

  const draggingRef = useRef(false);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flashAudioNotice = useCallback((msg: string) => {
    setAudioNotice(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => {
      noticeTimerRef.current = null;
      setAudioNotice(null);
    }, 3600);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // Subscribe to native audio engine & AudioArbiter master mute (zero UI desync)
  useEffect(() => mcgDipoleAudio.subscribe(setAudioActive), []);
  useEffect(() => audioArbiter.subscribeMute(setMasterMuted), []);

  // Stop audio and speech immediately whenever hidden, powered off, or unmounted
  useEffect(() => {
    if (isHidden || !isPowered) {
      mcgDipoleAudio.stop();
    }
  }, [isHidden, isPowered]);
  useEffect(() => () => mcgDipoleAudio.stop(), []);

  // SQI Protection (epochRejected or artifactRate > 20%)
  const sqiGate = useMemo(
    () => evaluateMcgSqiGate({ epochRejected, artifactRate }),
    [epochRejected, artifactRate]
  );

  // Hold last clean R-wave amplitude during SQI gating so motion/contact spikes never distort modeled B(r)
  const lastCleanCarrierMvRef = useRef<number>(
    Number.isFinite(carrierAmpMv) && carrierAmpMv > 0.1 ? carrierAmpMv : REF_CARRIER_AMP_MV
  );
  const prevSourceKeyRef = useRef<string>(`${String(isConnected)}|${String(isSimulating)}`);

  // Clock-agnostic ECG stream liveness + cached DSP frame (zero per-frame array scans)
  const ecgLivenessRef = useRef({ lastI: -1, lastChangeMs: 0, fresh: false });
  const ecgCacheRef = useRef<{
    lastLen: number;
    lastI: number;
    frame: EcgDipoleFrame;
    traceY: Float32Array;
    traceX: Float32Array;
    tracePy: Float32Array;
    needsSyntheticLoopReset: boolean;
  }>({
    lastLen: 0,
    lastI: -1,
    frame: EMPTY_ECG_FRAME,
    traceY: new Float32Array(TRACE_COLS),
    traceX: new Float32Array(TRACE_COLS),
    tracePy: new Float32Array(TRACE_COLS),
    needsSyntheticLoopReset: false
  });
  const traceSweepRef = useRef({
    buf: new Float32Array(TRACE_COLS),
    lastIdx: -1,
    lastNowMs: 0
  });
  const ecgBufRef = useRef(ecgBuffer);
  ecgBufRef.current = ecgBuffer;
  const accBufRef = useRef(accBuffer);
  accBufRef.current = accBuffer;

  const resetStreamCaches = useCallback(() => {
    ecgLivenessRef.current = { lastI: -1, lastChangeMs: 0, fresh: false };
    const cache = ecgCacheRef.current;
    cache.lastLen = 0;
    cache.lastI = -1;
    cache.frame = EMPTY_ECG_FRAME;
    cache.traceY.fill(0);
    cache.needsSyntheticLoopReset = true;
    traceSweepRef.current.buf.fill(0);
    traceSweepRef.current.lastIdx = -1;
    traceSweepRef.current.lastNowMs = 0;
  }, []);

  // Reset all cached stream buffers on source switch, explicit disconnect, or power-off
  useEffect(() => {
    const nextKey = `${String(isConnected)}|${String(isSimulating)}`;
    if (prevSourceKeyRef.current !== nextKey) {
      prevSourceKeyRef.current = nextKey;
      resetStreamCaches();
      lastCleanCarrierMvRef.current = REF_CARRIER_AMP_MV;
      setEcgStreamUi({ count: 0, fresh: false, tiltSource: 'NONE' });
    }
    if ((isConnected === false && !isSimulating) || !isPowered) {
      resetStreamCaches();
      lastCleanCarrierMvRef.current = REF_CARRIER_AMP_MV;
      setEcgStreamUi(prev => (prev.count === 0 && !prev.fresh ? prev : { count: 0, fresh: false, tiltSource: 'NONE' }));
    }
  }, [isConnected, isSimulating, isPowered, resetStreamCaches]);

  const sampleEcgCached = useCallback(() => {
    const buf = ecgBufRef.current?.current;
    const now = performance.now();
    const liveSt = ecgLivenessRef.current;
    const cache = ecgCacheRef.current;

    // Empty-buffer reset: immediately clear stale waveforms & 3D loop when input buffer empties
    if (!buf || buf.length === 0) {
      if (cache.lastLen > 0 || liveSt.fresh || liveSt.lastI !== -1) {
        resetStreamCaches();
      }
      return {
        fresh: false,
        count: 0,
        frame: EMPTY_ECG_FRAME,
        buf: null as EcgSample[] | null
      };
    }

    const n = buf.length;
    const latestI = Number.isFinite(buf[n - 1].i) ? buf[n - 1].i : -1;
    if (latestI !== liveSt.lastI) {
      liveSt.lastI = latestI;
      liveSt.lastChangeMs = now;
    }
    liveSt.fresh = liveSt.lastChangeMs > 0 && now - liveSt.lastChangeMs < ECG_STALE_MS;

    if (!liveSt.fresh) {
      if (cache.frame.valid) {
        cache.frame = EMPTY_ECG_FRAME;
        cache.lastLen = 0;
        cache.lastI = -1;
        cache.needsSyntheticLoopReset = true;
      }
      return { fresh: false, count: n, frame: EMPTY_ECG_FRAME, buf: null as EcgSample[] | null };
    }

    // Recompute detrended ECG dipole frame ONLY when a new ECG packet has arrived
    if (n !== cache.lastLen || latestI !== cache.lastI) {
      cache.lastLen = n;
      cache.lastI = latestI;
      cache.frame = extractEcgDipoleFrame(buf, cache.traceY, TRACE_COLS);
    }

    return {
      fresh: liveSt.fresh,
      count: n,
      frame: cache.frame,
      buf: cache.frame.valid ? buf : null
    };
  }, [resetStreamCaches]);

  // Effective respiratory rate: prefer ACC-derived chestRespBpm, then respRate, then docked pacer rate
  const effectiveRespRate = useMemo(() => {
    if (typeof chestRespBpm === 'number' && Number.isFinite(chestRespBpm) && chestRespBpm > 3 && chestRespBpm < 35) {
      return chestRespBpm;
    }
    if (Number.isFinite(respRate) && respRate > 3 && respRate < 35) {
      return respRate;
    }
    if (dockedBreath?.isRunning && typeof dockedBreath.rateBpm === 'number' && dockedBreath.rateBpm > 3) {
      return dockedBreath.rateBpm;
    }
    return 0;
  }, [chestRespBpm, respRate, dockedBreath]);

  // Stream liveness poll (strictly paused when isHidden || !isPowered)
  useEffect(() => {
    if (isHidden || !isPowered) return;
    const poll = () => {
      const { fresh, count } = sampleEcgCached();
      const tilt = computeRespiratoryAxisTiltRad({
        acc: accBufRef.current?.current,
        respRateBpm: effectiveRespRate,
        breathPhaseRad: 0,
        dockedOrbScale: dockedOrbScaleRef.current
      });
      setEcgStreamUi(prev =>
        prev.fresh === fresh && prev.count === count && prev.tiltSource === tilt.source
          ? prev
          : { count, fresh, tiltSource: tilt.source }
      );
    };
    poll();
    const timer = window.setInterval(poll, 750);
    return () => window.clearInterval(timer);
  }, [isHidden, isPowered, sampleEcgCached, effectiveRespRate]);

  // Resolve honest input source & warmup state
  const signalSource = useMemo(
    () =>
      resolveMcgSignalSource({
        isConnected,
        isSimulating,
        ecgSampleCount: ecgStreamUi.count,
        ecgFresh: ecgStreamUi.fresh,
        bpm
      }),
    [isConnected, isSimulating, ecgStreamUi.count, ecgStreamUi.fresh, bpm]
  );

  // Update clean R-wave amplitude only when signal is clean & not reference-idle
  const effectiveCarrierAmpMv = useMemo(() => {
    if (signalSource.mode === 'REFERENCE' || signalSource.mode === 'HR_ONLY') {
      return REF_CARRIER_AMP_MV;
    }
    if (!sqiGate.gated && Number.isFinite(carrierAmpMv) && carrierAmpMv > 0.1) {
      lastCleanCarrierMvRef.current = carrierAmpMv;
      return carrierAmpMv;
    }
    return lastCleanCarrierMvRef.current;
  }, [signalSource.mode, sqiGate.gated, carrierAmpMv]);

  const dipole = useMemo(
    () => computeDipoleMetrics(probeCm, effectiveCarrierAmpMv),
    [probeCm, effectiveCarrierAmpMv]
  );
  const {
    b0Pt,
    fieldPt,
    fieldFt,
    formatted: fmt,
    probeIn,
    sensorReach,
    detectingHere,
    vsMeg,
    earthLog,
    phoneRatioLog
  } = dipole;

  const ecgLiveActive = signalSource.mode === 'LIVE_ECG';

  /* ---------------- Shared beat clock (3D + synthetic sweep trace) ---------------- */
  const beatClockRef = useRef({ startMs: 0, rrSec: 60 / REF_BPM });
  const bpmRef = useRef(signalSource.effectiveBpm);
  bpmRef.current = signalSource.effectiveBpm;

  const secondsSinceBeat = useCallback((nowMs: number) => {
    const clock = beatClockRef.current;
    if (!clock.startMs) clock.startMs = nowMs;
    let t = (nowMs - clock.startMs) / 1000;
    let guard = 0;
    while (t >= clock.rrSec && guard++ < 50) {
      clock.startMs += clock.rrSec * 1000;
      t -= clock.rrSec;
      clock.rrSec = 60 / Math.max(30, Math.min(220, bpmRef.current));
    }
    if (guard >= 50) {
      clock.startMs = nowMs;
      t = 0;
    }
    return t;
  }, []);

  /* ---------------- Live refs for 3D scene ---------------- */
  const live3DRef = useRef({
    explorerMode,
    probeCm,
    motion,
    showVectorLoop,
    b0Pt,
    fieldFt,
    respRate: effectiveRespRate,
    sqiGated: sqiGate.gated,
    signalMode: signalSource.mode
  });
  live3DRef.current = {
    explorerMode: plain ? 'MCG_DIPOLE' : explorerMode,
    probeCm,
    motion,
    showVectorLoop,
    b0Pt,
    fieldFt,
    respRate: effectiveRespRate,
    sqiGated: sqiGate.gated,
    signalMode: signalSource.mode
  };

  // Sync audio parameters immediately when probe distance or mode changes while active
  useEffect(() => {
    if (audioActive && !masterMuted) {
      mcgDipoleAudio.update(fieldFt, 0.35, explorerMode);
    }
  }, [audioActive, masterMuted, fieldFt, explorerMode]);

  const handleInit3D = ({ scene, camera, controls }: ThreeSceneHandles) => {
    const world = new THREE.Group();
    scene.add(world);

    /* ===== GROUP 1: Tilted cardiac dipole + true-scale distance rings ===== */
    const dipoleGroup = new THREE.Group();
    world.add(dipoleGroup);

    const heartGroup = new THREE.Group();
    heartGroup.rotation.z = HEART_AXIS_TILT_RAD;
    dipoleGroup.add(heartGroup);

    // Heart ~12 cm across -> radius 6 cm
    const heartCore = new THREE.Mesh(
      new THREE.IcosahedronGeometry(6 / CM_PER_UNIT, 3),
      new THREE.MeshPhysicalMaterial({
        color: 0xf43f5e,
        emissive: 0xbe123c,
        emissiveIntensity: 0.45,
        roughness: 0.3,
        metalness: 0.2,
        clearcoat: 0.8
      })
    );
    heartGroup.add(heartCore);

    // Dipolar field lines r = L * sin^2(theta) around the tilted heart axis
    const innerMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.3,
      transparent: true,
      opacity: 0.8,
      roughness: 0.35
    });
    const outerMat = new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x0891b2,
      emissiveIntensity: 0.3,
      transparent: true,
      opacity: 0.5,
      roughness: 0.35
    });
    const loopCount = 12;
    for (let i = 0; i < loopCount; i++) {
      const phi = (i / loopCount) * Math.PI * 2;
      for (const L of [1.15, 1.85]) {
        const pts: THREE.Vector3[] = [];
        for (let s = 1; s <= 35; s++) {
          const theta = (s / 36) * Math.PI;
          const r = L * Math.sin(theta) * Math.sin(theta);
          pts.push(
            new THREE.Vector3(
              r * Math.sin(theta) * Math.cos(phi),
              r * Math.cos(theta),
              r * Math.sin(theta) * Math.sin(phi)
            )
          );
        }
        const tube = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 44, L > 1.5 ? 0.011 : 0.016, 6, false),
          L > 1.5 ? outerMat : innerMat
        );
        heartGroup.add(tube);
      }
    }

    // Heart vector arrow (base -> apex), length eases with beat envelope
    const arrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, -1, 0),
      new THREE.Vector3(0, 0, 0),
      0.6,
      0xfda4af,
      0.12,
      0.07
    );
    heartGroup.add(arrow);

    // Vector-MCG 1D ECG phase-space loop (clean fallback restored when ECG clears)
    const loopPosArr = new Float32Array(LOOP_VERTS * 3);
    buildSyntheticVectorLoop(loopPosArr, LOOP_VERTS);
    const vectorLoopGeo = new THREE.BufferGeometry();
    vectorLoopGeo.setAttribute('position', new THREE.BufferAttribute(loopPosArr, 3).setUsage(THREE.DynamicDrawUsage));
    const vectorLoopMat = new THREE.LineBasicMaterial({ color: 0xfda4af, transparent: true, opacity: 0.62 });
    const vectorLoop = new THREE.Line(vectorLoopGeo, vectorLoopMat);
    heartGroup.add(vectorLoop);

    // Untilted horizontal reference rings (radius 1 -> scaled to cm)
    const circleGeo = (() => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 128; i++) {
        const a = (i / 128) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));
      }
      return new THREE.BufferGeometry().setFromPoints(pts);
    })();
    const makeRing = (color: number, opacity: number, radiusCm: number) => {
      const ring = new THREE.Line(
        circleGeo.clone(),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity })
      );
      ring.scale.setScalar(radiusCm / CM_PER_UNIT);
      dipoleGroup.add(ring);
      return ring;
    };
    makeRing(0xfb7185, 0.6, R0_CM); // anterior chest wall
    makeRing(0xf59e0b, 0.65, KNEE_CM); // Bentov 4 in knee
    const sensorRings = SENSORS.map(s => ({ spec: s, ring: makeRing(s.hex, 0.4, 10) }));

    // True-scale translucent probe shell
    const probeShell = new THREE.Mesh(
      new THREE.SphereGeometry(1, 28, 20),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, wireframe: true, transparent: true, opacity: 0.16 })
    );
    dipoleGroup.add(probeShell);

    /* ===== GROUP 2: Transverse EM (E perp B) vs. curl-free potential (A, Phi) ===== */
    const waveGroup = new THREE.Group();
    waveGroup.visible = false;
    world.add(waveGroup);

    const axis = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, 4.8, 10),
      new THREE.MeshBasicMaterial({ color: 0x64748b })
    );
    axis.rotation.z = Math.PI / 2;
    waveGroup.add(axis);

    const waveSegments = 36;
    const eBars: THREE.Mesh[] = [];
    const bBars: THREE.Mesh[] = [];
    const barGeo = new THREE.CylinderGeometry(0.018, 0.018, 1, 8);
    const eMat = new THREE.MeshStandardMaterial({ color: 0x06b6d4, emissive: 0x06b6d4, emissiveIntensity: 0.5 });
    const bMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.5 });
    for (let i = 0; i < waveSegments; i++) {
      const x = -2.2 + (i / (waveSegments - 1)) * 4.4;
      const eBar = new THREE.Mesh(barGeo, eMat);
      eBar.position.set(x, 0, 0);
      waveGroup.add(eBar);
      eBars.push(eBar);
      const bBar = new THREE.Mesh(barGeo, bMat);
      bBar.rotation.x = Math.PI / 2;
      bBar.position.set(x, 0, 0);
      waveGroup.add(bBar);
      bBars.push(bBar);
    }

    const abTorus = new THREE.Mesh(
      new THREE.TorusGeometry(0.75, 0.09, 18, 48),
      new THREE.MeshPhysicalMaterial({
        color: 0x10b981,
        emissive: 0x059669,
        emissiveIntensity: 0.45,
        roughness: 0.25,
        metalness: 0.7
      })
    );
    abTorus.position.set(0, -1.25, 0);
    abTorus.rotation.x = Math.PI / 2.6;
    waveGroup.add(abTorus);

    /* ===== Per-frame state ===== */
    let env = 0.3;
    let shellR = live3DRef.current.probeCm / CM_PER_UNIT;
    let wavePhase = 0;
    let respPhase = 0;
    let smoothRespTilt = 0;
    let lastFrameTargetDist = -1;
    let framing = false;
    let lastVectorLoopI = -1;
    let vectorLoopIsLive = false;
    let lastAudioSyncMs = 0;
    const baseDist = camera.position.distanceTo(controls.target);
    const tmp = new THREE.Vector3();

    return {
      onFrame: (dt: number) => {
        const s = live3DRef.current;
        const calm = s.motion === 'CALM';
        dipoleGroup.visible = s.explorerMode === 'MCG_DIPOLE';
        waveGroup.visible = s.explorerMode === 'WAVE_PHYSICS';

        if (calm) world.rotation.y += dt * 0.06;

        if (s.explorerMode === 'MCG_DIPOLE') {
          const { fresh: hasEcg, frame: ecgFrame, buf: ecgBuf } = sampleEcgCached();
          const cache = ecgCacheRef.current;

          let target = 0.28;
          if (calm) {
            if (s.sqiGated) {
              // Hold calm damped baseline while SQI is gated so artifact spikes do not flash the dipole
              target = 0.25;
            } else if (hasEcg && ecgFrame.valid && ecgBuf) {
              target = ecgFrame.envelope;

              // Update 3D phase-space loop ONLY when ECG packet advances (zero redundant copies)
              if (s.showVectorLoop && ecgFrame.lastI !== lastVectorLoopI) {
                const posAttr = vectorLoopGeo.getAttribute('position') as THREE.BufferAttribute;
                const ok = buildEcgVectorLoop(
                  ecgBuf,
                  ecgFrame.meanV,
                  ecgFrame.maxAbs,
                  posAttr.array as Float32Array,
                  LOOP_VERTS
                );
                if (ok) {
                  posAttr.needsUpdate = true;
                  lastVectorLoopI = ecgFrame.lastI;
                  vectorLoopIsLive = true;
                }
              }
            } else {
              const t = secondsSinceBeat(performance.now());
              target = Math.min(1, Math.abs(mcgWaveform(t)));
            }
          }

          // Restore clean synthetic QRS loop immediately if live ECG stopped or buffer cleared
          if ((!hasEcg || !ecgFrame.valid || cache.needsSyntheticLoopReset) && vectorLoopIsLive) {
            const posAttr = vectorLoopGeo.getAttribute('position') as THREE.BufferAttribute;
            buildSyntheticVectorLoop(posAttr.array as Float32Array, LOOP_VERTS);
            posAttr.needsUpdate = true;
            vectorLoopIsLive = false;
            lastVectorLoopI = -1;
            cache.needsSyntheticLoopReset = false;
          }

          env = THREE.MathUtils.damp(env, target, hasEcg && !s.sqiGated ? 11 : 6, dt);

          // Respiratory diaphragmatic cardiac axis tilt (+/- 5 deg)
          let targetTilt = 0;
          if (calm) {
            if (s.respRate > 3 && s.respRate < 35) {
              respPhase += dt * (s.respRate / 60) * Math.PI * 2;
            }
            const tiltRes = computeRespiratoryAxisTiltRad({
              acc: accBufRef.current?.current,
              respRateBpm: s.respRate,
              breathPhaseRad: respPhase,
              dockedOrbScale: dockedOrbScaleRef.current
            });
            targetTilt = tiltRes.tiltRad;
          }
          smoothRespTilt = THREE.MathUtils.damp(smoothRespTilt, targetTilt, 3, dt);
          heartGroup.rotation.z = HEART_AXIS_TILT_RAD + smoothRespTilt;

          heartCore.scale.setScalar(1 + env * 0.1);
          innerMat.emissiveIntensity = 0.2 + env * 0.45;
          outerMat.emissiveIntensity = 0.15 + env * 0.35;
          arrow.setLength(0.45 + env * 0.3, 0.12, 0.07);
          vectorLoop.visible = s.showVectorLoop && s.signalMode !== 'HR_ONLY'; // no ECG, no loop to show
          vectorLoopMat.opacity = 0.4 + env * 0.45;

          for (const { spec, ring } of sensorRings) {
            const reach = maxDetectCm(spec.floorPt, s.b0Pt);
            ring.visible = reach !== null && reach > R0_CM;
            if (reach) ring.scale.setScalar(Math.min(PROBE_MAX_CM * 1.5, reach) / CM_PER_UNIT);
          }

          const targetR = s.probeCm / CM_PER_UNIT;
          shellR = calm ? THREE.MathUtils.damp(shellR, targetR, 5, dt) : targetR;
          probeShell.scale.setScalar(shellR);

          // Auto-frame camera smoothly only while probe target changes so manual zoom still works
          const wantDist = Math.max(2.2, Math.min(13.5, Math.max(baseDist, targetR * 2.4)));
          if (Math.abs(wantDist - lastFrameTargetDist) > 1e-3) {
            lastFrameTargetDist = wantDist;
            framing = true;
          }
          if (framing) {
            tmp.copy(camera.position).sub(controls.target);
            const d = tmp.length();
            const next = calm ? THREE.MathUtils.damp(d, wantDist, 3, dt) : wantDist;
            tmp.setLength(next);
            camera.position.copy(controls.target).add(tmp);
            if (Math.abs(next - wantDist) < 0.01) framing = false;
          }
        } else {
          wavePhase += dt * (calm ? 0.7 : 0);
          for (let i = 0; i < waveSegments; i++) {
            const phase = (i / waveSegments) * Math.PI * 4 - wavePhase;
            const sn = Math.sin(phase);
            const len = Math.max(0.03, Math.abs(sn) * 0.95);
            eBars[i].scale.set(1, len, 1);
            eBars[i].position.y = (sn >= 0 ? 1 : -1) * (len / 2);
            bBars[i].scale.set(1, len, 1);
            bBars[i].position.z = (sn >= 0 ? 1 : -1) * (len / 2);
          }
          if (calm) abTorus.rotation.z += dt * 0.12;
        }

        // Throttle audio timbre updates to ~15 Hz when opt-in probe drone is active
        const nowMs = performance.now();
        if (mcgDipoleAudio.isActive() && nowMs - lastAudioSyncMs >= 65) {
          lastAudioSyncMs = nowMs;
          mcgDipoleAudio.update(s.fieldFt, env, s.explorerMode);
        }
      },
      onDispose: () => {
        circleGeo.dispose();
        vectorLoopGeo.dispose();
      }
    };
  };

  /* ---------------- 60 fps Live MCG Trace (monotone spline + cached ECG DSP) ---------------- */
  const traceLiveRef = useRef({
    fieldPt,
    isDarkMode,
    lens,
    motion,
    sqiGated: sqiGate.gated,
    signalMode: signalSource.mode,
    isSimulated: signalSource.isSimulated,
    warmupPct: signalSource.warmupPct
  });
  traceLiveRef.current = {
    fieldPt,
    isDarkMode,
    lens,
    motion,
    sqiGated: sqiGate.gated,
    signalMode: signalSource.mode,
    isSimulated: signalSource.isSimulated,
    warmupPct: signalSource.warmupPct
  };

  const drawTrace = useCallback(
    ({ ctx, width: w, height: h }: CanvasDrawContext) => {
      const st = traceLiveRef.current;
      const dark = st.isDarkMode;
      const { fresh: hasEcg, frame: ecgFrame } = sampleEcgCached();
      const cache = ecgCacheRef.current;

      ctx.clearRect(0, 0, w, h);

      // Subtle zero-line baseline
      const mid = h * 0.64;
      const amp = h * 0.44;
      ctx.strokeStyle = dark ? 'rgba(148,163,184,0.18)' : 'rgba(71,85,105,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, mid);
      ctx.lineTo(w, mid);
      ctx.stroke();

      const liveColor = st.sqiGated
        ? dark
          ? '#f59e0b'
          : '#b45309'
        : dark
          ? '#10b981'
          : '#047857';
      const synthColor = dark ? '#22d3ee' : '#0e7490';

      if (hasEcg && ecgFrame.valid && ecgFrame.traceCount >= 2) {
        // Cached extremum-preserving forward ECG -> dipole trace rendered with monotone cubic spline
        const count = ecgFrame.traceCount;
        const xs = cache.traceX;
        const ys = cache.tracePy;
        const traceY = cache.traceY;
        const invDenom = 1 / Math.max(1, count - 1);
        for (let k = 0; k < count; k++) {
          xs[k] = k * invDenom * w;
          ys[k] = mid - traceY[k] * amp;
        }

        // Soft vertical area fill
        const fillGrad = ctx.createLinearGradient(0, 0, 0, h);
        fillGrad.addColorStop(0, st.sqiGated ? 'rgba(245,158,11,0.18)' : 'rgba(16,185,129,0.20)');
        fillGrad.addColorStop(1, 'rgba(16,185,129,0.0)');
        ctx.beginPath();
        ctx.moveTo(xs[0], mid);
        traceMonotoneSpline(ctx, xs, ys, count, true);
        ctx.lineTo(xs[count - 1], mid);
        ctx.closePath();
        ctx.fillStyle = fillGrad;
        ctx.fill();

        // Crisp 60 fps monotone spline stroke
        ctx.strokeStyle = liveColor;
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        traceMonotoneSpline(ctx, xs, ys, count);
        ctx.stroke();

        // Phosphor tip dot at leading edge
        ctx.fillStyle = liveColor;
        ctx.beginPath();
        ctx.arc(xs[count - 1], ys[count - 1], 2.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (st.signalMode === 'HR_ONLY') {
        // Beat times say nothing about the shape of the pulse, so the line stays flat
        ctx.strokeStyle = synthColor;
        ctx.globalAlpha = 0.4;
        ctx.beginPath();
        ctx.moveTo(0, mid);
        ctx.lineTo(w, mid);
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else {
        // Smooth 60 fps beat-locked synthetic sweep with continuous per-column evaluation (zero stepping)
        const now = performance.now();
        const tr = traceSweepRef.current;
        const stepMs = (TRACE_WINDOW_SEC * 1000) / TRACE_COLS;

        if (st.motion === 'CALM') {
          const idx = Math.floor((((now / 1000) % TRACE_WINDOW_SEC) / TRACE_WINDOW_SEC) * TRACE_COLS);
          if (tr.lastIdx < 0 || now - tr.lastNowMs > 1200) {
            // Prime one clean window on first draw / resume
            for (let k = 0; k < TRACE_COLS; k++) {
              const offsetCols = (idx - k + TRACE_COLS) % TRACE_COLS;
              const sampleTime = now - offsetCols * stepMs;
              const rrSec = 60 / Math.max(30, Math.min(220, bpmRef.current));
              const phase = ((sampleTime / 1000) % rrSec + rrSec) % rrSec;
              tr.buf[k] = mcgWaveform(phase);
            }
            tr.lastIdx = idx;
            tr.lastNowMs = now;
          } else {
            const steps = (idx - tr.lastIdx + TRACE_COLS) % TRACE_COLS;
            const currentBeatT = secondsSinceBeat(now);
            const rrSec = beatClockRef.current.rrSec;
            if (steps > 0) {
              for (let s = 1; s <= steps; s++) {
                const col = (tr.lastIdx + s) % TRACE_COLS;
                const ageSec = ((steps - s) * stepMs) / 1000;
                const beatT = ((currentBeatT - ageSec) % rrSec + rrSec) % rrSec;
                tr.buf[col] = mcgWaveform(beatT);
              }
              tr.lastIdx = idx;
            } else {
              tr.buf[idx] = mcgWaveform(currentBeatT);
            }
            tr.lastNowMs = now;
          }
        } else if (tr.lastIdx < 0) {
          // Static single-beat preview when motion is STILL
          const rrSec = 60 / Math.max(30, Math.min(220, bpmRef.current));
          for (let k = 0; k < TRACE_COLS; k++) {
            const tSec = (k / TRACE_COLS) * TRACE_WINDOW_SEC;
            tr.buf[k] = mcgWaveform(tSec % rrSec);
          }
          tr.lastIdx = TRACE_COLS - 1;
        }

        const headIdx = Math.max(0, tr.lastIdx);
        const gap = st.motion === 'CALM' ? 7 : 0;
        const xs = cache.traceX;
        const ys = cache.tracePy;
        const invDenom = 1 / Math.max(1, TRACE_COLS - 1);

        // Draw contiguous monotone-spline segments skipping the sweep-erase gap
        let segLen = 0;
        const flushSegment = () => {
          if (segLen < 2) {
            segLen = 0;
            return;
          }
          ctx.strokeStyle = synthColor;
          ctx.lineWidth = 1.7;
          ctx.beginPath();
          traceMonotoneSpline(ctx, xs, ys, segLen);
          ctx.stroke();
          segLen = 0;
        };

        for (let k = 0; k < TRACE_COLS; k++) {
          const ahead = (k - headIdx + TRACE_COLS) % TRACE_COLS;
          if (gap > 0 && ahead > 0 && ahead <= gap) {
            flushSegment();
            continue;
          }
          xs[segLen] = k * invDenom * w;
          ys[segLen] = mid - tr.buf[k] * amp;
          segLen++;
        }
        flushSegment();

        if (st.motion === 'CALM') {
          const hx = headIdx * invDenom * w;
          const hy = mid - tr.buf[headIdx] * amp;
          ctx.fillStyle = synthColor;
          ctx.beginPath();
          ctx.arc(hx, hy, 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Responsive high-contrast overlay readout pill (never clips on narrow screens)
      const pf = formatField(st.fieldPt);
      const compact = w < 380;
      const sourceTag = st.sqiGated
        ? st.lens === 'INTUITIVE'
          ? 'holding steady'
          : 'SQI hold'
        : hasEcg && ecgFrame.valid
          ? st.isSimulated
            ? st.lens === 'INTUITIVE' ? 'Demo pulse' : 'sim ECG model'
            : st.lens === 'INTUITIVE' ? 'Live heartbeat pulse' : 'live ECG model'
          : st.signalMode === 'WARMING_UP'
            ? `warming up ${st.warmupPct}%`
            : st.signalMode === 'HR_ONLY'
              ? st.lens === 'INTUITIVE' ? 'Needs a chest strap ECG' : 'no ECG'
              : st.lens === 'INTUITIVE' ? 'Reference pulse' : '1.15 mV ref';

      const labelText =
        st.lens === 'INTUITIVE'
          ? sourceTag
          : `${compact ? 'Peak B' : 'Modeled R peak'} ≈ ${pf.value} ${pf.unit} · ${sourceTag}`;

      ctx.font = '10px "JetBrains Mono", monospace';
      const textW = ctx.measureText(labelText).width;
      const pillW = Math.min(w - 10, textW + 12);
      ctx.fillStyle = dark ? 'rgba(7,10,17,0.84)' : 'rgba(255,255,255,0.9)';
      ctx.fillRect(4, 3, pillW, 16);
      ctx.strokeStyle = dark ? 'rgba(51,65,85,0.65)' : 'rgba(203,213,225,0.9)';
      ctx.lineWidth = 1;
      ctx.strokeRect(4, 3, pillW, 16);
      ctx.fillStyle = dark ? '#cbd5e1' : '#1e293b';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, 10, 11.5);
    },
    [sampleEcgCached, secondsSinceBeat]
  );

  /* ---------------- 60 fps Fluid Log-Log Attenuation Chart (cached curves + spline) ---------------- */
  const chartAnimRef = useRef({
    displayB0: b0Pt,
    displayProbeCm: probeCm,
    cachedKey: '',
    xs: new Float32Array(CHART_CURVE_POINTS),
    yField: new Float32Array(CHART_CURVE_POINTS),
    yBentov: new Float32Array(CHART_CURVE_POINTS)
  });
  const chartLiveRef = useRef({
    isDarkMode,
    b0Pt,
    probeCm,
    hoverCm,
    lens,
    motion
  });
  chartLiveRef.current = { isDarkMode, b0Pt, probeCm, hoverCm, lens, motion };

  const drawChart = useCallback(({ ctx, width: w, height: h, dt }: CanvasDrawContext) => {
    const st = chartLiveRef.current;
    const anim = chartAnimRef.current;
    const dark = st.isDarkMode;
    const isIntuitive = st.lens === 'INTUITIVE';

    // Glide smooth transitions in CALM mode; snap cleanly in STILL mode
    if (st.motion === 'CALM' && dt > 0) {
      anim.displayB0 = glide(anim.displayB0, st.b0Pt, 8, dt);
      anim.displayProbeCm = glide(anim.displayProbeCm, st.probeCm, 14, dt);
    } else {
      anim.displayB0 = st.b0Pt;
      anim.displayProbeCm = st.probeCm;
    }

    const smoothB0 = anim.displayB0;
    const smoothProbe = anim.displayProbeCm;

    // Theme-adaptive high-contrast palette
    const axisCol = dark ? '#94a3b8' : '#475569';
    const gridCol = dark ? 'rgba(100,116,139,0.2)' : 'rgba(71,85,105,0.16)';
    const fieldCol = dark ? '#06b6d4' : '#0e7490';
    const probeCol = dark ? '#22d3ee' : '#0284c7';
    const bentovCol = dark ? '#f59e0b' : '#b45309';

    ctx.clearRect(0, 0, w, h);
    ctx.font = '10px "JetBrains Mono", monospace';

    const plotL = CHART_PAD.l;
    const plotR = w - CHART_PAD.r;
    const plotT = CHART_PAD.t;
    const plotB = h - CHART_PAD.b;
    const plotW = Math.max(1, plotR - plotL);
    const plotH = Math.max(1, plotB - plotT);

    // Recompute spline point arrays ONLY when dimensions or smoothB0 meaningfully change
    const curveKey = `${w}|${h}|${smoothB0.toFixed(3)}`;
    if (anim.cachedKey !== curveKey) {
      anim.cachedKey = curveKey;
      const denom = CHART_CURVE_POINTS - 1;
      for (let i = 0; i < CHART_CURVE_POINTS; i++) {
        const cm = Math.pow(10, X_LOG_MIN + (i / denom) * (X_LOG_MAX - X_LOG_MIN));
        anim.xs[i] = chartXForCm(cm, w);
        anim.yField[i] = chartYForFt(fieldAtPt(cm, smoothB0) * 1000, h);
        anim.yBentov[i] = chartYForPct(bentovBoundaryPct(cm), h);
      }
    }

    // Y (field) grid + ticks
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const tick of Y_TICKS) {
      const y = chartYForFt(Math.pow(10, tick.log), h);
      ctx.strokeStyle = gridCol;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plotL, y);
      ctx.lineTo(plotR, y);
      ctx.stroke();
      ctx.fillStyle = axisCol;
      ctx.fillText(tick.label, plotL - 5, y);
    }

    // X (distance) grid + responsive non-overlapping ticks
    const xTicks = w < 360 ? X_TICKS_COMPACT : X_TICKS_WIDE;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const cm of xTicks) {
      const x = chartXForCm(cm, w);
      ctx.strokeStyle = gridCol;
      ctx.beginPath();
      ctx.moveTo(x, plotT);
      ctx.lineTo(x, plotB);
      ctx.stroke();
      ctx.fillStyle = axisCol;
      ctx.fillText(`${cm}cm`, x, plotB + 5);
    }

    // Right axis (Bentov boundary %)
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = bentovCol;
    for (const p of [0, 50, 100]) {
      ctx.fillText(`${p}%`, plotR + 5, chartYForPct(p, h));
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(plotL, plotT, plotW, plotH);
    ctx.clip();

    // Subtle shaded gradient under the 1/r^3 B(r) curve
    const fieldGrad = ctx.createLinearGradient(0, plotT, 0, plotB);
    fieldGrad.addColorStop(0, dark ? 'rgba(6,182,212,0.18)' : 'rgba(14,116,144,0.14)');
    fieldGrad.addColorStop(1, 'rgba(6,182,212,0.0)');
    ctx.beginPath();
    ctx.moveTo(anim.xs[0], plotB);
    traceMonotoneSpline(ctx, anim.xs, anim.yField, CHART_CURVE_POINTS, true);
    ctx.lineTo(anim.xs[CHART_CURVE_POINTS - 1], plotB);
    ctx.closePath();
    ctx.fillStyle = fieldGrad;
    ctx.fill();

    // Sensor detection floor lines + clean readable pills
    ctx.setLineDash([4, 4]);
    const compactLabels = w < 380;
    for (const s of SENSORS) {
      const ft = s.floorPt * 1000;
      if (Math.log10(ft) > Y_LOG_MAX) continue;
      const y = chartYForFt(ft, h);
      const col = dark ? s.color : s.lightColor;
      ctx.strokeStyle = col;
      ctx.globalAlpha = dark ? 0.72 : 0.82;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plotL, y);
      ctx.lineTo(plotR, y);
      ctx.stroke();
      ctx.globalAlpha = 1;

      const floorTxt = compactLabels
        ? s.shortName
        : isIntuitive
          ? `${s.shortName} threshold`
          : `${s.shortName} floor (${s.note})`;
      const lw = ctx.measureText(floorTxt).width + 8;
      ctx.fillStyle = dark ? 'rgba(7,10,17,0.82)' : 'rgba(248,250,252,0.88)';
      ctx.fillRect(plotR - lw - 2, y - 13, lw, 12);
      ctx.fillStyle = col;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(floorTxt, plotR - 6, y - 2);
    }

    // Bentov 10 cm knee guide
    ctx.strokeStyle = bentovCol;
    ctx.globalAlpha = dark ? 0.58 : 0.7;
    const kx = chartXForCm(KNEE_CM, w);
    ctx.beginPath();
    ctx.moveTo(kx, plotT);
    ctx.lineTo(kx, plotB);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Bentov Fig. 19 boundary curve (monotone spline, dashed amber)
    ctx.strokeStyle = bentovCol;
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    traceMonotoneSpline(ctx, anim.xs, anim.yBentov, CHART_CURVE_POINTS);
    ctx.stroke();
    ctx.setLineDash([]);

    // Modeled 1/r^3 B(r) curve (monotone spline, solid cyan)
    ctx.strokeStyle = fieldCol;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    traceMonotoneSpline(ctx, anim.xs, anim.yField, CHART_CURVE_POINTS);
    ctx.stroke();

    // Hover guide
    if (st.hoverCm !== null && Math.abs(st.hoverCm - st.probeCm) >= 1) {
      const hx = chartXForCm(st.hoverCm, w);
      ctx.strokeStyle = dark ? 'rgba(226,232,240,0.38)' : 'rgba(15,23,42,0.32)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, plotT);
      ctx.lineTo(hx, plotB);
      ctx.stroke();
    }

    // Active probe vertical cursor + glowing intersection marker
    const px = chartXForCm(smoothProbe, w);
    const py = chartYForFt(fieldAtPt(smoothProbe, smoothB0) * 1000, h);
    ctx.strokeStyle = probeCol;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px, plotT);
    ctx.lineTo(px, plotB);
    ctx.stroke();

    ctx.fillStyle = dark ? 'rgba(34,211,238,0.22)' : 'rgba(2,132,199,0.22)';
    ctx.beginPath();
    ctx.arc(px, py, 8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = probeCol;
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Responsive readout box (hover wins over probe; clamped inside plot bounds)
    const readCm = st.hoverCm ?? st.probeCm;
    const rf = formatField(fieldAtPt(readCm, smoothB0));
    const bPct = bentovBoundaryPct(readCm).toFixed(0);
    const text =
      w < 360
        ? `${readCm}cm · ${rf.value} ${rf.unit}`
        : isIntuitive
          ? `${readCm} cm away · est. ${rf.value} ${rf.unit}`
          : `${readCm} cm · ${rf.value} ${rf.unit} · Bentov ${bPct}%`;

    ctx.font = '10px "JetBrains Mono", monospace';
    const tw = Math.min(plotW - 4, ctx.measureText(text).width + 12);
    const desiredBx = chartXForCm(readCm, w) + 8;
    const bx = Math.max(plotL + 2, Math.min(plotR - tw - 2, desiredBx));
    ctx.fillStyle = dark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.95)';
    ctx.fillRect(bx, plotT + 2, tw, 18);
    ctx.strokeStyle = dark ? '#334155' : '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, plotT + 2, tw, 18);
    ctx.fillStyle = dark ? '#e2e8f0' : '#0f172a';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + 6, plotT + 11);
  }, []);

  const chartPointerCm = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return chartCmForX(e.clientX - rect.left, rect.width);
  };

  /* ---------------- Opt-in native audio controls (AudioArbiter + mute safe) ---------------- */
  const handleToggleAudio = useCallback(() => {
    if (mcgDipoleAudio.isActive()) {
      mcgDipoleAudio.stop();
      return;
    }
    if (audioArbiter.isMuted()) {
      flashAudioNotice(
        plain
          ? 'App sound is muted — unmute global audio first to hear the magnetic field probe.'
          : 'Master audio is muted — unmute global AudioArbiter to enable probe audio.'
      );
      return;
    }
    const ok = mcgDipoleAudio.start(fieldFt, explorerMode);
    if (!ok) {
      flashAudioNotice(
        plain
          ? 'Could not start audio while muted or blocked by browser.'
          : 'Audio start blocked by master mute or browser autoplay policy.'
      );
    }
  }, [fieldFt, explorerMode, flashAudioNotice, plain]);

  const handleSpeakProbe = useCallback(() => {
    if (audioArbiter.isMuted()) {
      flashAudioNotice(
        plain
          ? 'App sound is muted — unmute global audio to hear spoken readings.'
          : 'Master audio is muted — unmute AudioArbiter to speak probe readout.'
      );
      return;
    }
    const who =
      detectingHere.length === 0
        ? 'No current magnetometer could detect it at this distance.'
        : `Modeled above the floor of ${detectingHere.map(s => s.shortName).join(' and ')}.`;
    const sentence = `At ${probeCm} centimeters, the modeled cardiac magnetic field peaks near ${fmt.spoken}. ${who}`;
    mcgDipoleAudio.speakProbeReadout(fieldFt, sentence);
  }, [detectingHere, fieldFt, flashAudioNotice, fmt.spoken, plain, probeCm]);

  /* ---------------- Honest Provenance & Source Badges ---------------- */
  const sourceBadge = useMemo(() => {
    if (sqiGate.gated) {
      return {
        label: plain ? 'Noisy signal · holding clean scale' : `SQI Hold (${sqiGate.artifactPct}% art)`,
        tone: isDarkMode
          ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
          : 'border-amber-300 bg-amber-50 text-amber-800',
        dot: 'bg-amber-400'
      };
    }
    if (signalSource.mode === 'LIVE_ECG') {
      return signalSource.isSimulated
        ? {
            label: plain ? 'Model from Demo ECG' : 'Model · Simulated ECG',
            tone: isDarkMode
              ? 'border-violet-500/40 bg-violet-500/10 text-violet-300'
              : 'border-violet-300 bg-violet-50 text-violet-800',
            dot: 'bg-violet-400'
          }
        : {
            label: plain ? 'Model from Live ECG' : 'Model · Live 130 Hz ECG',
            tone: isDarkMode
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-emerald-300 bg-emerald-50 text-emerald-800',
            dot: 'bg-emerald-400'
          };
    }
    if (signalSource.mode === 'WARMING_UP') {
      return {
        label:
          signalSource.warmupPct > 0
            ? `${plain ? 'Warming up ECG' : 'ECG Warmup'} · ${signalSource.warmupPct}%`
            : plain
              ? 'Waiting for ECG signal'
              : 'Awaiting ECG Stream',
        tone: isDarkMode
          ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
          : 'border-amber-300 bg-amber-50 text-amber-800',
        dot: 'bg-amber-400'
      };
    }
    if (signalSource.mode === 'HR_ONLY') {
      return {
        label: signalSource.isSimulated
          ? plain
            ? 'Typical heart, demo beat times'
            : 'Reference 1.15 mV · simulated beat times'
          : plain
            ? 'Typical heart, your beat times'
            : 'Reference 1.15 mV · live beat times',
        tone: isDarkMode
          ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
          : 'border-cyan-300 bg-cyan-50 text-cyan-800',
        dot: 'bg-cyan-400'
      };
    }
    return {
      label: plain ? 'Reference Example (no sensor)' : 'Illustrative Ref (1.15 mV · 64 BPM)',
      tone: isDarkMode
        ? 'border-slate-700 bg-slate-900/70 text-slate-300'
        : 'border-slate-300 bg-slate-100 text-slate-700',
      dot: 'bg-slate-400'
    };
  }, [isDarkMode, plain, signalSource, sqiGate]);

  /* ---------------- Full Tri-Lens Copy Parity ---------------- */
  const detectSentence =
    detectingHere.length === 0
      ? 'no existing sensor could pick it up here'
      : detectingHere.some(s => s.key === 'phone')
        ? 'even a phone could sense it'
        : detectingHere.some(s => s.key === 'fluxgate')
          ? 'a fluxgate, OPM or SQUID could sense it, but a phone cannot'
          : `only a lab-grade ${detectingHere.map(s => s.shortName).join(' or ')} could sense it, not a phone`;

  const copy = useMemo(() => {
    if (lens === 'INTUITIVE') {
      return {
        title: "Your Heart's Magnetic Field",
        subtitle: 'Derived model showing how fast the field fades with distance (not direct MCG)',
        headerLabel: `${probeIn.toFixed(1)} in`,
        coachingPrefix: 'Heart Field (Model)',
        coaching: `About ${probeIn.toFixed(1)} inches from your chest, your heart's modeled magnetic field is estimated near ${fmt.value} ${fmt.unit} — roughly 1/10${sup(earthLog)} of Earth's field, where ${detectSentence}.`,
        dipoleBtn: '3D Field',
        waveBtn: 'Wave Types',
        loopBtn: 'Phase Loop',
        specDipole: `${probeCm} cm from chest · est. ${fmt.value} ${fmt.unit} (model)`,
        specWave: 'Top: transverse EM wave · Bottom: exploratory potential A',
        traceTitle:
          signalSource.mode === 'LIVE_ECG'
            ? signalSource.isSimulated
              ? 'Modeled magnetic pulse scaled from simulated ECG (not direct MCG)'
              : 'Modeled magnetic pulse scaled from your live heartbeat ECG (not direct MCG)'
            : signalSource.mode === 'WARMING_UP'
              ? `Warming up live ECG stream (${signalSource.warmupPct}%) — previewing beat-locked dipole model`
              : signalSource.mode === 'HR_ONLY'
                ? 'Paused: this sensor sends beat timing only, and the pulse shape needs an ECG'
                : 'Illustrative beat-locked dipole example (64 BPM · 1.15 mV reference)',
        chartTitle: 'How fast the modeled field fades with distance (drag to move probe)',
        chartHint: 'Drag or tap distance',
        sqiText: 'Elevated signal noise paused live ECG scaling — holding your last clean reading until the strap settles.',
        labels: {
          field: 'Modeled field',
          who: 'Who can sense it',
          third: 'vs. your brain',
          earth: 'vs. Earth'
        }
      };
    }

    return {
      title: 'Toroidal Magnetic Field & Dipole',
      subtitle: 'Forward 1/r³ ECG-derived dipole model · Sensor detection ladder · E ⊥ B vs. Potential (A, Φ)',
      headerLabel: `${probeCm} cm`,
      coachingPrefix: 'Inverse-Cube Dipole (Model)',
      coaching: `Modeled R-wave B(${probeCm} cm) = ${fmt.value} ${fmt.unit} from B₀ = ${b0Pt.toFixed(0)} pT at r₀ = ${R0_CM} cm (1/r³ falloff). Detection reach: ${
        sensorReach
          .filter(s => s.reachCm)
          .map(s => `${s.shortName} ${Math.round(s.reachCm as number)} cm`)
          .join(', ') || 'none'
      }.`,
      dipoleBtn: '3D MCG Dipole',
      waveBtn: 'E ⊥ B vs. Potential',
      loopBtn: '1D ECG Phase Loop',
      specDipole: `r = ${probeCm} cm (${probeIn.toFixed(1)} in) · B ≈ ${fmt.value} ${fmt.unit} · 1 u = ${CM_PER_UNIT} cm`,
      specWave: 'Transverse Maxwell E ⊥ B (top) · Curl-free toroidal potential A (bottom)',
      traceTitle:
        signalSource.mode === 'LIVE_ECG'
          ? signalSource.isSimulated
            ? 'Modeled 1/r³ dipole scaling from simulated 130 Hz ECG (not direct MCG)'
            : 'Modeled 1/r³ dipole scaling from live 130 Hz ECG (not direct MCG)'
          : signalSource.mode === 'WARMING_UP'
            ? `Warming up 130 Hz ECG buffer (${signalSource.warmupPct}%) — beat-locked model preview`
            : signalSource.mode === 'HR_ONLY'
              ? 'Beat-locked forward model from live HR (1.15 mV normative R-wave reference)'
              : 'Illustrative reference model (64 BPM · 1.15 mV; no live sensor)',
      chartTitle: 'Peak B(r) log-log model (cyan) · Bentov curve % (amber, right axis) · sensor floors',
      chartHint: 'Drag or click to set probe',
      sqiText: 'Signal quality gate paused live ECG scaling — holding last clean R-wave amplitude (>20% artifact or rejected epoch).',
      labels: {
        field: `Peak B(${probeCm} cm)`,
        who: 'Detectable by',
        third: 'vs. MEG (75 fT)',
        earth: 'Earth / heart'
      }
    };
  }, [lens, probeIn, probeCm, fmt.value, fmt.unit, earthLog, detectSentence, b0Pt, sensorReach, signalSource]);

  const motionOptions: { value: McgMotionMode; label: string }[] = [
    { value: 'CALM', label: 'Calm' },
    { value: 'STILL', label: 'Still' }
  ];

  const effectiveAudioOn = audioActive && !masterMuted;
  const mutedTextCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const subtleTextCls = isDarkMode ? 'text-slate-500' : 'text-slate-600';

  const tiltStatusLabel =
    ecgStreamUi.tiltSource === 'ACC'
      ? plain
        ? 'Chest motion tilt'
        : isAccActive
          ? '3-axis ACC tilt'
          : 'ACC axis tilt'
      : ecgStreamUi.tiltSource === 'PACER'
        ? plain
          ? 'Breath pacer tilt'
          : 'Pacer-synced tilt'
        : effectiveRespRate > 3
          ? `${effectiveRespRate.toFixed(1)} br/m tilt`
          : null;

  const handleSpeakPlainProbe = useCallback(() => {
    if (audioArbiter.isMuted()) {
      flashAudioNotice('App sound is muted -- unmute global audio to hear spoken readings.');
      return;
    }
    const sharePct = Math.pow(R0_CM / Math.max(R0_CM, probeCm), 3) * 100;
    const sharePhrase =
      sharePct >= 99 ? '100 percent of chest strength' : sharePct >= 0.1 ? `${sharePct.toFixed(1)} percent of chest strength` : 'under one tenth of a percent of chest strength';
    const sentence = `At ${probeIn.toFixed(1)} inches from your chest, the modeled magnetic bubble is around ${sharePhrase}.`;
    mcgDipoleAudio.speakProbeReadout(fieldFt, sentence);
  }, [fieldFt, flashAudioNotice, probeCm, probeIn]);

  const hasDeskSensor = detectingHere.some(s => s.key === 'fluxgate' || s.key === 'phone');

  const intuitiveSummary = useMemo(
    () =>
      computeMcgIntuitiveSummary({
        probeCm,
        signalMode: signalSource.mode,
        warmupPct: signalSource.warmupPct,
        effectiveCarrierAmpMv,
        coherenceScore: _coherenceScore,
        detectingCount: detectingHere.length,
        hasDeskSensor,
        tiltActive: ecgStreamUi.tiltSource !== 'NONE' || effectiveRespRate > 3,
        tiltLabel: tiltStatusLabel,
        sqiGated: sqiGate.gated
      }),
    [
      probeCm,
      signalSource.mode,
      signalSource.warmupPct,
      effectiveCarrierAmpMv,
      _coherenceScore,
      detectingHere.length,
      hasDeskSensor,
      ecgStreamUi.tiltSource,
      effectiveRespRate,
      tiltStatusLabel,
      sqiGate.gated
    ]
  );

  const intuitiveCoaching = useMemo(
    () =>
      buildMcgIntuitiveCoaching({
        probeCm,
        signalMode: signalSource.mode,
        warmupPct: signalSource.warmupPct,
        sqiGated: sqiGate.gated,
        detectingCount: detectingHere.length,
        hasDeskSensor,
        audioActive,
        masterMuted
      }),
    [
      probeCm,
      signalSource.mode,
      signalSource.warmupPct,
      sqiGate.gated,
      detectingHere.length,
      hasDeskSensor,
      audioActive,
      masterMuted
    ]
  );

  const handleToggleBreathPacer = useCallback(() => {
    if (dockedBreath?.onToggleRun) {
      dockedBreath.onToggleRun();
    } else if (onOpenBreathPacer) {
      onOpenBreathPacer();
    }
  }, [dockedBreath, onOpenBreathPacer]);

  const hasBreathPacerControl = Boolean(dockedBreath?.onToggleRun || onOpenBreathPacer);

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{
        intuitive: 'Magnetic Field',
        empirical: 'Toroidal Magnetic Field & Dipole'
      }}
      subtitle={
        plain
          ? 'Explore the faint magnetic bubble around your heart and how fast it fades with distance'
          : copy.subtitle
      }
      icon={<Magnet className="w-4 h-4 text-cyan-400" />}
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
      audioOverride={{
        active: effectiveAudioOn,
        onToggle: handleToggleAudio,
        onStop: () => mcgDipoleAudio.stop(),
        onPreempt: () => mcgDipoleAudio.stop(),
        buttonLabel: masterMuted ? 'Muted' : effectiveAudioOn ? 'Field Tone On' : 'Audio',
        profileLabel: 'MCG Dipole Proximity Harmonic',
        tuningSummary:
          explorerMode === 'MCG_DIPOLE' || plain
            ? `${probeCm} cm · ${fmt.value} ${fmt.unit} (model)`
            : 'Wave-Physics Calm Fifth (162 Hz)'
      }}
      headerContent={
        <HeaderStatusReadout
          label={copy.headerLabel}
          value={plain ? `${intuitiveSummary.nearFieldSharePct ?? '--'}` : fmt.value}
          unit={plain ? (intuitiveSummary.nearFieldSharePct !== null ? '%' : undefined) : fmt.unit}
          accentColor={isDarkMode ? '#22d3ee' : '#0e7490'}
        />
      }
      coachingPrefix={plain ? 'Magnetic Field' : copy.coachingPrefix}
      coachingAccentColor={isDarkMode ? '#22d3ee' : '#0e7490'}
      coachingCue={plain ? intuitiveCoaching.text : copy.coaching}
    >
      {plain ? (
        <McgIntuitiveBento
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          probeCm={probeCm}
          effectiveAudioOn={effectiveAudioOn}
          masterMuted={masterMuted}
          audioNotice={audioNotice}
          showVectorLoop={showVectorLoop}
          calmMotion={motion === 'CALM'}
          pacerActive={pacerActive}
          hasBreathPacerControl={hasBreathPacerControl}
          tiltStatusLabel={tiltStatusLabel}
          summary={intuitiveSummary}
          coaching={intuitiveCoaching}
          onSetProbeCm={setProbeCm}
          onToggleAudio={handleToggleAudio}
          onSpeakPlainProbe={handleSpeakPlainProbe}
          onToggleVectorLoop={() => setShowVectorLoop(v => !v)}
          onToggleMotion={() => setMotion(m => (m === 'CALM' ? 'STILL' : 'CALM'))}
          onToggleBreathPacer={handleToggleBreathPacer}
          onDismissAudioNotice={() => setAudioNotice(null)}
          onInit3D={handleInit3D}
          onDrawIntuitivePulse={drawTrace}
        />
      ) : (
        <McgEmpiricalBento
          isDarkMode={isDarkMode}
          isHidden={isHidden}
          isPowered={isPowered}
          explorerMode={explorerMode}
          probeCm={probeCm}
          probeIn={probeIn}
          motion={motion}
          showVectorLoop={showVectorLoop}
          pacerActive={pacerActive}
          hasOpenBreathPacer={Boolean(onOpenBreathPacer)}
          effectiveAudioOn={effectiveAudioOn}
          masterMuted={masterMuted}
          audioNotice={audioNotice}
          effectiveCarrierAmpMv={effectiveCarrierAmpMv}
          effectiveRespRate={effectiveRespRate}
          ecgLiveActive={ecgLiveActive}
          dipole={dipole}
          signalSource={signalSource}
          sqiGate={sqiGate}
          sourceBadge={sourceBadge}
          tiltStatusLabel={tiltStatusLabel}
          mutedTextCls={mutedTextCls}
          subtleTextCls={subtleTextCls}
          motionOptions={motionOptions}
          draggingRef={draggingRef}
          copy={copy}
          onSetExplorerMode={setExplorerMode}
          onSetProbeCm={setProbeCm}
          onSetHoverCm={setHoverCm}
          onToggleVectorLoop={() => setShowVectorLoop(v => !v)}
          onOpenBreathPacer={onOpenBreathPacer}
          onSetMotion={setMotion}
          onToggleAudio={handleToggleAudio}
          onSpeakProbe={handleSpeakProbe}
          onChartPointerCm={chartPointerCm}
          onInit3D={handleInit3D}
          onDrawTrace={drawTrace}
          onDrawChart={drawChart}
        />
      )}
    </ModuleWrapper>
  );
};
