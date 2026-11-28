import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Users, Bluetooth, Sparkles, Headphones, VolumeX, Unplug } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { ThreeStage, ThreeSceneHandles } from '../shared/ThreeStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import { HeaderStatusReadout } from '../shared/ModuleTemplatePrimitives';
import { SensoryCueControls, EyesClosedPulseFrame } from '../shared/SensoryCueControls';
import {
  computeDyadicSync,
  parseBleHeartRatePacket,
  DyadicMetrics,
  PartnerSourceMode,
  SimPartnerRegime
} from '../../services/dyadicSync';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';

interface DyadicSyncModuleProps {
  id: string;
  index: number;
  subjectABpm: number;
  subjectARr: number[];
  lastBeatTimeA: number;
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

const REGIME_OPTIONS: { id: SimPartnerRegime; label: string }[] = [
  { id: 'COUPLED_MIRROR', label: 'Phase Mirror' },
  { id: 'LEAD_LAG', label: 'A → B Entrainment' },
  { id: 'INDEPENDENT', label: 'Independent' },
  { id: 'ANTI_PHASE', label: 'Anti-Phase' }
];

export const DyadicSyncModule: React.FC<DyadicSyncModuleProps> = ({
  id,
  index,
  subjectABpm,
  subjectARr,
  lastBeatTimeA,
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
  const [partnerMode, setPartnerMode] = useState<PartnerSourceMode>('SIM_COUPLED');
  const [simRegime, setSimRegime] = useState<SimPartnerRegime>('COUPLED_MIRROR');
  const [couplingStrength, setCouplingStrength] = useState<number>(78);
  const [partnerBpm, setPartnerBpm] = useState<number>(64);
  const [partnerRr, setPartnerRr] = useState<number[]>([]);
  const [partnerDeviceName, setPartnerDeviceName] = useState<string>('');
  const [bleError, setBleError] = useState<string | null>(null);
  const [stereoHeartChimes, setStereoHeartChimes] = useState<boolean>(false);

  const bleDeviceRef = useRef<any>(null);
  const simPhaseRef = useRef<number>(0);
  const lastLockSpokenRef = useRef<number>(0);

  // Refs prevent the simulated Partner B beat timer from cancelling/resetting on every Subject A beat
  const subjectARrRef = useRef<number[]>(subjectARr);
  subjectARrRef.current = subjectARr;
  const simRegimeRef = useRef<SimPartnerRegime>(simRegime);
  simRegimeRef.current = simRegime;
  const couplingRef = useRef<number>(couplingStrength);
  couplingRef.current = couplingStrength;
  const stereoChimesRef = useRef<boolean>(stereoHeartChimes);
  stereoChimesRef.current = stereoHeartChimes;

  // Trigger Subject A stereo-left chime when stereoHeartChimes is enabled
  useEffect(() => {
    if (!stereoHeartChimes || !isPowered || lastBeatTimeA <= 0) return;
    sensoryCueEngine.playChime('heartbeat', { freqHz: 196, pan: -0.78, gainScale: 0.72 });
  }, [lastBeatTimeA, stereoHeartChimes, isPowered]);

  // Simulated Partner B physiological generator (phase-coupled to Subject A or independent)
  useEffect(() => {
    if (!isPowered || partnerMode !== 'SIM_COUPLED') return;

    let timerId = 0;
    const scheduleNextBeat = () => {
      const rrListA = subjectARrRef.current;
      const regime = simRegimeRef.current;
      const k = couplingRef.current / 100;
      const aLatest = rrListA.length > 0 ? rrListA[rrListA.length - 1] : 940;
      const aDelayed = rrListA.length >= 4 ? rrListA[rrListA.length - 4] : aLatest;
      simPhaseRef.current += 0.58;

      let targetRr = 920 + Math.sin(simPhaseRef.current) * 85;
      if (regime === 'COUPLED_MIRROR') {
        targetRr = aLatest * k + (920 + Math.sin(simPhaseRef.current) * 75) * (1 - k);
      } else if (regime === 'LEAD_LAG') {
        targetRr = aDelayed * k + (940 + Math.sin(simPhaseRef.current - 0.8) * 70) * (1 - k);
      } else if (regime === 'ANTI_PHASE') {
        const meanA = 920;
        const inverted = meanA - (aLatest - meanA);
        targetRr = inverted * k + (920 + Math.cos(simPhaseRef.current) * 80) * (1 - k);
      } else {
        targetRr = 880 + Math.sin(simPhaseRef.current * 1.37) * 65 + Math.cos(simPhaseRef.current * 0.41) * 35;
      }

      const jitter = (Math.random() - 0.5) * (28 * (1 - k * 0.6));
      const rrMs = Math.max(460, Math.min(1350, Math.round(targetRr + jitter)));
      const instBpm = Math.round(60000 / rrMs);

      setPartnerBpm(instBpm);
      setPartnerRr(prev => [...prev.slice(-79), rrMs]);

      if (stereoChimesRef.current) {
        sensoryCueEngine.playChime('heartbeat', { freqHz: 246.94, pan: 0.78, gainScale: 0.72 });
      }

      timerId = window.setTimeout(scheduleNextBeat, rrMs);
    };

    timerId = window.setTimeout(scheduleNextBeat, 650);
    return () => window.clearTimeout(timerId);
  }, [partnerMode, isPowered]);

  // Connect a real second Web Bluetooth Heart Rate Strap for Partner B
  const connectPartnerBle = async () => {
    setBleError(null);
    const nav = navigator as any;
    if (!nav.bluetooth) {
      setBleError('Web Bluetooth is unavailable in this browser. Use Simulated Partner mode.');
      return;
    }
    try {
      const device = await nav.bluetooth.requestDevice({
        filters: [{ services: ['heart_rate'] }]
      });
      bleDeviceRef.current = device;
      const server = await device.gatt.connect();
      const service = await server.getPrimaryService('heart_rate');
      const char = await service.getCharacteristic('heart_rate_measurement');

      char.addEventListener('characteristicvaluechanged', (ev: any) => {
        const parsed = parseBleHeartRatePacket(ev.target.value);
        if (parsed.bpm > 0) setPartnerBpm(parsed.bpm);
        const added = parsed.rrs.length > 0 ? parsed.rrs : parsed.bpm > 0 ? [Math.round(60000 / parsed.bpm)] : [];
        if (added.length > 0) {
          setPartnerRr(prev => [...prev.slice(-(80 - added.length)), ...added]);
          if (stereoChimesRef.current) {
            sensoryCueEngine.playChime('heartbeat', { freqHz: 246.94, pan: 0.78, gainScale: 0.72 });
          }
        }
      });

      await char.startNotifications();
      device.addEventListener('gattserverdisconnected', () => {
        setPartnerMode('SIM_COUPLED');
        setPartnerDeviceName('');
      });

      setPartnerDeviceName(device.name || 'Partner BLE Strap');
      setPartnerRr([]);
      setPartnerMode('BLE_HRM_B');
      sensoryCueEngine.playChime('lock', { freqHz: 440 });
      sensoryCueEngine.speak(`Partner strap ${device.name || 'connected'}`, { interrupt: true });
    } catch (err: any) {
      if (err?.name !== 'NotFoundError') {
        setBleError(err?.message || 'Could not pair Partner B Bluetooth monitor.');
      }
    }
  };

  const disconnectPartnerBle = () => {
    try {
      if (bleDeviceRef.current?.gatt?.connected) {
        bleDeviceRef.current.gatt.disconnect();
      }
    } catch {
      // Ignore
    }
    bleDeviceRef.current = null;
    setPartnerDeviceName('');
    setPartnerMode('SIM_COUPLED');
  };

  useEffect(() => {
    return () => {
      try {
        if (bleDeviceRef.current?.gatt?.connected) {
          bleDeviceRef.current.gatt.disconnect();
        }
      } catch {
        // Ignore
      }
    };
  }, []);

  const dyadic: DyadicMetrics = useMemo(() => {
    if (!isPowered || isMinimized) {
      return {
        ready: false,
        crossCoherence: 0,
        plv: 0,
        leadLagSec: 0,
        phaseDiffDeg: 0,
        state: 'CALIBRATING',
        traceA: [],
        traceB: []
      };
    }
    return computeDyadicSync(subjectARr, partnerRr);
  }, [subjectARr, partnerRr, isPowered, isMinimized]);

  // Spoken eyes-closed milestone alert when entering DEEP_SYNC
  useEffect(() => {
    if (!isPowered || !dyadic.ready) return;
    const now = Date.now();
    if (dyadic.state === 'DEEP_SYNC' && now - lastLockSpokenRef.current > 24000) {
      lastLockSpokenRef.current = now;
      sensoryCueEngine.playChime('lock', { freqHz: 396 });
      sensoryCueEngine.speak(
        `Deep dyadic phase lock achieved. Coherence ${dyadic.crossCoherence} percent.`,
        { interrupt: false }
      );
    }
  }, [dyadic.state, dyadic.crossCoherence, dyadic.ready, isPowered]);

  // 3D Dual-Torus Field Interference Scene
  const live3DRef = useRef({
    coherence: dyadic.crossCoherence,
    plv: dyadic.plv,
    bpmA: subjectABpm || 64,
    bpmB: partnerBpm || 64,
    leadLag: dyadic.leadLagSec
  });
  live3DRef.current = {
    coherence: dyadic.crossCoherence,
    plv: dyadic.plv,
    bpmA: subjectABpm || 64,
    bpmB: partnerBpm || 64,
    leadLag: dyadic.leadLagSec
  };

  const handleInit3D = ({ scene }: ThreeSceneHandles) => {
    const group = new THREE.Group();
    scene.add(group);

    // Subject A Composite Torus (Cyan)
    const torusGroupA = new THREE.Group();
    const coreA = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 24, 24),
      new THREE.MeshPhysicalMaterial({
        color: 0x06b6d4,
        emissive: 0x0891b2,
        emissiveIntensity: 0.7,
        roughness: 0.25,
        metalness: 0.4
      })
    );
    const shellA = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.28, 24, 64),
      new THREE.MeshPhysicalMaterial({
        color: 0x22d3ee,
        roughness: 0.22,
        metalness: 0.25,
        transparent: true,
        opacity: 0.34,
        depthWrite: false
      })
    );
    const wireA = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.29, 16, 48),
      new THREE.MeshBasicMaterial({ color: 0x06b6d4, wireframe: true, transparent: true, opacity: 0.22 })
    );
    torusGroupA.add(coreA, shellA, wireA);
    torusGroupA.rotation.x = Math.PI / 2.2;
    group.add(torusGroupA);

    // Partner B Composite Torus (Amber)
    const torusGroupB = new THREE.Group();
    const coreB = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 24, 24),
      new THREE.MeshPhysicalMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 0.7,
        roughness: 0.25,
        metalness: 0.4
      })
    );
    const shellB = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.28, 24, 64),
      new THREE.MeshPhysicalMaterial({
        color: 0xfbbf24,
        roughness: 0.22,
        metalness: 0.25,
        transparent: true,
        opacity: 0.34,
        depthWrite: false
      })
    );
    const wireB = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.29, 16, 48),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, wireframe: true, transparent: true, opacity: 0.22 })
    );
    torusGroupB.add(coreB, shellB, wireB);
    torusGroupB.rotation.x = Math.PI / 2.2;
    group.add(torusGroupB);

    // Constructive Interference Vesica Bridge Ring between A & B
    const bridgeMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 0.85,
      roughness: 0.2,
      metalness: 0.6,
      transparent: true,
      opacity: 0.45
    });
    const bridgeRing = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.032, 14, 48), bridgeMat);
    bridgeRing.rotation.y = Math.PI / 2;
    group.add(bridgeRing);

    // Instanced phase coupling field nodes
    const count = 72;
    const pGeo = new THREE.SphereGeometry(0.032, 8, 8);
    const pMat = new THREE.MeshStandardMaterial({
      color: 0xecfeff,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.65,
      roughness: 0.3
    });
    const particles = new THREE.InstancedMesh(pGeo, pMat, count);
    particles.frustumCulled = false;
    group.add(particles);

    const dummy = new THREE.Object3D();
    let smoothSep = 1.45;

    return {
      onFrame: (dt, elapsed) => {
        const { plv, coherence, bpmA, bpmB } = live3DRef.current;
        const targetSep = 1.85 - plv * 0.92; // Fields merge closer into vesica overlap as PLV rises
        smoothSep = THREE.MathUtils.damp(smoothSep, targetSep, 3.2, dt);

        torusGroupA.position.x = -smoothSep;
        torusGroupB.position.x = smoothSep;

        const beatA = 1 + Math.pow(Math.max(0, Math.sin(elapsed * Math.PI * (bpmA / 60))), 4) * 0.16;
        const beatB = 1 + Math.pow(Math.max(0, Math.sin(elapsed * Math.PI * (bpmB / 60))), 4) * 0.16;
        coreA.scale.setScalar(beatA);
        coreB.scale.setScalar(beatB);

        torusGroupA.rotation.z = elapsed * 0.35;
        torusGroupB.rotation.z = -elapsed * 0.35;

        bridgeMat.opacity = 0.08 + (coherence / 100) * 0.78;
        bridgeRing.scale.setScalar(0.65 + plv * 0.65);
        bridgeRing.rotation.x = elapsed * 0.6;

        for (let i = 0; i < count; i++) {
          const u = (i / count) * Math.PI * 2 + elapsed * (0.45 + plv * 0.55);
          // Figure-8 lemniscate coupling orbit bridging both hearts
          const denom = 1 + Math.sin(u) * Math.sin(u);
          const lx = ((smoothSep * 1.45) * Math.cos(u)) / denom;
          const ly = ((smoothSep * 1.15) * Math.sin(u) * Math.cos(u)) / denom;
          const lz = Math.sin(u * 3 + elapsed) * 0.28;
          dummy.position.set(lx, ly, lz);
          dummy.scale.setScalar(0.55 + plv * 0.6);
          dummy.updateMatrix();
          particles.setMatrixAt(i, dummy.matrix);
        }
        particles.instanceMatrix.needsUpdate = true;
      }
    };
  };

  const leadLabel = !dyadic.ready
    ? 'Calibrating'
    : Math.abs(dyadic.leadLagSec) < 0.45
      ? 'Zero-Lag Mirror'
      : dyadic.leadLagSec > 0
        ? `A leads by ${dyadic.leadLagSec.toFixed(1)}s`
        : `B leads by ${Math.abs(dyadic.leadLagSec).toFixed(1)}s`;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Dyadic Two-Heart Synchronization Lab"
      subtitle={`Dual BLE / Simulated Partner · PLV ${dyadic.plv.toFixed(2)} · ${dyadic.state.replace(/_/g, ' ')}`}
      icon={<Users className="w-4 h-4 text-emerald-400" />}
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
          label="PLV"
          value={dyadic.plv.toFixed(2)}
          accentColor={dyadic.plv >= 0.72 ? '#10b981' : '#38bdf8'}
        />
      }
      haloAccentHex={dyadic.plv >= 0.72 ? '#10b981' : '#06b6d4'}
      haloIntensity={dyadic.plv}
      coachingPrefix={leadLabel}
      coachingAccentColor={dyadic.plv >= 0.72 ? '#10b981' : '#38bdf8'}
      coachingCue={
        dyadic.plv >= 0.72
          ? `Phase-locking value (${dyadic.plv.toFixed(2)}) confirms strong inter-heart phase alignment; sustain shared 0.1 Hz cadence to preserve zero-lag mirror coupling.`
          : 'Match exhale onset gently with the stereo chime pair; aligning respiratory sinus arrhythmia cycles pulls two independent heart oscillators into phase lock.'
      }
    >
      <div className="flex flex-col gap-4">
        <SensoryCueControls isDarkMode={isDarkMode} />

        {/* Partner B Connection & Stereo Chime Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {partnerMode === 'BLE_HRM_B' ? (
              <button
                type="button"
                onClick={disconnectPartnerBle}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-medium whitespace-nowrap shrink-0"
              >
                <Unplug size={13} />
                <span>Disconnect {partnerDeviceName || 'Partner B'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={connectPartnerBle}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
              >
                <Bluetooth size={13} />
                <span>Pair Partner B Strap</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const next = !stereoHeartChimes;
                setStereoHeartChimes(next);
                if (next) {
                  sensoryCueEngine.speak(
                    'Stereo heart chimes active. Subject A on left ear, Partner B on right ear.',
                    { interrupt: true }
                  );
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                stereoHeartChimes
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : isDarkMode
                    ? 'bg-slate-900/70 text-slate-300 border-slate-800 hover:border-slate-700'
                    : 'bg-white text-slate-700 border-slate-300 hover:border-slate-400'
              }`}
            >
              {stereoHeartChimes ? <Headphones size={13} /> : <VolumeX size={13} />}
              <span>{stereoHeartChimes ? 'Stereo L/R Chimes On' : 'Stereo L/R Heart Chimes'}</span>
            </button>
          </div>

          {/* Sim Partner Regime Switcher */}
          {partnerMode === 'SIM_COUPLED' && (
            <div className="flex flex-wrap items-center gap-1">
              {REGIME_OPTIONS.map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSimRegime(opt.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
                    simRegime === opt.id
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                      : isDarkMode
                        ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                        : 'border-slate-200 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {bleError && (
          <div className="text-xs text-rose-400 font-mono bg-rose-950/30 border border-rose-500/30 rounded-lg px-3 py-2">
            {bleError}
          </div>
        )}

        {/* 3D Dual-Torus Field Interference Stage */}
        <EyesClosedPulseFrame
          intensity={dyadic.plv}
          accentHex="#10b981"
          active={dyadic.plv >= 0.55}
          isDarkMode={isDarkMode}
        >
          <ThreeStage
            onInit={handleInit3D}
            cameraPosition={[0, 1.35, 5.4]}
            specLabel={`Subject A (${Math.round(subjectABpm || 0)} BPM · Left) ↔ Partner B (${Math.round(partnerBpm || 0)} BPM · Right)`}
            heightClass="h-72"
            isMinimized={isMinimized}
            isPowered={isPowered}
            controlsDock={
              partnerMode === 'SIM_COUPLED' ? (
                <div className="flex items-center gap-3 text-[11px] font-mono text-slate-300">
                  <Sparkles size={12} className="text-amber-400" />
                  <span>Sim Coupling: {couplingStrength}%</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={couplingStrength}
                    onChange={e => setCouplingStrength(Number(e.target.value))}
                    className="w-28 accent-amber-400 cursor-pointer"
                  />
                </div>
              ) : (
                <span className="text-[11px] font-mono text-emerald-300">
                  Dual Hardware BLE Active · {partnerDeviceName}
                </span>
              )
            }
          />
        </EyesClosedPulseFrame>

        {/* Precision Metrics */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <MetricReadout
            label="Cross Coherence"
            value={dyadic.ready ? dyadic.crossCoherence : '--'}
            unit="%"
            sublabel={dyadic.state.replace(/_/g, ' ')}
            accentColor={dyadic.crossCoherence >= 70 ? '#10b981' : '#06b6d4'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Phase-Lock (PLV)"
            value={dyadic.ready ? dyadic.plv.toFixed(2) : '--'}
            sublabel={`Δφ ${dyadic.phaseDiffDeg.toFixed(0)}°`}
            accentColor={dyadic.plv >= 0.7 ? '#f59e0b' : undefined}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Entrainment Lag"
            value={dyadic.ready ? `${dyadic.leadLagSec > 0 ? '+' : ''}${dyadic.leadLagSec.toFixed(1)}` : '--'}
            unit="s"
            sublabel={leadLabel}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Dyad Heart Rates"
            value={`${Math.round(subjectABpm || 0)} / ${Math.round(partnerBpm || 0)}`}
            unit="BPM"
            sublabel={partnerMode === 'BLE_HRM_B' ? 'Dual BLE Straps' : 'A + Sim Partner'}
            isDarkMode={isDarkMode}
          />
        </div>

        <DualLensPanel
          classicalTitle="Interpersonal Cross-Spectral HRV & Phase-Locking Value (PLV)"
          classicalBody="Resamples Subject A and Partner B RR tachograms onto a common 2 Hz time base, computing band-limited cross-spectral coherence (0.04–0.25 Hz), analytic Hilbert Phase-Locking Value (PLV), and cross-correlation lead/lag. Dyads sharing paced breathing, eye contact, or acoustic cues exhibit measurable autonomic phase convergence."
          classicalFormula="PLV = (1/N) |Σ exp(i(φ_A[n] − φ_B[n]))| · C_AB(f) = |P_AB| / √(P_AA · P_BB)"
          frontierTitle="Interpersonal Toroidal Field Interference & Bio-Entrainment"
          frontierBody="HeartMath and Palantzas & Anagnostouli (2026) investigate how two nearby hearts' electromagnetic and acoustic rhythms interact during empathetic connection—visualized here as two toroidal fields merging into a constructive vesica interference bridge as PLV approaches 1.0."
          frontierCitation="McCraty (HeartMath) The Energetic Heart · Palantzas & Anagnostouli (Sensors 2026, PMC12986840)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
