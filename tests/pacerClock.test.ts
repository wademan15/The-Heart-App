import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  breathVolumeAtPhase,
  breathVolumeFromOrbScale,
  createLivePacerState,
  orbScaleFromBreathVolume,
  pacerStateAt
} from '../services/pacerClock.ts';
import { breathSessionBridge } from '../services/breathSessionBridge.ts';
import { resolvePolyvagalPacerState } from '../services/polyvagalDsp.ts';
import { computeReflexSubPhase } from '../components/modules/reflex/reflexIntuitiveCanvas.ts';

const BOX = { inhale: 4, holdIn: 4, exhale: 6, holdOut: 2 };

test('The breath clock walks all four phases and wraps', () => {
  assert.equal(pacerStateAt(0, BOX).phase, 'Inhale');
  assert.equal(pacerStateAt(5000, BOX).phase, 'Hold (Full)');
  const out = pacerStateAt(11000, BOX);
  assert.equal(out.phase, 'Exhale');
  assert.equal(out.progress, 0.5);
  assert.equal(out.timeLeft, 3);
  assert.equal(pacerStateAt(15000, BOX).phase, 'Hold (Empty)');
  assert.deepEqual(pacerStateAt(16000 + 2000, BOX), pacerStateAt(2000, BOX));
  assert.equal(pacerStateAt(1000, { inhale: 0, holdIn: 0, exhale: 0, holdOut: 0 }).progress, 0);
});

test('Orb size and breath volume are one scale in both directions', () => {
  for (const v of [0, 0.2, 0.5, 1]) assert.ok(Math.abs(breathVolumeFromOrbScale(orbScaleFromBreathVolume(v)) - v) < 1e-12);
  assert.equal(breathVolumeAtPhase('Exhale', 1), 0);
});

test('A pacer state handed out at the turn of a phase keeps moving with the breath', () => {
  let ms = 0;
  const state = createLivePacerState(() => pacerStateAt(ms, { inhale: 5, holdIn: 0, exhale: 5, holdOut: 0 }));
  const read = () =>
    resolvePolyvagalPacerState({
      bridgeSnap: null,
      isPacerRunning: true,
      pacerState: state,
      breathConfig: { inhale: 5, holdIn: 0, exhale: 5, holdOut: 0 }
    });
  assert.equal(read()?.volume01, 0);
  ms = 2500;
  assert.ok(Math.abs((read()?.volume01 ?? 0) - 0.5) < 1e-9);
  ms = 7500;
  assert.equal(read()?.isExhale, true);
  assert.equal(read()?.phase01, 0.75);
});

test('The reflex check breathes with the header pacer, not its own timer', () => {
  const base = {
    mode: 'STANDARD' as const,
    modeLabel: '',
    isRunning: true,
    orbScale: 1,
    timeText: '',
    metaText: '',
    accentHex: '',
    sessionRemainingSec: null,
    fadeFactor: 1,
    onToggleRun: null
  };
  breathSessionBridge.publish({ ...base, phaseLabel: 'Exhale', progress: 0.2 });
  assert.equal(computeReflexSubPhase('deep_breath', 2, true).phaseKey, 'exhale');
  breathSessionBridge.publish(null);
  assert.equal(computeReflexSubPhase('deep_breath', 2, true).phaseKey, 'inhale');
});

test('Instruments without pacer props steer the one central pacer', () => {
  const calls: unknown[] = [];
  assert.equal(breathSessionBridge.requestRate(6, true, 0.5), false);
  const off = breathSessionBridge.setController({ setRate: (...a) => calls.push(a), stop: () => calls.push('stop') });
  assert.equal(breathSessionBridge.requestRate(6, true, 0.5), true);
  breathSessionBridge.requestStop();
  assert.deepEqual(calls, [[6, true, 0.5], 'stop']);
  off();
  assert.equal(breathSessionBridge.requestRate(6), false);
});

test('No instrument reads the orb on another scale', () => {
  const files = [...fs.globSync('components/modules/**/*.tsx'), ...fs.globSync('services/*.ts')];
  for (const f of files) {
    assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /[oO]rbScale(?: as number\))? - 0\.30?\)/, f);
  }
});
