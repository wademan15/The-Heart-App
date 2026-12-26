import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PhoneHeartController,
  compareCameraToStrap,
  encodeHeartRatePacket,
  getPhoneHeartKind,
  getPhoneHeartLabel
} from '../services/phoneHeartSource.ts';
import type { PhoneSourceInputs } from '../services/phoneHeartSource.ts';
import { sanitizeHeartRate } from '../services/dataSanitizer.ts';
import { isMeasuredSource } from '../services/calmSessionJournal.ts';

const T0 = 1_790_000_000_000;
const ON: PhoneSourceInputs = { cameraOn: true, strapState: 'idle', connected: false };

function rig() {
  const log: string[] = [];
  const packets: DataView[] = [];
  const c = new PhoneHeartController({
    goLive: () => log.push('goLive'),
    goIdle: () => log.push('goIdle'),
    stopCamera: () => log.push('stopCamera'),
    deliver: (_t, p) => packets.push(p)
  });
  let t = T0;
  const beats = (n: number, rr = 850, q = 1) => {
    for (let i = 0; i < n; i++) {
      t += rr;
      c.onBeat({ tMs: t, rrMs: rr }, q);
    }
  };
  const first = () => c.onBeat({ tMs: t, rrMs: null }, 1);
  return { c, log, packets, beats, first, now: () => t };
}

function live() {
  const r = rig();
  r.c.setInputs(ON);
  r.first();
  r.beats(5);
  r.c.setInputs({ ...ON, connected: true });
  return r;
}

test('packets read back as the same intervals through the strap parser', () => {
  const rr = [812.4, 1033.9, 655.1];
  const got = sanitizeHeartRate(encodeHeartRatePacket({ bpm: 71.6, rrMs: rr }), T0);
  assert.ok(got);
  assert.equal(got.bpm, 72);
  assert.equal(got.rrFlagPresent, true);
  got.rrIntervals.forEach((x, i) => assert.ok(Math.abs(x - rr[i]) < 1));
});

test('goes live once after six steady beats, then pauses without beats', () => {
  const r = rig();
  r.c.setInputs(ON);
  r.first();
  r.beats(4);
  assert.equal(r.c.phase(r.now()), 'settling');
  assert.equal(getPhoneHeartKind(), null);
  r.beats(1);
  assert.deepEqual(r.log, ['goLive']);
  assert.equal(getPhoneHeartKind(), 'camera');
  assert.equal(getPhoneHeartLabel(), 'Fingertip camera');
  r.beats(3);
  assert.deepEqual(r.log, ['goLive']);
  assert.equal(r.packets.length, 4);
  assert.equal(r.c.phase(r.now() + 3500), 'paused');
  r.c.dispose();
  assert.equal(getPhoneHeartKind(), null);
});

test('scattered intervals or poor quality never go live', () => {
  const r = rig();
  r.c.setInputs(ON);
  r.first();
  for (const rr of [400, 1500, 600, 1900, 500, 1300, 450, 1700]) r.beats(1, rr);
  assert.deepEqual(r.log, []);
  r.beats(10, 850, 0.3);
  assert.deepEqual(r.log, []);
});

test('a strap taking over stops delivery and is not disconnected', () => {
  const r = live();
  const sent = r.packets.length;
  r.c.setInputs({ ...ON, strapState: 'connecting' });
  r.c.setInputs({ ...ON, strapState: 'connected', connected: true });
  r.beats(8);
  assert.deepEqual(r.log, ['goLive']);
  assert.equal(r.packets.length, sent);
  assert.equal(getPhoneHeartKind(), null);
  assert.ok(r.c.getRecentRr().length > 8);
});

test('an outside disconnect stops the camera; turning the camera off goes idle', () => {
  const a = live();
  a.c.setInputs(ON);
  assert.deepEqual(a.log, ['goLive', 'stopCamera']);
  const b = live();
  b.c.setInputs({ ...ON, cameraOn: false, connected: true });
  assert.deepEqual(b.log, ['goLive', 'goIdle']);
  assert.equal(getPhoneHeartKind(), null);
});

test('camera and strap runs are matched across a delay', () => {
  const strap = Array.from({ length: 60 }, (_, i) => 850 + 60 * Math.sin(i * 1.7) + 25 * Math.cos(i * 0.9));
  const cam = strap.slice(6).map((x, i) => x + (i % 2 ? 5 : -5));
  const got = compareCameraToStrap(cam, strap.slice(0, 55));
  assert.ok(got);
  assert.ok(Math.abs(got.medianDiffMs - 5) < 0.01);
  assert.ok(got.beats >= 40);
  assert.equal(compareCameraToStrap(cam.slice(0, 5), strap), null);
});

test('only sessions from a real sensor enter coherence memory', () => {
  assert.equal(isMeasuredSource('hardware'), true);
  assert.equal(isMeasuredSource('camera'), true);
  assert.equal(isMeasuredSource('pulse_tap'), false);
  assert.equal(isMeasuredSource('demo'), false);
});
