import React, { useContext, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Orbit,
  Layers,
  Sparkles,
  Play,
  Pause,
  Wind,
  Camera
} from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { ThreeStage, ThreeSceneHandles } from '../shared/ThreeStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import { HvmbMetrics } from '../../types';

interface HvmbHeartModuleProps {
  id: string;
  index: number;
  hvmb: HvmbMetrics;
  bpm: number;
  lastBeatTime: number;
  coherenceScore: number;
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

type SegmentFocus = 'ALL' | 'BASAL' | 'APICAL';
type CameraPresetId = 'OBLIQUE' | 'APEX' | 'BASE' | 'DISSECTION';

interface CameraPreset {
  id: CameraPresetId;
  label: string;
  pos: [number, number, number];
  target: [number, number, number];
}

const CAMERA_PRESETS: CameraPreset[] = [
  { id: 'OBLIQUE', label: '3/4', pos: [0.55, 0.72, 5.0], target: [0, -0.1, 0] },
  { id: 'APEX', label: 'Apex Vortex', pos: [0.18, -4.3, 1.35], target: [0, -0.35, 0] },
  { id: 'BASE', label: 'Basal Collar', pos: [0.15, 4.25, 1.5], target: [0, 0.08, 0] },
  { id: 'DISSECTION', label: 'Ribbon', pos: [0, 0.35, 6.2], target: [0, 0, 0] }
];

interface CardiacPhaseInfo {
  id: string;
  midpoint: number;
  empiricalLabel: string;
  intuitiveLabel: string;
  shortDesc: string;
  plainDesc: string;
}

const CARDIAC_PHASES: CardiacPhaseInfo[] = [
  {
    id: 'IVC',
    midpoint: 0.05,
    empiricalLabel: 'IVC Narrowing',
    intuitiveLabel: 'Gather',
    shortDesc: 'Basal loop tightens around the chamber as ventricular pressure builds.',
    plainDesc: 'The top ring of muscle tightens as pressure builds inside the heart.'
  },
  {
    id: 'EJECTION',
    midpoint: 0.24,
    empiricalLabel: 'Systolic Wringing',
    intuitiveLabel: 'Spiral Squeeze',
    shortDesc: 'Descending and ascending helices counter-twist to launch the blood vortex.',
    plainDesc: 'The spiral muscle wrings like a towel and pushes blood out in a swirl.'
  },
  {
    id: 'IVR',
    midpoint: 0.45,
    empiricalLabel: 'IVR Suction',
    intuitiveLabel: 'Elastic Untwist',
    shortDesc: 'Stored helical recoil opens rapidly, creating active suction to pull blood in.',
    plainDesc: 'The muscle springs back and untwists, sucking fresh blood in.'
  },
  {
    id: 'FILLING',
    midpoint: 0.64,
    empiricalLabel: 'Rapid Filling',
    intuitiveLabel: 'Refill',
    shortDesc: 'Ventricular walls widen smoothly as swirling inflow refills the apex.',
    plainDesc: 'The heart widens as swirling blood fills it back up.'
  },
  {
    id: 'DIASTASIS',
    midpoint: 0.88,
    empiricalLabel: 'Diastasis',
    intuitiveLabel: 'Quiet Pause',
    shortDesc: 'Isoelectric mechanical stillness before the next depolarization wave.',
    plainDesc: 'A short quiet rest before the next beat starts.'
  }
];

function getCardiacPhaseInfo(phase: number): CardiacPhaseInfo {
  if (phase < 0.1) return CARDIAC_PHASES[0];
  if (phase < 0.38) return CARDIAC_PHASES[1];
  if (phase < 0.52) return CARDIAC_PHASES[2];
  if (phase < 0.76) return CARDIAC_PHASES[3];
  return CARDIAC_PHASES[4];
}

// 18 anatomical control points tracing Torrent-Guasp's continuous HVMB:
// Right Basal -> Left Basal -> Basal-Apical Fold -> Descending -> Apical Dimple -> Ascending
const HVMB_CONTROL_PTS: [number, number, number][] = [
  [0.36, 0.84, 1.06],   // 0  RB start (pulmonary outflow anterior)
  [1.16, 0.78, 0.56],   // 1  RB lateral right
  [1.26, 0.62, -0.44],  // 2  RB posterior-right
  [0.58, 0.52, -1.14],  // 3  LB posterior
  [-0.58, 0.48, -1.04], // 4  LB posterior-left
  [-1.22, 0.42, -0.22], // 5  LB lateral left
  [-1.08, 0.35, 0.68],  // 6  LB anterior-left
  [-0.32, 0.22, 1.06],  // 7  Basal-to-Apical anterior fold
  [0.64, -0.14, 0.86],  // 8  DS upper descent
  [0.92, -0.58, 0.04],  // 9  DS mid-lateral descent
  [0.44, -1.04, -0.56], // 10 DS lower posterior spiral
  [-0.22, -1.32, -0.22],// 11 Apical vortex outer rim
  [-0.14, -1.40, 0.24], // 12 Apical figure-8 hairpin dimple
  [0.32, -1.04, 0.44],  // 13 AS inner launch
  [0.54, -0.46, -0.12], // 14 AS mid counter-helix
  [0.14, 0.14, -0.64],  // 15 AS upper inner spiral
  [-0.40, 0.62, -0.20], // 16 AS sub-aortic climb
  [-0.16, 0.94, 0.34]   // 17 AS termination (aortic root)
];

const BAND_SEGMENTS = 144;
const RING_VERTS = 7; // 6-sided beveled ribbon cross-section + 1 UV seam closure

// Cross-section profile in local (width, thickness) coordinates
const PROFILE_W = [-1.0, -0.74, 0.74, 1.0, 0.74, -0.74, -1.0];
const PROFILE_T = [0.0, 1.0, 1.0, 0.0, -1.0, -1.0, 0.0];
const PROFILE_V = [0.0, 0.18, 0.38, 0.5, 0.68, 0.88, 1.0];

// Reusable module-scope scratch objects (ZERO per-frame GC allocations)
const _pPrev = new THREE.Vector3();
const _pCurr = new THREE.Vector3();
const _pNext = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _prevTan = new THREE.Vector3();
const _norm = new THREE.Vector3();
const _binorm = new THREE.Vector3();
const _rotAxis = new THREE.Vector3();
const _rotQuat = new THREE.Quaternion();
const _wVec = new THREE.Vector3();
const _tVec = new THREE.Vector3();
const _tmpPt = new THREE.Vector3();
const _camGoalPos = new THREE.Vector3();
const _camGoalTarget = new THREE.Vector3();

const C_RB = new THREE.Color(0xf43f5e);     // Right Basal crimson-rose
const C_LB = new THREE.Color(0xfb7185);     // Left Basal warm coral
const C_DS = new THREE.Color(0x06b6d4);     // Descending cyan
const C_AS = new THREE.Color(0xf59e0b);     // Ascending amber-gold
const C_WAVE = new THREE.Color(0xfef3c7);   // Depolarization incandescent crest
const C_DIM = new THREE.Color(0x1e293b);    // Muted non-focused segment slate
const _cTmp = new THREE.Color();

/**
 * Zero-allocation C1-smooth Catmull-Rom evaluation along the 18 Torrent-Guasp HVMB control points,
 * with physiological basal/apical counter-twist, systolic radial shortening, and smooth dissection unwrap.
 */
function sampleHvmbPoint(
  u: number,
  explode: number,
  twistRad: number,
  systolicEnv: number,
  target: THREE.Vector3
) {
  const clampedU = Math.max(0, Math.min(1, u));
  const maxIdx = HVMB_CONTROL_PTS.length - 1;
  const scaled = clampedU * maxIdx;
  const i1 = Math.min(maxIdx - 1, Math.floor(scaled));
  const i0 = Math.max(0, i1 - 1);
  const i2 = Math.min(maxIdx, i1 + 1);
  const i3 = Math.min(maxIdx, i1 + 2);
  const t = scaled - i1;
  const t2 = t * t;
  const t3 = t2 * t;

  const p0 = HVMB_CONTROL_PTS[i0];
  const p1 = HVMB_CONTROL_PTS[i1];
  const p2 = HVMB_CONTROL_PTS[i2];
  const p3 = HVMB_CONTROL_PTS[i3];

  let fx =
    0.5 *
    (2 * p1[0] +
      (-p0[0] + p2[0]) * t +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
      (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
  let fy =
    0.5 *
    (2 * p1[1] +
      (-p0[1] + p2[1]) * t +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
  let fz =
    0.5 *
    (2 * p1[2] +
      (-p0[2] + p2[2]) * t +
      (2 * p0[2] - 5 * p1[2] + 4 * p2[2] - p3[2]) * t2 +
      (-p0[2] + 3 * p1[2] - 3 * p2[2] + p3[2]) * t3);

  // Physiological counter-rotation wringing: apex twists +, base counter-twists slightly -
  const apexDepth = Math.max(0, Math.min(1, (0.7 - fy) / 2.1));
  const localTwist = twistRad * (apexDepth * 1.15 - 0.22);
  const cosTw = Math.cos(localTwist);
  const sinTw = Math.sin(localTwist);
  const rx = fx * cosTw - fz * sinTw;
  const rz = fx * sinTw + fz * cosTw;

  // Radial narrowing & mild apex-to-base longitudinal shortening during systolic ejection
  const radialScale = 1 - systolicEnv * (0.06 + 0.08 * apexDepth);
  fx = rx * radialScale;
  fz = rz * radialScale;
  fy = fy + systolicEnv * apexDepth * 0.14;

  // Dissected Torrent-Guasp straight ribbon coordinates (classic anatomical unwrap)
  const ux = (clampedU - 0.5) * 5.2;
  const uy = Math.sin(clampedU * Math.PI * 2) * 0.24 - 0.05;
  const uz = Math.cos(clampedU * Math.PI * 3) * 0.16;

  const k = explode;
  target.set(
    fx * (1 - k) + ux * k,
    fy * (1 - k) + uy * k,
    fz * (1 - k) + uz * k
  );
}

/**
 * Generates procedural striated myocardial fiber albedo & bump textures (zero 404 dependencies).
 */
function createMyocardialFiberTextures(maxAnisotropy: number): {
  albedoMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 256;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const actx = albedoCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bctx = bumpCanvas.getContext('2d');

  if (actx && bctx) {
    // Neutral light base so vertexColors drive anatomical segment hues cleanly
    actx.fillStyle = '#e2e8f0';
    actx.fillRect(0, 0, w, h);

    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, w, h);

    // Longitudinal helical muscle fascicle striations
    for (let y = 0; y < h; y += 2) {
      const wave =
        Math.sin((y / h) * Math.PI * 26) * 0.55 +
        Math.sin((y / h) * Math.PI * 62 + 1.3) * 0.3 +
        Math.cos((y / h) * Math.PI * 12) * 0.15;
      const lumA = Math.round(212 + wave * 34);
      actx.fillStyle = `rgb(${lumA},${lumA},${Math.min(255, lumA + 4)})`;
      actx.fillRect(0, y, w, 2);

      const lumB = Math.round(128 + wave * 64);
      bctx.fillStyle = `rgb(${lumB},${lumB},${lumB})`;
      bctx.fillRect(0, y, w, 2);
    }

    // Subtle sarcomere micro-banding perpendicular to fiber bundles
    actx.fillStyle = 'rgba(255,255,255,0.06)';
    bctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (let x = 0; x < w; x += 12) {
      actx.fillRect(x, 0, 2, h);
      bctx.fillRect(x, 0, 2, h);
    }
  }

  const albedoMap = new THREE.CanvasTexture(albedoCanvas);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.wrapT = THREE.RepeatWrapping;
  albedoMap.repeat.set(9, 1);
  albedoMap.anisotropy = Math.min(8, maxAnisotropy);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(9, 1);
  bumpMap.anisotropy = Math.min(8, maxAnisotropy);

  return { albedoMap, bumpMap };
}

/**
 * Generates a soft radial ground contact shadow texture (procedural CanvasTexture).
 */
function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.04,
      size / 2,
      size / 2,
      size * 0.48
    );
    grad.addColorStop(0, 'rgba(6, 182, 212, 0.24)');
    grad.addColorStop(0.42, 'rgba(15, 23, 42, 0.36)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Allocates the single persistent volumetric HVMB BufferGeometry once.
 */
function createPersistentHvmbGeometry(): THREE.BufferGeometry {
  const vertexCount = (BAND_SEGMENTS + 1) * RING_VERTS;
  const positions = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const indices: number[] = [];

  for (let i = 0; i <= BAND_SEGMENTS; i++) {
    const u = i / BAND_SEGMENTS;
    for (let j = 0; j < RING_VERTS; j++) {
      const uvIdx = (i * RING_VERTS + j) * 2;
      uvs[uvIdx] = u;
      uvs[uvIdx + 1] = PROFILE_V[j];
    }
    if (i < BAND_SEGMENTS) {
      const rowA = i * RING_VERTS;
      const rowB = (i + 1) * RING_VERTS;
      for (let j = 0; j < RING_VERTS - 1; j++) {
        const a = rowA + j;
        const b = rowA + j + 1;
        const c = rowB + j;
        const d = rowB + j + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Updates the persistent volumetric HVMB geometry in-place using a parallel-transport frame
 * (zero twist-flip at apex, zero heap allocations per frame).
 */
function updateHvmbGeometryInPlace(
  geo: THREE.BufferGeometry,
  explode: number,
  twistRad: number,
  systolicEnv: number,
  waveU: number,
  waveActive: boolean,
  focus: SegmentFocus,
  halfWidth = 0.19,
  halfThick = 0.044
) {
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const colAttr = geo.getAttribute('color') as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const colArr = colAttr.array as Float32Array;

  for (let i = 0; i <= BAND_SEGMENTS; i++) {
    const u = i / BAND_SEGMENTS;
    sampleHvmbPoint(Math.max(0, u - 0.004), explode, twistRad, systolicEnv, _pPrev);
    sampleHvmbPoint(u, explode, twistRad, systolicEnv, _pCurr);
    sampleHvmbPoint(Math.min(1, u + 0.004), explode, twistRad, systolicEnv, _pNext);

    _tan.subVectors(_pNext, _pPrev).normalize();

    if (i === 0) {
      // Initial smooth frame
      _norm.set(0, 1, 0);
      if (Math.abs(_tan.dot(_norm)) > 0.92) _norm.set(1, 0, 0);
      _binorm.crossVectors(_tan, _norm).normalize();
      _norm.crossVectors(_binorm, _tan).normalize();
      _prevTan.copy(_tan);
    } else {
      // Parallel transport previous normal onto new tangent (eliminates vertical pole flips)
      _rotAxis.crossVectors(_prevTan, _tan);
      const axisLen = _rotAxis.length();
      if (axisLen > 1e-5) {
        const dot = Math.max(-1, Math.min(1, _prevTan.dot(_tan)));
        const angle = Math.acos(dot);
        _rotQuat.setFromAxisAngle(_rotAxis.divideScalar(axisLen), angle);
        _norm.applyQuaternion(_rotQuat).normalize();
      }
      _binorm.crossVectors(_tan, _norm).normalize();
      _norm.crossVectors(_binorm, _tan).normalize();
      _prevTan.copy(_tan);
    }

    // Gentle anatomical Möbius ribbon roll (unrolls flat when exploded)
    const ribbonRoll = u * Math.PI * 1.85 * (1 - explode * 0.85);
    const cosR = Math.cos(ribbonRoll);
    const sinR = Math.sin(ribbonRoll);

    // Subtle anatomical tapering at apical hairpin and ends
    const endTaper = 0.82 + 0.18 * Math.sin(u * Math.PI);
    const wMag = halfWidth * endTaper;
    const tMag = halfThick * (0.85 + 0.15 * endTaper);

    _wVec
      .set(0, 0, 0)
      .addScaledVector(_binorm, cosR * wMag)
      .addScaledVector(_norm, sinR * wMag);
    _tVec
      .set(0, 0, 0)
      .addScaledVector(_binorm, -sinR * tMag)
      .addScaledVector(_norm, cosR * tMag);

    // Base segment color (4 true Torrent-Guasp regions)
    if (u < 0.23) {
      _cTmp.copy(C_RB);
    } else if (u < 0.46) {
      _cTmp.copy(C_RB).lerp(C_LB, Math.min(1, (u - 0.23) / 0.08));
      if (u > 0.41) {
        _cTmp.lerp(C_DS, (u - 0.41) / 0.05);
      }
    } else if (u < 0.73) {
      _cTmp.copy(C_DS);
      if (u > 0.68) {
        _cTmp.lerp(C_AS, (u - 0.68) / 0.05);
      }
    } else {
      _cTmp.copy(C_AS);
    }

    // Segment isolation dimming
    const isBasal = u < 0.46;
    if ((focus === 'BASAL' && !isBasal) || (focus === 'APICAL' && isBasal)) {
      _cTmp.lerp(C_DIM, 0.78);
    }

    // Traveling QRS-T electrophysiological excitation glow right across the band vertices
    if (waveActive) {
      const dist = u - waveU;
      if (dist <= 0.055 && dist >= -0.16) {
        const glow =
          dist > 0
            ? Math.exp(-Math.pow(dist / 0.025, 2))
            : Math.exp(-Math.pow(dist / 0.085, 2));
        _cTmp.lerp(C_WAVE, glow * 0.78);
      }
    }

    const ringBase = i * RING_VERTS;
    for (let j = 0; j < RING_VERTS; j++) {
      const pw = PROFILE_W[j];
      const pt = PROFILE_T[j];
      const vIdx = (ringBase + j) * 3;
      posArr[vIdx] = _pCurr.x + _wVec.x * pw + _tVec.x * pt;
      posArr[vIdx + 1] = _pCurr.y + _wVec.y * pw + _tVec.y * pt;
      posArr[vIdx + 2] = _pCurr.z + _wVec.z * pw + _tVec.z * pt;

      colArr[vIdx] = _cTmp.r;
      colArr[vIdx + 1] = _cTmp.g;
      colArr[vIdx + 2] = _cTmp.b;
    }
  }

  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
}

export const HvmbHeartModule: React.FC<HvmbHeartModuleProps> = ({
  id,
  index,
  hvmb,
  bpm,
  lastBeatTime,
  coherenceScore,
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
  const isIntuitive = globalLens === 'INTUITIVE';

  const [explodeRatio, setExplodeRatio] = useState(0);
  const [segmentFocus, setSegmentFocus] = useState<SegmentFocus>('ALL');
  const [showScalarField, setShowScalarField] = useState(true);
  const [showBloodVortex, setShowBloodVortex] = useState(true);
  const [wireframeMode, setWireframeMode] = useState(false);
  const [animateBeat, setAnimateBeat] = useState(true);
  const [scrubPhase, setScrubPhase] = useState(0.24);
  const [activePreset, setActivePreset] = useState<CameraPresetId>('OBLIQUE');

  // Camera transition target ref (cleared when reached or user drags OrbitControls)
  const cameraTransitionRef = useRef<{
    active: boolean;
    pos: [number, number, number];
    target: [number, number, number];
  }>({ active: false, pos: [0.55, 0.72, 5.0], target: [0, -0.1, 0] });

  const livePhaseRef = useRef(0.24);

  // Sync live metrics & UI flags into refs so Three.js loop never restarts
  const liveRef = useRef({
    hvmb,
    bpm,
    lastBeatTime,
    coherenceScore,
    explodeRatio,
    segmentFocus,
    showScalarField,
    showBloodVortex,
    wireframeMode,
    animateBeat,
    scrubPhase
  });
  liveRef.current = {
    hvmb,
    bpm,
    lastBeatTime,
    coherenceScore,
    explodeRatio,
    segmentFocus,
    showScalarField,
    showBloodVortex,
    wireframeMode,
    animateBeat,
    scrubPhase
  };

  const scrubbedPhaseInfo = useMemo(() => getCardiacPhaseInfo(scrubPhase), [scrubPhase]);

  const stateMeta = useMemo(() => {
    switch (hvmb.mobiusState) {
      case 'PHASE_CONJUGATE':
        return {
          color: '#22d3ee',
          empirical: 'Phase Conjugate',
          intuitive: 'Smooth Spiral Lock'
        };
      case 'COILED_FLOW':
        return {
          color: '#f59e0b',
          empirical: 'Coiled Flow',
          intuitive: 'Steady Wringing'
        };
      case 'TURBULENT_VORTEX':
        return {
          color: '#fb7185',
          empirical: 'Turbulent Vortex',
          intuitive: 'Choppy Rhythm'
        };
      default:
        return {
          color: '#94a3b8',
          empirical: 'Calibrating',
          intuitive: 'Settling Signal'
        };
    }
  }, [hvmb.mobiusState]);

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
  };

  const handleTogglePlay = () => {
    if (animateBeat) {
      setScrubPhase(livePhaseRef.current);
      setAnimateBeat(false);
    } else {
      setAnimateBeat(true);
    }
  };

  const handleInitScene = (handles: ThreeSceneHandles) => {
    const { scene, camera, controls, renderer, isSoftwareGl } = handles;
    const root = new THREE.Group();
    scene.add(root);

    // Yield scripted camera transition immediately when user grabs OrbitControls
    const onControlStart = () => {
      cameraTransitionRef.current.active = false;
    };
    controls.addEventListener('start', onControlStart);

    // 1. Procedural Striated Myocardial Fiber Textures
    const { albedoMap, bumpMap } = createMyocardialFiberTextures(
      renderer.capabilities.getMaxAnisotropy()
    );
    const shadowTex = createContactShadowTexture();

    // 2. Persistent Volumetric HVMB Myocardial Band (Zero per-frame allocation)
    const ribbonGeo = createPersistentHvmbGeometry();
    const ribbonMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      map: albedoMap,
      bumpMap,
      bumpScale: 0.025,
      roughness: 0.34,
      metalness: 0.18,
      clearcoat: 0.58,
      clearcoatRoughness: 0.24,
      sheen: 0.35,
      sheenRoughness: 0.55,
      sheenColor: new THREE.Color(0x94a3b8),
      emissive: new THREE.Color(0x0b1628),
      emissiveIntensity: 0.28
    });
    const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
    ribbonMesh.castShadow = !isSoftwareGl;
    ribbonMesh.receiveShadow = !isSoftwareGl;
    root.add(ribbonMesh);

    // Initial geometry fill
    updateHvmbGeometryInPlace(ribbonGeo, 0, 0, 0, 0, false, 'ALL');

    // 3. Translucent LV Endocardial Chamber Core
    const coreGeo = new THREE.SphereGeometry(0.56, 28, 22);
    coreGeo.scale(0.82, 1.38, 0.82);
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: 0x0ea5e9,
      roughness: 0.18,
      metalness: 0.05,
      transmission: isSoftwareGl ? 0 : 0.58,
      ior: 1.38,
      thickness: 0.8,
      transparent: true,
      opacity: isSoftwareGl ? 0.16 : 0.26,
      depthWrite: false,
      emissive: new THREE.Color(0x0284c7),
      emissiveIntensity: 0.2
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.position.y = -0.26;
    coreMesh.renderOrder = 2;
    root.add(coreMesh);

    // 4. Internal LV Helical Blood Vortex (Streamlines + Swirling Flow Particles)
    const vortexGroup = new THREE.Group();
    const vortexLineMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.42
    });
    for (let strand = 0; strand < 3; strand++) {
      const pts: THREE.Vector3[] = [];
      const baseAngle = (strand / 3) * Math.PI * 2;
      for (let s = 0; s <= 44; s++) {
        const t = s / 44;
        const y = -1.12 + t * 1.75;
        const r = 0.12 + 0.34 * Math.sin(t * Math.PI * 0.92);
        const ang = baseAngle + t * Math.PI * 3.4;
        pts.push(new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r));
      }
      const vGeo = new THREE.BufferGeometry().setFromPoints(pts);
      vortexGroup.add(new THREE.Line(vGeo, vortexLineMat));
    }

    const bloodCount = 84;
    const bloodPositions = new Float32Array(bloodCount * 3);
    const bloodParams = new Float32Array(bloodCount * 2); // [t in 0..1, angleOffset]
    for (let i = 0; i < bloodCount; i++) {
      bloodParams[i * 2] = Math.random();
      bloodParams[i * 2 + 1] = Math.random() * Math.PI * 2;
    }
    const bloodGeo = new THREE.BufferGeometry();
    bloodGeo.setAttribute('position', new THREE.BufferAttribute(bloodPositions, 3));
    const bloodMat = new THREE.PointsMaterial({
      color: 0x7dd3fc,
      size: 0.048,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const bloodPoints = new THREE.Points(bloodGeo, bloodMat);
    vortexGroup.add(bloodPoints);
    root.add(vortexGroup);

    // 5. Depolarization Wavefront Tracer Beacon + Halo
    const pulseGroup = new THREE.Group();
    const pulseGeo = new THREE.SphereGeometry(0.085, 16, 16);
    const pulseMat = new THREE.MeshStandardMaterial({
      color: 0xfef9c3,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.4,
      roughness: 0.12
    });
    pulseGroup.add(new THREE.Mesh(pulseGeo, pulseMat));

    const haloGeo = new THREE.SphereGeometry(0.15, 16, 16);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    pulseGroup.add(new THREE.Mesh(haloGeo, haloMat));
    root.add(pulseGroup);

    // 6. Aharonov-Bohm Counter-Wound Scalar Potential Torus
    const scalarGroup = new THREE.Group();
    const torusCount = 12;
    const ringMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.26
    });
    for (let k = 0; k < torusCount; k++) {
      const phi = (k / torusCount) * Math.PI * 2;
      const pts: THREE.Vector3[] = [];
      const steps = 44;
      for (let s = 0; s <= steps; s++) {
        const theta = (s / steps) * Math.PI * 2;
        const R = 1.68;
        const r = 1.15;
        pts.push(
          new THREE.Vector3(
            (R + r * Math.cos(theta)) * Math.cos(phi),
            r * Math.sin(theta) * 1.15 - 0.1,
            (R + r * Math.cos(theta)) * Math.sin(phi)
          )
        );
      }
      scalarGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ringMat));
    }

    const particleCount = 160;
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
      size: 0.052,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    scalarGroup.add(new THREE.Points(particleGeo, particleMat));
    root.add(scalarGroup);

    // 7. Ground Contact Shadow + Subtle Observatory Calibration Ring
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 3.4),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.55
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -1.72;
    root.add(shadowPlane);

    const calRingPts: THREE.Vector3[] = [];
    for (let s = 0; s <= 64; s++) {
      const a = (s / 64) * Math.PI * 2;
      calRingPts.push(new THREE.Vector3(Math.cos(a) * 1.55, -1.7, Math.sin(a) * 1.55));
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
    let syntheticPhase = 0.22;
    let lastKnownBeatTs = 0;
    let lastFocus: SegmentFocus = 'ALL';
    let lastWaveU = -1;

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

        // Beat phase progression (smoothly anchored to live beats without harsh jump)
        if (state.animateBeat) {
          if (state.lastBeatTime > 0 && state.lastBeatTime !== lastKnownBeatTs) {
            lastKnownBeatTs = state.lastBeatTime;
            // Gently phase-lock when a new R-peak arrives
            if (syntheticPhase > 0.65 || syntheticPhase < 0.15) {
              syntheticPhase = 0.02;
            }
          }
          syntheticPhase = (syntheticPhase + dt / beatPeriodSec) % 1;
        } else {
          syntheticPhase = state.scrubPhase;
        }
        livePhaseRef.current = syntheticPhase;

        // Physiological systolic wringing envelope (IVC ramp -> peak ejection -> IVR elastic recoil)
        let targetSystole = 0;
        if (syntheticPhase < 0.1) {
          targetSystole = (syntheticPhase / 0.1) * 0.25;
        } else if (syntheticPhase < 0.38) {
          const u = (syntheticPhase - 0.1) / 0.28;
          targetSystole = 0.25 + 0.75 * Math.sin(u * Math.PI * 0.85);
        } else if (syntheticPhase < 0.56) {
          const u = (syntheticPhase - 0.38) / 0.18;
          targetSystole = Math.max(0, 0.58 * (1 - u) * (1 - u));
        }

        const twistAmpRad = ((state.hvmb.apicalTwistDeg || 14.5) * Math.PI) / 180;
        const targetTwist = targetSystole * twistAmpRad * 1.65;

        smoothExplode = THREE.MathUtils.damp(smoothExplode, state.explodeRatio, 7.5, dt);
        smoothTwist = THREE.MathUtils.damp(smoothTwist, targetTwist, 12, dt);
        smoothSystole = THREE.MathUtils.damp(smoothSystole, targetSystole, 12, dt);

        // Action-potential wavefront sweeps u = 0 -> 1 across systole & early repolarization
        const waveActive = syntheticPhase < 0.62;
        const waveU = Math.min(1, syntheticPhase / 0.56);

        // Update persistent geometry in-place when any deformation/wave/focus param moved
        if (
          Math.abs(smoothExplode - state.explodeRatio) > 0.0005 ||
          Math.abs(waveU - lastWaveU) > 0.002 ||
          lastFocus !== state.segmentFocus ||
          state.animateBeat
        ) {
          lastWaveU = waveU;
          lastFocus = state.segmentFocus;
          updateHvmbGeometryInPlace(
            ribbonGeo,
            smoothExplode,
            smoothTwist,
            smoothSystole,
            waveU,
            waveActive,
            state.segmentFocus
          );
        }

        ribbonMat.wireframe = state.wireframeMode;

        // Wavefront beacon slides smoothly along the active band crest
        sampleHvmbPoint(
          Math.min(0.99, waveU),
          smoothExplode,
          smoothTwist,
          smoothSystole,
          _tmpPt
        );
        pulseGroup.position.copy(_tmpPt);
        pulseGroup.scale.setScalar(0.75 + smoothSystole * 0.55);
        pulseGroup.visible = waveActive;

        // Endocardial core shrinks on systolic wringing and fades when unwrapped
        const foldedVis = Math.max(0, 1 - smoothExplode * 1.4);
        coreMesh.visible = foldedVis > 0.02;
        coreMat.opacity = (isSoftwareGl ? 0.16 : 0.26) * foldedVis * (0.82 + smoothSystole * 0.35);
        const squeeze = 1 - smoothSystole * 0.13;
        coreMesh.scale.set(0.82 * squeeze, 1.38 * (1 - smoothSystole * 0.06), 0.82 * squeeze);

        // LV Blood Vortex spins upward during ejection and coils downward during diastolic suction
        vortexGroup.visible = state.showBloodVortex && foldedVis > 0.05;
        if (vortexGroup.visible) {
          const isEjecting = syntheticPhase >= 0.08 && syntheticPhase < 0.42;
          const flowDir = isEjecting ? 1 : -0.65;
          const swirlSpeed = (isEjecting ? 1.45 : 0.72) * (state.animateBeat ? 1 : 0.12);
          vortexGroup.rotation.y += dt * swirlSpeed * flowDir;
          vortexLineMat.opacity = 0.38 * foldedVis * (0.7 + smoothSystole * 0.5);
          bloodMat.opacity = 0.85 * foldedVis;

          const bAttr = bloodGeo.getAttribute('position') as THREE.BufferAttribute;
          const bArr = bAttr.array as Float32Array;
          for (let i = 0; i < bloodCount; i++) {
            let tVal = bloodParams[i * 2] + dt * 0.55 * flowDir * (state.animateBeat ? 1 : 0.08);
            if (tVal > 1) tVal -= 1;
            if (tVal < 0) tVal += 1;
            bloodParams[i * 2] = tVal;

            const ang = bloodParams[i * 2 + 1] + tVal * Math.PI * 3.8;
            const r = (0.1 + 0.32 * Math.sin(tVal * Math.PI * 0.92)) * squeeze;
            bArr[i * 3] = Math.cos(ang) * r;
            bArr[i * 3 + 1] = -1.1 + tVal * 1.72;
            bArr[i * 3 + 2] = Math.sin(ang) * r;
          }
          bAttr.needsUpdate = true;
        }

        // Counter-wound Aharonov-Bohm Scalar Torus
        scalarGroup.visible = state.showScalarField && smoothExplode < 0.85;
        if (scalarGroup.visible) {
          const scalarNorm = Math.max(0, Math.min(1, state.hvmb.scalarCancellationIndex / 100));
          const fade = 1 - smoothExplode;
          ringMat.opacity = Math.min(0.42, 0.1 + scalarNorm * 0.26) * fade;
          particleMat.opacity = Math.min(0.85, 0.35 + scalarNorm * 0.5) * fade;
          scalarGroup.rotation.y = elapsed * 0.12;

          const pAttr = particleGeo.getAttribute('position') as THREE.BufferAttribute;
          const pArr = pAttr.array as Float32Array;
          const speed = (0.5 + scalarNorm * 0.85) * (state.animateBeat ? 1 : 0.15);
          for (let i = 0; i < particleCount; i++) {
            const dir = i % 2 === 0 ? 1 : -1;
            const phi = particleAngles[i * 2] + elapsed * 0.18 * dir;
            particleAngles[i * 2 + 1] += dt * speed * dir;
            const theta = particleAngles[i * 2 + 1];
            const R = 1.68;
            const r = 1.15;
            pArr[i * 3] = (R + r * Math.cos(theta)) * Math.cos(phi);
            pArr[i * 3 + 1] = r * Math.sin(theta) * 1.15 - 0.1;
            pArr[i * 3 + 2] = (R + r * Math.cos(theta)) * Math.sin(phi);
          }
          pAttr.needsUpdate = true;
        }

        // Ground shadow & ring gently fade when ribbon unfolds wide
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
  };

  const coachingText = useMemo(() => {
    if (hvmb.mobiusState === 'CALIBRATING') {
      return isIntuitive
        ? 'Gathering a few steady beats to model your heart’s spiral squeeze and elastic untwist.'
        : 'Sampling consecutive QRS–T complexes to lock Fridericia QTc and helical LV torsion parameters.';
    }
    if (explodeRatio > 0.65) {
      return isIntuitive
        ? 'Unwrapped dissection view: notice how the entire heart unfolds into one continuous muscular strap from right base to apex and back.'
        : 'Torrent-Guasp dissected ribbon view (RB → LB → DS → AS): drag Unwrap back to 0% to restore the counter-wound 60° double-helix.';
    }
    if (hvmb.mobiusState === 'PHASE_CONJUGATE') {
      return isIntuitive
        ? `Smooth spiral lock (${hvmb.scalarCancellationIndex.toFixed(0)}%) with ${hvmb.apicalTwistDeg.toFixed(1)}° twist—your heart is wringing and recoiling cleanly with minimal wasted effort.`
        : `Phase-conjugate helical flow (${hvmb.scalarCancellationIndex.toFixed(0)}% scalar index · ${hvmb.apicalTwistDeg.toFixed(1)}° apical twist · QTcF ${hvmb.qtcFridericia > 0 ? `${hvmb.qtcFridericia.toFixed(0)} ms` : '--'}).`;
    }
    if (hvmb.mobiusState === 'TURBULENT_VORTEX') {
      return isIntuitive
        ? 'Rhythm feels slightly choppy right now—try slowing your exhale so the spiral squeeze and elastic refill settle into one smooth wave.'
        : `Elevated inter-beat variability disrupting vortex symmetry (${hvmb.scalarCancellationIndex.toFixed(0)}% scalar cancellation); slow resonant breathing restores basal/apical phase alignment.`;
    }
    return isIntuitive
      ? `Steady wringing flow (${hvmb.apicalTwistDeg.toFixed(1)}° twist). Try the Apex Vortex camera preset to watch the figure-8 swirl from underneath.`
      : `Coiled helical flow (${hvmb.apicalTwistDeg.toFixed(1)}° apical torsion · basal/apical ratio ${hvmb.basalCoilRatio.toFixed(2)}); smooth 0.1 Hz cadence lifts phase-conjugate lock above 72%.`;
  }, [hvmb, explodeRatio, isIntuitive]);

  const specLabel = isIntuitive
    ? `Spiral Heart · Twist ${hvmb.apicalTwistDeg.toFixed(1)}° · Flow ${hvmb.scalarCancellationIndex.toFixed(0)}%`
    : `HVMB Topology · Twist ${hvmb.apicalTwistDeg.toFixed(1)}° · Scalar ${hvmb.scalarCancellationIndex.toFixed(0)}%`;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: '3D Spiral Heart Muscle', empirical: '3D Helical Ventricular Myocardial Band (HVMB)' }}
      subtitle={
        isIntuitive
          ? 'Continuous Spiral Heart Muscle · Live Wringing & Vortex Flow'
          : 'Torrent-Guasp Helical Myocardium · Aharonov–Bohm Scalar Vortex'
      }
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
      isDarkMode={isDarkMode}
      headerContent={
        <HeaderStatusReadout
          label={isIntuitive ? stateMeta.intuitive : hvmb.qtcFridericia > 0 ? `QTcF ${hvmb.qtcFridericia.toFixed(0)}ms ·` : undefined}
          value={isIntuitive ? `${hvmb.apicalTwistDeg.toFixed(1)}°` : stateMeta.empirical}
          accentColor={stateMeta.color}
        />
      }
      coachingPrefix={isIntuitive ? stateMeta.intuitive : stateMeta.empirical}
      coachingAccentColor={stateMeta.color}
      coachingCue={coachingText}
    >
      <div className="flex flex-col gap-3.5">
        {/* Layer 2: Tactile Observatory Controls */}
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl<SegmentFocus>
                options={[
                  { value: 'ALL', label: isIntuitive ? 'Whole band' : 'All 4 Segments' },
                  { value: 'BASAL', label: isIntuitive ? 'Top ring' : 'Basal Loop' },
                  { value: 'APICAL', label: isIntuitive ? 'Bottom spiral' : 'Apical Loop' }
                ]}
                value={segmentFocus}
                onChange={setSegmentFocus}
                accent="rose"
                isDarkMode={isDarkMode}
                ariaLabel={isIntuitive ? 'Show one part of the heart muscle' : 'Isolate myocardial band segment'}
              />

              <ActionToggleButton
                active={showBloodVortex}
                onClick={() => setShowBloodVortex(v => !v)}
                icon={<Wind size={12} />}
                label={isIntuitive ? 'Blood swirl' : 'LV Vortex'}
                accent="cyan"
                isDarkMode={isDarkMode}
                title={isIntuitive ? 'Show the swirling blood inside the heart' : 'Toggle internal left-ventricular swirling blood streamlines'}
              />

              <ActionToggleButton
                active={showScalarField}
                onClick={() => setShowScalarField(v => !v)}
                icon={<Sparkles size={12} />}
                label={isIntuitive ? 'Torus Field' : 'Scalar Torus'}
                accent="amber"
                isDarkMode={isDarkMode}
                title={isIntuitive ? 'Show the ring-shaped field idea around the heart (experimental)' : 'Toggle Aharonov–Bohm counter-wound scalar potential torus'}
              />

              <ActionToggleButton
                active={wireframeMode}
                onClick={() => setWireframeMode(v => !v)}
                icon={<Layers size={12} />}
                label={isIntuitive ? 'Outline' : 'Wireframe'}
                accent="violet"
                isDarkMode={isDarkMode}
              />
            </>
          }
          right={
            <ActionToggleButton
              active={!animateBeat}
              onClick={handleTogglePlay}
              icon={animateBeat ? <Pause size={12} /> : <Play size={12} />}
              label={animateBeat ? (isIntuitive ? 'Live' : 'Live Phase') : isIntuitive ? 'Paused' : 'Scrubbing'}
              accent="emerald"
              isDarkMode={isDarkMode}
              title={isIntuitive ? 'Pause the beat and slide through the squeeze and refill yourself' : 'Pause live beat to scrub manually through systolic wringing and diastolic suction'}
            />
          }
        />

        {/* Layer 3: 3D Interactive Three.js Viewport */}
        <ThreeStage
          onInit={handleInitScene}
          cameraPosition={[0.55, 0.72, 5.0]}
          cameraTarget={[0, -0.1, 0]}
          backgroundHex={0x070a10}
          fogDensity={0.032}
          isMinimized={isMinimized}
          isPowered={isPowered}
          heightClass="h-[360px]"
          specLabel={specLabel}
          controlsDock={
            <>
              <label className="flex items-center gap-2 text-[11px] font-mono text-slate-300">
                <span className="whitespace-nowrap">{isIntuitive ? 'Unroll muscle' : 'Unwrap Band'}</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={explodeRatio}
                  onChange={e => setExplodeRatio(parseFloat(e.target.value))}
                  className="w-24 accent-cyan-400 cursor-pointer"
                />
                <span className="w-8 text-right tabular-nums text-cyan-300">
                  {Math.round(explodeRatio * 100)}%
                </span>
              </label>

              <span className="text-slate-700 hidden sm:inline" aria-hidden="true">|</span>

              <div className="flex items-center gap-1">
                <Camera size={12} className="text-slate-400 mr-0.5 shrink-0" />
                {CAMERA_PRESETS.map(preset => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectCameraPreset(preset)}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 border ${
                      activePreset === preset.id
                        ? 'bg-cyan-500/20 border-cyan-400/45 text-cyan-200'
                        : 'bg-slate-900 border-slate-700/80 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {isIntuitive ? ({ OBLIQUE: 'Angle', APEX: 'From below', BASE: 'From above', DISSECTION: 'Unrolled' } as Record<string, string>)[preset.id] ?? preset.label : preset.label}
                  </button>
                ))}
              </div>
            </>
          }
        />

        {/* Calm Static Stage Selector + On-Demand Beat Scrubber (Zero Flashing in Live Mode) */}
        <div
          className={`px-3 py-2.5 rounded-lg border flex flex-col gap-2 ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          {/* Clickable 5-Stage Mechanical Reference Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[11px] text-slate-400 mr-1 whitespace-nowrap">
                {isIntuitive ? 'Inspect Stage' : 'Cycle Stages'}
              </span>
              {CARDIAC_PHASES.map(stage => {
                const isSelected = !animateBeat && scrubbedPhaseInfo.id === stage.id;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => {
                      setScrubPhase(stage.midpoint);
                      setAnimateBeat(false);
                    }}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 border ${
                      isSelected
                        ? isDarkMode
                          ? 'bg-cyan-500/20 border-cyan-500/45 text-cyan-200'
                          : 'bg-cyan-50 border-cyan-400 text-cyan-800'
                        : isDarkMode
                          ? 'border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                          : 'border-slate-200 text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {isIntuitive ? stage.intuitiveLabel : stage.empiricalLabel}
                  </button>
                );
              })}
            </div>

            {animateBeat ? (
              <span className="text-[11px] text-slate-500 font-mono whitespace-nowrap">
                {isIntuitive ? 'Tap a stage to pause and look closer' : 'Click any stage to pause & inspect'}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setAnimateBeat(true)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono border transition-colors whitespace-nowrap shrink-0 ${
                  isDarkMode
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                }`}
              >
                {isIntuitive ? 'Back to live' : 'Resume Live'}
              </button>
            )}
          </div>

          {/* Only show detailed phase text & scrubber when intentionally paused */}
          {!animateBeat && (
            <div
              className={`pt-2 border-t flex flex-col gap-2 ${
                isDarkMode ? 'border-slate-800/70' : 'border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className={isDarkMode ? 'text-slate-300' : 'text-slate-700'}>
                  {isIntuitive ? scrubbedPhaseInfo.plainDesc : scrubbedPhaseInfo.shortDesc}
                </span>
                <span className="font-mono tabular-nums text-slate-400 shrink-0">
                  {Math.round(scrubPhase * 100)}% · {Math.round(scrubPhase * (bpm > 35 ? 60000 / bpm : 930))} ms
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

          {/* Clean Unboxed 4-Segment Anatomical Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono text-slate-400">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-1.5 rounded-xs bg-[#f43f5e]" />
                <span>{isIntuitive ? 'Top right' : 'Right Basal'}</span>
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-1.5 rounded-xs bg-[#fb7185]" />
                <span>{isIntuitive ? 'Top left' : 'Left Basal'}</span>
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-1.5 rounded-xs bg-[#06b6d4]" />
                <span>{isIntuitive ? 'Spiral down' : 'Descending'}</span>
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-1.5 rounded-xs bg-[#f59e0b]" />
                <span>{isIntuitive ? 'Spiral up' : 'Ascending'}</span>
              </span>
            </div>
            <span className="text-[10px] text-slate-500">
              {isIntuitive ? 'Drag to orbit · Scroll to zoom' : '60° Counter-Wound Double Helix'}
            </span>
          </div>
        </div>

        {/* Layer 4: Calibrated Telemetry Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <MetricReadout
            label={isIntuitive ? 'Electrical Recharge' : 'QTc (Fridericia)'}
            value={hvmb.qtcFridericia > 0 ? hvmb.qtcFridericia.toFixed(0) : '--'}
            unit="ms"
            sublabel={isIntuitive ? 'Rate-adjusted reset' : 'QT / RR^(1/3)'}
            tooltip={isIntuitive ? 'How long the heart muscle takes to electrically reset after each beat, adjusted for heart rate.' : 'Rate-corrected ventricular repolarization window (Fridericia cube-root correction).'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Raw Beat Window' : 'QTc (Bazett)'}
            value={hvmb.qtcBazett > 0 ? hvmb.qtcBazett.toFixed(0) : '--'}
            unit="ms"
            sublabel={`${isIntuitive ? 'Unadjusted' : 'Raw QT'} ${hvmb.rawQtMs > 0 ? hvmb.rawQtMs.toFixed(0) : '--'} ms`}
            tooltip={isIntuitive ? 'The same reset time worked out a second, older way, next to the unadjusted time.' : 'Classic Bazett square-root rate-corrected QT interval alongside raw QT duration.'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Spark Speed' : 'QRS Width'}
            value={hvmb.qrsDuration > 0 ? hvmb.qrsDuration.toFixed(0) : '--'}
            unit="ms"
            sublabel={isIntuitive ? 'Muscle activation' : 'Ventricular depol.'}
            tooltip={isIntuitive ? 'How long the electrical spark takes to sweep through the heart muscle.' : 'Time taken for the electrical spark to sweep through the ventricular myocardial band.'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Wringing Twist' : 'Apical Twist'}
            value={hvmb.apicalTwistDeg.toFixed(1)}
            unit="°"
            sublabel={isIntuitive ? 'Towel-wring angle' : 'Systolic LV torsion'}
            tooltip={isIntuitive ? 'How far the heart twists, like wringing a towel, with each squeeze. Usually 12 to 18 degrees at rest.' : 'Estimated counter-rotational systolic twist between left-ventricular apex and base (typical resting 12–18°).'}
            accentColor="#38bdf8"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Loop Balance' : 'Basal / Apical'}
            value={hvmb.basalCoilRatio.toFixed(2)}
            unit={isIntuitive ? undefined : 'ratio'}
            sublabel={isIntuitive ? 'Collar vs. spiral' : 'RB+LB vs DS+AS'}
            tooltip={isIntuitive ? 'Balance between the top ring of muscle and the lower spiral.' : 'Mechanical balance between the basal wrapping collar and the apical descending/ascending spiral.'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Spiral Coherence' : 'Scalar Index'}
            value={hvmb.scalarCancellationIndex.toFixed(0)}
            unit="%"
            sublabel={isIntuitive ? stateMeta.intuitive : stateMeta.empirical}
            tooltip={isIntuitive ? 'A modelled score for how evenly the two spirals work together. Experimental.' : 'Modeled symmetry of counter-wound helical currents producing phase-conjugate vortex order.'}
            accentColor={stateMeta.color}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Dual-Lens Scientific Framing */}
        <DualLensPanel
          classicalTitle="Empirical Electrophysiology & Ventricular Mechanics"
          classicalBody="Tracks ventricular depolarization (QRS) and rate-corrected repolarization using both Fridericia (preferred at resting/elevated heart rates) and Bazett formulas from the live single-lead ECG stream, paired with a biomechanical systolic LV apical twist estimate (typical resting range 12–18°). Single-lead chest strap QT measurements are informational research metrics and do not replace clinical 12-lead ECG diagnostics."
          classicalFormula="QTcF = QT / RR^(1/3) · QTcB = QT / √RR · Twist_net = θ_apex(systole) − θ_base(systole)"
          frontierTitle="Oschman & Torrent-Guasp HVMB Scalar Potential Model"
          frontierBody="Francisco Torrent-Guasp demonstrated that the mammalian heart unfolds into a single continuous Helical Ventricular Myocardial Band (HVMB) coiled into counter-rotating basal and apical loops. Oschman & Oschman (2015) propose that counter-wound helical depolarization currents partially cancel far-field E/B vectors—analogous to an Aharonov–Bohm caduceus/Möbius coil—yielding a coherent scalar vector potential (Aμ) modulated by cardiac phase coherence."
          frontierCitation="Oschman JL & Oschman NH (2015), J Vortex Sci Technol 2:121 · Torrent-Guasp et al. (2001), J Thorac Cardiovasc Surg · Buckberg (2002)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
