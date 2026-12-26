import test from 'node:test';
import assert from 'node:assert/strict';
import { formatShellRoute, isShellHash, parseShellRoute, shellRoutePageKey, type ShellRoute } from '../services/shellRoute.ts';
import { readInviteHash } from '../services/circleInvite.ts';

test('Every shell route survives a format and parse round trip', () => {
  const routes: ShellRoute[] = [
    { tab: 'home' },
    { tab: 'alien' },
    { tab: 'lab', view: 'suites' },
    { tab: 'lab', view: 'all' },
    { tab: 'lab', view: 'suites', suiteId: 'resonance_suite' },
    { tab: 'lab', view: 'suites', suiteId: 'resonance_suite', instrumentId: 'pacer' },
    { tab: 'journey', section: 'progress' },
    { tab: 'journey', section: 'sessions' },
    { tab: 'journey', section: 'recordings' },
    { tab: 'you', section: 'sound' },
    { tab: 'you', section: 'look' },
    { tab: 'you', section: 'guide' }
  ];
  for (const route of routes) {
    assert.deepEqual(parseShellRoute(formatShellRoute(route)), route, formatShellRoute(route));
  }
  assert.equal(formatShellRoute({ tab: 'lab', view: 'suites', suiteId: 'master_vagal_hub', instrumentId: 'poincare' }), '#/lab/master_vagal_hub/poincare');
});

test('Short and sloppy addresses resolve to a real screen, bad ones to nothing', () => {
  assert.deepEqual(parseShellRoute('#/journey'), { tab: 'journey', section: 'progress' });
  assert.deepEqual(parseShellRoute('#/you'), { tab: 'you', section: 'sound' });
  assert.deepEqual(parseShellRoute('#/lab/'), { tab: 'lab', view: 'suites' });
  for (const bad of ['', '#', '#/', '#/nowhere', '#/journey/secrets', '#/you/everything', '#/lab/<script>', '#/lab/ok/<bad>']) {
    assert.equal(parseShellRoute(bad), null, bad);
  }
});

test('Shell routes and invite links never claim each other', () => {
  const invite = '#circle=ABCD-EFGH';
  assert.equal(isShellHash(invite), false);
  assert.equal(parseShellRoute(invite), null);
  assert.notEqual(readInviteHash(invite), null);
  assert.equal(readInviteHash('#/lab/dyadic_memory_suite/dyadic_sync'), null);
});

test('Back steps between pages, not between tabs of one suite or sections of one tab', () => {
  const key = shellRoutePageKey;
  assert.notEqual(key({ tab: 'home' }), key({ tab: 'lab', view: 'suites' }));
  assert.notEqual(key({ tab: 'lab', view: 'suites' }), key({ tab: 'lab', view: 'suites', suiteId: 'resonance_suite' }));
  assert.notEqual(key({ tab: 'lab', view: 'suites' }), key({ tab: 'lab', view: 'all' }));
  assert.equal(
    key({ tab: 'lab', view: 'suites', suiteId: 'resonance_suite', instrumentId: 'pacer' }),
    key({ tab: 'lab', view: 'suites', suiteId: 'resonance_suite', instrumentId: 'mayer' })
  );
  assert.equal(key({ tab: 'journey', section: 'progress' }), key({ tab: 'journey', section: 'recordings' }));
});
