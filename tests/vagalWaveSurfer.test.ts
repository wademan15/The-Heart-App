import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLiveBrakeState,
  computeRsa,
  detectLatestExhaleTrough
} from '../components/modules/vagalDynamicsAnalytics.ts';
import {
  DRILL_CONFIGS,
  alignPacerForCountdown,
  consumeBreathZoneLockPct,
  createWaveSurferAnimState,
  scoreBreathCatch
} from '../components/modules/vagal/waveSurferEngine.ts';

function synthRespRr(numBeats: number, baseRrMs: number, ampMs: number, periodBeats = 10): number[] {
  const rr: number[] = [];
  for (let i = 0; i < numBeats; i++) {
    // Cosine inverted so RR starts low (HR peak / inhale), climbs to RR max (HR trough / exhale) at periodBeats/2
    const phase = (2 * Math.PI * i) / periodBeats;
    rr.push(baseRrMs - ampMs * Math.cos(phase));
  }
  return rr;
}

test('detectLatestExhaleTrough fires within 1-2 beats of exhale bottom and computes accurate drop', () => {
  // 10 beats per breath, base 900 ms (~66.7 bpm), ±110 ms -> RR min 790 ms (75.95 bpm) to max 1010 ms (59.41 bpm) => ~16.5 bpm drop
  // Second exhale RR max is at index 15; passing 18 beats (just 2 beats past trough, well before next inhale peak at index 20)
  // confirms turnaround on the 3-beat smoothed series immediately.
  const rr = synthRespRr(18, 900, 110, 10);
  const ev = detectLatestExhaleTrough(rr);

  assert.ok(ev, 'Expected exhale trough to be detected within 2 beats of turnaround');
  assert.equal(ev.troughIdx, 15);
  assert.ok(ev.dropBpm >= 14 && ev.dropBpm <= 18, `Expected ~16.5 bpm drop, got ${ev.dropBpm}`);
  assert.ok(ev.exhaleDurationSec >= 3.5 && ev.exhaleDurationSec <= 6.0, `Unexpected exhaleDurationSec: ${ev.exhaleDurationSec}`);
  assert.ok(ev.signature.length > 0);
});

test('detectLatestExhaleTrough ignores flat micro-jitter RR series', () => {
  const flatJitter = Array.from({ length: 24 }, (_, i) => 900 + (i % 2 === 0 ? 4 : -4));
  const ev = detectLatestExhaleTrough(flatJitter);
  assert.equal(ev, null);
});

test('scoreBreathCatch rewards Deep Zone Lock and applies multiplier over neutral zone', () => {
  const drill = DRILL_CONFIGS.RESONANCE;
  const inZone = scoreBreathCatch({
    dropBpm: 14,
    drill,
    smoothnessPct: 82,
    cadenceLockPct: 90,
    zoneLockPct: 78,
    currentStreak: 2
  });
  const neutral = scoreBreathCatch({
    dropBpm: 14,
    drill,
    smoothnessPct: 82,
    cadenceLockPct: 90,
    zoneLockPct: 40,
    currentStreak: 2
  });

  assert.equal(inZone.caught, true);
  assert.equal(inZone.tier, 'DEEP');
  assert.equal(inZone.inZoneBonus, true);
  assert.equal(inZone.missReason, 'NONE');
  assert.equal(inZone.nextStreak, 3);
  assert.match(inZone.label, /Deep Zone Lock/);
  assert.ok(inZone.points > neutral.points, `Expected zone-locked points (${inZone.points}) > neutral (${neutral.points})`);
});

test('scoreBreathCatch flags OFF_ZONE, SHALLOW_DROP, and JITTER diagnostics accurately', () => {
  const drill = DRILL_CONFIGS.STEADY_GLIDE;

  const offZone = scoreBreathCatch({
    dropBpm: 11,
    drill,
    smoothnessPct: 80,
    cadenceLockPct: 85,
    zoneLockPct: 12,
    currentStreak: 3
  });
  assert.equal(offZone.caught, true);
  assert.equal(offZone.missReason, 'OFF_ZONE');
  assert.equal(offZone.nextStreak, 3); // preserved, not incremented
  assert.equal(offZone.tier, 'SMOOTH'); // cannot earn DEEP when off-zone
  assert.match(offZone.label, /Off Zone/);

  const shallow = scoreBreathCatch({
    dropBpm: 2.8,
    drill,
    smoothnessPct: 85,
    cadenceLockPct: 90,
    zoneLockPct: 80,
    currentStreak: 4
  });
  assert.equal(shallow.caught, false);
  assert.equal(shallow.missReason, 'SHALLOW_DROP');
  assert.equal(shallow.nextStreak, 0);
  assert.equal(shallow.points, 0);

  const jitter = scoreBreathCatch({
    dropBpm: 10,
    drill,
    smoothnessPct: 48, // below STEADY_GLIDE smoothFloor (62)
    cadenceLockPct: 85,
    zoneLockPct: 80,
    currentStreak: 4
  });
  assert.equal(jitter.caught, false);
  assert.equal(jitter.missReason, 'JITTER');
  assert.equal(jitter.nextStreak, 0);
});

test('alignPacerForCountdown lands cleanly on phase 0 after countdown and consumeBreathZoneLockPct resets accumulators', () => {
  const anim = createWaveSurferAnimState();
  const cadenceBpm = 6.0; // 10s cycle
  alignPacerForCountdown(anim, cadenceBpm, 3);

  // Advancing 3s of a 10s cycle (+0.3 phase) should wrap to ~0.0 (start of inhale)
  const landedPhase = (anim.pacerPhase + 3 / 10) % 1;
  assert.ok(Math.abs(landedPhase) < 1e-9 || Math.abs(1 - landedPhase) < 1e-9, `Expected landedPhase ~0, got ${landedPhase}`);

  anim.brakeInZoneSec = 3.2;
  anim.brakeOutZoneSec = 0.8;
  const pct = consumeBreathZoneLockPct(anim);
  assert.equal(pct, 80);
  assert.equal(anim.liveZoneLockPct, 80);
  assert.equal(anim.brakeInZoneSec, 0);
  assert.equal(anim.brakeOutZoneSec, 0);
});

test('computeLiveBrakeState detects RISING, DIPPING, and STEADY short-term RMSSD trends', () => {
  // Prior 35 beats low variability (±15 ms), recent 20 beats high variability (±115 ms) -> RISING
  const risingRr = [...synthRespRr(35, 900, 15, 10), ...synthRespRr(20, 900, 115, 10)];
  const risingState = computeLiveBrakeState(risingRr, computeRsa(risingRr), 6.0);
  assert.equal(risingState.rmssdTrend, 'RISING');
  assert.ok((risingState.rmssdDeltaPct ?? 0) >= 8);

  // Prior 35 beats high variability (±115 ms), recent 20 beats low variability (±20 ms) -> DIPPING
  const dippingRr = [...synthRespRr(35, 900, 115, 10), ...synthRespRr(20, 900, 20, 10)];
  const dippingState = computeLiveBrakeState(dippingRr, computeRsa(dippingRr), 6.0);
  assert.equal(dippingState.rmssdTrend, 'DIPPING');
  assert.ok((dippingState.rmssdDeltaPct ?? 0) <= -8);

  // Uniform variability throughout -> STEADY
  const steadyRr = synthRespRr(55, 900, 80, 10);
  const steadyState = computeLiveBrakeState(steadyRr, computeRsa(steadyRr), 6.0);
  assert.equal(steadyState.rmssdTrend, 'STEADY');
});
