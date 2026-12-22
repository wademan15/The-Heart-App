import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHeartDnaIntuitiveCoaching,
  computeHeartDnaIntuitiveSummary
} from '../components/modules/heartDna/heartDnaIntuitiveCanvas.ts';

const FORBIDDEN_SYMBOLS = /[\u25CF\u25CB\u2605\u25C6\u26A1\u2713\u2192\u03A6\u0394\u00D7\u03C3]/;
const EMOJI_RE = /\p{Extended_Pictographic}/u;
const ACRONYM_RE = /\b(HRV|PSD|FFT|SNR|SQI|dB|Hz|Phi)\b/;

function assertPlainSafe(text: string) {
  assert.equal(FORBIDDEN_SYMBOLS.test(text), false, `Forbidden symbol in: ${text}`);
  assert.equal(EMOJI_RE.test(text), false, `Emoji in: ${text}`);
  assert.equal(ACRONYM_RE.test(text), false, `Clinical acronym leaked in: ${text}`);
  assert.equal(text.includes('->') || text.includes('<-'), false, `ASCII arrow in: ${text}`);
}

test('HeartDNA intuitive summary covers idle, warmup, SQI gate, and live harmonic modes', () => {
  const idle = computeHeartDnaIntuitiveSummary({
    isReady: false,
    readinessState: 'WAITING',
    warmupPct: 0,
    sqiGated: false,
    dominantMode: 'CALIBRATING',
    conformationalCouplingIndex: 0,
    integerHarmonicLock: 0,
    phiCascadeLock: 0,
    fundamentalHz: 0,
    peakQuefrency: 0,
    surrogateSignificant: false,
    streakSec: 0,
    bestCoupling: 0,
    isRealHardware: false
  });
  assert.equal(idle.ready, false);
  assert.equal(idle.braidHarmonyPct, null);
  assert.equal(idle.tierLabel, 'Listening');
  assert.equal(idle.chanceDisplay, 'Waiting');

  const warmup = computeHeartDnaIntuitiveSummary({
    isReady: false,
    readinessState: 'WARMUP',
    warmupPct: 45,
    sqiGated: false,
    dominantMode: 'CALIBRATING',
    conformationalCouplingIndex: 30,
    integerHarmonicLock: 20,
    phiCascadeLock: 15,
    fundamentalHz: 0.1,
    peakQuefrency: 10,
    surrogateSignificant: false,
    streakSec: 0,
    bestCoupling: 0,
    isRealHardware: false
  });
  assert.equal(warmup.ready, false);
  assert.equal(warmup.braidHarmonyPct, null);
  assert.equal(warmup.tierLabel, 'Warming Up');

  const gated = computeHeartDnaIntuitiveSummary({
    isReady: true,
    readinessState: 'SQI_GATED',
    warmupPct: 100,
    sqiGated: true,
    dominantMode: 'MAYER_LOCK',
    conformationalCouplingIndex: 82,
    integerHarmonicLock: 70,
    phiCascadeLock: 50,
    fundamentalHz: 0.1,
    peakQuefrency: 10,
    surrogateSignificant: true,
    streakSec: 40,
    bestCoupling: 88,
    isRealHardware: true
  });
  assert.equal(gated.ready, false);
  assert.equal(gated.braidHarmonyPct, null);
  assert.equal(gated.tierLabel, 'Settling Motion');

  const live = computeHeartDnaIntuitiveSummary({
    isReady: true,
    readinessState: 'READY',
    warmupPct: 100,
    sqiGated: false,
    dominantMode: 'PHI_CASCADE',
    conformationalCouplingIndex: 91,
    integerHarmonicLock: 84,
    phiCascadeLock: 76,
    fundamentalHz: 0.1,
    peakQuefrency: 10,
    surrogateSignificant: true,
    streakSec: 75,
    bestCoupling: 94,
    isRealHardware: true
  });
  assert.equal(live.ready, true);
  assert.equal(live.braidHarmonyPct, 91);
  assert.equal(live.tierLabel, 'Golden Harmony');
  assert.equal(live.paceDisplay, '6.0 /min');
  assert.equal(live.chanceDisplay, 'Clears Chance');

  for (const s of [idle, warmup, gated, live]) {
    assertPlainSafe(s.tierLabel);
    assertPlainSafe(s.paceDisplay);
    assertPlainSafe(s.paceSub);
    assertPlainSafe(s.chanceDisplay);
    assertPlainSafe(s.chanceSub);
  }
});

test('HeartDNA intuitive coaching avoids jargon, emojis, and forbidden symbols', () => {
  const cues = [
    buildHeartDnaIntuitiveCoaching({
      readinessState: 'WAITING',
      warmupPct: 0,
      sqiGated: false,
      sqiReason: 'NONE',
      fundamentalHz: 0,
      surrogateSignificant: false,
      pacerActive: false
    }),
    buildHeartDnaIntuitiveCoaching({
      readinessState: 'SQI_GATED',
      warmupPct: 100,
      sqiGated: true,
      sqiReason: 'EPOCH_REJECTED',
      fundamentalHz: 0.1,
      surrogateSignificant: false,
      pacerActive: false
    }),
    buildHeartDnaIntuitiveCoaching({
      readinessState: 'READY',
      warmupPct: 100,
      sqiGated: false,
      sqiReason: 'NONE',
      fundamentalHz: 0.14,
      surrogateSignificant: false,
      pacerActive: true
    }),
    buildHeartDnaIntuitiveCoaching({
      readinessState: 'READY',
      warmupPct: 100,
      sqiGated: false,
      sqiReason: 'NONE',
      fundamentalHz: 0.1,
      surrogateSignificant: true,
      pacerActive: true
    })
  ];

  for (const c of cues) {
    assert.ok(c.text.length > 15);
    assertPlainSafe(c.text);
  }
});
