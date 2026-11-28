import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Waves, Play, Square, ShieldAlert, Radio, Box, Activity } from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceArea,
  ReferenceLine
} from 'recharts';
import { ModuleWrapper } from '../ModuleWrapper';
import { ThreeStage, ThreeSceneHandles } from '../shared/ThreeStage';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import { SensoryCueControls, EyesClosedPulseFrame } from '../shared/SensoryCueControls';
import {
  analyzeBentovStandingWave,
  AccSamplePoint,
  BentovAnalysisResult
} from '../../services/bentovDsp';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { BioSimEngine } from '../../services/simulationEngine';
import { useVisibilityPause } from '../../hooks/useVisibilityPause';

type ProtocolStage = 'IDLE' | 'BASELINE' | 'EXHALE_PAUSE' | 'MEDITATIVE_SUSTAIN' | 'COMPLETE';
type ViewTab = 'STANDING_WAVE' | 'LV_VORTEX_3D';

interface BentovStandingWaveModuleProps {
  id: string;
  index: number;
  accBuffer: React.MutableRefObject<AccSamplePoint[]>;
  bpm: number;
  coherenceScore: number;
  isSimulating: boolean;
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

const EMPTY_ANALYSIS: BentovAnalysisResult = {
  hasData: false,
  sampleRateHz: 0,
  spectrum: [],
  peakFreqHz: 7.0,
  bandAmplitudeMg: 0,
  spectralPurity: 0,
  restPointsPerSec: 0,
  brainMicroAccelMm: 0,
  schumannOffsetHz: 0.83,
  inStandingWaveZone: false,
  verticalTrace: []
};

export const BentovStandingWaveModule: React.FC<BentovStandingWaveModuleProps> = ({
  id,
  index,
  accBuffer,
  bpm,
  coherenceScore,
  isSimulating,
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
  const [viewTab, setViewTab] = useState<ViewTab>('STANDING_WAVE');
  const [analysis, setAnalysis] = useState<BentovAnalysisResult>(EMPTY_ANALYSIS);

  // 3-Stage Eyes-Closed Protocol State (Hard safety cap: 10s, 15s, or 20s max pause)
  const [pauseDurationCap, setPauseDurationCap] = useState<10 | 15 | 20>(15);
  const [stage, setStage] = useState<ProtocolStage>('IDLE');
  const [stageElapsed, setStageElapsed] = useState(0);
  const [baselineAmp, setBaselineAmp] = useState<number | null>(null);
  const [pauseAmp, setPauseAmp] = useState<number | null>(null);
  const [sustainPurityPeak, setSustainPurityPeak] = useState<number>(0);

  // Binaural auto-lock to live measured aortic standing-wave peak
  const [binauralLocked, setBinauralLocked] = useState(false);
  const [carrierBaseHz, setCarrierBaseHz] = useState<number>(136.1); // Om / Earth year carrier

  const containerRef = useRef<HTMLDivElement>(null);
  const isVisible = useVisibilityPause(containerRef, isMinimized, isPowered, '180px 0px');
  const protocolRunning = stage !== 'IDLE' && stage !== 'COMPLETE';
  const shouldPollDsp = isPowered && !isMinimized && (isVisible || protocolRunning || binauralLocked);

  const baselineSamplesRef = useRef<number[]>([]);
  const pauseSamplesRef = useRef<number[]>([]);
  const stageRef = useRef<ProtocolStage>(stage);
  stageRef.current = stage;
  const latestBandAmpRef = useRef<number>(0);
  latestBandAmpRef.current = analysis.bandAmplitudeMg;

  // Live 5.5-8.5 Hz narrowband ACC DFT loop (paused off-screen unless protocol/binaural is active)
  useEffect(() => {
    if (!shouldPollDsp) return;
    const timer = window.setInterval(() => {
      const res = analyzeBentovStandingWave(accBuffer.current, 4.0);
      latestBandAmpRef.current = res.bandAmplitudeMg;
      setAnalysis(res);

      if (res.hasData) {
        if (stageRef.current === 'BASELINE') {
          baselineSamplesRef.current.push(res.bandAmplitudeMg);
        } else if (stageRef.current === 'EXHALE_PAUSE') {
          pauseSamplesRef.current.push(res.bandAmplitudeMg);
        } else if (stageRef.current === 'MEDITATIVE_SUSTAIN') {
          setSustainPurityPeak(prev => Math.max(prev, res.spectralPurity));
        }
      }
    }, 380);
    return () => window.clearInterval(timer);
  }, [accBuffer, shouldPollDsp]);

  // Keep binaural beat synchronized to measured 6.8–7.5 Hz peak when active
  useEffect(() => {
    if (!binauralLocked) return;
    const beatHz = Math.max(5.5, Math.min(8.5, analysis.hasData ? analysis.peakFreqHz : 7.12));
    sensoryCueEngine.startOrUpdateBinaural('bentov-aortic', carrierBaseHz, beatHz);
  }, [binauralLocked, carrierBaseHz, analysis.peakFreqHz, analysis.hasData]);

  // Clean up simulator pause hook and audio on unmount or power off
  useEffect(() => {
    if (!isPowered) {
      BioSimEngine.setBreathPauseActive(false);
      if (binauralLocked) {
        sensoryCueEngine.stopBinaural('bentov-aortic');
        setBinauralLocked(false);
      }
    }
    return () => {
      BioSimEngine.setBreathPauseActive(false);
      sensoryCueEngine.stopBinaural('bentov-aortic');
    };
  }, [isPowered]);

  // 3-Stage Protocol Sequencer with spoken cues & harmonic chimes
  useEffect(() => {
    if (stage === 'IDLE' || stage === 'COMPLETE') {
      BioSimEngine.setBreathPauseActive(false);
      return;
    }

    const stageLimits: Record<Exclude<ProtocolStage, 'IDLE' | 'COMPLETE'>, number> = {
      BASELINE: 15,
      EXHALE_PAUSE: pauseDurationCap,
      MEDITATIVE_SUSTAIN: 45
    };

    const limit = stageLimits[stage];
    BioSimEngine.setBreathPauseActive(stage === 'EXHALE_PAUSE' || stage === 'MEDITATIVE_SUSTAIN');

    const startTs = performance.now();
    const interval = window.setInterval(() => {
      const sec = (performance.now() - startTs) / 1000;
      setStageElapsed(sec);

      if (sec >= limit) {
        window.clearInterval(interval);
        if (stage === 'BASELINE') {
          const avgBase =
            baselineSamplesRef.current.length > 0
              ? baselineSamplesRef.current.reduce((a, b) => a + b, 0) / baselineSamplesRef.current.length
              : Math.max(0.5, latestBandAmpRef.current);
          setBaselineAmp(+avgBase.toFixed(2));
          pauseSamplesRef.current = [];
          setStage('EXHALE_PAUSE');
          setStageElapsed(0);
          sensoryCueEngine.playChime('bowl', { freqHz: 256 });
          sensoryCueEngine.speak(
            `Gently exhale and pause comfortably for ${pauseDurationCap} seconds. Release early anytime you wish.`,
            { interrupt: true }
          );
        } else if (stage === 'EXHALE_PAUSE') {
          const avgPause =
            pauseSamplesRef.current.length > 0
              ? pauseSamplesRef.current.reduce((a, b) => a + b, 0) / pauseSamplesRef.current.length
              : Math.max(0.5, latestBandAmpRef.current);
          setPauseAmp(+avgPause.toFixed(2));
          setStage('MEDITATIVE_SUSTAIN');
          setStageElapsed(0);
          sensoryCueEngine.playChime('release', { freqHz: 432 });
          sensoryCueEngine.speak(
            'Release smoothly. Resume effortless, shallow breathing to sustain the standing wave.',
            { interrupt: true }
          );
        } else if (stage === 'MEDITATIVE_SUSTAIN') {
          BioSimEngine.setBreathPauseActive(false);
          setStage('COMPLETE');
          sensoryCueEngine.playChime('lock', { freqHz: 396 });
          sensoryCueEngine.speak('Protocol complete. Gently return attention to the room.', {
            interrupt: true
          });
        }
      }
    }, 150);

    return () => window.clearInterval(interval);
  }, [stage, pauseDurationCap]);

  const startProtocol = () => {
    baselineSamplesRef.current = [];
    pauseSamplesRef.current = [];
    setBaselineAmp(null);
    setPauseAmp(null);
    setSustainPurityPeak(0);
    setStageElapsed(0);
    setStage('BASELINE');
    sensoryCueEngine.playChime('crystal', { freqHz: 528 });
    sensoryCueEngine.speak(
      'Close your eyes and sit tall. Stage one: natural baseline breathing for fifteen seconds.',
      { interrupt: true }
    );
  };

  const stopProtocol = () => {
    BioSimEngine.setBreathPauseActive(false);
    setStage('IDLE');
    setStageElapsed(0);
    sensoryCueEngine.cancelSpeech();
    sensoryCueEngine.playChime('release', { freqHz: 396 });
  };

  const releasePauseEarly = () => {
    if (stage !== 'EXHALE_PAUSE') return;
    const avgPause =
      pauseSamplesRef.current.length > 0
        ? pauseSamplesRef.current.reduce((a, b) => a + b, 0) / pauseSamplesRef.current.length
        : Math.max(0.5, latestBandAmpRef.current);
    setPauseAmp(+avgPause.toFixed(2));
    setStage('MEDITATIVE_SUSTAIN');
    setStageElapsed(0);
    sensoryCueEngine.playChime('release', { freqHz: 432 });
    sensoryCueEngine.speak('Released safely. Continue with calm, shallow breathing.', {
      interrupt: true
    });
  };

  const toggleBinaural = () => {
    if (binauralLocked) {
      sensoryCueEngine.stopBinaural('bentov-aortic');
      setBinauralLocked(false);
    } else {
      const beatHz = Math.max(5.5, Math.min(8.5, analysis.hasData ? analysis.peakFreqHz : 7.12));
      sensoryCueEngine.startOrUpdateBinaural('bentov-aortic', carrierBaseHz, beatHz);
      setBinauralLocked(true);
      sensoryCueEngine.speak(`Binaural beat locked to ${beatHz.toFixed(1)} hertz`, { interrupt: true });
    }
  };

  const gainRatio = useMemo(() => {
    if (baselineAmp && baselineAmp > 0.05 && pauseAmp && pauseAmp > 0) {
      return +(pauseAmp / baselineAmp).toFixed(2);
    }
    if (stage === 'EXHALE_PAUSE' && baselineAmp && baselineAmp > 0.05 && analysis.bandAmplitudeMg > 0) {
      return +(analysis.bandAmplitudeMg / baselineAmp).toFixed(2);
    }
    return null;
  }, [baselineAmp, pauseAmp, stage, analysis.bandAmplitudeMg]);

  // Live 3D refs for LV 60° Oblique Vortex & Thoracic-Iliac Aortic Standing-Wave Tube
  const live3DRef = useRef({
    bpm: bpm || 64,
    peakFreq: analysis.peakFreqHz,
    purity: analysis.spectralPurity,
    amp: analysis.bandAmplitudeMg
  });
  live3DRef.current = {
    bpm: bpm || 64,
    peakFreq: analysis.peakFreqHz,
    purity: analysis.spectralPurity,
    amp: analysis.bandAmplitudeMg
  };

  const handleInit3D = ({ scene }: ThreeSceneHandles) => {
    const root = new THREE.Group();
    scene.add(root);

    // 1. Thoracic-to-Iliac Aortic Arch + Descending Aorta Tube (Bentov half-wavelength resonator)
    const aortaPoints: THREE.Vector3[] = [];
    for (let i = 0; i <= 48; i++) {
      const u = i / 48;
      if (u < 0.25) {
        // Ascending + Aortic Arch curving over LV
        const a = (u / 0.25) * Math.PI;
        aortaPoints.push(new THREE.Vector3(-0.35 + Math.cos(a) * 0.45, 0.9 + Math.sin(a) * 0.55, 0));
      } else {
        // Descending thoracic -> iliac bifurcation
        const d = (u - 0.25) / 0.75;
        aortaPoints.push(new THREE.Vector3(-0.8 - Math.sin(d * Math.PI) * 0.12, 0.9 - d * 2.55, -0.15));
      }
    }
    const aortaCurve = new THREE.CatmullRomCurve3(aortaPoints);
    const aortaGeo = new THREE.TubeGeometry(aortaCurve, 72, 0.11, 16, false);
    const aortaMat = new THREE.MeshPhysicalMaterial({
      color: 0xe11d48,
      roughness: 0.28,
      metalness: 0.15,
      clearcoat: 0.85,
      transparent: true,
      opacity: 0.82
    });
    const aortaMesh = new THREE.Mesh(aortaGeo, aortaMat);
    root.add(aortaMesh);

    // Standing-Wave Antinode & Node Rings along Aorta (Node at valve, Antinode mid-thorax, Node at bifurcation)
    const nodePositions = [aortaPoints[4], aortaPoints[28], aortaPoints[48]];
    const nodeMeshes: THREE.Mesh[] = [];
    nodePositions.forEach((pos, idx) => {
      const ringGeo = new THREE.TorusGeometry(idx === 1 ? 0.24 : 0.17, 0.018, 12, 32);
      const ringMat = new THREE.MeshStandardMaterial({
        color: idx === 1 ? 0xf59e0b : 0x06b6d4,
        emissive: idx === 1 ? 0xf59e0b : 0x06b6d4,
        emissiveIntensity: 0.5,
        roughness: 0.3,
        metalness: 0.6
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.copy(pos);
      ring.rotation.x = Math.PI / 2;
      root.add(ring);
      nodeMeshes.push(ring);
    });

    // 2. 60° Oblique LV Apical Loop Shell (Buckberg / Kilner LV Vortex Geometry)
    const lvGroup = new THREE.Group();
    lvGroup.position.set(0.32, 0.15, 0.15);
    lvGroup.rotation.z = -Math.PI / 6; // 60° oblique ventricular axis
    root.add(lvGroup);

    const lvOuterGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.02, -0.95),
        new THREE.Vector2(0.38, -0.55),
        new THREE.Vector2(0.58, 0.05),
        new THREE.Vector2(0.52, 0.58),
        new THREE.Vector2(0.28, 0.85)
      ],
      32
    );
    const lvOuterMat = new THREE.MeshPhysicalMaterial({
      color: 0x0ea5e9,
      roughness: 0.22,
      metalness: 0.1,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      wireframe: false
    });
    const lvShell = new THREE.Mesh(lvOuterGeo, lvOuterMat);
    lvGroup.add(lvShell);

    // Helical Counterclockwise Mitral Diastolic Vortex Streamline inside LV
    const vortexPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 90; i++) {
      const t = i / 90;
      const turns = 2.6;
      const angle = t * Math.PI * 2 * turns; // Counterclockwise spiral
      const r = Math.sin(t * Math.PI) * 0.42 + 0.05;
      const y = 0.75 - t * 1.55;
      vortexPts.push(new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r));
    }
    const vortexCurve = new THREE.CatmullRomCurve3(vortexPts);
    const vortexGeo = new THREE.TubeGeometry(vortexCurve, 96, 0.022, 10, false);
    const vortexMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xd97706,
      emissiveIntensity: 0.65,
      roughness: 0.25,
      metalness: 0.7
    });
    const vortexMesh = new THREE.Mesh(vortexGeo, vortexMat);
    lvGroup.add(vortexMesh);

    // Instanced Erythrocyte / Flow Tracer Particles orbiting along the LV Vortex & Aorta
    const particleCount = 64;
    const pGeo = new THREE.SphereGeometry(0.028, 8, 8);
    const pMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.7,
      roughness: 0.3,
      metalness: 0.4
    });
    const particles = new THREE.InstancedMesh(pGeo, pMat, particleCount);
    particles.frustumCulled = false;
    lvGroup.add(particles);

    const dummy = new THREE.Object3D();
    const pt = new THREE.Vector3();

    return {
      onFrame: (_dt, elapsed) => {
        const { bpm: liveBpm, peakFreq, purity } = live3DRef.current;
        const beatHz = Math.max(0.7, Math.min(2.6, liveBpm / 60));
        const pulse = Math.pow(Math.max(0, Math.sin(elapsed * Math.PI * beatHz)), 3);

        // Standing-wave breathing displacement on central antinode ring
        const waveOsc = Math.sin(elapsed * Math.PI * 2 * Math.min(8.5, peakFreq * 0.35));
        const purityScale = 0.5 + (purity / 100) * 0.9;
        nodeMeshes[1].scale.setScalar(1 + waveOsc * 0.22 * purityScale);
        aortaMesh.scale.set(1 + pulse * 0.04, 1, 1 + pulse * 0.04);

        // Counterclockwise LV vortex twist
        vortexMesh.rotation.y = elapsed * (1.2 + (purity / 100) * 1.4);
        lvShell.scale.set(1 + pulse * 0.07, 1 - pulse * 0.03, 1 + pulse * 0.07);

        for (let i = 0; i < particleCount; i++) {
          const u = (i / particleCount + elapsed * (0.28 + beatHz * 0.14)) % 1;
          vortexCurve.getPointAt(u, pt);
          dummy.position.copy(pt);
          dummy.scale.setScalar(0.7 + Math.sin(u * Math.PI) * 0.6);
          dummy.updateMatrix();
          particles.setMatrixAt(i, dummy.matrix);
        }
        particles.instanceMatrix.needsUpdate = true;
      }
    };
  };

  const stageLabel =
    stage === 'IDLE'
      ? 'Ready for 3-Stage Eyes-Closed Protocol'
      : stage === 'BASELINE'
        ? `Stage 1/3 · Normal Baseline (${Math.max(0, 15 - stageElapsed).toFixed(0)}s)`
        : stage === 'EXHALE_PAUSE'
          ? `Stage 2/3 · Comfortable Exhale-Pause (${Math.max(0, pauseDurationCap - stageElapsed).toFixed(0)}s max)`
          : stage === 'MEDITATIVE_SUSTAIN'
            ? `Stage 3/3 · Shallow Meditative Sustain (${Math.max(0, 45 - stageElapsed).toFixed(0)}s)`
            : 'Protocol Complete';

  const pulseIntensity =
    stage === 'EXHALE_PAUSE'
      ? 0.85
      : stage === 'MEDITATIVE_SUSTAIN'
        ? Math.max(0.35, analysis.spectralPurity / 100)
        : analysis.inStandingWaveZone
          ? 0.6
          : 0.15;

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Bentov Aortic Standing-Wave & LV Vortex Lab"
      subtitle={`6.8–7.5 Hz Thoracic ACC Narrowband FFT · ${stageLabel}`}
      icon={<Waves className="w-4 h-4 text-amber-400" />}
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
    >
      <div ref={containerRef} className="flex flex-col gap-4">
        {/* Eyes-Closed Sensory Cue Bar */}
        <SensoryCueControls
          isDarkMode={isDarkMode}
          onToggleBinaural={toggleBinaural}
          binauralActive={binauralLocked}
          binauralLabel={binauralLocked ? `Locked ${analysis.peakFreqHz.toFixed(1)} Hz` : 'Lock Binaural'}
        />

        {/* View Switcher & Protocol Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className={`inline-flex items-center p-1 rounded-lg border ${
              isDarkMode ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-100 border-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={() => setViewTab('STANDING_WAVE')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                viewTab === 'STANDING_WAVE'
                  ? isDarkMode
                    ? 'bg-slate-800 text-amber-300'
                    : 'bg-white text-slate-900 shadow-sm'
                  : isDarkMode
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Activity size={13} />
              <span>Standing-Wave FFT</span>
            </button>
            <button
              type="button"
              onClick={() => setViewTab('LV_VORTEX_3D')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                viewTab === 'LV_VORTEX_3D'
                  ? isDarkMode
                    ? 'bg-slate-800 text-amber-300'
                    : 'bg-white text-slate-900 shadow-sm'
                  : isDarkMode
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Box size={13} />
              <span>3D LV Vortex & Aorta</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Safe Pause Cap Selector */}
            <div className="flex items-center gap-1 text-[11px] font-mono text-slate-400">
              <span>Pause Cap:</span>
              {([10, 15, 20] as const).map(sec => (
                <button
                  key={sec}
                  type="button"
                  disabled={stage !== 'IDLE' && stage !== 'COMPLETE'}
                  onClick={() => setPauseDurationCap(sec)}
                  className={`px-2 py-1 rounded border text-[11px] transition-colors ${
                    pauseDurationCap === sec
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                      : isDarkMode
                        ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                        : 'border-slate-200 text-slate-600 hover:text-slate-900'
                  } disabled:opacity-40`}
                >
                  {sec}s
                </button>
              ))}
            </div>

            {stage === 'IDLE' || stage === 'COMPLETE' ? (
              <button
                type="button"
                onClick={startProtocol}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
              >
                <Play size={13} fill="currentColor" />
                <span>Start Eyes-Closed Protocol</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                {stage === 'EXHALE_PAUSE' && (
                  <button
                    type="button"
                    onClick={releasePauseEarly}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-medium hover:bg-emerald-500/30 transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Release Breath Now</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={stopProtocol}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-medium hover:bg-rose-500/30 transition-colors whitespace-nowrap shrink-0"
                >
                  <Square size={12} fill="currentColor" />
                  <span>Stop</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Main Viewport inside Eyes-Closed Peripheral Luminance Frame */}
        <EyesClosedPulseFrame
          intensity={pulseIntensity}
          accentHex={stage === 'EXHALE_PAUSE' ? '#f59e0b' : '#06b6d4'}
          active={stage !== 'IDLE' || analysis.inStandingWaveZone}
          isDarkMode={isDarkMode}
        >
          {viewTab === 'STANDING_WAVE' ? (
            <div
              className={`p-4 ${
                isDarkMode ? 'bg-[#070a11]' : 'bg-slate-50'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-[11px] font-mono">
                <span className={isDarkMode ? 'text-slate-300' : 'text-slate-700'}>
                  Thoracic ACC Narrowband Spectrum (4.5–9.5 Hz) · {analysis.sampleRateHz || 0} Hz fs
                  {isSimulating ? ' · Simulator Physics' : ' · Live Sensor ACC'}
                </span>
                <span className="text-amber-400">
                  Target Band: 6.8–7.5 Hz · Schumann: 7.83 Hz
                </span>
              </div>

              <div className="w-full h-56">
                {analysis.hasData ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={analysis.spectrum} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <defs>
                        <linearGradient id="bentovGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.55} />
                          <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <XAxis
                        dataKey="f"
                        stroke={isDarkMode ? '#64748b' : '#475569'}
                        fontSize={10}
                        tickFormatter={v => `${Number(v).toFixed(1)}`}
                      />
                      <YAxis
                        stroke={isDarkMode ? '#64748b' : '#475569'}
                        fontSize={10}
                        tickFormatter={v => `${Number(v).toFixed(1)}`}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: isDarkMode ? '#0f172a' : '#ffffff',
                          borderColor: isDarkMode ? '#334155' : '#cbd5e1',
                          fontSize: '11px',
                          fontFamily: 'JetBrains Mono, monospace'
                        }}
                        formatter={(val: any) => [`${Number(val).toFixed(2)} mG`, 'Amplitude']}
                        labelFormatter={l => `${Number(l).toFixed(1)} Hz`}
                      />
                      <ReferenceArea x1={6.8} x2={7.5} fill="#f59e0b" fillOpacity={0.14} />
                      <ReferenceLine
                        x={7.8}
                        stroke="#06b6d4"
                        strokeDasharray="3 3"
                        label={{ value: '7.83 Hz', position: 'top', fill: '#06b6d4', fontSize: 10 }}
                      />
                      <Area
                        type="monotone"
                        dataKey="p"
                        stroke="#f59e0b"
                        strokeWidth={2}
                        fill="url(#bentovGrad)"
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-center gap-1.5">
                    <Radio size={20} className="text-slate-500" />
                    <p className={`text-xs font-mono ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                      Start Simulator or connect Polar H10 (200 Hz ACC) to sample the 6.8–7.5 Hz aortic band.
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <ThreeStage
              onInit={handleInit3D}
              cameraPosition={[0.2, 0.2, 4.1]}
              specLabel={`LV 60° Oblique Vortex · Aortic ½λ Node–Antinode · ${analysis.peakFreqHz.toFixed(2)} Hz`}
              heightClass="h-72"
              isMinimized={isMinimized}
              isPowered={isPowered}
              controlsDock={
                <div className="flex items-center gap-3 text-[11px] font-mono text-slate-300">
                  <span>Carrier Base:</span>
                  {[136.1, 216, 256].map(hz => (
                    <button
                      key={hz}
                      type="button"
                      onClick={() => setCarrierBaseHz(hz)}
                      className={`px-2 py-0.5 rounded border ${
                        carrierBaseHz === hz
                          ? 'bg-amber-500/25 text-amber-300 border-amber-500/50'
                          : 'border-slate-700 text-slate-400 hover:text-white'
                      }`}
                    >
                      {hz} Hz
                    </button>
                  ))}
                </div>
              }
            />
          )}
        </EyesClosedPulseFrame>

        {/* Precision Telemetry Grid */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <MetricReadout
            label="Aortic Peak"
            value={analysis.hasData ? analysis.peakFreqHz.toFixed(2) : '--'}
            unit="Hz"
            sublabel={analysis.inStandingWaveZone ? 'Standing-Wave Zone' : 'Monitoring 5.5–8.5 Hz'}
            accentColor={analysis.inStandingWaveZone ? '#f59e0b' : undefined}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Spectral Purity"
            value={analysis.hasData ? analysis.spectralPurity : '--'}
            unit="%"
            sublabel={sustainPurityPeak > 0 ? `Sustain Peak ${sustainPurityPeak}%` : 'Narrowband Focus'}
            accentColor={analysis.spectralPurity >= 50 ? '#10b981' : undefined}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Pause Gain Ratio"
            value={gainRatio !== null ? `${gainRatio.toFixed(2)}×` : '--'}
            sublabel={
              baselineAmp !== null
                ? `Base ${baselineAmp} mG · Target ~3×`
                : 'Run Exhale-Pause'
            }
            accentColor={gainRatio && gainRatio >= 1.8 ? '#f59e0b' : undefined}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Rest Points / Sec"
            value={analysis.hasData ? analysis.restPointsPerSec.toFixed(1) : '--'}
            unit="/s"
            sublabel={`Cranial ~${analysis.brainMicroAccelMm.toFixed(4)} mm`}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* 4-Stage Coupled Oscillator Chain Strip */}
        <div
          className={`grid grid-cols-1 sm:grid-cols-4 gap-2 p-3 rounded-lg border text-xs ${
            isDarkMode ? 'bg-slate-900/40 border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div>
            <div className="text-[10px] font-mono text-slate-400">01. Heart–Aorta ½λ</div>
            <div className={`font-mono font-semibold mt-0.5 ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
              {analysis.hasData ? `${analysis.peakFreqHz.toFixed(2)} Hz` : '6.8–7.5 Hz'}
            </div>
            <div className="text-[11px] text-slate-500">Valve to iliac bifurcation</div>
          </div>
          <div>
            <div className="text-[10px] font-mono text-slate-400">02. Cranial Micro-Motion</div>
            <div className={`font-mono font-semibold mt-0.5 ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
              {analysis.hasData ? `${analysis.brainMicroAccelMm.toFixed(4)} mm` : '0.005–0.010 mm'}
            </div>
            <div className="text-[11px] text-slate-500">Ventricle CSF coupling model</div>
          </div>
          <div>
            <div className="text-[10px] font-mono text-slate-400">03. Earth–Ionosphere</div>
            <div className={`font-mono font-semibold mt-0.5 ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
              Δ {analysis.schumannOffsetHz.toFixed(2)} Hz
            </div>
            <div className="text-[11px] text-slate-500">7.83 Hz · ~200 V/m gradient</div>
          </div>
          <div>
            <div className="text-[10px] font-mono text-slate-400">04. Boundary Field Knee</div>
            <div className={`font-mono font-semibold mt-0.5 ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
              10 cm (4 in)
            </div>
            <div className="text-[11px] text-slate-500">Coherence {Math.round(coherenceScore)}%</div>
          </div>
        </div>

        {/* Non-diagnostic Safety Guardrail */}
        <div
          className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg border text-[11px] leading-relaxed ${
            isDarkMode
              ? 'bg-slate-900/60 border-slate-800 text-slate-400'
              : 'bg-slate-50 border-slate-200 text-slate-600'
          }`}
        >
          <ShieldAlert size={14} className="text-amber-400 shrink-0 mt-0.5" />
          <span>
            Safety guardrail: Exhale-pauses are strictly capped at 10–20 seconds and should remain effortless and unstrained. Release immediately at any sign of air hunger or lightheadedness. Experimental biofeedback model—not a medical diagnostic tool.
          </span>
        </div>

        <DualLensPanel
          classicalTitle="Ballistocardiography (BCG) & Narrowband Thoracic Accelerometry"
          classicalBody="Every left-ventricular ejection launches a pressure pulse down the thoracic aorta that reflects off the iliac bifurcation. A Hann-windowed narrowband DFT (4.5–9.5 Hz) on the 3-axis chest accelerometer isolates this mechanical resonance and quantifies how breath-holding temporarily removes respiratory chest-wall interference."
          classicalFormula="X(f) = (2/W) |Σ w[n] · a_bp[n] · e^(−i2πf·t_n)| · Gain = A_pause / A_baseline"
          frontierTitle="Bentov Micromotion & Helical LV Vortex Coupling"
          frontierBody="Itzhak Bentov hypothesized that when breath interference subsides during meditation or gentle exhale-pause, the aorta behaves as a half-wavelength ~7 Hz standing-wave resonator (~3× amplitude buildup) coupling subtle cranial micromotion (0.005–0.010 mm) toward the Earth–ionosphere 7.83 Hz cavity; Kilner & Buckberg highlight the heart's 60° oblique counterclockwise LV vortex minimizing systolic inertia."
          frontierCitation="Bentov (1977) Stalking the Wild Pendulum pp. 26–44 · Burleson & Schwartz (2005) · Kilner (Nature 2000)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
