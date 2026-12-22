import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHvmbIntuitiveCoaching,
  computeHvmbIntuitiveSummary
} from '../components/modules/hvmb/hvmbIntuitiveCanvas.ts';

const FORBIDDEN_SYMBOLS = /[\u25CF\u25CB\u2605\u25C6\u26A1\u2713\u2192\u03A6\u0394\u00D7\u03C3]/;
const EMOJI_RE = /\p{Extended_Pictographic}/u;
const ACRONYM_RE = /\b(HVMB|SCG|ECG|HRV|SQI|QRS|PEP|LVET|ODE)\b/;

function assertPlainSafe(text: string) {
  assert.equal(FORBIDDEN_SYMBOLS.test(text), false, `Forbidden symbol in: ${text}`);
  assert.equal(EMOJI_RE.test(text), false, `Emoji in: ${text}`);
  assert.equal(ACRONYM_RE.test(text), false, `Clinical acronym leaked in: ${text}`);
  assert.equal(text.includes('->') || text.includes('<-'), false, `ASCII arrow in: ${text}`);
}

test('HVMB intuitive summary handles idle/offline, warmup, SQI gate, and live smooth flow', () => {
  const idle = computeHvmbIntuitiveSummary({
    hasActiveSignal: false,
    isWarmedUp: false,
    sqiGated: false,
    animateBeat: true,
    coherentLocked: false,
    scalarCancellationIndex: 0,
    coherenceScore: 0,
    apicalTwistDeg: 0,
    basalCoilRatio: 0,
    hasMeasuredScg: false,
    currentStreakSec: 0,
    longestHardwareStreakSec: 0,
    isRealHardware: false,
    beatsCollected: 0,
    beatsRequired: 4
  });
  assert.equal(idle.ready, false);
  assert.equal(idle.spiralFlowPct, null);
  assert.equal(idle.tierLabel, 'Ready to Explore');
  assert.equal(idle.twistDisplay, '--');

  const warmup = computeHvmbIntuitiveSummary({
    hasActiveSignal: true,
    isWarmedUp: false,
    sqiGated: false,
    animateBeat: true,
    coherentLocked: false,
    scalarCancellationIndex: 60,
    coherenceScore: 60,
    apicalTwistDeg: 14,
    basalCoilRatio: 1.0,
    hasMeasuredScg: false,
    currentStreakSec: 0,
    longestHardwareStreakSec: 0,
    isRealHardware: false,
    beatsCollected: 2,
    beatsRequired: 4
  });
  assert.equal(warmup.ready, false);
  assert.equal(warmup.spiralFlowPct, null);
  assert.equal(warmup.tierLabel, 'Warming Up');

  const gated = computeHvmbIntuitiveSummary({
    hasActiveSignal: true,
    isWarmedUp: true,
    sqiGated: true,
    animateBeat: true,
    coherentLocked: true,
    scalarCancellationIndex: 90,
    coherenceScore: 90,
    apicalTwistDeg: 16,
    basalCoilRatio: 1.0,
    hasMeasuredScg: true,
    currentStreakSec: 30,
    longestHardwareStreakSec: 60,
    isRealHardware: true,
    beatsCollected: 12,
    beatsRequired: 4
  });
  assert.equal(gated.ready, false);
  assert.equal(gated.spiralFlowPct, null);
  assert.equal(gated.tierLabel, 'Settling Motion');

  const live = computeHvmbIntuitiveSummary({
    hasActiveSignal: true,
    isWarmedUp: true,
    sqiGated: false,
    animateBeat: true,
    coherentLocked: true,
    scalarCancellationIndex: 88,
    coherenceScore: 90,
    apicalTwistDeg: 16.5,
    basalCoilRatio: 1.02,
    hasMeasuredScg: true,
    currentStreakSec: 95,
    longestHardwareStreakSec: 120,
    isRealHardware: true,
    beatsCollected: 20,
    beatsRequired: 4
  });
  assert.equal(live.ready, true);
  assert.ok(live.spiralFlowPct !== null && live.spiralFlowPct >= 80 && live.spiralFlowPct <= 100);
  assert.equal(live.tierLabel, 'Smooth Spiral');
  assert.equal(live.streakDisplay, '1m 35s');

  for (const s of [idle, warmup, gated, live]) {
    assertPlainSafe(s.tierLabel);
    assertPlainSafe(s.twistDisplay);
    assertPlainSafe(s.twistSub);
    assertPlainSafe(s.streakDisplay);
    assertPlainSafe(s.streakSub);
  }
});

test('HVMB intuitive coaching uses plain language across all states', () => {
  const cases = [
    buildHvmbIntuitiveCoaching({
      hasActiveSignal: false,
      isWarmedUp: false,
      sqiGated: false,
      sqiReason: 'NONE',
      beatsCollected: 0,
      beatsRequired: 4,
      beatsRemaining: 4,
      explodeRatio: 0,
      segmentFocus: 'ALL',
      animateBeat: true,
      mobiusState: 'CALIBRATING',
      apicalTwistDeg: 0,
      scalarCancellationIndex: 0,
      activeStageLabel: 'Squeeze'
    }),
    buildHvmbIntuitiveCoaching({
      hasActiveSignal: true,
      isWarmedUp: true,
      sqiGated: true,
      sqiReason: 'EXCESSIVE_MOTION',
      beatsCollected: 8,
      beatsRequired: 4,
      beatsRemaining: 0,
      explodeRatio: 0,
      segmentFocus: 'ALL',
      animateBeat: true,
      mobiusState: 'COILED_FLOW',
      apicalTwistDeg: 15,
      scalarCancellationIndex: 70,
      activeStageLabel: 'Refill'
    }),
    buildHvmbIntuitiveCoaching({
      hasActiveSignal: true,
      isWarmedUp: true,
      sqiGated: false,
      sqiReason: 'NONE',
      beatsCollected: 12,
      beatsRequired: 4,
      beatsRemaining: 0,
      explodeRatio: 0.9,
      segmentFocus: 'ALL',
      animateBeat: true,
      mobiusState: 'PHASE_CONJUGATE',
      apicalTwistDeg: 16,
      scalarCancellationIndex: 92,
      activeStageLabel: 'Peak Squeeze'
    }),
    buildHvmbIntuitiveCoaching({
      hasActiveSignal: true,
      isWarmedUp: true,
      sqiGated: false,
      sqiReason: 'NONE',
      beatsCollected: 12,
      beatsRequired: 4,
      beatsRemaining: 0,
      explodeRatio: 0,
      segmentFocus: 'SEPTUM',
      animateBeat: true,
      mobiusState: 'PHASE_CONJUGATE',
      apicalTwistDeg: 16,
      scalarCancellationIndex: 92,
      activeStageLabel: 'Peak Squeeze'
    })
  ];

  for (const c of cases) {
    assert.ok(c.text.length > 15);
    assertPlainSafe(c.text);
  }
});
