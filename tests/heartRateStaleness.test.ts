import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HEART_RATE_STALE_MS,
  formatStaleHeartRateAriaLabel,
  isHeartRateStale,
  nextDropoutBeatMark
} from '../services/heartRateStaleness.ts';

test('strap dropout dims the lingering heart rate and stays dimmed across reconnect until a new beat arrives', () => {
  const tBeat1 = 10_000;

  // Normal live beats: not dimmed.
  let dropoutMark = nextDropoutBeatMark(null, {
    bpm: 68,
    lastBeatAtMs: tBeat1,
    isConnected: true,
    btState: 'connected',
    isSimulating: false,
    isReplaying: false,
    isPulseTapMode: false
  });
  assert.equal(dropoutMark, null);
  assert.equal(
    isHeartRateStale({
      bpm: 68,
      lastBeatAtMs: tBeat1,
      nowMs: tBeat1 + 1000,
      isConnected: true,
      btState: 'connected',
      isSimulating: false,
      isReplaying: false,
      dropoutBeatAtMs: dropoutMark
    }),
    false
  );

  // Strap drops out: heart rate stays on screen, must dim immediately.
  dropoutMark = nextDropoutBeatMark(dropoutMark, {
    bpm: 68,
    lastBeatAtMs: tBeat1,
    isConnected: false,
    btState: 'reconnecting',
    isSimulating: false,
    isReplaying: false,
    isPulseTapMode: false
  });
  assert.equal(dropoutMark, tBeat1);
  assert.equal(
    isHeartRateStale({
      bpm: 68,
      lastBeatAtMs: tBeat1,
      nowMs: tBeat1 + 2000,
      isConnected: false,
      btState: 'reconnecting',
      isSimulating: false,
      isReplaying: false,
      dropoutBeatAtMs: dropoutMark
    }),
    true
  );

  // Strap reconnects 3 seconds later before any new beat arrives: must stay dimmed.
  dropoutMark = nextDropoutBeatMark(dropoutMark, {
    bpm: 68,
    lastBeatAtMs: tBeat1,
    isConnected: true,
    btState: 'connected',
    isSimulating: false,
    isReplaying: false,
    isPulseTapMode: false
  });
  assert.equal(dropoutMark, tBeat1);
  assert.equal(
    isHeartRateStale({
      bpm: 68,
      lastBeatAtMs: tBeat1,
      nowMs: tBeat1 + 3000,
      isConnected: true,
      btState: 'connected',
      isSimulating: false,
      isReplaying: false,
      dropoutBeatAtMs: dropoutMark
    }),
    true
  );

  // A genuinely new beat arrives: immediately clears dropout mark and undims.
  const tBeat2 = tBeat1 + 3800;
  dropoutMark = nextDropoutBeatMark(dropoutMark, {
    bpm: 67,
    lastBeatAtMs: tBeat2,
    isConnected: true,
    btState: 'connected',
    isSimulating: false,
    isReplaying: false,
    isPulseTapMode: false
  });
  assert.equal(dropoutMark, null);
  assert.equal(
    isHeartRateStale({
      bpm: 67,
      lastBeatAtMs: tBeat2,
      nowMs: tBeat2 + 100,
      isConnected: true,
      btState: 'connected',
      isSimulating: false,
      isReplaying: false,
      dropoutBeatAtMs: dropoutMark
    }),
    false
  );
});

test('prolonged silence while connected dims after staleness threshold; demo, replay, and cleared values never dim', () => {
  const t0 = 50_000;

  assert.equal(
    isHeartRateStale({
      bpm: 64,
      lastBeatAtMs: t0,
      nowMs: t0 + HEART_RATE_STALE_MS + 1,
      isConnected: true,
      btState: 'connected',
      isSimulating: false,
      isReplaying: false
    }),
    true
  );

  // Never dims during demo, replay, or pulse tap.
  for (const flags of [
    { isSimulating: true, isReplaying: false, isPulseTapMode: false },
    { isSimulating: false, isReplaying: true, isPulseTapMode: false },
    { isSimulating: false, isReplaying: false, isPulseTapMode: true }
  ]) {
    assert.equal(
      isHeartRateStale({
        bpm: 64,
        lastBeatAtMs: t0,
        nowMs: t0 + 60_000,
        isConnected: false,
        btState: 'reconnecting',
        ...flags
      }),
      false
    );
  }

  // Never dims when values are cleared.
  assert.equal(
    isHeartRateStale({
      bpm: 0,
      lastBeatAtMs: t0,
      nowMs: t0 + 60_000,
      isConnected: false,
      btState: 'reconnecting',
      isSimulating: false,
      isReplaying: false
    }),
    false
  );

  assert.equal(formatStaleHeartRateAriaLabel(68), '68 beats per minute, last reading');
});
