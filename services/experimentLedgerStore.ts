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

const DB_NAME = 'heart-experiments';
const DB_VERSION = 1;
const LEDGER_STORE = 'ledger';
const CURRENT = 'current';

interface LedgerBackend {
  readonly persistent: boolean;
  /** Atomically replaces the stored ledger with `change(stored)`. */
  update(change: (stored: LedgerState) => LedgerState): Promise<LedgerState>;
}

const freshLedger = (): LedgerState => {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0'));
  return createLedger(id.join(''), Date.now());
};

export function createMemoryBackend(): LedgerBackend {
  let state = freshLedger();
  return {
    persistent: false,
    update: async change => (state = change(state))
  };
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => req.result.createObjectStore(LEDGER_STORE);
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
      })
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

  startNew(): Promise<LedgerState> {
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
