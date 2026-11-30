/* eslint-disable no-restricted-globals */
import {
  analyzeHRV,
  CarrierWaveAnalyzer,
  HemodynamicAnalyzer,
  KinematicAnalyzer,
  ZeroPointAnalyzer
} from './signalProcessing';
import { VibeCodeEngine } from './machineLearning';
import { computeResilienceMSE, resetResilienceMSE } from './complexity';
import { createPermutationTable, noise3D } from './noise';
import { MicroLSTM } from './oracle';
import {
  computeSyntropyMetrics,
  computeHvmbMetrics,
  computeHeartDnaMetrics
} from './frontierMetrics';
import {
  analyzeBentovStandingWave,
  AccSamplePoint,
  EMPTY_BENTOV_ANALYSIS
} from './bentovDsp';

import { TwaAnalyzer } from './twaAnalyzer';
import { computeMbdCplFromRr, RecursiveTvArTracker } from './nonStationaryDsp';
import { computeBerntsonAutonomic } from './bivariateAutonomic';
import { computeTakensInfoFlow } from './takensAnalytics';
import {
  CimvaCsdEngine,
  CimvaPersonalBaseline,
  computeAdvancedComplexity
} from './criticalityCimva';
import { analyzePoincare } from './poincareAnalysis';
import { buildSanitizerReport } from './beatReconstruction';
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
} from './advancedNeurocardiologyDsp';
import type {
  AdvancedComplexityMetrics,
  CgsaMetrics,
  IciPrecisionMetrics,
  MaestriNonlinearMetrics,
  MbdCplMetrics,
  TakensInfoFlowMetrics
} from '../types';

const ctx: Worker = self as any;
let bentovAccRing: AccSamplePoint[] = [];

const engines = {
  ml: new VibeCodeEngine(),
  hemo: new HemodynamicAnalyzer(),
  carrier: new CarrierWaveAnalyzer(),
  twa: new TwaAnalyzer(),
  kinematic: new KinematicAnalyzer(),
  zeroPoint: new ZeroPointAnalyzer(),
  oracle: new MicroLSTM(),
  tvAr: new RecursiveTvArTracker(8, 0.96),
  cimva: new CimvaCsdEngine(),
  hysteresis: [] as { hr: number; hrv: number }[]
};

// Throttled caches for quadratic/multiscale solvers (~2.5-3.0 s)
let lastHeavySolveAt = 0;
let cachedMbdCpl: MbdCplMetrics | undefined;
let cachedAdvComplexity: AdvancedComplexityMetrics | undefined;
let cachedTakensInfo: TakensInfoFlowMetrics | undefined;
let cachedIciPrecision: IciPrecisionMetrics | undefined;
let cachedCgsa: CgsaMetrics | undefined;
let cachedMaestri: MaestriNonlinearMetrics | undefined;

// --- LIVING STONE STATE ---
const PERM_TABLE = createPermutationTable(1337);
const VERTEX_COUNT = 1500;
let baseSphere: Float32Array | null = null;

const generateBaseSphere = () => {
  const points = new Float32Array(VERTEX_COUNT * 3);
  const phi = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < VERTEX_COUNT; i++) {
    const y = 1 - (i / (VERTEX_COUNT - 1)) * 2;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = phi * i;
    points[i * 3] = Math.cos(theta) * radius;
    points[i * 3 + 1] = y;
    points[i * 3 + 2] = Math.sin(theta) * radius;
  }
  return points;
};

const generateLivingStone = (stress: number, time: number) => {
  if (!baseSphere) baseSphere = generateBaseSphere();
  const currentMesh = new Float32Array(baseSphere.length);
  const normalizedStress = Math.min(1, Math.max(0, stress / 100));
  const frequency = 0.8 + normalizedStress * 4.0;
  const amplitude = 0.3 - normalizedStress * 0.15;
  const speed = time * (0.001 + normalizedStress * 0.005);

  for (let i = 0; i < VERTEX_COUNT; i++) {
    const ix = i * 3;
    const bx = baseSphere[ix];
    const by = baseSphere[ix + 1];
    const bz = baseSphere[ix + 2];
    const displacement =
      noise3D(bx * frequency + speed, by * frequency + speed, bz * frequency, PERM_TABLE) *
      amplitude;
    const factor = 1.0 + displacement;
    currentMesh[ix] = bx * factor;
    currentMesh[ix + 1] = by * factor;
    currentMesh[ix + 2] = bz * factor;
  }
  return currentMesh;
};

self.onmessage = (e: MessageEvent) => {
  const { type, payload } = e.data;

  // --- A. MAIN PHYSICS LOOP ---
  if (type === 'PROCESS_BEAT') {
    try {
      const {
        rrBuffer,
        bpm,
        userAge,
        tuningSystem,
        rawEcgBuffer,
        voiceMetrics,
        accSnapshot,
        lastRmssd,
        poweredModules = {},
        telemetryMeta = null,
        cimvaBaseline = null,
        contextTags = null
      } = payload as {
        rrBuffer: number[];
        bpm: number;
        userAge: number;
        tuningSystem: any;
        rawEcgBuffer: number[];
        voiceMetrics: any;
        accSnapshot: any[];
        lastRmssd: number;
        poweredModules?: Record<string, boolean>;
        telemetryMeta?: any;
        cimvaBaseline?: CimvaPersonalBaseline | null;
        contextTags?: {
          lastExercise?: { timestampMs: number; label: string } | null;
          speechActive?: boolean;
        } | null;
      };

      const isPowered = (id: string) => poweredModules[id] !== false;

      // Feed only incremental new accelerometer samples
      if (accSnapshot && accSnapshot.length > 0) {
        for (let i = 0; i < accSnapshot.length; i++) {
          const s = accSnapshot[i];
          engines.kinematic.pushSample(s.t, s.x, s.y, s.z);
        }
      }

      const results = analyzeHRV(
        rrBuffer,
        bpm,
        userAge,
        tuningSystem,
        engines.kinematic,
        rawEcgBuffer,
        0,
        engines.carrier.rWaveAmps,
        engines.hemo,
        engines.hysteresis,
        voiceMetrics,
        poweredModules
      );

      // Carrier Wave & QT Injection
      const cw = engines.carrier.getMetrics();
      if (
        results.diagnostics &&
        (isPowered('carrier') ||
          isPowered('timer') ||
          isPowered('hvmb_heart') ||
          isPowered('alternans') ||
          isPowered('diagnostics'))
      ) {
        results.diagnostics.qtc = cw.qtc;
        results.diagnostics.qrsDuration = cw.qrsDuration;
        results.diagnostics.qtState =
          cw.qtc > 450 ? 'PROLONGED' : cw.qtc > 0 && cw.qtc < 350 ? 'SHORT' : 'NORMAL';
        results.diagnostics.carrierAmp = cw.amplitude_mv;
        results.diagnostics.carrierJitter = cw.jitter_percent;
        results.diagnostics.carrierIntegrity = cw.integrity_score;
        results.diagnostics.carrierState = cw.state;
        engines.twa.setFixedRate(telemetryMeta?.source === 'SIMULATOR' ? 50 : 0);
        results.diagnostics.twa = engines.twa.getMetrics();
      }

      // Machine Learning BP Inference (uses true PTT history, not raw PPG pixels)
      let mlResult = { systolic: 0, diastolic: 0, confidence: 0 };
      if (isPowered('vascular') && results.diagnostics.hemo) {
        const h = results.diagnostics.hemo;
        const pttHistory = engines.hemo.getPttHistory();
        mlResult = engines.ml.infer(pttHistory, bpm, h.stiffnessIndex, h.ppgSignalQuality);
        if (mlResult.systolic > 0 && h.calibrationStatus === 'UNCALIBRATED') {
          results.diagnostics.hemo.estSys = mlResult.systolic;
          results.diagnostics.hemo.estDia = mlResult.diastolic;
        }
      }

      // Zero Point
      let zp = null;
      if (isPowered('zeropoint') || isPowered('diagnostics')) {
        zp = engines.zeroPoint.getMetrics(results.diagnostics.accTotalPower);
        results.diagnostics.zpScore = zp.zero_score;
        results.diagnostics.zpRefraction = zp.refraction_index;
        results.diagnostics.zpState = zp.state;
        results.diagnostics.zpPhase = zp.phase;
        results.diagnostics.noise_level_mv = zp.noise_level_mv;
      }

      // Hysteresis History Update
      if (isPowered('hysteresis') || isPowered('diagnostics')) {
        engines.hysteresis.push({ hr: bpm, hrv: results.diagnostics.rmssd });
        if (engines.hysteresis.length > 100) engines.hysteresis.shift();
      }

      // Refined Composite MSE on artifact-cleaned RR with shuffled-surrogate test (throttled to 5 s)
      if ((isPowered('resilience') || isPowered('diagnostics')) && rrBuffer.length >= 60) {
        const mseResults = computeResilienceMSE(rrBuffer);
        if (results.diagnostics) {
          results.diagnostics.mse = mseResults;
          results.diagnostics.multiscaleEntropy = mseResults.complexityIndex;
        }
      }

      // Living Stone Mesh
      let meshBuffer: Float32Array | null = null;
      if (isPowered('stone')) {
        const currentRmssd = results.diagnostics?.rmssd || lastRmssd || 50;
        const stress = Math.max(0, 100 - currentRmssd);
        meshBuffer = generateLivingStone(stress, Date.now());
      }

      // Oracle (MicroLSTM next-beat prediction in seconds -> ms)
      let oracleResult = { nextBeatMs: 800, confidence: 0 };
      if ((isPowered('oracle') || isPowered('prestimulus_lab')) && rrBuffer.length >= 2) {
        const lastRR = rrBuffer[rrBuffer.length - 1];
        const prevRR = rrBuffer[rrBuffer.length - 2];
        const inputDeltaSec = (lastRR - prevRR) / 1000;
        const predictedDeltaSec = engines.oracle.predict(inputDeltaSec);
        const predictedNextRR = lastRR + predictedDeltaSec * 1000;
        oracleResult = {
          nextBeatMs: Math.max(300, Math.min(2000, predictedNextRR)),
          confidence: engines.oracle.getConfidence()
        };
      }

      // Frontier Biophysics Models (Dual-Lens: Classical DSP + Oschman 2015)
      const syntropy = computeSyntropyMetrics(
        rrBuffer,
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
          bpm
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

      // --- PILLARS 1-4 UPGRADE PIPELINE ---
      // Pillar 4: Kamath Type A/B Beat Reconstruction, Pre-Sanitized PVC HRT Tap & PRV Guardrail
      const ecgFs = telemetryMeta?.ecgSampleRate ?? results.diagnostics.ecgSampleRate ?? 0;
      const sanitized = buildSanitizerReport(rrBuffer, {
        ecgSampleRateHz: ecgFs,
        ecgRmssdMs: results.diagnostics.rmssd,
        ppgPttBeatsMs: engines.hemo.getPttHistory(),
        bpm,
        stressIndex: results.diagnostics.stressIndex
      });
      const cleanNn = sanitized.nnIntervals.length >= 16 ? sanitized.nnIntervals : rrBuffer;
      results.diagnostics.sanitizerReport = sanitized.report;
      if (sanitized.report.hrtValid) {
        results.diagnostics.turbulenceOnset = sanitized.report.turbulenceOnset;
        results.diagnostics.turbulenceSlope = sanitized.report.turbulenceSlope;
      }

      // Pillar 1: Recursive TV-AR complex z-plane pole tracking (fast per-beat update)
      if (
        isPowered('spectral') ||
        isPowered('mayer') ||
        isPowered('diagnostics') ||
        isPowered('breath_studio')
      ) {
        results.diagnostics.tvArPoles = engines.tvAr.analyzeRr(cleanNn);
      }

      // Pillar 2: Berntson & Cacioppo Bivariate Autonomic Plane + Kiviniemi V_index + Coumel + ATREC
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

      // Pillar 3: Multi-Lag Poincare (m=1..8), 16x16 HRVF, Esperer 10-Class Morphology
      if (isPowered('poincare') || isPowered('vagal') || isPowered('diagnostics')) {
        const poincExt = analyzePoincare(cleanNn, 160).extended;
        if (poincExt) results.diagnostics.poincareExtended = poincExt;
      }

      // Pillar 3: Rolling CIMVA (10m/2m) & Critical Slowing Down suite
      if (
        isPowered('resilience') ||
        isPowered('hysteresis') ||
        isPowered('readiness') ||
        isPowered('diagnostics')
      ) {
        results.diagnostics.cimvaCsd = engines.cimva.evaluate(cleanNn, Date.now(), cimvaBaseline);
      }

      // --- 9-TRACK NEUROCARDIOLOGY & ADVANCED RESEARCH DSP ---
      // Fast per-beat engines (Kamath-gated Costa HRF, Multiscale HRA, Short-Term PRSA, HDIG/BAND,
      // HR-Corrected HRV, Porges-Bohrer RSA + Slope-Range EDR, Cardiopulmonary Lock, Baselli 4-Pole, QTVI, Step Artifact)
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
        rawEcgBuffer,
        ecgFs > 20 ? ecgFs : 130
      );
      results.diagnostics.cardioPulmonary = computeCardioPulmonaryCoupling(
        cleanNn,
        results.diagnostics.respRate || results.diagnostics.mechRespRate || 12,
        {
          speechActive: Boolean(contextTags?.speechActive),
          voiceHnrDb: voiceMetrics?.hnr ?? 0,
          voiceFormantAlignPct: voiceMetrics?.formantTuning ?? 0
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
        engines.hemo.getPttHistory(),
        results.diagnostics.tvArPoles?.poles ?? [],
        results.diagnostics.respRate || 12,
        engines.hemo.getFootVsPeakDeltaMs()
      );
      const qtHist = engines.carrier.getQtHistory();
      results.diagnostics.qtvi = computeQtvi(qtHist.qt, qtHist.rr);

      // Throttled Heavy Solvers (MBD+CPL, ICI Precision, CGSA, Maestri Nonlinear+Surrogates, FuzzyEn/PD2, Takens)
      const nowMs = Date.now();
      const shouldRunHeavy = nowMs - lastHeavySolveAt >= 2600 || !cachedMbdCpl;
      if (shouldRunHeavy && cleanNn.length >= 24) {
        lastHeavySolveAt = nowMs;
        if (isPowered('spectral') || isPowered('mayer') || isPowered('diagnostics')) {
          cachedMbdCpl = computeMbdCplFromRr(cleanNn);
          cachedIciPrecision = computeIciPrecisionTfd(cleanNn, { mode: 'CPL_LIVE' });
        }
        if (
          isPowered('harmonics') ||
          isPowered('spectral') ||
          isPowered('mayer') ||
          isPowered('diagnostics')
        ) {
          cachedCgsa = computeCgsa(cleanNn, 4);
        }
        if (
          isPowered('resilience') ||
          isPowered('fragmentation_lens') ||
          isPowered('readiness') ||
          isPowered('diagnostics') ||
          isPowered('syntropy_wave')
        ) {
          cachedAdvComplexity = computeAdvancedComplexity(cleanNn, results.spectrum);
          cachedMaestri = computeMaestriNonlinear(cleanNn, results.diagnostics.rqa?.lam ?? 0, 12);
        }
        if (isPowered('lorenz') || isPowered('syntropy_wave') || isPowered('diagnostics')) {
          cachedTakensInfo = computeTakensInfoFlow(cleanNn, 1, 40);
        }
      }
      if (cachedMbdCpl) results.diagnostics.mbdCpl = cachedMbdCpl;
      if (cachedAdvComplexity) results.diagnostics.advancedComplexity = cachedAdvComplexity;
      if (cachedTakensInfo) results.diagnostics.takensInfoFlow = cachedTakensInfo;
      if (cachedIciPrecision) results.diagnostics.iciPrecision = cachedIciPrecision;
      if (cachedCgsa) results.diagnostics.cgsa = cachedCgsa;
      if (cachedMaestri) results.diagnostics.maestriNonlinear = cachedMaestri;

      // Apply authentic hardware / simulator telemetry metadata
      if (telemetryMeta) {
        results.diagnostics.ecgSource = telemetryMeta.ecgSource || results.diagnostics.ecgSource;
        results.diagnostics.ecgProtocol = telemetryMeta.ecgProtocol || results.diagnostics.ecgProtocol;
        results.diagnostics.ecgSampleRate = telemetryMeta.ecgSampleRate ?? results.diagnostics.ecgSampleRate;
        results.diagnostics.telemetry = {
          ...(results.diagnostics.telemetry || { batteryLevel: 0, temperature: 0, rssi: 0 }),
          source: telemetryMeta.source,
          deviceName: telemetryMeta.deviceName,
          batteryLevel: telemetryMeta.batteryLevel ?? 0,
          hasBattery: telemetryMeta.hasBattery ?? false,
          ecgSampleRate: telemetryMeta.ecgSampleRate ?? 0,
          accSampleRate: telemetryMeta.accSampleRate ?? 0,
          packetsPerSec: telemetryMeta.packetsPerSec ?? 0
        };
      }

      const transferables: Transferable[] = [];
      if (meshBuffer) transferables.push(meshBuffer.buffer);

      ctx.postMessage(
        {
          type: 'RESULTS_READY',
          payload: {
            ...results,
            syntropy,
            hvmb,
            heartDna,
            mlConfidence: mlResult.confidence,
            zeroPoint:
              zp || {
                status: 'CALIBRATING',
                zero_score: 0,
                refraction_index: 0,
                noise_level_mv: 0,
                orbit_radius: 0,
                phase: 'IDLE',
                state: 'CALIBRATING',
                message: 'Module Offline',
                lastBeatTimestamp: 0
              },
            carrier: cw,
            livingStoneMesh: meshBuffer,
            oracle: oracleResult,
            hysteresis: [...engines.hysteresis]
          }
        },
        transferables
      );
    } catch (error) {
      console.error('[BioWorker] PROCESS_BEAT error:', error);
    }
    return;
  }

  // --- B. OPTICAL GATE STREAM ---
  if (type === 'PROCESS_PPG') {
    const { val, time, redness } = payload;
    engines.hemo.processPPG(val, time, redness);
    return;
  }

  // --- C. ECG STREAM (supports single sample or batch array) ---
  if (type === 'PROCESS_ECG') {
    if (Array.isArray(payload)) {
      for (let i = 0; i < payload.length; i++) {
        const s = payload[i];
        engines.carrier.processSample(s.v, s.t);
        engines.twa.processSample(s.v, s.t);
        engines.zeroPoint.processSample(s.v, s.t);
      }
    } else if (payload) {
      engines.carrier.processSample(payload.val ?? payload.v, payload.time ?? payload.t);
      engines.twa.processSample(payload.val ?? payload.v, payload.time ?? payload.t);
      engines.zeroPoint.processSample(payload.val ?? payload.v, payload.time ?? payload.t);
    }
    return;
  }

  // --- D. R-PEAK BEAT NOTIFICATION ---
  if (type === 'ON_BEAT') {
    const { time, ecgVal = 1.0 } = payload;
    engines.carrier.onBeat(time);
    engines.zeroPoint.onBeat(time);
    engines.hemo.registerRPeak(time, ecgVal);
    engines.kinematic.notifyRPeak(time);
    return;
  }

  // --- E. BP CALIBRATION ---
  if (type === 'SET_BP_CALIBRATION') {
    const { sys, dia, anchorPtt } = payload;
    if (sys <= 0) engines.hemo.clearCalibration();
    else engines.hemo.setCalibration(sys, dia, anchorPtt);
    return;
  }

  // --- E2. OFF-MAIN-THREAD BENTOV NARROWBAND ACC DSP ---
  if (type === 'PROCESS_BENTOV') {
    try {
      const { accDelta = [], windowSec = 4.0 } = payload || {};
      if (Array.isArray(accDelta) && accDelta.length > 0) {
        const lastTs = bentovAccRing.length > 0 ? bentovAccRing[bentovAccRing.length - 1].t : -Infinity;
        // Detect sensor switch or clock reset
        if (accDelta[0].t < lastTs - 2000) {
          bentovAccRing = [];
        }
        const effectiveLastTs =
          bentovAccRing.length > 0 ? bentovAccRing[bentovAccRing.length - 1].t : -Infinity;
        for (let i = 0; i < accDelta.length; i++) {
          const s = accDelta[i];
          if (s && s.t > effectiveLastTs) {
            bentovAccRing.push(s);
          }
        }
        if (bentovAccRing.length > 1000) {
          bentovAccRing.splice(0, bentovAccRing.length - 1000);
        }
      }
      const res = analyzeBentovStandingWave(bentovAccRing, windowSec);
      ctx.postMessage({ type: 'BENTOV_READY', payload: res });
    } catch (error) {
      console.error('[BioWorker] PROCESS_BENTOV error:', error);
    }
    return;
  }

  // --- F. RESET ---
  if (type === 'RESET_ENGINES') {
    engines.ml = new VibeCodeEngine();
    engines.hemo = new HemodynamicAnalyzer();
    engines.carrier = new CarrierWaveAnalyzer();
    engines.twa = new TwaAnalyzer();
    engines.kinematic = new KinematicAnalyzer();
    engines.zeroPoint = new ZeroPointAnalyzer();
    engines.oracle.reset();
    engines.tvAr.reset();
    engines.cimva.reset();
    engines.hysteresis = [];
    lastHeavySolveAt = 0;
    cachedMbdCpl = undefined;
    cachedAdvComplexity = undefined;
    cachedTakensInfo = undefined;
    cachedIciPrecision = undefined;
    cachedCgsa = undefined;
    cachedMaestri = undefined;
    resetResilienceMSE();
    bentovAccRing = [];
    ctx.postMessage({ type: 'BENTOV_READY', payload: EMPTY_BENTOV_ANALYSIS });
    ctx.postMessage({ type: 'RESET_COMPLETE' });
  }
};

export {};
