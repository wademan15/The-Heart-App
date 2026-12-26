/* eslint-disable no-restricted-globals */
import {
  analyzeBentovStandingWave,
  type AccSamplePoint,
  EMPTY_BENTOV_ANALYSIS,
  resetBentovCache
} from './bentovDsp.ts';
import {
  createBeatPipelineState,
  hasLiveEcgClock,
  resetBeatPipelineState,
  runBeatPipeline,
  type BeatPipelinePayload
} from './beatPipeline.ts';
import type { HemodynamicMetrics } from '../types';

const ctx: Worker = self as any;
let bentovAccRing: AccSamplePoint[] = [];
let workerEpoch = 0;
let failedBeats = 0;

const onRPeak = (rPeakMs: number, amp: number) => {
  ctx.postMessage({ type: 'R_PEAK_DETECTED', payload: { time: rPeakMs, amp }, epoch: workerEpoch });
};

const state = createBeatPipelineState(onRPeak);

self.onmessage = (e: MessageEvent) => {
  const { type, payload, epoch } = e.data;
  if (typeof epoch === 'number') workerEpoch = epoch;

  // --- A. MAIN PHYSICS LOOP (Unified Beat Pipeline) ---
  if (type === 'PROCESS_BEAT') {
    try {
      const output = runBeatPipeline(state, payload as BeatPipelinePayload);
      failedBeats = 0;
      ctx.postMessage({ type: 'RESULTS_READY', payload: output, epoch });
    } catch (error) {
      console.error('[BioWorker] PROCESS_BEAT error:', error);
      // Three in a row means the stored state is the problem, not the beat
      if (++failedBeats >= 3) {
        failedBeats = 0;
        resetBeatPipelineState(state, onRPeak);
      }
      // The app waits for an answer before it sends the next beat
      ctx.postMessage({ type: 'BEAT_FAILED', epoch });
    }
    return;
  }

  // --- B. CONTINUOUS ACC STREAM (arrives ahead of beat evaluation so SCG PEP is never empty) ---
  if (type === 'PROCESS_ACC') {
    if (Array.isArray(payload)) {
      for (let i = 0; i < payload.length; i++) {
        const s = payload[i];
        if (s) state.kinematic.pushSample(s.t, s.x, s.y, s.z);
      }
    }
    return;
  }

  // --- B2. OPTICAL GATE STREAM & THERMAL STATE ---
  if (type === 'PROCESS_PPG') {
    const { val, time, redness } = payload;
    state.hemo.processPPG(val, time, redness);
    return;
  }

  if (type === 'SET_OPTICAL_STATE') {
    const { thermalState, cameraState } = payload as {
      thermalState: HemodynamicMetrics['thermalState'];
      cameraState?: HemodynamicMetrics['cameraState'];
    };
    state.hemo.setThermalState(thermalState, cameraState);
    return;
  }

  // --- C. ECG STREAM (drives hardware-clocked EcgProcessor R-peaks) ---
  if (type === 'PROCESS_ECG') {
    state.lastEcgSampleWallMs = Date.now();
    if (Array.isArray(payload)) {
      for (let i = 0; i < payload.length; i++) {
        const s = payload[i];
        state.carrier.processSample(s.v, s.t);
        state.twa.processSample(s.v, s.t);
        state.zeroPoint.processSample(s.v, s.t);
        state.ecgIngestRing.push({ i: s.t, v: s.v, hwT: s.hwT });
      }
      if (state.ecgIngestRing.length > 1300) {
        state.ecgIngestRing.splice(0, state.ecgIngestRing.length - 1000);
      }
      state.ecgProc.ingest(state.ecgIngestRing);
    } else if (payload) {
      const v = payload.val ?? payload.v;
      const t = payload.time ?? payload.t;
      state.carrier.processSample(v, t);
      state.twa.processSample(v, t);
      state.zeroPoint.processSample(v, t);
      state.ecgIngestRing.push({ i: t, v, hwT: payload.hwT });
      if (state.ecgIngestRing.length > 1300) {
        state.ecgIngestRing.splice(0, state.ecgIngestRing.length - 1000);
      }
      state.ecgProc.ingest(state.ecgIngestRing);
    }
    return;
  }

  // --- D. R-PEAK BEAT NOTIFICATION ---
  if (type === 'ON_BEAT') {
    const { time, ecgVal = 1.0, source = 'BLE_HRS' } = payload;
    if (source === 'PMD_ECG' || source === 'SIM_ECG') {
      state.lastPmdRPeakMs = time;
      if (!hasLiveEcgClock(state)) {
        state.carrier.onBeat(time);
        state.zeroPoint.onBeat(time);
        state.hemo.registerRPeak(time, ecgVal);
        state.kinematic.notifyRPeak(time);
      }
    }
    // Never feed 1 Hz BLE_HRS packet arrival timestamps into SCG PEP or Optical PPG PTT (requires < 5 ms ECG R-peak clock)
    return;
  }

  // --- E. BP CALIBRATION ---
  if (type === 'SET_BP_CALIBRATION') {
    const { sys, dia, anchorPtt } = payload;
    if (sys <= 0) state.hemo.clearCalibration();
    else state.hemo.setCalibration(sys, dia, anchorPtt);
    return;
  }

  // --- E2. OFF-MAIN-THREAD BENTOV NARROWBAND ACC DSP ---
  if (type === 'PROCESS_BENTOV') {
    try {
      const { accDelta = [], windowSec = 4.0 } = payload || {};
      if (Array.isArray(accDelta) && accDelta.length > 0) {
        const lastTs = bentovAccRing.length > 0 ? bentovAccRing[bentovAccRing.length - 1].t : -Infinity;
        if (accDelta[0].t < lastTs - 2000 || (lastTs > -Infinity && accDelta[0].t > lastTs + 5000)) {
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
      ctx.postMessage({ type: 'BENTOV_READY', payload: res, epoch });
    } catch (error) {
      console.error('[BioWorker] PROCESS_BENTOV error:', error);
      resetBentovCache();
      bentovAccRing = [];
      ctx.postMessage({ type: 'BENTOV_READY', payload: EMPTY_BENTOV_ANALYSIS, epoch });
    }
    return;
  }

  // --- F. RESET ---
  if (type === 'RESET_ENGINES') {
    resetBeatPipelineState(state, onRPeak);
    resetBentovCache();
    bentovAccRing = [];
    ctx.postMessage({ type: 'BENTOV_READY', payload: EMPTY_BENTOV_ANALYSIS, epoch });
    ctx.postMessage({ type: 'RESET_COMPLETE', epoch });
  }
};

export {};
