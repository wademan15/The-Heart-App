/**
 * Keeps raw recordings on the device while they run (IndexedDB `heart-recordings`): a small piece
 * every few seconds, so a closed tab, a crash or an empty battery costs seconds, not the session.
 * Where IndexedDB is missing the recordings live in memory until the page closes.
 */
import { requestDurableStorage } from './durableStorage.ts';
import {
  SessionFlightRecorder,
  joinRecording,
  type HeartFlightRecordingV1,
  type RecordedPacerEvent,
  type RecordingInfo,
  type RecordingPiece,
  type RecordingStart
} from './sessionRecorder.ts';

export interface StoredRecording extends RecordingInfo {
  id: string;
  /** Rough file size */
  bytes: number;
  state: 'running' | 'done' | 'cut-short';
}

export interface RecordingBackend {
  readonly persistent: boolean;
  /** Writes the recording's entry and its new pieces together, or nothing at all. */
  write(rec: StoredRecording, pieces: readonly NumberedPiece[]): Promise<void>;
  list(): Promise<StoredRecording[]>;
  pieces(id: string): Promise<RecordingPiece[]>;
  remove(id: string): Promise<void>;
}

interface NumberedPiece {
  n: number;
  piece: RecordingPiece;
}

const DB_NAME = 'heart-recordings';
const INFO_STORE = 'recordings';
/** Pieces by [recording id, number] */
const PIECE_STORE = 'pieces';

export function createMemoryBackend(): RecordingBackend {
  const entries = new Map<string, { rec: StoredRecording; pieces: RecordingPiece[] }>();
  return {
    persistent: false,
    write: async (rec, added) => {
      const pieces = entries.get(rec.id)?.pieces ?? [];
      for (const { n, piece } of added) pieces[n] = piece;
      entries.set(rec.id, { rec, pieces });
    },
    list: async () => [...entries.values()].map(e => e.rec),
    pieces: async id => [...(entries.get(id)?.pieces ?? [])],
    remove: async id => void entries.delete(id)
  };
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(INFO_STORE, { keyPath: 'id' });
      req.result.createObjectStore(PIECE_STORE);
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  });
}

async function createIndexedDbBackend(): Promise<RecordingBackend> {
  const db = await openDb();
  const piecesOf = (id: string) => IDBKeyRange.bound([id, 0], [id, Infinity]);
  const change = (work: (info: IDBObjectStore, pieces: IDBObjectStore) => void): Promise<void> =>
    new Promise((resolve, reject) => {
      const tx = db.transaction([INFO_STORE, PIECE_STORE], 'readwrite');
      work(tx.objectStore(INFO_STORE), tx.objectStore(PIECE_STORE));
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  const readAll = <T>(store: string, range?: IDBKeyRange): Promise<T[]> =>
    new Promise((resolve, reject) => {
      const req = db.transaction(store).objectStore(store).getAll(range);
      req.onsuccess = () => resolve(req.result as T[]);
      req.onerror = () => reject(req.error);
    });
  return {
    persistent: true,
    write: (rec, added) =>
      change((info, pieces) => {
        info.put(rec);
        for (const { n, piece } of added) pieces.put(piece, [rec.id, n]);
      }),
    list: () => readAll<StoredRecording>(INFO_STORE),
    pieces: id => readAll<RecordingPiece>(PIECE_STORE, piecesOf(id)),
    remove: id =>
      change((info, pieces) => {
        info.delete(id);
        pieces.delete(piecesOf(id));
      })
  };
}

const lockName = (id: string) => `heart-recording-${id}`;
const getLocks = (): LockManager | undefined => (typeof navigator === 'undefined' ? undefined : navigator.locks);

/** Held for as long as this page records. The browser frees it when the page dies, however it dies. */
function holdLock(id: string): () => void {
  let release = () => {};
  const recording = new Promise<void>(resolve => (release = resolve));
  getLocks()?.request(lockName(id), () => recording).catch(() => {});
  return release;
}

/** Whether some page, this one or another tab, is still recording it */
async function isHeld(id: string): Promise<boolean> {
  const locks = getLocks();
  return locks ? locks.request(lockName(id), { ifAvailable: true }, lock => lock === null) : false;
}

export class RecordingVault {
  private backend: Promise<RecordingBackend> | null = null;
  private readonly open: () => Promise<RecordingBackend>;
  private readonly listeners = new Set<() => void>();
  /** Pieces the browser refused to store, for example on a full disk. They stay in memory. */
  private readonly unsaved = new Map<string, NumberedPiece[]>();
  private queue: Promise<void> = Promise.resolve();

  constructor(open: () => Promise<RecordingBackend> = createIndexedDbBackend) {
    this.open = open;
  }

  private getBackend(): Promise<RecordingBackend> {
    this.backend ??= this.open().catch(err => {
      console.warn('Recordings are in memory only', err);
      return createMemoryBackend();
    });
    return this.backend;
  }

  /** False when recordings are gone after the page closes. */
  async isPersistent(): Promise<boolean> {
    return (await this.getBackend()).persistent;
  }

  /** Called after a recording starts, ends or is deleted. Returns the unsubscribe function. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }

  /** Writes in the order of the calls. A piece that cannot be stored is tried again with the next one. */
  save(rec: StoredRecording, added: NumberedPiece | null, announce: boolean): Promise<void> {
    if (added) this.unsaved.set(rec.id, [...(this.unsaved.get(rec.id) ?? []), added]);
    this.queue = this.queue.then(async () => {
      const waiting = this.unsaved.get(rec.id) ?? [];
      try {
        await (await this.getBackend()).write(rec, waiting);
        const rest = (this.unsaved.get(rec.id) ?? []).filter(p => !waiting.includes(p));
        if (rest.length > 0) this.unsaved.set(rec.id, rest);
        else this.unsaved.delete(rec.id);
      } catch (err) {
        console.warn('A piece of the recording could not be stored yet', err);
      }
      if (announce) this.changed();
    });
    return this.queue;
  }

  /** Newest first */
  async list(): Promise<StoredRecording[]> {
    const all = await (await this.getBackend()).list();
    return all.sort((a, b) => b.startedAtMs - a.startedAtMs);
  }

  async pieces(id: string): Promise<RecordingPiece[]> {
    await this.queue;
    const stored = await (await this.getBackend()).pieces(id);
    for (const { n, piece } of this.unsaved.get(id) ?? []) stored[n] = piece;
    return stored;
  }

  async load(rec: StoredRecording): Promise<HeartFlightRecordingV1> {
    return joinRecording(rec, await this.pieces(rec.id));
  }

  async remove(id: string): Promise<void> {
    this.unsaved.delete(id);
    await (await this.getBackend()).remove(id);
    this.changed();
  }

  /** Marks the recordings whose page is gone as cut short, and returns the ones it just found. */
  async findCutShort(isRunning: (id: string) => Promise<boolean> = isHeld): Promise<StoredRecording[]> {
    const found: StoredRecording[] = [];
    for (const rec of await this.list()) {
      if (rec.state !== 'running' || (await isRunning(rec.id))) continue;
      const cut: StoredRecording = { ...rec, state: 'cut-short' };
      await this.save(cut, null, false);
      found.push(cut);
    }
    if (found.length > 0) this.changed();
    return found;
  }
}

/**
 * Runs a recording from start to stop: the recorder catches the data, the vault keeps each piece.
 * A session longer than one file runs on into the next part without losing a sample.
 */
export class RecordingKeeper {
  readonly recorder = new SessionFlightRecorder();
  private readonly vault: RecordingVault;
  private meta: RecordingStart | null = null;
  private current: { id: string; pieces: number; bytes: number } | null = null;
  private lastPacer: Omit<RecordedPacerEvent, 'dt'> | null = null;
  private releaseLock = () => {};
  private sessionStartMs = 0;
  private part = 0;

  constructor(vault: RecordingVault) {
    this.vault = vault;
  }

  /** Time since the person pressed record, over all parts */
  elapsedMs(nowMs = Date.now()): number {
    return this.current ? Math.max(0, nowMs - this.sessionStartMs) : 0;
  }

  start(meta: RecordingStart, nowMs = Date.now()): void {
    this.sessionStartMs = nowMs;
    this.part = 0;
    this.lastPacer = null;
    requestDurableStorage();
    this.startPart(meta, nowMs);
  }

  private startPart(meta: RecordingStart, nowMs: number): void {
    const id = `${nowMs}-${Math.random().toString(36).slice(2, 8)}`;
    const current = { id, pieces: 0, bytes: 0 };
    this.part += 1;
    this.meta = meta;
    this.current = current;
    this.releaseLock = holdLock(id);
    this.recorder.start({ ...meta, startedAtMs: nowMs }, piece => {
      current.bytes += piece.hr.length + piece.ecg.length + piece.acc.length + piece.pacer.length;
      void this.vault.save(this.entry('running'), { n: current.pieces++, piece }, false);
      queueMicrotask(() => this.tick());
    });
    if (this.lastPacer) this.recorder.recordPacer(this.lastPacer, nowMs);
    void this.vault.save(this.entry('running', nowMs), null, true);
  }

  private entry(state: StoredRecording['state'], nowMs = Date.now()): StoredRecording {
    const { id, bytes } = this.current!;
    return { ...this.recorder.info(nowMs), id, bytes, state };
  }

  recordPacer(ev: Omit<RecordedPacerEvent, 'dt'>): void {
    this.lastPacer = ev;
    this.recorder.recordPacer(ev);
  }

  /** Moves on to the next part when the current file is full. */
  private tick(nowMs = Date.now()): void {
    if (!this.current || !this.recorder.isCapReached(nowMs)) return;
    const meta = this.meta!;
    void this.stop(nowMs);
    this.startPart(meta, nowMs);
  }

  /** Stores what is still in memory, for a page that may be about to go away. */
  flush(): void {
    this.recorder.flush();
  }

  /** Ends the recording. Resolves with its last part once that is stored, and how many parts there are. */
  async stop(nowMs = Date.now()): Promise<{ rec: StoredRecording; parts: number } | null> {
    if (!this.current) return null;
    this.recorder.stop(nowMs);
    const rec = this.entry('done', nowMs);
    const release = this.releaseLock;
    const parts = this.part;
    this.current = null;
    await this.vault.save(rec, null, true);
    release();
    return { rec, parts };
  }
}

export const recordingVault = new RecordingVault();
export const recordingKeeper = new RecordingKeeper(recordingVault);
