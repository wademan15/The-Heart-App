import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTrialTrendPoints,
  computeExhaleVsInhaleComparison,
  computeMaiaCalibration,
  computeSchandryAccuracy,
  computeWhiteheadDelayPlan,
  computeWhiteheadSdt,
  countNewRrAdditions,
  evaluateInteroPersistenceGuard,
  evaluateInteroSqi,
  evaluateRespiratoryGate,
  filterPersistableTrials,
  inverseNormalCdf,
  normalCdf,
  summarizeSchandryTrials,
  type SchandryTrial,
  type WhiteheadTrial
} from '../services/interoception_labDsp.ts';

test('countNewRrAdditions tracks growing buffers, sliding ring caps, duplicates, constant simulator RR, and empty resets', () => {
  // Growing array
  const grown = countNewRrAdditions([800, 810, 820, 830], 4, [800, 810, 820, 830, 840, 850], 1700);
  assert.deepEqual(grown, { added: 2, reset: false });

  // Duplicate snapshot yields 0
  const dup = countNewRrAdditions([800, 810, 820, 830, 840, 850], 6, [800, 810, 820, 830, 840, 850], 200);
  assert.deepEqual(dup, { added: 0, reset: false });

  // Fixed-capacity sliding window shifted by 2 beats
  const prev = [800, 812, 825, 839, 851, 864, 878, 890];
  const shifted = [825, 839, 851, 864, 878, 890, 902, 915];
  const slide = countNewRrAdditions(prev, 8, shifted, 1800);
  assert.deepEqual(slide, { added: 2, reset: false });

  // Constant-RR simulator stream advances cleanly by elapsedMs
  const flat = Array.from({ length: 12 }, () => 900);
  const sim = countNewRrAdditions(flat, 12, flat, 1800);
  assert.deepEqual(sim, { added: 2, reset: false });

  // Empty buffer triggers reset
  const emptied = countNewRrAdditions(prev, 8, [], 500);
  assert.deepEqual(emptied, { added: 0, reset: true });

  // Shorter buffer triggers reset without bogus count
  const shortened = countNewRrAdditions(prev, 8, [850, 860, 870], 900);
  assert.deepEqual(shortened, { added: 0, reset: true });
});

test('evaluateRespiratoryGate strictly enforces Exhale-Gated HEP trial start and tone firing', () => {
  // 1. Exhale-Gated ON with NO breath source MUST block both trial start and firing
  const blockedNoSource = evaluateRespiratoryGate({
    exhaleGatedEnabled: true,
    dockedBreath: null,
    isPacerRunning: false,
    pacerPhase: null,
    arxRespSplit: null
  });
  assert.equal(blockedNoSource.hasBreathSource, false);
  assert.equal(blockedNoSource.canStartTrial, false);
  assert.equal(blockedNoSource.canFireNow, false);
  assert.equal(blockedNoSource.blockReason, 'NO_BREATH_SOURCE');

  // 2. Exhale-Gated ON with Pacer in INHALE allows entering trial wait, but strictly blocks firing
  const inhaleHold = evaluateRespiratoryGate({
    exhaleGatedEnabled: true,
    dockedBreath: { isRunning: true, phaseLabel: 'Inhale' },
    isPacerRunning: true,
    pacerPhase: 'Inhale',
    arxRespSplit: null
  });
  assert.equal(inhaleHold.hasBreathSource, true);
  assert.equal(inhaleHold.breathSourceKind, 'PACER');
  assert.equal(inhaleHold.respPhase, 'INHALE');
  assert.equal(inhaleHold.isExhaleWindow, false);
  assert.equal(inhaleHold.canStartTrial, true);
  assert.equal(inhaleHold.canFireNow, false);
  assert.equal(inhaleHold.blockReason, 'AWAITING_EXHALE');

  // 3. Exhale-Gated ON with Pacer in EXHALE permits firing
  const exhaleOpen = evaluateRespiratoryGate({
    exhaleGatedEnabled: true,
    dockedBreath: { isRunning: true, phaseLabel: 'Exhale' },
    isPacerRunning: true,
    pacerPhase: 'Exhale',
    arxRespSplit: null
  });
  assert.equal(exhaleOpen.hasBreathSource, true);
  assert.equal(exhaleOpen.respPhase, 'EXHALE');
  assert.equal(exhaleOpen.isExhaleWindow, true);
  assert.equal(exhaleOpen.canStartTrial, true);
  assert.equal(exhaleOpen.canFireNow, true);
  assert.equal(exhaleOpen.blockReason, 'NONE');

  // 4. Optional pacerState prop fallback works when dockedBreath is null
  const propFallback = evaluateRespiratoryGate({
    exhaleGatedEnabled: true,
    dockedBreath: null,
    isPacerRunning: true,
    pacerPhase: 'Exhale',
    arxRespSplit: null
  });
  assert.equal(propFallback.breathSourceKind, 'PACER');
  assert.equal(propFallback.canFireNow, true);

  // 5. Polar ACC / ARX respiratory split gating works for EARLY_EXPIRATION_PEAK vs INSPIRATION_GATED
  const arxExhale = evaluateRespiratoryGate({
    exhaleGatedEnabled: true,
    dockedBreath: null,
    arxRespSplit: { ready: true, gatingWindow: 'EARLY_EXPIRATION_PEAK' }
  });
  assert.equal(arxExhale.breathSourceKind, 'ARX_ACC');
  assert.equal(arxExhale.canFireNow, true);

  const arxInhale = evaluateRespiratoryGate({
    exhaleGatedEnabled: true,
    dockedBreath: null,
    arxRespSplit: { ready: true, gatingWindow: 'INSPIRATION_GATED' }
  });
  assert.equal(arxInhale.breathSourceKind, 'ARX_ACC');
  assert.equal(arxInhale.canFireNow, false);
  assert.equal(arxInhale.blockReason, 'AWAITING_EXHALE');

  // 6. Exhale-Gated OFF permits start and immediate firing regardless of breath source
  const ungated = evaluateRespiratoryGate({
    exhaleGatedEnabled: false,
    dockedBreath: null,
    arxRespSplit: null
  });
  assert.equal(ungated.canStartTrial, true);
  assert.equal(ungated.canFireNow, true);
  assert.equal(ungated.blockReason, 'NONE');
});

test('evaluateInteroPersistenceGuard & filterPersistableTrials block demo, disconnected, and noisy SQI persistence', () => {
  assert.deepEqual(
    evaluateInteroPersistenceGuard({
      isSimulating: true,
      isConnected: true,
      hasLiveSignal: true,
      sqiDegraded: false
    }),
    { allowed: false, reason: 'SIMULATING' }
  );

  assert.deepEqual(
    evaluateInteroPersistenceGuard({
      isSimulating: false,
      isConnected: false,
      hasLiveSignal: true,
      sqiDegraded: false
    }),
    { allowed: false, reason: 'DISCONNECTED' }
  );

  assert.deepEqual(
    evaluateInteroPersistenceGuard({
      isSimulating: false,
      isConnected: true,
      hasLiveSignal: false,
      sqiDegraded: false
    }),
    { allowed: false, reason: 'NO_SIGNAL' }
  );

  assert.deepEqual(
    evaluateInteroPersistenceGuard({
      isSimulating: false,
      isConnected: true,
      hasLiveSignal: true,
      sqiDegraded: true
    }),
    { allowed: false, reason: 'NOISY_SQI' }
  );

  assert.deepEqual(
    evaluateInteroPersistenceGuard({
      isSimulating: false,
      isConnected: true,
      hasLiveSignal: true,
      sqiDegraded: false
    }),
    { allowed: true, reason: 'OK' }
  );

  // Mixed session list MUST strip demo & SQI-flagged records before writing to localStorage
  const mixed: SchandryTrial[] = [
    {
      id: 1,
      durationSec: 25,
      actualBeats: 26,
      countedBeats: 25,
      accuracy: 0.962,
      biasBeats: -1,
      meanCoherence: 78,
      timestamp: 1000,
      origin: 'HARDWARE'
    },
    {
      id: 2,
      durationSec: 25,
      actualBeats: 25,
      countedBeats: 25,
      accuracy: 1,
      biasBeats: 0,
      meanCoherence: 90,
      timestamp: 2000,
      origin: 'DEMO',
      isDemo: true
    },
    {
      id: 3,
      durationSec: 25,
      actualBeats: 28,
      countedBeats: 20,
      accuracy: 0.714,
      biasBeats: -8,
      meanCoherence: 40,
      timestamp: 3000,
      origin: 'SQI_UNSAVED',
      sqiFlagged: true
    }
  ];
  const clean = filterPersistableTrials(mixed);
  assert.equal(clean.length, 1);
  assert.equal(clean[0].id, 1);
});

test('evaluateInteroSqi honors epochRejected, >20% artifactRate, and sanitizerReport fallback', () => {
  assert.equal(evaluateInteroSqi({ epochRejected: true, artifactRate: 0.05 }).isDegraded, true);
  assert.equal(evaluateInteroSqi({ epochRejected: false, artifactRate: 0.25 }).isDegraded, true);
  assert.equal(evaluateInteroSqi({ epochRejected: false, artifactRate: 0.19 }).isDegraded, false);
  assert.equal(
    evaluateInteroSqi({ sanitizerReport: { epochRejected: false, validEpochPct: 74 } }).isDegraded,
    true
  );
  assert.equal(
    evaluateInteroSqi({ sanitizerReport: { epochRejected: false, validEpochPct: 92 } }).isDegraded,
    false
  );
});

test('inverseNormalCdf, normalCdf, and computeWhiteheadSdt match Signal Detection Theory invariants', () => {
  assert.ok(Math.abs(inverseNormalCdf(0.5)) < 1e-8);
  assert.ok(Math.abs(inverseNormalCdf(0.975) - 1.95996398) < 1e-5);
  assert.ok(Math.abs(inverseNormalCdf(0.1) + inverseNormalCdf(0.9)) < 1e-8);
  assert.ok(Math.abs(normalCdf(1.96) - 0.975) < 5e-4);

  // Too few trials returns null
  assert.equal(computeWhiteheadSdt([]), null);

  // High-discrimination balanced sequence (8/8 correct)
  const perfectTrials: WhiteheadTrial[] = Array.from({ length: 8 }, (_, i) => {
    const cond = i % 2 === 0 ? 'SYNC_200' : 'DELAY_500';
    return {
      id: i + 1,
      condition: cond,
      response: cond,
      correct: true,
      delayMs: cond === 'SYNC_200' ? 200 : 500,
      meanCoherence: 70,
      timestamp: 1000 + i
    };
  });
  const sdtPerfect = computeWhiteheadSdt(perfectTrials);
  assert.notEqual(sdtPerfect, null);
  assert.ok(sdtPerfect!.dPrime > 2.0, `Expected strong positive d', got ${sdtPerfect!.dPrime}`);
  assert.ok(Math.abs(sdtPerfect!.criterionC) < 1e-6);
  assert.equal(sdtPerfect!.accuracyPct, 100);
  assert.ok(sdtPerfect!.aboveChanceP < 0.05);

  // Always answering SYNC_200 yields negative criterion c and d' = 0
  const biasedSync: WhiteheadTrial[] = Array.from({ length: 8 }, (_, i) => {
    const cond = i % 2 === 0 ? 'SYNC_200' : 'DELAY_500';
    return {
      id: i + 1,
      condition: cond,
      response: 'SYNC_200',
      correct: cond === 'SYNC_200',
      delayMs: cond === 'SYNC_200' ? 200 : 500,
      meanCoherence: 60,
      timestamp: 1000 + i
    };
  });
  const sdtBiased = computeWhiteheadSdt(biasedSync);
  assert.notEqual(sdtBiased, null);
  assert.equal(sdtBiased!.dPrime, 0);
  assert.ok(sdtBiased!.criterionC < -0.5, `Expected negative c for Sync bias, got ${sdtBiased!.criterionC}`);
});

test('computeWhiteheadDelayPlan clamps elevated HR diastole below next R-peak and flags overlap risk', () => {
  const resting = computeWhiteheadDelayPlan(65);
  assert.equal(resting.syncDelayMs, 200);
  assert.equal(resting.delayedMs, 500);
  assert.equal(resting.isHighHrClamped, false);
  assert.equal(resting.isOverlapRisk, false);

  const fast = computeWhiteheadDelayPlan(100); // RR = 600 ms
  assert.equal(fast.isHighHrClamped, true);
  assert.ok(fast.delayedMs >= 320 && fast.delayedMs < fast.rrMs * 0.75);
  assert.equal(fast.isOverlapRisk, false);

  const veryFast = computeWhiteheadDelayPlan(145); // RR = 414 ms
  assert.equal(veryFast.isHighHrClamped, true);
  assert.equal(veryFast.isOverlapRisk, true);
  assert.ok(veryFast.delayedMs < veryFast.rrMs * 0.75, 'Delayed tone must stay before next R-peak');
});

test('Schandry accuracy, exhale vs inhale comparison, MAIA calibration, and trend builder produce exact values', () => {
  assert.deepEqual(computeSchandryAccuracy(25, 25), { accuracy: 1, biasBeats: 0 });
  assert.deepEqual(computeSchandryAccuracy(25, 20), { accuracy: 0.8, biasBeats: -5 });
  assert.deepEqual(computeSchandryAccuracy(20, 45), { accuracy: 0, biasBeats: 25 });

  const schTrials: SchandryTrial[] = [
    {
      id: 2,
      durationSec: 25,
      actualBeats: 25,
      countedBeats: 24,
      accuracy: 0.96,
      biasBeats: -1,
      meanCoherence: 80,
      timestamp: 2000,
      exhaleGated: true,
      exhaleBeatRatio: 0.65
    },
    {
      id: 1,
      durationSec: 25,
      actualBeats: 25,
      countedBeats: 18,
      accuracy: 0.72,
      biasBeats: -7,
      meanCoherence: 55,
      timestamp: 1000,
      exhaleGated: false,
      exhaleBeatRatio: 0.35
    }
  ];

  const summary = summarizeSchandryTrials(schTrials);
  assert.equal(summary.count, 2);
  assert.equal(summary.meanAccPct, 84);
  assert.equal(summary.bestAccPct, 96);
  assert.equal(summary.meanBiasBeats, -4);

  const exhComp = computeExhaleVsInhaleComparison(schTrials, []);
  assert.equal(exhComp.exhaleSchAcc, 96);
  assert.equal(exhComp.inhaleSchAcc, 72);
  assert.equal(exhComp.exhaleAdvantageSch, 24);

  const maia = computeMaiaCalibration({ noticing: 4, attention: 4, trusting: 4 }, schTrials);
  assert.equal(maia.sensibilityPct, 80);
  assert.equal(maia.empiricalIaccPct, 84);
  assert.equal(maia.alignment, 'CALIBRATED');

  const trend = buildTrialTrendPoints(schTrials, [], 'SCHANDRY');
  assert.equal(trend.length, 2);
  // Chronological oldest -> newest
  assert.equal(trend[0].valuePct, 72);
  assert.equal(trend[1].valuePct, 96);
  assert.equal(trend[1].exhaleGated, true);
});
