import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CALM_JOURNAL_STORAGE_KEY,
  appendCalmEntry,
  computeComfortBand,
  computeRhythmPath,
  getDaily3DSpotlight,
  getTimeOfDaySuggestion,
  loadCalmJournal,
  undoCalmEntry,
  updateCalmEntryMeta
} from '../services/calmSessionJournal.ts';
import type { CalmPracticeEntry, PracticeSource } from '../services/calmSessionJournal.ts';
import { getVibrationPatternForPhase, palmHaptics } from '../services/palmHaptics.ts';
import { getTutorialForLook } from '../components/alien/alienTutorialData.ts';
import type { AlienChamberId, AlienLookIndex } from '../components/alien/alienTypes.ts';

function withMockStorage(fn: (store: Map<string, string>) => void): void {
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
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    }
  } as Storage;
  Object.defineProperty(globalThis, 'localStorage', { value: mock, configurable: true, writable: true });
  try {
    fn(store);
  } finally {
    if (orig === undefined) delete (globalThis as { localStorage?: Storage }).localStorage;
    else Object.defineProperty(globalThis, 'localStorage', { value: orig, configurable: true, writable: true });
  }
}

test('calmSessionJournal CRUD, undo, and strict hardware-only isolation from coherenceMemory', () => {
  withMockStorage(store => {
    const demo = appendCalmEntry({
      durationSec: 120,
      protocolId: 'rapid_sigh',
      protocolLabel: 'Rapid Sigh',
      cadenceBpm: 6.0,
      source: 'demo',
      beforeBpm: 72,
      afterBpm: 64,
      beforeBalance: 55,
      afterBalance: 74,
      beforeHrvMs: 42,
      afterHrvMs: 58
    });
    assert.ok(store.has(CALM_JOURNAL_STORAGE_KEY));
    assert.equal(store.has('heart_app_coherence_memory_v1'), false, 'demo must NEVER pollute hardware coherence memory');

    updateCalmEntryMeta(demo.entry.id, { feeling: 'Lighter', contextTag: 'Work Reset' });
    const loaded = loadCalmJournal();
    assert.equal(loaded[0].feeling, 'Lighter');
    assert.equal(loaded[0].contextTag, 'Work Reset');

    appendCalmEntry({
      durationSec: 180,
      protocolId: 'heart_resonance',
      protocolLabel: 'Heart Resonance',
      cadenceBpm: 5.5,
      source: 'hardware',
      beforeBpm: 68,
      afterBpm: 60,
      beforeBalance: 60,
      afterBalance: 82,
      beforeHrvMs: 48,
      afterHrvMs: 66
    });
    assert.equal(store.has('heart_app_coherence_memory_v1'), true, 'real hardware sessions mirror into coherence memory');

    undoCalmEntry(demo.entry.id);
    assert.equal(loadCalmJournal().length, 1);
  });
});

test('computeRhythmPath protects single rest day and computeComfortBand stays warm and bounded', () => {
  const dayMs = 24 * 60 * 60 * 1000;
  const base = Date.UTC(2026, 11, 23, 12, 0, 0);
  const mkEntry = (daysAgo: number, afterBalance: number) => ({
    id: `e-${daysAgo}`,
    timestamp: base - daysAgo * dayMs,
    dateKey: new Date(base - daysAgo * dayMs).toISOString().slice(0, 10),
    durationSec: 120,
    protocolId: 'rapid_sigh',
    protocolLabel: 'Rapid Sigh',
    cadenceBpm: 6.0,
    source: 'hardware' as const,
    beforeBpm: 70,
    afterBpm: 64,
    beforeBalance: 55,
    afterBalance,
    beforeHrvMs: 40,
    afterHrvMs: 52
  });

  // Active today, rested yesterday (1 day gap), active 2 days ago and 3 days ago -> chainDays = 3 with restDayProtected!
  const entries = [mkEntry(0, 74), mkEntry(2, 70), mkEntry(3, 76)];
  const rhythm = computeRhythmPath(entries, base);
  assert.equal(rhythm.activeDays7d, 3);
  assert.equal(rhythm.chainDays, 3);
  assert.equal(rhythm.restDayProtected, true);
  assert.equal(rhythm.statusLabel, 'Steady Momentum');

  const band = computeComfortBand(entries, 73, base);
  assert.equal(band.count7d, 3);
  assert.ok(band.low >= 0 && band.high <= 100 && band.low < band.high);
  assert.match(band.summaryText, /7-day comfort band/i);
});

test('computeRhythmPath excludes demo sessions while preserving other sources, legacy entries, and storage', () => {
  const dayMs = 24 * 60 * 60 * 1000;
  const base = Date.UTC(2026, 11, 23, 12, 0, 0);
  const mkEntry = (daysAgo: number, source?: PracticeSource): CalmPracticeEntry => {
    const entry: CalmPracticeEntry = {
      id: `e-${daysAgo}-${source ?? 'legacy'}`,
      timestamp: base - daysAgo * dayMs,
      dateKey: new Date(base - daysAgo * dayMs).toISOString().slice(0, 10),
      durationSec: 120,
      protocolId: 'rapid_sigh',
      protocolLabel: 'Rapid Sigh',
      cadenceBpm: 6.0,
      source: source ?? 'hardware',
      beforeBpm: 70,
      afterBpm: 64,
      beforeBalance: 55,
      afterBalance: 74,
      beforeHrvMs: 40,
      afterHrvMs: 52
    };
    if (source === undefined) {
      delete (entry as Partial<CalmPracticeEntry>).source;
    }
    return entry;
  };

  // Demo-only journal matches an empty journal
  const demoOnly = [mkEntry(0, 'demo'), mkEntry(1, 'demo'), mkEntry(2, 'demo')];
  const emptyRhythm = computeRhythmPath([], base);
  assert.deepEqual(computeRhythmPath(demoOnly, base), emptyRhythm);
  assert.equal(emptyRhythm.statusLabel, 'Ready Whenever You Are');

  // Demo days cannot bridge a gap between real days
  const bridgedRhythm = computeRhythmPath(
    [mkEntry(0, 'hardware'), mkEntry(1, 'demo'), mkEntry(2, 'demo'), mkEntry(3, 'camera')],
    base
  );
  assert.equal(bridgedRhythm.activeDays7d, 2);
  assert.equal(bridgedRhythm.activeDays14d, 2);
  assert.equal(bridgedRhythm.chainDays, 1);
  assert.equal(bridgedRhythm.restDayProtected, false);
  assert.equal(bridgedRhythm.statusLabel, 'Building Rhythm');

  // Demo day cannot extend a real chain; pulse_tap and legacy entries without source still count
  const extendedRhythm = computeRhythmPath(
    [mkEntry(0, 'demo'), mkEntry(1, 'pulse_tap'), mkEntry(2, undefined)],
    base
  );
  assert.equal(extendedRhythm.activeDays7d, 2);
  assert.equal(extendedRhythm.activeDays14d, 2);
  assert.equal(extendedRhythm.chainDays, 2);
  assert.equal(extendedRhythm.restDayProtected, true);
  assert.equal(extendedRhythm.statusLabel, 'Building Rhythm');

  // Real session and demo session on the same day still count as one active day
  const sameDayRhythm = computeRhythmPath([mkEntry(0, 'hardware'), mkEntry(0, 'demo')], base);
  assert.equal(sameDayRhythm.activeDays7d, 1);
  assert.equal(sameDayRhythm.activeDays14d, 1);
  assert.equal(sameDayRhythm.chainDays, 1);
  assert.equal(sameDayRhythm.restDayProtected, false);
  assert.equal(sameDayRhythm.statusLabel, 'Building Rhythm');

  // Demo entries remain in computeComfortBand and journal storage
  assert.equal(computeComfortBand(demoOnly, 74, base).count7d, 3);
  withMockStorage(() => {
    appendCalmEntry({
      durationSec: 120,
      protocolId: 'rapid_sigh',
      protocolLabel: 'Rapid Sigh',
      cadenceBpm: 6.0,
      source: 'demo',
      beforeBpm: 70,
      afterBpm: 64,
      beforeBalance: 55,
      afterBalance: 74,
      beforeHrvMs: 40,
      afterHrvMs: 52
    });
    const stored = loadCalmJournal();
    assert.equal(stored.length, 1);
    assert.equal(stored[0].source, 'demo');
  });
});

test('time-of-day suggestion and daily 3D spotlight return valid deterministic specs', () => {
  assert.equal(getTimeOfDaySuggestion(new Date(2026, 11, 23, 8, 0)).periodLabel, 'Morning');
  assert.equal(getTimeOfDaySuggestion(new Date(2026, 11, 23, 14, 0)).periodLabel, 'Midday');
  assert.equal(getTimeOfDaySuggestion(new Date(2026, 11, 23, 21, 0)).periodLabel, 'Evening');

  const sp = getDaily3DSpotlight(new Date(Date.UTC(2026, 11, 23)));
  assert.ok(['horizon', 'cymatic', 'vessel', 'mind', 'peace'].includes(sp.chamberId));
  assert.equal(sp.lookIndex, 0);
});

test('palmHaptics defaults off, no-ops safely in Node, and maps distinct phase patterns', () => {
  assert.equal(palmHaptics.isEnabled(), false);
  assert.doesNotThrow(() => palmHaptics.onBreathPhase('Inhale'));
  assert.deepEqual(getVibrationPatternForPhase('Inhale'), [18, 45, 24]);
  assert.deepEqual(getVibrationPatternForPhase('Exhale'), [32]);
  assert.deepEqual(getVibrationPatternForPhase('Hold (Full)'), [12]);
});

test('getTutorialForLook provides guides for all 25 Chamber x Look combinations', () => {
  const chambers: AlienChamberId[] = ['horizon', 'cymatic', 'vessel', 'mind', 'peace'];
  for (const ch of chambers) {
    for (let lk = 0; lk < 5; lk++) {
      const beats = getTutorialForLook(ch, lk as AlienLookIndex);
      assert.ok(beats && beats.length >= 4, `Expected >= 4 tutorial beats for ${ch}:${lk}`);
      if (ch === 'horizon') {
        assert.equal(beats.length, 5, 'Horizon keeps curated 5-beat 3D tutorials untouched');
      }
    }
  }
});
