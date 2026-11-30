import React, { useContext, useMemo, useRef, useState } from 'react';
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
  GitBranch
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
import {
  CyclePhaseBounds,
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
  /** Optional live 200 Hz 3-axis Polar H10 accelerometer buffer for real-time SCG recoil energy. */
  accBuffer?: React.MutableRefObject<{ t: number; x: number; y: number; z: number }[]>;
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
  label: string;
  pos: [number, number, number];
  target: [number, number, number];
}

const CAMERA_PRESETS: CameraPreset[] = [
  { id: 'OBLIQUE', label: '3/4', pos: [0.52, 0.65, 5.1], target: [0.05, -0.05, 0] },
  { id: 'SEPTUM', label: 'Septum ±60°', pos: [-1.15, 0.25, 3.85], target: [0.0, -0.15, 0.12] },
  { id: 'APEX', label: 'Apex Vortex', pos: [0.75, -4.25, 1.45], target: [0.15, -0.35, 0] },
  { id: 'BASE', label: 'Outflow Roots', pos: [-0.25, 4.35, 1.55], target: [0.05, 0.20, 0] },
  { id: 'DISSECTION', label: 'Ribbon', pos: [0, 0.35, 6.2], target: [0, 0, 0] }
];

interface CardiacPhaseInfo {
  id: 'IVC' | 'EJECTION' | 'IVR' | 'FILLING' | 'DIASTASIS';
  empiricalLabel: string;
  intuitiveLabel: string;
  shortDesc: string;
  plainDesc: string;
}

const CARDIAC_PHASES: CardiacPhaseInfo[] = [
  {
    id: 'IVC',
    empiricalLabel: 'IVC Narrowing',
    intuitiveLabel: 'Gather',
    shortDesc: 'His–Purkinje QRS excitation sweeps the septum; the basal loop (RB + LB) tightens as ventricular pressure climbs.',
    plainDesc: 'An electrical spark lights up the inner wall and the top muscle ring tightens as pressure builds.'
  },
  {
    id: 'EJECTION',
    empiricalLabel: 'Systolic Wringing',
    intuitiveLabel: 'Spiral Squeeze',
    shortDesc: 'Descending (+60°) then ascending (−60°) helices co-contract; the apex twists CCW (viewed from apex) as the base descends.',
    plainDesc: 'Inner and outer spiral fibers wring like a towel, twisting the tip and pushing blood up the aorta.'
  },
  {
    id: 'IVR',
    empiricalLabel: 'IVR Suction',
    intuitiveLabel: 'Elastic Untwist',
    shortDesc: 'Descending fibers relax while residual ascending recoil untwists the apex CW, lengthening the chamber to create suction.',
    plainDesc: 'The spiral springs back and untwists, opening the chamber to draw fresh blood inside.'
  },
  {
    id: 'FILLING',
    empiricalLabel: 'Rapid Filling',
    intuitiveLabel: 'Refill',
    shortDesc: 'Diastolic inflow forms a swirling vortex ring refilling both the conical LV and crescentic RV cavities.',
    plainDesc: 'Swirling fresh blood rushes in and widens both chambers smoothly.'
  },
  {
    id: 'DIASTASIS',
    empiricalLabel: 'Diastasis',
    intuitiveLabel: 'Quiet Pause',
    shortDesc: 'Isoelectric mechanical stillness before the next AV-node and His–Purkinje depolarization wave.',
    plainDesc: 'A brief quiet pause before the next heartbeat fires.'
  }
];

function computePhaseBounds(hvmb: HvmbMetrics, bpm: number): CyclePhaseBounds {
  const safeBpm = bpm > 35 && bpm < 180 ? bpm : 64;
  const rrMs = 60000 / safeBpm;
  const qrsMs = hvmb.qrsDuration && hvmb.qrsDuration >= 60 && hvmb.qrsDuration <= 160 ? hvmb.qrsDuration : 92;
  const pepMs = hvmb.pepMs && hvmb.pepMs >= 45 ? hvmb.pepMs : 92;
  const lvetMs = hvmb.lvetMs && hvmb.lvetMs >= 160 ? hvmb.lvetMs : 285;
  const qrsEnd = Math.max(0.055, Math.min(0.16, qrsMs / rrMs));
  const ivcEnd = Math.max(0.06, Math.min(0.18, pepMs / rrMs));
  const ejectEnd = Math.max(ivcEnd + 0.16, Math.min(0.56, (pepMs + lvetMs) / rrMs));
  const ivrEnd = Math.max(ejectEnd + 0.08, Math.min(0.70, ejectEnd + 0.12));
  const fillEnd = Math.max(ivrEnd + 0.12, Math.min(0.88, ivrEnd + 0.20));
  return { qrsEnd, ivcEnd, ejectEnd, ivrEnd, fillEnd };
}

function getStageMidpoint(stageId: CardiacPhaseInfo['id'], pb: CyclePhaseBounds): number {
  switch (stageId) {
    case 'IVC':
      return pb.ivcEnd * 0.52;
    case 'EJECTION':
      return (pb.ivcEnd + pb.ejectEnd) * 0.5;
    case 'IVR':
      return (pb.ejectEnd + pb.ivrEnd) * 0.5;
    case 'FILLING':
      return (pb.ivrEnd + pb.fillEnd) * 0.5;
    case 'DIASTASIS':
      return (pb.fillEnd + 0.99) * 0.5;
  }
}

function getCardiacPhaseInfo(phase: number, pb: CyclePhaseBounds): CardiacPhaseInfo {
  if (phase < pb.ivcEnd) return CARDIAC_PHASES[0];
  if (phase < pb.ejectEnd) return CARDIAC_PHASES[1];
  if (phase < pb.ivrEnd) return CARDIAC_PHASES[2];
  if (phase < pb.fillEnd) return CARDIAC_PHASES[3];
  return CARDIAC_PHASES[4];
}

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
  const [showDtMri, setShowDtMri] = useState(true);
  const [showPurkinje, setShowPurkinje] = useState(true);
  const [showBloodVortex, setShowBloodVortex] = useState(true);
  const [showScalarField, setShowScalarField] = useState(false);
  const [wireframeMode, setWireframeMode] = useState(false);
  const [animateBeat, setAnimateBeat] = useState(true);
  const [scrubPhase, setScrubPhase] = useState(0.24);
  const [activePreset, setActivePreset] = useState<CameraPresetId>('OBLIQUE');

  const cameraTransitionRef = useRef<{
    active: boolean;
    pos: [number, number, number];
    target: [number, number, number];
  }>({ active: false, pos: [0.52, 0.65, 5.1], target: [0.05, -0.05, 0] });

  const livePhaseRef = useRef(0.24);
  const accBufRef = useRef(accBuffer);
  accBufRef.current = accBuffer;

  const phaseBounds = useMemo(() => computePhaseBounds(hvmb, bpm), [hvmb, bpm]);

  const liveRef = useRef({
    hvmb,
    bpm,
    lastBeatTime,
    coherenceScore,
    phaseBounds,
    explodeRatio,
    segmentFocus,
    showDtMri,
    showPurkinje,
    showBloodVortex,
    showScalarField,
    wireframeMode,
    animateBeat,
    scrubPhase
  });
  liveRef.current = {
    hvmb,
    bpm,
    lastBeatTime,
    coherenceScore,
    phaseBounds,
    explodeRatio,
    segmentFocus,
    showDtMri,
    showPurkinje,
    showBloodVortex,
    showScalarField,
    wireframeMode,
    animateBeat,
    scrubPhase
  };

  const scrubbedPhaseInfo = useMemo(
    () => getCardiacPhaseInfo(scrubPhase, phaseBounds),
    [scrubPhase, phaseBounds]
  );
  const isScgLive = hvmb.mechanicalSource === 'SCG_LIVE';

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
    if (preset.id === 'SEPTUM') {
      setSegmentFocus('SEPTUM');
    } else if (segmentFocus === 'SEPTUM') {
      setSegmentFocus('ALL');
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

    const initPb = computePhaseBounds(liveRef.current.hvmb, liveRef.current.bpm);
    updateHvmbGeometryInPlace(ribbonGeo, 0, 0, 0, 0.24, initPb, 'ALL');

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

    // 4. Composite Biventricular Anatomy (LV Conical Cavity, RV Crescent, Aorta/Pulmonary Roots, Septum, His–Purkinje)
    const biventricular = createBiventricularStructures(isSoftwareGl);
    heartRig.add(biventricular.anatomyGroup);

    // 5. Internal LV Helical Blood Vortex (aligned inside LV cavity at x=0.22, z=0.02)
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

    // 6. Active Mechanical Contraction Front Beacon (follows sequential IVC -> DS -> AS -> IVR crest)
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

    // 7. Optional Exploratory Aharonov–Bohm Counter-Wound Scalar Torus (toggled OFF by default)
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
    let syntheticPhase = 0.24;
    let lastKnownBeatTs = 0;
    let lastFocus: SegmentFocus = 'ALL';
    let lastPhaseDrawn = -1;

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

        // Beat phase progression locked cleanly to incoming live R-peaks
        if (state.animateBeat) {
          if (state.lastBeatTime > 0 && state.lastBeatTime !== lastKnownBeatTs) {
            lastKnownBeatTs = state.lastBeatTime;
            if (syntheticPhase > 0.65 || syntheticPhase < 0.15) {
              syntheticPhase = 0.01;
            }
          }
          syntheticPhase = (syntheticPhase + dt / beatPeriodSec) % 1;
        } else {
          syntheticPhase = state.scrubPhase;
        }
        livePhaseRef.current = syntheticPhase;

        const pb = state.phaseBounds;

        // Physiological systolic wringing envelope locked to real measured PEP & LVET
        let targetSystole = 0;
        if (syntheticPhase < pb.ivcEnd) {
          targetSystole = (syntheticPhase / Math.max(0.04, pb.ivcEnd)) * 0.22;
        } else if (syntheticPhase < pb.ejectEnd) {
          const u = (syntheticPhase - pb.ivcEnd) / Math.max(0.1, pb.ejectEnd - pb.ivcEnd);
          targetSystole = 0.22 + 0.78 * Math.sin(u * Math.PI * 0.84);
        } else if (syntheticPhase < pb.ivrEnd) {
          const u = (syntheticPhase - pb.ejectEnd) / Math.max(0.06, pb.ivrEnd - pb.ejectEnd);
          targetSystole = Math.max(0, 0.56 * (1 - u) * (1 - u));
        }

        // Real-time 3-axis ACC mechanical recoil modulation (zero allocation)
        let accRecoilBoost = 1.0;
        const accBuf = accBufRef.current?.current;
        if (accBuf && accBuf.length >= 20 && state.animateBeat) {
          const an = accBuf.length;
          let mx = 0, my = 0, mz = 0;
          for (let k = an - 16; k < an; k++) {
            mx += accBuf[k].x;
            my += accBuf[k].y;
            mz += accBuf[k].z;
          }
          mx /= 16; my /= 16; mz /= 16;
          let energy = 0;
          for (let k = an - 16; k < an; k++) {
            const dx = accBuf[k].x - mx;
            const dy = accBuf[k].y - my;
            const dz = accBuf[k].z - mz;
            energy += dx * dx + dy * dy + dz * dz;
          }
          const rms = Math.sqrt(energy / 16);
          accRecoilBoost = 0.94 + Math.min(0.24, rms * 3.0);
        }

        // True 1.0x physiological net twist (apex CCW, base CW viewed from apex)
        const twistAmpRad = ((state.hvmb.apicalTwistDeg || 14.5) * Math.PI) / 180;
        const targetTwist = targetSystole * twistAmpRad * accRecoilBoost;

        smoothExplode = THREE.MathUtils.damp(smoothExplode, state.explodeRatio, 7.5, dt);
        smoothTwist = THREE.MathUtils.damp(smoothTwist, targetTwist, 12, dt);
        smoothSystole = THREE.MathUtils.damp(smoothSystole, targetSystole, 12, dt);

        // Smoothly tilt from real thoracic oblique orientation (folded) to level (dissected ribbon)
        const tiltFactor = 1 - smoothExplode;
        heartRig.rotation.set(
          THORACIC_TILT_X * tiltFactor,
          THORACIC_TILT_Y * tiltFactor,
          THORACIC_TILT_Z * tiltFactor
        );

        const needsGeoUpdate =
          Math.abs(smoothExplode - state.explodeRatio) > 0.0005 ||
          Math.abs(syntheticPhase - lastPhaseDrawn) > 0.002 ||
          lastFocus !== state.segmentFocus ||
          state.animateBeat;

        if (needsGeoUpdate) {
          lastPhaseDrawn = syntheticPhase;
          lastFocus = state.segmentFocus;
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

        // DT-MRI transmural helical fiber sheets fade smoothly when unwrapping dissected ribbon
        const foldedVis = Math.max(0, 1 - smoothExplode * 1.45);
        dtMriLines.visible = state.showDtMri && foldedVis > 0.03;
        if (dtMriLines.visible) {
          dtMriMat.opacity = (state.segmentFocus === 'SEPTUM' ? 0.74 : 0.50) * foldedVis;
        }

        // Biventricular chambers, outflow tracts, septum, and His–Purkinje conduction tree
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

        // Mechanical contraction beacon tracks active segment crest (Basal -> Descending -> Ascending)
        const mechActive = syntheticPhase >= pb.qrsEnd * 0.4 && syntheticPhase < pb.ivrEnd;
        pulseGroup.visible = mechActive;
        if (mechActive) {
          let activeU = 0.25;
          if (syntheticPhase < pb.ivcEnd) {
            activeU = 0.15 + (syntheticPhase / Math.max(0.05, pb.ivcEnd)) * 0.30;
          } else if (syntheticPhase < pb.ejectEnd) {
            const frac = (syntheticPhase - pb.ivcEnd) / Math.max(0.1, pb.ejectEnd - pb.ivcEnd);
            activeU = 0.45 + frac * 0.36;
          } else {
            const frac = (syntheticPhase - pb.ejectEnd) / Math.max(0.06, pb.ivrEnd - pb.ejectEnd);
            activeU = 0.81 + frac * 0.17;
          }
          sampleHvmbPoint(
            Math.min(0.99, activeU),
            smoothExplode,
            smoothTwist,
            smoothSystole,
            _beaconPt
          );
          pulseGroup.position.copy(_beaconPt);
          pulseGroup.scale.setScalar(0.75 + smoothSystole * 0.48);
        }

        // LV Blood Vortex synchronized to true measured IVC & Ejection boundaries
        vortexGroup.visible = state.showBloodVortex && foldedVis > 0.05;
        if (vortexGroup.visible) {
          const isEjecting = syntheticPhase >= pb.ivcEnd && syntheticPhase < pb.ejectEnd;
          const flowDir = isEjecting ? 1 : -0.65;
          const swirlSpeed = (isEjecting ? 1.45 : 0.72) * (state.animateBeat ? 1 : 0.12);
          vortexGroup.rotation.y += dt * swirlSpeed * flowDir;
          vortexLineMat.opacity = 0.36 * foldedVis * (0.7 + smoothSystole * 0.5);
          bloodMat.opacity = 0.82 * foldedVis;

          const squeeze = 1 - smoothSystole * 0.14;
          const bAttr = bloodGeo.getAttribute('position') as THREE.BufferAttribute;
          const bArr = bAttr.array as Float32Array;
          for (let i = 0; i < bloodCount; i++) {
            let tVal = bloodParams[i * 2] + dt * 0.55 * flowDir * (state.animateBeat ? 1 : 0.08);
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

        // Optional Exploratory Aharonov–Bohm Scalar Torus
        scalarGroup.visible = state.showScalarField && smoothExplode < 0.85;
        if (scalarGroup.visible) {
          const scalarNorm = Math.max(0, Math.min(1, state.hvmb.scalarCancellationIndex / 100));
          const fade = 1 - smoothExplode;
          ringMat.opacity = Math.min(0.40, 0.10 + scalarNorm * 0.24) * fade;
          particleMat.opacity = Math.min(0.82, 0.35 + scalarNorm * 0.48) * fade;
          scalarGroup.rotation.y = elapsed * 0.12;

          const pAttr = particleGeo.getAttribute('position') as THREE.BufferAttribute;
          const pArr = pAttr.array as Float32Array;
          const speed = (0.5 + scalarNorm * 0.85) * (state.animateBeat ? 1 : 0.15);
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
  };

  const coachingText = useMemo(() => {
    if (hvmb.mobiusState === 'CALIBRATING') {
      return isIntuitive
        ? 'Gathering a few steady beats to sync your heart’s spiral muscle layers, electrical spark, and wringing twist.'
        : 'Sampling consecutive QRS–T complexes to lock Fridericia QTc, His–Purkinje QRS timing, and biventricular HVMB torsion.';
    }
    if (explodeRatio > 0.65) {
      return isIntuitive
        ? 'Unwrapped dissection view: the entire heart muscle unfolds into one continuous strap from the pulmonary root to the aortic root.'
        : 'Torrent-Guasp dissected ribbon (RB → LB → DS → AS): drag Unwrap back to 0% to restore the biventricular DT-MRI ±60° transmural wall.';
    }
    if (segmentFocus === 'SEPTUM') {
      return isIntuitive
        ? 'Septum crossover view: watch how the inner downward spiral and outer upward spiral cross like an X between the two chambers.'
        : 'Interventricular septum crossover: descending (+60° subendocardial) and ascending (−60° subepicardial) tracts intersect at ~120° (Poveda et al., 2013).';
    }
    if (hvmb.mobiusState === 'PHASE_CONJUGATE') {
      return isIntuitive
        ? `Smooth spiral lock (${hvmb.scalarCancellationIndex.toFixed(0)}%) with ${hvmb.apicalTwistDeg.toFixed(1)}° twist—your heart is wringing and recoiling cleanly with minimal wasted effort.`
        : `Coherent helical mechanics (${hvmb.apicalTwistDeg.toFixed(1)}° apex CCW twist · QTcF ${hvmb.qtcFridericia > 0 ? `${hvmb.qtcFridericia.toFixed(0)} ms` : '--'} · ${isScgLive ? `PEP ${hvmb.pepMs} / LVET ${hvmb.lvetMs} ms` : 'ECG timing'}).`;
    }
    if (hvmb.mobiusState === 'TURBULENT_VORTEX') {
      return isIntuitive
        ? 'Rhythm feels slightly choppy right now—try slowing your exhale so the spiral squeeze and elastic refill settle into one smooth wave.'
        : `Elevated inter-beat variability disrupting systolic-diastolic coupling (${hvmb.apicalTwistDeg.toFixed(1)}° modeled twist); slow resonant breathing stabilizes basal/apical phase timing.`;
    }
    return isIntuitive
      ? `Steady wringing flow (${hvmb.apicalTwistDeg.toFixed(1)}° twist). Try the Apex Vortex view to watch the counterclockwise spiral squeeze from below.`
      : `Biventricular helical mechanics (${hvmb.apicalTwistDeg.toFixed(1)}° apical CCW torsion · basal/apical ratio ${hvmb.basalCoilRatio.toFixed(2)}); inspect Septum ±60° or Apex Vortex presets to verify DT-MRI fiber crossover.`;
  }, [hvmb, explodeRatio, segmentFocus, isIntuitive, isScgLive]);

  const specLabel = isIntuitive
    ? `Spiral Heart · Twist ${hvmb.apicalTwistDeg.toFixed(1)}° · ${isScgLive ? 'SCG Synced' : 'ECG Synced'}`
    : `DT-MRI HVMB (−60°/0°/+60°) · Twist ${hvmb.apicalTwistDeg.toFixed(1)}° CCW`;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: '3D Spiral Heart Muscle', empirical: '3D Helical Ventricular Myocardial Band (HVMB)' }}
      subtitle={
        isIntuitive
          ? 'Biventricular Spiral Muscle · Electrical Spark & Live Wringing'
          : 'Poveda DT-MRI ±60° Transmural Tractography · Torrent-Guasp Biventricular HVMB'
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
        {/* Layer 2: Anatomical Layer & Isolation Controls */}
        <ModuleActionStrip
          left={
            <>
              <ActionSegmentedControl<SegmentFocus>
                options={[
                  { value: 'ALL', label: isIntuitive ? 'Whole heart' : 'All 4 Segments' },
                  { value: 'BASAL', label: isIntuitive ? 'Top ring' : 'Basal Loop' },
                  { value: 'APICAL', label: isIntuitive ? 'Bottom spiral' : 'Apical Loop' },
                  { value: 'SEPTUM', label: isIntuitive ? 'Center cross' : 'Septum ±60°' }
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
                label={isIntuitive ? 'Muscle fibers' : 'DT-MRI ±60°'}
                accent="emerald"
                isDarkMode={isDarkMode}
                title={isIntuitive ? 'Show the three criss-crossing fiber layers across the heart wall' : 'Toggle Poveda et al. (2013) transmural DT-MRI helical fiber sheets (−60° Epi / 0° Mid / +60° Endo + RV)'}
              />

              <ActionToggleButton
                active={showPurkinje}
                onClick={() => setShowPurkinje(v => !v)}
                icon={<Zap size={12} />}
                label={isIntuitive ? 'Spark tree' : 'His–Purkinje'}
                accent="amber"
                isDarkMode={isDarkMode}
                title={isIntuitive ? 'Show the heart’s fast electrical wiring firing down the center wall during each beat' : 'Toggle His–Purkinje ventricular depolarization tree synchronized to measured QRS width'}
              />

              <ActionToggleButton
                active={showBloodVortex}
                onClick={() => setShowBloodVortex(v => !v)}
                icon={<Wind size={12} />}
                label={isIntuitive ? 'Blood swirl' : 'LV Vortex'}
                accent="cyan"
                isDarkMode={isDarkMode}
                title={isIntuitive ? 'Show the swirling blood inside the left chamber' : 'Toggle internal left-ventricular swirling blood streamlines'}
              />

              <ActionToggleButton
                active={showScalarField}
                onClick={() => setShowScalarField(v => !v)}
                icon={<Sparkles size={12} />}
                label={isIntuitive ? 'Torus (exp.)' : 'Scalar Torus'}
                accent="violet"
                isDarkMode={isDarkMode}
                title={isIntuitive ? 'Show the optional experimental torus field overlay' : 'Toggle exploratory Aharonov–Bohm counter-wound scalar potential torus (not part of Poveda et al.)'}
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
              title={isIntuitive ? 'Pause the beat and slide through the squeeze and refill yourself' : 'Pause live beat to scrub manually through QRS excitation, systolic wringing, and IVR suction'}
            />
          }
        />

        {/* Layer 3: 3D Interactive Three.js Viewport */}
        <ThreeStage
          onInit={handleInitScene}
          cameraPosition={[0.52, 0.65, 5.1]}
          cameraTarget={[0.05, -0.05, 0]}
          backgroundHex={0x070a10}
          fogDensity={0.030}
          isMinimized={isMinimized}
          isPowered={isPowered}
          heightClass="h-[380px]"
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

              <div className="flex items-center gap-1 flex-wrap justify-center">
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
                    {isIntuitive
                      ? ({
                          OBLIQUE: '3/4 View',
                          SEPTUM: 'Center Cross',
                          APEX: 'From Below',
                          BASE: 'Top Vessels',
                          DISSECTION: 'Unrolled'
                        } as Record<string, string>)[preset.id] ?? preset.label
                      : preset.label}
                  </button>
                ))}
              </div>
            </>
          }
        />

        {/* Static Stage Selector + On-Demand Beat Scrubber + Anatomical Legend */}
        <div
          className={`px-3 py-2.5 rounded-lg border flex flex-col gap-2 ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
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
                      setScrubPhase(getStageMidpoint(stage.id, phaseBounds));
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

          {/* Unboxed Anatomical Segment + Poveda DT-MRI Transmural Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono text-slate-400">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-1.5 rounded-xs bg-[#e11d48]" />
                <span>{isIntuitive ? 'Right wrap (RV)' : 'RB / Pulm.'}</span>
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-1.5 rounded-xs bg-[#fb7185]" />
                <span>{isIntuitive ? 'Mid ring (0°)' : 'LB / Mid 0°'}</span>
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-1.5 rounded-xs bg-[#06b6d4]" />
                <span>{isIntuitive ? 'Inner down (+60°)' : 'DS / Endo +60°'}</span>
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-1.5 rounded-xs bg-[#f59e0b]" />
                <span>{isIntuitive ? 'Outer up (−60°)' : 'AS / Epi −60°'}</span>
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-1.5 rounded-xs bg-[#6366f1]" />
                <span>{isIntuitive ? 'Right chamber' : 'RV Crescent'}</span>
              </span>
            </div>
            <span className="text-[10px] text-slate-500 flex items-center gap-2">
              <span className={isScgLive ? 'text-emerald-400/90' : 'text-cyan-400/80'}>
                {isScgLive
                  ? isIntuitive
                    ? `Chest-motion synced (PEP ${hvmb.pepMs ?? '--'} ms)`
                    : `SCG-Locked · PEP ${hvmb.pepMs ?? '--'} ms · LVET ${hvmb.lvetMs ?? '--'} ms`
                  : isIntuitive
                    ? 'ECG-timed model'
                    : 'ECG-Modeled Timing'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{isIntuitive ? 'True 1× CCW apex twist' : 'Poveda DT-MRI ±60° · True 1× CCW Twist'}</span>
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
            provenance="MEASURED"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Raw Beat Window' : 'QTc (Bazett)'}
            value={hvmb.qtcBazett > 0 ? hvmb.qtcBazett.toFixed(0) : '--'}
            unit="ms"
            sublabel={`${isIntuitive ? 'Unadjusted' : 'Raw QT'} ${hvmb.rawQtMs > 0 ? hvmb.rawQtMs.toFixed(0) : '--'} ms`}
            tooltip={isIntuitive ? 'The same reset time worked out a second, older way, next to the unadjusted time.' : 'Classic Bazett square-root rate-corrected QT interval alongside raw QT duration.'}
            provenance="MEASURED"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Spark Speed' : 'QRS Width'}
            value={hvmb.qrsDuration > 0 ? hvmb.qrsDuration.toFixed(0) : '--'}
            unit="ms"
            sublabel={isIntuitive ? 'His–Purkinje sweep' : 'His–Purkinje depol.'}
            tooltip={isIntuitive ? 'How long the electrical spark takes to sweep through the His–Purkinje tree and ventricles.' : 'Ventricular depolarization duration driving the live His–Purkinje septal-to-apical conduction flash.'}
            provenance="MEASURED"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Wringing Twist' : 'Apical Twist'}
            value={hvmb.apicalTwistDeg.toFixed(1)}
            unit="°"
            sublabel={
              isScgLive && hvmb.shearThrustRatio
                ? isIntuitive
                  ? `CCW · shear ${hvmb.shearThrustRatio.toFixed(2)}×`
                  : `Apex CCW · XY/Z ${hvmb.shearThrustRatio.toFixed(2)}×`
                : isIntuitive
                  ? 'Apex CCW twist'
                  : 'Apex CCW (1× scale)'
            }
            tooltip={isIntuitive ? 'Estimated counterclockwise wringing twist at the heart tip, scaled by live Polar H10 chest recoil when available.' : 'Modeled net systolic LV torsion (apex CCW minus base CW) scaled by live SCG contractility and 3-axis lateral shear-to-thrust ratio. True direct twist requires cardiac MRI or speckle-tracking echo.'}
            provenance="MODEL"
            accentColor="#38bdf8"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Loop Balance' : 'Basal / Apical'}
            value={hvmb.basalCoilRatio.toFixed(2)}
            unit={isIntuitive ? undefined : 'ratio'}
            sublabel={
              isScgLive && hvmb.pepMs && hvmb.lvetMs
                ? `PEP ${hvmb.pepMs} / LVET ${hvmb.lvetMs}ms`
                : isIntuitive
                  ? 'Collar vs. spiral'
                  : 'RB+LB vs DS+AS'
            }
            tooltip={isIntuitive ? 'Balance between the top ring of muscle and the lower spiral.' : 'Mechanical balance between the basal wrapping collar and apical spiral, informed by PEP/LVET systolic efficiency.'}
            provenance="MODEL"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Spiral Coherence' : 'Scalar Index'}
            value={hvmb.scalarCancellationIndex.toFixed(0)}
            unit="%"
            sublabel={isIntuitive ? stateMeta.intuitive : stateMeta.empirical}
            tooltip={isIntuitive ? 'A modelled score for how evenly the two spirals work together. Experimental.' : 'Exploratory symmetry index of counter-wound helical currents (toggle Scalar Torus to visualize).'}
            provenance="EXPLORATORY"
            accentColor={stateMeta.color}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Dual-Lens Scientific Framing */}
        <DualLensPanel
          classicalTitle="DT-MRI Transmural Helical Architecture & Ventricular Mechanics"
          classicalBody="Poveda et al. (2013) used diffusion tensor MRI (DT-MRI) multiresolution tractography to show a continuous biventricular helical myocardial architecture whose fiber helix angle rotates smoothly across the wall from −60° (subepicardium) through 0° (mid-wall) to +60° (subendocardium), crossing at ~120° across the interventricular septum. Electrical excitation sweeps first down the His–Purkinje network during the measured QRS window, driving basal IVC narrowing, descending-then-ascending systolic wringing (apex CCW, base CW, base descent toward apex), and active elastic recoil during IVR. Single-lead Polar H10 ECG + 3-axis SCG anchor cardiac phase timing, while apical twist degrees remain a biomechanical model rather than direct MRI/echo strain."
          classicalFormula="α_helix(wall) ∈ [−60° Epi → 0° Mid → +60° Endo] · QTcF = QT / RR^(1/3) · Twist_net = θ_apex(CCW) − θ_base(CW)"
          frontierTitle="Torrent-Guasp HVMB & Optional Exploratory Scalar Vortex"
          frontierBody="Francisco Torrent-Guasp’s anatomical dissection unfolds the continuous biventricular myocardium into a single folded band (Right Basal → Left Basal → Descending → Ascending) linking pulmonary and aortic fibrous roots. As an optional exploratory overlay (toggled off by default), Oschman & Oschman (2015) speculate that counter-wound ±60° helical depolarization currents partially cancel far-field vectors in a caduceus-like geometry."
          frontierCitation="Poveda F, Gil D, Martí E et al. (2013), Rev Esp Cardiol 66(10):782–790 · Torrent-Guasp et al. (2001), J Thorac Cardiovasc Surg · Buckberg (2002)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
