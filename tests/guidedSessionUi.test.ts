import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeScrollTargetBelowHeader,
  didPopoverActionStartSession,
  formatCompletedSessionMessage,
  formatSessionDurationWords,
  nextCompletedBannerIdOnFinish,
  resolveScrollBehavior,
  scrollElementBelowHeader,
  shouldScrollHomeWaveOnStart,
  shouldShowCompletedSessionStrip
} from '../services/guidedSessionUi.ts';
import { MotionPreference } from '../services/motionPreference.ts';

const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear()
  }
});

const T = await import('../services/coherenceTraining.ts');
const journal = await import('../services/calmSessionJournal.ts');

beforeEach(() => mem.clear());

test('popover closes only when an action starts a stopped session', () => {
  assert.equal(didPopoverActionStartSession(false, 'toggle'), true);
  assert.equal(didPopoverActionStartSession(false, 'preset', true), true);
  assert.equal(didPopoverActionStartSession(false, 'rate', true), true);

  assert.equal(didPopoverActionStartSession(false, 'rate', false), false);
  assert.equal(didPopoverActionStartSession(false, 'config', false), false);

  assert.equal(didPopoverActionStartSession(true, 'toggle'), false);
  assert.equal(didPopoverActionStartSession(true, 'preset', true), false);
  assert.equal(didPopoverActionStartSession(true, 'rate', true), false);
  assert.equal(didPopoverActionStartSession(true, 'config', false), false);
});

test('only Home scrolls the heart wave on start, respecting reduced motion and Calm Motion', () => {
  assert.equal(shouldScrollHomeWaveOnStart('home'), true);
  for (const tab of ['lab', 'journey', 'you', 'alien', undefined]) {
    assert.equal(shouldScrollHomeWaveOnStart(tab), false);
  }

  let saved: string | null = null;
  let deviceReduce = true;
  let onChange = () => {};
  const pref = new MotionPreference({
    read: () => saved,
    write: v => {
      saved = v;
    },
    deviceWantsCalm: () => deviceReduce,
    onDeviceChange: fn => {
      onChange = fn;
    },
    mark: () => {}
  });

  // Device Reduce Motion is on -> instant scroll
  assert.equal(resolveScrollBehavior(pref.isCalm()), 'auto');

  // Device Reduce Motion turns off -> smooth scroll
  deviceReduce = false;
  onChange();
  assert.equal(resolveScrollBehavior(pref.isCalm()), 'smooth');

  // App Calm Motion switch overrides device setting
  pref.setCalm(true);
  assert.equal(resolveScrollBehavior(pref.isCalm()), 'auto');
  pref.setCalm(false);
  assert.equal(resolveScrollBehavior(pref.isCalm()), 'smooth');
});

test('computeScrollTargetBelowHeader scrolls only when the wave is clipped or off-screen', () => {
  // Already completely visible between sticky header (107px) and bottom nav (58px) on 844px phone
  assert.equal(
    computeScrollTargetBelowHeader({
      elementTop: 119,
      elementBottom: 379,
      scrollY: 0,
      viewportHeight: 844,
      headerHeight: 107,
      bottomInset: 58
    }),
    null
  );

  // Scrolled down past the heart wave: scroll back up to 12px below sticky header
  assert.equal(
    computeScrollTargetBelowHeader({
      elementTop: -280,
      elementBottom: -20,
      scrollY: 420,
      viewportHeight: 844,
      headerHeight: 107,
      bottomInset: 58
    }),
    21
  );

  // Partially hidden behind the sticky header
  assert.equal(
    computeScrollTargetBelowHeader({
      elementTop: 60,
      elementBottom: 320,
      scrollY: 59,
      viewportHeight: 844,
      headerHeight: 107,
      bottomInset: 58
    }),
    0
  );

  // Pushed below the bottom nav by a card above it on a phone
  assert.equal(
    computeScrollTargetBelowHeader({
      elementTop: 615,
      elementBottom: 875,
      scrollY: 0,
      viewportHeight: 844,
      headerHeight: 107,
      bottomInset: 58
    }),
    496
  );
});

test('scrollElementBelowHeader scrolls the element below the sticky header with the right motion behavior', () => {
  const calls: Array<{ top: number; behavior: ScrollBehavior }> = [];
  const origDoc = globalThis.document;
  const origWin = globalThis.window;

  const targetEl = {
    getBoundingClientRect: () => ({ top: -200, bottom: 60 })
  };
  const headerEl = {
    getBoundingClientRect: () => ({ height: 104 })
  } as unknown as HTMLElement;
  const footerEl = {
    getBoundingClientRect: () => ({ height: 58 })
  };

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      getElementById: (id: string) => (id === 'home-heart-wave' ? targetEl : null),
      querySelector: (sel: string) => (sel.includes('Primary app navigation') ? footerEl : null),
      documentElement: {}
    }
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      scrollY: 350,
      innerHeight: 844,
      scrollTo: (opts: { top: number; behavior: ScrollBehavior }) => {
        calls.push(opts);
      }
    }
  });

  try {
    assert.equal(scrollElementBelowHeader('home-heart-wave', headerEl, false), true);
    assert.equal(scrollElementBelowHeader('home-heart-wave', headerEl, true), true);
    assert.equal(scrollElementBelowHeader('missing-id', headerEl, false), false);
    assert.deepEqual(calls, [
      { top: 34, behavior: 'smooth' },
      { top: 34, behavior: 'auto' }
    ]);
  } finally {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: origDoc });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: origWin });
  }
});

test('formatSessionDurationWords formats whole minutes, under-a-minute, and mixed durations', () => {
  assert.equal(formatSessionDurationWords(120), '2 minutes');
  assert.equal(formatSessionDurationWords(60), '1 minute');
  assert.equal(formatSessionDurationWords(45), '45 seconds');
  assert.equal(formatSessionDurationWords(1), '1 second');
  assert.equal(formatSessionDurationWords(0), '0 seconds');
  assert.equal(formatSessionDurationWords(150), '2 minutes 30 seconds');
  assert.equal(formatSessionDurationWords(61), '1 minute 1 second');
  assert.equal(formatSessionDurationWords(121), '2 minutes 1 second');
  assert.equal(formatSessionDurationWords(90), '1 minute 30 seconds');
});

test('formatCompletedSessionMessage formats Intuitive and Empirical zone wording and omits zero/missing zone time', () => {
  assert.equal(
    formatCompletedSessionMessage({ durationSec: 120, highZoneSec: 98, isIntuitive: true }),
    'Done. 2 minutes, 1:38 in sync.'
  );
  assert.equal(
    formatCompletedSessionMessage({ durationSec: 120, highZoneSec: 98, isIntuitive: false }),
    'Done. 2 minutes, 1:38 in the high zone.'
  );
  assert.equal(
    formatCompletedSessionMessage({ durationSec: 60, highZoneSec: 15, isIntuitive: true }),
    'Done. 1 minute, 0:15 in sync.'
  );
  assert.equal(
    formatCompletedSessionMessage({ durationSec: 150, highZoneSec: 98, isIntuitive: true }),
    'Done. 2 minutes 30 seconds, 1:38 in sync.'
  );
  assert.equal(
    formatCompletedSessionMessage({ durationSec: 45, highZoneSec: undefined, isIntuitive: true }),
    'Done. 45 seconds.'
  );
  assert.equal(
    formatCompletedSessionMessage({ durationSec: 120, highZoneSec: 0, isIntuitive: true }),
    'Done. 2 minutes.'
  );
  assert.equal(
    formatCompletedSessionMessage({ durationSec: 120, highZoneSec: null, isIntuitive: false }),
    'Done. 2 minutes.'
  );
  assert.equal(
    formatCompletedSessionMessage({ durationSec: 120, highZoneSec: 0.4, isIntuitive: true }),
    'Done. 2 minutes.'
  );
});

test('formatCompletedSessionMessage reads high-zone seconds from TrainingEngine summaryFor', () => {
  const engine = new T.TrainingEngine();
  const baseMs = 1_000_000;
  for (let i = 0; i <= 120; i++) {
    engine.tick({ running: true, sessionKey: baseMs, source: 'hardware', score: i < 22 ? 45 : 80 }, baseMs + i * 1000);
  }
  const { entry } = journal.appendCalmEntry({
    durationSec: 120,
    source: 'hardware',
    protocolId: 'heart_resonance',
    protocolLabel: 'Guided Breath',
    cadenceBpm: 6.0,
    beforeBpm: 64,
    afterBpm: 60,
    beforeBalance: 50,
    afterBalance: 72,
    beforeHrvMs: 42,
    afterHrvMs: 58,
    ...engine.finish('hardware')
  });
  engine.commit(entry);

  const summary = engine.summaryFor(entry.id);
  assert.ok(summary && summary.zoneSec.high > 0);
  const expectedHigh = T.formatZoneTime(summary.zoneSec.high);
  assert.equal(
    formatCompletedSessionMessage({
      durationSec: entry.durationSec,
      highZoneSec: summary.zoneSec.high,
      isIntuitive: true
    }),
    `Done. 2 minutes, ${expectedHigh} in sync.`
  );
  assert.equal(
    formatCompletedSessionMessage({
      durationSec: entry.durationSec,
      highZoneSec: summary.zoneSec.high,
      isIntuitive: false
    }),
    `Done. 2 minutes, ${expectedHigh} in the high zone.`
  );

  // Session with no high-zone time omits the zone phrase
  const lowEngine = new T.TrainingEngine();
  const base2 = 2_000_000;
  for (let i = 0; i <= 45; i++) {
    lowEngine.tick({ running: true, sessionKey: base2, source: 'hardware', score: 35 }, base2 + i * 1000);
  }
  const { entry: lowEntry } = journal.appendCalmEntry({
    durationSec: 45,
    source: 'hardware',
    protocolId: 'heart_resonance',
    protocolLabel: 'Guided Breath',
    cadenceBpm: 6.0,
    beforeBpm: 64,
    afterBpm: 63,
    beforeBalance: 50,
    afterBalance: 51,
    beforeHrvMs: 42,
    afterHrvMs: 43,
    ...lowEngine.finish('hardware')
  });
  lowEngine.commit(lowEntry);
  assert.equal(
    formatCompletedSessionMessage({
      durationSec: lowEntry.durationSec,
      highZoneSec: lowEngine.summaryFor(lowEntry.id)?.zoneSec.high,
      isIntuitive: true
    }),
    'Done. 45 seconds.'
  );
});

test('completed session strip visibility follows off-Home finish, Home suppression, Alien floating, and undo/close/dismiss', () => {
  // Finishing on Lab/Journey/You/Alien activates the strip everywhere except Home
  const bannerId = nextCompletedBannerIdOnFinish('calm-1', 'lab');
  assert.equal(bannerId, 'calm-1');
  for (const tab of ['lab', 'journey', 'you', 'alien']) {
    assert.equal(
      shouldShowCompletedSessionStrip({ completedEntryId: 'calm-1', bannerEntryId: bannerId, activeTab: tab }),
      true,
      `should show on ${tab}`
    );
  }
  assert.equal(
    shouldShowCompletedSessionStrip({ completedEntryId: 'calm-1', bannerEntryId: bannerId, activeTab: 'home' }),
    false,
    'must not show on Home where SessionCompleteCard is rendered'
  );

  // Finishing on Home never creates a strip banner
  assert.equal(nextCompletedBannerIdOnFinish('calm-2', 'home'), null);

  // Undoing or closing the entry clears completedEntryId -> strip goes
  assert.equal(
    shouldShowCompletedSessionStrip({ completedEntryId: null, bannerEntryId: 'calm-1', activeTab: 'lab' }),
    false
  );

  // Dismissing, opening summary, or starting a new session clears bannerEntryId -> strip goes
  assert.equal(
    shouldShowCompletedSessionStrip({ completedEntryId: 'calm-1', bannerEntryId: null, activeTab: 'alien' }),
    false
  );
});
