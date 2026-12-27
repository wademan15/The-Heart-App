import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveActiveSignalSource,
  resolveHeaderSignalButtonLabel,
  resolveHeaderStatusBadge,
  resolveHomeSourceLabel,
  resolveSessionCompleteDemoLabels,
  resolveTrainingDemoStatusText
} from '../services/signalLabels.ts';

test('replaying a recording resolves to Replay across Home, header, and signal menu instead of Demo', () => {
  // Modules receive isSimulating={isSimulating || isReplaying}, so both flags may be true during replay.
  const replaySource = resolveActiveSignalSource({
    isConnected: false,
    isConnecting: false,
    btState: 'idle',
    isCameraActive: false,
    isPulseTapMode: false,
    isSimulating: true,
    isReplaying: true
  });
  assert.equal(replaySource, 'replay');
  assert.equal(resolveHeaderSignalButtonLabel(replaySource, 'idle', false), 'Replay');

  assert.equal(
    resolveHeaderStatusBadge({
      blindLocked: false,
      pulseTapActive: false,
      signalSource: replaySource,
      isReplaying: true,
      isSimulating: true,
      isConnected: false
    }),
    'REPLAY'
  );

  assert.equal(
    resolveHomeSourceLabel({
      isConnected: false,
      isReplaying: true,
      isSimulating: true,
      isIntuitive: true
    }),
    'Replay'
  );
  assert.equal(
    resolveHomeSourceLabel({
      isConnected: false,
      isReplaying: true,
      isSimulating: true,
      isIntuitive: false
    }),
    'REPLAY'
  );

  const intuitiveTraining = resolveTrainingDemoStatusText(true, true);
  const empiricalTraining = resolveTrainingDemoStatusText(true, false);
  assert.match(intuitiveTraining, /Replay/);
  assert.doesNotMatch(intuitiveTraining, /Demo/i);
  assert.match(empiricalTraining, /Replay/);
  assert.doesNotMatch(empiricalTraining, /Demo/i);

  const summaryLabels = resolveSessionCompleteDemoLabels(true);
  assert.match(summaryLabels.sourceBadge, /Replay/);
  assert.doesNotMatch(summaryLabels.sourceBadge, /Demo/i);
  assert.match(summaryLabels.trainingNote, /Replay/);
  assert.doesNotMatch(summaryLabels.trainingNote, /Demo/i);
});

test('pure demo, live strap, camera, and standby keep their own labels when not replaying', () => {
  const demoSource = resolveActiveSignalSource({
    isConnected: false,
    isConnecting: false,
    btState: 'idle',
    isCameraActive: false,
    isPulseTapMode: false,
    isSimulating: true,
    isReplaying: false
  });
  assert.equal(demoSource, 'demo');
  assert.equal(resolveHeaderSignalButtonLabel(demoSource, 'idle', false), null);
  assert.equal(
    resolveHeaderStatusBadge({
      blindLocked: false,
      pulseTapActive: false,
      signalSource: demoSource,
      isReplaying: false,
      isSimulating: true,
      isConnected: false
    }),
    'DEMO'
  );
  assert.equal(
    resolveHomeSourceLabel({
      isConnected: false,
      isReplaying: false,
      isSimulating: true,
      isIntuitive: true
    }),
    'Demo'
  );
  assert.equal(
    resolveHomeSourceLabel({
      isConnected: false,
      isReplaying: false,
      isSimulating: true,
      isIntuitive: false
    }),
    'ODE SIM'
  );
  assert.equal(
    resolveHomeSourceLabel({
      isConnected: true,
      isReplaying: false,
      isSimulating: false,
      isIntuitive: true
    }),
    'Sensor Live'
  );
  assert.equal(
    resolveHomeSourceLabel({
      isConnected: false,
      isReplaying: false,
      isSimulating: false,
      isIntuitive: true
    }),
    'Standby'
  );
  assert.match(resolveTrainingDemoStatusText(false, true), /Demo/);
  assert.match(resolveSessionCompleteDemoLabels(false).sourceBadge, /Demo/);
});
