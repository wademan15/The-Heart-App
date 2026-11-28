import React, { useCallback, useRef, useState } from 'react';
import * as THREE from 'three';
import { Orbit } from 'lucide-react';
import { LorenzMetrics } from '../../types';
import { ModuleWrapper } from '../ModuleWrapper';
import { ThreeStage, ThreeSceneHandles } from '../shared/ThreeStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';

interface LorenzModuleProps {
  id: string;
  index: number;
  metrics: LorenzMetrics;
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

const MAX_POINTS = 180;

const STATE_ACCENT: Record<LorenzMetrics['state'], string> = {
  FRACTAL: '#22d3ee',
  LINEAR: '#fbbf24',
  SCATTERED: '#f43f5e',
  CALIBRATING: '#94a3b8'
};

/**
 * 3D WebGL Takens Phase-Space Attractor (RR_n, RR_{n+1}, RR_{n+2}).
 * Dynamically centers on live mean RR (never clips athletes >1000ms or stressed <650ms)
 * and renders a recency/velocity-colored 3D orbital trajectory via ThreeStage.
 */
export const LorenzModule: React.FC<LorenzModuleProps> = ({
  id,
  index,
  metrics,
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
  const [showRibbon, setShowRibbon] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [autoOrbit, setAutoOrbit] = useState(true);

  const liveRef = useRef({ metrics, showRibbon, showGrid, autoOrbit });
  liveRef.current = { metrics, showRibbon, showGrid, autoOrbit };

  const handleInit = useCallback(({ scene, controls }: ThreeSceneHandles) => {
    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    // Subtle 3D bounding cube + principal identity diagonal (RR_n = RR_{n+1} = RR_{n+2})
    const cageGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(3.2, 3.2, 3.2));
    const cageMat = new THREE.LineBasicMaterial({
      color: 0x334155,
      transparent: true,
      opacity: 0.45
    });
    const cageLines = new THREE.LineSegments(cageGeo, cageMat);
    rootGroup.add(cageLines);

    // Principal identity axis diagonal
    const diagGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-1.6, -1.6, -1.6),
      new THREE.Vector3(1.6, 1.6, 1.6)
    ]);
    const diagMat = new THREE.LineBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.45
    });
    const diagLine = new THREE.Line(diagGeo, diagMat);
    rootGroup.add(diagLine);

    // Dynamic trajectory line (vertex-colored by recency & phase velocity)
    const linePositions = new Float32Array(MAX_POINTS * 3);
    const lineColors = new Float32Array(MAX_POINTS * 3);
    const trajGeo = new THREE.BufferGeometry();
    trajGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
    trajGeo.setAttribute('color', new THREE.BufferAttribute(lineColors, 3));
    trajGeo.setDrawRange(0, 0);

    const trajMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.9
    });
    const trajLine = new THREE.Line(trajGeo, trajMat);
    rootGroup.add(trajLine);

    // Dynamic beat vertex cloud
    const cloudGeo = new THREE.BufferGeometry();
    cloudGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_POINTS * 3), 3));
    cloudGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_POINTS * 3), 3));
    cloudGeo.setDrawRange(0, 0);

    const cloudMat = new THREE.PointsMaterial({
      size: 0.085,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      sizeAttenuation: true
    });
    const cloudPoints = new THREE.Points(cloudGeo, cloudMat);
    rootGroup.add(cloudPoints);

    // Glowing golden leading beat orb
    const headGeo = new THREE.SphereGeometry(0.11, 20, 20);
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.9,
      roughness: 0.25,
      metalness: 0.4
    });
    const headMesh = new THREE.Mesh(headGeo, headMat);
    headMesh.visible = false;
    rootGroup.add(headMesh);

    const colorOld = new THREE.Color('#3b82f6');
    const colorMid = new THREE.Color('#22d3ee');
    const colorNew = new THREE.Color('#fbbf24');
    const tmpColor = new THREE.Color();

    let smoothedCenterX = 850;
    let smoothedCenterY = 850;
    let smoothedCenterZ = 850;
    let smoothedScale = 120;

    return {
      onFrame: (dt: number, elapsed: number) => {
        const { metrics: m, showRibbon: ribbon, showGrid: grid, autoOrbit: orbit } = liveRef.current;

        cageLines.visible = grid;
        diagLine.visible = grid;
        trajLine.visible = ribbon;
        controls.autoRotate = orbit;

        const pts = m.points || [];
        const count = Math.min(MAX_POINTS, pts.length);

        if (count < 2) {
          // Gentle idle Lissajous preview before real beats arrive
          const idleN = 90;
          const posAttr = trajGeo.attributes.position as THREE.BufferAttribute;
          const colAttr = trajGeo.attributes.color as THREE.BufferAttribute;
          const cPosAttr = cloudGeo.attributes.position as THREE.BufferAttribute;
          const cColAttr = cloudGeo.attributes.color as THREE.BufferAttribute;

          for (let i = 0; i < idleN; i++) {
            const t = (i / idleN) * Math.PI * 2 + elapsed * 0.4;
            const x = Math.sin(t) * 0.9;
            const y = Math.sin(t + 0.65) * 0.9;
            const z = Math.cos(t * 2.0) * 0.55;
            posAttr.setXYZ(i, x, y, z);
            cPosAttr.setXYZ(i, x, y, z);
            tmpColor.copy(colorOld).lerp(colorMid, i / idleN);
            colAttr.setXYZ(i, tmpColor.r, tmpColor.g, tmpColor.b);
            cColAttr.setXYZ(i, tmpColor.r, tmpColor.g, tmpColor.b);
          }
          posAttr.needsUpdate = true;
          colAttr.needsUpdate = true;
          cPosAttr.needsUpdate = true;
          cColAttr.needsUpdate = true;
          trajGeo.setDrawRange(0, idleN);
          cloudGeo.setDrawRange(0, idleN);
          headMesh.visible = false;
          return;
        }

        // Compute dynamic centroid & span so athletes (1200ms) and stressed (<600ms) never clip
        const slice = pts.slice(-count);
        let sx = 0;
        let sy = 0;
        let sz = 0;
        for (let i = 0; i < count; i++) {
          sx += slice[i].x;
          sy += slice[i].y;
          sz += slice[i].z;
        }
        const cx = sx / count;
        const cy = sy / count;
        const cz = sz / count;

        let maxDev = 45;
        for (let i = 0; i < count; i++) {
          const dx = Math.abs(slice[i].x - cx);
          const dy = Math.abs(slice[i].y - cy);
          const dz = Math.abs(slice[i].z - cz);
          const d = Math.max(dx, dy, dz);
          if (d > maxDev) maxDev = d;
        }

        const lerpAlpha = Math.min(1, dt * 4.5);
        smoothedCenterX += (cx - smoothedCenterX) * lerpAlpha;
        smoothedCenterY += (cy - smoothedCenterY) * lerpAlpha;
        smoothedCenterZ += (cz - smoothedCenterZ) * lerpAlpha;
        smoothedScale += (Math.min(350, maxDev * 1.15) - smoothedScale) * lerpAlpha;

        const norm = 1.45 / Math.max(35, smoothedScale);
        const posAttr = trajGeo.attributes.position as THREE.BufferAttribute;
        const colAttr = trajGeo.attributes.color as THREE.BufferAttribute;
        const cPosAttr = cloudGeo.attributes.position as THREE.BufferAttribute;
        const cColAttr = cloudGeo.attributes.color as THREE.BufferAttribute;

        let lastX = 0;
        let lastY = 0;
        let lastZ = 0;

        for (let i = 0; i < count; i++) {
          const p = slice[i];
          const x = Math.max(-1.6, Math.min(1.6, (p.x - smoothedCenterX) * norm));
          const y = Math.max(-1.6, Math.min(1.6, (p.y - smoothedCenterY) * norm));
          const z = Math.max(-1.6, Math.min(1.6, (p.z - smoothedCenterZ) * norm));

          posAttr.setXYZ(i, x, y, z);
          cPosAttr.setXYZ(i, x, y, z);

          const age = i / Math.max(1, count - 1);
          if (age < 0.65) {
            tmpColor.copy(colorOld).lerp(colorMid, age / 0.65);
          } else {
            tmpColor.copy(colorMid).lerp(colorNew, (age - 0.65) / 0.35);
          }
          colAttr.setXYZ(i, tmpColor.r, tmpColor.g, tmpColor.b);
          cColAttr.setXYZ(i, tmpColor.r, tmpColor.g, tmpColor.b);

          if (i === count - 1) {
            lastX = x;
            lastY = y;
            lastZ = z;
          }
        }

        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
        cPosAttr.needsUpdate = true;
        cColAttr.needsUpdate = true;
        trajGeo.setDrawRange(0, count);
        cloudGeo.setDrawRange(0, count);

        headMesh.visible = true;
        headMesh.position.set(lastX, lastY, lastZ);
        const pulse = 1 + Math.sin(elapsed * 5.0) * 0.14;
        headMesh.scale.setScalar(pulse);
      }
    };
  }, []);

  const accent = STATE_ACCENT[metrics.state] || '#22d3ee';
  const pointCount = metrics.points?.length || 0;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="3D Takens Phase-Space Attractor"
      subtitle={`Delay Embedding (RRₙ, RRₙ₊₁, RRₙ₊₂) · ${metrics.state}`}
      icon={<Orbit className="w-4 h-4 text-cyan-400" />}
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
        <HeaderStatusReadout
          value={metrics.state}
          accentColor={accent}
        />
      }
      coachingPrefix="Takens Phase Orbit"
      coachingAccentColor={accent}
      coachingCue={
        metrics.state === 'COHERENT'
          ? 'The 3D delay-embedded trajectory forms a smooth toroidal limit cycle, indicating synchronized cardiorespiratory phase coupling.'
          : 'Drag to orbit the 3D phase portrait; smooth periodic breathing collapses scattered trajectories into a clean, repeatable torus.'
      }
    >
      <div className="flex flex-col gap-4">
        {/* Real 3D Three.js WebGL Stage */}
        <ThreeStage
          onInit={handleInit}
          cameraPosition={[3.4, 2.5, 3.8]}
          cameraTarget={[0, 0, 0]}
          autoRotate={true}
          autoRotateSpeed={0.75}
          isMinimized={isMinimized}
          isPowered={isPowered}
          heightClass="h-72"
          specLabel={`Takens Embedding · m = 3 · τ = 1 beat · ${pointCount} pts`}
          controlsDock={
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
              <button
                type="button"
                onClick={() => setShowRibbon(r => !r)}
                className={`px-2 py-1 rounded border transition-colors ${
                  showRibbon
                    ? 'bg-cyan-500/20 border-cyan-500/60 text-cyan-300'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                Trajectory
              </button>
              <button
                type="button"
                onClick={() => setShowGrid(g => !g)}
                className={`px-2 py-1 rounded border transition-colors ${
                  showGrid
                    ? 'bg-cyan-500/20 border-cyan-500/60 text-cyan-300'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                Axes Cube
              </button>
              <button
                type="button"
                onClick={() => setAutoOrbit(a => !a)}
                className={`px-2 py-1 rounded border transition-colors ${
                  autoOrbit
                    ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                Auto-Orbit
              </button>
            </div>
          }
        />

        {/* Nonlinear Attractor Readouts */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5">
          <MetricReadout
            label="Correlation Dim (D₂)"
            value={metrics.dimensionScore > 0 ? metrics.dimensionScore.toFixed(2) : '--'}
            sublabel="Grassberger-Procaccia"
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Core Density"
            value={Math.round(metrics.coreDensity)}
            unit="%"
            sublabel="Central orbital cohesion"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Attractor Topology"
            value={metrics.state}
            sublabel="Auto-centered manifold"
            accentColor={accent}
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="3D Takens Delay-Coordinate Reconstruction"
          classicalBody="Embeds consecutive inter-beat triplets (RRₙ, RRₙ₊₁, RRₙ₊₂) in 3D state space with dynamic centroid auto-scaling so both bradycardic athletes and high-arousal states stay centered. Healthy autonomic dynamics trace a structured low-dimensional fractal torus rather than collapsing to a rigid diagonal line or exploding into white noise."
          classicalFormula="X(n) = [ RR(n), RR(n+1), RR(n+2) ]   |   D₂ ≈ lim (log C(r) / log r)"
          frontierTitle="Strange Attractor & Syntropic Orbit"
          frontierBody="A bounded, non-repeating toroidal trajectory represents a self-organizing dissipative attractor operating near the edge of chaos — maximally responsive to subtle internal and environmental cues without losing structural memory."
          frontierCitation="Takens (1981) Embedding Theorem & Grassberger-Procaccia (1983)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
