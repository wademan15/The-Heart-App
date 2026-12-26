import { useState, useRef, useEffect, useCallback } from 'react';
import { INITIAL_DIAGNOSTICS } from '../services/initialState';
import { pushPpgSample, pushRPeak, clearPpgBus } from '../services/ppgBus';
import {
  analyzeBentovStandingWave,
  BentovAnalysisResult,
  EMPTY_BENTOV_ANALYSIS,
  resetBentovCache
} from '../services/bentovDsp';
import { PolarPmdStats } from '../services/polarPmd';
import {
  CimvaPersonalBaseline,
  loadCimvaBaseline,
  saveCimvaBaseline
} from '../services/criticalityCimva';
import { loadContextTags } from '../services/chronobiologyStore';
import {
  attachEcgOnBeat,
  createBeatPipelineState,
  hasLiveEcgClock,
  resetBeatPipelineState,
  runBeatPipeline
} from '../services/beatPipeline';
import { resolveEngineCapabilities } from '../services/engineCapabilities';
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
  SensorSource
} from '../types';

const EMPTY_WAVEFORM: { i: number; v: number }[] = [];
const EMPTY_VAGAL_VISUALS: VagalVisuals = { rsaWave: [], poincare: [], avgRr: 0 };

interface BioEngineProps {
  hrmData: HRMData;
  userAge: number;
  tuningSystem: TuningSystem;
  isSimulating: boolean;
  simPreset?: SimPreset;
  pmdStats?: PolarPmdStats | null;
  isConnected?: boolean;
  isReplaying?: boolean;
  voiceMetrics: VoiceMetrics;
  poweredModules?: Record<string, boolean>;
  activeVisualTabs?: string[];
}

export const useBioEngine = ({
  hrmData,
  userAge,
  tuningSystem,
  isSimulating,
  simPreset = 'RESONANCE_FLOW',
  pmdStats = null,
  isConnected = false,
  isReplaying = false,
  voiceMetrics,
  poweredModules = {},
  activeVisualTabs = []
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
  const [vagalVisuals, setVagalVisuals] = useState<VagalVisuals>(EMPTY_VAGAL_VISUALS);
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
  const [hysteresisHistory, setHysteresisHistory] = useState<{ hr: number; hrv: number }[]>([]);

  const [signalHistory, setSignalHistory] = useState<number[]>([]);
  const [waveform, setWaveform] = useState<{ i: number; v: number }[]>(EMPTY_WAVEFORM);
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
  const ecgBufferRef = useRef<{ i: number; v: number; hwT?: number }[]>([]);
  const accBufferRef = useRef<{ t: number; x: number; y: number; z: number }[]>([]);
  const lastAccTimestampRef = useRef<number>(0);
  const lastBentovAccTimestampRef = useRef<number>(0);
  const isBentovBusyRef = useRef<boolean>(false);
  const lastRmssdRef = useRef<number>(0);
  const lastPmdRPeakMsRef = useRef<number>(0);
  const [latestRPeak, setLatestRPeak] = useState<{ time: number; seq: number } | null>(null);

  const isSimulatingRef = useRef(isSimulating);
  isSimulatingRef.current = isSimulating;
  const simPresetRef = useRef(simPreset);
  simPresetRef.current = simPreset;
  const pmdStatsRef = useRef(pmdStats);
  pmdStatsRef.current = pmdStats;
  const isConnectedRef = useRef(isConnected);
  isConnectedRef.current = isConnected;
  const isReplayingRef = useRef(isReplaying);
  isReplayingRef.current = isReplaying;
  const userAgeRef = useRef(userAge);
  userAgeRef.current = userAge;
  const tuningSystemRef = useRef(tuningSystem);
  tuningSystemRef.current = tuningSystem;
  const voiceMetricsRef = useRef(voiceMetrics);
  voiceMetricsRef.current = voiceMetrics;
  const poweredModulesRef = useRef(poweredModules);
  poweredModulesRef.current = poweredModules;
  const activeVisualTabsRef = useRef(activeVisualTabs);
  activeVisualTabsRef.current = activeVisualTabs;
  const cachedContextTagsRef = useRef(loadContextTags());
  const cachedContextTagsAtRef = useRef(0);

  const workerRef = useRef<Worker | null>(null);
  const isWorkerBusyRef = useRef<boolean>(false);
  const pendingPayloadRef = useRef<any | null>(null);
  const engineEpochRef = useRef<number>(0);
  const lastEmittedRPeakMsRef = useRef<number>(0);

  // Unified main-thread fallback pipeline state (identical logic to bio.worker.ts)
  const fallbackStateRef = useRef(createBeatPipelineState());

  const emitRPeak = useCallback((rPeakMs: number) => {
    lastPmdRPeakMsRef.current = rPeakMs;
    if (lastEmittedRPeakMsRef.current > 0 && Math.abs(rPeakMs - lastEmittedRPeakMsRef.current) < 220) {
      return;
    }
    lastEmittedRPeakMsRef.current = rPeakMs;
    // A 2x replay runs ahead of the wall clock, and the screen counts a beat's age from it
    setLatestRPeak(prev => ({ time: Math.min(rPeakMs, Date.now()), seq: (prev?.seq ?? 0) + 1 }));
    pushRPeak(rPeakMs);
  }, []);

  const handleFallbackRPeak = useCallback((rPeakMs: number) => {
    emitRPeak(rPeakMs);
  }, [emitRPeak]);

  useEffect(() => {
    attachEcgOnBeat(fallbackStateRef.current, handleFallbackRPeak);
  }, [handleFallbackRPeak]);

  const buildTelemetryMeta = useCallback(() => {
    const pmd = pmdStatsRef.current;
    if (isReplayingRef.current) {
      if (pmd && (pmd.ecgActive || pmd.accActive)) {
        return {
          source: 'POLAR_H10_PMD' as SensorSource,
          deviceName: `${pmd.deviceName || 'Polar H10'} (Replay)`,
          ecgSource: `${pmd.deviceName || 'Polar H10'} (Replay)`,
          ecgProtocol: 'REPLAY · BLE PMD 130Hz ECG + 200Hz ACC',
          ecgSampleRate: pmd.ecgSampleRate || (pmd.ecgActive ? 130 : 0),
          accSampleRate: pmd.accSampleRate || (pmd.accActive ? 200 : 0),
          packetsPerSec: pmd.packetsPerSec || 4,
          batteryLevel: pmd.batteryLevel ?? 100,
          hasBattery: pmd.batteryLevel !== null && pmd.batteryLevel !== undefined
        };
      }
      return {
        source: 'BLE_HRM' as SensorSource,
        deviceName: `${pmd?.deviceName || 'BLE Heart Rate Monitor'} (Replay)`,
        ecgSource: `${pmd?.deviceName || 'BLE HRM'} (Replay)`,
        ecgProtocol: 'REPLAY · BLE Standard HRM (RR Only)',
        ecgSampleRate: 0,
        accSampleRate: 0,
        packetsPerSec: 1,
        batteryLevel: pmd?.batteryLevel ?? 100,
        hasBattery: false
      };
    }
    if (isSimulatingRef.current) {
      const label = simPresetRef.current.replace(/_/g, ' ');
      return {
        source: 'SIMULATOR' as SensorSource,
        deviceName: `McSharry-Clifford (${label})`,
        ecgSource: `McSharry-Clifford ODE`,
        ecgProtocol: `SIM · 130Hz ODE · ${label}`,
        ecgSampleRate: 130,
        accSampleRate: 200,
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
    const nextVisuals: VagalVisuals | undefined = r.vagalVisuals;
    if (!nextVisuals || (nextVisuals.rsaWave.length === 0 && nextVisuals.poincare.length === 0)) {
      setVagalVisuals((prev) => (prev.rsaWave.length === 0 && prev.poincare.length === 0 ? prev : EMPTY_VAGAL_VISUALS));
    } else {
      setVagalVisuals(nextVisuals);
    }
    setReadinessMetrics(r.readiness);
    setSpectralMetrics(r.spectral);
    setAlphaMetrics(r.alpha);
    setBaevskyMetrics(r.baevsky);
    setLorenzMetrics(r.lorenz);
    setHarmonicMetrics(r.harmonics);
    const nextSig: number[] = Array.isArray(r.signal) ? r.signal : [];
    setSignalHistory((prev) => (nextSig.length === 0 && prev.length === 0 ? prev : nextSig));
    if (nextSig.length === 0) {
      setWaveform((prev) => (prev.length === 0 ? prev : EMPTY_WAVEFORM));
    } else {
      setWaveform(nextSig.map((v: number, i: number) => ({ i, v: Math.round(v * 100) / 100 })));
    }
    setMlConfidence(r.mlConfidence);
    setZeroPointMetrics(r.zeroPoint);
    setCarrierWaveMetrics(r.carrier);
    const somaticReady = r.diagnostics.readinessContract
      ? r.diagnostics.readinessContract.somaticReady
      : r.diagnostics.somaticState !== 'CALIBRATING';
    setSomaticMetrics({
      status: somaticReady ? 'ACTIVE' : 'BUFFERING',
      progress: somaticReady ? 100 : Math.round((r.diagnostics.readinessContract?.warmupProgress01 ?? 0) * 100),
      currentNoise: 0,
      noiseRatio: 0,
      score: r.diagnostics.somaticScore,
      state: r.diagnostics.somaticState as any,
      message: !somaticReady
        ? 'Awaiting motion sensor...'
        : r.diagnostics.somaticState === 'TUNED'
          ? 'Low Tension'
          : 'Movement Detected',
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
        const { type, payload, epoch } = e.data;
        if (type === 'RESULTS_READY' || type === 'BEAT_FAILED') {
          if (typeof epoch === 'number' && epoch !== engineEpochRef.current) {
            return;
          }
          isWorkerBusyRef.current = false;
          if (type === 'RESULTS_READY') applyResults(payload);
          if (pendingPayloadRef.current && workerRef.current) {
            const next = pendingPayloadRef.current;
            pendingPayloadRef.current = null;
            isWorkerBusyRef.current = true;
            workerRef.current.postMessage({
              type: 'PROCESS_BEAT',
              payload: next,
              epoch: engineEpochRef.current
            });
          }
        } else if (type === 'BENTOV_READY') {
          if (typeof epoch === 'number' && epoch !== engineEpochRef.current) {
            return;
          }
          isBentovBusyRef.current = false;
          setBentovMetrics(payload);
        } else if (type === 'R_PEAK_DETECTED') {
          if (typeof epoch === 'number' && epoch !== engineEpochRef.current) {
            return;
          }
          if (payload && typeof payload.time === 'number') {
            emitRPeak(payload.time);
          }
        } else if (type === 'RESET_COMPLETE') {
          if (typeof epoch === 'number' && epoch !== engineEpochRef.current) {
            return;
          }
          if (!isWorkerBusyRef.current && !pendingPayloadRef.current) {
            setStatus('IDLE');
          }
        }
      };

      worker.onerror = e => {
        console.warn('[BioEngine] Worker Error. Switching to Main Thread.', e);
        isWorkerBusyRef.current = false;
        isBentovBusyRef.current = false;
        pendingPayloadRef.current = null;
        worker.terminate();
        workerRef.current = null;
        // Replay active buffers onto fallback state so failover preserves accumulated ACC/ECG context
        lastAccTimestampRef.current = 0;
        const st = fallbackStateRef.current;
        if (ecgBufferRef.current.length > 0 && st.ecgIngestRing.length === 0) {
          for (let i = 0; i < ecgBufferRef.current.length; i++) {
            const s = ecgBufferRef.current[i];
            st.carrier.processSample(s.v, s.i);
            st.twa.processSample(s.v, s.i);
            st.zeroPoint.processSample(s.v, s.i);
            st.ecgIngestRing.push({ i: s.i, v: s.v, hwT: s.hwT });
          }
          st.ecgProc.ingest(st.ecgIngestRing);
        }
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
  }, [applyResults, emitRPeak]);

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
    setHysteresisHistory([]);
  }, []);

  // --- 4B. SHARED OFF-MAIN-THREAD BENTOV ACC DSP LOOP (180 ms) ---
  const bentovConsumersActive = resolveEngineCapabilities(poweredModules).bentovAcc;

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
          payload: { accDelta: delta, windowSec: 4.0 },
          epoch: engineEpochRef.current
        });
      } else {
        const res = analyzeBentovStandingWave(allAcc, 4.0);
        setBentovMetrics(res);
      }
    }, 180);
    return () => window.clearInterval(timer);
  }, [bentovConsumersActive, mode]);

  // --- 5. TRIGGER LOOP (Strictly per heartbeat) ---
  useEffect(() => {
    if (!hrmData.rrIntervals.length) return;

    const allAcc = accBufferRef.current;
    const newAcc: { t: number; x: number; y: number; z: number }[] = [];
    if (allAcc.length > 0 && allAcc[allAcc.length - 1].t < lastAccTimestampRef.current - 1000) {
      lastAccTimestampRef.current = -Infinity;
    }
    const lastTs = lastAccTimestampRef.current;
    for (let i = 0; i < allAcc.length; i++) {
      if (allAcc[i].t > lastTs) newAcc.push(allAcc[i]);
    }
    if (newAcc.length > 0) {
      lastAccTimestampRef.current = newAcc[newAcc.length - 1].t;
    }

    const payload = {
      rrBuffer: hrmData.rrIntervals,
      bpm: hrmData.bpm,
      userAge: userAgeRef.current,
      tuningSystem: tuningSystemRef.current,
      rawEcgBuffer: rawEcgBufferRef.current.slice(-1300),
      voiceMetrics: voiceMetricsRef.current,
      accSnapshot: newAcc,
      lastRmssd: lastRmssdRef.current,
      poweredModules: poweredModulesRef.current,
      slimVisualArrays: true,
      activeVisualTabs: activeVisualTabsRef.current,
      telemetryMeta: buildTelemetryMeta(),
      cimvaBaseline: cimvaBaselineRef.current,
      contextTags: (() => {
        const now = performance.now();
        if (now - cachedContextTagsAtRef.current >= 3000) {
          cachedContextTagsRef.current = loadContextTags();
          cachedContextTagsAtRef.current = now;
        }
        return cachedContextTagsRef.current;
      })()
    };

    if (mode === 'WORKER' && workerRef.current) {
      if (isWorkerBusyRef.current) {
        if (pendingPayloadRef.current && pendingPayloadRef.current.accSnapshot.length > 0) {
          payload.accSnapshot = [...pendingPayloadRef.current.accSnapshot, ...payload.accSnapshot];
        }
        pendingPayloadRef.current = payload;
      } else {
        isWorkerBusyRef.current = true;
        workerRef.current.postMessage({
          type: 'PROCESS_BEAT',
          payload,
          epoch: engineEpochRef.current
        });
      }
    } else {
      try {
        const output = runBeatPipeline(fallbackStateRef.current, payload);
        applyResults(output);
      } catch (err) {
        console.error('[BioEngine] Fallback Error', err);
        setStatus('ERROR');
      }
    }
  }, [hrmData.timestamp, hrmData.bpm, hrmData.rrIntervals, mode, applyResults, buildTelemetryMeta]);

  const resetEngine = useCallback(() => {
    engineEpochRef.current += 1;
    pendingPayloadRef.current = null;
    isWorkerBusyRef.current = false;
    isBentovBusyRef.current = false;
    lastEmittedRPeakMsRef.current = 0;
    setMetrics(INITIAL_DIAGNOSTICS);
    setChakras([]);
    setSpectrum([]);
    setCepstrumMetrics({
      gamitude: 0,
      dominantQuefrency: 0,
      state: 'Initializing',
      description: 'Waiting...',
      graphData: []
    });
    setMayerMetrics({ power: 0, peakFreq: 0, resonanceScore: 0 });
    setRecursionMetrics({
      fundamentalFreq: 0,
      fractalTargets: [],
      recursionScore: 0,
      isCoherent: false,
      internal: { phiRatio: 0, depth: 0 }
    });
    setVagalMetrics({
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
      physioAge: userAgeRef.current,
      chronologicalAge: userAgeRef.current,
      state: 'Calibrating...'
    });
    setVagalVisuals({ rsaWave: [], poincare: [], avgRr: 0 });
    setReadinessMetrics({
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
    setSpectralMetrics({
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
    setAlphaMetrics({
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
    setBaevskyMetrics({ si: 0, amo: 0, mo: 0, mxdm: 0, zone: 'READY' });
    setSomaticMetrics({
      status: 'BUFFERING',
      progress: 0,
      currentNoise: 0,
      noiseRatio: 0,
      score: 0,
      state: 'CALIBRATING',
      message: 'Waiting...',
      internal: { jerk: 0, tension: 0, kinetic: 0, sway: 0, resp: 0, impulse: 0 }
    });
    setCarrierWaveMetrics({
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
    setZeroPointMetrics({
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
    setLorenzMetrics({ points: [], dimensionScore: 0, coreDensity: 0, state: 'CALIBRATING' });
    setHarmonicMetrics({
      currentInterval: null,
      history: [],
      consonanceScore: 0,
      rootNote: 'C',
      tuningSystem: tuningSystemRef.current as TuningSystem
    });
    setOracleMetrics({ nextBeatMs: 800, confidence: 0 });
    setSyntropyMetrics(INITIAL_DIAGNOSTICS.syntropy!);
    setHvmbMetrics(INITIAL_DIAGNOSTICS.hvmb!);
    setHeartDnaMetrics(INITIAL_DIAGNOSTICS.heartDna!);
    setHemoMetrics(INITIAL_DIAGNOSTICS.hemo!);
    setMlConfidence(0);
    lastRmssdRef.current = 0;
    lastPmdRPeakMsRef.current = 0;
    setLatestRPeak(null);
    clearBuffers();
    resetBentovCache();
    resetBeatPipelineState(fallbackStateRef.current, handleFallbackRPeak);
    if (mode === 'WORKER' && workerRef.current) {
      workerRef.current.postMessage({ type: 'RESET_ENGINES', epoch: engineEpochRef.current });
    } else {
      setStatus('IDLE');
    }
  }, [clearBuffers, handleFallbackRPeak, mode]);

  const captureCimvaBaseline = useCallback(() => {
    if (isSimulatingRef.current || isReplayingRef.current) return;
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
        fallbackStateRef.current.hemo.processPPG(val, time, redness);
      }
    },
    [mode]
  );

  const setOpticalState = useCallback(
    (thermalState: HemodynamicMetrics['thermalState'], cameraState?: HemodynamicMetrics['cameraState']) => {
      fallbackStateRef.current.hemo.setThermalState(thermalState, cameraState);
      if (mode === 'WORKER' && workerRef.current) {
        workerRef.current.postMessage({ type: 'SET_OPTICAL_STATE', payload: { thermalState, cameraState } });
      }
    },
    [mode]
  );

  const processAccBatch = useCallback(
    (samples: { t: number; x: number; y: number; z: number }[]) => {
      if (!samples || samples.length === 0) return;
      const latestT = samples[samples.length - 1].t;
      if (Number.isFinite(latestT)) {
        if (latestT < lastAccTimestampRef.current - 1000) {
          lastAccTimestampRef.current = latestT;
        } else {
          lastAccTimestampRef.current = Math.max(lastAccTimestampRef.current, latestT);
        }
      }
      if (mode === 'WORKER' && workerRef.current) {
        workerRef.current.postMessage({ type: 'PROCESS_ACC', payload: samples });
      } else {
        for (let i = 0; i < samples.length; i++) {
          const s = samples[i];
          fallbackStateRef.current.kinematic.pushSample(s.t, s.x, s.y, s.z);
        }
      }
    },
    [mode]
  );

  const processEcgBatch = useCallback(
    (samples: { v: number; t: number; hwT?: number }[]) => {
      if (samples.length === 0) return;
      if (mode === 'WORKER' && workerRef.current) {
        workerRef.current.postMessage({ type: 'PROCESS_ECG', payload: samples });
      } else {
        const st = fallbackStateRef.current;
        st.lastEcgSampleWallMs = Date.now();
        for (let i = 0; i < samples.length; i++) {
          st.carrier.processSample(samples[i].v, samples[i].t);
          st.twa.processSample(samples[i].v, samples[i].t);
          st.zeroPoint.processSample(samples[i].v, samples[i].t);
          st.ecgIngestRing.push({ i: samples[i].t, v: samples[i].v, hwT: samples[i].hwT });
        }
        if (st.ecgIngestRing.length > 1300) {
          st.ecgIngestRing.splice(0, st.ecgIngestRing.length - 1000);
        }
        st.ecgProc.ingest(st.ecgIngestRing);
      }
    },
    [mode]
  );

  const notifyBeat = useCallback(
    (time: number, ecgVal: number = 1.0, source: 'BLE_HRS' | 'PMD_ECG' | 'SIM_ECG' = 'BLE_HRS') => {
      if (source !== 'BLE_HRS') {
        emitRPeak(time);
      }
      if (mode === 'WORKER' && workerRef.current) {
        workerRef.current.postMessage({ type: 'ON_BEAT', payload: { time, ecgVal, source } });
      } else {
        const st = fallbackStateRef.current;
        const ecgActive = hasLiveEcgClock(st);
        if (source !== 'BLE_HRS') {
          st.lastPmdRPeakMs = time;
          if (!ecgActive) {
            st.carrier.onBeat(time);
            st.zeroPoint.onBeat(time);
            st.hemo.registerRPeak(time, ecgVal);
            st.kinematic.notifyRPeak(time);
          }
        }
      }
    },
    [emitRPeak, mode]
  );

  const calibrateBP = useCallback(
    (sys: number, dia: number, anchorPat?: number) => {
      if (sys <= 0) {
        fallbackStateRef.current.hemo.clearCalibration();
      } else {
        fallbackStateRef.current.hemo.setCalibration(sys, dia, anchorPat);
      }
      if (mode === 'WORKER' && workerRef.current) {
        workerRef.current.postMessage({ type: 'SET_BP_CALIBRATION', payload: { sys, dia, anchorPat } });
      }
    },
    [mode]
  );

  const engines = useRef<any>(fallbackStateRef.current);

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
    setOpticalState,
    processAccBatch,
    processEcgBatch,
    notifyBeat,
    lastPmdRPeakMsRef,
    latestRPeak,
    calibrateBP,
    cimvaBaseline,
    captureCimvaBaseline,
    clearCimvaBaseline
  };
};
