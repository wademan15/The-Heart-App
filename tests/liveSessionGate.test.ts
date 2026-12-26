import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LiveSessionGate } from '../services/liveSessionGate.ts';

test('the gate is live while any reason is on', () => {
  const gate = new LiveSessionGate();
  assert.equal(gate.isLive(), false);
  gate.set('app', true);
  gate.set('replay', true);
  gate.set('app', false);
  assert.equal(gate.isLive(), true);
  gate.set('replay', false);
  assert.equal(gate.isLive(), false);
});

test('listeners hear only real flips, and stop after unsubscribing', () => {
  const gate = new LiveSessionGate();
  const heard: boolean[] = [];
  const stop = gate.subscribe((live) => heard.push(live));
  gate.set('app', false);
  gate.set('app', true);
  gate.set('app', true);
  gate.set('other', true);
  gate.set('app', false);
  gate.set('other', false);
  assert.deepEqual(heard, [true, false]);
  stop();
  gate.set('app', true);
  assert.deepEqual(heard, [true, false]);
});

test('App reports the screen-awake states plus camera, replay and strap reconnects', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.match(
    app,
    /liveSessionGate\.set\('app', isPacerRunning \|\| isConnected \|\| isRecordingSession \|\| isPulseTapMode\)/
  );
  assert.match(app, /liveSessionGate\.set\('sources', isOpticalGateActive \|\| isReplaying \|\| \(btState !== 'idle' && btState !== 'failed'\)\)/);
});
