import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCosmicContext,
  getMoon,
  getSiderealHours,
  getSolarHours,
  isSunUp,
  pickSpaceWeather
} from '../services/cosmicContext.ts';
import { getSimulatedSpaceWeather } from '../services/spaceWeather.ts';

const utc = (s: string) => Date.parse(`${s}Z`);

test('moon illumination matches known new and full moons within 0.02', () => {
  for (const t of ['2000-01-06T18:14', '2024-04-08T18:21', '2026-02-17T12:01']) {
    const m = getMoon(utc(t));
    assert.ok(m.illumination < 0.02, `${t}: ${m.illumination}`);
    assert.ok(Math.min(m.phaseDeg, 360 - m.phaseDeg) < 1, `${t}: phase ${m.phaseDeg}`);
  }
  for (const t of ['2024-04-23T23:49', '2025-09-07T18:09', '2026-03-03T11:38']) {
    const m = getMoon(utc(t));
    assert.ok(m.illumination > 0.98, `${t}: ${m.illumination}`);
    assert.ok(Math.abs(m.phaseDeg - 180) < 1, `${t}: phase ${m.phaseDeg}`);
    assert.ok(Math.abs(m.ageDays - 14.77) < 0.1);
  }
});

test('sidereal time matches the published worked example within a second', () => {
  // Meeus example 12.b: 1987 April 10, 19:21 UT, Greenwich 8h 34m 57.0896s
  const t = utc('1987-04-10T19:21');
  const greenwich = 8 + 34 / 60 + 57.0896 / 3600;
  assert.ok(Math.abs(getSiderealHours(t, 0) - greenwich) < 1 / 3600);
  // US Naval Observatory, longitude 77.0656 W
  assert.ok(Math.abs(getSiderealHours(t, -77.0656) - (greenwich - 77.0656 / 15)) < 1 / 3600);
});

test('solar time follows the equation of time', () => {
  // Early November the Sun runs about 16.4 minutes ahead of the clock, mid February 14.2 behind.
  assert.ok(Math.abs(getSolarHours(utc('2026-11-03T12:00'), 0) - (12 + 16.4 / 60)) < 0.02);
  assert.ok(Math.abs(getSolarHours(utc('2026-02-11T12:00'), 0) - (12 - 14.2 / 60)) < 0.02);
});

test('sun up follows London sunrise on the June solstice (04:43 local, 03:43 UTC)', () => {
  const london = { lat: 51.5, lon: -0.1 };
  assert.equal(isSunUp(utc('2026-06-21T03:38'), london), false);
  assert.equal(isSunUp(utc('2026-06-21T03:48'), london), true);
});

test('only real, fresh NOAA values are stamped', () => {
  const now = utc('2026-12-26T16:00');
  const sim = getSimulatedSpaceWeather('G4_SEVERE', now);
  assert.equal(pickSpaceWeather(now, sim).kp, null);

  const live = { ...sim, source: 'NOAA_LIVE' as const, kpIndex: 2.3 };
  assert.equal(pickSpaceWeather(now, live).kp, 2.3);
  assert.equal(pickSpaceWeather(now, live).windSpeedKmS, 790);

  const cached = { ...live, source: 'CACHED' as const };
  assert.equal(pickSpaceWeather(now + 2 * 3600_000, cached).kp, 2.3);
  assert.equal(pickSpaceWeather(now + 4 * 3600_000, cached).kp, null);

  // A fresh download can still carry an old observation
  assert.equal(pickSpaceWeather(now, { ...live, windAt: now - 5 * 3600_000 }).windSpeedKmS, null);
  assert.equal(pickSpaceWeather(now, null).bzNt, null);
});

test('sunUp stays null without a latitude', () => {
  const t = utc('2026-06-21T12:00');
  assert.equal(getCosmicContext(t, 0).sunUp, null);
  assert.equal(getCosmicContext(t, 0).longitudeFrom, 'timezone');
  assert.equal(getCosmicContext(t, 0, { latitudeDeg: 51.5 }).sunUp, true);
});
