import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VAGAL_SIGNAL_STALE_MS,
  VAGAL_WARMUP_BEATS,
  computeArtifactSafeRmssd,
  countNewBeats,
  evaluateVagalGate,
  resolveBreathRateSource,
  resolveLinkedPacerState
} from '../services/vagal_dynamicsDsp.ts';
import {
  PRSA_PROVISIONAL_ANCHORS,
  PRSA_SETTLED_ANCHORS,
  computePrsa,
  computeRmssd,
  computeRsa
} from '../components/modules/vagalDynamicsAnalytics.ts';
import {
  createWaveSurferAnimState,
  resetWaveSurferAnimState
} from '../components/modules/vagal/waveSurferEngine.ts';
import type { DockedBreathSnapshot } from '../services/breathSessionBridge.ts';

function synthRespRr(numBeats: number, baseRrMs: number, ampMs: number, periodBeats = 10): number[] {
  const rr: number[] = [];
  for (let i = 0; i < numBeats; i++) {
    const phase = (2 * Math.PI * i) / periodBeats;
    rr.push(baseRrMs - ampMs * Math.cos(phase));
  }
  return rr;
}

test('resolveLinkedPacerState returns null when unified Breath Pacer is off (zero duplicate internal pacer)', () => {
  const stoppedBridge: DockedBreathSnapshot = {
    mode: 'STANDARD',
    modeLabel: 'Standard',
    isRunning: false,
    phaseLabel: 'Inhale',
    orbScale: 0.3,
    progress: 0,
    timeText: '4.0s',
    metaText: '6.0/m',
    rateBpm: 6.0,
    accentHex: '#2dd4bf',
    sessionRemainingSec: null,
    fadeFactor: 1,
    onToggleRun: null
  };

  assert.equal(
    resolveLinkedPacerState({ bridgeSnap: null, isPacerRunning: false }),
    null
  );
  assert.equal(
    resolveLinkedPacerState({ bridgeSnap: stoppedBridge, isPacerRunning: false }),
    null
  );
});

test('resolveLinkedPacerState maps exact App pacerState + breathConfig without drift', () => {
  const state = resolveLinkedPacerState({
    bridgeSnap: null,
    isPacerRunning: true,
    pacerState: {
      phase: 'Exhale',
      progress: 0.5,
      timeLeft: 3.0,
      totalProgress: 0.70
    },
    breathConfig: { inhale: 4.0, holdIn: 0, exhale: 6.0, holdOut: 0 }
  });

  assert.ok(state);
  assert.equal(state.source, 'PROPS');
  assert.equal(state.isExhale, true);
  assert.ok(Math.abs(state.rateBpm - 6.0) < 1e-6);
  assert.ok(Math.abs(state.inhaleRatio - 0.40) < 1e-6);
  assert.ok(Math.abs(state.phase01 - 0.70) < 1e-6);
  assert.ok(Math.abs(state.volume01 - 0.5) < 1e-6);
});

test('resolveLinkedPacerState mirrors breathSessionBridge snapshots including Composer/Caduceus and metaText fallback', () => {
  const bridgeSnap: DockedBreathSnapshot = {
    mode: 'COMPOSER',
    modeLabel: 'Composer',
    isRunning: true,
    phaseLabel: 'Exhale',
    orbScale: 0.65,
    progress: 0.5,
    timeText: '2.8s',
    metaText: '5.5/m',
    accentHex: '#a78bfa',
    sessionRemainingSec: 120,
    fadeFactor: 1,
    onToggleRun: null
  };

  const state = resolveLinkedPacerState({
    bridgeSnap,
    isPacerRunning: false,
    fallbackInhaleRatio: 0.4
  });

  assert.ok(state);
  assert.equal(state.source, 'BRIDGE');
  assert.equal(state.isExhale, true);
  assert.ok(Math.abs(state.rateBpm - 5.5) < 1e-6);
  // 0.4 inhale + 0.5 * 0.6 exhale = 0.70
  assert.ok(Math.abs(state.phase01 - 0.70) < 1e-6);
  assert.ok(Math.abs(state.volume01 - 0.5) < 1e-6);
});

test('countNewBeats is idempotent on identical refs and exact on growing, capped-sliding, and reset buffers', () => {
  const base = [900, 910, 920, 930, 940, 950];
  assert.equal(countNewBeats([], base), 6);
  assert.equal(countNewBeats(base, base), 0); // StrictMode idempotency

  const grown = [...base, 960, 970];
  assert.equal(countNewBeats(base, grown), 2);

  // Fixed-cap sliding window shifted by 3 beats
  const capPrev = Array.from({ length: 300 }, (_, i) => 800 + (i % 47) * 3 + Math.floor(i / 47));
  const capNext = [...capPrev.slice(3), 1011, 1022, 1033];
  assert.equal(countNewBeats(capPrev, capNext), 3);

  // Reconnect / reset to empty or small buffer
  assert.equal(countNewBeats(capPrev, []), 0);
  assert.equal(countNewBeats(capPrev, [850, 860]), 2);
});

test('evaluateVagalGate enforces hardware-only persistence, SQI gating, freshness, and honest provenance', () => {
  // Real connected hardware with clean fresh beats
  const liveOk = evaluateVagalGate({
    beatCount: 40,
    isSimulating: false,
    isConnected: true,
    epochRejected: false,
    artifactRate: 0.04,
    elapsedSinceLastBeatMs: 900
  });
  assert.equal(liveOk.signalNoisy, false);
  assert.equal(liveOk.isSignalStale, false);
  assert.equal(liveOk.isWarmingUp, false);
  assert.equal(liveOk.canScoreCatch, true);
  assert.equal(liveOk.canPersistHardware, true);
  assert.equal(liveOk.liveProvenance, 'MEASURED');

  // Simulator: NEVER persists and NEVER claims Polar H10 MEASURED provenance
  const sim = evaluateVagalGate({
    beatCount: 80,
    isSimulating: true,
    isConnected: true,
    epochRejected: false,
    artifactRate: 0,
    elapsedSinceLastBeatMs: 500
  });
  assert.equal(sim.canScoreCatch, true);
  assert.equal(sim.canPersistHardware, false);
  assert.equal(sim.liveProvenance, 'MODEL');

  // Disconnected hardware: NEVER persists and NEVER claims MEASURED provenance
  const disconnected = evaluateVagalGate({
    beatCount: 50,
    isSimulating: false,
    isConnected: false,
    epochRejected: false,
    artifactRate: 0,
    elapsedSinceLastBeatMs: 500
  });
  assert.equal(disconnected.canPersistHardware, false);
  assert.equal(disconnected.liveProvenance, 'MODEL');

  // SQI > 20% artifact rate blocks scoring & persistence
  const noisy = evaluateVagalGate({
    beatCount: 50,
    isSimulating: false,
    isConnected: true,
    epochRejected: false,
    artifactRate: 0.24,
    elapsedSinceLastBeatMs: 500
  });
  assert.equal(noisy.signalNoisy, true);
  assert.equal(noisy.canScoreCatch, false);
  assert.equal(noisy.canPersistHardware, false);

  // Stale beat stream (>8 s) pauses scoring & persistence
  const stale = evaluateVagalGate({
    beatCount: 50,
    isSimulating: false,
    isConnected: true,
    epochRejected: false,
    artifactRate: 0,
    elapsedSinceLastBeatMs: VAGAL_SIGNAL_STALE_MS + 500
  });
  assert.equal(stale.isSignalStale, true);
  assert.equal(stale.hasFreshSignal, false);
  assert.equal(stale.canScoreCatch, false);
  assert.equal(stale.canPersistHardware, false);

  // Warmup progress tracking
  const warm = evaluateVagalGate({
    beatCount: Math.floor(VAGAL_WARMUP_BEATS / 2),
    isSimulating: false,
    isConnected: true
  });
  assert.equal(warm.isWarmingUp, true);
  assert.ok(warm.warmupPct > 0 && warm.warmupPct < 100);
});

test('computeArtifactSafeRmssd and computeRsa reject single-beat PVC/missed-beat spikes without clipping real RSA', () => {
  const clean = synthRespRr(60, 900, 120, 10);
  const cleanRmssd = computeArtifactSafeRmssd(clean);
  assert.ok(cleanRmssd > 45 && cleanRmssd < 90, `cleanRmssd=${cleanRmssd}`);

  // Inject a premature ectopic beat (380 ms) and missed-beat doubling (1820 ms)
  const corrupted = [...clean];
  corrupted[20] = 380;
  corrupted[40] = 1820;

  const safeRmssd = computeArtifactSafeRmssd(corrupted);
  assert.equal(computeRmssd(corrupted), safeRmssd);
  assert.ok(
    Math.abs(safeRmssd - cleanRmssd) < 12,
    `Expected ectopic-safe RMSSD (${safeRmssd.toFixed(1)}) close to clean (${cleanRmssd.toFixed(1)})`
  );

  const cleanRsa = computeRsa(clean);
  const safeRsa = computeRsa(corrupted);
  assert.ok(
    Math.abs(safeRsa.amplitudeMs - cleanRsa.amplitudeMs) < 25,
    `Expected ectopic-safe RSA (${safeRsa.amplitudeMs.toFixed(1)} ms) close to clean (${cleanRsa.amplitudeMs.toFixed(1)} ms)`
  );
});

test('computePrsa reaches PROVISIONAL and SETTLED stages with positive DC and negative AC on respiratory RR', () => {
  const shortWave = synthRespRr(65, 900, 90, 10);
  const prov = computePrsa(shortWave, true);
  assert.ok(prov);
  assert.ok(prov.dcAnchors >= PRSA_PROVISIONAL_ANCHORS);
  assert.equal(prov.stage, 'PROVISIONAL');
  assert.ok(prov.dc > 10, `Expected positive paced DC, got ${prov.dc}`);
  assert.ok(prov.ac < -10, `Expected negative paced AC, got ${prov.ac}`);

  const longWave = synthRespRr(180, 900, 90, 10);
  const settled = computePrsa(longWave, true);
  assert.ok(settled);
  assert.ok(settled.dcAnchors >= PRSA_SETTLED_ANCHORS);
  assert.equal(settled.stage, 'SETTLED');
});

test('resolveBreathRateSource prioritizes Unified Pacer > Chest ACC > RSA > NONE', () => {
  const pacerState = resolveLinkedPacerState({
    bridgeSnap: null,
    isPacerRunning: true,
    pacerState: { phase: 'Inhale', progress: 0.2, timeLeft: 3.2, totalProgress: 0.1 },
    breathConfig: { inhale: 4, holdIn: 0, exhale: 6, holdOut: 0 }
  });

  assert.deepEqual(
    resolveBreathRateSource({ linkedPacer: pacerState, chestRespBpm: 7.2, isAccActive: true, rsaBreathRateBpm: 6.4 }),
    { breathRateBpm: 6.0, source: 'PACER' }
  );
  assert.deepEqual(
    resolveBreathRateSource({ linkedPacer: null, chestRespBpm: 7.2, isAccActive: true, rsaBreathRateBpm: 6.4 }),
    { breathRateBpm: 7.2, source: 'CHEST_ACC' }
  );
  assert.deepEqual(
    resolveBreathRateSource({ linkedPacer: null, chestRespBpm: 7.2, isAccActive: false, rsaBreathRateBpm: 6.4 }),
    { breathRateBpm: 6.4, source: 'RSA' }
  );
  assert.deepEqual(
    resolveBreathRateSource({ linkedPacer: null, chestRespBpm: 0, isAccActive: false, rsaBreathRateBpm: 0 }),
    { breathRateBpm: 0, source: 'NONE' }
  );
});

test('resetWaveSurferAnimState completely clears stale wave series, bounds, and zone lock', () => {
  const anim = createWaveSurferAnimState();
  anim.minHr = 52;
  anim.maxHr = 78;
  anim.headHr = 64;
  anim.windowSec = 32;
  anim.peakRefHr = 74;
  anim.brakeInZoneSec = 4.5;
  anim.liveZoneLockPct = 88;
  anim.beatSeries.push({ tSec: 1, targetHr: 64, displayHr: 64, rrMs: 937 });

  resetWaveSurferAnimState(anim);

  assert.equal(anim.beatSeries.length, 0);
  assert.ok(Number.isNaN(anim.minHr));
  assert.ok(Number.isNaN(anim.maxHr));
  assert.ok(Number.isNaN(anim.headHr));
  assert.ok(Number.isNaN(anim.windowSec));
  assert.ok(Number.isNaN(anim.peakRefHr));
  assert.equal(anim.brakeInZoneSec, 0);
  assert.equal(anim.liveZoneLockPct, 0);
});
