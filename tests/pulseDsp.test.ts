import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBeats,
  canPersistRealHardwarePulse,
  computePulseStats,
  computeRsaAmplitude,
  computeTachogramBounds,
  detectBeatShift,
  formatPulseCsv,
  summarizeRestingLog,
  updateRestingLog,
  type RestingDay
} from '../services/pulseDsp.ts';

test('buildBeats range-gates outliers, flags isolated ectopic beats, and avoids deadlock on HR transitions', () => {
  // Rapid transition from 60 BPM (1000 ms) to 100 BPM (600 ms) with one PVC spike (380 ms)
  const rr: number[] = [
    150, // below 300 ms -> filtered
    2500, // above 2000 ms -> filtered
    Number.NaN,
    ...Array.from({ length: 12 }, () => 1000),
    380, // isolated ectopic PVC inside 1000 ms rhythm
    ...Array.from({ length: 12 }, () => 1000),
    ...Array.from({ length: 15 }, () => 600)
  ];

  const beats = buildBeats(rr);
  assert.equal(beats.length, 40, 'Invalid range/NaN intervals must be stripped');
  assert.equal(beats[beats.length - 1].t, 0, 'Newest beat must sit at t = 0 s');
  assert.ok(beats[0].t < -30, `Oldest beat timestamp should accumulate negatively, got ${beats[0].t}`);

  const pvc = beats[12];
  assert.equal(pvc.rr, 380);
  assert.equal(pvc.ectopic, true, 'Isolated 380 ms PVC amidst 1000 ms beats must be flagged ectopic');

  // After the rapid step to 600 ms (100 BPM), steady tail beats must NOT be deadlocked as ectopic
  const tailClean = beats.slice(-10).every(b => !b.ectopic && b.rr === 600);
  assert.equal(tailClean, true, 'Rapid HR transition to 100 BPM must not deadlock rolling median');
});

test('computeRsaAmplitude recovers true respiratory HR swing and rejects flat/warmup buffers', () => {
  assert.equal(computeRsaAmplitude([65, 66, 67, 66, 65]), 0, 'Under 6 beats must return 0');
  assert.equal(
    computeRsaAmplitude(Array.from({ length: 30 }, (_, i) => 64 + 0.3 * Math.sin(i))),
    0,
    'Sub-hysteresis jitter (<1 BPM) must return 0'
  );

  // Synthetic 0.10 Hz breath wave (10 s cycle, ~12 BPM peak-to-trough swing around 66 BPM)
  const hr: number[] = [];
  let t = 0;
  for (let i = 0; i < 60; i++) {
    const instHr = 66 + 6 * Math.sin(2 * Math.PI * 0.1 * t);
    hr.push(instHr);
    t += 60 / instHr;
  }
  const rsa = computeRsaAmplitude(hr, 1.0);
  assert.ok(rsa > 10.5 && rsa < 13.0, `Expected RSA swing near 12 BPM, got ${rsa.toFixed(2)}`);
});

test('computePulseStats enforces warmup thresholds, computes exact RMSSD/pNN50/SDNN, and gates noisy 30 s baselines', () => {
  // Empty stream returns clean zero/null warmup state
  const empty = computePulseStats([], 60);
  assert.equal(empty.lastRr, 0);
  assert.equal(empty.rmssd, 0);
  assert.equal(empty.rsa, 0);
  assert.equal(empty.settled30, null);
  assert.equal(empty.isWarmupReady, false);

  // Too few beats (4 beats): RMSSD/SDNN/RSA must remain 0 (warmup)
  const shortBeats = buildBeats([850, 910, 840, 920]);
  const shortStats = computePulseStats(shortBeats, 60);
  assert.equal(shortStats.isWarmupReady, false);
  assert.equal(shortStats.rmssd, 0);
  assert.equal(shortStats.sdnn, 0);
  assert.equal(shortStats.pnn50, 0);
  assert.equal(shortStats.settled30, null);

  // Alternating +60 / -60 ms clean RR stream over 40 beats (~36 s): exact RMSSD = 60 ms, pNN50 = 100%
  const altRr = Array.from({ length: 40 }, (_, i) => (i % 2 === 0 ? 870 : 930));
  const altStats = computePulseStats(buildBeats(altRr), 60);
  assert.equal(altStats.isWarmupReady, true);
  assert.ok(Math.abs(altStats.rmssd - 60) < 1e-6, `Expected RMSSD=60 ms, got ${altStats.rmssd}`);
  assert.equal(altStats.pnn50, 100);
  assert.ok(altStats.sdnn > 29 && altStats.sdnn < 32, `Expected SDNN ~30.4 ms, got ${altStats.sdnn}`);
  assert.notEqual(altStats.settled30, null, 'Expected settled 30 s mean HR after ~36 s of clean beats');
  assert.ok(Math.abs((altStats.settled30 as number) - 66.74) < 0.2, `settled30=${altStats.settled30}`);

  // Artifact-corrupted 30 s stream (>20% ectopics) must refuse to settle baseline
  const noisyRr = Array.from({ length: 40 }, (_, i) => (i % 4 === 0 ? 450 : 900));
  const noisyStats = computePulseStats(buildBeats(noisyRr), 60);
  assert.ok(noisyStats.localArtifactRate >= 0.2, `Expected localArtifactRate >= 0.2, got ${noisyStats.localArtifactRate}`);
  assert.equal(noisyStats.settled30, null, 'Noisy 30 s window (>20% ectopic) must NOT settle baseline');
});

test('detectBeatShift tracks growing, burst, rolling-cap, constant-RR, and reset streams cleanly', () => {
  // Identical reference -> zero shift
  const a = [820, 845, 860, 830];
  assert.deepEqual(detectBeatShift(a, a), { shift: 0, reset: false, addedRrMs: 0 });

  // Single beat appended
  const b = [...a, 875];
  assert.deepEqual(detectBeatShift(a, b), { shift: 1, reset: false, addedRrMs: 875 });

  // Multi-beat BLE packet (2 beats appended)
  const c = [...a, 875, 890];
  assert.deepEqual(detectBeatShift(a, c), { shift: 2, reset: false, addedRrMs: 1765 });

  // Rolling buffer at fixed cap (non-constant)
  const capPrev = Array.from({ length: 1500 }, (_, i) => 800 + (i % 7) * 15);
  const capNext = [...capPrev.slice(2), 910, 925];
  assert.deepEqual(detectBeatShift(capPrev, capNext), { shift: 2, reset: false, addedRrMs: 1835 });

  // Rolling buffer at fixed cap (constant metronomic RR with new array reference)
  const constPrev = Array.from({ length: 1500 }, () => 800);
  const constNext = [...constPrev.slice(1), 800];
  assert.deepEqual(detectBeatShift(constPrev, constNext), { shift: 1, reset: false, addedRrMs: 800 });

  // Empty buffer or disconnected reset
  assert.equal(detectBeatShift(b, []).reset, true);
  assert.equal(detectBeatShift(b, [820, 845]).reset, true);
  assert.equal(detectBeatShift(b, [610, 620, 630, 640]).reset, true);
});

test('canPersistRealHardwarePulse strictly requires isConnected && !isSimulating and clean live native RR', () => {
  const base = {
    isConnected: true,
    isSimulating: false,
    isFrozen: false,
    isSignalFresh: true,
    signalNoisy: false,
    isDerivedRr: false
  };
  assert.equal(canPersistRealHardwarePulse(base), true);
  assert.equal(canPersistRealHardwarePulse({ ...base, isConnected: false }), false);
  assert.equal(canPersistRealHardwarePulse({ ...base, isConnected: undefined }), false);
  assert.equal(canPersistRealHardwarePulse({ ...base, isSimulating: true }), false);
  assert.equal(canPersistRealHardwarePulse({ ...base, isFrozen: true }), false);
  assert.equal(canPersistRealHardwarePulse({ ...base, isSignalFresh: false }), false);
  assert.equal(canPersistRealHardwarePulse({ ...base, signalNoisy: true }), false);
  assert.equal(canPersistRealHardwarePulse({ ...base, isDerivedRr: true }), false);
});

test('updateRestingLog keeps lowest daily resting HR, enforces bounds/30-day cap, and summarizes 7-day baseline', () => {
  let log: RestingDay[] = [];
  log = updateRestingLog(log, '2026-11-28', 61.4);
  log = updateRestingLog(log, '2026-11-29', 59.8);
  log = updateRestingLog(log, '2026-12-01', 60.2);
  log = updateRestingLog(log, '2026-12-01', 64.9); // higher -> ignored
  log = updateRestingLog(log, '2026-12-01', 58.36); // lower -> updated & rounded to 58.4
  log = updateRestingLog(log, '2026-12-01', 15); // out of physiological range -> ignored
  log = updateRestingLog(log, '2026-12-01', Number.NaN); // invalid -> ignored

  const summary = summarizeRestingLog(log, '2026-12-01');
  assert.equal(summary.today, 58.4);
  assert.equal(summary.days, 2);
  assert.ok(summary.priorAvg !== null && Math.abs(summary.priorAvg - 60.6) < 1e-6);
});

test('computeTachogramBounds includes baseline sigma band and formatPulseCsv skips delta across ectopics', () => {
  const bounds = computeTachogramBounds([64, 66, 65], 'HR', { meanHr: 58, sdHr: 3 });
  assert.ok(bounds.lo <= 55, `Expected lo <= 55 to include baseline-sd, got ${bounds.lo}`);
  assert.ok(bounds.hi - bounds.lo >= 10, 'Minimum HR span must be >= 10 BPM');

  const beats = buildBeats([900, 910, 420, 905, 895]);
  const csv = formatPulseCsv(beats, { source: 'Polar H10', timestampIso: '2026-12-01T22:00:00.000Z' });
  const rows = csv.split('\n');
  assert.equal(rows.length, 7); // comment + header + 5 beats
  // Beat 3 (index 2 -> row 4) is ectopic; both beat 3 and beat 4 must have blank delta_nn_ms
  assert.equal(rows[4].split(',')[4], '1');
  assert.equal(rows[4].split(',')[5], '');
  assert.equal(rows[5].split(',')[5], '');
  // Beat 5 (index 4 -> row 6) follows clean beat 4 (905 -> 895 = -10.0 ms)
  assert.equal(rows[6].split(',')[5], '-10.0');
});
