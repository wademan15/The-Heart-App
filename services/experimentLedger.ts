/**
 * Append-only record of heart experiment sessions. Every entry carries the hash of the entry
 * before it, so changing, removing or reordering an entry breaks the chain. Pure: storage
 * lives in experimentLedgerStore.ts.
 */

export type ExperimentKind = 'hunch' | 'field';

/** What happened in one started session. Never changes once it is in the ledger. */
export interface LedgerRecord {
  id: string;
  experiment: ExperimentKind;
  status: 'completed' | 'stopped';
  stopReason?: string;
  /** Null for sessions recorded before protocol versions existed */
  protocolVersion: number | null;
  /** Recorded with a method older than the frozen protocols: listed, never pooled */
  earlierMethod?: true;
  startedAt: number;
  endedAt: number;
  counts: Record<string, number>;
  primary: Record<string, number | null>;
  /** Hash of the raw data this record was computed from */
  dataHash: string;
}

export interface LedgerEntry {
  seq: number;
  addedAt: number;
  record: LedgerRecord;
  /** Set when the entry came from another device's ledger */
  importedFrom?: { ledgerId: string; hash: string };
  prevHash: string;
  hash: string;
}

export interface LedgerState {
  ledgerId: string;
  createdAt: number;
  entries: LedgerEntry[];
  /** Hash of the newest entry, or of the ledger's own id while it is empty */
  head: string;
}

export interface LedgerCheck {
  ok: boolean;
  /** 1-based number of the first entry that does not fit the chain */
  brokenAt: number | null;
}

/** JSON with sorted keys and no undefined values, so equal content always gives equal text. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const parts = Object.keys(obj)
    .filter(k => obj[k] !== undefined)
    .sort()
    .map(k => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`);
  return `{${parts.join(',')}}`;
}

/** Square-root (2) and cube-root (3) fraction bits of the first primes, as SHA-256 defines them. */
function primeFractionWords(count: number, root: 2 | 3): Uint32Array {
  const out = new Uint32Array(count);
  let found = 0;
  for (let n = 2; found < count; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
    if (!prime) continue;
    const r = root === 2 ? Math.sqrt(n) : Math.cbrt(n);
    out[found++] = (r - Math.floor(r)) * 0x100000000;
  }
  return out;
}
const SHA_H0 = primeFractionWords(8, 2);
const SHA_K = primeFractionWords(64, 3);

/**
 * SHA-256 as hex. Synchronous on purpose: an IndexedDB transaction closes while a
 * crypto.subtle promise is pending, and an append must read and write in one transaction.
 */
export function sha256Hex(text: string): string {
  const msg = new TextEncoder().encode(text);
  const total = ((msg.length + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(total);
  buf.set(msg);
  buf[msg.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(total - 8, Math.floor(msg.length / 0x20000000));
  view.setUint32(total - 4, (msg.length << 3) >>> 0);

  const h = Uint32Array.from(SHA_H0);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }
    let [a, b, c, d, e, f, g, k] = h;
    for (let i = 0; i < 64; i++) {
      const t1 =
        (k + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[i] + w[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      k = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h[0] += a;
    h[1] += b;
    h[2] += c;
    h[3] += d;
    h[4] += e;
    h[5] += f;
    h[6] += g;
    h[7] += k;
  }
  return Array.from(h, v => v.toString(16).padStart(8, '0')).join('');
}

export const hashOf = (value: unknown): string => sha256Hex(canonicalJson(value));

const genesisHash = (ledgerId: string, createdAt: number): string => hashOf({ ledgerId, createdAt });

export function createLedger(ledgerId: string, createdAt: number): LedgerState {
  return { ledgerId, createdAt, entries: [], head: genesisHash(ledgerId, createdAt) };
}

export function findRecord(state: LedgerState, id: string): LedgerRecord | null {
  return state.entries.find(e => e.record.id === id)?.record ?? null;
}

/** Adds one record at the end. A session that is already recorded is left exactly as it is. */
export function appendRecord(
  state: LedgerState,
  record: LedgerRecord,
  addedAt: number,
  importedFrom?: LedgerEntry['importedFrom']
): LedgerState {
  if (findRecord(state, record.id)) return state;
  const body: Omit<LedgerEntry, 'hash'> = {
    seq: state.entries.length + 1,
    addedAt,
    record,
    ...(importedFrom ? { importedFrom } : {}),
    prevHash: state.head
  };
  const entry: LedgerEntry = { ...body, hash: hashOf(body) };
  return { ...state, entries: [...state.entries, entry], head: entry.hash };
}

export function verifyLedger(state: LedgerState): LedgerCheck {
  let prev = genesisHash(state.ledgerId, state.createdAt);
  const seen = new Set<string>();
  for (let i = 0; i < state.entries.length; i++) {
    const { hash, ...body } = state.entries[i];
    if (body.seq !== i + 1 || body.prevHash !== prev || hash !== hashOf(body) || seen.has(body.record.id)) {
      return { ok: false, brokenAt: i + 1 };
    }
    seen.add(body.record.id);
    prev = hash;
  }
  // A cut-off tail leaves a valid but shorter chain that no longer reaches the stored head.
  return prev === state.head ? { ok: true, brokenAt: null } : { ok: false, brokenAt: state.entries.length + 1 };
}

export interface LedgerMerge {
  state: LedgerState;
  added: LedgerRecord[];
  alreadyHere: number;
  /** Same session id with different content. The local record stays. */
  conflicts: number;
}

/** Adds the sessions of another, already verified ledger that this one does not have yet. */
export function mergeLedger(local: LedgerState, incoming: LedgerState, addedAt: number): LedgerMerge {
  let state = local;
  const added: LedgerRecord[] = [];
  let alreadyHere = 0;
  let conflicts = 0;
  for (const entry of incoming.entries) {
    const mine = findRecord(state, entry.record.id);
    if (!mine) {
      state = appendRecord(state, entry.record, addedAt, { ledgerId: incoming.ledgerId, hash: entry.hash });
      added.push(entry.record);
    } else if (canonicalJson(mine) === canonicalJson(entry.record)) {
      alreadyHere++;
    } else {
      conflicts++;
    }
  }
  return { state, added, alreadyHere, conflicts };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function isLedgerRecord(v: unknown): v is LedgerRecord {
  if (!isObject(v)) return false;
  return (
    typeof v.id === 'string' &&
    v.id !== '' &&
    (v.experiment === 'hunch' || v.experiment === 'field') &&
    (v.status === 'completed' || v.status === 'stopped') &&
    (v.stopReason === undefined || typeof v.stopReason === 'string') &&
    (v.protocolVersion === null || isFiniteNumber(v.protocolVersion)) &&
    (v.earlierMethod === undefined || v.earlierMethod === true) &&
    isFiniteNumber(v.startedAt) &&
    isFiniteNumber(v.endedAt) &&
    typeof v.dataHash === 'string' &&
    isObject(v.counts) &&
    Object.values(v.counts).every(isFiniteNumber) &&
    isObject(v.primary) &&
    Object.values(v.primary).every(n => n === null || isFiniteNumber(n))
  );
}

/** Shape check for a ledger that comes from storage or a file. Says nothing about the chain. */
export function isLedgerState(v: unknown): v is LedgerState {
  if (!isObject(v)) return false;
  return (
    typeof v.ledgerId === 'string' &&
    isFiniteNumber(v.createdAt) &&
    typeof v.head === 'string' &&
    Array.isArray(v.entries) &&
    v.entries.every(
      e =>
        isObject(e) &&
        isFiniteNumber(e.seq) &&
        isFiniteNumber(e.addedAt) &&
        typeof e.prevHash === 'string' &&
        typeof e.hash === 'string' &&
        isLedgerRecord(e.record)
    )
  );
}
