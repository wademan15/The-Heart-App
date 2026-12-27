/**
 * The HeART App service worker: opens the app with no network and keeps the running
 * build's files available after a deploy.
 *
 * build/heartPwaPlugin.ts compiles this file to dist/sw.js and injects the manifest.
 * A new version always waits. It takes over only when the page asks for it
 * (services/pwa/registerServiceWorker.ts), so a live session is never interrupted.
 */

export interface HeartSwManifest {
  /** Git SHA plus a hash of everything precached. */
  buildId: string;
  /** Git SHA shown in the app footer. */
  sha: string;
  /** SHA-256 of index.html, so a stale copy from the CDN can never be paired with new code. */
  indexHash: string;
  /** Scope-relative URLs stored at install time. */
  precache: string[];
  /**
   * Scope-relative URL to content revision, for files stored on first use. A key that ends
   * in "/" is one revision for every file in that folder, such as a voice's hundreds of clips.
   */
  media: Record<string, string>;
}

export type RequestClass = 'shell' | 'precache' | 'media' | 'network';

export interface RequestFacts {
  method: string;
  url: string;
  mode?: string;
  hasRange?: boolean;
}

export const SHELL_CACHE_PREFIX = 'heart-shell-';
export const MEDIA_CACHE = 'heart-media-v1';
const INSTALL_CONCURRENCY = 6;

/** Scope-relative path without query or hash, or null when the URL is outside the scope. */
export function scopePath(url: string, scope: string): string | null {
  const target = new URL(url);
  const base = new URL(scope);
  if (target.origin !== base.origin || !target.pathname.startsWith(base.pathname)) return null;
  try {
    return decodeURIComponent(target.pathname.slice(base.pathname.length));
  } catch {
    return null;
  }
}

export function mediaRevision(media: HeartSwManifest['media'], path: string): string | undefined {
  if (Object.hasOwn(media, path)) return media[path];
  const folder = path.slice(0, path.lastIndexOf('/') + 1);
  return folder !== '' && Object.hasOwn(media, folder) ? media[folder] : undefined;
}

export function classifyRequest(
  req: RequestFacts,
  scope: string,
  manifest: Pick<HeartSwManifest, 'precache' | 'media'>
): RequestClass {
  if (req.method !== 'GET' || req.hasRange) return 'network';
  const path = scopePath(req.url, scope);
  if (path === null) return 'network';
  if (req.mode === 'navigate') {
    const lastSegment = path.slice(path.lastIndexOf('/') + 1);
    return path === 'index.html' || !lastSegment.includes('.') ? 'shell' : 'network';
  }
  // Every hashed chunk counts, including one from an older build that another open tab still needs
  if (path.startsWith('assets/') || manifest.precache.includes(path)) return 'precache';
  return mediaRevision(manifest.media, path) !== undefined ? 'media' : 'network';
}

export function mediaCacheKey(path: string, scope: string, revision: string): string {
  return `${new URL(path, scope).href}?rev=${revision}`;
}

// The few worker types used here. The "webworker" lib clashes with "DOM" in this tsconfig.
interface WorkerExtendableEvent extends Event {
  waitUntil(work: Promise<unknown>): void;
}
interface WorkerFetchEvent extends WorkerExtendableEvent {
  request: Request;
  respondWith(response: Promise<Response>): void;
}
interface WorkerMessageEvent extends WorkerExtendableEvent {
  data?: { type?: string };
  ports: readonly MessagePort[];
}
interface HeartWorkerScope {
  registration: { scope: string };
  clients: {
    claim(): Promise<void>;
    matchAll(options: { type: 'window'; includeUncontrolled: boolean }): Promise<unknown[]>;
  };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', cb: (event: WorkerExtendableEvent) => void): void;
  addEventListener(type: 'fetch', cb: (event: WorkerFetchEvent) => void): void;
  addEventListener(type: 'message', cb: (event: WorkerMessageEvent) => void): void;
}

declare const __HEART_SW_MANIFEST__: HeartSwManifest;

function startWorker(sw: HeartWorkerScope, manifest: HeartSwManifest): void {
  const scope = sw.registration.scope;
  const shellCache = `${SHELL_CACHE_PREFIX}${manifest.buildId}`;
  const absolute = (path: string) => new URL(path, scope).href;
  const anyShellMatch = async (url: string): Promise<Response | undefined> => {
    const own = await (await caches.open(shellCache)).match(url, { ignoreVary: true });
    if (own) return own;
    for (const name of await caches.keys()) {
      if (!name.startsWith(SHELL_CACHE_PREFIX) || name === shellCache) continue;
      const hit = await (await caches.open(name)).match(url, { ignoreVary: true });
      if (hit) return hit;
    }
    return undefined;
  };

  const fetchForInstall = async (path: string): Promise<Response> => {
    const url = absolute(path);
    const hashedName = path.startsWith('assets/');
    // A hashed name never changes content, so an unchanged chunk is copied instead of downloaded again
    const known = hashedName ? await anyShellMatch(url) : undefined;
    if (known) return known;
    const response = await fetch(url, { cache: hashedName ? 'default' : 'reload' });
    if (response.status !== 200) throw new Error(`Precache failed (${response.status}): ${path}`);
    if (path === 'index.html') {
      const digest = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer());
      const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
      if (hex !== manifest.indexHash) throw new Error('Precache failed: index.html is from another build');
    }
    return response;
  };

  const precacheAll = async (): Promise<void> => {
    const cache = await caches.open(shellCache);
    const queue = [...manifest.precache];
    const lane = async () => {
      for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
        await cache.put(absolute(path), await fetchForInstall(path));
      }
    };
    try {
      await Promise.all(Array.from({ length: INSTALL_CONCURRENCY }, lane));
    } catch (err) {
      queue.length = 0;
      await caches.delete(shellCache);
      throw err;
    }
  };

  const otherShells = async (): Promise<string[]> =>
    (await caches.keys()).filter((name) => name.startsWith(SHELL_CACHE_PREFIX) && name !== shellCache);

  /** Old builds go once no second window could still be running one. */
  const dropOldShells = async (): Promise<void> => {
    const windows = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (windows.length > 1) return;
    await Promise.all((await otherShells()).map((name) => caches.delete(name)));
  };

  const dropOldMedia = async (): Promise<void> => {
    const cache = await caches.open(MEDIA_CACHE);
    const isCurrent = (url: string): boolean => {
      const path = scopePath(url, scope);
      const revision = path === null ? undefined : mediaRevision(manifest.media, path);
      return path !== null && revision !== undefined && mediaCacheKey(path, scope, revision) === url;
    };
    await Promise.all(
      (await cache.keys()).filter((req) => !isCurrent(req.url)).map((req) => cache.delete(req))
    );
  };

  const isComplete = async (): Promise<boolean> => {
    if (!(await caches.has(shellCache))) return false;
    const stored = new Set((await (await caches.open(shellCache)).keys()).map((req) => req.url));
    return manifest.precache.every((path) => stored.has(absolute(path)));
  };

  const answerMedia = async (event: WorkerFetchEvent): Promise<Response> => {
    const path = scopePath(event.request.url, scope)!;
    const key = mediaCacheKey(path, scope, mediaRevision(manifest.media, path)!);
    const cache = await caches.open(MEDIA_CACHE);
    const hit = await cache.match(key, { ignoreVary: true });
    if (hit) return hit;
    const response = await fetch(event.request.url, { cache: 'no-cache', signal: event.request.signal });
    if (response.status === 200) {
      event.waitUntil(cache.put(key, response.clone()).catch(() => {}));
    }
    return response;
  };

  const answer = async (event: WorkerFetchEvent, kind: RequestClass): Promise<Response> => {
    try {
      if (kind === 'media') return await answerMedia(event);
      const path = kind === 'shell' ? 'index.html' : scopePath(event.request.url, scope)!;
      const hit = await anyShellMatch(absolute(path));
      if (hit) return hit;
    } catch {
      // Fall through to the network
    }
    return fetch(event.request);
  };

  sw.addEventListener('install', (event) => event.waitUntil(precacheAll()));

  sw.addEventListener('activate', (event) => {
    event.waitUntil(
      (async () => {
        const firstInstall = (await otherShells()).length === 0;
        if (firstInstall) await sw.clients.claim();
        await dropOldShells();
        await dropOldMedia();
      })()
    );
  });

  sw.addEventListener('fetch', (event) => {
    const { request } = event;
    const kind = classifyRequest(
      { method: request.method, url: request.url, mode: request.mode, hasRange: request.headers.has('range') },
      scope,
      manifest
    );
    if (kind !== 'network') event.respondWith(answer(event, kind));
  });

  sw.addEventListener('message', (event) => {
    if (event.data?.type === 'SKIP_WAITING') {
      event.waitUntil(sw.skipWaiting());
    } else if (event.data?.type === 'STATUS') {
      const port = event.ports[0];
      event.waitUntil(
        (async () => {
          await dropOldShells();
          port?.postMessage({ sha: manifest.sha, ready: await isComplete() });
        })()
      );
    }
  });
}

if (typeof __HEART_SW_MANIFEST__ !== 'undefined' && 'skipWaiting' in globalThis) {
  startWorker(globalThis as unknown as HeartWorkerScope, __HEART_SW_MANIFEST__);
}
