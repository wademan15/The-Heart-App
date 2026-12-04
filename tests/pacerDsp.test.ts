import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeLehrerSpectrum,
  buildCaduceusSteps,
  buildLehrerTachogram,
  calcTailOscAmplitudeBpm,
  calcTailRmssdMs,
  canPersistHardwareRetention,
  canPersistRealHardwarePacer,
  computeEffectiveAudioFade,
  computeExternalRateConfig,
  computeLungEnvelope,
  computePacerBioStats,
  detectRrShift,
  evaluateAutoPaceStep,
  extractCleanRrWindow,
  PHI
} from '../services/pacerDsp.ts';

function synthRsaRr(
  durationSec: number,
  freqHz = 0.1,
  meanHr = 66,
  swingBpm = 12
): number[] {
  const out: number[] = [];
  let t = 0;
  while (t < durationSec) {
    const hr = meanHr + (swingBpm / 2) * Math.sin(2 * Math.PI * freqHz * t);
    const rrMs = 60000 / hr;
    out.push(rrMs);
    t += rrMs / 1000;
  }
  return out;
}

test('extractCleanRrWindow gates out-of-range intervals, flags isolated ectopics, and computes artifact rate', () => {
  const rr = [
    120, // out of range
    2600, // out of range
    Number.NaN,
    ...Array.from({ length: 10 }, () => 900),
    420, // isolated ectopic PVC
    ...Array.from({ length: 10 }, () => 900)
  ];

  const win = extractCleanRrWindow(rr, 30, 12, 90);
  assert.equal(win.validCount, 21);
  assert.equal(win.ectopicCount, 1);
  assert.equal(win.cleanRr.length, 20);
  assert.ok(Math.abs(win.artifactRate - 1 / 21) < 1e-6);
});

test('calcTailRmssdMs rejects isolated ectopics without bridging across the excluded gap', () => {
  // Clean alternating +/-30 ms intervals => successive diff is always 60 ms => RMSSD = 60 ms
  const cleanAlt = Array.from({ length: 24 }, (_, i) => (i % 2 === 0 ? 870 : 930));
  const cleanRmssd = calcTailRmssdMs(cleanAlt);
  assert.ok(Math.abs(cleanRmssd - 60) < 1e-6, `Expected 60 ms, got ${cleanRmssd}`);

  // Inject a single 380 ms ectopic spike in the middle; RMSSD must remain 60 ms (not spike to >150 ms)
  const withPvc = [...cleanAlt.slice(0, 12), 380, ...cleanAlt.slice(12)];
  const pvcRmssd = calcTailRmssdMs(withPvc);
  assert.ok(Math.abs(pvcRmssd - 60) < 1e-6, `Expected 60 ms after ectopic gate, got ${pvcRmssd}`);

  // Warmup: fewer than 10 beats must return 0
  assert.equal(calcTailRmssdMs([900, 950, 880, 920, 890]), 0);
});

test('calcTailOscAmplitudeBpm recovers true RSA HR swing and enforces warmup thresholds', () => {
  // Short warmup buffer (<8 s) returns 0
  assert.equal(calcTailOscAmplitudeBpm([850, 900, 950, 900, 850]), 0);
  assert.equal(calcTailOscAmplitudeBpm(Array.from({ length: 9 }, () => 500)), 0); // 4.5 s < 8 s

  // 25 s of 0.10 Hz 12 bpm swing
  const rsa = synthRsaRr(25, 0.10, 66, 12);
  const amp = calcTailOscAmplitudeBpm(rsa, 10);
  assert.ok(amp > 9.5 && amp < 13.0, `Expected ~11-12 bpm swing, got ${amp.toFixed(2)}`);

  // Single ectopic spike must NOT corrupt Osc+ amplitude
  const noisy = [...rsa.slice(0, 12), 360, ...rsa.slice(12)];
  const ampNoisy = calcTailOscAmplitudeBpm(noisy, 10);
  assert.ok(Math.abs(ampNoisy - amp) < 1.0, `Ectopic corrupted Osc+ amp: ${ampNoisy} vs ${amp}`);
});

test('computePacerBioStats reports warmup flags, artifact rate, and mean HR cleanly', () => {
  const empty = computePacerBioStats([], 10);
  assert.equal(empty.validBeatCount, 0);
  assert.equal(empty.isOscWarmupReady, false);
  assert.equal(empty.isRmssdWarmupReady, false);
  assert.equal(empty.liveOscAmpBpm, 0);
  assert.equal(empty.tailRmssdMs, 0);

  const rsa = synthRsaRr(22, 0.1, 60, 10);
  const stats = computePacerBioStats(rsa, 10);
  assert.equal(stats.isOscWarmupReady, true);
  assert.equal(stats.isRmssdWarmupReady, true);
  assert.ok(stats.meanHrBpm > 58 && stats.meanHrBpm < 62);
  assert.equal(stats.localArtifactRate, 0);
});

test('buildLehrerTachogram produces uniform 4 Hz ectopic-gated grid and resets on short buffers', () => {
  const empty = buildLehrerTachogram([900, 910], 30, 4);
  assert.equal(empty.hrGrid.length, 0);

  const rsa = synthRsaRr(32, 0.1, 66, 12);
  // Inject a wild 350 ms ectopic beat (171 bpm) -> must be excluded from min/max bounds
  const withSpike = [...rsa.slice(0, 15), 350, ...rsa.slice(15)];
  const tach = buildLehrerTachogram(withSpike, 30, 4);
  assert.ok(tach.hrGrid.length >= 100, `Expected >=100 4 Hz samples, got ${tach.hrGrid.length}`);
  assert.ok(tach.maxHr < 78, `Ectopic leaked into tachogram maxHr: ${tach.maxHr}`);
  assert.ok(tach.minHr > 54, `Unexpected minHr: ${tach.minHr}`);
});

test('analyzeLehrerSpectrum sorts frequency band, finds true peak, and flags RF zone', () => {
  const empty = analyzeLehrerSpectrum([]);
  assert.equal(empty.freqs.length, 0);
  assert.equal(empty.peakHz, 0);
  assert.equal(empty.inRfZone, false);

  // Unsorted input with out-of-band points and NaN
  const raw = [
    { f: 0.25, p: 120 },
    { f: 0.001, p: 9999 }, // below fMin
    { f: 0.10, p: 840 }, // peak inside RF zone
    { f: 0.55, p: 9999 }, // above fMax
    { f: 0.04, p: 100 },
    { f: Number.NaN, p: 500 }
  ];
  const spec = analyzeLehrerSpectrum(raw);
  assert.equal(spec.freqs.length, 3);
  assert.ok(spec.freqs[0] < spec.freqs[1] && spec.freqs[1] < spec.freqs[2]);
  assert.ok(Math.abs(spec.peakHz - 0.10) < 1e-6);
  assert.ok(Math.abs(spec.peakBpm - 6.0) < 1e-6);
  assert.equal(spec.inRfZone, true);
});

test('computeLungEnvelope traces 42/58 cosine breath curve and early-expiration baroreflex gate', () => {
  const cfg = { inhale: 4.2, holdIn: 0, exhale: 5.8, holdOut: 0 };
  const start = computeLungEnvelope(0, cfg);
  assert.ok(Math.abs(start.lung) < 1e-6);
  assert.equal(start.isEarlyExhaleGate, false);

  const peak = computeLungEnvelope(0.42, cfg);
  assert.ok(Math.abs(peak.lung - 1) < 1e-6);

  const earlyExhaleStart = computeLungEnvelope(0.425, cfg);
  assert.equal(earlyExhaleStart.isEarlyExhaleGate, true);

  const earlyExhale = computeLungEnvelope(0.42 + 0.58 * 0.2, cfg);
  assert.equal(earlyExhale.isEarlyExhaleGate, true);

  const lateExhale = computeLungEnvelope(0.42 + 0.58 * 0.7, cfg);
  assert.equal(lateExhale.isEarlyExhaleGate, false);
});

test('buildCaduceusSteps generates symmetric Hourglass Phi cascade around Still Point', () => {
  const steps = buildCaduceusSteps(13, 'HOURGLASS', '1:1', 5);
  const stillIdx = steps.findIndex(s => s.kind === 'STILL');
  assert.ok(stillIdx > 0);
  assert.equal(steps[stillIdx].stillSec, 5);
  // Symmetric DOWN and UP legs around STILL
  assert.equal(stillIdx, steps.length - 1 - stillIdx);
  assert.ok(Math.abs(steps[0].inhaleSec / steps[1].inhaleSec - PHI) < 0.08);

  // PHI I:E mode scales inhale by 1/PHI relative to exhale
  const phiSteps = buildCaduceusSteps(8, 'DOWN', 'PHI', 3);
  assert.ok(phiSteps[0].exhaleSec > phiSteps[0].inhaleSec);
});

test('computeExternalRateConfig matches Mayer Wave 42/58 bridge cadence clamping', () => {
  const rf6 = computeExternalRateConfig(6.0, 0.42);
  assert.equal(rf6.inhale, 4.2);
  assert.equal(rf6.exhale, 5.8);
  assert.equal(rf6.holdIn, 0);
  assert.equal(rf6.holdOut, 0);

  // Extreme rates clamp safely to [3.5, 12] BPM and >= 1.5s phases
  const slow = computeExternalRateConfig(1.0, 0.42);
  assert.ok(slow.inhale + slow.exhale <= 17.3 && slow.inhale + slow.exhale >= 17.0);
  const fast = computeExternalRateConfig(25.0, 0.42);
  assert.ok(fast.inhale >= 1.5 && fast.exhale >= 1.5);
});

test('evaluateAutoPaceStep pauses cleanly when SQI is noisy and nudges within sweet spot when clean', () => {
  const cfg = { inhale: 5.0, holdIn: 0, exhale: 5.0, holdOut: 0 };

  // Noisy epoch must pause and preserve prevMeanCoh
  const noisy = evaluateAutoPaceStep({
    meanCoh: 42,
    prevMeanCoh: 78,
    nudgeDir: 1,
    config: cfg,
    signalNoisy: true
  });
  assert.equal(noisy.nextConfig, null);
  assert.equal(noisy.nextPrevMeanCoh, 78);
  assert.match(noisy.note, /Paused/i);

  // Clean climbing coherence nudges in current direction
  const climb = evaluateAutoPaceStep({
    meanCoh: 68,
    prevMeanCoh: 62,
    nudgeDir: 1,
    config: cfg,
    signalNoisy: false
  });
  assert.notEqual(climb.nextConfig, null);
  assert.equal(climb.nextConfig?.inhale, 5.25);
  assert.equal(climb.nextConfig?.exhale, 5.25);
  assert.equal(climb.nextNudgeDir, 1);

  // Coherence drop reverses direction
  const drop = evaluateAutoPaceStep({
    meanCoh: 58,
    prevMeanCoh: 64,
    nudgeDir: 1,
    config: cfg,
    signalNoisy: false
  });
  assert.equal(drop.nextNudgeDir, -1);
  assert.equal(drop.nextConfig?.inhale, 4.75);
});

test('detectRrShift tracks appends, rolling-cap streams, and empty-buffer resets', () => {
  const a = [820, 845, 860, 830];
  assert.deepEqual(detectRrShift(a, a), { shift: 0, reset: false });
  assert.deepEqual(detectRrShift(a, [...a, 875, 890]), { shift: 2, reset: false });
  assert.deepEqual(detectRrShift(a, []), { shift: 0, reset: true });
  assert.deepEqual(detectRrShift([], [820]), { shift: 1, reset: true });

  const capPrev = Array.from({ length: 100 }, (_, i) => 800 + (i % 5) * 10);
  const capNext = [...capPrev.slice(2), 915, 920];
  assert.deepEqual(detectRrShift(capPrev, capNext), { shift: 2, reset: false });
});

test('hardware persistence guards strictly block simulator, disconnected, and noisy sessions', () => {
  assert.equal(
    canPersistRealHardwarePacer({
      isConnected: true,
      isSimulating: false,
      signalNoisy: false,
      isSignalFresh: true
    }),
    true
  );
  assert.equal(canPersistRealHardwarePacer({ isConnected: false, isSimulating: false }), false);
  assert.equal(canPersistRealHardwarePacer({ isConnected: undefined, isSimulating: false }), false);
  assert.equal(canPersistRealHardwarePacer({ isConnected: true, isSimulating: true }), false);
  assert.equal(canPersistRealHardwarePacer({ isConnected: true, isSimulating: false, signalNoisy: true }), false);
  assert.equal(canPersistRealHardwarePacer({ isConnected: true, isSimulating: false, isSignalFresh: false }), false);

  assert.equal(canPersistHardwareRetention({ isConnected: true, isSimulating: false }), true);
  assert.equal(canPersistHardwareRetention({ isConnected: false, isSimulating: false }), false);
  assert.equal(canPersistHardwareRetention({ isConnected: true, isSimulating: true }), false);
});

test('computeEffectiveAudioFade enforces master mute, sensory masterVolume, and 8s fade-out', () => {
  assert.equal(computeEffectiveAudioFade(null, 0.8, true), 0);
  assert.ok(Math.abs(computeEffectiveAudioFade(null, 0.65, false) - 0.65) < 1e-6);
  assert.ok(Math.abs(computeEffectiveAudioFade(4, 0.8, false) - 0.4) < 1e-6);
  assert.ok(computeEffectiveAudioFade(0, 0.8, false) < 0.02);
});
