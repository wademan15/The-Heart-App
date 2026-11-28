import React, { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Orbit, Layers, Sparkles, Play, Pause } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { ThreeStage, ThreeSceneHandles } from '../shared/ThreeStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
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

/**
 * Parametric Torrent-Guasp Helical Ventricular Myocardial Band (HVMB).
 * u in [0, 1] traces the continuous band:
 *   0.00..0.48 -> Basal Loop (Right + Left basal wrap)
 *   0.48..1.00 -> Apical Loop (Descending + Ascending figure-8 vortex fold)
 * explode in [0, 1] smoothly unwraps the triple-twisted helix into a flat anatomical ribbon.
 */
function sampleHvmbPoint(u: number, explode: number, twistRad: number, target: THREE.Vector3) {
  // Folded double-helical anatomical coordinates
  const t = u * Math.PI * 4; // two full counter-wound turns
  const isApical = u > 0.45;
  const localApex = isApical ? (u - 0.45) / 0.55 : 0;

  let fx: number;
  let fy: number;
  let fz: number;

  if (!isApical) {
    // Basal loop: wide upper horizontal-oblique collar wrapping the ventricular base
    const angle = (u / 0.45) * Math.PI * 2.05;
    const r = 1.25 - 0.12 * Math.sin(angle);
    fx = Math.cos(angle) * r;
    fy = 0.68 - 0.35 * (u / 0.45) + 0.14 * Math.sin(angle * 2);
    fz = Math.sin(angle) * r * 0.92;
  } else {
    // Apical loop: descending spiral to apex (y ~ -1.35), hairpin turn, ascending counter-helix
    const descending = localApex < 0.5;
    if (descending) {
      const s = localApex / 0.5; // 0 -> 1 down to apex
      const angle = Math.PI * 0.05 + s * Math.PI * 1.65 + twistRad * s;
      const r = 1.12 * (1 - s * 0.72);
      fx = Math.cos(angle) * r;
      fy = 0.33 - s * 1.68;
      fz = Math.sin(angle) * r;
    } else {
      const s = (localApex - 0.5) / 0.5; // 0 -> 1 ascending inner counter-helix
      const angle = Math.PI * 1.7 - s * Math.PI * 1.75 - twistRad * (1 - s);
      const r = 0.32 + s * 0.76;
      fx = Math.cos(angle) * r * 0.88;
      fy = -1.35 + s * 1.85;
      fz = Math.sin(angle) * r * 0.88;
    }
  }

  // Unwrapped Torrent-Guasp straight ribbon coordinates (classic dissection view)
  const ux = (u - 0.5) * 5.2;
  const uy = Math.sin(u * Math.PI * 2) * 0.22;
  const uz = Math.cos(t * 0.5) * 0.18;

  const k = explode;
  target.set(
    fx * (1 - k) + ux * k,
    fy * (1 - k) + uy * k,
    fz * (1 - k) + uz * k
  );
}

/**
 * Generates an anatomical ribbon BufferGeometry along the HVMB spline.
 */
function buildHvmbRibbonGeometry(
  segments: number,
  explode: number,
  twistRad: number,
  halfWidth = 0.17
): THREE.BufferGeometry {
  const positions = new Float32Array((segments + 1) * 2 * 3);
  const colors = new Float32Array((segments + 1) * 2 * 3);
  const indices: number[] = [];

  const pPrev = new THREE.Vector3();
  const pCurr = new THREE.Vector3();
  const pNext = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const binormal = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const cBasal = new THREE.Color(0xf43f5e);     // Warm arterial crimson-rose
  const cDesc = new THREE.Color(0x06b6d4);      // Descending cyan
  const cAsc = new THREE.Color(0xf59e0b);       // Ascending gold-amber
  const cTmp = new THREE.Color();

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    sampleHvmbPoint(Math.max(0, u - 0.005), explode, twistRad, pPrev);
    sampleHvmbPoint(u, explode, twistRad, pCurr);
    sampleHvmbPoint(Math.min(1, u + 0.005), explode, twistRad, pNext);

    tangent.subVectors(pNext, pPrev).normalize();
    binormal.crossVectors(tangent, up);
    if (binormal.lengthSq() < 1e-4) binormal.set(1, 0, 0);
    else binormal.normalize();

    // Subtle Mobius twist along the myocardial ribbon
    const ribbonTwist = u * Math.PI * 2.5 * (1 - explode * 0.75);
    const cosT = Math.cos(ribbonTwist);
    const sinT = Math.sin(ribbonTwist);
    const normal = new THREE.Vector3().crossVectors(binormal, tangent).normalize();
    const widthVec = new THREE.Vector3()
      .addScaledVector(binormal, cosT * halfWidth)
      .addScaledVector(normal, sinT * halfWidth);

    const vIdx = i * 2 * 3;
    positions[vIdx] = pCurr.x - widthVec.x;
    positions[vIdx + 1] = pCurr.y - widthVec.y;
    positions[vIdx + 2] = pCurr.z - widthVec.z;

    positions[vIdx + 3] = pCurr.x + widthVec.x;
    positions[vIdx + 4] = pCurr.y + widthVec.y;
    positions[vIdx + 5] = pCurr.z + widthVec.z;

    if (u < 0.45) {
      cTmp.copy(cBasal).lerp(cDesc, Math.max(0, (u - 0.32) / 0.13));
    } else if (u < 0.72) {
      cTmp.copy(cDesc);
    } else {
      cTmp.copy(cDesc).lerp(cAsc, (u - 0.72) / 0.28);
    }

    for (let k = 0; k < 2; k++) {
      colors[vIdx + k * 3] = cTmp.r;
      colors[vIdx + k * 3 + 1] = cTmp.g;
      colors[vIdx + k * 3 + 2] = cTmp.b;
    }

    if (i < segments) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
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
  const [explodeRatio, setExplodeRatio] = useState(0);
  const [showScalarField, setShowScalarField] = useState(true);
  const [wireframeMode, setWireframeMode] = useState(false);
  const [animateBeat, setAnimateBeat] = useState(true);

  // Sync live metrics & UI flags into refs so Three.js loop never restarts
  const liveRef = useRef({
    hvmb,
    bpm,
    lastBeatTime,
    coherenceScore,
    explodeRatio,
    showScalarField,
    wireframeMode,
    animateBeat
  });
  liveRef.current = {
    hvmb,
    bpm,
    lastBeatTime,
    coherenceScore,
    explodeRatio,
    showScalarField,
    wireframeMode,
    animateBeat
  };

  const stateBadgeColor = useMemo(() => {
    switch (hvmb.mobiusState) {
      case 'PHASE_CONJUGATE': return '#22d3ee';
      case 'COILED_FLOW': return '#f59e0b';
      case 'TURBULENT_VORTEX': return '#fb7185';
      default: return '#94a3b8';
    }
  }, [hvmb.mobiusState]);

  const handleInitScene = (handles: ThreeSceneHandles) => {
    const { scene, isSoftwareGl } = handles;
    const root = new THREE.Group();
    scene.add(root);

    const segments = isSoftwareGl ? 96 : 160;
    const ribbonGeo = buildHvmbRibbonGeometry(segments, 0, 0);
    const ribbonMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.28,
      metalness: 0.35,
      clearcoat: 0.65,
      clearcoatRoughness: 0.22,
      side: THREE.DoubleSide,
      emissive: new THREE.Color(0x0b1726),
      emissiveIntensity: 0.35
    });
    const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
    root.add(ribbonMesh);

    // Subtle myocardial core translucency inside the folded LV chamber
    const coreGeo = new THREE.SphereGeometry(0.55, isSoftwareGl ? 18 : 32, isSoftwareGl ? 14 : 24);
    coreGeo.scale(0.85, 1.35, 0.85);
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: 0x0ea5e9,
      roughness: 0.2,
      metalness: 0.1,
      transmission: isSoftwareGl ? 0 : 0.65,
      transparent: true,
      opacity: isSoftwareGl ? 0.16 : 0.28,
      emissive: new THREE.Color(0x0891b2),
      emissiveIntensity: 0.22
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.position.y = -0.25;
    root.add(coreMesh);

    // Depolarization Wavefront Tracer (travels along HVMB from base -> apex -> ascending)
    const pulseGeo = new THREE.SphereGeometry(0.11, 16, 16);
    const pulseMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.2,
      roughness: 0.15
    });
    const pulseMesh = new THREE.Mesh(pulseGeo, pulseMat);
    root.add(pulseMesh);

    // Aharonov-Bohm Counter-Wound Scalar Potential Toroidal Streamlines
    const scalarGroup = new THREE.Group();
    const torusCount = isSoftwareGl ? 8 : 14;
    const ringMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.32
    });

    for (let k = 0; k < torusCount; k++) {
      const phi = (k / torusCount) * Math.PI * 2;
      const pts: THREE.Vector3[] = [];
      const steps = 48;
      for (let s = 0; s <= steps; s++) {
        const theta = (s / steps) * Math.PI * 2;
        const R = 1.65;
        const r = 1.15;
        const x = (R + r * Math.cos(theta)) * Math.cos(phi);
        const y = r * Math.sin(theta) * 1.15 - 0.1;
        const z = (R + r * Math.cos(theta)) * Math.sin(phi);
        pts.push(new THREE.Vector3(x, y, z));
      }
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      scalarGroup.add(new THREE.Line(lineGeo, ringMat));
    }

    // Scalar Vortex Particles drifting along toroidal flow
    const particleCount = isSoftwareGl ? 90 : 220;
    const particlePositions = new Float32Array(particleCount * 3);
    const particleAngles = new Float32Array(particleCount * 2); // [phi, theta]
    for (let i = 0; i < particleCount; i++) {
      particleAngles[i * 2] = Math.random() * Math.PI * 2;
      particleAngles[i * 2 + 1] = Math.random() * Math.PI * 2;
    }
    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
    const particleMat = new THREE.PointsMaterial({
      color: 0xfbbf24,
      size: 0.055,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const particles = new THREE.Points(particleGeo, particleMat);
    scalarGroup.add(particles);
    root.add(scalarGroup);

    // Track last built geometry params to avoid unnecessary rebuilds
    let currentExplode = -1;
    let currentTwist = -999;
    let syntheticPhase = 0;
    const tmpPoint = new THREE.Vector3();

    return {
      onFrame: (dt, elapsed) => {
        const state = liveRef.current;
        const safeBpm = state.bpm > 35 && state.bpm < 180 ? state.bpm : 64;
        const beatPeriodSec = 60 / safeBpm;

        if (state.animateBeat) {
          if (state.lastBeatTime > 0) {
            const sinceBeatSec = (Date.now() - state.lastBeatTime) / 1000;
            syntheticPhase = (sinceBeatSec % beatPeriodSec) / beatPeriodSec;
          } else {
            syntheticPhase = (syntheticPhase + dt / beatPeriodSec) % 1;
          }
        }

        // Systolic twist envelope (peaks during QT ~ 0.08..0.42 of cardiac cycle)
        const systolicEnv =
          syntheticPhase < 0.45
            ? Math.sin((syntheticPhase / 0.45) * Math.PI)
            : 0;
        const twistAmpRad = ((state.hvmb.apicalTwistDeg || 14) * Math.PI) / 180;
        const dynamicTwist = systolicEnv * twistAmpRad * 1.4;

        // Smoothly interpolate ribbon geometry when explode or systolic twist shifts meaningfully
        if (
          Math.abs(state.explodeRatio - currentExplode) > 0.005 ||
          Math.abs(dynamicTwist - currentTwist) > 0.015
        ) {
          currentExplode = state.explodeRatio;
          currentTwist = dynamicTwist;
          const nextGeo = buildHvmbRibbonGeometry(segments, currentExplode, currentTwist);
          ribbonMesh.geometry.dispose();
          ribbonMesh.geometry = nextGeo;
        }

        ribbonMat.wireframe = state.wireframeMode;

        // Position depolarization wavefront tracer along the band
        const waveU = Math.min(0.99, syntheticPhase * 1.35);
        sampleHvmbPoint(waveU, currentExplode, currentTwist, tmpPoint);
        pulseMesh.position.copy(tmpPoint);
        const pulseScale = 0.75 + systolicEnv * 0.65;
        pulseMesh.scale.setScalar(pulseScale);
        pulseMesh.visible = syntheticPhase < 0.78;

        // Endocardial core fades out when unwrapping ribbon
        coreMesh.visible = currentExplode < 0.75;
        coreMat.opacity = (isSoftwareGl ? 0.16 : 0.28) * (1 - currentExplode) * (0.85 + systolicEnv * 0.35);
        const squeeze = 1 - systolicEnv * 0.12;
        coreMesh.scale.set(0.85 * squeeze, 1.35 * (1 - systolicEnv * 0.06), 0.85 * squeeze);

        // Scalar Potential Toroidal Streamlines
        scalarGroup.visible = state.showScalarField && currentExplode < 0.85;
        if (scalarGroup.visible) {
          const cohScale = 0.4 + (state.hvmb.scalarCancellationIndex / 100) * 0.8;
          ringMat.opacity = Math.min(0.45, 0.12 + (state.hvmb.scalarCancellationIndex / 100) * 0.28) * (1 - currentExplode);
          scalarGroup.rotation.y = elapsed * 0.12;

          const posAttr = particleGeo.getAttribute('position') as THREE.BufferAttribute;
          const arr = posAttr.array as Float32Array;
          const speed = (0.55 + cohScale * 0.65) * (state.animateBeat ? 1 : 0.15);
          for (let i = 0; i < particleCount; i++) {
            const phi = particleAngles[i * 2] + elapsed * 0.18 * (i % 2 === 0 ? 1 : -1);
            particleAngles[i * 2 + 1] += dt * speed * (i % 2 === 0 ? 1 : -1);
            const theta = particleAngles[i * 2 + 1];
            const R = 1.65;
            const r = 1.15;
            arr[i * 3] = (R + r * Math.cos(theta)) * Math.cos(phi);
            arr[i * 3 + 1] = r * Math.sin(theta) * 1.15 - 0.1;
            arr[i * 3 + 2] = (R + r * Math.cos(theta)) * Math.sin(phi);
          }
          posAttr.needsUpdate = true;
        }
      }
    };
  };

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="3D HVMB Möbius Heart"
      subtitle="Torrent-Guasp Helical Myocardium · Aharonov–Bohm Scalar Vortex"
      icon={<Orbit size={16} />}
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
        <div className="flex items-center gap-3 text-[11px] font-mono">
          <span className="text-slate-400">
            QTcF <strong className="text-slate-100 tabular-nums">{hvmb.qtcFridericia > 0 ? `${hvmb.qtcFridericia.toFixed(0)} ms` : '--'}</strong>
          </span>
          <span className="text-slate-600">·</span>
          <span style={{ color: stateBadgeColor }} className="font-semibold">
            {hvmb.mobiusState.replace(/_/g, ' ')}
          </span>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {/* 3D Interactive Three.js Viewport */}
        <ThreeStage
          onInit={handleInitScene}
          cameraPosition={[0.4, 0.7, 5.1]}
          cameraTarget={[0, -0.1, 0]}
          backgroundHex={0x070a10}
          fogDensity={0.035}
          isMinimized={isMinimized}
          isPowered={isPowered}
          heightClass="h-[340px]"
          specLabel={`HVMB TOPOLOGY · TWIST ${hvmb.apicalTwistDeg.toFixed(1)}° · SCALAR ${hvmb.scalarCancellationIndex.toFixed(0)}%`}
          controlsDock={
            <>
              <label className="flex items-center gap-2 text-[11px] font-mono text-slate-300">
                <span>Unwrap Band</span>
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

              <button
                type="button"
                onClick={() => setShowScalarField(v => !v)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-mono border transition-colors ${
                  showScalarField
                    ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sparkles size={12} />
                <span>Scalar Field</span>
              </button>

              <button
                type="button"
                onClick={() => setWireframeMode(v => !v)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-mono border transition-colors ${
                  wireframeMode
                    ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Layers size={12} />
                <span>Mesh</span>
              </button>

              <button
                type="button"
                onClick={() => setAnimateBeat(v => !v)}
                className="flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-mono bg-slate-900 border border-slate-700 text-slate-300 hover:text-white transition-colors"
              >
                {animateBeat ? <Pause size={12} /> : <Play size={12} />}
                <span>{animateBeat ? 'Live Phase' : 'Paused'}</span>
              </button>
            </>
          }
        />

        {/* Calibrated Telemetry Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <MetricReadout
            label="QTc (Fridericia)"
            value={hvmb.qtcFridericia > 0 ? hvmb.qtcFridericia.toFixed(0) : '--'}
            unit="ms"
            sublabel="QT / RR^(1/3)"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="QTc (Bazett)"
            value={hvmb.qtcBazett > 0 ? hvmb.qtcBazett.toFixed(0) : '--'}
            unit="ms"
            sublabel={`Raw QT ${hvmb.rawQtMs > 0 ? hvmb.rawQtMs.toFixed(0) : '--'} ms`}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="QRS Width"
            value={hvmb.qrsDuration > 0 ? hvmb.qrsDuration.toFixed(0) : '--'}
            unit="ms"
            sublabel="Ventricular depol."
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Apical Twist"
            value={hvmb.apicalTwistDeg.toFixed(1)}
            unit="°"
            sublabel="Systolic LV torsion"
            accentColor="#38bdf8"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Basal / Apical"
            value={hvmb.basalCoilRatio.toFixed(2)}
            unit="ratio"
            sublabel="RS+LS vs DS+AS"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Scalar Index"
            value={hvmb.scalarCancellationIndex.toFixed(0)}
            unit="%"
            sublabel={hvmb.mobiusState.replace(/_/g, ' ')}
            accentColor={stateBadgeColor}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Dual-Lens Scientific Framing */}
        <DualLensPanel
          classicalTitle="Empirical Electrophysiology & Ventricular Mechanics"
          classicalBody="Tracks ventricular depolarization (QRS) and rate-corrected repolarization using both Fridericia (preferred at resting/elevated heart rates) and Bazett formulas from the live single-lead ECG stream, paired with a biomechanical systolic LV apical twist estimate (typical resting range 12–18°). Single-lead chest strap QT measurements are informational research metrics and do not replace clinical 12-lead ECG diagnostics."
          classicalFormula="QTcF = QT / RR^(1/3)  ·  QTcB = QT / sqrt(RR)  ·  Band Legend: Rose = Basal Loop, Cyan = Descending, Amber = Ascending"
          frontierTitle="Oschman & Torrent-Guasp HVMB Scalar Potential Model"
          frontierBody="Francisco Torrent-Guasp demonstrated that the mammalian heart unfolds into a single continuous Helical Ventricular Myocardial Band (HVMB) coiled into counter-rotating basal and apical loops. Oschman & Oschman (2015) propose that counter-wound helical depolarization currents partially cancel far-field E/B vectors—analogous to an Aharonov–Bohm caduceus/Möbius coil—yielding a coherent scalar vector potential (Aμ) modulated by cardiac phase coherence."
          frontierCitation="Oschman JL & Oschman NH (2015), J Vortex Sci Technol 2:121 · Torrent-Guasp et al. (2001), J Thorac Cardiovasc Surg"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
