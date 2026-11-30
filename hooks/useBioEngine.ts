import { useState, useRef, useEffect, useCallback } from 'react';
import {
  analyzeHRV,
  CarrierWaveAnalyzer,
  HemodynamicAnalyzer,
  KinematicAnalyzer,
  ZeroPointAnalyzer
} from '../services/signalProcessing';
import { VibeCodeEngine } from '../services/machineLearning';
import { computeResilienceMSE, resetResilienceMSE } from '../services/complexity';
import { MicroLSTM } from '../services/oracle';
import { INITIAL_DIAGNOSTICS } from '../services/initialState';
import { pushPpgSample, pushRPeak, clearPpgBus } from '../services/ppgBus';
import {
  computeSyntropyMetrics,
  computeHvmbMetrics,
  computeHeartDnaMetrics
} from '../services/frontierMetrics';
import {
  analyzeBentovStandingWave,
  BentovAnalysisResult,
  EMPTY_BENTOV_ANALYSIS
} from '../services/bentovDsp';
import { TwaAnalyzer } from '../services/twaAnalyzer';
import { PolarPmdStats } from '../services/polarPmd';
import { computeMbdCplFromRr, RecursiveTvArTracker } from '../services/nonStationaryDsp';
import { computeBerntsonAutonomic } from '../services/bivariateAutonomic';
import { computeTakensInfoFlow } from '../services/takensAnalytics';
import {
  CimvaCsdEngine,
  CimvaPersonalBaseline,
  computeAdvancedComplexity,
  loadCimvaBaseline,
  saveCimvaBaseline
} from '../services/criticalityCimva';
import { analyzePoincare } from '../services/poincareAnalysis';
import { buildSanitizerReport } from '../services/beatReconstruction';
import { loadContextTags } from '../services/chronobiologyStore';
import {
  computeBaselliClosedLoop,
  computeCardioPulmonaryCoupling,
  computeCgsa,
  computeHdigPointProcess,
  computeHrCorrectedHrv,
  computeIciPrecisionTfd,
  computeKamathGatedHrf,
  computeMaestriNonlinear,
  computeMultiscaleHra,
  computePorgesBohrerRsa,
  computeQtvi,
  computeShortTermPrsa,
  detectStepFrequencyArtifact
} from '../services/advancedNeurocardiologyDsp';
import {
  HRMData,
  DiagnosticsMetrics,
  VoiceMetrics,
  TuningSystem,
  ChakraData,
  CepstrumMetrics,
  MayerWaveMetrics,
  RecursionMetrics,
  VagalMetrics,
  VagalVisuals,
  ReadinessMetrics,
  SpectralMetrics,
  AlphaMetrics,
  BaevskyMetrics,
  SomaticMetrics,
  CarrierWaveMetrics,
  ZeroPointMetrics,
  LorenzMetrics,
  HarmonicMetrics,
  HemodynamicMetrics,
  OracleMetrics,
  SyntropyMetrics,
  HvmbMetrics,
  HeartDnaMetrics,
  SimPreset,
  SensorSource,
  MbdCplMetrics,
  AdvancedComplexityMetrics,
  TakensInfoFlowMetrics
} from '../types';

interface BioEngineProps {
  hrmData: HRMData;
  userAge: number;
  tuningSystem: TuningSystem;
  isSimulating: boolean;
  simPreset?: SimPreset;
  pmdStats?: PolarPmdStats | null;
  isConnected?: boolean;
  voiceMetrics: VoiceMetrics;
  poweredModules?: Record<string, boolean>;
}

export const useBioEngine = ({
  hrmData,
  userAge,
  tuningSystem,
  isSimulating,
  simPreset = 'RESONANCE_FLOW',
  pmdStats = null,
  isConnected = false,
  voiceMetrics,
  poweredModules = {}
}: BioEngineProps) => {
  // --- 1. STATE ---
  const [metrics, setMetrics] = useState<DiagnosticsMetrics>(INITIAL_DIAGNOSTICS);
  const [chakras, setChakras] = useState<ChakraData[]>([]);
  const [spectrum, setSpectrum] = useState<{ f: number; p: number }[]>([]);
  const [cepstrumMetrics, setCepstrumMetrics] = useState<CepstrumMetrics>({
    gamitude: 0,
    dominantQuefrency: 0,
    state: 'Initializing',
    description: 'Waiting...',
    graphData: []
  });
  const [mayerMetrics, setMayerMetrics] = useState<MayerWaveMetrics>({
    power: 0,
    peakFreq: 0,
    resonanceScore: 0
  });
  const [recursionMetrics, setRecursionMetrics] = useState<RecursionMetrics>({
    fundamentalFreq: 0,
    fractalTargets: [],
    recursionScore: 0,
    isCoherent: false,
    internal: { phiRatio: 0, depth: 0 }
  });
  const [vagalMetrics, setVagalMetrics] = useState<VagalMetrics>({
    rmssd: 0,
    lnRmssd: 0,
    sdnn: 0,
    meanRr: 0,
    meanHr: 0,
    sd1: 0,
    sd2: 0,
    sd1Sd2Ratio: 0,
    pnn50: 0,
    sdsd: 0,
    zScore: 0,
    physioAge: 30,
    chronologicalAge: 30,
    state: 'Calibrating...'
  });
  const [vagalVisuals, setVagalVisuals] = useState<VagalVisuals>({
    rsaWave: [],
    poincare: [],
    avgRr: 0
  });
  const [readinessMetrics, setReadinessMetrics] = useState<ReadinessMetrics>({
    alpha1: 0,
    readinessScore: 0,
    zone: 'CALIBRATING',
    message: 'Buffering...',
    state: 'CALIBRATING',
    color: '#64748b',
    bufferSize: 0,
    isReliable: false,
    artifactPercentage: 0,
    statusReason: 'BUFFERING'
  });
  const [spectralMetrics, setSpectralMetrics] = useState<SpectralMetrics>({
    lfHfRatio: 0,
    totalPower: 0,
    vlfPower: 0,
    lfPower: 0,
    hfPower: 0,
    lfNu: 0,
    hfNu: 0,
    dominantFreq: 0,
    coherenceScore: 0,
    spectralState: 'CALIBRATING',
    stateDescription: 'Buffering...',
    stateColor: '#64748b',
    noiseFloor: 0,
    respRate: 0
  });
  const [alphaMetrics, setAlphaMetrics] = useState<AlphaMetrics>({
    schumannScore: 0,
    isLocked: false,
    brainState: 'CALIBRATING',
    voiceMessage: 'Waiting...',
    bestLockType: 'NONE',
    bestLockHarmonic: 0,
    targetFreq: 0,
    currentFreq: 0,
    schumannTarget: 0,
    schumannDeviation: 0
  });
  const [baevskyMetrics, setBaevskyMetrics] = useState<BaevskyMetrics>({
    si: 0,
    amo: 0,
    mo: 0,
    mxdm: 0,
    zone: 'READY'
  });
  const [somaticMetrics, setSomaticMetrics] = useState<SomaticMetrics>({
    status: 'BUFFERING',
    progress: 0,
    currentNoise: 0,
    noiseRatio: 0,
    score: 0,
    state: 'CALIBRATING',
    message: 'Waiting...',
    internal: { jerk: 0, tension: 0, kinetic: 0, sway: 0, resp: 0, impulse: 0 }
  });
  const [carrierWaveMetrics, setCarrierWaveMetrics] = useState<CarrierWaveMetrics>({
    status: 'BUFFERING',
    amplitude_mv: 0,
    jitter_percent: 0,
    integrity_score: 0,
    state: 'BUFFERING',
    message: 'Waiting...',
    envelopeBuffer: [],
    qtc: 0,
    qrsDuration: 0
  });
  const [zeroPointMetrics, setZeroPointMetrics] = useState<ZeroPointMetrics>({
    status: 'CALIBRATING',
    zero_score: 0,
    refraction_index: 0,
    noise_level_mv: 0,
    orbit_radius: 0,
    phase: 'IDLE',
    state: 'CALIBRATING',
    message: 'Waiting...',
    lastBeatTimestamp: 0
  });
  const [lorenzMetrics, setLorenzMetrics] = useState<LorenzMetrics>({
    points: [],
    dimensionScore: 0,
    coreDensity: 0,
    state: 'CALIBRATING'
  });
  const [harmonicMetrics, setHarmonicMetrics] = useState<HarmonicMetrics>({
    currentInterval: null,
    history: [],
    consonanceScore: 0,
    rootNote: 'C',
    tuningSystem: 'JUST_INTONATION'
  });
  const [hemoMetrics, setHemoMetrics] = useState<HemodynamicMetrics>(INITIAL_DIAGNOSTICS.hemo!);
  const [oracleMetrics, setOracleMetrics] = useState<OracleMetrics>({ nextBeatMs: 800, confidence: 0 });
  const [syntropyMetrics, setSyntropyMetrics] = useState<SyntropyMetrics>(INITIAL_DIAGNOSTICS.syntropy!);
  const [hvmbMetrics, setHvmbMetrics] = useState<HvmbMetrics>(INITIAL_DIAGNOSTICS.hvmb!);
  const [heartDnaMetrics, setHeartDnaMetrics] = useState<HeartDnaMetrics>(INITIAL_DIAGNOSTICS.heartDna!);
  const [bentovMetrics, setBentovMetrics] = useState<BentovAnalysisResult>(EMPTY_BENTOV_ANALYSIS);
  const [livingStoneMesh, setLivingStoneMesh] = useState<Float32Array | null>(null);
  const [hysteresisHistory, setHysteresisHistory] = useState<{ hr: number; hrv: number }[]>([]);

  const [signalHistory, setSignalHistory] = useState<number[]>([]);
  const [waveform, setWaveform] = useState<{ i: number; v: number }[]>([]);
  const [mlConfidence, setMlConfidence] = useState(0);
  const [status, setStatus] = useState<'IDLE' | 'CALIBRATING' | 'ACTIVE' | 'ERROR'>('IDLE');
  const [mode, setMode] = useState<'WORKER' | 'FALLBACK'>('WORKER');
  const [cimvaBaseline, setCimvaBaseline] = useState<CimvaPersonalBaseline | null>(() =>
    loadCimvaBaseline()
  );
  const cimvaBaselineRef = useRef<CimvaPersonalBaseline | null>(cimvaBaseline);
  cimvaBaselineRef.current = cimvaBaseline;

  // --- 2. BUFFERS & REFS ---
  const rrBufferRef = useRef<number[]>([]);
  const rawEcgBufferRef = useRef<number[]>([]);
  const ecgBufferRef = useRef<{ i: number; v: number }[]>([]);
  const accBufferRef = useRef<{ t: number; x: number; y: number; z: number }[]>([]);
  const lastAccTimestampRef = useRef<number>(0);
  const lastBentovAccTimestampRef = useRef<number>(0);
  const isBentovBusyRef = useRef<boolean>(false);
  const lastRmssdRef = useRef<number>(0);

  // Keep simulation flag in ref so toggling simulation does NOT destroy/recreate the worker
  const isSimulatingRef = useRef(isSimulating);
  isSimulatingRef.current = isSimulating;
  const simPresetRef = useRef(simPreset);
  simPresetRef.current = simPreset;
  const pmdStatsRef = useRef(pmdStats);
  pmdStatsRef.current = pmdStats;
  const isConnectedRef = useRef(isConnected);
  isConnectedRef.current = isConnected;

  // Worker backpressure queue (prevents message pile-up under bursty input)
  const workerRef = useRef<Worker | null>(null);
  const isWorkerBusyRef = useRef<boolean>(false);
  const pendingPayloadRef = useRef<any | null>(null);

  const fallbackEngines = useRef({
    ml: new VibeCodeEngine(),
    hemo: new HemodynamicAnalyzer(),
    carrier: new CarrierWaveAnalyzer(),
    twa: new TwaAnalyzer(),
    kinematic: new KinematicAnalyzer(),
    zeroPoint: new ZeroPointAnalyzer(),
    oracle: new MicroLSTM(),
    tvAr: new RecursiveTvArTracker(8, 0.96),
    cimva: new CimvaCsdEngine(),
    hysteresis: [] as { hr: number; hrv: number }[],
    lastHeavySolveAt: 0,
    cachedMbdCpl: undefined as MbdCplMetrics | undefined,
    cachedAdvComplexity: undefined as AdvancedComplexityMetrics | undefined,
    cachedTakensInfo: undefined as TakensInfoFlowMetrics | undefined
  });

  const buildTelemetryMeta = useCallback(() => {
    const pmd = pmdStatsRef.current;
    if (isSimulatingRef.current) {
      const label = simPresetRef.current.replace(/_/g, ' ');
      return {
        source: 'SIMULATOR' as SensorSource,
        deviceName: `McSharry-Clifford (${label})`,
        ecgSource: `McSharry-Clifford ODE`,
        ecgProtocol: `SIM · ${label}`,
        ecgSampleRate: 50,
        accSampleRate: 50,
        packetsPerSec: 50,
        batteryLevel: 100,
        hasBattery: false
      };
    }
    if (isConnectedRef.current && pmd && (pmd.ecgActive || pmd.accActive)) {
      return {
        source: 'POLAR_H10_PMD' as SensorSource,
        deviceName: pmd.deviceName || 'Polar H10',
        ecgSource: pmd.deviceName || 'Polar H10',
        ecgProtocol: 'BLE PMD 130Hz ECG + 200Hz ACC',
        ecgSampleRate: pmd.ecgSampleRate || (pmd.ecgActive ? 130 : 0),
        accSampleRate: pmd.accSampleRate || (pmd.accActive ? 200 : 0),
        packetsPerSec: pmd.packetsPerSec,
        batteryLevel: pmd.batteryLevel ?? 0,
        hasBattery: pmd.batteryLevel !== null
      };
    }
    if (isConnectedRef.current) {
      return {
        source: 'BLE_HRM' as SensorSource,
        deviceName: pmd?.deviceName || 'BLE Heart Rate Monitor',
        ecgSource: pmd?.deviceName || 'BLE HRM',
        ecgProtocol: 'BLE Standard HRM (RR Only)',
        ecgSampleRate: 0,
        accSampleRate: 0,
        packetsPerSec: 1,
        batteryLevel: pmd?.batteryLevel ?? 0,
        hasBattery: pmd?.batteryLevel !== null && pmd?.batteryLevel !== undefined
      };
    }
    return {
      source: 'IDLE' as SensorSource,
      deviceName: 'No Sensor',
      ecgSource: 'Waiting...',
      ecgProtocol: '--',
      ecgSampleRate: 0,
      accSampleRate: 0,
      packetsPerSec: 0,
      batteryLevel: 0,
      hasBattery: false
    };
  }, []);

  const applyResults = useCallback((r: any) => {
    if (!r.diagnostics) return;

    const meta = buildTelemetryMeta();
    r.diagnostics.ecgSource = meta.ecgSource;
    r.diagnostics.ecgProtocol = meta.ecgProtocol;
    r.diagnostics.ecgSampleRate = meta.ecgSampleRate;
    r.diagnostics.telemetry = {
      ...(r.diagnostics.telemetry || { batteryLevel: 0, temperature: 0, rssi: 0 }),
      source: meta.source,
      deviceName: meta.deviceName,
      batteryLevel: meta.batteryLevel,
      hasBattery: meta.hasBattery,
      ecgSampleRate: meta.ecgSampleRate,
      accSampleRate: meta.accSampleRate,
      packetsPerSec: meta.packetsPerSec
    };

    lastRmssdRef.current = r.diagnostics.rmssd || 0;
    setMetrics(r.diagnostics);
    setChakras(r.chakras);
    setSpectrum(r.spectrum);
    setCepstrumMetrics(r.cepstrum);
    setMayerMetrics(r.mayerWave);
    setRecursionMetrics(r.recursion);
    setVagalMetrics(r.vagal);
    setVagalVisuals(r.vagalVisuals);
    setReadinessMetrics(r.readiness);
    setSpectralMetrics(r.spectral);
    setAlphaMetrics(r.alpha);
    setBaevskyMetrics(r.baevsky);
    setLorenzMetrics(r.lorenz);
    setHarmonicMetrics(r.harmonics);
    setSignalHistory(r.signal);
    setWaveform(r.signal.map((v: number, i: number) => ({ i, v: Math.round(v) })));
    setMlConfidence(r.mlConfidence);
    setZeroPointMetrics(r.zeroPoint);
    setCarrierWaveMetrics(r.carrier);
    setSomaticMetrics({
      status: 'ACTIVE',
      progress: 100,
      currentNoise: 0,
      noiseRatio: 0,
      score: r.diagnostics.somaticScore,
      state: r.diagnostics.somaticState as any,
      message: r.diagnostics.somaticState === 'TUNED' ? 'Low Tension' : 'Movement Detected',
      internal: {
        jerk: r.diagnostics.somaticJerk,
        tension: 0,
        kinetic: r.diagnostics.accTotalPower,
        sway: r.diagnostics.swayFreq,
        resp: r.diagnostics.mechRespRate,
        impulse: 0
      }
    });
    if (r.diagnostics.hemo) setHemoMetrics(r.diagnostics.hemo);
    if (r.oracle) setOracleMetrics(r.oracle);
    if (r.syntropy || r.diagnostics.syntropy) setSyntropyMetrics(r.syntropy || r.diagnostics.syntropy);
    if (r.hvmb || r.diagnostics.hvmb) setHvmbMetrics(r.hvmb || r.diagnostics.hvmb);
    if (r.heartDna || r.diagnostics.heartDna) setHeartDnaMetrics(r.heartDna || r.diagnostics.heartDna);
    if (Array.isArray(r.hysteresis)) setHysteresisHistory(r.hysteresis);

    // Zero-copy adoption of transferred Float32Array
    if (r.livingStoneMesh) {
      setLivingStoneMesh(
        r.livingStoneMesh instanceof Float32Array
          ? r.livingStoneMesh
          : new Float32Array(r.livingStoneMesh)
      );
    }

    setStatus('ACTIVE');
  }, [buildTelemetryMeta]);

  // Initialize worker ONCE on mount
  useEffect(() => {
    try {
      const worker = new Worker(new URL('../services/bio.worker.ts', import.meta.url), {
        type: 'module'
      });
      workerRef.current = worker;

      worker.onmessage = e => {
        const { type, payload } = e.data;
        if (type === 'RESULTS_READY') {
          isWorkerBusyRef.current = false;
          applyResults(payload);
          if (pendingPayloadRef.current && workerRef.current) {
            const next = pendingPayloadRef.current;
            pendingPayloadRef.current = null;
            isWorkerBusyRef.current = true;
            workerRef.current.postMessage({ type: 'PROCESS_BEAT', payload: next });
          }
        } else if (type === 'BENTOV_READY') {
          isBentovBusyRef.current = false;
          setBentovMetrics(payload);
        } else if (type === 'RESET_COMPLETE') {
          isWorkerBusyRef.current = false;
          isBentovBusyRef.current = false;
          pendingPayloadRef.current = null;
          setStatus('IDLE');
        }
      };

      worker.onerror = e => {
        console.warn('[BioEngine] Worker Error. Switching to Main Thread.', e);
        isWorkerBusyRef.current = false;
        isBentovBusyRef.current = false;
        pendingPayloadRef.current = null;
        worker.terminate();
        workerRef.current = null;
        setMode('FALLBACK');
      };
    } catch (e) {
      console.warn('[BioEngine] Worker Init Failed. Using Main Thread.', e);
      setMode('FALLBACK');
    }

    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, [applyResults]);

  const clearBuffers = useCallback(() => {
    clearPpgBus();
    rrBufferRef.current = [];
    rawEcgBufferRef.current = [];
    ecgBufferRef.current = [];
    accBufferRef.current = [];
    lastAccTimestampRef.current = 0;
    lastBentovAccTimestampRef.current = 0;
    isBentovBusyRef.current = false;
    setBentovMetrics(EMPTY_BENTOV_ANALYSIS);
    setSignalHistory([]);
    setWaveform([]);
    setLivingStoneMesh(null);
    setHysteresisHistory([]);
  }, []);

  // --- 4B. SHARED OFF-MAIN-THREAD BENTOV ACC DSP LOOP (380ms) ---
  const hasPoweredMap = Object.keys(poweredModules).length > 0;
  const bentovConsumersActive =
    !hasPoweredMap ||
    poweredModules['bentov_wave'] === true ||
    poweredModules['time_dilation'] === true ||
    poweredModules['zeropoint'] === true;

  useEffect(() => {
    if (!bentovConsumersActive) return;
    const timer = window.setInterval(() => {
      const allAcc = accBufferRef.current;
      if (allAcc.length < 40) return;

      const latestT = allAcc[allAcc.length - 1].t;
      if (latestT < lastBentovAccTimestampRef.current) {
        lastBentovAccTimestampRef.current = 0;
      }

      if (mode === 'WORKER' && workerRef.current) {
        if (isBentovBusyRef.current) return;
        const delta: { t: number; x: number; y: number; z: number }[] = [];
        const lastTs = lastBentovAccTimestampRef.current;
        for (let i = 0; i < allAcc.length; i++) {
          if (allAcc[i].t > lastTs) delta.push(allAcc[i]);
        }
        if (delta.length === 0) return;
        lastBentovAccTimestampRef.current = delta[delta.length - 1].t;
        isBentovBusyRef.current = true;
        workerRef.current.postMessage({
          type: 'PROCESS_BENTOV',
          payload: { accDelta: delta, windowSec: 4.0 }
        });
      } else {
        const res = analyzeBentovStandingWave(allAcc, 4.0);
        setBentovMetrics(res);
      }
    }, 180);
    return () => window.clearInterval(timer);
  }, [bentovConsumersActive, mode]);

  // --- 5. TRIGGER LOOP (Runs per beat / config change) ---
  useEffect(() => {
    if (!hrmData.rrIntervals.length) return;

    // Extract only incremental new accelerometer samples since last dispatch
    const allAcc = accBufferRef.current;
    const newAcc: { t: number; x: number; y: number; z: number }[] = [];
    const lastTs = lastAccTimestampRef.current;
    for (let i = 0; i < allAcc.length; i++) {
      if (allAcc[i].t > lastTs) newAcc.push(allAcc[i]);
    }
    if (newAcc.length > 0) {
      lastAccTimestampRef.current = newAcc[newAcc.length - 1].t;
    }

    const contextTags = loadContextTags();
    const payload = {
      rrBuffer: hrmData.rrIntervals,
      bpm: hrmData.bpm,
      userAge,
      tuningSystem,
      rawEcgBuffer: rawEcgBufferRef.current.slice(-256),
      voiceMetrics,
      accSnapshot: newAcc,
      lastRmssd: lastRmssdRef.current,
      poweredModules,
      telemetryMeta: buildTelemetryMeta(),
      cimvaBaseline: cimvaBaselineRef.current,
      contextTags
    };

    if (mode === 'WORKER' && workerRef.current) {
      if (isWorkerBusyRef.current) {
        // Coalesce pending payloads while preserving incremental accelerometer samples
        if (pendingPayloadRef.current && pendingPayloadRef.current.accSnapshot.length > 0) {
          payload.accSnapshot = [...pendingPayloadRef.current.accSnapshot, ...payload.accSnapshot];
        }
        pendingPayloadRef.current = payload;
      } else {
        isWorkerBusyRef.current = true;
        workerRef.current.postMessage({ type: 'PROCESS_BEAT', payload });
      }
    } else {
      try {
        const eng = fallbackEngines.current;
        for (let i = 0; i < payload.accSnapshot.length; i++) {
          const s = payload.accSnapshot[i];
          eng.kinematic.pushSample(s.t, s.x, s.y, s.z);
        }

        const results = analyzeHRV(
          payload.rrBuffer,
          payload.bpm,
          payload.userAge,
          payload.tuningSystem,
          eng.kinematic,
          payload.rawEcgBuffer,
          0,
          eng.carrier.rWaveAmps,
          eng.hemo,
          eng.hysteresis,
          payload.voiceMetrics,
          poweredModules
        );

        const cw = eng.carrier.getMetrics();
        if (results.diagnostics) {
          results.diagnostics.qtc = cw.qtc;
          results.diagnostics.qrsDuration = cw.qrsDuration;
          results.diagnostics.qtState =
            cw.qtc > 450 ? 'PROLONGED' : cw.qtc > 0 && cw.qtc < 350 ? 'SHORT' : 'NORMAL';
          results.diagnostics.carrierAmp = cw.amplitude_mv;
          results.diagnostics.carrierJitter = cw.jitter_percent;
          results.diagnostics.carrierIntegrity = cw.integrity_score;
          results.diagnostics.carrierState = cw.state;
          eng.twa.setFixedRate(payload.telemetryMeta?.source === 'SIMULATOR' ? 50 : 0);
          results.diagnostics.twa = eng.twa.getMetrics();
        }

        let mlResult = { systolic: 0, diastolic: 0, confidence: 0 };
        if (poweredModules['vascular'] !== false && results.diagnostics.hemo) {
          const h = results.diagnostics.hemo;
          mlResult = eng.ml.infer(eng.hemo.getPttHistory(), payload.bpm, h.stiffnessIndex, h.ppgSignalQuality);
          if (mlResult.systolic > 0 && h.calibrationStatus === 'UNCALIBRATED') {
            results.diagnostics.hemo.estSys = mlResult.systolic;
            results.diagnostics.hemo.estDia = mlResult.diastolic;
          }
        }

        const zp = eng.zeroPoint.getMetrics(results.diagnostics.accTotalPower);
        results.diagnostics.zpScore = zp.zero_score;
        results.diagnostics.zpRefraction = zp.refraction_index;
        results.diagnostics.zpState = zp.state;
        results.diagnostics.zpPhase = zp.phase;
        results.diagnostics.noise_level_mv = zp.noise_level_mv;

        eng.hysteresis.push({ hr: payload.bpm, hrv: results.diagnostics.rmssd });
        if (eng.hysteresis.length > 100) eng.hysteresis.shift();

        if (poweredModules['resilience'] !== false && payload.rrBuffer.length >= 60) {
          const mseResults = computeResilienceMSE(payload.rrBuffer);
          results.diagnostics.mse = mseResults;
          results.diagnostics.multiscaleEntropy = mseResults.complexityIndex;
        }

        let oracleResult = { nextBeatMs: 800, confidence: 0 };
        if ((poweredModules['oracle'] !== false || poweredModules['prestimulus_lab'] !== false) && payload.rrBuffer.length >= 2) {
          const lastRR = payload.rrBuffer[payload.rrBuffer.length - 1];
          const prevRR = payload.rrBuffer[payload.rrBuffer.length - 2];
          const inputDeltaSec = (lastRR - prevRR) / 1000;
          const predictedDeltaSec = eng.oracle.predict(inputDeltaSec);
          const predictedNextRR = lastRR + predictedDeltaSec * 1000;
          oracleResult = {
            nextBeatMs: Math.max(300, Math.min(2000, predictedNextRR)),
            confidence: eng.oracle.getConfidence()
          };
        }

        const syntropy = computeSyntropyMetrics(
          payload.rrBuffer,
          results.diagnostics.alpha1,
          results.diagnostics.alpha2,
          results.diagnostics.sampEn,
          results.diagnostics.portaIndex,
          results.diagnostics.guzikIndex,
          results.diagnostics.coherenceScore,
          {
            causality: results.diagnostics.causality,
            respRate: results.diagnostics.respRate || results.diagnostics.mechRespRate,
            cpcCoherence: results.diagnostics.cpcCoherence
          }
        );
        const hvmb = computeHvmbMetrics(
          results.diagnostics.qtc,
          results.diagnostics.qrsDuration,
          results.diagnostics.meanRr,
          results.diagnostics.coherenceScore,
          results.diagnostics.contractility,
          results.diagnostics.carrierIntegrity,
          {
            pepMs: results.diagnostics.pepLatency || results.diagnostics.hemo?.pepMs,
            valveCrispness: results.diagnostics.seismic?.valveCrispness,
            accX: results.diagnostics.accX,
            accY: results.diagnostics.accY,
            accZ: results.diagnostics.accZ,
            bpm: payload.bpm
          }
        );
        const heartDna = computeHeartDnaMetrics(
          results.spectrum,
          results.diagnostics.fundamentalFreq,
          results.diagnostics.phiRatio,
          results.diagnostics.coherenceScore,
          results.diagnostics.peakQuefrency
        );
        results.diagnostics.syntropy = syntropy;
        results.diagnostics.hvmb = hvmb;
        results.diagnostics.heartDna = heartDna;

        // Pillar 1-4 Fallback Parity
        const ecgFs = payload.telemetryMeta?.ecgSampleRate ?? results.diagnostics.ecgSampleRate ?? 0;
        const sanitized = buildSanitizerReport(payload.rrBuffer, {
          ecgSampleRateHz: ecgFs,
          ecgRmssdMs: results.diagnostics.rmssd,
          ppgPttBeatsMs: eng.hemo.getPttHistory(),
          bpm: payload.bpm,
          stressIndex: results.diagnostics.stressIndex
        });
        const cleanNn = sanitized.nnIntervals.length >= 16 ? sanitized.nnIntervals : payload.rrBuffer;
        results.diagnostics.sanitizerReport = sanitized.report;
        if (sanitized.report.hrtValid) {
          results.diagnostics.turbulenceOnset = sanitized.report.turbulenceOnset;
          results.diagnostics.turbulenceSlope = sanitized.report.turbulenceSlope;
        }
        results.diagnostics.tvArPoles = eng.tvAr.analyzeRr(cleanNn);
        results.diagnostics.bivariateAutonomic = computeBerntsonAutonomic({
          rrMs: cleanNn,
          hfPowerMs2: results.diagnostics.hf,
          lfPeakHz: results.diagnostics.mayerPeak || results.spectral?.dominantFreq || 0.1,
          rmssdMs: results.diagnostics.rmssd,
          alpha1: results.diagnostics.alpha1,
          pepMs: results.diagnostics.pepLatency || results.diagnostics.hemo?.pepMs || 0,
          rpiMs: results.diagnostics.hemo?.patMs || 0,
          stressIndex: results.diagnostics.stressIndex
        });
        const poincExt = analyzePoincare(cleanNn, 160).extended;
        if (poincExt) results.diagnostics.poincareExtended = poincExt;
        results.diagnostics.cimvaCsd = eng.cimva.evaluate(cleanNn, Date.now(), payload.cimvaBaseline);

        // 9-Track Neurocardiology Fallback Parity
        results.diagnostics.costaHrf = computeKamathGatedHrf(
          cleanNn,
          results.diagnostics.rmssd,
          results.diagnostics.hf,
          {
            typeACount: sanitized.report.typeACount,
            typeBCount: sanitized.report.typeBCount,
            validEpochPct: sanitized.report.validEpochPct
          }
        );
        results.diagnostics.multiscaleHra = computeMultiscaleHra(cleanNn);
        results.diagnostics.shortTermPrsa = computeShortTermPrsa(cleanNn);
        results.diagnostics.hdigPointProcess = computeHdigPointProcess(cleanNn, 6);
        results.diagnostics.hrCorrectedHrv = computeHrCorrectedHrv(
          results.diagnostics.rmssd,
          results.diagnostics.sdnn,
          results.diagnostics.meanRr
        );
        results.diagnostics.porgesBohrerRsa = computePorgesBohrerRsa(
          cleanNn,
          payload.rawEcgBuffer,
          ecgFs > 20 ? ecgFs : 130
        );
        results.diagnostics.cardioPulmonary = computeCardioPulmonaryCoupling(
          cleanNn,
          results.diagnostics.respRate || results.diagnostics.mechRespRate || 12,
          {
            speechActive: Boolean(contextTags?.speechActive),
            voiceHnrDb: payload.voiceMetrics?.hnr ?? 0,
            voiceFormantAlignPct: payload.voiceMetrics?.formantTuning ?? 0
          }
        );
        results.diagnostics.stepArtifact = detectStepFrequencyArtifact(
          cleanNn,
          results.diagnostics.gait?.cadence ?? 0,
          contextTags?.lastExercise?.timestampMs ?? null,
          contextTags?.lastExercise?.label ?? 'None'
        );
        results.diagnostics.baselliClosedLoop = computeBaselliClosedLoop(
          cleanNn,
          eng.hemo.getPttHistory(),
          results.diagnostics.tvArPoles?.poles ?? [],
          results.diagnostics.respRate || 12,
          eng.hemo.getFootVsPeakDeltaMs()
        );
        const qtHist = eng.carrier.getQtHistory();
        results.diagnostics.qtvi = computeQtvi(qtHist.qt, qtHist.rr);

        const nowMs = Date.now();
        if (cleanNn.length >= 24 && (nowMs - eng.lastHeavySolveAt >= 2600 || !eng.cachedMbdCpl)) {
          eng.lastHeavySolveAt = nowMs;
          eng.cachedMbdCpl = computeMbdCplFromRr(cleanNn);
          eng.cachedAdvComplexity = computeAdvancedComplexity(cleanNn, results.spectrum);
          eng.cachedTakensInfo = computeTakensInfoFlow(cleanNn, 1, 40);
          (eng as any).cachedIciPrecision = computeIciPrecisionTfd(cleanNn, { mode: 'CPL_LIVE' });
          (eng as any).cachedCgsa = computeCgsa(cleanNn, 4);
          (eng as any).cachedMaestri = computeMaestriNonlinear(cleanNn, results.diagnostics.rqa?.lam ?? 0, 12);
        }
        if (eng.cachedMbdCpl) results.diagnostics.mbdCpl = eng.cachedMbdCpl;
        if (eng.cachedAdvComplexity) results.diagnostics.advancedComplexity = eng.cachedAdvComplexity;
        if (eng.cachedTakensInfo) results.diagnostics.takensInfoFlow = eng.cachedTakensInfo;
        if ((eng as any).cachedIciPrecision) results.diagnostics.iciPrecision = (eng as any).cachedIciPrecision;
        if ((eng as any).cachedCgsa) results.diagnostics.cgsa = (eng as any).cachedCgsa;
        if ((eng as any).cachedMaestri) results.diagnostics.maestriNonlinear = (eng as any).cachedMaestri;

        applyResults({
          ...results,
          syntropy,
          hvmb,
          heartDna,
          mlConfidence: mlResult.confidence,
          zeroPoint: zp,
          carrier: cw,
          oracle: oracleResult,
          hysteresis: [...eng.hysteresis]
        });
      } catch (err) {
        console.error('[BioEngine] Fallback Error', err);
        setStatus('ERROR');
      }
    }
  }, [hrmData.timestamp, hrmData.bpm, hrmData.rrIntervals, userAge, tuningSystem, voiceMetrics, mode, applyResults, poweredModules, buildTelemetryMeta]);

  const resetEngine = useCallback(() => {
    setMetrics(INITIAL_DIAGNOSTICS);
    setMlConfidence(0);
    clearBuffers();
    if (mode === 'WORKER' && workerRef.current) {
      workerRef.current.postMessage({ type: 'RESET_ENGINES' });
    } else {
      fallbackEngines.current.ml = new VibeCodeEngine();
      fallbackEngines.current.hemo = new HemodynamicAnalyzer();
      fallbackEngines.current.carrier = new CarrierWaveAnalyzer();
      fallbackEngines.current.twa = new TwaAnalyzer();
      fallbackEngines.current.kinematic = new KinematicAnalyzer();
      fallbackEngines.current.zeroPoint = new ZeroPointAnalyzer();
      fallbackEngines.current.oracle.reset();
      fallbackEngines.current.tvAr.reset();
      fallbackEngines.current.cimva.reset();
      fallbackEngines.current.hysteresis = [];
      fallbackEngines.current.lastHeavySolveAt = 0;
      fallbackEngines.current.cachedMbdCpl = undefined;
      fallbackEngines.current.cachedAdvComplexity = undefined;
      fallbackEngines.current.cachedTakensInfo = undefined;
      resetResilienceMSE();
      setStatus('IDLE');
    }
  }, [clearBuffers, mode]);

  const captureCimvaBaseline = useCallback(() => {
    const csd = metrics.cimvaCsd;
    const latest = csd?.history?.[csd.history.length - 1];
    const snap: CimvaPersonalBaseline = {
      rmssd: Math.max(5, latest?.rmssd ?? metrics.rmssd ?? 35),
      lag1Ac: latest?.lag1Ac ?? csd?.lag1Autocorr ?? 0.5,
      variance: Math.max(10, latest?.variance ?? Math.pow(Math.max(5, metrics.sdnn || 30), 2)),
      skewness: latest?.skewness ?? 0,
      capturedAt: Date.now()
    };
    saveCimvaBaseline(snap);
    setCimvaBaseline(snap);
  }, [metrics]);

  const clearCimvaBaseline = useCallback(() => {
    saveCimvaBaseline(null);
    setCimvaBaseline(null);
  }, []);

  const processOpticalSample = useCallback(
    (val: number, time: number, redness: number) => {
      pushPpgSample(val, time);
      if (mode === 'WORKER' && workerRef.current) {
        workerRef.current.postMessage({ type: 'PROCESS_PPG', payload: { val, time, redness } });
      } else {
        fallbackEngines.current.hemo.processPPG(val, time, redness);
      }
    },
    [mode]
  );

  const processEcgBatch = useCallback(
    (samples: { v: number; t: number }[]) => {
      if (samples.length === 0) return;
      if (mode === 'WORKER' && workerRef.current) {
        workerRef.current.postMessage({ type: 'PROCESS_ECG', payload: samples });
      } else {
        for (let i = 0; i < samples.length; i++) {
          fallbackEngines.current.carrier.processSample(samples[i].v, samples[i].t);
          fallbackEngines.current.twa.processSample(samples[i].v, samples[i].t);
          fallbackEngines.current.zeroPoint.processSample(samples[i].v, samples[i].t);
        }
      }
    },
    [mode]
  );

  const notifyBeat = useCallback(
    (time: number, ecgVal: number = 1.0) => {
      pushRPeak(time);
      if (mode === 'WORKER' && workerRef.current) {
        workerRef.current.postMessage({ type: 'ON_BEAT', payload: { time, ecgVal } });
      } else {
        fallbackEngines.current.carrier.onBeat(time);
        fallbackEngines.current.zeroPoint.onBeat(time);
        fallbackEngines.current.hemo.registerRPeak(time, ecgVal);
        fallbackEngines.current.kinematic.notifyRPeak(time);
      }
    },
    [mode]
  );

  const calibrateBP = useCallback(
    // sys <= 0 clears the cuff anchor; anchorPtt pins the reference PTT (e.g. restored from storage)
    (sys: number, dia: number, anchorPtt?: number) => {
      if (mode === 'WORKER' && workerRef.current) {
        workerRef.current.postMessage({ type: 'SET_BP_CALIBRATION', payload: { sys, dia, anchorPtt } });
      } else if (sys <= 0) {
        fallbackEngines.current.hemo.clearCalibration();
      } else {
        fallbackEngines.current.hemo.setCalibration(sys, dia, anchorPtt);
      }
    },
    [mode]
  );

  const engines = useRef<any>(fallbackEngines.current);

  return {
    metrics,
    chakras,
    spectrum,
    cepstrumMetrics,
    mayerMetrics,
    recursionMetrics,
    vagalMetrics,
    vagalVisuals,
    readinessMetrics,
    spectralMetrics,
    alphaMetrics,
    baevskyMetrics,
    somaticMetrics,
    carrierWaveMetrics,
    zeroPointMetrics,
    lorenzMetrics,
    harmonicMetrics,
    hemoMetrics,
    syntropyMetrics,
    hvmbMetrics,
    heartDnaMetrics,
    bentovMetrics,
    signalHistory,
    waveform,
    mlConfidence,
    livingStoneMesh,
    oracleMetrics,
    hysteresisHistory,
    rrBufferRef,
    rawEcgBufferRef,
    ecgBufferRef,
    accBufferRef,
    engines,
    status,
    resetEngine,
    processOpticalSample,
    processEcgBatch,
    notifyBeat,
    calibrateBP,
    cimvaBaseline,
    captureCimvaBaseline,
    clearCimvaBaseline
  };
};
