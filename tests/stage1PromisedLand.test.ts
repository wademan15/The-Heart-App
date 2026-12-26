import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_WORKSPACE_PREFS,
  QUICK_BREATH_PROTOCOLS,
  WORKSPACE_PREFS_STORAGE_KEY,
  buildResonanceProtocolConfig,
  getProtocolPhasePrompt,
  loadWorkspacePrefs,
  resolveDoorTransition,
  saveWorkspacePrefs
} from '../services/workspacePrefs.ts';
import { PulseTapDetector } from '../services/pulseTapDetector.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function withMockLocalStorage(fn: (store: Map<string, string>) => void): void {
  const store = new Map<string, string>();
  const orig = (globalThis as { localStorage?: Storage }).localStorage;
  const mock = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    }
  } as Storage;
  Object.defineProperty(globalThis, 'localStorage', { value: mock, configurable: true, writable: true });
  try {
    fn(store);
  } finally {
    if (orig === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', { value: orig, configurable: true, writable: true });
    }
  }
}

test('workspacePrefs defaults to Calm Sanctuary Intuitive view and round-trips cleanly', () => {
  withMockLocalStorage(store => {
    const def = loadWorkspacePrefs();
    assert.equal(def.door, 'calm');
    assert.equal(def.activeLayoutId, 'holistic_biofeedback');
    assert.equal(def.globalLens, 'INTUITIVE');
    assert.equal(def.showDeepMetrics, false);
    assert.equal(def.welcomed, false);

    saveWorkspacePrefs({
      welcomed: true,
      door: 'science',
      activeLayoutId: 'clinical_hrv',
      globalLens: 'CLASSICAL',
      simPreset: 'VAGAL_RECOVERY',
      userAge: 42,
      breathConfig: { inhale: 4.5, holdIn: 0, exhale: 6.5, holdOut: 0 },
      showDeepMetrics: true
    });

    assert.ok(store.has(WORKSPACE_PREFS_STORAGE_KEY));
    const loaded = loadWorkspacePrefs();
    assert.equal(loaded.welcomed, true);
    assert.equal(loaded.door, 'science');
    assert.equal(loaded.activeLayoutId, 'clinical_hrv');
    assert.equal(loaded.globalLens, 'CLASSICAL');
    assert.equal(loaded.simPreset, 'VAGAL_RECOVERY');
    assert.equal(loaded.userAge, 42);
    assert.equal(loaded.breathConfig.inhale, 4.5);
    assert.equal(loaded.breathConfig.exhale, 6.5);
    assert.equal(loaded.showDeepMetrics, true);

    // Corrupted JSON safely falls back to defaults
    store.set(WORKSPACE_PREFS_STORAGE_KEY, '{not-valid-json');
    assert.deepEqual(loadWorkspacePrefs(), DEFAULT_WORKSPACE_PREFS);
  });
});

test('resolveDoorTransition maps calm, immerse, and science doors accurately', () => {
  const calm = resolveDoorTransition('calm', 'alien_temple');
  assert.equal(calm.activeLayoutId, 'holistic_biofeedback');
  assert.equal(calm.globalLens, 'INTUITIVE');
  assert.equal(calm.showDeepMetrics, false);

  const immerse = resolveDoorTransition('immerse', 'holistic_biofeedback');
  assert.equal(immerse.activeLayoutId, 'alien_temple');
  assert.equal(immerse.globalLens, 'INTUITIVE');

  const sciFromCalm = resolveDoorTransition('science', 'holistic_biofeedback');
  assert.equal(sciFromCalm.activeLayoutId, 'consolidated_observatory');
  assert.equal(sciFromCalm.globalLens, 'CLASSICAL');
  assert.equal(sciFromCalm.showDeepMetrics, true);

  const sciKeep = resolveDoorTransition('science', 'clinical_hrv');
  assert.equal(sciKeep.activeLayoutId, 'clinical_hrv');
});

test('QUICK_BREATH_PROTOCOLS and helpers stay complete and bounded', () => {
  assert.equal(QUICK_BREATH_PROTOCOLS.length, 4);
  const sleep = QUICK_BREATH_PROTOCOLS.find(p => p.id === 'sleep_winddown');
  assert.ok(sleep);
  assert.equal(sleep.fadeOutLastSec, 60);
  const cfg = buildResonanceProtocolConfig(6.0);
  assert.equal(cfg.inhale + cfg.exhale, 10);
  assert.ok(getProtocolPhasePrompt('rapid_sigh', 'Exhale').toLowerCase().includes('sigh'));
});

test('PulseTapDetector enforces warmup, bounce rejection, gap reset, and accurate BPM/steadiness', () => {
  const det = new PulseTapDetector();
  let t = 1000;
  // Steady 60 BPM = 1000 ms intervals
  let r = det.tap(t);
  assert.equal(r.bpm, null);
  assert.equal(r.tapCount, 1);

  // Bounce (< 260 ms) must be ignored
  r = det.tap(t + 120);
  assert.equal(r.ignoredBounce, true);
  assert.equal(r.tapCount, 1);

  t += 1000;
  r = det.tap(t);
  assert.equal(r.bpm, null);
  assert.equal(r.rrMs, 1000);

  t += 1000;
  r = det.tap(t);
  assert.equal(r.bpm, null);
  assert.equal(r.tapCount, 3);

  t += 1000;
  r = det.tap(t);
  assert.equal(r.tapCount, 4);
  assert.equal(r.bpm, 60);
  assert.equal(r.rmssd, 0);
  assert.equal(r.steadinessPct, 100);

  // Long gap (> 2600 ms) resets streak
  t += 3200;
  r = det.tap(t);
  assert.equal(r.wasReset, true);
  assert.equal(r.tapCount, 1);
  assert.equal(r.bpm, null);
});

test('Stage 1 honest camera, NOAA lazy-fetch, and Alien mobile contracts hold', () => {
  const appSrc = fs.readFileSync(path.join(ROOT, 'App.tsx'), 'utf8');
  const stageSrc = fs.readFileSync(path.join(ROOT, 'components/alien/AlienTempleStage.tsx'), 'utf8');
  const decodeSrc = fs.readFileSync(path.join(ROOT, 'components/alien/AlienDecodeText.tsx'), 'utf8');

  assert.equal(
    /if\s*\(isSimulating\)\s*\{\s*setIsOpticalGateActive\(true\);\s*return;\s*\}/.test(appSrc),
    false,
    'toggleOpticalGate must never fake Camera Active in Demo Mode'
  );
  assert.ok(stageSrc.includes("if (activeChamber !== 'peace' || noaaFetchedRef.current) return;"));
  // The temple's one number is the steady rate every other screen shows, and a dash without a heart
  assert.ok(stageSrc.includes('useShownHeartRate(props.isConnected || props.isSimulating ? props.bpm : 0)'));
  assert.ok(stageSrc.includes("const displayBpm = shownBpm ?? '--';"));
  assert.ok(decodeSrc.includes("document.fonts?.check?.('12px ShaganCuneiform')"));
});
