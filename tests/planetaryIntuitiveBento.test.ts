import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildPlanetaryIntuitiveCoaching,
  computePlanetaryIntuitiveSummary,
  friendlyMoodLabel
} from '../components/modules/planetary/planetaryIntuitiveCanvas.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('Harmonic Drone mood labels map cleanly and score alignment tiers accurately', () => {
  assert.equal(friendlyMoodLabel('EARTH'), 'Earth Calm');
  assert.equal(friendlyMoodLabel('COSMIC'), 'Warm Fifths');
  assert.equal(friendlyMoodLabel('FLOW'), 'Golden Flow');
  assert.equal(friendlyMoodLabel('INSIGHT'), 'Bright Air');

  const locked = computePlanetaryIntuitiveSummary({
    opEval: { state: 'LOCKED', warmedUp: true, warmupProgress: 1, canLock: true, streakEligible: true },
    exciterBpm: 59,
    lockQualityPct: 88,
    referenceScore: 84,
    coherence: 82,
    hasActiveLock: true,
    activeFamily: 'EARTH',
    selectedMood: 'EARTH',
    lockStreakSec: 75,
    sessionBestStreakSec: 120,
    isPreviewActive: false
  });
  assert.equal(locked.ready, true);
  assert.equal(locked.tierLabel, 'In Tune');
  assert.ok(locked.droneAlignmentPct !== null && locked.droneAlignmentPct >= 80);
  assert.equal(locked.streakDisplay, '1:15');

  const disconnected = computePlanetaryIntuitiveSummary({
    opEval: { state: 'DISCONNECTED', warmedUp: false, warmupProgress: 0, canLock: false, streakEligible: false },
    exciterBpm: 0,
    lockQualityPct: 0,
    referenceScore: null,
    coherence: 0,
    hasActiveLock: false,
    activeFamily: null,
    selectedMood: 'COSMIC',
    lockStreakSec: 0,
    sessionBestStreakSec: 0,
    isPreviewActive: false
  });
  assert.equal(disconnected.droneAlignmentPct, null);
  assert.equal(disconnected.tierLabel, 'Listening');
});

test('Harmonic Drone coaching covers offline 60 BPM Preview, warmup, and locked harmony', () => {
  const offline = buildPlanetaryIntuitiveCoaching({
    audioNotice: null,
    masterMuted: false,
    audioEnabled: false,
    opEval: { state: 'DISCONNECTED', warmedUp: false, warmupProgress: 0, canLock: false, streakEligible: false },
    validRrCount: 0,
    exciterBpm: 0,
    selectedMood: 'EARTH',
    activeFamily: null,
    isPreviewActive: false,
    nearestTargetBpm: null,
    nearestDeltaBpm: null
  });
  assert.match(offline.text, /60 BPM Preview/);

  const locked = buildPlanetaryIntuitiveCoaching({
    audioNotice: null,
    masterMuted: false,
    audioEnabled: true,
    opEval: { state: 'LOCKED', warmedUp: true, warmupProgress: 1, canLock: true, streakEligible: true },
    validRrCount: 16,
    exciterBpm: 58.7,
    selectedMood: 'FLOW',
    activeFamily: 'FLOW',
    isPreviewActive: false,
    nearestTargetBpm: null,
    nearestDeltaBpm: null
  });
  assert.equal(locked.tone, 'teal');
  assert.match(locked.text, /Golden Flow/);
});

test('Harmonic Drone Intuitive Bento obeys top-first layout, wrapping pills, and hides DAW synth panels', () => {
  const bentoSrc = fs.readFileSync(
    path.join(ROOT, 'components/modules/planetary/PlanetaryIntuitiveBento.tsx'),
    'utf8'
  );
  const canvasSrc = fs.readFileSync(
    path.join(ROOT, 'components/modules/planetary/planetaryIntuitiveCanvas.ts'),
    'utf8'
  );
  const combined = `${bentoSrc}\n${canvasSrc}`;

  assert.ok(bentoSrc.indexOf('<IntuitiveCommandBar') < bentoSrc.indexOf('<CanvasStage'));
  assert.match(bentoSrc, /md:grid-cols-\[/);
  assert.match(bentoSrc, /flex-wrap max-w-full/);

  for (const leaked of [
    'LatticeStackPanel',
    'KickDesignerPanel',
    'ReverbDesignerPanel',
    'PrecisionSlider',
    'Schumann',
    'Isochronic',
    'EXPLORATORY',
    'MEASURED',
    '<-',
    '->'
  ]) {
    assert.equal(combined.includes(leaked), false, `Harmonic Drone Intuitive view must not leak "${leaked}"`);
  }
  assert.equal(/\p{Extended_Pictographic}/u.test(combined), false);
});
