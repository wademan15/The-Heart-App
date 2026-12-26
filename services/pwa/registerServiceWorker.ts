import { audioArbiter } from '../audioArbiter.ts';
import { liveSessionGate } from '../liveSessionGate.ts';
import { watchInstallPrompt } from './installPrompt.ts';

/**
 * Registers the offline worker and decides when a new version may take over.
 * A page with a live session is never reloaded: the new version waits for the gate to turn off.
 */

const UPDATE_CHECK_MS = 30 * 60 * 1000;
const FRESH_PAGE_MS = 30_000;
export const UPDATE_RELOAD_STORAGE_KEY = 'heartapp_update_reload_ts';
export const UPDATE_RELOAD_COOLDOWN_MS = 60_000;

export type UpdateAction = 'hold' | 'apply' | 'offer';

export interface UpdateSituation {
  /** A session, a sound, or half-typed text would be lost by a reload. */
  live: boolean;
  pageAgeMs: number;
  hidden: boolean;
  /** The person has already tapped or typed on this page. */
  touched?: boolean;
}

export function updateAction({ live, pageAgeMs, hidden, touched = false }: UpdateSituation): UpdateAction {
  if (live) return 'hold';
  if (hidden || (pageAgeMs < FRESH_PAGE_MS && !touched)) return 'apply';
  return 'offer';
}

/** False when an automatic reload just happened, or when that cannot be known. */
export function canAutoReload(storage: Pick<Storage, 'getItem'> | null, now: number): boolean {
  if (!storage) return false;
  try {
    const last = Number(storage.getItem(UPDATE_RELOAD_STORAGE_KEY) ?? 0);
    return !(now - last >= 0 && now - last < UPDATE_RELOAD_COOLDOWN_MS);
  } catch {
    return false;
  }
}

export interface OfflineStatus {
  sha: string;
  ready: boolean;
}

let offlineReady = false;
const offlineListeners = new Set<() => void>();

/** True only when every file of the build on screen is stored on this device. */
export const isOfflineReady = (): boolean => offlineReady;

export function subscribeOfflineReady(listener: () => void): () => void {
  offlineListeners.add(listener);
  return () => {
    offlineListeners.delete(listener);
  };
}

function setOfflineReady(next: boolean): void {
  if (next === offlineReady) return;
  offlineReady = next;
  offlineListeners.forEach((listener) => listener());
}

function askWorker(worker: ServiceWorker): Promise<OfflineStatus | null> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => resolve(null), 10_000);
    channel.port1.onmessage = (event: MessageEvent<OfflineStatus>) => {
      window.clearTimeout(timer);
      channel.port1.close();
      resolve(event.data);
    };
    worker.postMessage({ type: 'STATUS' }, [channel.port2]);
  });
}

function sessionStorageOrNull(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function isTyping(): boolean {
  const el = document.activeElement;
  if (el instanceof HTMLTextAreaElement) return el.value.length > 0;
  return el instanceof HTMLInputElement && /^(text|search|number|email)$/.test(el.type) && el.value.length > 0;
}

/** The only place in this feature that reloads the page. */
function reloadForUpdate(): void {
  try {
    sessionStorageOrNull()?.setItem(UPDATE_RELOAD_STORAGE_KEY, String(Date.now()));
  } catch {
    // Storage blocked: canAutoReload() then refuses the next automatic reload
  }
  window.location.reload();
}

const CHIP_ID = 'heart-update-chip';

function hideChip(): void {
  document.getElementById(CHIP_ID)?.remove();
}

function showChip(onUpdate: () => void): void {
  if (document.getElementById(CHIP_ID)) return;
  const chip = document.createElement('div');
  chip.id = CHIP_ID;
  chip.setAttribute('role', 'status');
  chip.style.cssText = [
    'position:fixed',
    'left:50%',
    'transform:translateX(-50%)',
    'bottom:calc(58px + env(safe-area-inset-bottom, 0px) + 12px)',
    'z-index:49',
    'display:flex',
    'align-items:center',
    'gap:4px',
    'padding:2px 4px 2px 16px',
    'border-radius:999px',
    'white-space:nowrap',
    'font:500 13px/1.2 var(--ht-font-body)',
    'color:var(--ht-text)',
    'background:rgb(var(--ht-card-rgb))',
    'border:1px solid rgb(var(--ht-border-rgb))'
  ].join(';');
  const label = document.createElement('span');
  label.textContent = 'New version ready.';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Update';
  button.style.cssText =
    'min-height:44px;padding:0 12px;border:0;background:none;font:inherit;font-weight:700;color:inherit;text-decoration:underline;text-underline-offset:3px;cursor:pointer';
  button.addEventListener('click', onUpdate);
  chip.append(label, button);
  document.body.append(chip);
}

async function removeOfflineApp(): Promise<void> {
  const registrations = await navigator.serviceWorker.getRegistrations();
  const scope = new URL(import.meta.env.BASE_URL, window.location.href).href;
  await Promise.all(registrations.filter((reg) => reg.scope === scope).map((reg) => reg.unregister()));
  const names = await caches.keys();
  await Promise.all(names.filter((name) => /^heart-(shell|media)-/.test(name)).map((name) => caches.delete(name)));
}

async function startOfflineApp(touchedSinceLoad: () => boolean): Promise<void> {
  const container = navigator.serviceWorker;
  const runningSha = __BUILD_STAMP__.split(' · ').pop() ?? '';
  let hadController = container.controller !== null;
  let workerIsNewer = false;
  let reloadWhenReady = false;

  const registration = await container.register(`${import.meta.env.BASE_URL}sw.js`, {
    scope: import.meta.env.BASE_URL,
    updateViaCache: 'none'
  });

  const isLive = () => liveSessionGate.isLive() || isTyping();

  const takeUpdate = () => {
    const waiting = registration.waiting;
    if (!waiting) {
      reloadForUpdate();
      return;
    }
    reloadWhenReady = true;
    waiting.addEventListener('statechange', () => {
      if (waiting.state === 'activated') onTakeover();
    });
    waiting.postMessage({ type: 'SKIP_WAITING' });
  };

  const evaluate = () => {
    // During the very first install the worker passes through "waiting" with nothing to replace
    const updateReady = workerIsNewer || (registration.waiting !== null && registration.active !== null);
    if (!updateReady || reloadWhenReady) {
      hideChip();
      return;
    }
    const action = updateAction({
      live: isLive(),
      pageAgeMs: performance.now(),
      hidden: document.visibilityState === 'hidden',
      touched: touchedSinceLoad()
    });
    if (action === 'hold') {
      hideChip();
    } else if (action === 'apply' && canAutoReload(sessionStorageOrNull(), Date.now())) {
      takeUpdate();
    } else {
      showChip(takeUpdate);
    }
  };

  const onTakeover = () => {
    workerIsNewer = true;
    const wanted = reloadWhenReady;
    reloadWhenReady = false;
    // A session may have started between the request and the takeover
    if (wanted && !isLive()) reloadForUpdate();
    else evaluate();
  };

  const readStatus = async () => {
    const worker = container.controller;
    const status = worker ? await askWorker(worker) : null;
    if (!status) return;
    setOfflineReady(status.ready && status.sha === runningSha);
    if (status.sha !== runningSha) {
      workerIsNewer = true;
      evaluate();
    }
  };

  container.addEventListener('controllerchange', () => {
    if (hadController) {
      onTakeover();
    } else {
      hadController = true;
      void readStatus();
    }
  });

  const watchInstalling = () => {
    const installing = registration.installing;
    installing?.addEventListener('statechange', () => {
      if (installing.state === 'installed') evaluate();
    });
  };
  registration.addEventListener('updatefound', watchInstalling);
  watchInstalling();

  const checkForUpdate = () => {
    if (navigator.onLine) registration.update().catch(() => {});
  };
  window.setInterval(checkForUpdate, UPDATE_CHECK_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForUpdate();
    evaluate();
  });
  document.addEventListener('focusout', () => window.setTimeout(evaluate, 0));
  liveSessionGate.subscribe(evaluate);

  evaluate();
  await readStatus();
}

export function registerServiceWorker(): void {
  if (typeof window === 'undefined') return;
  watchInstallPrompt();
  audioArbiter.subscribeLayers((layers) => liveSessionGate.set('sound', layers.length > 0));

  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;

  if (new URLSearchParams(window.location.search).has('nosw')) {
    removeOfflineApp().catch((err) => console.error('Could not remove the offline copy', err));
    return;
  }

  let touched = false;
  const markTouched = () => {
    touched = true;
  };
  window.addEventListener('pointerdown', markTouched, { once: true, capture: true });
  window.addEventListener('keydown', markTouched, { once: true, capture: true });

  const start = () => {
    startOfflineApp(() => touched).catch((err) => console.warn('Offline copy unavailable', err));
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}
