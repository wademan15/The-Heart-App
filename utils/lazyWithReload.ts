import React from 'react';
import { liveSessionGate } from '../services/liveSessionGate.ts';

export const CHUNK_RELOAD_STORAGE_KEY = 'heartapp_chunk_reload_ts';
export const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

const CHUNK_ERROR_PATTERNS = [
  'failed to fetch dynamically imported module',
  'error loading dynamically imported module',
  'importing a module script failed',
  'unable to preload css',
  'chunkloaderror'
] as const;

let reloadInFlight = false;

export function resetChunkReloadStateForTests(): void {
  reloadInFlight = false;
}

export function isChunkLoadError(err: unknown): boolean {
  if (!err) return false;
  const name = typeof err === 'object' && err !== null && 'name' in err ? String((err as { name?: unknown }).name ?? '') : '';
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message?: unknown }).message ?? '')
        : String(err);
  const haystack = `${name} ${msg}`.toLowerCase();
  return CHUNK_ERROR_PATTERNS.some((pattern) => haystack.includes(pattern));
}

function getSessionStorageSafe(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function triggerFreshReload(): void {
  if (typeof window === 'undefined') return;
  const href = window.location.href;
  const doReload = () => window.location.reload();
  if (typeof fetch === 'function') {
    fetch(href, { cache: 'reload' }).catch(() => {}).finally(doReload);
  } else {
    doReload();
  }
}

export interface ChunkReloadOptions {
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  now?: number;
  reload?: () => void;
  isLive?: () => boolean;
}

/** Reloads once onto the new build, but never during a live session: there the person decides (ModuleShield). */
export function attemptChunkSkewReload(opts: ChunkReloadOptions = {}): boolean {
  if (reloadInFlight) {
    return true;
  }
  if ((opts.isLive ?? (() => liveSessionGate.isLive()))()) {
    return false;
  }
  const storage = opts.storage !== undefined ? opts.storage : getSessionStorageSafe();
  const now = opts.now ?? Date.now();
  try {
    const lastRaw = storage?.getItem(CHUNK_RELOAD_STORAGE_KEY);
    if (lastRaw) {
      const lastTs = Number(lastRaw);
      if (Number.isFinite(lastTs) && now - lastTs >= 0 && now - lastTs < CHUNK_RELOAD_COOLDOWN_MS) {
        return false;
      }
    }
    storage?.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
  } catch {
    // Proceed even if sessionStorage is unavailable (e.g. strict privacy modes)
  }

  reloadInFlight = true;
  (opts.reload ?? triggerFreshReload)();
  return true;
}

export function forceChunkSkewReload(opts: Omit<ChunkReloadOptions, 'storage'> & { storage?: Pick<Storage, 'setItem'> | null } = {}): void {
  const storage = opts.storage !== undefined ? opts.storage : getSessionStorageSafe();
  const now = opts.now ?? Date.now();
  try {
    storage?.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
  } catch {
    // Ignore storage quota/privacy failures
  }
  reloadInFlight = true;
  (opts.reload ?? triggerFreshReload)();
}

export function installChunkSkewHandler(
  target: EventTarget | null = typeof window !== 'undefined' ? window : null,
  opts: ChunkReloadOptions = {}
): () => void {
  if (!target) return () => {};
  const onPreloadError = (event: Event) => {
    if (attemptChunkSkewReload(opts)) {
      event.preventDefault();
    }
  };
  target.addEventListener('vite:preloadError', onPreloadError);
  return () => {
    target.removeEventListener('vite:preloadError', onPreloadError);
  };
}

export function lazyWithReload<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return React.lazy(() =>
    factory().catch((err) => {
      if (isChunkLoadError(err) && attemptChunkSkewReload()) {
        return new Promise<{ default: T }>(() => {});
      }
      throw err;
    })
  );
}
