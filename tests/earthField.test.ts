import assert from 'node:assert/strict';
import test from 'node:test';
import { BeatClock, newIntervals } from '../services/beatClock.ts';
import { getCosmicContext, pickEarthField } from '../services/cosmicContext.ts';
import {
  buildUsgsUrl,
  earthDroneLevel,
  getEarthField,
  mergeReadings,
  parseGoes,
  parseUsgs,
  rankObservatories,
  updateField,
  type FieldBuffer
} from '../services/earthField.ts';

const NOW = Date.UTC(2026, 11, 26, 18, 0, 0);
const NOW_SEC = NOW / 1000;
const TORONTO = { lat: 43.7, lon: -79.4 };
const iso = (sec: number) => new Date(sec * 1000).toISOString();

const usgs = (code: string, from: number, values: (number | null)[]) => ({
  type: 'Timeseries',
  metadata: { intermagnet: { imo: { iaga_code: code }, data_type: 'variation', sampling_period: 1 }, status: 200 },
  times: values.map((_, i) => iso(from + i)),
  values: [{ id: 'H', metadata: { element: 'H', station: code, channel: 'LFH' }, values }]
});

const goes = (count: number, end = NOW_SEC - 120) =>
  Array.from({ length: count }, (_, i) => ({
    time_tag: iso(end - (count - 1 - i) * 60).replace('.000Z', 'Z'),
    satellite: 19,
    He: 40.1,
    Hp: 90 + i,
    Hn: 5.2,
    total: 99,
    arcjet_flag: i === 3
  }));

test('reads a USGS one-second reply and keeps missing seconds missing', () => {
  const r = parseUsgs(usgs('FRD', 1000, [20800.1, null, 20800.3]));
  assert.deepEqual(r, [
    { sec: 1000, nT: 20800.1 },
    { sec: 1001, nT: null },
    { sec: 1002, nT: 20800.3 }
  ]);
  assert.deepEqual(parseUsgs({ message: 'no data' }), []);
  assert.deepEqual(parseUsgs(null), []);
});

test('reads GOES one-minute rows, names the satellite and drops thruster readings', () => {
  const { satellite, readings } = parseGoes(goes(6));
  assert.equal(satellite, 'GOES-19');
  assert.equal(readings[3].nT, null);
  assert.equal(readings[5].nT, 95);
  assert.deepEqual(parseGoes({ error: true }).readings, []);
});

test('asks the nearest station for UTC seconds', () => {
  assert.equal(rankObservatories(TORONTO)[0].code, 'FRD');
  assert.equal(rankObservatories({ lat: 21, lon: -157 })[0].code, 'HON');
  const q = new URL(buildUsgsUrl('FRD', NOW_SEC - 60, NOW_SEC)).searchParams;
  assert.equal(q.get('starttime'), '2026-12-26T17:59:00Z');
  assert.equal(q.get('sampling_period'), '1');
});

test('new readings join on the time grid and only the last hour stays', () => {
  const base: FieldBuffer = { source: 'USGS_1S', station: 'x', periodSec: 1, startSec: 0, nT: [1, null, 3] };
  const next = mergeReadings(base, [{ sec: 1, nT: 2 }, { sec: 5, nT: 6 }, { sec: 6, nT: null }]);
  assert.deepEqual(next.nT, [1, 2, 3, null, null, 6]);
  const long = mergeReadings(base, [{ sec: 5000, nT: 9 }]);
  assert.equal(long.nT.length, 3600);
  assert.equal(long.startSec, 1401);
  assert.equal(long.nT.filter(v => v !== null).length, 1);
});

test('uses the ground station, then asks it only for what is new', async () => {
  const urls: string[] = [];
  const get = async (url: string) => {
    urls.push(url);
    return usgs('FRD', NOW_SEC - 900, Array.from({ length: 880 }, (_, i) => 20800 + i / 100));
  };
  const first = await updateField(null, { nowMs: NOW, from: TORONTO, tryGround: true, get });
  assert.equal(first?.source, 'USGS_1S');
  assert.equal(first?.station, 'Fredericksburg, Virginia');
  await updateField(first, { nowMs: NOW + 60_000, from: TORONTO, tryGround: false, get });
  assert.equal(urls.length, 2);
  assert.equal(new URL(urls[1]).searchParams.get('starttime'), iso(NOW_SEC - 81).replace('.000Z', 'Z'));
});

test('a silent station hands over to the next one', async () => {
  const get = async (url: string) => {
    const code = new URL(url).searchParams.get('id');
    return code === 'FRD'
      ? usgs('FRD', NOW_SEC - 900, new Array(880).fill(null))
      : usgs(code ?? '', NOW_SEC - 900, Array.from({ length: 880 }, (_, i) => 20000 + i));
  };
  const b = await updateField(null, { nowMs: NOW, from: TORONTO, tryGround: true, get });
  assert.equal(b?.source, 'USGS_1S');
  assert.notEqual(b?.station, 'Fredericksburg, Virginia');
});

test('falls back to the satellite, then to nothing at all', async () => {
  const satelliteOnly = async (url: string) => {
    if (url.includes('usgs')) throw new TypeError('Failed to fetch');
    return goes(40);
  };
  const b = await updateField(null, { nowMs: NOW, from: TORONTO, tryGround: true, get: satelliteOnly });
  assert.equal(b?.source, 'GOES_1M');
  assert.equal(b?.station, 'GOES-19');
  assert.equal(b?.periodSec, 60);
  const down = async () => {
    throw new TypeError('Failed to fetch');
  };
  assert.equal(await updateField(null, { nowMs: NOW, from: TORONTO, tryGround: true, get: down }), null);
  assert.equal(await updateField(b, { nowMs: NOW + 3600_000, from: TORONTO, tryGround: true, get: down }), null);
  const stale = async (url: string) => (url.includes('usgs') ? {} : goes(40, NOW_SEC - 7200));
  assert.equal(await updateField(null, { nowMs: NOW, from: TORONTO, tryGround: true, get: stale }), null);
});

test('the Earth drone follows the ripple size and is untouched with no field', () => {
  const at = (nT: number) =>
    earthDroneLevel({
      ...getEarthField(),
      pulsations: { bands: [], strongest: { band: 'PC4', mHz: 10, nT, prominence: 5 } }
    });
  assert.equal(earthDroneLevel(getEarthField()), 1);
  assert.equal(at(0.01), 0.4);
  assert.equal(at(1), 0.7);
  assert.equal(at(50), 1);
});

test('beat clock keeps wall time, restarts after a dropout and ignores demo beats', () => {
  const c = new BeatClock();
  const rr: number[] = [];
  let now = 1_000_000;
  const beat = (ms: number, source: 'hardware' | null = 'hardware', jitter = 0) => {
    rr.push(ms);
    now += ms;
    c.ingest({ source, rrIntervals: [...rr], rrAt: now + jitter });
  };
  for (let i = 0; i < 50; i++) beat(800 + (i % 7), 'hardware', (i % 3) * 200);
  assert.equal(c.list().length, 50);
  const last = c.list()[49];
  assert.ok(Math.abs(last.t - now) < 450, `${last.t - now}`);
  now += 10_000;
  beat(900);
  assert.equal(c.list()[50].t, now);
  beat(900, null);
  assert.equal(c.list().length, 51);
});

test('new intervals are found when the list grows, slides at its cap, or starts over', () => {
  const prev = Array.from({ length: 20 }, (_, i) => 800 + i);
  assert.deepEqual(newIntervals(prev, [...prev, 1, 2]), [1, 2]);
  assert.deepEqual(newIntervals(prev, [...prev.slice(2), 1, 2]), [1, 2]);
  assert.equal(newIntervals(prev, [700]), null);
});

test('measured Earth values are stamped while fresh and left out otherwise', () => {
  const stamp = { at: NOW, pulsationMhz: 12.34, pulsationNt: 0.5678, heartCoherence: null, heartMinutes: null };
  assert.deepEqual(pickEarthField(NOW + 1000, stamp), { earthPulsationMhz: 12.3, earthPulsationNt: 0.568 });
  assert.deepEqual(pickEarthField(NOW + 600_000, stamp), {});
  assert.deepEqual(pickEarthField(NOW, null), {});
  assert.equal('earthPulsationNt' in getCosmicContext(NOW, 0), false);
});
