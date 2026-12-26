import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CHUNK_RELOAD_COOLDOWN_MS,
  CHUNK_RELOAD_STORAGE_KEY,
  attemptChunkSkewReload,
  installChunkSkewHandler,
  isChunkLoadError,
  resetChunkReloadStateForTests
} from '../utils/lazyWithReload.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    }
  };
}

test('isChunkLoadError recognizes dynamic import and preload skew across browsers', () => {
  assert.equal(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://example.com/a.js')), true);
  assert.equal(isChunkLoadError(new TypeError('error loading dynamically imported module: https://example.com/a.js')), true);
  assert.equal(isChunkLoadError(new Error('Importing a module script failed.')), true);
  assert.equal(isChunkLoadError(new Error('Unable to preload CSS for /assets/foo.css')), true);
  const chunkErr = new Error('Loading chunk 42 failed.');
  chunkErr.name = 'ChunkLoadError';
  assert.equal(isChunkLoadError(chunkErr), true);

  assert.equal(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'foo')")), false);
  assert.equal(isChunkLoadError(new ReferenceError('x is not defined')), false);
  assert.equal(isChunkLoadError(null), false);
});

test('attemptChunkSkewReload deduplicates concurrent failures and enforces 15s cooldown circuit breaker', () => {
  resetChunkReloadStateForTests();
  const storage = makeMemoryStorage();
  let reloadCalls = 0;

  // Simulate 44 lazy modules rejecting simultaneously during the same stale render pass
  for (let i = 0; i < 44; i++) {
    const ok = attemptChunkSkewReload({
      storage,
      now: 100_000,
      reload: () => {
        reloadCalls++;
      }
    });
    assert.equal(ok, true);
  }
  assert.equal(reloadCalls, 1, 'Simultaneous module chunk errors must trigger exactly one page reload');
  assert.equal(storage.getItem(CHUNK_RELOAD_STORAGE_KEY), '100000');

  // Simulate fresh page boot within the 15s cooldown window
  resetChunkReloadStateForTests();
  const blocked = attemptChunkSkewReload({
    storage,
    now: 100_000 + CHUNK_RELOAD_COOLDOWN_MS - 1,
    reload: () => {
      reloadCalls++;
    }
  });
  assert.equal(blocked, false, 'Reload within 15s cooldown must be blocked to prevent infinite reload loops');
  assert.equal(reloadCalls, 1);

  // Once cooldown expires, reload is allowed again
  resetChunkReloadStateForTests();
  const allowedAfterCooldown = attemptChunkSkewReload({
    storage,
    now: 100_000 + CHUNK_RELOAD_COOLDOWN_MS + 1,
    reload: () => {
      reloadCalls++;
    }
  });
  assert.equal(allowedAfterCooldown, true);
  assert.equal(reloadCalls, 2);
});

test('a new build never reloads the page during a live session', () => {
  resetChunkReloadStateForTests();
  let reloadCalls = 0;
  let live = true;
  const opts = { storage: makeMemoryStorage(), now: 900_000, reload: () => void reloadCalls++, isLive: () => live };

  assert.equal(attemptChunkSkewReload(opts), false, 'the module shield offers the reload instead');
  assert.equal(reloadCalls, 0);

  live = false;
  assert.equal(attemptChunkSkewReload(opts), true);
  assert.equal(reloadCalls, 1);
});

test('installChunkSkewHandler intercepts vite:preloadError, prevents default, and reloads once', () => {
  resetChunkReloadStateForTests();
  const storage = makeMemoryStorage();
  let reloadCalls = 0;
  const target = new EventTarget();

  const unsubscribe = installChunkSkewHandler(target, {
    storage,
    now: 500_000,
    reload: () => {
      reloadCalls++;
    }
  });

  const evt = new CustomEvent('vite:preloadError', { cancelable: true, detail: new Error('Unable to preload CSS') });
  const dispatchResult = target.dispatchEvent(evt);
  assert.equal(dispatchResult, false, 'preventDefault() must cancel default unhandled vite:preloadError throw');
  assert.equal(evt.defaultPrevented, true);
  assert.equal(reloadCalls, 1);

  unsubscribe();
});

test('Source Contract: all lazy module imports use lazyWithReload and boot registers installChunkSkewHandler', () => {
  const appSrc = readRepoFile('App.tsx');
  const stageSrc = readRepoFile('components/alien/AlienTempleStage.tsx');
  const indexSrc = readRepoFile('index.tsx');
  const shieldSrc = readRepoFile('components/system/ModuleShield.tsx');

  assert.ok(!/\b(?:React\.)?lazy\s*\(/.test(appSrc), 'App.tsx must use lazyWithReload instead of raw React.lazy');
  assert.ok(!/\b(?:React\.)?lazy\s*\(/.test(stageSrc), 'AlienTempleStage.tsx must use lazyWithReload instead of raw React.lazy');
  assert.ok(appSrc.includes('lazyWithReload('), 'App.tsx must import and use lazyWithReload');
  assert.ok(stageSrc.includes('lazyWithReload('), 'AlienTempleStage.tsx must import and use lazyWithReload');
  assert.ok(indexSrc.includes('installChunkSkewHandler()'), 'index.tsx must register installChunkSkewHandler()');
  assert.ok(shieldSrc.includes('isChunkLoadError') && shieldSrc.includes('forceChunkSkewReload'), 'ModuleShield.tsx must offer Reload App fallback on chunk skew');
});
