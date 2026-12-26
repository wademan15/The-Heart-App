import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear()
  }
});

const store = await import('../services/retentionStore.ts');
const journal = await import('../services/calmSessionJournal.ts');
type Session = Parameters<typeof store.saveRetentionSession>[0];

const strap = { isConnected: true, isSimulating: false };

const make = (id: string, over: Partial<Session> = {}): Session => ({
  id,
  startedAt: Date.now() - 600000,
  durationSec: 600,
  program: 'ROUNDS',
  measuring: false,
  completed: true,
  baseline: { hr: 66, rmssd: 40, seconds: 60 },
  closing: { hr: 61, rmssd: 55, seconds: 60 },
  holds: [
    {
      index: 0, lung: 'empty', holdSec: 62, targetSec: 90, endedBy: 'tap', chargeBreaths: 30, cleanPct: 98,
      startHr: 80, lowestHr: 58, lowestAtSec: 44, dropBpm: 22, dropPct: 27.5, slowingPer10s: 5, endHr: 59,
      reboundHr: 92, reboundAtSec: 9, settleSec: null, holdRmssd: 48
    }
  ],
  ...over
});

beforeEach(() => mem.clear());

test('demo and strapless sessions are never written', () => {
  assert.equal(store.saveRetentionSession(make('a'), { isConnected: true, isSimulating: true }).saved, false);
  assert.equal(store.saveRetentionSession(make('b'), { isConnected: false, isSimulating: false }).saved, false);
  assert.equal(mem.size, 0);
});

test('a strap session survives a reload; the newest 300 are kept', () => {
  assert.equal(store.saveRetentionSession(make('first', { completed: false }), strap).saved, true);
  assert.equal(store.loadRetentionSessions()[0].holds[0].lowestHr, 58);
  for (let i = 0; i < 305; i++) store.saveRetentionSession(make(`s${i}`, { completed: false }), strap);
  const all = store.loadRetentionSessions();
  assert.equal(all.length, 300);
  assert.equal(all[0].id, 's304');
});

test('the earlier hold log still gives the empty-lung best, and damaged data is ignored', () => {
  assert.equal(store.loadLegacyBestSec(), 0);
  mem.set(store.RETENTION_LEGACY_KEY, JSON.stringify([{ holdSec: 48 }, { holdSec: 71 }, null, { holdSec: 'x' }]));
  assert.equal(store.loadLegacyBestSec(), 71);
  mem.set(store.RETENTION_SESSIONS_KEY, '{broken');
  assert.deepEqual(store.loadRetentionSessions(), []);
  store.clearRetentionHistory();
  assert.equal(store.loadLegacyBestSec(), 0);
});

test('a finished session counts as a practice day but stays out of the comfort band and Coherence Memory', () => {
  store.saveRetentionSession(make('done'), strap);
  const entries = journal.loadCalmJournal();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].kind, 'retention');
  assert.equal(entries[0].beforeBpm, 66);
  assert.equal(entries[0].afterHrvMs, 55);
  assert.equal(journal.computeRhythmPath(entries).activeDays7d, 1);
  assert.equal(journal.computeComfortBand(entries).count7d, 0);
  assert.equal(journal.computeComfortBand([{ ...entries[0], afterBalance: 80 }]).count7d, 0);
  assert.deepEqual([...mem.keys()].sort(), [journal.CALM_JOURNAL_STORAGE_KEY, store.RETENTION_SESSIONS_KEY].sort());
  store.saveRetentionSession(make('early', { completed: false }), strap);
  assert.equal(journal.loadCalmJournal().length, 1);
});

test('CSV has one row per hold with a cell for every column', () => {
  const lines = store.retentionToCsv([make('a')]).split('\n');
  assert.equal(lines.length, 2);
  assert.equal(lines[0].split(',').length, lines[1].split(',').length);
  assert.match(lines[1], /^a,.*,ROUNDS,1,empty,62,/);
});
