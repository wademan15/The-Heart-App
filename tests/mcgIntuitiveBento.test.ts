import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MCG_INTUITIVE_DISTANCE_PRESETS,
  buildMcgIntuitiveCoaching,
  computeMcgIntuitiveSummary
} from '../components/modules/mcg/mcgIntuitiveCanvas.ts';

const FORBIDDEN_SYMBOLS = /[\u25CF\u25CB\u2605\u25C6\u26A1\u2713\u2192\u03A6\u0394\u00D7\u03C3]/;
const EMOJI_RE = /\p{Extended_Pictographic}/u;
const ACRONYM_RE = /\b(MCG|SQUID|OPM|SQI|fT|pT|mV|QRS|ECG|HRV)\b/;

function assertPlainSafe(text: string) {
  assert.equal(FORBIDDEN_SYMBOLS.test(text), false, `Forbidden symbol in: ${text}`);
  assert.equal(EMOJI_RE.test(text), false, `Emoji in: ${text}`);
  assert.equal(ACRONYM_RE.test(text), false, `Clinical acronym leaked in: ${text}`);
  assert.equal(text.includes('->') || text.includes('<-'), false, `ASCII arrow in: ${text}`);
}

test('MCG intuitive summary obeys monotonic distance drop-off and handles warmup/SQI states', () => {
  assert.equal(MCG_INTUITIVE_DISTANCE_PRESETS.length, 5);

  const warmup = computeMcgIntuitiveSummary({
    probeCm: 10,
    signalMode: 'WARMING_UP',
    warmupPct: 0,
    effectiveCarrierAmpMv: 1,
    coherenceScore: 50,
    detectingCount: 2,
    hasDeskSensor: true,
    tiltActive: false,
    tiltLabel: null,
    sqiGated: false
  });
  assert.equal(warmup.nearFieldSharePct, null);
  assert.equal(warmup.tierLabel, 'Warming Up');

  const close = computeMcgIntuitiveSummary({
    probeCm: 5,
    signalMode: 'LIVE_ECG',
    warmupPct: 100,
    effectiveCarrierAmpMv: 1.4,
    coherenceScore: 88,
    detectingCount: 4,
    hasDeskSensor: true,
    tiltActive: false,
    tiltLabel: null,
    sqiGated: false
  });
  const mid = computeMcgIntuitiveSummary({
    probeCm: 20,
    signalMode: 'LIVE_ECG',
    warmupPct: 100,
    effectiveCarrierAmpMv: 1.4,
    coherenceScore: 88,
    detectingCount: 2,
    hasDeskSensor: false,
    tiltActive: false,
    tiltLabel: null,
    sqiGated: false
  });
  const far = computeMcgIntuitiveSummary({
    probeCm: 150,
    signalMode: 'LIVE_ECG',
    warmupPct: 100,
    effectiveCarrierAmpMv: 1.4,
    coherenceScore: 88,
    detectingCount: 0,
    hasDeskSensor: false,
    tiltActive: false,
    tiltLabel: null,
    sqiGated: false
  });

  assert.ok(close.nearFieldSharePct !== null && mid.nearFieldSharePct !== null && far.nearFieldSharePct !== null);
  assert.ok(close.nearFieldSharePct > mid.nearFieldSharePct);
  assert.ok(Math.abs(mid.nearFieldSharePct - mid.ratioToChest * 100) < 1e-9, 'the dial and the distance card give one number');
  assert.ok(mid.nearFieldSharePct > far.nearFieldSharePct);
  assert.equal(close.tierLabel, 'Right at Chest');
  assert.equal(far.tierLabel, 'Whisper Faint');
  assert.equal(far.scaleDisplay, 'Beyond Lab Reach');

  const gated = computeMcgIntuitiveSummary({
    probeCm: 10,
    signalMode: 'LIVE_ECG',
    warmupPct: 100,
    effectiveCarrierAmpMv: 1.1,
    coherenceScore: 70,
    detectingCount: 2,
    hasDeskSensor: true,
    tiltActive: false,
    tiltLabel: null,
    sqiGated: true
  });
  assert.equal(gated.tierLabel, 'Holding Steady');

  for (const s of [warmup, close, mid, far, gated]) {
    assertPlainSafe(s.tierLabel);
    assertPlainSafe(s.distanceDisplay);
    assertPlainSafe(s.distanceSub);
    assertPlainSafe(s.scaleDisplay);
    assertPlainSafe(s.scaleSub);
  }
});

test('MCG intuitive coaching avoids units, acronyms, and forbidden symbols', () => {
  const cues = [
    buildMcgIntuitiveCoaching({
      probeCm: 10,
      signalMode: 'WARMING_UP',
      warmupPct: 0,
      sqiGated: false,
      detectingCount: 0,
      hasDeskSensor: false,
      audioActive: false,
      masterMuted: false
    }),
    buildMcgIntuitiveCoaching({
      probeCm: 10,
      signalMode: 'LIVE_ECG',
      warmupPct: 100,
      sqiGated: true,
      detectingCount: 2,
      hasDeskSensor: true,
      audioActive: false,
      masterMuted: false
    }),
    buildMcgIntuitiveCoaching({
      probeCm: 5,
      signalMode: 'LIVE_ECG',
      warmupPct: 100,
      sqiGated: false,
      detectingCount: 3,
      hasDeskSensor: true,
      audioActive: true,
      masterMuted: false
    }),
    buildMcgIntuitiveCoaching({
      probeCm: 150,
      signalMode: 'REFERENCE',
      warmupPct: 100,
      sqiGated: false,
      detectingCount: 0,
      hasDeskSensor: false,
      audioActive: false,
      masterMuted: false
    })
  ];

  for (const c of cues) {
    assert.ok(c.text.length > 15);
    assertPlainSafe(c.text);
  }
});

test('a sensor that sends only beat times gets no pulse strength and says why', () => {
  const summary = computeMcgIntuitiveSummary({
    probeCm: 10,
    signalMode: 'HR_ONLY',
    warmupPct: 100,
    effectiveCarrierAmpMv: 1.15,
    coherenceScore: 80,
    detectingCount: 2,
    hasDeskSensor: true,
    tiltActive: false,
    tiltLabel: null,
    sqiGated: false
  });
  assert.equal(summary.pulseDrivePct, null);
  assert.ok(summary.nearFieldSharePct !== null, 'how a field fades with distance needs no sensor');

  const { text } = buildMcgIntuitiveCoaching({
    probeCm: 10,
    signalMode: 'HR_ONLY',
    warmupPct: 100,
    sqiGated: false,
    detectingCount: 2,
    hasDeskSensor: true,
    audioActive: false,
    masterMuted: false
  });
  assert.match(text, /beat timing only/);
  assertPlainSafe(text);
});
