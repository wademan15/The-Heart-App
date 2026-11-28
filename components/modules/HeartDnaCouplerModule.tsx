import React, { useCallback, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Dna, Waves, Pause, Play } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { ThreeStage, ThreeSceneHandles } from '../shared/ThreeStage';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import { HeartDnaMetrics, CepstrumMetrics, ChakraData } from '../../types';

interface HeartDnaCouplerModuleProps {
  id: string;
  index: number;
  heartDna: HeartDnaMetrics;
  spectrum: { f: number; p: number }[];
  cepstrum: CepstrumMetrics;
  chakras: ChakraData[];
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

const PHI = 1.61803398875;

type SpectrumViewMode = 'SPECTRUM' | 'CEPSTRUM' | 'BANDS';

export const HeartDnaCouplerModule: React.FC<HeartDnaCouplerModuleProps> = ({
  id,
  index,
  heartDna,
  spectrum,
  cepstrum,
  chakras,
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
  const [showFieldShell, setShowFieldShell] = useState(true);
  const [rotateHelix, setRotateHelix] = useState(true);
  const [viewMode, setViewMode] = useState<SpectrumViewMode>('SPECTRUM');

  const liveRef = useRef({ heartDna, showFieldShell, rotateHelix });
  liveRef.current = { heartDna, showFieldShell, rotateHelix };

  const modeColor = useMemo(() => {
    switch (heartDna.dominantMode) {
      case 'PHI_CASCADE': return '#f59e0b';
      case 'INTEGER_HARMONIC': return '#22d3ee';
      case 'MAYER_LOCK': return '#34d399';
      default: return '#94a3b8';
    }
  }, [heartDna.dominantMode]);

  const handleInitHelix = (handles: ThreeSceneHandles) => {
    const { scene, isSoftwareGl } = handles;
    const root = new THREE.Group();
    scene.add(root);

    const helixGroup = new THREE.Group();
    root.add(helixGroup);

    // Build B-DNA Double Helix (2 sugar-phosphate backbones + 22 hydrogen-bonded base pairs)
    const turns = 2.4;
    const heightSpan = 4.0;
    const baseRadius = 0.72;
    const curvePtsA: THREE.Vector3[] = [];
    const curvePtsB: THREE.Vector3[] = [];
    const samples = 80;

    for (let i = 0; i <= samples; i++) {
      const u = i / samples;
      const y = (u - 0.5) * heightSpan;
      const ang = u * Math.PI * 2 * turns;
      curvePtsA.push(new THREE.Vector3(Math.cos(ang) * baseRadius, y, Math.sin(ang) * baseRadius));
      // Major/minor groove offset (~140 deg vs 180 deg for realistic B-DNA asymmetry)
      const angB = ang + Math.PI * 0.82;
      curvePtsB.push(new THREE.Vector3(Math.cos(angB) * baseRadius, y, Math.sin(angB) * baseRadius));
    }

    const backboneTubeA = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(curvePtsA),
      isSoftwareGl ? 64 : 110,
      0.065,
      isSoftwareGl ? 8 : 14,
      false
    );
    const backboneTubeB = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(curvePtsB),
      isSoftwareGl ? 64 : 110,
      0.065,
      isSoftwareGl ? 8 : 14,
      false
    );

    const matA = new THREE.MeshPhysicalMaterial({
      color: 0x06b6d4,
      roughness: 0.25,
      metalness: 0.45,
      clearcoat: 0.7,
      emissive: 0x083344,
      emissiveIntensity: 0.35
    });
    const matB = new THREE.MeshPhysicalMaterial({
      color: 0xf59e0b,
      roughness: 0.25,
      metalness: 0.45,
      clearcoat: 0.7,
      emissive: 0x451a03,
      emissiveIntensity: 0.35
    });

    helixGroup.add(new THREE.Mesh(backboneTubeA, matA));
    helixGroup.add(new THREE.Mesh(backboneTubeB, matB));

    // Base-Pair Rungs (A-T cyan/slate & G-C amber/rose pairs)
    const rungCount = 22;
    const rungGeo = new THREE.CylinderGeometry(0.028, 0.028, 1, 8);
    const nodeGeo = new THREE.SphereGeometry(0.06, 10, 10);
    const rungMatAT = new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      roughness: 0.35,
      metalness: 0.3,
      emissive: 0x0e7490,
      emissiveIntensity: 0.3
    });
    const rungMatGC = new THREE.MeshStandardMaterial({
      color: 0xfcd34d,
      roughness: 0.35,
      metalness: 0.3,
      emissive: 0x92400e,
      emissiveIntensity: 0.3
    });

    const rungs: { mesh: THREE.Mesh; baseScaleY: number; idx: number }[] = [];
    const upVec = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < rungCount; i++) {
      const u = (i + 0.5) / rungCount;
      const y = (u - 0.5) * heightSpan;
      const ang = u * Math.PI * 2 * turns;
      const angB = ang + Math.PI * 0.82;
      const pA = new THREE.Vector3(Math.cos(ang) * baseRadius, y, Math.sin(ang) * baseRadius);
      const pB = new THREE.Vector3(Math.cos(angB) * baseRadius, y, Math.sin(angB) * baseRadius);

      const dir = new THREE.Vector3().subVectors(pB, pA);
      const len = dir.length();
      const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);

      const rungMesh = new THREE.Mesh(rungGeo, i % 2 === 0 ? rungMatAT : rungMatGC);
      rungMesh.position.copy(mid);
      rungMesh.scale.set(1, len, 1);
      rungMesh.quaternion.setFromUnitVectors(upVec, dir.clone().normalize());
      helixGroup.add(rungMesh);
      rungs.push({ mesh: rungMesh, baseScaleY: len, idx: i });

      // Phosphate backbone beads
      const beadA = new THREE.Mesh(nodeGeo, matA);
      beadA.position.copy(pA);
      helixGroup.add(beadA);

      const beadB = new THREE.Mesh(nodeGeo, matB);
      beadB.position.copy(pB);
      helixGroup.add(beadB);
    }

    // Coherent Cardiac EM / Acoustic Standing-Wave Resonance Rings
    const shellGroup = new THREE.Group();
    const shellRings: THREE.Mesh[] = [];
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide
    });
    for (let r = 0; r < 9; r++) {
      const y = ((r / 8) - 0.5) * 3.6;
      const radius = 1.25 + Math.cos(((r / 8) - 0.5) * Math.PI) * 0.55;
      const tGeo = new THREE.TorusGeometry(radius, 0.012, 8, 48);
      const tMesh = new THREE.Mesh(tGeo, ringMat);
      tMesh.rotation.x = Math.PI / 2;
      tMesh.position.y = y;
      shellGroup.add(tMesh);
      shellRings.push(tMesh);
    }
    root.add(shellGroup);

    // Slight clinical tilt
    helixGroup.rotation.z = 0.16;

    return {
      onFrame: (dt, elapsed) => {
        const { heartDna: hd, showFieldShell: showShell, rotateHelix: doRotate } = liveRef.current;
        const couplingNorm = Math.max(0.05, hd.conformationalCouplingIndex / 100);
        const f0 = hd.fundamentalHz > 0.03 ? hd.fundamentalHz : 0.10;

        if (doRotate) {
          helixGroup.rotation.y += dt * (0.28 + couplingNorm * 0.45);
        }

        // Conformational breathing (subtle winding/unwinding modulated by 0.10 Hz cardiac rhythm)
        const breathWave = Math.sin(elapsed * Math.PI * 2 * Math.min(0.4, f0 * 2.5));
        const radialStretch = 1 + breathWave * 0.06 * couplingNorm;
        const axialStretch = 1 - breathWave * 0.04 * couplingNorm;
        helixGroup.scale.set(radialStretch, axialStretch, radialStretch);

        // Standing-wave excitation across base pairs
        for (let i = 0; i < rungs.length; i++) {
          const w = 1 + Math.sin(elapsed * 2.5 - i * 0.45) * 0.04 * couplingNorm;
          rungs[i].mesh.scale.set(w, rungs[i].baseScaleY, w);
        }

        shellGroup.visible = showShell;
        if (showShell) {
          ringMat.opacity = 0.12 + couplingNorm * 0.28;
          shellRings.forEach((ring, idx) => {
            const wave = 1 + Math.sin(elapsed * 2.2 - idx * 0.65) * 0.08 * couplingNorm;
            ring.scale.set(wave, wave, 1);
          });
        }
      }
    };
  };

  // Retina 2D Spectrum / Cepstrum / 7-Band Chart
  const drawSpectralPlot = useCallback(
    ({ ctx, width, height }: CanvasDrawContext) => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = isDarkMode ? '#070a10' : '#0f172a';
      ctx.fillRect(0, 0, width, height);

      const padL = 36;
      const padR = 14;
      const padT = 22;
      const padB = 24;
      const plotW = width - padL - padR;
      const plotH = height - padT - padB;

      if (viewMode === 'BANDS') {
        // 7-Band Spectral Energy Distribution (honest Hz band mapping)
        const bands = chakras.length > 0 ? chakras : [];
        if (bands.length === 0) {
          ctx.fillStyle = '#64748b';
          ctx.font = '11px monospace';
          ctx.textAlign = 'center';
          ctx.fillText('Awaiting spectral bands...', width * 0.5, height * 0.5);
          return;
        }
        const barStep = plotW / bands.length;
        const barW = Math.max(14, barStep * 0.55);
        bands.forEach((b, i) => {
          const x = padL + i * barStep + (barStep - barW) * 0.5;
          const h = Math.max(3, Math.min(1, b.score) * plotH);
          ctx.fillStyle = b.color || '#22d3ee';
          ctx.fillRect(x, padT + plotH - h, barW, h);
          ctx.fillStyle = '#cbd5e1';
          ctx.font = '9px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(b.type.slice(0, 5), x + barW * 0.5, height - 8);
          ctx.fillStyle = '#94a3b8';
          ctx.fillText(`${Math.round(b.score * 100)}%`, x + barW * 0.5, padT + plotH - h - 5);
        });
        return;
      }

      if (viewMode === 'CEPSTRUM') {
        const pts = cepstrum.graphData || [];
        if (pts.length < 3) {
          ctx.fillStyle = '#64748b';
          ctx.font = '11px monospace';
          ctx.textAlign = 'center';
          ctx.fillText('Buffering cepstral quefrency...', width * 0.5, height * 0.5);
          return;
        }
        const maxA = Math.max(1e-4, ...pts.map(p => p.a));
        const maxQ = Math.max(1, pts[pts.length - 1].q);

        ctx.beginPath();
        pts.forEach((p, i) => {
          const x = padL + (p.q / maxQ) * plotW;
          const y = padT + plotH - (p.a / maxA) * plotH;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = '#a78bfa';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.fillStyle = '#c4b5fd';
        ctx.font = '10px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`CEPSTRAL QUEFRENCY · PEAK ${cepstrum.dominantQuefrency.toFixed(2)}s · GAMITUDE ${cepstrum.gamitude.toFixed(2)}`, padL, 14);
        return;
      }

      // Default: Dual-Lens Harmonic Spectrum (0.00 -> 0.50 Hz) comparing Integer (2f, 3f) vs Phi (f*Φ, f*Φ²)
      const filtered = spectrum.filter(p => p.f >= 0.01 && p.f <= 0.5);
      if (filtered.length < 4) {
        ctx.fillStyle = '#64748b';
        ctx.font = '11px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('Buffering HRV FFT spectrum (0.01–0.50 Hz)...', width * 0.5, height * 0.5);
        return;
      }

      const maxP = Math.max(1e-4, ...filtered.map(p => p.p));
      const freqToX = (f: number) => padL + (Math.min(0.5, Math.max(0, f)) / 0.5) * plotW;

      // 0.10 Hz Mayer Baroreflex Reference Band
      const mLeft = freqToX(0.085);
      const mRight = freqToX(0.115);
      ctx.fillStyle = 'rgba(52, 211, 153, 0.09)';
      ctx.fillRect(mLeft, padT, mRight - mLeft, plotH);

      // Filled PSD curve
      ctx.beginPath();
      filtered.forEach((pt, idx) => {
        const x = freqToX(pt.f);
        const y = padT + plotH - (pt.p / maxP) * plotH;
        if (idx === 0) ctx.moveTo(x, padT + plotH);
        ctx.lineTo(x, y);
      });
      ctx.lineTo(freqToX(filtered[filtered.length - 1].f), padT + plotH);
      ctx.closePath();
      const fillGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
      fillGrad.addColorStop(0, 'rgba(34, 211, 238, 0.35)');
      fillGrad.addColorStop(1, 'rgba(34, 211, 238, 0.02)');
      ctx.fillStyle = fillGrad;
      ctx.fill();

      ctx.beginPath();
      filtered.forEach((pt, idx) => {
        const x = freqToX(pt.f);
        const y = padT + plotH - (pt.p / maxP) * plotH;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Overlay Fundamental f0, Integer Overtones (2f, 3f), and Golden Cascade (Φf, Φ²f)
      const f0 = heartDna.fundamentalHz;
      if (f0 > 0.03) {
        const markers: { f: number; label: string; color: string; dashed: boolean }[] = [
          { f: f0, label: 'f₀', color: '#34d399', dashed: false },
          { f: f0 * 2, label: '2f₀', color: '#38bdf8', dashed: true },
          { f: f0 * 3, label: '3f₀', color: '#38bdf8', dashed: true },
          { f: f0 * PHI, label: 'Φf₀', color: '#f59e0b', dashed: true },
          { f: f0 * PHI * PHI, label: 'Φ²f₀', color: '#f59e0b', dashed: true }
        ];
        markers.forEach(m => {
          if (m.f > 0.49) return;
          const x = freqToX(m.f);
          ctx.beginPath();
          if (m.dashed) ctx.setLineDash([3, 3]);
          ctx.moveTo(x, padT);
          ctx.lineTo(x, padT + plotH);
          ctx.strokeStyle = m.color;
          ctx.lineWidth = 1.1;
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = m.color;
          ctx.font = '9px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(m.label, x, padT - 6);
        });
      }

      // X-axis frequency ticks
      ctx.fillStyle = '#64748b';
      ctx.font = '9px monospace';
      ctx.textAlign = 'center';
      [0.05, 0.1, 0.2, 0.3, 0.4, 0.5].forEach(f => {
        ctx.fillText(`${f.toFixed(2)}Hz`, freqToX(f), height - 7);
      });
    },
    [isDarkMode, spectrum, cepstrum, chakras, heartDna, viewMode]
  );

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Heart–DNA 3D Harmonic Coupler"
      subtitle="B-DNA Conformational Resonance · Integer vs. Φ Golden Cascade · Cepstrum"
      icon={<Dna size={16} />}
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
            f₀ <strong className="text-emerald-300 tabular-nums">{heartDna.fundamentalHz > 0 ? `${heartDna.fundamentalHz.toFixed(3)} Hz` : '--'}</strong>
          </span>
          <span className="text-slate-600">·</span>
          <span style={{ color: modeColor }} className="font-semibold">
            {heartDna.dominantMode.replace(/_/g, ' ')}
          </span>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {/* 3D Interactive B-DNA Helical Viewport */}
        <ThreeStage
          onInit={handleInitHelix}
          cameraPosition={[0, 0.2, 5.2]}
          cameraTarget={[0, 0, 0]}
          backgroundHex={0x070a10}
          fogDensity={0.035}
          isMinimized={isMinimized}
          isPowered={isPowered}
          heightClass="h-[320px]"
          specLabel={`HEART–DNA COUPLING ${heartDna.conformationalCouplingIndex.toFixed(0)}% · Φ LOCK ${heartDna.phiCascadeLock.toFixed(0)}% · 2f/3f LOCK ${heartDna.integerHarmonicLock.toFixed(0)}%`}
          controlsDock={
            <>
              <button
                type="button"
                onClick={() => setShowFieldShell(v => !v)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-mono border transition-colors ${
                  showFieldShell
                    ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Waves size={12} />
                <span>Standing-Wave Shell</span>
              </button>
              <button
                type="button"
                onClick={() => setRotateHelix(v => !v)}
                className="flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-mono bg-slate-900 border border-slate-700 text-slate-300 hover:text-white transition-colors"
              >
                {rotateHelix ? <Pause size={12} /> : <Play size={12} />}
                <span>{rotateHelix ? 'Rotating' : 'Paused'}</span>
              </button>
            </>
          }
        />

        {/* Spectrum / Cepstrum / 7-Band Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-mono text-slate-400">
            Live Spectral Harmonics (Cyan: Classical 2f₀/3f₀ · Amber: Golden Φ Cascade)
          </span>
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-900/90 border border-slate-800 text-[11px] font-mono">
            {([
              { id: 'SPECTRUM', label: 'Φ vs 2f/3f PSD' },
              { id: 'CEPSTRUM', label: 'Cepstrum' },
              { id: 'BANDS', label: '7-Band Power' }
            ] as const).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewMode(tab.id)}
                className={`px-2.5 py-1 rounded transition-colors ${
                  viewMode === tab.id
                    ? 'bg-slate-800 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Synchronized Retina Spectral / Cepstral Plot */}
        <div className="w-full h-44 rounded-xl overflow-hidden border border-slate-800/80">
          <CanvasStage
            onDraw={drawSpectralPlot}
            mode="ondemand"
            redrawKey={`${viewMode}-${spectrum.length}-${heartDna.fundamentalHz}-${cepstrum.gamitude}`}
            isMinimized={isMinimized}
            isPowered={isPowered}
            ariaLabel="Live HRV FFT harmonic spectrum comparing integer overtones and golden ratio cascade"
          />
        </div>

        {/* Telemetry Readout Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <MetricReadout
            label="Coupling Index"
            value={heartDna.conformationalCouplingIndex.toFixed(0)}
            unit="%"
            sublabel={heartDna.dominantMode.replace(/_/g, ' ')}
            accentColor={modeColor}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Fundamental f₀"
            value={heartDna.fundamentalHz > 0 ? heartDna.fundamentalHz.toFixed(3) : '--'}
            unit="Hz"
            sublabel="Mayer target 0.100"
            accentColor="#34d399"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Integer Lock"
            value={heartDna.integerHarmonicLock.toFixed(0)}
            unit="%"
            sublabel="2f₀ + 3f₀ power"
            accentColor="#38bdf8"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Φ Cascade Lock"
            value={heartDna.phiCascadeLock.toFixed(0)}
            unit="%"
            sublabel={`Ratio ${heartDna.measuredPhiRatio > 0 ? heartDna.measuredPhiRatio.toFixed(3) : '--'}`}
            accentColor="#f59e0b"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Peak Quefrency"
            value={heartDna.peakQuefrency > 0 ? heartDna.peakQuefrency.toFixed(2) : '--'}
            unit="s"
            sublabel={`Gamitude ${cepstrum.gamitude.toFixed(2)}`}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Coherence"
            value={heartDna.spectralCoherence.toFixed(0)}
            unit="%"
            sublabel="Peak/Total PSD"
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Empirical Spectral Overtones & Cepstral Periodicity"
          classicalBody="Directly compares standard Fourier integer harmonic overtones (2f₀, 3f₀ arising from sinusoidal baroreflex/respiratory coupling near 0.10 Hz) against Golden Ratio (Φ = 1.618) frequency spacing on the real HRV FFT power spectrum, alongside cepstral quefrency (the inverse Fourier transform of the log power spectrum) to detect hidden periodic echoes."
          classicalFormula="Integer Overtones: f_n = n·f₀  vs  Golden Cascade: f_Φ = Φ^k · f₀  ·  Cepstrum: C(q) = |IFFT(log|FFT(RR)|)|"
          frontierTitle="Rein & McCraty Heart–DNA & Liquid-Crystalline Resonance"
          frontierBody="Oschman & Oschman (2015) highlight Rein & McCraty's UV-spectroscopy studies exploring whether highly coherent cardiac rhythms (~0.10 Hz) correlate with conformational winding/unwinding changes in DNA molecules via non-classical scalar or liquid-crystalline matrix coupling (Mae-Wan Ho). This instrument visualizes conformational coupling transparently alongside exact integer vs. Φ spectral measurements."
          frontierCitation="Rein G & McCraty R (1993–2003), HeartMath Research · Ho MW (2008) · Oschman & Oschman (2015), J Vortex Sci Technol 2:121"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
