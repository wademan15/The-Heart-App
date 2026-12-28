import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { classifyRequest, mediaCacheKey, mediaRevision, scopePath } from '../services/pwa/sw.ts';
import {
  UPDATE_RELOAD_COOLDOWN_MS,
  canAutoReload,
  updateAction
} from '../services/pwa/registerServiceWorker.ts';
import { isAppleTouchSafari, resolveInstallState } from '../services/pwa/installPrompt.ts';
import { buildSwManifest } from '../build/heartPwaPlugin.ts';

const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const SCOPE = 'https://wademan15.github.io/The-Heart-App/';
const manifest = {
  precache: ['index.html', 'assets/index-abc123.js', 'fonts/lora-latin.woff2', 'themes/redwood_hearth.webp'],
  media: { 'audio/soundscapes/ocean_surf.mp3': 'aaaa', 'themes/aurora_glass.webp': 'bbbb' }
};

test('each request goes to the right place', () => {
  const kind = (path: string, extra: { method?: string; mode?: string; hasRange?: boolean } = {}) =>
    classifyRequest({ method: 'GET', url: new URL(path, SCOPE).href, ...extra }, SCOPE, manifest);
  assert.equal(kind('', { mode: 'navigate' }), 'shell');
  assert.equal(kind('?lens=x#y', { mode: 'navigate' }), 'shell');
  assert.equal(kind('index.html', { mode: 'navigate' }), 'shell');
  assert.equal(kind('icons/og-1200x630.png', { mode: 'navigate' }), 'network');
  assert.equal(kind('assets/index-abc123.js'), 'precache');
  assert.equal(kind('assets/OldModule-zzz.js'), 'precache', 'older builds stay reachable for tabs still running them');
  assert.equal(kind('themes/redwood_hearth.webp'), 'precache');
  assert.equal(kind('themes/aurora_glass.webp'), 'media');
  assert.equal(kind('audio/soundscapes/ocean_surf.mp3'), 'media');
  assert.equal(kind('audio/soundscapes/ocean_surf.mp3', { hasRange: true }), 'network');
  assert.equal(kind('sw.js'), 'network');
  assert.equal(kind('constructor'), 'network');
  assert.equal(kind('assets/index-abc123.js', { method: 'POST' }), 'network');
  assert.equal(kind('https://services.swpc.noaa.gov/json/planetary_k_index_1m.json'), 'network');
  assert.equal(kind('https://wademan15.github.io/another-app/', { mode: 'navigate' }), 'network');
});

test('stored sounds and backdrops are keyed by content, so a replaced file is picked up', () => {
  assert.equal(scopePath(`${SCOPE}audio/a%20b.mp3?x=1`, SCOPE), 'audio/a b.mp3');
  assert.notEqual(mediaCacheKey('audio/a.mp3', SCOPE, '1'), mediaCacheKey('audio/a.mp3', SCOPE, '2'));
});

test('a voice is one entry in the worker, and re-recording any clip renews it', () => {
  const index = [{ path: 'index.html', content: '<html>' }];
  const clips = (last: string) => [
    { path: 'audio/voices/willow/aa.mp3', content: '1' },
    { path: 'audio/voices/willow/bb.mp3', content: last },
    { path: 'audio/voices/sage/aa.mp3', content: '3' }
  ];
  const before = buildSwManifest(index, clips('2'), 'abc1234').media;
  const after = buildSwManifest(index, clips('2 again'), 'abc1234').media;
  assert.deepEqual(Object.keys(before).sort(), ['audio/voices/sage/', 'audio/voices/willow/']);
  assert.equal(mediaRevision(before, 'audio/voices/willow/aa.mp3'), before['audio/voices/willow/']);
  assert.notEqual(after['audio/voices/willow/'], before['audio/voices/willow/']);
  assert.equal(after['audio/voices/sage/'], before['audio/voices/sage/']);
  assert.equal(mediaRevision(before, 'audio/voices/nobody/aa.mp3'), undefined);
  const kind = (path: string) =>
    classifyRequest({ method: 'GET', url: SCOPE + path }, SCOPE, { precache: [], media: before });
  assert.equal(kind('audio/voices/willow/aa.mp3'), 'media');
  assert.equal(kind('audio/other.mp3'), 'network');
});

test('an update never applies while a session is live', () => {
  for (const pageAgeMs of [0, 29_999, 30_000, 3_600_000]) {
    for (const hidden of [false, true]) {
      for (const touched of [false, true]) {
        assert.equal(updateAction({ live: true, pageAgeMs, hidden, touched }), 'hold');
      }
    }
  }
});

test('an idle page updates by itself only when nobody would notice', () => {
  assert.equal(updateAction({ live: false, pageAgeMs: 5_000, hidden: false }), 'apply');
  assert.equal(updateAction({ live: false, pageAgeMs: 5_000, hidden: false, touched: true }), 'offer');
  assert.equal(updateAction({ live: false, pageAgeMs: 30_000, hidden: false }), 'offer');
  assert.equal(updateAction({ live: false, pageAgeMs: 30_000, hidden: true, touched: true }), 'apply');
});

test('automatic reloads cannot loop', () => {
  const now = 1_800_000_000_000;
  const stored = (value: string | null) => ({ getItem: () => value });
  assert.equal(canAutoReload(stored(null), now), true);
  assert.equal(canAutoReload(stored(String(now - 1_000)), now), false);
  assert.equal(canAutoReload(stored(String(now - UPDATE_RELOAD_COOLDOWN_MS)), now), true);
  assert.equal(canAutoReload(null, now), false);
});

test('the install state is only ever what the device reports', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';
  assert.equal(isAppleTouchSafari(iphone, 5), true);
  assert.equal(isAppleTouchSafari(iphone.replace('Version/18.5', 'CriOS/143.0'), 5), false);
  assert.equal(isAppleTouchSafari(mac, 5), true, 'iPad');
  assert.equal(isAppleTouchSafari(mac, 0), false, 'Mac');
  const facts = { standalone: false, promptReady: false, userAgent: mac, maxTouchPoints: 0 };
  assert.equal(resolveInstallState(facts), 'unavailable');
  assert.equal(resolveInstallState({ ...facts, promptReady: true }), 'can-install');
  assert.equal(resolveInstallState({ ...facts, promptReady: true, standalone: true }), 'installed');
  assert.equal(resolveInstallState({ ...facts, userAgent: iphone, maxTouchPoints: 5 }), 'share-menu');
});

test('the precache holds the whole app and no audio', () => {
  const bundled = [
    { path: 'index.html', content: '<html>' },
    { path: 'assets/index-abc.js', content: 'js' },
    { path: 'assets/index-abc.css', content: 'css' }
  ];
  const files = [
    'audio/soundscapes/ocean_surf.mp3',
    'audio/soundscapes/LICENSES.md',
    'themes/redwood_hearth.webp',
    'themes/aurora_glass.webp',
    'fonts/lora-latin.woff2',
    'fonts/LICENSES.md',
    'icons/icon-192.png',
    'icons/og-1200x630.png',
    'icons/screenshot-phone.png',
    'manifest.webmanifest'
  ].map((path) => ({ path, content: path }));
  const built = buildSwManifest(bundled, files, 'abc1234');
  assert.deepEqual(built.precache, [
    'assets/index-abc.css',
    'assets/index-abc.js',
    'fonts/lora-latin.woff2',
    'icons/icon-192.png',
    'index.html',
    'manifest.webmanifest',
    'themes/redwood_hearth.webp'
  ]);
  assert.deepEqual(Object.keys(built.media), ['audio/soundscapes/ocean_surf.mp3', 'themes/aurora_glass.webp']);
  assert.match(built.buildId, /^abc1234-[0-9a-f]{10}$/);
  assert.deepEqual(buildSwManifest([...bundled].reverse(), [...files].reverse(), 'abc1234'), built);
  const changed = buildSwManifest(bundled, files.map((f) => ({ ...f, content: `${f.content}!` })), 'abc1234');
  assert.notEqual(changed.buildId, built.buildId);
});

test('the manifest is complete and every image has its stated size', () => {
  const web = JSON.parse(read('public/manifest.webmanifest'));
  assert.equal(web.name, 'The HeART App');
  assert.equal(web.display, 'standalone');
  for (const key of ['id', 'start_url', 'scope']) assert.equal(web[key], './');
  assert.ok(web.icons.some((icon: { purpose: string }) => icon.purpose === 'maskable'));
  const stated: [string, string][] = [...web.icons, ...web.screenshots].map(
    (img: { src: string; sizes: string }) => [img.src, img.sizes]
  );
  stated.push(['icons/apple-touch-icon-180.png', '180x180'], ['icons/og-1200x630.png', '1200x630']);
  for (const [src, sizes] of stated) {
    const png = readFileSync(new URL(`../public/${src}`, import.meta.url));
    assert.equal(png.toString('latin1', 1, 4), 'PNG', src);
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, sizes, src);
  }
});

test('the page uses its own name, icons and fonts', () => {
  const html = read('index.html');
  assert.match(html, /<title>The HeART App<\/title>/);
  assert.match(html, /rel="manifest" href="%BASE_URL%manifest\.webmanifest"/);
  for (const source of [html, read('index.css'), read('styles/fonts.css')]) {
    assert.doesNotMatch(source, /fonts\.(googleapis|gstatic)\.com/);
  }
  const fonts = readdirSync(new URL('../public/fonts/', import.meta.url));
  const used = [...read('styles/fonts.css').matchAll(/url\('\/fonts\/([^']+)'\)/g)].map((m) => m[1]);
  assert.ok(used.length >= 9);
  for (const file of used) assert.ok(fonts.includes(file), file);
});

test('only the message handler lets a waiting version take over', () => {
  const sw = read('services/pwa/sw.ts');
  assert.equal(sw.match(/\.skipWaiting\(/g)?.length, 1);
  assert.match(sw, /type === 'SKIP_WAITING'\) \{\s*event\.waitUntil\(sw\.skipWaiting\(\)\)/);
});

test('the page reloads for an update in exactly one guarded place', () => {
  const source = read('services/pwa/registerServiceWorker.ts');
  assert.equal(source.match(/location\.reload\(/g)?.length, 1);
  assert.match(source, /function reloadForUpdate\(\): void \{[\s\S]*?UPDATE_RELOAD_STORAGE_KEY[\s\S]*?window\.location\.reload\(\);\r?\n\}/);
  const entry = read('index.tsx');
  assert.match(entry, /installChunkSkewHandler\(\)/);
  assert.match(entry, /registerServiceWorker\(\)/);
});
