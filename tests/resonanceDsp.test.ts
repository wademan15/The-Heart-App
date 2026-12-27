import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RESONANCE_SIGNAL_STALE_MS,
  RESONANCE_STEPS,
  buildProfileFromSweep,
  buildRefineSteps,
  diffNewRrIntervals,
  evaluateResonanceGate,
  evaluateResonanceStep,
  pacedBreathVolumeAt,
  profileToCurveDisplaySteps,
  resampleBeatsToUniformHr,
  rescoreResonanceSteps,
  resolveLinkedBreathPacer,
  resolveResonanceProvenance,
  resolveSecondaryRespRate,
  settleMsFor,
  type Beat,
  type ResonanceStepResult
} from '../services/resonanceDsp.ts';
import {
  clearPersonalResonanceProfile,
  getPersonalResonanceProfile,
  savePersonalResonanceProfile,
  subscribePersonalResonanceProfile
} from '../services/resonanceProfileStore.ts';
import type { DockedBreathSnapshot } from '../services/breathSessionBridge.ts';

function synthBeatTrain(
  breathBpm: number,
  durationSec: number,
  swingBpm: number,
  meanHr = 64,
  phaseOffsetRad = 0.6
): Beat[] {
  const beats: Beat[] = [];
  const freqHz = breathBpm / 60;
  let tMs = 0;
  const endMs = durationSec * 1000;
  while (tMs < endMs) {
    const tSec = tMs / 1000;
    const hr = meanHr + (swingBpm / 2) * Math.sin(2 * Math.PI * freqHz * tSec + phaseOffsetRad);
    const rr = 60000 / Math.max(40, hr);
    tMs += rr;
    if (tMs <= endMs) {
      beats.push({ t: tMs, rr });
    }
  }
  return beats;
}

test('diffNewRrIntervals handles empty-buffer reset, growth, and rolling-buffer shift', () => {
  assert.deepEqual(diffNewRrIntervals([850, 860, 870], []), { fresh: [], reset: true });
  assert.deepEqual(diffNewRrIntervals([], []), { fresh: [], reset: false });

  const same = [900, 910, 920];
  assert.deepEqual(diffNewRrIntervals(same, same), { fresh: [], reset: false });

  assert.deepEqual(diffNewRrIntervals([800, 810, 820], [800, 810, 820, 830, 840]), {
    fresh: [830, 840],
    reset: false
  });

  // Fixed-capacity rolling buffer shifted left by 2 beats
  const prev = [800, 810, 820, 830, 840, 850];
  const next = [820, 830, 840, 850, 860, 870];
  assert.deepEqual(diffNewRrIntervals(prev, next), { fresh: [860, 870], reset: false });
});

test('evaluateResonanceGate blocks demo, disconnected, tainted, and SQI-noisy persistence', () => {
  const simGate = evaluateResonanceGate({
    beatsCount: 60,
    elapsedSinceLastBeatMs: 500,
    isSimulating: true,
    isConnected: true
  });
  assert.equal(simGate.canPersistHardware, false);
  assert.equal(simGate.persistenceBlockReason, 'SIMULATING');
  assert.equal(simGate.directProvenance, 'MODEL');

  const discGate = evaluateResonanceGate({
    beatsCount: 60,
    elapsedSinceLastBeatMs: 500,
    isSimulating: false,
    isConnected: false
  });
  assert.equal(discGate.canPersistHardware, false);
  assert.equal(discGate.persistenceBlockReason, 'DISCONNECTED');
  assert.equal(discGate.directProvenance, 'MODEL');

  const taintedGate = evaluateResonanceGate({
    beatsCount: 60,
    elapsedSinceLastBeatMs: 500,
    isSimulating: false,
    isConnected: true,
    sweepTainted: true
  });
  assert.equal(taintedGate.canPersistHardware, false);
  assert.equal(taintedGate.persistenceBlockReason, 'TAINTED_SWEEP');

  const sqiGate = evaluateResonanceGate({
    beatsCount: 60,
    elapsedSinceLastBeatMs: 500,
    isSimulating: false,
    isConnected: true,
    artifactRate: 0.25
  });
  assert.equal(sqiGate.signalNoisy, true);
  assert.equal(sqiGate.canPersistHardware, false);
  assert.equal(sqiGate.persistenceBlockReason, 'SQI_GATED');

  const diagFallbackGate = evaluateResonanceGate({
    beatsCount: 60,
    elapsedSinceLastBeatMs: 500,
    isSimulating: false,
    isConnected: true,
    diagnosticsValidEpochPct: 74
  });
  assert.equal(diagFallbackGate.signalNoisy, true);
  assert.ok(Math.abs(diagFallbackGate.effectiveArtifactRate - 0.26) < 1e-6);

  const staleGate = evaluateResonanceGate({
    beatsCount: 40,
    elapsedSinceLastBeatMs: RESONANCE_SIGNAL_STALE_MS + 500,
    isSimulating: false,
    isConnected: true
  });
  assert.equal(staleGate.isSignalFresh, false);

  const cleanHardware = evaluateResonanceGate({
    beatsCount: 60,
    elapsedSinceLastBeatMs: 600,
    isSimulating: false,
    isConnected: true,
    artifactRate: 0.04
  });
  assert.equal(cleanHardware.isSignalFresh, true);
  assert.equal(cleanHardware.signalNoisy, false);
  assert.equal(cleanHardware.canPersistHardware, true);
  assert.equal(cleanHardware.directProvenance, 'MEASURED');
  assert.equal(resolveResonanceProvenance('DIRECT_SIGNAL', true, false), 'MEASURED');
  assert.equal(resolveResonanceProvenance('DIRECT_SIGNAL', true, true), 'MODEL');
  assert.equal(resolveResonanceProvenance('MODEL', true, false), 'MODEL');
  assert.equal(resolveResonanceProvenance('EXPLORATORY', true, false), 'EXPLORATORY');
});

test('resolveLinkedBreathPacer unifies bridge and App props with zero competing pacer', () => {
  assert.equal(
    resolveLinkedBreathPacer({ bridgeSnap: null, isPacerRunning: false }),
    null
  );

  const runningBridge: DockedBreathSnapshot = {
    mode: 'STANDARD',
    modeLabel: 'Standard',
    isRunning: true,
    phaseLabel: 'Exhale',
    orbScale: 0.64,
    progress: 0.5,
    timeText: '3.0s',
    metaText: '5.5/m',
    rateBpm: 5.5,
    accentHex: '#10b981',
    sessionRemainingSec: null,
    fadeFactor: 1,
    onToggleRun: null
  };
  const fromBridge = resolveLinkedBreathPacer({ bridgeSnap: runningBridge });
  assert.notEqual(fromBridge, null);
  assert.equal(fromBridge?.source, 'BRIDGE');
  assert.equal(fromBridge?.phase, 'EXHALE');
  assert.equal(fromBridge?.rateBpm, 5.5);
  assert.ok(Math.abs((fromBridge?.volume01 ?? 0) - 0.5) < 1e-6);

  const fromProps = resolveLinkedBreathPacer({
    bridgeSnap: null,
    isPacerRunning: true,
    pacerState: { phase: 'Inhale', progress: 1, timeLeft: 0, totalProgress: 0.4 },
    breathConfig: { inhale: 4, holdIn: 0, exhale: 6, holdOut: 0 }
  });
  assert.notEqual(fromProps, null);
  assert.equal(fromProps?.source, 'PROPS');
  assert.equal(fromProps?.phase, 'INHALE');
  assert.equal(fromProps?.rateBpm, 6.0);
  assert.ok(Math.abs((fromProps?.volume01 ?? 0) - 1.0) < 1e-6);
});

test('pacedBreathVolumeAt respects both 50/50 and 40/60 inhale-exhale ratios', () => {
  const evenPeak = pacedBreathVolumeAt(5.0, 6.0, 0.5);
  assert.ok(evenPeak.volume01 > 0.99);

  // 6 BPM = 10 s cycle; 40/60 (inhaleFrac = 0.4) reaches full lung volume at 4.0 s
  const asymInhaleEnd = pacedBreathVolumeAt(3.99, 6.0, 0.4);
  const asymExhaleMid = pacedBreathVolumeAt(7.0, 6.0, 0.4);
  assert.equal(asymInhaleEnd.phase, 'INHALE');
  assert.ok(asymInhaleEnd.volume01 > 0.99);
  assert.equal(asymExhaleMid.phase, 'EXHALE');
  assert.ok(Math.abs(asymExhaleMid.volume01 - 0.5) < 0.02);
});

test('evaluateResonanceStep enforces SQI downtime gate and rescoreResonanceSteps locates resonance peak', () => {
  const stepSec = 120;
  const windowMs = stepSec * 1000 - settleMsFor(stepSec);
  const trueRf = 5.75;

  // Build synthetic sweep across RESONANCE_STEPS + refine steps where amplitude peaks at 5.75 BPM
  const makeStep = (freq: number, pass: 'sweep' | 'refine'): ResonanceStepResult => {
    const detune = Math.abs(freq - trueRf);
    const swingBpm = Math.max(4, 18 - detune * 7.5);
    const beats = synthBeatTrain(freq, windowMs / 1000, swingBpm);
    const ev = evaluateResonanceStep(beats, freq, windowMs, 0);
    return {
      frequency: freq,
      pass,
      analysis: ev.analysis,
      valid: ev.valid,
      retried: false,
      sqiRejectedFrac: ev.sqiRejectedFrac,
      score: 0
    };
  };

  const coarse = RESONANCE_STEPS.map(f => makeStep(f, 'sweep'));
  const coarseScored = rescoreResonanceSteps(coarse);
  assert.notEqual(coarseScored.outcome, null);
  assert.ok(
    coarseScored.outcome!.best === 6.0 || coarseScored.outcome!.best === 5.5,
    `Expected coarse peak near 5.75, got ${coarseScored.outcome!.best}`
  );

  const refineQueue = buildRefineSteps(
    coarseScored.outcome!.best,
    new Set(coarse.map(c => c.frequency))
  );
  assert.equal(refineQueue.length, 2);

  const full = [...coarse, ...refineQueue.map(q => makeStep(q.frequency, 'refine'))];
  const finalScored = rescoreResonanceSteps(full);
  assert.notEqual(finalScored.outcome, null);
  assert.ok(
    Math.abs(finalScored.outcome!.refined - trueRf) <= 0.15,
    `Expected refined RF near ${trueRf}, got ${finalScored.outcome!.refined}`
  );
  assert.ok(finalScored.outcome!.confidence > 0.6);

  // SQI downtime > 35% must invalidate step even if accepted beats look clean
  const cleanBeats = synthBeatTrain(6.0, windowMs / 1000, 14);
  const sqiRejectedStep = evaluateResonanceStep(cleanBeats, 6.0, windowMs, windowMs * 0.45);
  assert.equal(sqiRejectedStep.valid, false);
  assert.ok(sqiRejectedStep.sqiRejectedFrac > 0.35);
});

test('buildProfileFromSweep syncs bidirectionally with resonanceProfileStore and maps to display curve', () => {
  clearPersonalResonanceProfile();
  let observedRate: number | null = null;
  const unsub = subscribePersonalResonanceProfile(p => {
    observedRate = p ? p.rateBpm : null;
  });

  const stepSec = 60;
  const windowMs = stepSec * 1000 - settleMsFor(stepSec);
  const steps: ResonanceStepResult[] = [6.5, 6.0, 5.5].map(f => {
    const swing = f === 5.5 ? 16 : 10;
    const ev = evaluateResonanceStep(synthBeatTrain(f, windowMs / 1000, swing), f, windowMs, 0);
    return {
      frequency: f,
      pass: 'sweep',
      analysis: ev.analysis,
      valid: ev.valid,
      retried: false,
      sqiRejectedFrac: 0,
      score: 0
    };
  });

  const { list, outcome } = rescoreResonanceSteps(steps);
  assert.notEqual(outcome, null);

  const payload = buildProfileFromSweep(outcome!, list, 0.6, 1700000000000);
  const saved = savePersonalResonanceProfile(payload);
  assert.notEqual(saved, null);
  assert.equal(observedRate, outcome!.refined);
  assert.equal(getPersonalResonanceProfile()?.source, 'RESONANCE_TUNER');

  const curvePts = profileToCurveDisplaySteps(saved);
  assert.equal(curvePts.length, 3);
  assert.ok(curvePts.some(p => p.isBest));
  assert.ok(curvePts.every(p => p.score >= 0 && p.score <= 1));

  unsub();
  clearPersonalResonanceProfile();
});

test('resampleBeatsToUniformHr smooths beats cleanly and isolates post-dropout contiguous suffix', () => {
  const preDrop = synthBeatTrain(6.0, 12, 12, 66);
  // Insert a 6 s dropout gap then 18 s of clean beats
  const postDrop = synthBeatTrain(6.0, 18, 12, 66).map(b => ({ t: b.t + 18000, rr: b.rr }));
  const combined = [...preDrop, ...postDrop];
  const endMs = combined[combined.length - 1].t;

  const series = resampleBeatsToUniformHr(combined, endMs, 45, 4);
  assert.equal(series.hr.length, 45 * 4 + 1);
  assert.ok(series.validCount >= 60, `Expected >=60 valid 4 Hz samples, got ${series.validCount}`);
  assert.equal(series.lastValidMs, endMs);

  // Verify valid mask is strictly a single contiguous block (zero interior holes)
  let transitions = 0;
  for (let i = 1; i < series.valid.length; i++) {
    if (series.valid[i] !== series.valid[i - 1]) transitions++;
  }
  assert.ok(transitions <= 2, `Expected single contiguous valid run, got ${transitions} transitions`);
  assert.ok(series.minHr >= 50 && series.maxHr <= 80);
});

test('resolveSecondaryRespRate prioritizes live chest ACC over single-lead QRS EDR', () => {
  assert.deepEqual(resolveSecondaryRespRate(5.8, true, 6.2), {
    bpm: 5.8,
    source: 'CHEST_ACC'
  });
  assert.deepEqual(resolveSecondaryRespRate(5.8, false, 6.2), {
    bpm: 6.2,
    source: 'ECG_EDR'
  });
  assert.deepEqual(resolveSecondaryRespRate(0, true, 1.5), {
    bpm: null,
    source: null
  });
});

test('the scan is sure of a clear peak and unsure of a flat curve', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const normal = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
  const windowMs = 120_000 - settleMsFor(120);

  // Every breath swings the heart by its own amount, a quarter more or less than the last
  const scan = (swingAt: (rate: number) => number) => {
    const steps = RESONANCE_STEPS.map((frequency): ResonanceStepResult => {
      const beats: Beat[] = [];
      let breath = -1;
      let swing = 0;
      for (let t = 0; t < windowMs; ) {
        const phase = (t * frequency) / 60_000;
        if (Math.floor(phase) !== breath) {
          breath = Math.floor(phase);
          swing = Math.max(1, swingAt(frequency) * (1 + 0.25 * normal()));
        }
        const rr = 60_000 / (64 + (swing / 2) * Math.sin(2 * Math.PI * phase) + 0.6 * normal());
        t += rr;
        beats.push({ t, rr });
      }
      return { frequency, pass: 'sweep', retried: false, score: 0, ...evaluateResonanceStep(beats, frequency, windowMs) };
    });
    return rescoreResonanceSteps(steps).outcome!;
  };
  const middleOf = (swingAt: (rate: number) => number) => {
    const runs = Array.from({ length: 15 }, () => scan(swingAt));
    for (const o of runs) assert.ok(o.low <= o.refined && o.refined <= o.high);
    return {
      confidence: runs.map(o => o.confidence).sort((a, b) => a - b)[7],
      width: runs.map(o => o.high - o.low).sort((a, b) => a - b)[7]
    };
  };

  const clear = middleOf(rate => 18 * Math.exp(-((rate - 5.7) ** 2) / 1.28));
  const flat = middleOf(() => 12);
  assert.ok(clear.confidence > 0.85 && clear.width < 0.8, `clear peak: ${clear.confidence}, ${clear.width} wide`);
  assert.ok(flat.confidence < 0.5 && flat.width > 1.5, `flat curve: ${flat.confidence}, ${flat.width} wide`);
});
