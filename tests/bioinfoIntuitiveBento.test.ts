import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBioinfoIntuitiveCoaching,
  computeBioinfoIntuitiveSummary
} from '../components/modules/bioinfo/bioinfoIntuitiveCanvas.ts';

const FORBIDDEN_SYMBOLS = /[\u25CF\u25CB\u2605\u25C6\u26A1\u2713\u2192\u03A6\u0394\u00D7\u03C3]/;
const EMOJI_RE = /\p{Extended_Pictographic}/u;
const ACRONYM_RE = /\b(ECG|SCG|PPG|RR|PEP|PAT|PTT|SQI|HVMB|SD|QT|QRS)\b/;

function assertPlainSafe(text: string) {
  assert.equal(FORBIDDEN_SYMBOLS.test(text), false, `Forbidden symbol in: ${text}`);
  assert.equal(EMOJI_RE.test(text), false, `Emoji in: ${text}`);
  assert.equal(ACRONYM_RE.test(text), false, `Clinical acronym leaked in: ${text}`);
  assert.equal(text.includes('->') || text.includes('<-'), false, `ASCII arrow in: ${text}`);
}

test('Bioinfo intuitive summary handles idle, warmup, SQI gate, and locked live tracks', () => {
  const idle = computeBioinfoIntuitiveSummary({
    compositeQuality: null,
    warmingUp: false,
    warmupPct: 0,
    sqiNoisy: false,
    liveCount: 0,
    sensorLiveCount: 0,
    couplingStability: null,
    pttMeanMs: null,
    bpm: 0,
    isSimulator: false,
    hasBaseline: false,
    deltaPttMs: null,
    weakestLabel: null,
    weakestState: null
  });
  assert.equal(idle.ready, false);
  assert.equal(idle.clarityPct, null);
  assert.equal(idle.tierLabel, 'Listening');
  assert.equal(idle.activeTracksDisplay, '0 / 4');
  assert.equal(idle.transitDisplay, '--');

  const warmup = computeBioinfoIntuitiveSummary({
    compositeQuality: null,
    warmingUp: true,
    warmupPct: 50,
    sqiNoisy: false,
    liveCount: 3,
    sensorLiveCount: 2,
    couplingStability: null,
    pttMeanMs: null,
    bpm: 64,
    isSimulator: true,
    hasBaseline: false,
    deltaPttMs: null,
    weakestLabel: 'Finger Pulse',
    weakestState: 'warming up'
  });
  assert.equal(warmup.ready, false);
  assert.equal(warmup.clarityPct, null);
  assert.equal(warmup.tierLabel, 'Warming Up');

  const gated = computeBioinfoIntuitiveSummary({
    compositeQuality: 85,
    warmingUp: false,
    warmupPct: 100,
    sqiNoisy: true,
    liveCount: 4,
    sensorLiveCount: 3,
    couplingStability: 80,
    pttMeanMs: 145,
    bpm: 62,
    isSimulator: false,
    hasBaseline: true,
    deltaPttMs: 3,
    weakestLabel: 'Chest Tap',
    weakestState: '70%'
  });
  assert.equal(gated.ready, false);
  assert.equal(gated.clarityPct, null);
  assert.equal(gated.tierLabel, 'Settling Motion');
  assert.equal(gated.transitDisplay, '--');

  const live = computeBioinfoIntuitiveSummary({
    compositeQuality: 92,
    warmingUp: false,
    warmupPct: 100,
    sqiNoisy: false,
    liveCount: 4,
    sensorLiveCount: 3,
    couplingStability: 86,
    pttMeanMs: 148,
    bpm: 60,
    isSimulator: false,
    hasBaseline: true,
    deltaPttMs: -4,
    weakestLabel: 'Finger Pulse',
    weakestState: '84%'
  });
  assert.equal(live.ready, true);
  assert.equal(live.clarityPct, 92);
  assert.equal(live.timingLockPct, 86);
  assert.equal(live.tierLabel, 'Views Locked');
  assert.equal(live.activeTracksDisplay, '4 / 4');
  assert.equal(live.transitDisplay, '148 ms');

  for (const s of [idle, warmup, gated, live]) {
    assertPlainSafe(s.tierLabel);
    assertPlainSafe(s.activeTracksDisplay);
    assertPlainSafe(s.activeTracksSub);
    assertPlainSafe(s.transitDisplay);
    assertPlainSafe(s.transitSub);
  }
});

test('Bioinfo intuitive coaching uses plain language across all states', () => {
  const cues = [
    buildBioinfoIntuitiveCoaching({
      compositeQuality: null,
      warmingUp: false,
      beatsCount: 0,
      beatsNeeded: 4,
      sqiNoisy: false,
      liveCount: 0,
      isSimulator: false,
      weakestLabel: null,
      weakestState: null
    }),
    buildBioinfoIntuitiveCoaching({
      compositeQuality: 80,
      warmingUp: false,
      beatsCount: 10,
      beatsNeeded: 4,
      sqiNoisy: true,
      liveCount: 3,
      isSimulator: false,
      weakestLabel: 'Chest Tap',
      weakestState: '60%'
    }),
    buildBioinfoIntuitiveCoaching({
      compositeQuality: null,
      warmingUp: true,
      beatsCount: 2,
      beatsNeeded: 4,
      sqiNoisy: false,
      liveCount: 3,
      isSimulator: true,
      weakestLabel: 'Spark',
      weakestState: 'warming up'
    }),
    buildBioinfoIntuitiveCoaching({
      compositeQuality: 90,
      warmingUp: false,
      beatsCount: 16,
      beatsNeeded: 4,
      sqiNoisy: false,
      liveCount: 4,
      isSimulator: false,
      weakestLabel: 'Finger Pulse',
      weakestState: '84%'
    })
  ];

  for (const c of cues) {
    assert.ok(c.text.length > 15);
    assertPlainSafe(c.text);
  }
});
