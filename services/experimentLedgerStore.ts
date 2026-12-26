/**
 * Keeps the experiment ledger in IndexedDB (`heart-experiments`). Each change reads and writes
 * inside one transaction, so two open tabs cannot overwrite each other's entries. Where
 * IndexedDB is missing (tests, some private windows) the ledger lives in memory.
 */
import {
  appendRecord,
  createLedger,
  isLedgerState,
  mergeLedger,
  type LedgerMerge,
  type LedgerRecord,
  type LedgerState
} from './experimentLedger.ts';
import { isFieldRun, type FieldRun } from './fieldExperimentDsp.ts';

const DB_NAME = 'heart-experiments';
const DB_VERSION = 2;
const LEDGER_STORE = 'ledger';
/** Raw seconds of Heart Field runs, by run id */
const RUN_STORE = 'fieldRuns';
const CURRENT = 'current';

interface LedgerBackend {
  readonly persistent: boolean;
  /** Atomically replaces the stored ledger with `change(stored)`. */
  update(change: (stored: LedgerState) => LedgerState): Promise<LedgerState>;
  readRuns(): Promise<FieldRun[]>;
  putRuns(runs: readonly FieldRun[]): Promise<void>;
  clearRuns(): Promise<void>;
}

const freshLedger = (): LedgerState => {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0'));
  return createLedger(id.join(''), Date.now());
};

export function createMemoryBackend(): LedgerBackend {
  let state = freshLedger();
  const runs = new Map<string, FieldRun>();
  return {
    persistent: false,
    update: async change => (state = change(state)),
    readRuns: async () => [...runs.values()],
    putRuns: async changed => changed.forEach(r => runs.set(r.id, r)),
    clearRuns: async () => runs.clear()
  };
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      for (const name of [LEDGER_STORE, RUN_STORE]) {
        if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
      }
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('heart-experiments is held open by an older tab'));
  });
}

async function createIndexedDbBackend(): Promise<LedgerBackend> {
  const db = await openDb();
  const changeRuns = (change: (store: IDBObjectStore) => void): Promise<void> =>
    new Promise((resolve, reject) => {
      const tx = db.transaction(RUN_STORE, 'readwrite');
      change(tx.objectStore(RUN_STORE));
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  return {
    persistent: true,
    update: change =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(LEDGER_STORE, 'readwrite');
        const store = tx.objectStore(LEDGER_STORE);
        const read = store.get(CURRENT);
        let next: LedgerState;
        read.onsuccess = () => {
          try {
            const stored = isLedgerState(read.result) ? read.result : freshLedger();
            next = change(stored);
            if (next !== read.result) store.put(next, CURRENT);
          } catch (err) {
            reject(err);
            tx.abort();
          }
        };
        tx.oncomplete = () => resolve(next);
        tx.onerror = tx.onabort = () => reject(tx.error);
      }),
    readRuns: () =>
      new Promise((resolve, reject) => {
        const req = db.transaction(RUN_STORE).objectStore(RUN_STORE).getAll();
        req.onsuccess = () => resolve(req.result.filter(isFieldRun));
        req.onerror = () => reject(req.error);
      }),
    putRuns: runs => changeRuns(store => runs.forEach(r => store.put(r, r.id))),
    clearRuns: () => changeRuns(store => store.clear())
  };
}

export class ExperimentLedgerStore {
  private backend: Promise<LedgerBackend> | null = null;
  private readonly open: () => Promise<LedgerBackend>;

  constructor(open: () => Promise<LedgerBackend> = createIndexedDbBackend) {
    this.open = open;
  }

  private getBackend(): Promise<LedgerBackend> {
    this.backend ??= this.open().catch(err => {
      console.warn('Experiment ledger is in memory only', err);
      return createMemoryBackend();
    });
    return this.backend;
  }

  private async update(change: (stored: LedgerState) => LedgerState): Promise<LedgerState> {
    return (await this.getBackend()).update(change);
  }

  /** False when the ledger will be gone after the page closes. */
  async isPersistent(): Promise<boolean> {
    return (await this.getBackend()).persistent;
  }

  read(): Promise<LedgerState> {
    return this.update(s => s);
  }

  append(records: readonly LedgerRecord[]): Promise<LedgerState> {
    return this.update(s => records.reduce((acc, r) => appendRecord(acc, r, Date.now()), s));
  }

  async merge(incoming: LedgerState): Promise<LedgerMerge> {
    let result!: LedgerMerge;
    await this.update(s => (result = mergeLedger(s, incoming, Date.now())).state);
    return result;
  }

  /** Raw field runs, oldest first. */
  async readRuns(): Promise<FieldRun[]> {
    const runs = await (await this.getBackend()).readRuns();
    return runs.sort((a, b) => a.startedAt - b.startedAt);
  }

  async putRuns(runs: readonly FieldRun[]): Promise<void> {
    await (await this.getBackend()).putRuns(runs);
  }

  /** Erases every entry and every raw run. */
  async startNew(): Promise<LedgerState> {
    await (await this.getBackend()).clearRuns();
    return this.update(freshLedger);
  }
}

export const experimentLedgerStore = new ExperimentLedgerStore();

/** Asks the browser not to clear this site's storage when space runs low. */
export function requestDurableStorage(): void {
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    navigator.storage.persist().catch(() => {});
  }
}
