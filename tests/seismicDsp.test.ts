import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_SEISMIC_RECORDS,
  SEISMIC_ENS_POINTS,
  SEISMIC_ENS_PRE_MS,
  SEISMIC_ENS_STEP_MS,
  SEISMIC_LIVE_TRACE_COLS,
  SEISMIC_LIVE_WINDOW_SEC,
  SEISMIC_MODEL_EMD_MS,
  SeismicAnalyzer,
  type SeismicRawSnapshot,
  buildSeismicLut,
  computeEnsembleConsistency,
  computeWeisslerLvetWindow,
  detectScgFiducials,
  evaluateSeismicState,
  formatSeismicCsv,
  mergeSeismicRecord,
  resolveSeismicProvenance,
  zeroPhaseBandpass,
  type AccSample
} from '../services/seismicDsp.ts';
import { BioSimEngine, SIM_PRESET_PROFILES } from '../services/simulationEngine.ts';
import { withSeed } from './helpers/seededRandom.ts';

interface SynthScgOptions {
  fsHz: number;
  durationSec: number;
  bpm: number;
  pepMs?: number;
  ivctMs?: number;
  lvetMs?: number;
  unitScale?: 1 | 1000;
  motionAmpG?: number;
  startMs?: number;
}

/**
 * Generates deterministic synthetic dorso-ventral SCG with known MC, AO, and AC
 * valve bursts plus gravity offset and slow respiratory baseline wander.
 */
function synthScgStream(opts: SynthScgOptions): { samples: AccSample[]; rPeaksMs: number[]; aoTimesMs: number[] } {
  const {
    fsHz,
    durationSec,
    bpm,
    pepMs = 95,
    ivctMs = 45,
    lvetMs = 290,
    unitScale = 1,
    motionAmpG = 0,
    startMs = 1_730_000_000_000
  } = opts;

  const n = Math.floor(fsHz * durationSec);
  const dtMs = 1000 / fsHz;
  const rrMs = 60000 / bpm;

  const rPeaksMs: number[] = [];
  const aoTimesMs: number[] = [];
  for (let r = startMs + 600; r < startMs + durationSec * 1000 - 700; r += rrMs) {
    rPeaksMs.push(r);
    aoTimesMs.push(r + pepMs);
  }

  const samples: AccSample[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const tMs = startMs + i * dtMs;
    const tSec = (tMs - startMs) / 1000;

    // Gravity + slow 0.15 Hz breathing baseline
    let zG = 0.08 + 0.008 * Math.sin(2 * Math.PI * 0.15 * tSec);

    if (motionAmpG > 0) {
      zG += motionAmpG * Math.sin(2 * Math.PI * 1.4 * tSec) + motionAmpG * 0.6 * Math.cos(2 * Math.PI * 2.3 * tSec);
    }

    // Add MC (-ivctMs), AO (0 ms), AC (+lvetMs) crisp valve bursts (26-34 Hz)
    for (let b = 0; b < aoTimesMs.length; b++) {
      const aoT = aoTimesMs[b];
      const dtAo = tMs - aoT;
      if (Math.abs(dtAo) < 420) {
        // MC burst (mitral closure)
        const dMc = dtAo + ivctMs;
        if (Math.abs(dMc) < 28) {
          zG += 0.014 * Math.exp(-(dMc * dMc) / (2 * 6.5 * 6.5)) * Math.cos((2 * Math.PI * 26 * dMc) / 1000);
        }
        // AO burst (dominant aortic opening)
        if (Math.abs(dtAo) < 35) {
          zG += 0.032 * Math.exp(-(dtAo * dtAo) / (2 * 7.5 * 7.5)) * Math.cos((2 * Math.PI * 28 * dtAo) / 1000);
        }
        // AC burst (aortic closure)
        const dAc = dtAo - lvetMs;
        if (Math.abs(dAc) < 30) {
          zG += 0.015 * Math.exp(-(dAc * dAc) / (2 * 7.0 * 7.0)) * Math.cos((2 * Math.PI * 32 * dAc) / 1000);
        }
      }
    }

    samples[i] = {
      t: tMs,
      x: 0.02 * unitScale,
      y: 0.99 * unitScale,
      z: zG * unitScale
    };
  }

  return { samples, rPeaksMs, aoTimesMs };
}

test('zeroPhaseBandpass strips DC and 0.2 Hz breathing drift with zero timing shift on a 28 Hz burst', () => {
  const fs = 200;
  const n = 800; // 4 seconds
  const peakIdx = 400;
  const src = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const tSec = i / fs;
    const dSec = (i - peakIdx) / fs;
    const dcAndBreath = 0.95 + 0.12 * Math.sin(2 * Math.PI * 0.2 * tSec);
    const burst = 0.04 * Math.exp(-(dSec * dSec) / (2 * 0.012 * 0.012)) * Math.cos(2 * Math.PI * 28 * dSec);
    src[i] = dcAndBreath + burst;
  }

  const bp = zeroPhaseBandpass(src, fs, 5, 45);
  // Check baseline far from burst is near zero
  assert.ok(Math.abs(bp[120]) < 0.002, `expected breath drift removed, got ${bp[120]}`);
  // Check peak stays locked at exact peakIdx (zero phase lag)
  let bestI = 0;
  let bestV = 0;
  for (let i = 360; i <= 440; i++) {
    if (Math.abs(bp[i]) > bestV) {
      bestV = Math.abs(bp[i]);
      bestI = i;
    }
  }
  assert.equal(bestI, peakIdx, `zero-phase peak shifted to ${bestI} instead of ${peakIdx}`);
  assert.ok(bestV > 0.025, `burst amplitude attenuated excessively: ${bestV}`);
});

test('computeWeisslerLvetWindow adapts accurately from bradycardia to tachycardia', () => {
  const rest = computeWeisslerLvetWindow(60);
  assert.ok(rest.expectedMs >= 300 && rest.expectedMs <= 320, `rest expected=${rest.expectedMs}`);
  assert.ok(rest.loMs <= 290 && rest.hiMs >= 320);

  // At 130 bpm, Weissler LVET ~ 192 ms; window MUST include 192 ms (old fixed 220 ms lower bound missed it)
  const fast = computeWeisslerLvetWindow(130);
  assert.ok(fast.expectedMs >= 180 && fast.expectedMs <= 205, `fast expected=${fast.expectedMs}`);
  assert.ok(fast.loMs <= 185 && fast.hiMs >= 210, `fast window=[${fast.loMs}, ${fast.hiMs}]`);
});

test('SeismicAnalyzer extracts accurate VBR, stillness, consistency, IVCT, LVET, and BPM at 60 bpm and 115 bpm', () => {
  // 60 bpm resting SCG
  const { samples } = synthScgStream({ fsHz: 200, durationSec: 12, bpm: 60, ivctMs: 45, lvetMs: 290 });
  const an = new SeismicAnalyzer();
  const ing = an.ingest(samples);
  assert.equal(ing.added, samples.length);
  an.updateSpectrogram(1);
  const snap = an.updateEnsemble('TEMPLATE', null);

  assert.equal(snap.hasData, true);
  assert.equal(snap.bandSupported, true);
  assert.equal(snap.valveReady, true);
  assert.ok(Math.abs(snap.fs - 200) < 3, `fs=${snap.fs}`);
  assert.ok(snap.valveIndex > 0.5, `valveIndex=${snap.valveIndex}`);
  assert.ok(snap.stillness >= 50, `stillness=${snap.stillness}`);
  assert.ok(snap.consistency >= 85, `consistency=${snap.consistency}`);
  assert.ok(snap.bpm !== null && Math.abs(snap.bpm - 60) <= 2, `bpm=${snap.bpm}`);
  assert.ok(snap.ivctMs !== null && Math.abs(snap.ivctMs - 45) <= 10, `ivctMs=${snap.ivctMs}`);
  assert.ok(snap.lvetMs !== null && Math.abs(snap.lvetMs - 290) <= 10, `lvetMs=${snap.lvetMs}`);
  assert.equal(snap.pepMs, snap.ivctMs! + SEISMIC_MODEL_EMD_MS);
  assert.ok(snap.pepLvetRatio !== null && snap.pepLvetRatio > 0.2 && snap.pepLvetRatio < 0.4);

  // 115 bpm elevated HR SCG with shorter physiological LVET (215 ms)
  const fastStream = synthScgStream({ fsHz: 200, durationSec: 10, bpm: 115, ivctMs: 40, lvetMs: 215 });
  const anFast = new SeismicAnalyzer();
  anFast.ingest(fastStream.samples);
  anFast.updateSpectrogram(1);
  const snapFast = anFast.updateEnsemble('TEMPLATE', null);
  assert.ok(snapFast.bpm !== null && Math.abs(snapFast.bpm - 115) <= 3, `fast bpm=${snapFast.bpm}`);
  assert.ok(snapFast.lvetMs !== null && Math.abs(snapFast.lvetMs - 215) <= 15, `fast lvetMs=${snapFast.lvetMs}`);
});

test('ECG-Gated mode accurately measures R->AO PEP and recomputes true ensemble consistency', () => {
  const { samples, rPeaksMs } = synthScgStream({
    fsHz: 200,
    durationSec: 12,
    bpm: 64,
    pepMs: 95,
    ivctMs: 45,
    lvetMs: 285
  });
  const an = new SeismicAnalyzer();
  an.ingest(samples);
  an.updateSpectrogram(1);
  const snap = an.updateEnsemble('ECG_GATED', rPeaksMs);

  assert.equal(snap.detectionMode, 'ECG_GATED');
  assert.equal(snap.ecgGatedReady, true);
  assert.ok(snap.pepMs !== null && Math.abs(snap.pepMs - 95) <= 10, `ecg pepMs=${snap.pepMs}`);
  assert.ok(snap.lvetMs !== null && Math.abs(snap.lvetMs - 285) <= 10, `ecg lvetMs=${snap.lvetMs}`);
  assert.ok(snap.consistency >= 85, `ecg consistency must be recomputed on R-locked traces, got ${snap.consistency}`);
  assert.ok(snap.beats >= 8, `beats=${snap.beats}`);
});

test('SeismicAnalyzer handles mG vs G scaling, deduplication, empty-buffer reset, and backward clock jumps', () => {
  const gStream = synthScgStream({ fsHz: 200, durationSec: 8, bpm: 62, unitScale: 1 });
  const mgStream = synthScgStream({ fsHz: 200, durationSec: 8, bpm: 62, unitScale: 1000 });

  const anG = new SeismicAnalyzer();
  anG.ingest(gStream.samples);
  anG.updateSpectrogram(1);
  const sG = anG.updateEnsemble('TEMPLATE', null);

  const anMg = new SeismicAnalyzer();
  anMg.ingest(mgStream.samples);
  // Re-ingesting identical buffer should add 0 duplicates
  const dup = anMg.ingest(mgStream.samples);
  assert.equal(dup.added, 0);
  anMg.updateSpectrogram(1);
  const sMg = anMg.updateEnsemble('TEMPLATE', null);

  assert.ok(Math.abs(sG.stillness - sMg.stillness) <= 1, `G=${sG.stillness}, mG=${sMg.stillness}`);
  assert.ok(Math.abs(sG.valveIndex - sMg.valveIndex) < 0.02);

  // Empty buffer must reset completely (no stale spectrogram/ensemble left behind)
  const cleared = anG.ingest([]);
  assert.equal(cleared.wasReset, true);
  assert.equal(anG.colCount, 0);
  assert.equal(anG.snapshot.hasData, false);

  // Backward timestamp jump (e.g. switching sensor/simulator) resets cleanly instead of deadlocking
  const streamA = synthScgStream({ fsHz: 200, durationSec: 4, bpm: 60, startMs: 1_730_005_000_000 });
  const streamB = synthScgStream({ fsHz: 200, durationSec: 6, bpm: 70, startMs: 1_730_000_000_000 });
  anG.ingest(streamA.samples);
  const jumped = anG.ingest(streamB.samples);
  assert.equal(jumped.wasReset, true);
  assert.equal(jumped.added, streamB.samples.length);
  anG.updateSpectrogram(1);
  const sB = anG.updateEnsemble('TEMPLATE', null);
  assert.equal(sB.hasData, true);
  assert.ok(sB.bpm !== null && Math.abs(sB.bpm - 70) <= 3, `post-jump bpm=${sB.bpm}`);
});

test('Low ACC rate (50 Hz), motion artifact, warmup, and SQI gates enforce honest states and suppress fiducials', () => {
  // 1. Low ACC sample rate (50 Hz -> Nyquist 25 Hz < 100 Hz requirement)
  const lowRate = synthScgStream({ fsHz: 50, durationSec: 10, bpm: 60 });
  const anLow = new SeismicAnalyzer();
  anLow.ingest(lowRate.samples);
  anLow.updateSpectrogram(1);
  const sLow = anLow.updateEnsemble('TEMPLATE', null);
  const provLive = resolveSeismicProvenance({
    hasAccData: true,
    isConnected: true,
    isSimulating: false,
    isAccActive: true,
    lastSampleWallMs: 1000,
    nowWallMs: 1200
  });
  const evalLow = evaluateSeismicState(sLow, provLive);
  assert.equal(sLow.bandSupported, false);
  assert.equal(evalLow.opState, 'LOW_RATE');
  assert.equal(evalLow.canPersistNow, false);

  // 2. Motion artifact (high motion RMS -> stillness < 35%) suppresses fiducials
  const noisy = synthScgStream({ fsHz: 200, durationSec: 10, bpm: 65, motionAmpG: 0.22 });
  const anNoisy = new SeismicAnalyzer();
  anNoisy.ingest(noisy.samples);
  anNoisy.updateSpectrogram(1);
  const sNoisy = anNoisy.updateEnsemble('TEMPLATE', null);
  const evalNoisy = evaluateSeismicState(sNoisy, provLive);
  assert.equal(evalNoisy.opState, 'MOTION_ARTIFACT');
  assert.equal(evalNoisy.fiducialsValid, false);
  assert.equal(evalNoisy.snapshot.ivctMs, null);
  assert.equal(evalNoisy.snapshot.lvetMs, null);
  assert.equal(evalNoisy.snapshot.pepMs, null);
  assert.equal(evalNoisy.streakEligible, false);

  // 3. Warmup (< 4 beats aligned)
  const short = synthScgStream({ fsHz: 200, durationSec: 2.8, bpm: 60 });
  const anShort = new SeismicAnalyzer();
  anShort.ingest(short.samples);
  anShort.updateSpectrogram(1);
  const sShort = anShort.updateEnsemble('TEMPLATE', null);
  const evalWarm = evaluateSeismicState(sShort, provLive);
  assert.equal(evalWarm.opState, 'WARMUP');
  assert.equal(evalWarm.fiducialsValid, false);
  assert.ok(evalWarm.warmupProgress < 1);

  // 4. SQI gate (epochRejected or artifactRate > 0.20)
  const clean = synthScgStream({ fsHz: 200, durationSec: 10, bpm: 62 });
  const anClean = new SeismicAnalyzer();
  anClean.ingest(clean.samples);
  anClean.updateSpectrogram(1);
  const sClean = anClean.updateEnsemble('TEMPLATE', null);

  const provSqi = resolveSeismicProvenance({
    hasAccData: true,
    isConnected: true,
    isSimulating: false,
    epochRejected: false,
    artifactRate: 0.25,
    lastSampleWallMs: 1000,
    nowWallMs: 1200
  });
  const evalSqi = evaluateSeismicState(sClean, provSqi);
  assert.equal(provSqi.isSqiGated, true);
  assert.equal(provSqi.canPersistRecords, false);
  assert.equal(evalSqi.opState, 'SQI_GATED');
  assert.equal(evalSqi.fiducialsValid, false);
  assert.equal(evalSqi.snapshot.lvetMs, null);
  assert.equal(evalSqi.streakEligible, false);

  // 5. epochRejected alone (with artifactRate = 0) also activates SQI gate
  const provRej = resolveSeismicProvenance({
    hasAccData: true,
    isConnected: true,
    isSimulating: false,
    epochRejected: true,
    artifactRate: 0,
    lastSampleWallMs: 1000,
    nowWallMs: 1200
  });
  const evalRej = evaluateSeismicState(sClean, provRej);
  assert.equal(provRej.isSqiGated, true);
  assert.equal(evalRej.opState, 'SQI_GATED');
  assert.equal(evalRej.canPersistNow, false);

  // 6. VBR sharply separates clean valve bursts from low-frequency somatic motion
  assert.ok(sClean.valveIndex > sNoisy.valveIndex + 0.35, `clean=${sClean.valveIndex}, noisy=${sNoisy.valveIndex}`);
});

test('Provenance matrix NEVER marks simulated or unverified data as MEASURED and blocks demo persistence', () => {
  // Demo Simulator
  const simProv = resolveSeismicProvenance({
    hasAccData: true,
    isConnected: false,
    isSimulating: true,
    isAccActive: true,
    lastSampleWallMs: 5000,
    nowWallMs: 5100
  });
  assert.equal(simProv.sourceMode, 'DEMO_SIMULATOR');
  assert.equal(simProv.accProvenance, 'MODEL');
  assert.equal(simProv.ecgGatedPepProvenance, 'MODEL');
  assert.equal(simProv.canPersistRecords, false);

  // Disconnected
  const discProv = resolveSeismicProvenance({
    hasAccData: false,
    isConnected: false,
    isSimulating: false,
    lastSampleWallMs: 0,
    nowWallMs: 5100
  });
  assert.equal(discProv.sourceMode, 'DISCONNECTED');
  assert.equal(discProv.canPersistRecords, false);

  // Unverified (when optional App.tsx props are omitted)
  const unvProv = resolveSeismicProvenance({
    hasAccData: true,
    lastSampleWallMs: 5000,
    nowWallMs: 5100
  });
  assert.equal(unvProv.sourceMode, 'UNVERIFIED_ACC');
  assert.equal(unvProv.accProvenance, 'MODEL');
  assert.equal(unvProv.canPersistRecords, false);

  // Verified Live Polar H10 Hardware
  const hwProv = resolveSeismicProvenance({
    hasAccData: true,
    isConnected: true,
    isSimulating: false,
    isAccActive: true,
    epochRejected: false,
    artifactRate: 0.02,
    lastSampleWallMs: 5000,
    nowWallMs: 5200
  });
  assert.equal(hwProv.sourceMode, 'LIVE_POLAR_H10_ACC');
  assert.equal(hwProv.accProvenance, 'MEASURED');
  assert.equal(hwProv.ecgGatedPepProvenance, 'MEASURED');
  assert.equal(hwProv.templatePepProvenance, 'MODEL');
  assert.equal(hwProv.canPersistRecords, true);

  // Stale stream (> 5000 ms) blocks persistence even on hardware
  const staleProv = resolveSeismicProvenance({
    hasAccData: true,
    isConnected: true,
    isSimulating: false,
    isAccActive: true,
    lastSampleWallMs: 1000,
    nowWallMs: 7000
  });
  assert.equal(staleProv.isStale, true);
  assert.equal(staleProv.canPersistRecords, false);
});

test('fillLiveWindow, LUTs, record merging guard, and CSV export behave cleanly', () => {
  const { samples } = synthScgStream({ fsHz: 200, durationSec: 6, bpm: 60 });
  const an = new SeismicAnalyzer();
  an.ingest(samples);

  const scgOut = new Float32Array(SEISMIC_LIVE_TRACE_COLS);
  const envOut = new Float32Array(SEISMIC_LIVE_TRACE_COLS);
  const res = an.fillLiveWindow(an.getLatestStreamMs() - 200, SEISMIC_LIVE_WINDOW_SEC, scgOut, envOut);
  assert.equal(res.validStart, 0);
  assert.ok(res.maxAbsMg > 5, `expected live SCG signal in mG, got ${res.maxAbsMg}`);
  assert.ok(res.maxEnvMg > 1, `expected live valve envelope in mG, got ${res.maxEnvMg}`);

  // Dark and Light LUTs
  const darkLut = buildSeismicLut(true);
  const lightLut = buildSeismicLut(false);
  assert.equal(darkLut.length, 64);
  assert.equal(lightLut.length, 64);
  assert.notEqual(darkLut[0], lightLut[0]);

  // Ensemble consistency helper
  const wave = new Float32Array([0, 1, 0, -1, 0, 1]);
  assert.equal(computeEnsembleConsistency([wave, wave], wave), 100);

  // Hardware-only record merge rejects demo writes
  const blocked = mergeSeismicRecord(
    EMPTY_SEISMIC_RECORDS,
    { valvePct: 82, consistency: 91, streakSec: 45, cleanTickDeltaSec: 1 },
    false
  );
  assert.equal(blocked.changed, false);
  assert.equal(blocked.next.bestValvePct, 0);

  const allowed = mergeSeismicRecord(
    EMPTY_SEISMIC_RECORDS,
    { valvePct: 82, consistency: 91, streakSec: 45, cleanTickDeltaSec: 1 },
    true
  );
  assert.equal(allowed.changed, true);
  assert.equal(allowed.next.bestValvePct, 82);
  assert.equal(allowed.next.longestStillStreakSec, 45);

  // CSV output includes source provenance & gating mode
  const csv = formatSeismicCsv(
    [
      {
        tMs: 1_730_000_000_000,
        valvePct: 74,
        stillness: 88,
        consistency: 92,
        ivctMs: 44,
        lvetMs: 292,
        pepMs: 96,
        pepLvetRatio: 0.329,
        bpm: 61
      }
    ],
    'LIVE_POLAR_H10_ACC',
    'ECG_GATED'
  );
  assert.ok(csv.includes('LIVE_POLAR_H10_ACC,ECG_GATED,74,88,92,44,292,96,0.329,61'));
});

/** Feeds `sampleAt` through the analyzer like the screen does and returns every reading after `fromMs`. */
function readingsOver(
  seconds: number,
  sampleAt: (tMs: number) => { x: number; y: number; z: number; rPeak: boolean },
  fromMs = 25_000
): SeismicRawSnapshot[] {
  const start = 1_730_000_000_000;
  const an = new SeismicAnalyzer();
  const rPeaks: number[] = [];
  const out: SeismicRawSnapshot[] = [];
  let batch: AccSample[] = [];
  for (let i = 0; i < seconds * 200; i++) {
    const tMs = i * 5;
    const { x, y, z, rPeak } = sampleAt(tMs);
    if (rPeak) rPeaks.push(start + tMs);
    batch.push({ t: start + tMs, x, y, z });
    if (batch.length < 100) continue;
    an.ingest(batch);
    an.updateSpectrogram(1);
    const snap = an.updateEnsemble('ECG_GATED', rPeaks.filter(r => r > start + tMs - 32_000));
    if (tMs > fromMs) out.push(snap);
    batch = [];
  }
  return out;
}

const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];

/** A minute of a demo heart with its ECG, seen by the analyzer every half second. */
function demoReadings(preset: keyof typeof SIM_PRESET_PROFILES, seed: number, fromMs?: number): SeismicRawSnapshot[] {
  return withSeed(seed, () => {
    const heart = new BioSimEngine(200, preset);
    let phase = 0;
    return readingsOver(60, () => {
      const s = heart.nextSample(1 / 200);
      const rPeak = phase < 0 && s.phase >= 0 && phase > -1.5;
      phase = s.phase;
      return { ...s.acc, rPeak };
    }, fromMs);
  });
}

test('a steady heart keeps steady readings, wherever in the beat and the breath they are taken', () => {
  for (const preset of ['RESONANCE_FLOW', 'VAGAL_RECOVERY', 'SYMPATHETIC_SURGE'] as const) {
    for (const seed of [1, 2, 3]) {
      const snaps = demoReadings(preset, seed);
      const name = `${preset} ${seed}`;
      const sharp = snaps.map(s => 100 * s.valveIndex);
      const still = snaps.map(s => s.stillness);
      const squeeze = snaps.flatMap(s => (s.lvetMs === null ? [] : [s.lvetMs]));
      const real = snaps.flatMap(s => (s.bpm === null ? [] : [413 - 1.7 * s.bpm]));
      assert.ok(spread(sharp) < 25, `${name}: tap sharpness moves by ${spread(sharp).toFixed(0)}`);
      assert.ok(spread(still) <= 10 && middle(still) >= 88, `${name}: stillness ${Math.min(...still)}..${Math.max(...still)}`);
      // The closing tap of the tense heart is faint: found once, it does not come and go
      const gone = snaps.filter((s, i) => i > 0 && s.lvetMs === null && snaps[i - 1].lvetMs !== null).length;
      assert.equal(gone, 0, `${name}: the closing valve was lost ${gone} times`);
      assert.ok(squeeze.length > snaps.length / 2, `${name}: squeeze timed in ${squeeze.length} of ${snaps.length}`);
      // It has a trough of nearly its height 15 ms before the peak: never swap one for the other
      assert.ok(spread(squeeze) < 10, `${name}: squeeze time moves by ${spread(squeeze)} ms`);
      assert.ok(Math.abs(middle(squeeze) - middle(real)) <= 6, `${name}: squeeze ${middle(squeeze)} ms, really ${middle(real)}`);
    }
  }
});

test('the mitral valve is timed at its own tap, not at the edge of the search', () => {
  // The demo hearts close it 34 ms after the QRS starts and open the aortic valve one PEP after it
  for (const preset of Object.keys(SIM_PRESET_PROFILES) as (keyof typeof SIM_PRESET_PROFILES)[]) {
    const snaps = demoReadings(preset, 4);
    const found = snaps.flatMap(s => (s.ivctMs === null ? [] : [s.ivctMs]));
    const real = SIM_PRESET_PROFILES[preset].pepMs - 34;
    // A healthy heart lands in the norm: the ratio counts from the start of the QRS, not from the R peak
    const ratio = middle(snaps.flatMap(s => (s.pepLvetRatio === null ? [] : [s.pepLvetRatio])));
    assert.ok(ratio >= 0.28 && ratio <= 0.4, `${preset}: PEP/LVET ${ratio}`);
    assert.ok(found.length > 35, `${preset}: found ${found.length} times`);
    assert.ok(Math.abs(middle(found) - real) <= 4, `${preset}: ${middle(found)} ms, really ${real}`);
  }
  // An opening tap alone: the flank of it, 20 ms earlier, is no mitral valve
  const alone = readingsOver(40, tMs => {
    const a = (tMs % 960) - 95;
    const tap = 0.024 * Math.exp(-(a * a) / (2 * 11 * 11)) * Math.cos((2 * Math.PI * 28 * a) / 1000);
    return { x: 0.02, y: 0.99, z: tap, rPeak: tMs % 960 === 0 };
  });
  assert.ok(alone.every(s => s.markers.ao !== null && s.markers.mc === null && s.ivctMs === null));
});

test('tap sharpness is right from the first beats on, and nothing is shown before them', () => {
  for (const preset of ['RESONANCE_FLOW', 'VAGAL_RECOVERY', 'SYMPATHETIC_SURGE'] as const) {
    const snaps = demoReadings(preset, 5, 0);
    const known = snaps.filter(s => s.ensemble !== null);
    assert.ok(snaps.indexOf(known[0]) <= 13, `${preset}: first beat shape after ${snaps.indexOf(known[0]) / 2} s`);
    // A sway on another axis is no beat: only the ECG's own beats count while it runs
    assert.ok(known.every(s => s.ecgGatedReady && s.beats >= 4), preset);
    const sharp = known.map(s => 100 * s.valveIndex);
    const early = sharp.slice(0, 20);
    assert.ok(Math.min(...early) > middle(sharp) - 15, `${preset}: ${early.map(v => v.toFixed(0))} then ${middle(sharp)}`);
  }
});

test('an ECG that has just started is waited for, one that never finds a beat is not', () => {
  const { samples } = synthScgStream({ fsHz: 200, durationSec: 12, bpm: 72 });
  const after = (seconds: number, rPeaks: number[] | null) => {
    const an = new SeismicAnalyzer();
    an.ingest(samples.slice(0, seconds * 200));
    an.updateSpectrogram(1);
    return an.updateEnsemble('ECG_GATED', rPeaks);
  };
  const waiting = after(6, []);
  assert.equal(waiting.ensemble, null);
  assert.equal(waiting.beats, 0);
  assert.notEqual(after(6, null).ensemble, null, 'without an ECG the chest is all there is');
  assert.notEqual(after(12, []).ensemble, null, 'a dead ECG does not keep the chest waiting');
});

test('a valve that was clearly found needs less proof to stay, at the same spot only', () => {
  const ring = (centerMs: number, height: number) => (k: number) => {
    const d = k * SEISMIC_ENS_STEP_MS - SEISMIC_ENS_PRE_MS - centerMs;
    return height * Math.exp(-(d * d) / (2 * 8 * 8)) * Math.cos((2 * Math.PI * 30 * d) / 1000);
  };
  const closingAt = Math.round((300 + SEISMIC_ENS_PRE_MS) / SEISMIC_ENS_STEP_MS);
  const closing = (heightSe: number, before: number | null) => {
    const opens = ring(0, 20);
    const closes = ring(300, heightSe);
    const ensemble = Float32Array.from({ length: SEISMIC_ENS_POINTS }, (_, k) => opens(k) + closes(k));
    const evidence = {
      standardError: new Float32Array(SEISMIC_ENS_POINTS).fill(1),
      selfAligned: false,
      before: { mc: null, ao: null, ac: before }
    };
    return detectScgFiducials(ensemble, 66, 'ECG_GATED', 95, evidence).markers.ac;
  };
  assert.equal(closing(6, null), closingAt);
  assert.equal(closing(4, null), null, 'four standard errors do not prove a new valve');
  assert.equal(closing(4, closingAt + 1), closingAt);
  assert.equal(closing(4, closingAt + 8), null, 'another place is another valve');
  assert.equal(closing(2.6, closingAt), null, 'gone is gone');
});

test('sensor noise makes the taps read less sharp, and a deep breath is not movement', () => {
  const taps = (noiseMg: number, breathG: number) => {
    let seed = 11;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const noise = () => (noiseMg / 1000) * Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
    const tap = (d: number, hz: number, widthMs: number) =>
      Math.exp(-(d * d) / (2 * widthMs * widthMs)) * Math.cos((2 * Math.PI * hz * d) / 1000);
    return readingsOver(45, tMs => {
      const a = tMs % 960;
      const breath = Math.sin((2 * Math.PI * tMs) / 4000);
      return {
        x: 0.02 + breathG * breath + noise(),
        y: 0.99 + noise(),
        z: 0.024 * (tap(a - 95, 28, 9) + 0.4 * tap(a - 390, 34, 8)) + 0.4 * breathG * breath + noise(),
        rPeak: a === 0
      };
    });
  };
  const clean = taps(0.5, 0);
  const noisy = taps(6, 0);
  const sharpness = (snaps: SeismicRawSnapshot[]) => middle(snaps.map(s => 100 * s.valveIndex));
  assert.ok(sharpness(noisy) < sharpness(clean) - 10, `clean ${sharpness(clean)}, noisy ${sharpness(noisy)}`);

  // Fifteen breaths a minute that tilt the strap by five degrees
  const breathing = taps(0.5, 0.09);
  assert.ok(Math.min(...breathing.map(s => s.stillness)) >= 95, `stillness ${breathing.map(s => s.stillness)}`);
  assert.ok(Math.abs(sharpness(breathing) - sharpness(clean)) < 12, `${sharpness(breathing)} against ${sharpness(clean)}`);
});
