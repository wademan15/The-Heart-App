/**
 * Unified Beat-Processing Pipeline shared by both `services/bio.worker.ts`
 * (off-main-thread Web Worker) and `hooks/useBioEngine.ts` (main-thread fallback).
 *
 * Eliminates worker/fallback drift, enforces capability-based engine gating for
 * both consolidated suites and legacy 44-module views, aligns 4 Hz chest ACC
 * respiration onto beat timestamps for O-Information/PID, and unifies PRSA DC/AC
 * single-source-of-truth across clinical and vagal views.
 */

import { TYPICAL_QRS_LEAD_MS } from './beatAverage.ts';
import { turnsAreBreaths } from './rhythmSmoothness.ts';
import {
  analyzeHRV,
  breathRateFromBeats,
  CarrierWaveAnalyzer,
  HemodynamicAnalyzer,
  KinematicAnalyzer,
  SignalConditioner,
  ZeroPointAnalyzer
} from './signalProcessing.ts';
import { BreathTracker } from './breathRate.ts';
import { EcgProcessor } from './ecgDsp.ts';
import { countOddShapes } from './loopDsp.ts';
import { computeResilienceMSE, resetResilienceMSE } from './complexity.ts';
import { forecastNextBeat, NO_FORECAST } from './oracle.ts';
import {
  computeSyntropyMetrics,
  computeHvmbMetrics,
  computeHeartDnaMetrics
} from './frontierMetrics.ts';
import { TwaAnalyzer } from './twaAnalyzer.ts';
import { resetSharedHwTime } from './polarPmd.ts';
import { resetBentovCache } from './bentovDsp.ts';
import {
  computeBaselliArxSplit,
  computeMbdCplFromRr,
  RecursiveTvArTracker
} from './nonStationaryDsp.ts';
import { computeBerntsonAutonomic } from './bivariateAutonomic.ts';
import { computeTakensInfoFlow } from './takensAnalytics.ts';
import {
  CimvaCsdEngine,
  type CimvaPersonalBaseline,
  computeAdvancedComplexity
} from './criticalityCimva.ts';
import { analyzePoincare } from './poincareAnalysis.ts';
import { buildSanitizerReport, updateSanitizerReportPrv } from './beatReconstruction.ts';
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
} from './advancedNeurocardiologyDsp.ts';
import {
  computeDdfa,
  computeDistAndRateEntropy,
  computeHighOrderNetworkInfo,
  evaluateCGraspGuardrails
} from './frontier2026Dsp.ts';
import {
  expandPoweredModules,
  resolveEngineCapabilities
} from './engineCapabilities.ts';
import type {
  AdvancedComplexityMetrics,
  CgsaMetrics,
  DistEntropyMetrics,
  IciPrecisionMetrics,
  MaestriNonlinearMetrics,
  MbdCplMetrics,
  TakensInfoFlowMetrics,
  TuningSystem,
  VoiceMetrics,
  ZeroPointMetrics
} from '../types';

export interface BeatPipelineState {
  hemo: HemodynamicAnalyzer;
  carrier: CarrierWaveAnalyzer;
  twa: TwaAnalyzer;
  kinematic: KinematicAnalyzer;
  zeroPoint: ZeroPointAnalyzer;
  ecgProc: EcgProcessor;
  /** Listener for R peaks. Held on the state so rebuilding the detector never loses it. */
  onRPeakDetected?: (rPeakMs: number, amp: number) => void;
  ecgIngestRing: { i: number; v: number; hwT?: number }[];
  lastEcgSampleWallMs: number;
  lastPmdRPeakMs: number;
  /** Recent readings from the averaged beat. The median is shown, so one odd reading cannot jump on screen. */
  ecgReadings: { t: number; qrsMs: number | null; qrsLeadMs: number | null; qtcMs: number | null }[];
  breath: BreathTracker;
  chestBreath: BreathTracker;
  tvAr: RecursiveTvArTracker;
  cimva: CimvaCsdEngine;
  hysteresis: { hr: number; hrv: number }[];
  lastHeavySolveAt: number;
  cachedMbdCpl: MbdCplMetrics | undefined;
  cachedAdvComplexity: AdvancedComplexityMetrics | undefined;
  cachedTakensInfo: TakensInfoFlowMetrics | undefined;
  cachedIciPrecision: IciPrecisionMetrics | undefined;
  cachedCgsa: CgsaMetrics | undefined;
  cachedMaestri: MaestriNonlinearMetrics | undefined;
  cachedDistEntropy: DistEntropyMetrics | undefined;
  lastPostureAngleDeg: number;
}

export interface BeatPipelinePayload {
  rrBuffer: number[];
  /** How many of the newest beats belong to the breathing going on now. All of them when absent. */
  breathBeats?: number;
  bpm: number;
  userAge: number;
  tuningSystem: TuningSystem;
  rawEcgBuffer: number[];
  voiceMetrics: VoiceMetrics;
  accSnapshot: { t: number; x: number; y: number; z: number }[];
  lastRmssd?: number;
  poweredModules?: Record<string, boolean>;
  slimVisualArrays?: boolean;
  activeVisualTabs?: string[];
  telemetryMeta?: {
    source?: string;
    deviceName?: string;
    ecgSource?: string;
    ecgProtocol?: string;
    ecgSampleRate?: number;
    accSampleRate?: number;
    packetsPerSec?: number;
    batteryLevel?: number;
    hasBattery?: boolean;
  } | null;
  cimvaBaseline?: CimvaPersonalBaseline | null;
  contextTags?: {
    lastExercise?: { timestampMs: number; label: string } | null;
    speechActive?: boolean;
  } | null;
}

export function createBeatPipelineState(
  onRPeakDetected?: (rPeakMs: number, amp: number) => void
): BeatPipelineState {
  const state: BeatPipelineState = {
    hemo: new HemodynamicAnalyzer(),
    carrier: new CarrierWaveAnalyzer(),
    twa: new TwaAnalyzer(),
    kinematic: new KinematicAnalyzer(),
    zeroPoint: new ZeroPointAnalyzer(),
    ecgProc: new EcgProcessor(130),
    ecgIngestRing: [],
    lastEcgSampleWallMs: 0,
    lastPmdRPeakMs: 0,
    ecgReadings: [],
    breath: new BreathTracker(),
    chestBreath: new BreathTracker(),
    tvAr: new RecursiveTvArTracker(8, 0.96),
    cimva: new CimvaCsdEngine(),
    hysteresis: [],
    lastHeavySolveAt: 0,
    cachedMbdCpl: undefined,
    cachedAdvComplexity: undefined,
    cachedTakensInfo: undefined,
    cachedIciPrecision: undefined,
    cachedCgsa: undefined,
    cachedMaestri: undefined,
    cachedDistEntropy: undefined,
    lastPostureAngleDeg: 0
  };

  attachEcgOnBeat(state, onRPeakDetected);
  return state;
}

export function attachEcgOnBeat(
  state: BeatPipelineState,
  onRPeakDetected = state.onRPeakDetected
): void {
  state.onRPeakDetected = onRPeakDetected;
  state.ecgProc.onBeat = peak => {
    const rPeakMs = peak.trueT ?? peak.t;
    state.lastPmdRPeakMs = rPeakMs;
    const amp = Math.abs(peak.amp || 1.0);
    state.carrier.onBeat(rPeakMs);
    state.zeroPoint.onBeat(rPeakMs);
    state.hemo.registerRPeak(rPeakMs, amp);
    state.kinematic.notifyRPeak(rPeakMs);
    state.onRPeakDetected?.(rPeakMs, amp);
  };
}

export function resetBeatPipelineState(
  state: BeatPipelineState,
  onRPeakDetected?: (rPeakMs: number, amp: number) => void
): void {
  state.hemo = new HemodynamicAnalyzer();
  state.carrier = new CarrierWaveAnalyzer();
  state.twa = new TwaAnalyzer();
  state.kinematic = new KinematicAnalyzer();
  state.zeroPoint = new ZeroPointAnalyzer();
  state.ecgProc = new EcgProcessor(130);
  attachEcgOnBeat(state, onRPeakDetected);
  state.ecgIngestRing = [];
  state.lastEcgSampleWallMs = 0;
  state.lastPmdRPeakMs = 0;
  state.ecgReadings = [];
  state.breath.reset();
  state.chestBreath.reset();
  state.tvAr.reset();
  state.cimva.reset();
  state.hysteresis = [];
  state.lastHeavySolveAt = 0;
  state.cachedMbdCpl = undefined;
  state.cachedAdvComplexity = undefined;
  state.cachedTakensInfo = undefined;
  state.cachedIciPrecision = undefined;
  state.cachedCgsa = undefined;
  state.cachedMaestri = undefined;
  state.cachedDistEntropy = undefined;
  state.lastPostureAngleDeg = 0;
  resetResilienceMSE();
  resetSharedHwTime();
  resetBentovCache();
}

export function hasLiveEcgClock(state: BeatPipelineState, nowMs = Date.now()): boolean {
  return (
    state.lastEcgSampleWallMs > 0 &&
    nowMs - state.lastEcgSampleWallMs < 2500 &&
    state.ecgProc.peaks.length > 0
  );
}

const ECG_READING_WINDOW_MS = 15_000;
/** What one clear peak of chest motion counts for in `BreathTracker`. */
const CHEST_EVIDENCE = 4;

/** Middle one of the readings that could be measured, or 0 when there are none. */
function medianReading(values: (number | null)[]): number {
  const s = values.filter((v): v is number => v !== null).sort((a, b) => a - b);
  return s.length > 0 ? s[s.length >> 1] : 0;
}

const OFFLINE_ZERO_POINT: ZeroPointMetrics = {
  status: 'CALIBRATING',
  zero_score: 0,
  refraction_index: 0,
  noise_level_mv: 0,
  orbit_radius: 0,
  phase: 'IDLE',
  state: 'CALIBRATING',
  message: 'Module Offline',
  lastBeatTimestamp: 0
};

/**
 * Executes the complete per-beat physiological pipeline on `state` and returns
 * the unified results envelope consumed by `useBioEngine.applyResults`.
 */
export function runBeatPipeline(state: BeatPipelineState, payload: BeatPipelinePayload) {
  const {
    rrBuffer,
    bpm,
    userAge,
    tuningSystem,
    rawEcgBuffer,
    voiceMetrics,
    accSnapshot,
    poweredModules = {},
    telemetryMeta = null,
    cimvaBaseline = null,
    contextTags = null
  } = payload;

  // Expand consolidated suite IDs into constituent module IDs + explicit capabilities
  const expandedPowered = expandPoweredModules(poweredModules);
  const caps = resolveEngineCapabilities(poweredModules);

  // Expire retained sensor-specific analyzers cleanly on live downgrade (e.g. PMD ECG+ACC -> BLE_HRM RR-only)
  if (telemetryMeta) {
    const ecgOff =
      telemetryMeta.ecgSampleRate === 0 && (!rawEcgBuffer || rawEcgBuffer.length === 0);
    const accOff =
      telemetryMeta.accSampleRate === 0 && (!accSnapshot || accSnapshot.length === 0);
    if (ecgOff) {
      state.ecgProc = new EcgProcessor(130);
      attachEcgOnBeat(state);
      state.ecgIngestRing = [];
      state.lastEcgSampleWallMs = 0;
      state.lastPmdRPeakMs = 0;
      state.ecgReadings = [];
      state.breath.reset();
      state.carrier = new CarrierWaveAnalyzer();
      state.twa = new TwaAnalyzer();
      state.zeroPoint = new ZeroPointAnalyzer();
      state.hemo.clearEcgTransit();
    }
    if (accOff) {
      state.kinematic = new KinematicAnalyzer();
      state.chestBreath.reset();
    }
  }

  // Feed any incremental accelerometer samples not yet delivered via PROCESS_ACC
  if (accSnapshot && accSnapshot.length > 0) {
    const lastKinT =
      state.kinematic.timestamps.length > 0
        ? state.kinematic.timestamps[state.kinematic.timestamps.length - 1]
        : -Infinity;
    for (let i = 0; i < accSnapshot.length; i++) {
      const s = accSnapshot[i];
      if (s && s.t > lastKinT) {
        state.kinematic.pushSample(s.t, s.x, s.y, s.z);
      }
    }
  }

  // 1. Run Kamath beat reconstruction + pre-sanitization rhythm screen ONCE BEFORE core HRV
  const ecgFs = telemetryMeta?.ecgSampleRate ?? 0;
  const ecgFresh = hasLiveEcgClock(state);
  const ecgRrForXval =
    ecgFresh && state.ecgProc.peaks.length >= 4
      ? state.ecgProc.getRecentRrIntervals(320).map(r => r.rrMs)
      : undefined;
  const preSanitized = buildSanitizerReport(rrBuffer, {
    ecgSampleRateHz: ecgFs,
    ecgRmssdMs: 0,
    ppgPttBeatsMs: state.hemo.getPttHistory(),
    bpm,
    stressIndex: 0,
    rawEcgSamples: rawEcgBuffer,
    ecgRrIntervalsMs: ecgRrForXval
  });
  const safeFallbackNn = rrBuffer.filter(v => Number.isFinite(v) && v >= 240 && v <= 2400);
  const cleanNn = preSanitized.nnIntervals.length >= 5 ? preSanitized.nnIntervals : safeFallbackNn;
  const unsmoothedNn =
    preSanitized.nnUnsmoothedIntervals.length >= 5 ? preSanitized.nnUnsmoothedIntervals : cleanNn;
  const totalCorrections =
    preSanitized.report.typeACount +
    preSanitized.report.typeBCount +
    preSanitized.report.splineRepairedCount;

  const results = analyzeHRV(
    safeFallbackNn,
    Number.isFinite(bpm) ? bpm : 0,
    userAge,
    tuningSystem,
    state.kinematic,
    rawEcgBuffer,
    state.carrier.rWaveAmps,
    state.hemo,
    state.hysteresis,
    voiceMetrics,
    expandedPowered,
    { nn: cleanNn, corrections: totalCorrections }
  );

  // Lightweight PRV-vs-HRV divergence update without re-running Kamath reconstruction
  const finalReport = updateSanitizerReportPrv(
    preSanitized.report,
    results.diagnostics.rmssd,
    state.hemo.getPttHistory(),
    bpm,
    results.diagnostics.stressIndex
  );
  results.diagnostics.sanitizerReport = finalReport;
  if (finalReport.irregularRhythmDetected || finalReport.epochRejected) {
    // Skipped beats and lost contact inflate RMSSD, so they must not read as high reserve
    Object.assign(results.readiness, { readinessScore: 0, zone: 'CALIBRATING', state: 'CALIBRATING', isReliable: false });
    results.diagnostics.readinessScore = 0;
    results.diagnostics.readinessZone = 'CALIBRATING';
    results.diagnostics.cognitive = { capacitance: 0, state: 'CALIBRATING', flowCoherence: 0 };
  }
  if (finalReport.hrtValid) {
    results.diagnostics.turbulenceOnset = finalReport.turbulenceOnset;
    results.diagnostics.turbulenceSlope = finalReport.turbulenceSlope;
  }

  const pmdEcgActive = hasLiveEcgClock(state);
  results.diagnostics.pmdEcgActive = pmdEcgActive;
  results.diagnostics.pmdEcgRPeakMs = state.lastPmdRPeakMs;

  const cadence = results.diagnostics.gait?.cadence ?? 0;
  const bodyMoving = cadence > 0;

  // One averaged beat supplies QRS width, QTc and ECG-derived breathing to the whole app
  const ecgA = ecgFresh && state.ecgProc.peaks.length >= 6 ? state.ecgProc.analyze() : null;
  let ecgBreathBpm: number | null = null;
  if (ecgA) {
    const now = state.lastPmdRPeakMs;
    state.ecgReadings.push({ t: now, qrsMs: ecgA.qrsMs, qrsLeadMs: ecgA.qrsLeadMs, qtcMs: ecgA.qtcBazett });
    state.ecgReadings = state.ecgReadings.filter(r => now - r.t <= ECG_READING_WINDOW_MS);
    ecgBreathBpm = state.breath.update(now, ecgA.edr?.reading ?? null, bpm, cadence);
  } else {
    state.ecgReadings = [];
  }
  const qtc = medianReading(state.ecgReadings.map(r => r.qtcMs));
  const qrsDuration = medianReading(state.ecgReadings.map(r => r.qrsMs));
  results.diagnostics.ecgBreathBpm = ecgBreathBpm;
  if (results.diagnostics.wavelet?.totalEnergy) {
    results.diagnostics.oddBeats = ecgA
      ? countOddShapes(state.ecgProc.t, state.ecgProc.ana, state.ecgProc.peaks)
      : undefined;
  }

  // The chest push is timed from the R peak; the pre-ejection period begins with the QRS, some 40 ms sooner
  const valveDelay = state.kinematic.valveDelayMs;
  const qrsLead = medianReading(state.ecgReadings.map(r => r.qrsLeadMs)) || TYPICAL_QRS_LEAD_MS;
  results.diagnostics.pepLatency = valveDelay > 0 ? valveDelay + qrsLead : 0;

  // Breathing rate, best sensor first: chest motion (unless the body is moving), then ECG, then
  // beat timing alone, where a 0.1 Hz blood-pressure wave can pass for slow breathing.
  const mechResp = results.diagnostics.mechRespRate || 0;
  const hasAccTelemetry =
    (telemetryMeta?.accSampleRate ?? 0) > 0 && state.kinematic.accResp4Hz.length >= 32;
  // Effort is heart rate over the last 20 beats as a share of its maximum (208 - 0.7 x age, Tanaka 2001)
  const recentNn = cleanNn.slice(-20);
  const recentHr = recentNn.length >= 10 ? 60000 / (recentNn.reduce((a, b) => a + b, 0) / recentNn.length) : bpm;
  const effort = recentHr / (208 - 0.7 * userAge);
  const isExercising = effort > 0.6 || (cadence >= 60 && effort > 0.5);
  results.diagnostics.isExercising = isExercising;
  results.diagnostics.effortPct = Math.min(100, effort * 100);
  const chestT = state.kinematic.timestamps[state.kinematic.timestamps.length - 1] ?? 0;
  const chestSeen = hasAccTelemetry && mechResp >= 3.5 && !bodyMoving;
  const chestSettled = hasAccTelemetry
    ? state.chestBreath.update(chestT, chestSeen ? { hz: mechResp / 60, evidence: CHEST_EVIDENCE } : null)
    : null;
  // Where the ECG shows a breath too, the chest has to agree with it, or it is some other movement
  const chestAgrees =
    chestSettled !== null &&
    !bodyMoving &&
    (ecgBreathBpm === null || Math.abs(chestSettled - ecgBreathBpm) <= Math.max(2, 0.2 * ecgBreathBpm));
  results.diagnostics.mechRespRate = chestAgrees ? chestSettled : 0;
  const measuredResp = (chestAgrees ? chestSettled : 0) || ecgBreathBpm || 0;
  const breathNn = cleanNn.slice(Math.max(0, cleanNn.length - (payload.breathBeats ?? cleanNn.length)));
  // With a chest strap the beats' own guess is never shown; the marks on the ECG settle within half a minute
  results.diagnostics.ownBreathBpm = measuredResp || (ecgA ? 0 : breathRateFromBeats(breathNn.slice(-360)));
  const respBpmNow = results.diagnostics.ownBreathBpm || results.diagnostics.respRate || 0;
  results.diagnostics.respRate = respBpmNow;
  results.diagnostics.breathPhase = ecgA && measuredResp ? state.ecgProc.getBreathPhase(measuredResp) : null;
  if (results.spectral) results.spectral.respRate = respBpmNow;

  const cw = state.carrier.getMetrics(qtc, qrsDuration);
  if (results.diagnostics && caps.carrierAndEcg) {
    results.diagnostics.qtc = qtc;
    results.diagnostics.qrsDuration = qrsDuration;
    results.diagnostics.qtState =
      qtc <= 0 ? 'CALIBRATING' : qtc > 450 ? 'PROLONGED' : qtc < 350 ? 'SHORT' : 'NORMAL';
    results.diagnostics.carrierAmp = cw.amplitude_mv;
    results.diagnostics.carrierJitter = cw.jitter_percent;
    results.diagnostics.carrierIntegrity = cw.integrity_score;
    results.diagnostics.carrierState = cw.state;
    state.twa.setFixedRate(telemetryMeta?.source === 'SIMULATOR' ? 130 : 0);
    results.diagnostics.twa = state.twa.getMetrics();
  }

  // Zero Point (fed sample-rate-invariant windowed ACC RMS)
  let zp: ZeroPointMetrics | null = null;
  if (caps.zeroPoint) {
    zp = state.zeroPoint.getMetrics(results.diagnostics.accTotalPower);
    results.diagnostics.zpScore = zp.zero_score;
    results.diagnostics.zpRefraction = zp.refraction_index;
    results.diagnostics.zpState = zp.state;
    results.diagnostics.zpPhase = zp.phase;
    results.diagnostics.noise_level_mv = zp.noise_level_mv;
  }

  // Hysteresis History Update: pair time-matched 30-beat HR with 30-beat Kamath RMSSD
  if (caps.hysteresis) {
    const matchedHr =
      results.diagnostics.meanHr30s && results.diagnostics.meanHr30s > 30
        ? results.diagnostics.meanHr30s
        : Number.isFinite(bpm)
          ? bpm
          : 0;
    const matchedHrv = results.diagnostics.rmssd30s ?? results.diagnostics.rmssd;
    if (Number.isFinite(matchedHr) && matchedHr > 0 && Number.isFinite(matchedHrv)) {
      state.hysteresis.push({ hr: matchedHr, hrv: matchedHrv });
      if (state.hysteresis.length > 180) state.hysteresis.shift();
    }
  }

  // Stationary nonlinear & entropy solvers operate on a 5-minute physiological window (<= 360 NN beats)
  // to guarantee O(1) bounded Worker frame time regardless of multi-hour buffer length.
  const stationaryNn = cleanNn.length > 360 ? cleanNn.slice(-360) : cleanNn;

  // Refined Composite MSE on Kamath-cleaned NN intervals (throttled internally)
  if (caps.mse && stationaryNn.length >= 60) {
    const mseResults = computeResilienceMSE(stationaryNn);
    if (results.diagnostics) {
      results.diagnostics.mse = mseResults;
      results.diagnostics.multiscaleEntropy = mseResults.complexityIndex;
    }
  }

  const oracleResult = caps.oracle ? forecastNextBeat(cleanNn) : NO_FORECAST;

  // Frontier Biophysics Models (Dual-Lens) on Kamath-cleaned NN intervals
  const syntropy = computeSyntropyMetrics(
    cleanNn,
    results.diagnostics.alpha1,
    results.diagnostics.alpha2,
    results.diagnostics.sampEn,
    results.diagnostics.portaIndex,
    results.diagnostics.guzikIndex,
    results.diagnostics.coherenceScore,
    {
      causality: results.diagnostics.causality,
      respRate: respBpmNow,
      cpcCoherence: results.diagnostics.cpcCoherence
    }
  );

  const hvmb = computeHvmbMetrics(
    results.diagnostics.qtc,
    results.diagnostics.qrsDuration,
    results.diagnostics.meanRr,
    results.diagnostics.coherenceScore,
    results.diagnostics.contractility,
    ecgA?.template?.cancelled ?? 0,
    {
      pepMs: results.diagnostics.pepLatency,
      valveCrispness: results.diagnostics.seismic?.valveCrispness,
      accX: results.diagnostics.accX,
      accY: results.diagnostics.accY,
      accZ: results.diagnostics.accZ,
      scgShearThrustRatio: state.kinematic.scgShearThrustRatio,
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
  if (results.diagnostics.readinessContract) {
    results.diagnostics.readinessContract.mechanicalSource = hvmb.mechanicalSource ?? 'RR_ONLY';
    results.diagnostics.readinessContract.somaticReady =
      accSnapshot.length > 0 && results.diagnostics.somaticState !== 'CALIBRATING';
  }

  // Pillar 1: Recursive TV-AR complex z-plane pole tracking
  if (caps.tvArPoles) {
    results.diagnostics.tvArPoles = state.tvAr.analyzeRr(cleanNn);
  }

  // Pillar 1B: True chest-ACC Baselli ARX/Welch respiratory decomposition
  if (caps.arxRespSplit) {
    const rr4 = SignalConditioner.resample(cleanNn, 4);
    const acc4 = state.kinematic.accResp4Hz;
    const nShared = Math.min(rr4.length, acc4.length, 240);
    if (nShared >= 64) {
      results.diagnostics.arxRespSplit = computeBaselliArxSplit(
        rr4.slice(-nShared),
        acc4.slice(-nShared),
        4,
        'CHEST_ACC',
        null
      );
    }
  }

  // Pillar 2: Berntson & Cacioppo Bivariate Autonomic Plane + Kiviniemi V_index + Coumel + ATREC
  if (caps.bivariateAutonomic) {
    results.diagnostics.bivariateAutonomic = computeBerntsonAutonomic({
      rrMs: cleanNn,
      hfPowerMs2: results.diagnostics.hf,
      lfPeakHz: results.diagnostics.mayerPeak || results.spectral?.dominantFreq || 0.1,
      rmssdMs: results.diagnostics.rmssd,
      alpha1: results.diagnostics.alpha1Ready ? results.diagnostics.alpha1 : 0,
      pepMs: results.diagnostics.pepLatency,
      rpiMs: results.diagnostics.hemo?.patMs || 0,
      stressIndex: results.diagnostics.stressIndex
    });
  }

  // Pillar 3: Multi-Lag Poincare (m=1..8), 16x16 HRVF, Esperer 10-Class Morphology
  if (caps.poincareExtended) {
    const poincExt = analyzePoincare(cleanNn, 160).extended;
    if (poincExt) results.diagnostics.poincareExtended = poincExt;
  }

  // Pillar 3: Rolling CIMVA (10m/2m) & Critical Slowing Down suite
  if (caps.cimvaCsd) {
    results.diagnostics.cimvaCsd = state.cimva.evaluate(cleanNn, Date.now(), cimvaBaseline);
  }

  // --- 9-TRACK NEUROCARDIOLOGY & 2024-2026 FRONTIER HRV DISCOVERIES ---
  const curPostureDeg = results.diagnostics.postureAngle || 0;

  // Evaluate C-GRASP guardrails upstream so rsaInLfContaminated informs HDIG, PB-RSA, and DDFA
  const guardrails = evaluateCGraspGuardrails({
    rawRr: rrBuffer,
    cleanBeatCount: cleanNn.length,
    rmssdMs: results.diagnostics.rmssd,
    respRateBpm: respBpmNow,
    personalBaselineRmssd: cimvaBaseline?.rmssd ?? null,
    isOpticalPpgActive: results.diagnostics.hemo?.cameraState === 'MEASURING',
    prvDivergenceFlag: Boolean(finalReport.prvDivergenceFlag),
    postureAngleDeg: curPostureDeg,
    prevPostureAngleDeg: state.lastPostureAngleDeg,
    artifactPct: results.diagnostics.readinessArtifacts || 0
  });
  results.diagnostics.dynamicHrvGuardrails = guardrails;
  state.lastPostureAngleDeg = curPostureDeg;

  // P0-6: When upstream rhythm screen detects clean-ECG AFib/bigeminy irregularity, bypass spline
  // smoothing for HRF and DDFA so arrhythmia fragmentation is never masked!
  const rhythmForHrfAndDdfa = finalReport.irregularRhythmDetected ? unsmoothedNn : cleanNn;
  let unsmoothedRmssd = results.diagnostics.rmssd;
  if (finalReport.irregularRhythmDetected && unsmoothedNn.length >= 4) {
    let sq = 0;
    for (let i = 1; i < unsmoothedNn.length; i++) {
      const d = unsmoothedNn[i] - unsmoothedNn[i - 1];
      sq += d * d;
    }
    unsmoothedRmssd = Math.sqrt(sq / (unsmoothedNn.length - 1));
  }

  results.diagnostics.costaHrf = computeKamathGatedHrf(
    rhythmForHrfAndDdfa,
    unsmoothedRmssd,
    results.diagnostics.hf,
    {
      turnsAreBreaths:
        !finalReport.irregularRhythmDetected && turnsAreBreaths(results.diagnostics.meanHr, respBpmNow),
      typeACount: finalReport.typeACount,
      typeBCount: finalReport.typeBCount,
      validEpochPct: finalReport.validEpochPct
    }
  );
  results.diagnostics.multiscaleHra = computeMultiscaleHra(cleanNn);

  // Single-source Short-Term PRSA: sync top-level DC/AC with clinical PRSA when ready
  const stPrsa = computeShortTermPrsa(cleanNn);
  results.diagnostics.shortTermPrsa = stPrsa;
  if (stPrsa.ready) {
    results.diagnostics.decelerationCapacity = stPrsa.dcMs;
    results.diagnostics.accelerationCapacity = stPrsa.acMs;
    if (stPrsa.prsaCurve.length > 0 && (!results.diagnostics.prsaCurve || results.diagnostics.prsaCurve.length === 0)) {
      results.diagnostics.prsaCurve = stPrsa.prsaCurve;
    }
  }

  results.diagnostics.hdigPointProcess = computeHdigPointProcess(cleanNn, 6, {
    rsaInLfContaminated: guardrails.rsaInLfContaminated,
    respRateBpm: respBpmNow
  });
  results.diagnostics.hrCorrectedHrv = computeHrCorrectedHrv(
    results.diagnostics.rmssd,
    results.diagnostics.sdnn,
    results.diagnostics.meanRr
  );
  results.diagnostics.porgesBohrerRsa = computePorgesBohrerRsa(cleanNn, respBpmNow);
  // Breathing read off the beat timing itself would always look locked to it
  const hasIndependentResp = Boolean(measuredResp > 0 || contextTags?.speechActive);
  results.diagnostics.cardioPulmonary = computeCardioPulmonaryCoupling(
    cleanNn,
    respBpmNow,
    {
      speechActive: Boolean(contextTags?.speechActive),
      voiceHnrDb: voiceMetrics?.hnr ?? 0,
      voiceFormantAlignPct: voiceMetrics?.formantTuning ?? 0,
      hasIndependentResp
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
    state.hemo.getPttHistory(),
    results.diagnostics.tvArPoles?.poles ?? [],
    respBpmNow || 12,
    state.hemo.getFootVsPeakDeltaMs(),
    state.hemo.getPairedRrPtt()
  );
  if (results.diagnostics.readinessContract) {
    results.diagnostics.readinessContract.respirationIndependent = hasIndependentResp;
  }
  const qtHist = state.ecgProc.getQtHistory();
  results.diagnostics.qtvi = computeQtvi(qtHist.qt, qtHist.rr, qtHist.err);

  if (caps.ddfa) {
    results.diagnostics.ddfa = computeDdfa(rhythmForHrfAndDdfa, {
      detrendOrder: 2,
      exercising: isExercising,
      respRateBpm: respBpmNow,
      pacerActive: guardrails.rsaInLfContaminated && !finalReport.irregularRhythmDetected
    });
  }
  if (caps.highOrderInfo) {
    // Pass accRespSampleRateHz: 4 and requireIndependentChannels: true (P0-4) so trivariate O-Info
    // requires 3 real physical channels + N>=120 while 2-ch Polar H10 emits genuine bivariate I(RR; ACC).
    const accRespTail = state.kinematic.accResp4Hz.length >= 32 ? state.kinematic.accResp4Hz : undefined;
    results.diagnostics.highOrderInfo = computeHighOrderNetworkInfo(cleanNn, {
      respRateBpm: respBpmNow > 0 ? respBpmNow : 12,
      pttBeatsMs: state.hemo.getPttHistory(),
      accRespSeries: accRespTail,
      accRespSampleRateHz: accRespTail ? 4 : undefined,
      requireIndependentChannels: true
    });
  }

  // Throttled Heavy Solvers (~2.6 s cadence on bounded <= 360-beat stationary NN window)
  const nowMs = Date.now();
  const shouldRunHeavy = state.lastHeavySolveAt === 0 || nowMs - state.lastHeavySolveAt >= 2600;
  if (shouldRunHeavy && stationaryNn.length >= 24) {
    state.lastHeavySolveAt = nowMs;
    if (caps.mbdAndIci) {
      state.cachedMbdCpl = computeMbdCplFromRr(stationaryNn);
      state.cachedIciPrecision = computeIciPrecisionTfd(stationaryNn, { mode: 'CPL_LIVE' });
    }
    if (caps.cgsa) {
      state.cachedCgsa = computeCgsa(stationaryNn, 4);
    }
    if (caps.nonlinearHeavy) {
      state.cachedAdvComplexity = computeAdvancedComplexity(stationaryNn, results.spectrum);
      state.cachedMaestri = computeMaestriNonlinear(stationaryNn, results.diagnostics.rqa?.lam ?? 0, 12);
      state.cachedDistEntropy = computeDistAndRateEntropy(
        stationaryNn,
        results.diagnostics.sampEn,
        5,
        results.diagnostics.alpha1Ready ? results.diagnostics.alpha1 : undefined
      );
    }
    if (caps.takensInfoFlow) {
      state.cachedTakensInfo = computeTakensInfoFlow(stationaryNn, 1, 40);
    }
  }
  if (stationaryNn.length >= 24) {
    if (caps.mbdAndIci && state.cachedMbdCpl) results.diagnostics.mbdCpl = state.cachedMbdCpl;
    if (caps.mbdAndIci && state.cachedIciPrecision) results.diagnostics.iciPrecision = state.cachedIciPrecision;
    if (caps.cgsa && state.cachedCgsa) results.diagnostics.cgsa = state.cachedCgsa;
    if (caps.nonlinearHeavy && state.cachedAdvComplexity) results.diagnostics.advancedComplexity = state.cachedAdvComplexity;
    if (caps.nonlinearHeavy && state.cachedMaestri) results.diagnostics.maestriNonlinear = state.cachedMaestri;
    if (caps.nonlinearHeavy && state.cachedDistEntropy) results.diagnostics.distEntropy = state.cachedDistEntropy;
    if (caps.takensInfoFlow && state.cachedTakensInfo) results.diagnostics.takensInfoFlow = state.cachedTakensInfo;
  } else {
    state.cachedMbdCpl = undefined;
    state.cachedAdvComplexity = undefined;
    state.cachedTakensInfo = undefined;
    state.cachedIciPrecision = undefined;
    state.cachedCgsa = undefined;
    state.cachedMaestri = undefined;
    state.cachedDistEntropy = undefined;
  }

  // Apply authentic hardware / simulator telemetry metadata
  if (telemetryMeta) {
    results.diagnostics.ecgSource = telemetryMeta.ecgSource || results.diagnostics.ecgSource;
    results.diagnostics.ecgProtocol = telemetryMeta.ecgProtocol || results.diagnostics.ecgProtocol;
    results.diagnostics.ecgSampleRate = telemetryMeta.ecgSampleRate ?? results.diagnostics.ecgSampleRate;
    results.diagnostics.telemetry = {
      ...(results.diagnostics.telemetry || { batteryLevel: 0, temperature: 0, rssi: 0 }),
      source: telemetryMeta.source as any,
      deviceName: telemetryMeta.deviceName,
      batteryLevel: telemetryMeta.batteryLevel ?? 0,
      hasBattery: telemetryMeta.hasBattery ?? false,
      ecgSampleRate: telemetryMeta.ecgSampleRate ?? 0,
      accSampleRate: telemetryMeta.accSampleRate ?? 0,
      packetsPerSec: telemetryMeta.packetsPerSec ?? 0
    };
  }

  // P1-5: Strip heavy 2D/3D display-only matrices & redundant raw arrays across postMessage when their tab is not visible
  let outLorenz = results.lorenz;
  let outVagalVisuals = results.vagalVisuals;
  let outSignal = results.signal;
  let outRawSignal = results.rawSignal;
  if (payload.slimVisualArrays) {
    const vis = new Set(payload.activeVisualTabs ?? []);
    if (!vis.has('recurrence') && results.diagnostics.rqa) {
      results.diagnostics.rqa = {
        ...results.diagnostics.rqa,
        matrix: []
      };
    }
    if (!vis.has('spectral') && results.diagnostics.mbdCpl) {
      results.diagnostics.mbdCpl = {
        ...results.diagnostics.mbdCpl,
        surface: [],
        freqsHz: [],
        timesSec: []
      };
    }
    if (!vis.has('poincare') && results.diagnostics.poincareExtended) {
      results.diagnostics.poincareExtended = {
        ...results.diagnostics.poincareExtended,
        grid16x16: []
      };
    }
    if (!vis.has('lorenz') && !vis.has('syntropy_wave') && outLorenz) {
      outLorenz = {
        ...outLorenz,
        points: []
      };
    }
    if (!vis.has('vagal_age') && !vis.has('master_vagal_hub') && outVagalVisuals) {
      outVagalVisuals = { rsaWave: [], poincare: [], avgRr: outVagalVisuals.avgRr ?? 0 };
    }
    outRawSignal = [];
    const maxSigLen = vis.has('strata')
      ? 1200
      : vis.has('mayer') || vis.has('resonance_suite')
        ? 520
        : vis.has('holistic_dashboard')
          ? 260
          : 0;
    if (outSignal && outSignal.length > maxSigLen) {
      outSignal = maxSigLen === 0 ? [] : outSignal.slice(-maxSigLen);
    }
  }

  return {
    ...results,
    signal: outSignal,
    rawSignal: outRawSignal,
    vagalVisuals: outVagalVisuals,
    lorenz: outLorenz,
    syntropy,
    hvmb,
    heartDna,
    zeroPoint: zp || OFFLINE_ZERO_POINT,
    carrier: cw,
    oracle: oracleResult,
    hysteresis: [...state.hysteresis]
  };
}
