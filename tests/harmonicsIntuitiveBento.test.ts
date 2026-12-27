import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { HarmonicSessionStats, HarmonicsProvenance } from '../services/harmonicsDsp.ts';
import { EMPTY_HARMONICS_RECORDS } from '../services/harmonicsDsp.ts';
import {
  buildHarmonicsIntuitiveCoaching,
  computeHarmonicsIntuitiveSummary
} from '../components/modules/harmonics/harmonicsIntuitiveCanvas.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function makeStats(overrides: Partial<HarmonicSessionStats> = {}): HarmonicSessionStats {
  return {
    beats: [],
    n: 24,
    nValid: 24,
    artifacts: 0,
    localArtifactRate: 0,
    consonance: 88,
    dominant: { name: 'Perfect 5th', cents: 702, ratioPair: [3, 2] },
    occupancyList: [],
    unisonPct: 22,
    localRmssd: 48,
    effectiveRmssd: 48,
    lockPct: 80,
    currentPureLockStreakBeats: 12,
    longestPureLockStreakBeats: 16,
    slowPct: 54,
    speedPct: 46,
    movedCount: 20,
    isStandby: false,
    isWarmedUp: true,
    warmupPct: 100,
    isRigidFlatRr: false,
    last: {
      signedCents: 699,
      degree: { step: 7, cents: 702, name: 'Perfect 5th', short: 'P5', weight: 0.95 },
      deviation: -3,
      consonance: 92,
      isArtifact: false
    },
    ...overrides
  };
}

const cleanProv: HarmonicsProvenance = {
  sourceMode: 'LIVE_HARDWARE',
  isHardwareVerified: true,
  isSimulating: false,
  isFresh: true,
  signalNoisy: false,
  effectiveArtifactRate: 0,
  canPersistRecords: true,
  rrProvenance: 'MEASURED',
  temperamentProvenance: 'MODEL',
  consonanceProvenance: 'EXPLORATORY'
};

test('Heart Music says what most steps did, not what the last one did', () => {
  const degree = { step: 7, cents: 702, name: 'Perfect 5th', short: 'P5', weight: 0.95 };
  const says = (deviations: number[]) =>
    computeHarmonicsIntuitiveSummary({
      isSettled: true,
      stats: makeStats({
        beats: deviations.map(deviation => ({ signedCents: 702 + deviation, degree, deviation, consonance: 80, isArtifact: false }))
      }),
      provenance: cleanProv,
      opState: 'PURE_LOCK',
      tuning: 'JUST_INTONATION',
      rootNote: 'C4',
      rootReady: true,
      records: EMPTY_HARMONICS_RECORDS,
      isAveragedHrOnly: false
    }).noteChordSub;
  assert.equal(says([2, -4, 30, 6, -8, 1]), 'Mostly in tune on Pure Harmony');
  assert.equal(says([2, -4, 30, 6, -8, 40]), 'Mostly in tune on Pure Harmony', 'one step out of tune changes no words');
  assert.equal(says([30, 25, -20, 18, 3, 41]), 'Mostly a little sharp on Pure Harmony');
  assert.equal(says([-30, -25, 20, -18, 3, -41]), 'Mostly a little flat on Pure Harmony');
  assert.equal(says([-30, 25, 20, -18, 3, -41]), 'In and out of tune on Pure Harmony');
});

test('Heart Music summary rewards natural swing and enforces flat-RR rigidity cap <= 42%', () => {
  const sweet = computeHarmonicsIntuitiveSummary({
    isSettled: true,
    stats: makeStats(),
    provenance: cleanProv,
    opState: 'PURE_LOCK',
    tuning: 'JUST_INTONATION',
    rootNote: 'C4',
    rootReady: true,
    records: { ...EMPTY_HARMONICS_RECORDS, bestConsonancePct: 88 },
    isAveragedHrOnly: false
  });
  assert.equal(sweet.ready, true);
  assert.equal(sweet.tierLabel, 'Sweet Chord');
  assert.ok(sweet.musicSweetnessPct !== null && sweet.musicSweetnessPct >= 72);
  assert.equal(sweet.tuningLabel, 'Listening', 'no steps yet');
  assert.equal(sweet.noteDisplay, 'C4');
  assert.equal(sweet.chordDisplay, 'Perfect 5th');

  // Rigid flat-RR paradox guard: even at 98% consonance and 95% lockPct, sweetness MUST cap <= 42%
  const rigid = computeHarmonicsIntuitiveSummary({
    isSettled: true,
    stats: makeStats({ consonance: 98, lockPct: 95, unisonPct: 96, effectiveRmssd: 8, isRigidFlatRr: true }),
    provenance: cleanProv,
    opState: 'RIGID_FLAT_RR',
    tuning: 'JUST_INTONATION',
    rootNote: 'C4',
    rootReady: true,
    records: EMPTY_HARMONICS_RECORDS,
    isAveragedHrOnly: false
  });
  assert.ok(rigid.musicSweetnessPct !== null && rigid.musicSweetnessPct <= 42, `expected <=42, got ${rigid.musicSweetnessPct}`);
  assert.equal(rigid.tierLabel, 'Needs Breath Swing');
  assert.equal(rigid.tierTone, 'amber');

  const standby = computeHarmonicsIntuitiveSummary({
    isSettled: false,
    stats: makeStats({ isStandby: true, isWarmedUp: false }),
    provenance: cleanProv,
    opState: 'STANDBY',
    tuning: 'JUST_INTONATION',
    rootNote: 'C4',
    rootReady: false,
    records: EMPTY_HARMONICS_RECORDS,
    isAveragedHrOnly: false
  });
  assert.equal(standby.musicSweetnessPct, null);
});

test('Heart Music coaching covers warmup, flat-RR guidance, and averaged HR fallback', () => {
  const flat = buildHarmonicsIntuitiveCoaching({
    audioNotice: null,
    isMasterMuted: false,
    isAudioActive: false,
    isAveragedHrOnly: false,
    opState: 'RIGID_FLAT_RR',
    validBeats: 20,
    dominantName: 'Unison'
  });
  assert.equal(flat.tone, 'amber');
  assert.match(flat.text, /nearly identical/i);

  const avgHr = buildHarmonicsIntuitiveCoaching({
    audioNotice: null,
    isMasterMuted: false,
    isAudioActive: true,
    isAveragedHrOnly: true,
    opState: 'STANDBY',
    validBeats: 0,
    dominantName: null
  });
  assert.match(avgHr.text, /averaged heart speed/i);
});

test('Heart Music Intuitive Bento obeys top-first layout, wrapping pills, and zero CGSA/tuning jargon leaks', () => {
  const bentoSrc = fs.readFileSync(
    path.join(ROOT, 'components/modules/harmonics/HarmonicsIntuitiveBento.tsx'),
    'utf8'
  );
  const canvasSrc = fs.readFileSync(
    path.join(ROOT, 'components/modules/harmonics/harmonicsIntuitiveCanvas.ts'),
    'utf8'
  );
  const combined = `${bentoSrc}\n${canvasSrc}`;

  assert.ok(bentoSrc.indexOf('<IntuitiveCommandBar') < bentoSrc.indexOf('<CanvasStage'));
  assert.match(bentoSrc, /md:grid-cols-\[/);
  assert.match(bentoSrc, /flex-wrap max-w-full/);
  assert.match(bentoSrc, /IntuitiveDerivedRrNoticeCard/);

  for (const leaked of [
    'CgsaSeparationPanel',
    'CGSA',
    '19-EDO',
    'Meantone',
    'Werckmeister',
    'Pythagorean',
    'MEASURED',
    'EXPLORATORY',
    '<-',
    '->'
  ]) {
    // Allow internal enum id keys ('PYTHAGOREAN', 'MEANTONE') by checking case-sensitively on user text tokens
    assert.equal(combined.includes(leaked), false, `Heart Music Intuitive view must not leak "${leaked}"`);
  }
  assert.equal(/\p{Extended_Pictographic}/u.test(combined), false);
});
