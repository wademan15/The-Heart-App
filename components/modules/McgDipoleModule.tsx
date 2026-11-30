import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Magnet, Compass, Waves, Volume2, VolumeX, Pause, Wind, Orbit } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { ThreeStage, ThreeSceneHandles } from '../shared/ThreeStage';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout, ScienceLens } from '../shared/DualLensCard';
import {
  HeaderStatusReadout,
  ModuleActionStrip,
  ActionToggleButton,
  ActionSegmentedControl
} from '../shared/ModuleTemplatePrimitives';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';

type WaveExplorerMode = 'MCG_DIPOLE' | 'WAVE_PHYSICS';
type MotionMode = 'CALM' | 'STILL';

interface McgDipoleModuleProps {
  id: string;
  index: number;
  bpm: number;
  carrierAmpMv: number;
  coherenceScore: number;
  /** Optional live raw ECG ring buffer ({ i: ms, v: mV }) for real ECG-driven Biot-Savart forward modeling. */
  ecgBuffer?: React.MutableRefObject<{ i: number; v: number }[]>;
  /** Optional live 3-axis ACC ring buffer ({ t, x, y, z }) for respiratory dipole axis tilt. */
  accBuffer?: React.MutableRefObject<{ t: number; x: number; y: number; z: number }[]>;
  /** Live respiratory rate (breaths/min) for diaphragmatic cardiac axis modulation. */
  respRate?: number;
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

/* ------------------------------------------------------------------------- */
/* Physics model                                                              */
/* ------------------------------------------------------------------------- */

/** Distance from myocardial dipole center to the anterior chest wall (cm). */
const R0_CM = 5.0;
/** Bentov Fig. 19 near-field knee (cm). */
const KNEE_CM = 10;
const PROBE_MIN_CM = 5;
const PROBE_MAX_CM = 150;
/** 3D scene scale: one scene unit equals this many centimetres. */
const CM_PER_UNIT = 25;
/** Typical cortical MEG signal (fT). */
const MEG_REF_FT = 75;
/** Earth's geomagnetic field (pT). */
const EARTH_PT = 5e7;
/** Mean frontal-plane heart axis (~55° below horizontal, toward the patient's left). */
const HEART_AXIS_TILT_RAD = 0.62;

/** Peak R-wave field at the chest wall, scaled from live R-wave amplitude (pT). */
function peakChestFieldPt(rWaveMv: number): number {
  const ampScale = Math.max(0.4, Math.min(2.2, (rWaveMv > 0.1 ? rWaveMv : 1.15) / 1.15));
  return 50 * ampScale; // ~50 pT at the chest wall (Baule & McFee; SQUID MCG norms)
}

/** Inverse-cube dipole attenuation B(r) = B0 · (r0 / r)³ (pT). */
function fieldAtPt(distanceCm: number, b0Pt: number): number {
  const r = Math.max(R0_CM, distanceCm);
  return b0Pt * Math.pow(R0_CM / r, 3);
}

/** Bentov Fig. 19 two-zone capacitive coupling curve (sharp knee near 10 cm, tail past 45 cm). */
function bentovBoundaryPct(distanceCm: number): number {
  const nearZone = 82 * Math.exp(-Math.max(0, distanceCm - 3) / 6.5);
  const farTail = 18 * Math.exp(-Math.max(0, distanceCm - 3) / 28);
  return Math.max(0.5, Math.min(100, nearZone + farTail));
}

interface SensorSpec {
  key: string;
  name: string;
  shortName: string;
  floorPt: number;
  color: string;
  hex: number;
  note: string;
}

/** Practical single-beat detection floors (shielded room for SQUID/OPM). */
const SENSORS: SensorSpec[] = [
  { key: 'squid', name: 'SQUID (shielded room)', shortName: 'SQUID', floorPt: 0.002, color: '#a78bfa', hex: 0xa78bfa, note: '~2 fT' },
  { key: 'opm', name: 'Optically-pumped magnetometer', shortName: 'OPM', floorPt: 0.01, color: '#34d399', hex: 0x34d399, note: '~10 fT' },
  { key: 'fluxgate', name: 'Fluxgate', shortName: 'Fluxgate', floorPt: 100, color: '#fbbf24', hex: 0xfbbf24, note: '~100 pT' },
  { key: 'phone', name: 'Phone magnetometer', shortName: 'Phone', floorPt: 1e5, color: '#f87171', hex: 0xf87171, note: '~0.1 µT' }
];

/** Farthest distance (cm) at which a sensor floor still sees the peak field; null if never. */
function maxDetectCm(floorPt: number, b0Pt: number): number | null {
  if (b0Pt <= floorPt) return null;
  return R0_CM * Math.cbrt(b0Pt / floorPt);
}

const gauss = (x: number, mu: number, sig: number) => Math.exp(-0.5 * ((x - mu) / sig) ** 2);

/**
 * Synthetic normalized magnetocardiogram (P-QRS-T) vs. seconds since beat onset.
 * Timing is in absolute seconds so QRS width stays physiological at any heart rate.
 */
function mcgWaveform(t: number): number {
  return (
    0.1 * gauss(t, 0.08, 0.022) -
    0.1 * gauss(t, 0.185, 0.008) +
    1.0 * gauss(t, 0.2, 0.01) -
    0.22 * gauss(t, 0.222, 0.009) +
    0.32 * gauss(t, 0.42, 0.042)
  );
}

/* ------------------------------------------------------------------------- */
/* Formatting                                                                 */
/* ------------------------------------------------------------------------- */

function formatField(pt: number): { value: string; unit: string; spoken: string } {
  if (pt >= 1000) return { value: (pt / 1000).toFixed(pt >= 10000 ? 0 : 1), unit: 'nT', spoken: `${(pt / 1000).toFixed(1)} nanotesla` };
  if (pt >= 1) return { value: pt >= 10 ? pt.toFixed(1) : pt.toFixed(2), unit: 'pT', spoken: `${pt.toFixed(1)} picotesla` };
  const ft = pt * 1000;
  return { value: ft >= 10 ? ft.toFixed(0) : ft.toFixed(1), unit: 'fT', spoken: `${ft.toFixed(0)} femtotesla` };
}

const SUP: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
const sup = (n: number) => String(n).split('').map(c => SUP[c] ?? c).join('');

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------------- */
/* Attenuation chart geometry (shared by draw + pointer handlers)            */
/* ------------------------------------------------------------------------- */

const CHART_PAD = { l: 48, r: 40, t: 12, b: 22 };
const Y_LOG_MIN = -0.5; // log10 fT
const Y_LOG_MAX = 6; // 1 nT
const X_LOG_MIN = Math.log10(PROBE_MIN_CM);
const X_LOG_MAX = Math.log10(PROBE_MAX_CM);

function chartXForCm(cm: number, w: number) {
  const f = (Math.log10(cm) - X_LOG_MIN) / (X_LOG_MAX - X_LOG_MIN);
  return CHART_PAD.l + f * (w - CHART_PAD.l - CHART_PAD.r);
}
function chartCmForX(x: number, w: number) {
  const f = (x - CHART_PAD.l) / Math.max(1, w - CHART_PAD.l - CHART_PAD.r);
  const cm = Math.pow(10, X_LOG_MIN + Math.max(0, Math.min(1, f)) * (X_LOG_MAX - X_LOG_MIN));
  return Math.round(Math.max(PROBE_MIN_CM, Math.min(PROBE_MAX_CM, cm)));
}
function chartYForFt(ft: number, h: number) {
  const f = (Math.log10(Math.max(1e-3, ft)) - Y_LOG_MIN) / (Y_LOG_MAX - Y_LOG_MIN);
  return h - CHART_PAD.b - f * (h - CHART_PAD.t - CHART_PAD.b);
}
function chartYForPct(pct: number, h: number) {
  return h - CHART_PAD.b - (pct / 100) * (h - CHART_PAD.t - CHART_PAD.b);
}

const Y_TICKS: { log: number; label: string }[] = [
  { log: 0, label: '1 fT' },
  { log: 1, label: '10 fT' },
  { log: 2, label: '100 fT' },
  { log: 3, label: '1 pT' },
  { log: 4, label: '10 pT' },
  { log: 5, label: '100 pT' },
  { log: 6, label: '1 nT' }
];
const X_TICKS = [5, 10, 20, 50, 100, 150];

/* ------------------------------------------------------------------------- */

export const McgDipoleModule: React.FC<McgDipoleModuleProps> = ({
  id,
  index,
  bpm,
  carrierAmpMv,
  coherenceScore,
  ecgBuffer,
  accBuffer,
  respRate = 0,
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
  isDarkMode = true
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const lens: ScienceLens = globalLens;

  const [explorerMode, setExplorerMode] = useState<WaveExplorerMode>('MCG_DIPOLE');
  const [probeCm, setProbeCm] = useState<number>(KNEE_CM);
  const [motion, setMotion] = useState<MotionMode>(() => (prefersReducedMotion() ? 'STILL' : 'CALM'));
  const [showVectorLoop, setShowVectorLoop] = useState(false);
  const [audioOn, setAudioOn] = useState(false); // voice + chime muted by default
  const [hoverCm, setHoverCm] = useState<number | null>(null);
  const [ecgLiveActive, setEcgLiveActive] = useState(false);
  const draggingRef = useRef(false);

  // Clock-agnostic ECG stream liveness detector (works for both Polar H10 PMD and simulator clocks)
  const ecgLivenessRef = useRef({ lastI: -1, lastChangeMs: 0, live: false });
  const ecgBufRef = useRef(ecgBuffer);
  ecgBufRef.current = ecgBuffer;
  const accBufRef = useRef(accBuffer);
  accBufRef.current = accBuffer;

  const sampleLiveEcgState = useCallback(() => {
    const buf = ecgBufRef.current?.current;
    const now = performance.now();
    const st = ecgLivenessRef.current;
    if (buf && buf.length >= 32) {
      const latestI = buf[buf.length - 1].i;
      if (latestI !== st.lastI) {
        st.lastI = latestI;
        st.lastChangeMs = now;
      }
      st.live = st.lastChangeMs > 0 && now - st.lastChangeMs < 3500;
    } else {
      st.live = false;
    }
    return { live: st.live, buf: st.live && buf ? buf : null };
  }, []);

  useEffect(() => {
    if (!isPowered) return;
    const timer = window.setInterval(() => {
      const { live } = sampleLiveEcgState();
      setEcgLiveActive(prev => (prev !== live ? live : prev));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isPowered, sampleLiveEcgState]);

  const b0Pt = useMemo(() => peakChestFieldPt(carrierAmpMv), [carrierAmpMv]);
  const fieldPt = useMemo(() => fieldAtPt(probeCm, b0Pt), [probeCm, b0Pt]);
  const fieldFt = fieldPt * 1000;
  const fmt = formatField(fieldPt);
  const kneePct = useMemo(() => bentovBoundaryPct(probeCm), [probeCm]);
  const probeIn = probeCm / 2.54;

  const sensorReach = useMemo(
    () => SENSORS.map(s => ({ ...s, reachCm: maxDetectCm(s.floorPt, b0Pt) })),
    [b0Pt]
  );
  const detectingHere = sensorReach.filter(s => fieldPt > s.floorPt);
  const vsMeg = fieldFt / MEG_REF_FT;
  const earthLog = Math.round(Math.log10(EARTH_PT / Math.max(1e-6, fieldPt)));

  // Stop any speech this module started when muted or unmounted.
  useEffect(() => {
    if (!audioOn) sensoryCueEngine.cancelSpeech();
  }, [audioOn]);
  useEffect(() => () => sensoryCueEngine.cancelSpeech(), []);

  /* ---------------- Shared beat clock (3D + live trace) ---------------- */
  const beatClockRef = useRef({ startMs: 0, rrSec: 60 / 64 });
  const bpmRef = useRef(bpm || 64);
  bpmRef.current = bpm > 30 && bpm < 220 ? bpm : 64;

  const secondsSinceBeat = useCallback((nowMs: number) => {
    const clock = beatClockRef.current;
    if (!clock.startMs) clock.startMs = nowMs;
    let t = (nowMs - clock.startMs) / 1000;
    let guard = 0;
    while (t >= clock.rrSec && guard++ < 50) {
      clock.startMs += clock.rrSec * 1000;
      t -= clock.rrSec;
      clock.rrSec = 60 / bpmRef.current; // adopt new rate at beat boundaries only
    }
    if (guard >= 50) {
      clock.startMs = nowMs;
      t = 0;
    }
    return t;
  }, []);

  /* ---------------- Live refs for the 3D scene ---------------- */
  const live3DRef = useRef({ explorerMode, probeCm, motion, showVectorLoop, b0Pt, respRate });
  live3DRef.current = { explorerMode, probeCm, motion, showVectorLoop, b0Pt, respRate };

  const handleInit3D = ({ scene, camera, controls }: ThreeSceneHandles) => {
    const world = new THREE.Group();
    scene.add(world);

    /* ===== GROUP 1: Tilted cardiac dipole + true-scale distance rings ===== */
    const dipoleGroup = new THREE.Group();
    world.add(dipoleGroup);

    const heartGroup = new THREE.Group();
    heartGroup.rotation.z = HEART_AXIS_TILT_RAD;
    dipoleGroup.add(heartGroup);

    // Heart ~12 cm across → radius 6 cm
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

    // Dipolar field lines r = L · sin²θ around the (tilted) heart axis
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

    // Heart vector arrow (base → apex), length eases with the beat
    const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 0), 0.6, 0xfda4af, 0.12, 0.07);
    heartGroup.add(arrow);

    // Vector-MCG QRS loop (dynamically delay-embedded from live ECG when streaming, fallback ellipse otherwise)
    const LOOP_VERTS = 97;
    const loopPosArr = new Float32Array(LOOP_VERTS * 3);
    for (let i = 0; i < LOOP_VERTS; i++) {
      const a = (i / (LOOP_VERTS - 1)) * Math.PI * 2;
      const x = 0.1 + Math.cos(a) * 0.16;
      const y = -0.42 + Math.sin(a) * 0.38;
      loopPosArr[i * 3] = x * Math.cos(0.25) - y * Math.sin(0.25) * 0.2;
      loopPosArr[i * 3 + 1] = y;
      loopPosArr[i * 3 + 2] = Math.sin(a) * 0.06;
    }
    const vectorLoopGeo = new THREE.BufferGeometry();
    vectorLoopGeo.setAttribute('position', new THREE.BufferAttribute(loopPosArr, 3));
    const vectorLoopMat = new THREE.LineBasicMaterial({ color: 0xfda4af, transparent: true, opacity: 0.62 });
    const vectorLoop = new THREE.Line(vectorLoopGeo, vectorLoopMat);
    heartGroup.add(vectorLoop);

    // Untilted horizontal reference rings (radius 1 → scaled to cm)
    const circleGeo = (() => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 128; i++) {
        const a = (i / 128) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));
      }
      return new THREE.BufferGeometry().setFromPoints(pts);
    })();
    const makeRing = (color: number, opacity: number, radiusCm: number) => {
      const ring = new THREE.Line(circleGeo.clone(), new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
      ring.scale.setScalar(radiusCm / CM_PER_UNIT);
      dipoleGroup.add(ring);
      return ring;
    };
    makeRing(0xfb7185, 0.6, R0_CM); // chest wall
    makeRing(0xf59e0b, 0.65, KNEE_CM); // Bentov 4″ knee
    const sensorRings = SENSORS.map(s => ({ spec: s, ring: makeRing(s.hex, 0.4, 10) }));

    // True-scale translucent probe shell
    const probeShell = new THREE.Mesh(
      new THREE.SphereGeometry(1, 28, 20),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, wireframe: true, transparent: true, opacity: 0.16 })
    );
    dipoleGroup.add(probeShell);

    /* ===== GROUP 2: Transverse EM (E ⊥ B) vs. curl-free potential (A, Φ) ===== */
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
      new THREE.MeshPhysicalMaterial({ color: 0x10b981, emissive: 0x059669, emissiveIntensity: 0.45, roughness: 0.25, metalness: 0.7 })
    );
    abTorus.position.set(0, -1.25, 0);
    abTorus.rotation.x = Math.PI / 2.6;
    waveGroup.add(abTorus);

    /* ===== Per-frame state ===== */
    let env = 0.3;
    let shellR = KNEE_CM / CM_PER_UNIT;
    let wavePhase = 0;
    let respPhase = 0;
    let smoothRespTilt = 0;
    let lastFrameTargetDist = -1;
    let framing = false;
    const baseDist = camera.position.distanceTo(controls.target);
    const tmp = new THREE.Vector3();

    return {
      onFrame: (dt: number) => {
        const s = live3DRef.current;
        const calm = s.motion === 'CALM';
        dipoleGroup.visible = s.explorerMode === 'MCG_DIPOLE';
        waveGroup.visible = s.explorerMode === 'WAVE_PHYSICS';

        // One slow rotation only (no double spin with OrbitControls autoRotate)
        if (calm) world.rotation.y += dt * 0.06;

        if (s.explorerMode === 'MCG_DIPOLE') {
          const { live: hasEcg, buf: ecgBuf } = sampleLiveEcgState();

          let target = 0.3;
          if (calm) {
            if (hasEcg && ecgBuf && ecgBuf.length >= 64) {
              // Real 130 Hz Polar H10 ECG forward dipole excitation (detrended & normalized)
              const n = ecgBuf.length;
              const win = Math.min(180, n);
              const start = n - win;
              let sum = 0;
              for (let k = start; k < n; k++) sum += ecgBuf[k].v;
              const meanV = sum / win;
              let maxAbs = 0.2;
              for (let k = start; k < n; k++) {
                const a = Math.abs(ecgBuf[k].v - meanV);
                if (a > maxAbs) maxAbs = a;
              }
              const latest = Math.abs(ecgBuf[n - 1].v - meanV) / maxAbs;
              target = Math.min(1, latest * 1.15);

              // Update 3D Vector-MCG phase-space loop in-place from live ECG (V(t), dV/dt, V(t-τ))
              if (s.showVectorLoop && n >= LOOP_VERTS + 6) {
                const posAttr = vectorLoopGeo.getAttribute('position') as THREE.BufferAttribute;
                const arr = posAttr.array as Float32Array;
                const baseIdx = n - LOOP_VERTS;
                const tau = 4;
                for (let i = 0; i < LOOP_VERTS; i++) {
                  const idx = baseIdx + i;
                  const v0 = (ecgBuf[idx].v - meanV) / maxAbs;
                  const vPrev = (ecgBuf[Math.max(0, idx - 1)].v - meanV) / maxAbs;
                  const vLag = (ecgBuf[Math.max(0, idx - tau)].v - meanV) / maxAbs;
                  const dv = (v0 - vPrev) * 2.2;
                  arr[i * 3] = Math.max(-0.45, Math.min(0.45, dv * 0.32));
                  arr[i * 3 + 1] = -0.32 - Math.max(-0.55, Math.min(0.65, v0 * 0.48));
                  arr[i * 3 + 2] = Math.max(-0.28, Math.min(0.28, vLag * 0.24));
                }
                posAttr.needsUpdate = true;
              }
            } else {
              const t = secondsSinceBeat(performance.now());
              target = Math.min(1, Math.abs(mcgWaveform(t)));
            }
          }
          env = THREE.MathUtils.damp(env, target, hasEcg ? 11 : 6, dt);

          // Respiratory cardiac axis shift (±5° anatomical diaphragmatic dipole tilt)
          let targetTilt = 0;
          if (calm) {
            const acc = accBufRef.current?.current;
            if (acc && acc.length >= 48) {
              const an = acc.length;
              const span = Math.min(200, an);
              let zMean = 0;
              for (let k = an - span; k < an; k++) zMean += acc[k].z;
              zMean /= span;
              let zRecent = 0;
              const rSpan = Math.min(16, an);
              for (let k = an - rSpan; k < an; k++) zRecent += acc[k].z;
              zRecent /= rSpan;
              const zDev = Math.max(-0.08, Math.min(0.08, zRecent - zMean));
              targetTilt = (zDev / 0.08) * 0.085; // up to ±4.9 deg
            } else if (s.respRate && s.respRate > 3 && s.respRate < 35) {
              respPhase += dt * (s.respRate / 60) * Math.PI * 2;
              targetTilt = Math.sin(respPhase) * 0.075; // ±4.3 deg
            }
          }
          smoothRespTilt = THREE.MathUtils.damp(smoothRespTilt, targetTilt, 3, dt);
          heartGroup.rotation.z = HEART_AXIS_TILT_RAD + smoothRespTilt;

          heartCore.scale.setScalar(1 + env * 0.1);
          innerMat.emissiveIntensity = 0.2 + env * 0.45;
          outerMat.emissiveIntensity = 0.15 + env * 0.35;
          arrow.setLength(0.45 + env * 0.3, 0.12, 0.07);
          vectorLoop.visible = s.showVectorLoop;
          vectorLoopMat.opacity = 0.4 + env * 0.45;

          for (const { spec, ring } of sensorRings) {
            const reach = maxDetectCm(spec.floorPt, s.b0Pt);
            ring.visible = reach !== null && reach > R0_CM;
            if (reach) ring.scale.setScalar(Math.min(PROBE_MAX_CM * 1.5, reach) / CM_PER_UNIT);
          }

          const targetR = s.probeCm / CM_PER_UNIT;
          shellR = THREE.MathUtils.damp(shellR, targetR, 5, dt);
          probeShell.scale.setScalar(shellR);

          // Auto-frame the camera only while the probe target changes, so manual zoom still works
          const wantDist = Math.max(2.2, Math.min(13.5, Math.max(baseDist, targetR * 2.4)));
          if (Math.abs(wantDist - lastFrameTargetDist) > 1e-3) {
            lastFrameTargetDist = wantDist;
            framing = true;
          }
          if (framing) {
            tmp.copy(camera.position).sub(controls.target);
            const d = tmp.length();
            const next = THREE.MathUtils.damp(d, wantDist, 3, dt);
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
      },
      onDispose: () => {
        circleGeo.dispose();
        vectorLoopGeo.dispose();
      }
    };
  };

  /* ---------------- Live sweep-erase MCG trace ---------------- */
  const TRACE_WINDOW_SEC = 4;
  const TRACE_SAMPLES = 240;
  const traceRef = useRef({ buf: new Float32Array(TRACE_SAMPLES), lastIdx: -1 });
  const plain = lens === 'INTUITIVE';
  const traceLiveRef = useRef({ fieldPt, isDarkMode, plain });
  traceLiveRef.current = { fieldPt, isDarkMode, plain };

  const drawTrace = useCallback(
    ({ ctx, width: w, height: h }: CanvasDrawContext) => {
      const { fieldPt: peak, isDarkMode: dark } = traceLiveRef.current;
      const { live: hasEcg, buf: ecgBuf } = sampleLiveEcgState();

      ctx.clearRect(0, 0, w, h);
      const mid = h * 0.62;
      const amp = h * 0.48;
      ctx.strokeStyle = dark ? 'rgba(148,163,184,0.18)' : 'rgba(71,85,105,0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, mid);
      ctx.lineTo(w, mid);
      ctx.stroke();

      if (hasEcg && ecgBuf && ecgBuf.length >= 48) {
        // Real Polar H10 130 Hz ECG -> Biot-Savart forward dipole projection B(t)
        const n = ecgBuf.length;
        const win = Math.min(480, n);
        const start = n - win;
        let meanV = 0;
        for (let k = start; k < n; k++) meanV += ecgBuf[k].v;
        meanV /= win;
        let maxAbs = 0.2;
        for (let k = start; k < n; k++) {
          const a = Math.abs(ecgBuf[k].v - meanV);
          if (a > maxAbs) maxAbs = a;
        }

        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let k = 0; k < win; k++) {
          const norm = (ecgBuf[start + k].v - meanV) / maxAbs;
          const x = (k / Math.max(1, win - 1)) * w;
          const y = mid - Math.max(-1.1, Math.min(1.15, norm)) * amp;
          if (k === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else {
        // Synthetic beat-locked fallback when no raw ECG stream is connected
        const now = performance.now();
        const t = secondsSinceBeat(now);
        const v = mcgWaveform(t);
        const tr = traceRef.current;
        const idx = Math.floor(((now / 1000) % TRACE_WINDOW_SEC) / TRACE_WINDOW_SEC * TRACE_SAMPLES);
        if (tr.lastIdx < 0) tr.lastIdx = idx;
        let i = tr.lastIdx;
        let guard = 0;
        while (i !== idx && guard++ < TRACE_SAMPLES) {
          i = (i + 1) % TRACE_SAMPLES;
          tr.buf[i] = v;
        }
        tr.buf[idx] = v;
        tr.lastIdx = idx;

        const gap = 8;
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        let pen = false;
        for (let k = 0; k < TRACE_SAMPLES; k++) {
          const ahead = (k - idx + TRACE_SAMPLES) % TRACE_SAMPLES;
          if (ahead > 0 && ahead <= gap) {
            pen = false;
            continue;
          }
          const x = (k / (TRACE_SAMPLES - 1)) * w;
          const y = mid - tr.buf[k] * amp;
          if (!pen) {
            ctx.moveTo(x, y);
            pen = true;
          } else ctx.lineTo(x, y);
          if (k === TRACE_SAMPLES - 1) pen = false;
        }
        ctx.stroke();
      }

      ctx.fillStyle = dark ? '#94a3b8' : '#475569';
      ctx.font = '10px "JetBrains Mono", monospace';
      const pf = formatField(peak);
      ctx.fillText(
        `${traceLiveRef.current.plain ? 'Strongest point' : 'R peak'} ≈ ${pf.value} ${pf.unit}${hasEcg ? ' · live ECG forward' : ''}`,
        6,
        12
      );
    },
    [secondsSinceBeat, sampleLiveEcgState]
  );

  /* ---------------- Log-log attenuation chart ---------------- */
  const drawChart = useCallback(
    ({ ctx, width: w, height: h }: CanvasDrawContext) => {
      const dark = isDarkMode;
      const axisCol = dark ? '#64748b' : '#475569';
      const gridCol = dark ? 'rgba(100,116,139,0.18)' : 'rgba(71,85,105,0.15)';
      ctx.clearRect(0, 0, w, h);
      ctx.font = '10px "JetBrains Mono", monospace';

      const plotL = CHART_PAD.l;
      const plotR = w - CHART_PAD.r;
      const plotT = CHART_PAD.t;
      const plotB = h - CHART_PAD.b;

      // Grid + Y (field) axis
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const tick of Y_TICKS) {
        const y = chartYForFt(Math.pow(10, tick.log), h);
        ctx.strokeStyle = gridCol;
        ctx.beginPath();
        ctx.moveTo(plotL, y);
        ctx.lineTo(plotR, y);
        ctx.stroke();
        ctx.fillStyle = axisCol;
        ctx.fillText(tick.label, plotL - 4, y);
      }
      // X axis
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (const cm of X_TICKS) {
        const x = chartXForCm(cm, w);
        ctx.strokeStyle = gridCol;
        ctx.beginPath();
        ctx.moveTo(x, plotT);
        ctx.lineTo(x, plotB);
        ctx.stroke();
        ctx.fillStyle = axisCol;
        ctx.fillText(`${cm}cm`, x, plotB + 5);
      }
      // Right (Bentov %) axis
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f59e0b';
      for (const p of [0, 50, 100]) ctx.fillText(`${p}%`, plotR + 4, chartYForPct(p, h));

      ctx.save();
      ctx.beginPath();
      ctx.rect(plotL, plotT, plotR - plotL, plotB - plotT);
      ctx.clip();

      // Sensor floors
      ctx.setLineDash([4, 4]);
      for (const s of SENSORS) {
        const ft = s.floorPt * 1000;
        if (Math.log10(ft) > Y_LOG_MAX) continue;
        const y = chartYForFt(ft, h);
        ctx.strokeStyle = s.color;
        ctx.globalAlpha = 0.7;
        ctx.beginPath();
        ctx.moveTo(plotL, y);
        ctx.lineTo(plotR, y);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = s.color;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.fillText(plain ? `${s.shortName} can sense above here` : `${s.shortName} floor`, plotR - 4, y - 2);
      }

      // Bentov knee marker
      ctx.strokeStyle = '#f59e0b';
      ctx.globalAlpha = 0.6;
      const kx = chartXForCm(KNEE_CM, w);
      ctx.beginPath();
      ctx.moveTo(kx, plotT);
      ctx.lineTo(kx, plotB);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Bentov boundary curve (right axis)
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i <= 120; i++) {
        const cm = Math.pow(10, X_LOG_MIN + (i / 120) * (X_LOG_MAX - X_LOG_MIN));
        const x = chartXForCm(cm, w);
        const y = chartYForPct(bentovBoundaryPct(cm), h);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // B(r) curve
      ctx.strokeStyle = '#06b6d4';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i <= 120; i++) {
        const cm = Math.pow(10, X_LOG_MIN + (i / 120) * (X_LOG_MAX - X_LOG_MIN));
        const x = chartXForCm(cm, w);
        const y = chartYForFt(fieldAtPt(cm, b0Pt) * 1000, h);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Hover guide
      if (hoverCm !== null && hoverCm !== probeCm) {
        const hx = chartXForCm(hoverCm, w);
        ctx.strokeStyle = dark ? 'rgba(226,232,240,0.35)' : 'rgba(15,23,42,0.3)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, plotT);
        ctx.lineTo(hx, plotB);
        ctx.stroke();
      }

      // Probe cursor
      const px = chartXForCm(probeCm, w);
      const py = chartYForFt(fieldPt * 1000, h);
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px, plotT);
      ctx.lineTo(px, plotB);
      ctx.stroke();
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Readout box (hover wins over probe)
      const readCm = hoverCm ?? probeCm;
      const rf = formatField(fieldAtPt(readCm, b0Pt));
      const text = plain
        ? `${readCm} cm away · ${rf.value} ${rf.unit}`
        : `${readCm} cm · ${rf.value} ${rf.unit} · Bentov ${bentovBoundaryPct(readCm).toFixed(0)}%`;
      ctx.font = '10px "JetBrains Mono", monospace';
      const tw = ctx.measureText(text).width + 12;
      const bx = Math.min(plotR - tw, Math.max(plotL, chartXForCm(readCm, w) + 8));
      ctx.fillStyle = dark ? 'rgba(15,23,42,0.9)' : 'rgba(255,255,255,0.92)';
      ctx.fillRect(bx, plotT + 2, tw, 18);
      ctx.strokeStyle = dark ? '#334155' : '#cbd5e1';
      ctx.strokeRect(bx, plotT + 2, tw, 18);
      ctx.fillStyle = dark ? '#e2e8f0' : '#0f172a';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + 6, plotT + 11);
    },
    [isDarkMode, b0Pt, probeCm, fieldPt, hoverCm, plain]
  );

  const chartPointerCm = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return chartCmForX(e.clientX - rect.left, rect.width);
  };

  /* ---------------- Audio (muted by default) ---------------- */
  const speakProbeReadout = () => {
    if (!audioOn) return;
    sensoryCueEngine.playChime('crystal', {
      freqHz: 330 + Math.min(440, Math.log10(Math.max(1, fieldFt)) * 90),
      gainScale: 0.5,
      force: true
    });
    const who =
      detectingHere.length === 0
        ? 'No current sensor could detect it here.'
        : `Detectable by ${detectingHere.map(s => s.shortName).join(' and ')}.`;
    sensoryCueEngine.speak(
      `At ${probeCm} centimeters, the modeled cardiac magnetic field peaks near ${fmt.spoken}. ${who}`,
      { interrupt: true, force: true }
    );
  };

  /* ---------------- Lens-adaptive copy ---------------- */
  const detectSentence =
    detectingHere.length === 0
      ? 'no existing sensor could pick it up here'
      : detectingHere.some(s => s.key === 'phone')
        ? 'even a phone could sense it'
        : detectingHere.some(s => s.key === 'fluxgate')
          ? `a fluxgate, OPM or SQUID could sense it, but a phone can't`
          : `only a lab-grade ${detectingHere.map(s => s.shortName).join(' or ')} could sense it, not a phone`;

  const copy = (() => {
    if (lens === 'INTUITIVE') {
      return {
        headerLabel: `${probeIn.toFixed(1)}″ away`,
        coachingPrefix: 'Heart Field',
        coaching: `About ${probeIn.toFixed(0)} inches from your chest, your heart's magnetic field is roughly ${fmt.value} ${fmt.unit}. That's about 1/10${sup(earthLog)} of Earth's field, and ${detectSentence}.`,
        labels: { field: 'Field here', who: 'Who can sense it', meg: 'vs. your brain', earth: 'vs. Earth' }
      };
    }
    if (lens === 'FRONTIER') {
      return {
        headerLabel: `${probeCm} cm · ${kneePct.toFixed(0)}%`,
        coachingPrefix: 'Near-Field Boundary',
        coaching: `At ${probeCm} cm you are ${probeCm <= 12 ? "inside Bentov's 4″ near-zone" : "on Bentov's far capacitive tail"} (${kneePct.toFixed(0)}% coupling). The measurable B-field is ${fmt.value} ${fmt.unit}; claims beyond this concern potentials (A, Φ), not detected longitudinal waves.`,
        labels: { field: `Peak B(${probeCm} cm)`, who: 'Detectable by', meg: 'vs. MEG', earth: 'Earth / heart' }
      };
    }
    return {
      headerLabel: `${probeCm} cm`,
      coachingPrefix: 'Inverse-Cube Dipole',
      coaching: `Peak R-wave B(${probeCm} cm) = ${fmt.value} ${fmt.unit} from B₀ = ${b0Pt.toFixed(0)} pT at r₀ = ${R0_CM} cm, falling as 1/r³. Detection reach: ${sensorReach
        .filter(s => s.reachCm)
        .map(s => `${s.shortName} ${Math.round(s.reachCm as number)} cm`)
        .join(', ') || 'none'}.`,
      labels: { field: `Peak B(${probeCm} cm)`, who: 'Detectable by', meg: 'vs. MEG (75 fT)', earth: 'Earth / heart' }
    };
  })();

  const motionOptions: { value: MotionMode; label: string }[] = [
    { value: 'CALM', label: 'Calm' },
    { value: 'STILL', label: 'Still' }
  ];

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={plain ? 'Your Heart’s Magnetic Field' : '3D Cardio-Magnetic (MCG) Dipole & Wave-Physics Explorer'}
      subtitle={plain ? 'How strong it is, and how fast it fades with distance' : 'Beat-locked 1/r³ dipole · Sensor detection ladder · Bentov 4″ knee · E⊥B vs. Potential (A, Φ)'}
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
      headerContent={
        <HeaderStatusReadout label={copy.headerLabel} value={fmt.value} unit={fmt.unit} accentColor="#22d3ee" />
      }
      coachingPrefix={copy.coachingPrefix}
      coachingAccentColor="#22d3ee"
      coachingCue={copy.coaching}
    >
      <div className="flex flex-col gap-4">
        <ModuleActionStrip
          left={
            <>
              <ActionToggleButton
                active={explorerMode === 'MCG_DIPOLE'}
                onClick={() => setExplorerMode('MCG_DIPOLE')}
                icon={<Compass size={12} />}
                label={plain ? '3D Field' : '3D MCG Dipole'}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
              <ActionToggleButton
                active={explorerMode === 'WAVE_PHYSICS'}
                onClick={() => setExplorerMode('WAVE_PHYSICS')}
                icon={<Waves size={12} />}
                label={plain ? 'Wave Types' : 'E⊥B vs. Potential'}
                accent="amber"
                isDarkMode={isDarkMode}
              />
              {explorerMode === 'MCG_DIPOLE' && (
                <ActionToggleButton
                  active={showVectorLoop}
                  onClick={() => setShowVectorLoop(v => !v)}
                  icon={<Orbit size={12} />}
                  label={plain ? 'Beat path' : 'Vector loop'}
                  accent="rose"
                  isDarkMode={isDarkMode}
                  title={plain ? 'Show the loop the field’s direction traces during each beat' : "Show the vector-MCG QRS loop traced by the heart's magnetic axis"}
                />
              )}
            </>
          }
          right={
            <>
              <ActionSegmentedControl
                options={motionOptions}
                value={motion}
                onChange={setMotion}
                accent="emerald"
                isDarkMode={isDarkMode}
                ariaLabel="Motion level"
              />
              <ActionToggleButton
                active={audioOn}
                onClick={() => setAudioOn(v => !v)}
                icon={audioOn ? <Volume2 size={12} /> : <VolumeX size={12} />}
                label={audioOn ? (plain ? 'Sound on' : 'Audio On') : 'Muted'}
                accent="cyan"
                isDarkMode={isDarkMode}
                title={plain ? 'Voice and chime for the distance reading (off by default)' : 'Voice + chime for the field probe (muted by default)'}
              />
              <ActionToggleButton
                onClick={speakProbeReadout}
                disabled={!audioOn}
                icon={<Volume2 size={12} />}
                label={plain ? 'Read it out' : 'Speak Probe'}
                accent="violet"
                isDarkMode={isDarkMode}
                title={audioOn ? (plain ? 'Say how strong the field is at this distance' : 'Speak the field reading at this distance') : plain ? 'Turn sound on first' : 'Unmute audio to use voice readout'}
              />
            </>
          }
        />

        <ThreeStage
          onInit={handleInit3D}
          cameraPosition={[0, 1.1, 4.9]}
          autoRotate={false}
          specLabel={
            explorerMode === 'MCG_DIPOLE'
              ? plain
                ? `${probeCm} cm from your chest · ${fmt.value} ${fmt.unit}`
                : `Probe r = ${probeCm} cm (${probeIn.toFixed(1)} in) · peak B = ${fmt.value} ${fmt.unit} · 1 grid unit = ${CM_PER_UNIT} cm`
              : plain
                ? 'Top: ordinary radio-type wave · Bottom: the hidden potential field idea'
                : 'Transverse Maxwell E ⊥ B (top) · Curl-free toroidal potential A (bottom)'
          }
          heightClass="h-72"
          isMinimized={isMinimized}
          isPowered={isPowered}
          controlsDock={
            explorerMode === 'MCG_DIPOLE' ? (
              <div className="flex flex-col gap-1.5 text-[11px] font-mono text-slate-300">
                <div className="flex flex-wrap items-center gap-3">
                  <span>{plain ? 'Distance' : 'Probe'}: {probeCm} cm ({probeIn.toFixed(1)}″)</span>
                  <input
                    type="range"
                    min={PROBE_MIN_CM}
                    max={PROBE_MAX_CM}
                    step={1}
                    value={probeCm}
                    onChange={e => setProbeCm(Number(e.target.value))}
                    className="w-32 accent-cyan-400 cursor-pointer"
                    aria-label={plain ? 'Distance from your chest in centimetres' : 'Probe distance in centimetres'}
                  />
                  <button
                    type="button"
                    onClick={() => setProbeCm(KNEE_CM)}
                    className="px-2 py-0.5 rounded border border-amber-500/40 text-amber-300 hover:bg-amber-500/15"
                  >
                    {plain ? '4 inches' : '4″ Knee (10 cm)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setProbeCm(46)}
                    className="px-2 py-0.5 rounded border border-slate-700 text-slate-300 hover:text-white"
                  >
                    {plain ? '18 inches' : '18″ Tail'}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                  <span className="text-rose-300">● {plain ? 'skin, 5 cm' : 'chest wall 5 cm'}</span>
                  <span className="text-amber-300">● {plain ? 'where it drops off fast, 10 cm' : 'knee 10 cm'}</span>
                  {sensorReach
                    .filter(s => s.reachCm)
                    .map(s => (
                      <span key={s.key} style={{ color: s.color }}>
                        ● {s.shortName} {plain ? 'can sense up to' : 'reach'} {Math.round(s.reachCm as number)} cm
                      </span>
                    ))}
                </div>
              </div>
            ) : (
              <span className="text-[11px] font-mono text-slate-300">
                {plain
                  ? 'Blue: electric part · Gold: magnetic part · Green: the hidden potential field idea'
                  : 'Cyan: E-field · Amber: B-field · Emerald: exterior Aharonov–Bohm vector potential A'}
              </span>
            )
          }
        />

        {explorerMode === 'MCG_DIPOLE' && (
          <div
            className={`p-3 rounded-xl border ${
              isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400 mb-1.5">
              <span className="flex items-center gap-2">
                <span>
                  {ecgLiveActive
                    ? lens === 'INTUITIVE'
                      ? 'Live heartbeat projected as a magnetic pulse'
                      : 'Live 130 Hz ECG → Biot–Savart dipole forward projection B(t)'
                    : lens === 'INTUITIVE'
                      ? 'Your heartbeat as a magnetic pulse (modeled)'
                      : 'Synthetic MCG (P-QRS-T) at probe distance · beat-locked to live BPM'}
                </span>
                <span
                  className={`text-[9px] uppercase tracking-wider ${
                    ecgLiveActive ? 'text-emerald-400' : 'text-cyan-400/80'
                  }`}
                >
                  {ecgLiveActive ? '· Live ECG' : '· Synthetic'}
                </span>
              </span>
              <span>
                {Math.round(bpmRef.current)} {plain ? 'beats/min' : 'BPM'}
                {respRate > 3 ? ` · ${respRate.toFixed(1)} br/m axis tilt` : ''}
              </span>
            </div>
            <div className="w-full h-16">
              <CanvasStage
                onDraw={drawTrace}
                maxFps={30}
                isMinimized={isMinimized}
                isPowered={isPowered}
                ariaLabel="Live ECG-driven Biot-Savart forward magnetocardiogram trace"
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <MetricReadout
            label={copy.labels.field}
            value={fmt.value}
            unit={fmt.unit}
            sublabel={
              ecgLiveActive
                ? lens === 'INTUITIVE'
                  ? `${probeIn.toFixed(1)} in · live ECG driven`
                  : `Live ECG (${carrierAmpMv > 0.1 ? carrierAmpMv.toFixed(2) : '1.15'} mV) · 1/r³`
                : lens === 'INTUITIVE'
                  ? `${probeIn.toFixed(1)} in from chest`
                  : 'R-wave peak · 1/r³'
            }
            provenance="MODEL"
            accentColor="#06b6d4"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.labels.who}
            value={detectingHere.length ? detectingHere.map(s => s.shortName).join(' · ') : 'None'}
            sublabel={
              sensorReach[3].reachCm
                ? 'Phone can sense it'
                : `Phone needs 10${sup(Math.round(Math.log10(SENSORS[3].floorPt / b0Pt)))}× more`
            }
            provenance="MODEL"
            accentColor={detectingHere.length ? '#34d399' : undefined}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.labels.meg}
            value={vsMeg >= 10 ? `${Math.round(vsMeg)}×` : `${vsMeg.toFixed(1)}×`}
            sublabel={lens === 'INTUITIVE' ? 'Brain field is ~75 fT' : 'Ref ~75 fT cortical MEG'}
            provenance="MODEL"
            accentColor={vsMeg >= 1 ? '#f59e0b' : undefined}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.labels.earth}
            value={`10${sup(earthLog)}`}
            unit="×"
            sublabel={plain ? 'Earth’s field is this much bigger' : 'Earth ≈ 50 µT'}
            provenance="MODEL"
            isDarkMode={isDarkMode}
          />
        </div>

        <div
          className={`p-3.5 rounded-xl border ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-mono text-slate-400 mb-2">
            <span>
              {lens === 'INTUITIVE'
                ? 'How fast the field fades with distance (drag to move the probe)'
                : 'Peak B(r) log-log (cyan) · Bentov boundary % (amber, right axis) · sensor floors'}
            </span>
            <span className="text-slate-500">{plain ? 'Drag or tap to change the distance' : 'Drag or click to set probe'}</span>
          </div>
          <div
            className="w-full h-48 cursor-crosshair touch-none select-none"
            onPointerDown={e => {
              draggingRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              setProbeCm(chartPointerCm(e));
            }}
            onPointerMove={e => {
              const cm = chartPointerCm(e);
              if (draggingRef.current) setProbeCm(cm);
              else setHoverCm(cm);
            }}
            onPointerUp={e => {
              draggingRef.current = false;
              e.currentTarget.releasePointerCapture(e.pointerId);
            }}
            onPointerLeave={() => setHoverCm(null)}
          >
            <CanvasStage
              onDraw={drawChart}
              mode="ondemand"
              redrawKey={`${probeCm}|${hoverCm}|${b0Pt.toFixed(2)}|${isDarkMode}`}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel="Log-log cardiac magnetic field attenuation chart with sensor detection floors"
            />
          </div>
        </div>

        <DualLensPanel
          moduleId="mcg_dipole"
          laymanTitle="The Invisible Magnetic Bubble Around Your Heart"
          laymanBody="Every heartbeat is an electrical pulse, and electricity in motion makes a magnetic field. Yours is strongest right at your chest and fades very fast: double the distance and it drops to one-eighth. It's real and measurable, but so faint that only shielded lab sensors can pick it up; your phone's compass can't."
          laymanTakeaway="Intuitive cue: Drag the probe outward and watch the sensor list shrink. Within a hand's width, the field is already a tiny fraction of what it is at the skin."
          classicalTitle="Quantitative Magnetocardiography (MCG) & Maxwell Wave Physics"
          classicalBody="Myocardial ionic currents (Na⁺/K⁺/Ca²⁺) generate a quasi-static magnetic dipole peaking near ~50 pT at the anterior chest wall during the R-wave. That's roughly 100–1,000× cortical MEG (~50–100 fT) and ~10⁶× weaker than Earth's ~50 µT field, falling off as 1/r³. The heart vector points ~55° down and to the left and traces a QRS loop each beat (vector MCG). SQUIDs and OPMs in shielded rooms resolve it to tens of centimetres; fluxgates need averaging and phone magnetometers cannot detect it. Radiating EM waves are strictly transverse (E ⊥ B)."
          classicalFormula="B(r) ≈ B₀ · (r₀ / r)³ · r_max = r₀ · (B₀ / B_floor)^(1/3) · B = ∇×A"
          frontierTitle="Vector/Scalar Potentials (A, Φ) & Bentov Boundary Distance Profile"
          frontierBody="Non-mainstream 'scalar wave' claims lack peer-reviewed detection of propagating longitudinal vacuum EM waves. Standard quantum electrodynamics does confirm physical phase shifts from the curl-free vector potential A and scalar potential Φ (Aharonov–Bohm effect). Bentov (Fig. 19) charted a sharp near-field capacitive knee near 4 inches (10 cm), tapering past 18 inches. That curve is plotted here against the measured 1/r³ field for comparison."
          frontierCitation="Palantzas & Anagnostouli (2026) · Burleson & Schwartz (2005) · Bentov (1977) Fig. 19 · Zohuri (2025)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
