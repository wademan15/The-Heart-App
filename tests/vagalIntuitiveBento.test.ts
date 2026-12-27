import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIntuitiveLiveCoachingLine,
  computeCalmReservePct,
  computeDialPhaseReadout,
  computeRecentHrSwing,
  extractRecentBreathDrops
} from '../components/modules/vagal/vagalIntuitiveCanvas.ts';
import { computeLiveBrakeState, computeRsa } from '../components/modules/vagalDynamicsAnalytics.ts';
import type { LinkedPacerState } from '../services/vagal_dynamicsDsp.ts';

function synthRespRr(numBeats: number, baseRrMs: number, ampMs: number, periodBeats = 10): number[] {
  const rr: number[] = [];
  for (let i = 0; i < numBeats; i++) {
    const phase = (2 * Math.PI * i) / periodBeats;
    rr.push(baseRrMs - ampMs * Math.cos(phase));
  }
  return rr;
}

test('computeCalmReservePct gates warmup/disconnected signals and scales monotonically with RMSSD', () => {
  assert.equal(computeCalmReservePct(45, 5, false), null);
  assert.equal(computeCalmReservePct(0, 5, true), null);
  assert.equal(computeCalmReservePct(-10, 0, true), null);

  const low = computeCalmReservePct(15, 2.0, true);
  const mid = computeCalmReservePct(45, 5.0, true);
  const high = computeCalmReservePct(110, 12.0, true);

  assert.ok(low !== null && mid !== null && high !== null);
  assert.ok(low >= 5 && high <= 99);
  assert.ok(low < mid && mid < high, `Expected low (${low}) < mid (${mid}) < high (${high})`);

  // Kiviniemi V_index ACh saturation blending protects high-vagal-tone reserve when RMSSD plateaus
  const flattenedRmssd = computeCalmReservePct(34, 4.0, true);
  const saturatedBoosted = computeCalmReservePct(34, 4.0, true, { vIndex: 8.9, satRatio: 0.85 });
  assert.ok(
    flattenedRmssd !== null && saturatedBoosted !== null && saturatedBoosted > flattenedRmssd,
    `Expected high-tone saturation V_index reserve (${saturatedBoosted}) > compressed RMSSD (${flattenedRmssd})`
  );
});

test('extractRecentBreathDrops detects up to 4 real RSA exhale troughs and filters flat micro-jitter', () => {
  // 55 beats @ 10 beats/breath = 5 full cycles -> 4-5 confirmed troughs (~16.5 bpm swing)
  const rr = synthRespRr(55, 900, 110, 10);
  const drops = extractRecentBreathDrops(rr, 12.0, 4);

  assert.equal(drops.length, 4, `Expected 4 capped recent breath drops, got ${drops.length}`);
  for (const d of drops) {
    assert.ok(d.dropBpm >= 14 && d.dropBpm <= 19, `Unexpected dropBpm: ${d.dropBpm}`);
    assert.equal(d.isDeep, true);
  }
  // Chronological order guaranteed
  for (let i = 1; i < drops.length; i++) {
    assert.ok(drops[i].troughIdx > drops[i - 1].troughIdx);
  }

  const flatJitter = Array.from({ length: 32 }, (_, i) => 900 + (i % 2 === 0 ? 4 : -4));
  assert.deepEqual(extractRecentBreathDrops(flatJitter, 12.0, 4), []);
});

test('computeDialPhaseReadout reports accurate paced inhale/exhale countdown and unpaced/countdown fallbacks', () => {
  const rr = synthRespRr(24, 900, 100, 10);
  const rsa = computeRsa(rr);
  const liveBrake = computeLiveBrakeState(rr, rsa, 6.0, 24);

  const countdown = computeDialPhaseReadout(null, liveBrake, 6.0, 0.4, 'COUNTDOWN', 2.4);
  assert.equal(countdown.phaseLabel, 'STARTING IN 3s');
  assert.equal(countdown.secLeft, 3);
  assert.equal(countdown.isPaced, true);

  const pacedInhale: LinkedPacerState = {
    phase01: 0.2,
    inhaleRatio: 0.4,
    rateBpm: 6.0, // 10s cycle -> 4s inhale -> 0.2 remaining = 2.0s
    isExhale: false,
    volume01: 0.5,
    phaseLabel: 'Inhale',
    source: 'PROPS'
  };
  const inReadout = computeDialPhaseReadout(pacedInhale, liveBrake, 6.0, 0.4, 'PLAYING', 0);
  assert.equal(inReadout.isExhale, false);
  assert.equal(inReadout.phaseLabel, 'PACED INHALE');
  assert.equal(inReadout.secLeft, 2.0);
  assert.equal(inReadout.isPaced, true);

  const pacedExhale: LinkedPacerState = {
    phase01: 0.65,
    inhaleRatio: 0.4,
    rateBpm: 6.0, // 10s cycle -> 0.35 remaining = 3.5s
    isExhale: true,
    volume01: 0.5,
    phaseLabel: 'Exhale',
    source: 'PROPS'
  };
  const exReadout = computeDialPhaseReadout(pacedExhale, liveBrake, 6.0, 0.4, 'PLAYING', 0);
  assert.equal(exReadout.isExhale, true);
  assert.equal(exReadout.phaseLabel, 'PACED EXHALE');
  assert.equal(exReadout.secLeft, 3.5);

  const freeReadout = computeDialPhaseReadout(null, liveBrake, 6.0, 0.45, 'FREE_SURF', 0, 0.5);
  assert.equal(freeReadout.isPaced, false);
  assert.ok(freeReadout.phaseLabel === 'EXHALE BRAKE' || freeReadout.phaseLabel === 'INHALE RISE');
});

test('computeRecentHrSwing gates stale/warming buffers and reports exact peak-to-low swing', () => {
  const rr = synthRespRr(24, 900, 110, 10);
  const rsa = computeRsa(rr);
  const liveBrake = computeLiveBrakeState(rr, rsa, 6.0, 24);

  const shortRr = [900, 910, 895];
  const shortBrake = computeLiveBrakeState(shortRr, computeRsa(shortRr), 6.0, 3);
  assert.equal(computeRecentHrSwing(rr, liveBrake, false), null);
  assert.equal(computeRecentHrSwing(shortRr, shortBrake, true), null);

  const swing = computeRecentHrSwing(rr, liveBrake, true);
  assert.ok(swing !== null);
  assert.ok(swing.peakHr > swing.lowHr, `Expected peakHr (${swing.peakHr}) > lowHr (${swing.lowHr})`);
  assert.ok(swing.dropBpm >= 14 && swing.dropBpm <= 19, `Expected ~16.5 bpm swing, got ${swing.dropBpm}`);
});

test('buildIntuitiveLiveCoachingLine emits plain-English guidance across all live states', () => {
  const base = {
    signalNoisy: false,
    isSignalStale: false,
    hasFreshSignal: true,
    isWarmingUp: false,
    gameMode: 'FREE_SURF' as const,
    countdownSec: 0,
    dropBpm: 2,
    minDropBpm: 5.5,
    deepDropBpm: 12
  };

  assert.equal(buildIntuitiveLiveCoachingLine({ ...base, signalNoisy: true }).tone, 'amber');
  assert.equal(buildIntuitiveLiveCoachingLine({ ...base, isSignalStale: true }).tone, 'neutral');
  assert.equal(buildIntuitiveLiveCoachingLine({ ...base, isWarmingUp: true }).tone, 'neutral');
  assert.match(buildIntuitiveLiveCoachingLine(base).text, /barely slowing on exhale/i);
  assert.match(buildIntuitiveLiveCoachingLine({ ...base, dropBpm: 8 }).text, /calming brake is engaging/i);
  assert.match(buildIntuitiveLiveCoachingLine({ ...base, dropBpm: 24 }).text, /Strong calming reflex/i);
  assert.match(buildIntuitiveLiveCoachingLine({ ...base, gameMode: 'PLAYING' }).text, /shaded calm zone/i);
});
