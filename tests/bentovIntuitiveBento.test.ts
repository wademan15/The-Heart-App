import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBentovIntuitiveCoaching,
  computeBentovIntuitiveSummary
} from '../components/modules/bentov/bentovIntuitiveCanvas.ts';

test('computeBentovIntuitiveSummary scores chest echo clarity and sweet spot cleanly', () => {
  const idle = computeBentovIntuitiveSummary({
    hasActiveSignal: false,
    isWarmedUp: false,
    warmupLeftSec: 8,
    sqiGated: false,
    isLocked: false,
    peakFreqHz: 0,
    spectralPurity: 0,
    dynamicRmsG: 0,
    restPointsPerSec: 0,
    gainRatio: null,
    currentStreakSec: 0,
    longestLockStreakSec: 0,
    isSimulating: false
  });
  assert.equal(idle.ready, false);
  assert.equal(idle.echoClarityPct, null);
  assert.equal(idle.rhythmDisplay, '--');

  const locked = computeBentovIntuitiveSummary({
    hasActiveSignal: true,
    isWarmedUp: true,
    warmupLeftSec: 0,
    sqiGated: false,
    isLocked: true,
    peakFreqHz: 7.1,
    spectralPurity: 88,
    dynamicRmsG: 0.04,
    restPointsPerSec: 12,
    gainRatio: 1.62,
    currentStreakSec: 74,
    longestLockStreakSec: 74,
    isSimulating: true
  });
  assert.equal(locked.ready, true);
  assert.equal(locked.sweetSpotFitPct, 100);
  assert.ok((locked.echoClarityPct ?? 0) >= 85);
  assert.equal(locked.tierLabel, 'Ringing Clearly');
  assert.equal(locked.rhythmDisplay, '7.10 Hz');
  assert.equal(locked.boostDisplay, '1.62x boost');

  const motion = computeBentovIntuitiveSummary({
    hasActiveSignal: true,
    isWarmedUp: true,
    warmupLeftSec: 0,
    sqiGated: true,
    isLocked: false,
    peakFreqHz: 7.1,
    spectralPurity: 88,
    dynamicRmsG: 0.55,
    restPointsPerSec: 0,
    gainRatio: null,
    currentStreakSec: 0,
    longestLockStreakSec: 0,
    isSimulating: false
  });
  assert.equal(motion.echoClarityPct, null);
  assert.equal(motion.tierLabel, 'Too Much Motion');
});

test('buildBentovIntuitiveCoaching returns calm, emoji-free guidance across phases', () => {
  const exhale = buildBentovIntuitiveCoaching({
    hasActiveSignal: true,
    isSignalStale: false,
    isWarmedUp: true,
    warmupLeftSec: 0,
    sqiGated: false,
    sqiReason: 'NONE',
    isLocked: false,
    peakFreqHz: 7.1,
    spectralPurity: 52,
    stage: 'EXHALE_PAUSE',
    pauseDurationCap: 15,
    isConnected: false,
    isSimulating: true,
    isAccActive: true
  });
  assert.equal(exhale.tone, 'amber');
  assert.match(exhale.text, /pause|soft|Spacebar/i);
  assert.equal(/\p{Extended_Pictographic}/u.test(exhale.text), false);
});
