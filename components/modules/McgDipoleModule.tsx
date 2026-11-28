import React, { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Magnet, Compass, Waves, Volume2 } from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine
} from 'recharts';
import { ModuleWrapper } from '../ModuleWrapper';
import { ThreeStage, ThreeSceneHandles } from '../shared/ThreeStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';

type WaveExplorerMode = 'MCG_DIPOLE' | 'WAVE_PHYSICS';

interface McgDipoleModuleProps {
  id: string;
  index: number;
  bpm: number;
  carrierAmpMv: number;
  coherenceScore: number;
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

/**
 * Inverse-cube magnetic dipole attenuation scaled from typical human chest-surface MCG (~50 pT at r0 = 5 cm).
 */
function computeMcgFieldPt(distanceCm: number, rWaveMv: number): number {
  const r0 = 5.0; // cm from myocardial dipole center to anterior chest wall
  const ampScale = Math.max(0.4, Math.min(2.2, (rWaveMv > 0.1 ? rWaveMv : 1.15) / 1.15));
  const b0Pt = 50 * ampScale; // ~50 pT at chest wall (Baule & McFee / SQUID MCG standard)
  const r = Math.max(r0, distanceCm);
  return b0Pt * Math.pow(r0 / r, 3);
}

/**
 * Bentov Fig. 19 two-zone electrostatic capacitive coupling curve (sharp knee near 10 cm / 4 in, tail to 45+ cm).
 */
function computeBentovBoundaryPct(distanceCm: number): number {
  const nearZone = 82 * Math.exp(-Math.max(0, distanceCm - 3) / 6.5);
  const farTail = 18 * Math.exp(-Math.max(0, distanceCm - 3) / 28);
  return Math.max(0.5, Math.min(100, nearZone + farTail));
}

export const McgDipoleModule: React.FC<McgDipoleModuleProps> = ({
  id,
  index,
  bpm,
  carrierAmpMv,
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
  theme,
  isDarkMode = true
}) => {
  const [explorerMode, setExplorerMode] = useState<WaveExplorerMode>('MCG_DIPOLE');
  const [probeCm, setProbeCm] = useState<number>(10); // Default to Bentov's 10 cm (4") boundary knee

  const fieldPt = useMemo(() => computeMcgFieldPt(probeCm, carrierAmpMv), [probeCm, carrierAmpMv]);
  const fieldFt = fieldPt * 1000;
  const bentovKneePct = useMemo(() => computeBentovBoundaryPct(probeCm), [probeCm]);

  // Attenuation curve across 5..120 cm
  const decayCurve = useMemo(() => {
    const pts: { cm: number; logFt: number; bPt: number; kneePct: number }[] = [];
    for (let cm = 5; cm <= 120; cm += 5) {
      const bPt = computeMcgFieldPt(cm, carrierAmpMv);
      pts.push({
        cm,
        bPt: +bPt.toFixed(3),
        logFt: +Math.log10(Math.max(0.1, bPt * 1000)).toFixed(2),
        kneePct: +computeBentovBoundaryPct(cm).toFixed(1)
      });
    }
    return pts;
  }, [carrierAmpMv]);

  const live3DRef = useRef({
    explorerMode,
    probeCm,
    bpm: bpm || 64,
    coherence: coherenceScore
  });
  live3DRef.current = { explorerMode, probeCm, bpm: bpm || 64, coherence: coherenceScore };

  const handleInit3D = ({ scene }: ThreeSceneHandles) => {
    // GROUP 1: 3D Cardio-Magnetic Dipole & Distance Probe Shell
    const dipoleGroup = new THREE.Group();
    scene.add(dipoleGroup);

    const heartCore = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.32, 3),
      new THREE.MeshPhysicalMaterial({
        color: 0xf43f5e,
        emissive: 0xbe123c,
        emissiveIntensity: 0.65,
        roughness: 0.28,
        metalness: 0.25,
        clearcoat: 0.9
      })
    );
    dipoleGroup.add(heartCore);

    // Dipolar magnetic field lines r = L * sin^2(theta) arranged azimuthally
    const loopCount = 12;
    for (let i = 0; i < loopCount; i++) {
      const phi = (i / loopCount) * Math.PI * 2;
      for (const L of [1.15, 1.85]) {
        const pts: THREE.Vector3[] = [];
        for (let s = 1; s <= 35; s++) {
          const theta = (s / 36) * Math.PI;
          const r = L * Math.sin(theta) * Math.sin(theta);
          const x = r * Math.sin(theta) * Math.cos(phi);
          const y = r * Math.cos(theta);
          const z = r * Math.sin(theta) * Math.sin(phi);
          pts.push(new THREE.Vector3(x, y, z));
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const tube = new THREE.Mesh(
          new THREE.TubeGeometry(curve, 44, L > 1.5 ? 0.011 : 0.016, 6, false),
          new THREE.MeshStandardMaterial({
            color: L > 1.5 ? 0x06b6d4 : 0xf59e0b,
            emissive: L > 1.5 ? 0x0891b2 : 0xd97706,
            emissiveIntensity: 0.45,
            transparent: true,
            opacity: L > 1.5 ? 0.55 : 0.85,
            roughness: 0.35
          })
        );
        dipoleGroup.add(tube);
      }
    }

    // Translucent Distance Probe Shell (scaled dynamically by probeCm slider)
    const probeShell = new THREE.Mesh(
      new THREE.SphereGeometry(1, 28, 20),
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        wireframe: true,
        transparent: true,
        opacity: 0.2
      })
    );
    dipoleGroup.add(probeShell);

    // GROUP 2: Transverse EM (E ⊥ B) vs. Curl-Free Vector/Scalar Potential (A, Φ)
    const waveGroup = new THREE.Group();
    waveGroup.visible = false;
    scene.add(waveGroup);

    // Propagation axis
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
    const eMat = new THREE.MeshStandardMaterial({ color: 0x06b6d4, emissive: 0x06b6d4, emissiveIntensity: 0.6 });
    const bMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.6 });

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

    // Counter-wound Toroidal Solenoid representing curl-free exterior Vector Potential A (Aharonov-Bohm)
    const abTorus = new THREE.Mesh(
      new THREE.TorusGeometry(0.75, 0.09, 18, 48),
      new THREE.MeshPhysicalMaterial({
        color: 0x10b981,
        emissive: 0x059669,
        emissiveIntensity: 0.55,
        roughness: 0.25,
        metalness: 0.7
      })
    );
    abTorus.position.set(0, -1.25, 0);
    abTorus.rotation.x = Math.PI / 2.6;
    waveGroup.add(abTorus);

    let smoothProbeScale = 0.75;

    return {
      onFrame: (dt, elapsed) => {
        const { explorerMode: modeNow, probeCm: cm, bpm: hr } = live3DRef.current;
        dipoleGroup.visible = modeNow === 'MCG_DIPOLE';
        waveGroup.visible = modeNow === 'WAVE_PHYSICS';

        if (modeNow === 'MCG_DIPOLE') {
          const beatHz = Math.max(0.7, Math.min(2.6, hr / 60));
          const pulse = 1 + Math.pow(Math.max(0, Math.sin(elapsed * Math.PI * beatHz)), 4) * 0.22;
          heartCore.scale.setScalar(pulse);
          dipoleGroup.rotation.y = elapsed * 0.28;

          const targetScale = 0.42 + ((cm - 5) / 145) * 1.95;
          smoothProbeScale = THREE.MathUtils.damp(smoothProbeScale, targetScale, 5.5, dt);
          probeShell.scale.setScalar(smoothProbeScale);
        } else {
          for (let i = 0; i < waveSegments; i++) {
            const phase = (i / waveSegments) * Math.PI * 4 - elapsed * 3.2;
            const s = Math.sin(phase);
            const len = Math.max(0.03, Math.abs(s) * 0.95);
            eBars[i].scale.set(1, len, 1);
            eBars[i].position.y = (s >= 0 ? 1 : -1) * (len / 2);

            bBars[i].scale.set(1, len, 1);
            bBars[i].position.z = (s >= 0 ? 1 : -1) * (len / 2);
          }
          abTorus.rotation.z = elapsed * 0.9;
        }
      }
    };
  };

  const speakProbeReadout = () => {
    const fieldStr =
      fieldPt >= 1 ? `${fieldPt.toFixed(1)} picotesla` : `${fieldFt.toFixed(0)} femtotesla`;
    sensoryCueEngine.playChime('crystal', { freqHz: 330 + Math.min(440, Math.log10(Math.max(1, fieldFt)) * 90) });
    sensoryCueEngine.speak(
      `At ${probeCm} centimeters, modeled cardiac magnetic field is ${fieldStr}.`,
      { interrupt: true }
    );
  };

  const formattedField =
    fieldPt >= 1 ? `${fieldPt.toFixed(2)}` : `${fieldFt.toFixed(1)}`;
  const formattedUnit = fieldPt >= 1 ? 'pT' : 'fT';
  const vsMegRatio = Math.max(0.01, fieldFt / 75); // vs ~75 fT typical brain MEG signal

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="3D Cardio-Magnetic (MCG) Dipole & Wave-Physics Explorer"
      subtitle="Inverse-Cube B(r) ∝ 1/r³ Model · Bentov 4″ Knee · Transverse EM vs. Potential (A, Φ)"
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
        <HeaderStatusReadout
          label={`${probeCm} cm`}
          value={formattedField}
          unit={formattedUnit}
          accentColor="#22d3ee"
        />
      }
      coachingPrefix="Inverse-Cube Dipole"
      coachingAccentColor="#22d3ee"
      coachingCue={`Modeled cardiac magnetic flux at ${probeCm} cm is ${formattedField} ${formattedUnit} (${bentovKneePct.toFixed(0)}% of Bentov's 10 cm boundary knee); field strength decays as 1/r³ from the myocardial dipole.`}
    >
      <div className="flex flex-col gap-4">
        {/* Mode Switcher + Spoken Probe Readout */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className={`inline-flex items-center p-1 rounded-lg border ${
              isDarkMode ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-100 border-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={() => setExplorerMode('MCG_DIPOLE')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                explorerMode === 'MCG_DIPOLE'
                  ? isDarkMode
                    ? 'bg-slate-800 text-cyan-300'
                    : 'bg-white text-slate-900 shadow-sm'
                  : isDarkMode
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Compass size={13} />
              <span>3D MCG Dipole</span>
            </button>
            <button
              type="button"
              onClick={() => setExplorerMode('WAVE_PHYSICS')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                explorerMode === 'WAVE_PHYSICS'
                  ? isDarkMode
                    ? 'bg-slate-800 text-amber-300'
                    : 'bg-white text-slate-900 shadow-sm'
                  : isDarkMode
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Waves size={13} />
              <span>E⊥B vs. Potential (A, Φ)</span>
            </button>
          </div>

          <button
            type="button"
            onClick={speakProbeReadout}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono ${
              isDarkMode
                ? 'border-slate-800 text-slate-300 hover:text-white'
                : 'border-slate-300 text-slate-700 hover:text-slate-900'
            }`}
          >
            <Volume2 size={13} />
            <span>Speak Field Probe</span>
          </button>
        </div>

        {/* 3D WebGL Viewport */}
        <ThreeStage
          onInit={handleInit3D}
          cameraPosition={[0, 1.1, 4.9]}
          specLabel={
            explorerMode === 'MCG_DIPOLE'
              ? `Probe r = ${probeCm} cm (${(probeCm / 2.54).toFixed(1)} in) · B(r) = ${formattedField} ${formattedUnit}`
              : 'Transverse Maxwell E ⊥ B (Top) · Curl-Free Toroidal Potential A (Bottom)'
          }
          heightClass="h-72"
          isMinimized={isMinimized}
          isPowered={isPowered}
          controlsDock={
            explorerMode === 'MCG_DIPOLE' ? (
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-300">
                <span>Probe Distance: {probeCm} cm</span>
                <input
                  type="range"
                  min={5}
                  max={150}
                  step={1}
                  value={probeCm}
                  onChange={e => setProbeCm(Number(e.target.value))}
                  className="w-32 accent-cyan-400 cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => setProbeCm(10)}
                  className="px-2 py-0.5 rounded border border-amber-500/40 text-amber-300 hover:bg-amber-500/15"
                >
                  4″ Knee (10 cm)
                </button>
                <button
                  type="button"
                  onClick={() => setProbeCm(46)}
                  className="px-2 py-0.5 rounded border border-slate-700 text-slate-300 hover:text-white"
                >
                  18″ Tail
                </button>
              </div>
            ) : (
              <span className="text-[11px] font-mono text-slate-300">
                Cyan: E-field · Amber: B-field · Emerald: Exterior Aharonov–Bohm Vector Potential A
              </span>
            )
          }
        />

        {/* Quantitative Metrics */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <MetricReadout
            label={`B(${probeCm} cm)`}
            value={formattedField}
            unit={formattedUnit}
            sublabel="Inverse-cube dipole"
            accentColor="#06b6d4"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="vs. Brain MEG"
            value={vsMegRatio >= 10 ? `${Math.round(vsMegRatio)}×` : `${vsMegRatio.toFixed(1)}×`}
            sublabel="Ref ~75 fT cortical MEG"
            accentColor={vsMegRatio >= 1 ? '#f59e0b' : undefined}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Bentov Knee"
            value={bentovKneePct.toFixed(0)}
            unit="%"
            sublabel={probeCm <= 12 ? 'Inside 4″ near-zone' : 'Far capacitive tail'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Earth Baseline"
            value="50"
            unit="µT"
            sublabel="5×10⁷ pT (~10⁶× heart)"
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Quantitative Attenuation Curve */}
        <div
          className={`p-3.5 rounded-xl border ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between text-[11px] font-mono text-slate-400 mb-2">
            <span>Log10 Cardiac MCG Flux (fT) & Bentov Boundary Profile vs. Distance (cm)</span>
            <span>SQUID / OPM Detection Floor ≈ 10 fT (log10 = 1.0)</span>
          </div>
          <div className="w-full h-40">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={decayCurve} margin={{ top: 6, right: 10, left: -16, bottom: 0 }}>
                <XAxis dataKey="cm" stroke={isDarkMode ? '#64748b' : '#475569'} fontSize={10} tickFormatter={v => `${v}cm`} />
                <YAxis stroke={isDarkMode ? '#64748b' : '#475569'} fontSize={10} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: isDarkMode ? '#0f172a' : '#ffffff',
                    borderColor: isDarkMode ? '#334155' : '#cbd5e1',
                    fontSize: '11px',
                    fontFamily: 'JetBrains Mono, monospace'
                  }}
                  formatter={(v: any, name: any) =>
                    name === 'logFt' ? [`10^${v} fT`, 'Log10 MCG'] : [`${v}%`, 'Bentov Near-Field']
                  }
                  labelFormatter={l => `Distance ${l} cm`}
                />
                <ReferenceLine x={10} stroke="#f59e0b" strokeDasharray="3 3" />
                <ReferenceLine x={probeCm} stroke="#22d3ee" />
                <Line type="monotone" dataKey="logFt" stroke="#06b6d4" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <DualLensPanel
          classicalTitle="Quantitative Magnetocardiography (MCG) & Maxwell Wave Physics"
          classicalBody="Myocardial ionic currents (Na⁺/K⁺/Ca²⁺) generate a measurable quasi-static magnetic dipole peaking near ~50 pT at the anterior chest wall—roughly 100–1,000× stronger than cortical MEG (~50–100 fT), yet ~10⁶× weaker than Earth's ~50 µT field—falling off strictly as 1/r³. Classical radiating electromagnetic waves are strictly transverse (E ⊥ B)."
          classicalFormula="B(r) ≈ B_0 · (r_0 / r)³ · ∇×E = −∂B/∂t · B = ∇×A"
          frontierTitle="Vector/Scalar Potentials (A, Φ) & Bentov Boundary Distance Profile"
          frontierBody="While non-mainstream 'scalar wave' claims lack peer-reviewed detection of propagating longitudinal vacuum EM waves, standard quantum electrodynamics confirms physical phase shifts from the curl-free vector potential A and scalar potential Φ (Aharonov–Bohm effect). Bentov (Fig. 19) also charted a sharp near-field capacitive knee near 4 inches (10 cm) tapering past 18 inches."
          frontierCitation="Palantzas & Anagnostouli (2026) · Burleson & Schwartz (2005) · Bentov (1977) Fig. 19 · Zohuri (2025)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
