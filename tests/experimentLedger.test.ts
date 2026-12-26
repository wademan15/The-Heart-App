import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  appendRecord,
  canonicalJson,
  createLedger,
  isLedgerState,
  mergeLedger,
  sha256Hex,
  verifyLedger,
  type LedgerRecord,
  type LedgerState
} from '../services/experimentLedger.ts';
import { ExperimentLedgerStore, createMemoryBackend } from '../services/experimentLedgerStore.ts';

const record = (id: string, extra: Partial<LedgerRecord> = {}): LedgerRecord => ({
  id,
  experiment: 'hunch',
  status: 'completed',
  protocolVersion: 4,
  startedAt: 1000,
  endedAt: 2000,
  counts: { rounds: 10 },
  primary: { diffBpm: 0.4, pPermutation: null },
  dataHash: 'abc',
  ...extra
});
const chain = (name: string, ids: string[]): LedgerState =>
  ids.reduce((s, id, i) => appendRecord(s, record(id), 100 + i), createLedger(name, 1));

test('sha256Hex agrees with node for every padding length and for non-ASCII text', () => {
  for (let n = 0; n < 200; n++) {
    const text = 'a\u00e9'.repeat(n) + 'x'.repeat(n % 5);
    assert.equal(sha256Hex(text), createHash('sha256').update(text, 'utf8').digest('hex'));
  }
});

test('canonicalJson ignores key order and undefined, and survives a JSON round trip', () => {
  const v = { b: [1, null, { d: -0, c: 'x' }], a: undefined, e: NaN };
  assert.equal(canonicalJson(v), '{"b":[1,null,{"c":"x","d":0}],"e":null}');
  assert.equal(canonicalJson(JSON.parse(JSON.stringify(v))), canonicalJson(v));
});

test('the chain verifies, and any edit, removal or reorder breaks it', () => {
  const s = chain('phone', ['a', 'b', 'c']);
  assert.deepEqual(verifyLedger(s), { ok: true, brokenAt: null });
  assert.deepEqual(verifyLedger(JSON.parse(JSON.stringify(s))), { ok: true, brokenAt: null });

  const edited = structuredClone(s);
  edited.entries[1].record.primary.diffBpm = 9;
  assert.deepEqual(verifyLedger(edited), { ok: false, brokenAt: 2 });
  assert.equal(verifyLedger({ ...s, entries: [s.entries[0], s.entries[2]] }).ok, false);
  assert.equal(verifyLedger({ ...s, entries: s.entries.slice(0, 2) }).ok, false, 'cut-off tail');
  assert.equal(verifyLedger({ ...s, entries: [s.entries[1], s.entries[0], s.entries[2]] }).ok, false);
});

test('a session is recorded once; merging adds by id and repeating it changes nothing', () => {
  const phone = chain('phone', ['a', 'b']);
  assert.equal(appendRecord(phone, record('a', { status: 'stopped' }), 9), phone);

  const pc = chain('pc', ['b', 'c', 'd']);
  const m = mergeLedger(phone, pc, 50);
  assert.deepEqual(m.added.map(r => r.id), ['c', 'd']);
  assert.deepEqual([m.alreadyHere, m.conflicts], [1, 0]);
  assert.equal(verifyLedger(m.state).ok, true);
  assert.deepEqual(m.state.entries[2].importedFrom, { ledgerId: 'pc', hash: pc.entries[1].hash });

  const again = mergeLedger(m.state, pc, 60);
  assert.equal(again.state, m.state);
  assert.equal(again.added.length, 0);

  const other = appendRecord(createLedger('x', 1), record('a', { status: 'stopped' }), 1);
  assert.equal(mergeLedger(phone, other, 1).conflicts, 1);
});

test('isLedgerState refuses malformed entries', () => {
  assert.equal(isLedgerState(chain('p', ['a'])), true);
  const bad: any = chain('p', ['a']);
  bad.entries[0].record.primary.diffBpm = 'high';
  assert.equal(isLedgerState(bad), false);
  assert.equal(isLedgerState({ entries: [] }), false);
});

test('the store appends, merges, starts fresh, and falls back to memory', async () => {
  const store = new ExperimentLedgerStore(async () => createMemoryBackend());
  await Promise.all([store.append([record('a')]), store.append([record('b')])]);
  assert.equal((await store.read()).entries.length, 2);
  assert.equal((await store.merge(chain('pc', ['b', 'c']))).added.length, 1);
  const before = (await store.read()).ledgerId;
  const fresh = await store.startNew();
  assert.equal(fresh.entries.length, 0);
  assert.notEqual(fresh.ledgerId, before);

  const warn = console.warn;
  console.warn = () => {};
  const broken = new ExperimentLedgerStore(async () => {
    throw new Error('blocked');
  });
  assert.equal((await broken.append([record('a')])).entries.length, 1);
  assert.equal(await broken.isPersistent(), false);
  console.warn = warn;
});
