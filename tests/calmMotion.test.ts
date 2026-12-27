import { strict as assert } from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { createTravel } from '../components/alien/alienTypes.ts';
import { beatGlow, msSinceBeat, noteBeat } from '../services/beatGlow.ts';
import { decorDt, MotionPreference, motionPreference } from '../services/motionPreference.ts';
import { computeHarmonicStats, rootRateHz, snapToTemperamentHeld, snapToTemperamentSafe } from '../services/harmonicsDsp.ts';
import { BioSimEngine } from '../services/simulationEngine.ts';
import { averagedHeartRate, StrapHeartRate } from '../services/strapHeartRate.ts';
import { withSeed } from './helpers/seededRandom.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));

function fakeHost(saved: string | null, device: boolean) {
  const host = {
    saved,
    device,
    marked: null as boolean | null,
    deviceChanged: () => {},
    read: () => host.saved,
    write: (v: string) => {
      host.saved = v;
    },
    deviceWantsCalm: () => host.device,
    onDeviceChange: (fn: () => void) => {
      host.deviceChanged = fn;
    },
    mark: (calm: boolean) => {
      host.marked = calm;
    }
  };
  return host;
}

test('calm motion follows the device until the person chooses, and the choice is kept', () => {
  const host = fakeHost(null, true);
  const pref = new MotionPreference(host);
  assert.equal(pref.isCalm(), true);
  assert.equal(host.marked, true);

  let told = 0;
  pref.subscribe(() => told++);
  host.device = false;
  host.deviceChanged();
  assert.equal(pref.isCalm(), false);
  assert.equal(told, 1);

  pref.setCalm(true);
  assert.equal(host.saved, 'calm');
  assert.equal(host.marked, true);
  host.deviceChanged();
  assert.equal(pref.isCalm(), true, 'the device setting no longer decides');
  assert.equal(told, 2, 'nobody is told when nothing changed');

  assert.equal(new MotionPreference(fakeHost('full', true)).isCalm(), false);
  assert.equal(new MotionPreference(fakeHost('garbage', true)).isCalm(), true);
});

test('halos swell on the beats that arrive, not on a clock of their own', () => {
  assert.equal(beatGlow(5000), 0, 'nothing pulses before the first beat');
  noteBeat(10_000);
  assert.ok(Math.abs(beatGlow(10_110) - 1) < 1e-9, 'the peak comes a tenth of a second after the beat');
  assert.ok(beatGlow(10_600) < 0.1, 'and has faded before the next one, even in a hard run');
  assert.equal(beatGlow(10_000 + 60_000), 0, 'a heart that is gone stops pulsing');

  motionPreference.setCalm(true);
  assert.equal(beatGlow(10_110), 0);
  assert.equal(msSinceBeat(10_110), Infinity);
  assert.equal(decorDt(0.016), 0);
  motionPreference.setCalm(false);
  assert.equal(decorDt(0.016), 0.016);
});

test('a flow whose speed changes never leaps, however long the screen has been open', () => {
  const travel = createTravel();
  let before = 0;
  for (let frame = 0; frame <= 3600 * 60; frame++) before = travel(frame / 60, 0.4);
  const next = 3600 + 1 / 60;
  const after = travel(next, 0.6);
  assert.ok(Math.abs(before - 1440) < 1, 'an hour at 0.4 per second');
  assert.ok(Math.abs(after - before - 0.6 / 60) < 1e-6, `moved ${after - before} in one frame`);
  assert.equal(travel(next, 5), after, 'a clock that stands still moves nothing');
});

/** The heart rate the strap itself reported next to each of its beats. */
function strapReports(name: string): { rr: number[]; hr: { afterBeat: number; bpm: number }[] } {
  const csv = gunzipSync(fs.readFileSync(path.join(HERE, 'fixtures/polar-h10', `${name}.csv.gz`))).toString('utf8');
  const [head, ...lines] = csv.trim().split('\n');
  const cols = head.split(',');
  const [iHr, iRr] = [cols.indexOf('hr'), cols.indexOf('rr')];
  const rr: number[] = [];
  const hr: { afterBeat: number; bpm: number }[] = [];
  for (const line of lines) {
    const cell = line.split(',');
    if (cell[iRr]) rr.push(Number(cell[iRr]));
    if (cell[iHr] && Number(cell[iHr]) > 0) hr.push({ afterBeat: rr.length, bpm: Number(cell[iHr]) });
  }
  return { rr, hr };
}

test('the demo heart reports its rate the way a real Polar H10 does', () => {
  for (const name of ['rest', 'sleep-dropout']) {
    const { rr, hr } = strapReports(name);
    const strap = new StrapHeartRate();
    const shown = rr.map(ms => strap.push(ms));
    const errors = hr.filter(h => h.afterBeat > 20).map(h => shown[h.afterBeat - 1] - h.bpm);
    assert.ok(errors.length > 100, `${name}: ${errors.length} reports`);
    const within1 = errors.filter(e => Math.abs(e) <= 1).length / errors.length;
    assert.ok(within1 > 0.95, `${name}: ${Math.round(within1 * 100)}% within one beat per minute of the strap`);

    const lastBeat = rr.map(ms => Math.round(60_000 / ms));
    const changes = (xs: number[]) => xs.filter((x, i) => i > 0 && x !== xs[i - 1]).length;
    assert.ok(changes(shown) < changes(lastBeat) / 2, `${name}: ${changes(shown)} changes, not ${changes(lastBeat)}`);
  }
});

test('the note of a heart that breathes slowly does not change with every breath', () => {
  // The demo heart on its guide: six breaths a minute that swing the rate by sixteen beats
  for (const preset of ['RESONANCE_FLOW', 'DEEP_SYNTROPY'] as const) {
    const rr = withSeed(1, () => new BioSimEngine(130, preset).warmUp(240));
    let sounding: { hz: number; note: string } | null = null;
    const notes: string[] = [];
    for (let i = 40; i < rr.length; i++) {
      sounding = snapToTemperamentHeld(rootRateHz(rr.slice(0, i))! * 256, 'JUST_INTONATION', sounding);
      notes.push(sounding.note);
    }
    const changes = notes.filter((n, i) => i > 0 && n !== notes[i - 1]).length;
    assert.ok(changes <= 3, `${preset}: ${changes} changes in ${notes.length} beats`);
  }
});

test('the chord of a heart that breathes slowly looks back over a few breaths', () => {
  for (const preset of ['RESONANCE_FLOW', 'DEEP_SYNTROPY'] as const) {
    const rr = withSeed(1, () => new BioSimEngine(130, preset).warmUp(400));
    const beats = rr.slice(1).map((ms, i) => ({ beatIndex: i + 1, prevRr: rr[i], rr: ms }));
    const chords: string[] = [];
    for (let n = 40; n <= beats.length; n++) {
      chords.push(computeHarmonicStats(beats.slice(Math.max(0, n - 200), n), 'JUST_INTONATION').dominant!.name);
    }
    const minutes = rr.slice(40).reduce((sum, ms) => sum + ms, 0) / 60_000;
    const changes = chords.filter((c, i) => i > 0 && c !== chords[i - 1]).length;
    // About one a minute; counted over 16 beats instead of 32 it was more than three
    assert.ok(changes / minutes < 2.5, `${preset}: ${(changes / minutes).toFixed(1)} changes a minute`);
  }
});

test('a resting heart keeps its note for a while instead of changing it with every breath', () => {
  const { rr } = strapReports('rest');
  const beat: string[] = [];
  const held: string[] = [];
  let sounding: { hz: number; note: string } | null = null;
  for (let i = 20; i < rr.length; i++) {
    beat.push(snapToTemperamentSafe((1000 / rr[i]) * 256, '12_TET').note);
    sounding = snapToTemperamentHeld(rootRateHz(rr.slice(0, i + 1))! * 256, '12_TET', sounding);
    held.push(sounding.note);
  }
  const changes = (notes: string[]) => notes.filter((n, i) => i > 0 && n !== notes[i - 1]).length;
  assert.ok(changes(beat) > 100, `beat by beat: ${changes(beat)} changes`);
  assert.ok(changes(held) < changes(beat) / 12, `held: ${changes(held)} changes, beat by beat ${changes(beat)}`);
  assert.equal(rootRateHz([]), null);
  assert.ok(Math.abs(rootRateHz([1000, 1000, 1000])! - 1) < 1e-9);
  assert.equal(averagedHeartRate([]), null);
  assert.ok(Math.abs(averagedHeartRate([1000, 1000, 1000])! - 60) < 1e-9);
});
