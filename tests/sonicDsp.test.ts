import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_SONIC_RECORDS,
  ENVELOPE_FREQS,
  ENVELOPE_POINTS,
  LOCK_CENTS,
  SONIC_TRACE_GAP_MS,
  SONIC_TRACE_WINDOW_MS,
  SONIC_ZERO_VOICE,
  assessAcousticFrameQuality,
  blendNormalizedEnvelopeDb,
  buildHumCsvExport,
  buildLogFreqAxis,
  buildVoiceEmission,
  computeRecentSteadiness,
  computeVagalBandEnergyRatio,
  evaluateSonicSqi,
  extractVoicedTraceSegments,
  hzAtPlotX,
  mergeSonicRecords,
  plotXOfHz,
  resampleLogSpectrumDb,
  sampleCurveAtHz,
  sanitizeSonicRecords,
  summarizeHumSession,
  type PitchTraceSample
} from '../services/sonicDsp.ts';
import {
  HumTracker,
  centsBetween,
  detectPitchYin,
  measurePerturbation,
  type HumRecord
} from '../services/voicePitch.ts';

function synthTone(freqHz: number, sampleRate: number, length: number, amp = 0.35): Float32Array {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    // Fundamental + mild 2nd harmonic resembling a nasal hum
    buf[i] = amp * (0.8 * Math.sin(2 * Math.PI * freqHz * t) + 0.2 * Math.sin(4 * Math.PI * freqHz * t));
  }
  return buf;
}

test('assessAcousticFrameQuality detects silence, clean tone, clipping, and ignores non-finite samples', () => {
  const silent = new Float32Array(1024);
  const qSilent = assessAcousticFrameQuality(silent);
  assert.equal(qSilent.silent, true);
  assert.equal(qSilent.clipping, false);
  assert.equal(qSilent.rmsDbfs, -120);

  const clean = synthTone(136.1, 48000, 4096, 0.3);
  clean[10] = Number.NaN;
  const qClean = assessAcousticFrameQuality(clean);
  assert.equal(qClean.silent, false);
  assert.equal(qClean.clipping, false);
  assert.ok(qClean.rms > 0.15 && qClean.rms < 0.25, `rms=${qClean.rms}`);
  assert.ok(qClean.rmsDbfs > -20 && qClean.rmsDbfs < -10, `rmsDbfs=${qClean.rmsDbfs}`);

  const clipped = synthTone(136.1, 48000, 4096, 1.15);
  for (let i = 0; i < clipped.length; i++) {
    clipped[i] = Math.max(-1, Math.min(1, clipped[i]));
  }
  const qClip = assessAcousticFrameQuality(clipped);
  assert.equal(qClip.clipping, true);
  assert.equal(qClip.silent, false);
});

test('evaluateSonicSqi enforces acoustic states, cardiac SQI gate, provenance, and hardware-only persistence', () => {
  // Warmup blocks hum logging
  const warmup = evaluateSonicSqi({
    micActive: true,
    micWarmingUp: true,
    gated: false,
    clipping: false,
    voiced: false,
    clarity: 0,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(warmup.acousticState, 'WARMING_UP');
  assert.equal(warmup.canLogHum, false);

  // Simulator NEVER persists hardware records and NEVER labels cardiac provenance as MEASURED
  const sim = evaluateSonicSqi({
    micActive: true,
    micWarmingUp: false,
    gated: false,
    clipping: false,
    voiced: true,
    clarity: 0.92,
    isConnected: true,
    isSimulating: true
  });
  assert.equal(sim.acousticState, 'GOOD');
  assert.equal(sim.canLogHum, true);
  assert.equal(sim.canPersistHardware, false);
  assert.equal(sim.cardiacProvenance, 'MODEL');

  // Disconnected hardware NEVER persists records
  const disconnected = evaluateSonicSqi({
    micActive: true,
    micWarmingUp: false,
    gated: false,
    clipping: false,
    voiced: true,
    clarity: 0.9,
    isConnected: false,
    isSimulating: false
  });
  assert.equal(disconnected.canPersistHardware, false);
  assert.equal(disconnected.cardiacProvenance, 'MODEL');

  // Cardiac artifact > 20% or epochRejected blocks persistence & sets cardiacSqiBlocked
  const noisyCardiac = evaluateSonicSqi({
    micActive: true,
    micWarmingUp: false,
    gated: false,
    clipping: false,
    voiced: true,
    clarity: 0.92,
    isConnected: true,
    isSimulating: false,
    artifactRate: 0.25
  });
  assert.equal(noisyCardiac.cardiacSqiBlocked, true);
  assert.equal(noisyCardiac.canPersistHardware, false);

  // Clipping blocks both hum logging and hardware persistence
  const clipped = evaluateSonicSqi({
    micActive: true,
    micWarmingUp: false,
    gated: false,
    clipping: true,
    voiced: true,
    clarity: 0.95,
    isConnected: true,
    isSimulating: false
  });
  assert.equal(clipped.acousticState, 'CLIPPING');
  assert.equal(clipped.canLogHum, false);
  assert.equal(clipped.canPersistHardware, false);

  // Clean real hardware enables persistence and MEASURED cardiac provenance
  const realHardware = evaluateSonicSqi({
    micActive: true,
    micWarmingUp: false,
    gated: false,
    clipping: false,
    voiced: true,
    clarity: 0.91,
    isConnected: true,
    isSimulating: false,
    epochRejected: false,
    artifactRate: 0.04
  });
  assert.equal(realHardware.acousticState, 'GOOD');
  assert.equal(realHardware.cardiacSqiBlocked, false);
  assert.equal(realHardware.canLogHum, true);
  assert.equal(realHardware.canPersistHardware, true);
  assert.equal(realHardware.cardiacProvenance, 'MEASURED');
});

test('resampleLogSpectrumDb interpolates cleanly and clamps non-finite bins', () => {
  const fftSize = 16384;
  const sr = 48000;
  const binHz = sr / fftSize;
  const freqBuf = new Float32Array(fftSize / 2).fill(-100);
  // Put a strong peak around 136 Hz
  const peakBin = Math.round(136 / binHz);
  freqBuf[peakBin] = -24;
  freqBuf[peakBin + 1] = -24;
  freqBuf[peakBin - 1] = -24;
  freqBuf[0] = Number.NEGATIVE_INFINITY;

  const out = new Float32Array(ENVELOPE_POINTS).fill(-120);
  resampleLogSpectrumDb(freqBuf, binHz, ENVELOPE_FREQS, out, 1.0);

  for (let i = 0; i < ENVELOPE_POINTS; i++) {
    assert.ok(Number.isFinite(out[i]), `non-finite spectrum at ${i}`);
  }
  const valAt136 = sampleCurveAtHz(out, 136, ENVELOPE_FREQS);
  const valAt1000 = sampleCurveAtHz(out, 1000, ENVELOPE_FREQS);
  assert.ok(valAt136 > -35, `expected strong peak near 136 Hz, got ${valAt136}`);
  assert.ok(Math.abs(valAt1000 - -100) < 1, `expected floor near 1000 Hz, got ${valAt1000}`);
});

test('blendNormalizedEnvelopeDb peak-normalizes to 0 dB and smoothly blends primed envelopes', () => {
  const raw = new Float32Array(ENVELOPE_POINTS).fill(-25);
  raw[20] = 12; // Peak
  const env = new Float32Array(ENVELOPE_POINTS).fill(-60);

  const ok = blendNormalizedEnvelopeDb(raw, env, false, 0.2);
  assert.equal(ok, true);
  assert.ok(Math.abs(env[20] - 0) < 1e-5, `peak should normalize to 0 dB, got ${env[20]}`);
  assert.ok(Math.abs(env[0] - -37) < 1e-5, `trough should normalize to -37 dB, got ${env[0]}`);

  const nextRaw = new Float32Array(ENVELOPE_POINTS).fill(-10);
  nextRaw[20] = -10;
  nextRaw[40] = 0; // New peak -> bin 20 becomes -10 dB
  blendNormalizedEnvelopeDb(nextRaw, env, true, 0.25);
  // 0 + 0.25 * (-10 - 0) = -2.5
  assert.ok(Math.abs(env[20] - -2.5) < 1e-4, `expected -2.5 dB after 0.25 blend, got ${env[20]}`);
});

test('computeRecentSteadiness enforces warmup sample count and scores steady vs drifting traces', () => {
  const now = 10000;
  const shortTrace: PitchTraceSample[] = Array.from({ length: 8 }, (_, i) => ({
    t: now - (8 - i) * 50,
    c: 2
  }));
  assert.equal(computeRecentSteadiness(shortTrace, now, 0.4), null);

  const steadyTrace: PitchTraceSample[] = Array.from({ length: 24 }, (_, i) => ({
    t: now - (24 - i) * 50,
    c: (i % 2 === 0 ? 1 : -1) * 1.5
  }));
  const steadyScore = computeRecentSteadiness(steadyTrace, now, 0.3);
  assert.notEqual(steadyScore, null);
  assert.ok((steadyScore as number) > 90, `steadyScore=${steadyScore}`);

  const wobblyTrace: PitchTraceSample[] = Array.from({ length: 24 }, (_, i) => ({
    t: now - (24 - i) * 50,
    c: Math.sin(i * 0.7) * 45
  }));
  const wobblyScore = computeRecentSteadiness(wobblyTrace, now, 2.5);
  assert.notEqual(wobblyScore, null);
  assert.ok((wobblyScore as number) < 40, `wobblyScore=${wobblyScore}`);
});

test('computeVagalBandEnergyRatio distinguishes 100-150 Hz vagal hum concentration from high-band energy', () => {
  const silent = new Float32Array(ENVELOPE_POINTS).fill(-120);
  assert.equal(computeVagalBandEnergyRatio(silent), 0);

  const humSpec = new Float32Array(ENVELOPE_POINTS).fill(-90);
  for (let i = 0; i < ENVELOPE_POINTS; i++) {
    if (ENVELOPE_FREQS[i] >= 115 && ENVELOPE_FREQS[i] <= 140) humSpec[i] = -30;
  }
  const humRatio = computeVagalBandEnergyRatio(humSpec);
  assert.ok(humRatio > 95, `expected >95% vagal band ratio, got ${humRatio}`);

  const highSpec = new Float32Array(ENVELOPE_POINTS).fill(-90);
  for (let i = 0; i < ENVELOPE_POINTS; i++) {
    if (ENVELOPE_FREQS[i] >= 750 && ENVELOPE_FREQS[i] <= 900) highSpec[i] = -30;
  }
  const highRatio = computeVagalBandEnergyRatio(highSpec);
  assert.ok(highRatio < 2, `expected <2% vagal band ratio, got ${highRatio}`);
});

test('log-frequency axis coordinate mapping is monotonic and invertible', () => {
  const padL = 8;
  const plotW = 420;
  const xs = buildLogFreqAxis(ENVELOPE_FREQS, padL, plotW);
  assert.equal(xs.length, ENVELOPE_POINTS);
  for (let i = 1; i < xs.length; i++) {
    assert.ok(xs[i] > xs[i - 1], `axis not strictly monotonic at ${i}`);
  }
  for (const hz of [60, 108, 136.1, 440, 1200, 4000]) {
    const x = plotXOfHz(hz, padL, plotW);
    const back = hzAtPlotX(x, padL, plotW);
    assert.ok(Math.abs(back - hz) / hz < 1e-6, `round-trip mismatch for ${hz} -> ${back}`);
  }
});

test('extractVoicedTraceSegments splits cleanly across unvoiced NaNs and time gaps', () => {
  const now = 30000;
  const padL = 38;
  const plotW = 400;
  const yOf = (c: number) => 60 - c * 0.3;

  const trace: PitchTraceSample[] = [
    // Expired sample (> 20 s ago)
    { t: now - SONIC_TRACE_WINDOW_MS - 500, c: 5 },
    // Segment 1 (in lock)
    { t: now - 5000, c: 4 },
    { t: now - 4950, c: -3 },
    { t: now - 4900, c: 2 },
    // Unvoiced gap
    { t: now - 4850, c: Number.NaN },
    // Segment 2 (out of lock)
    { t: now - 3000, c: 60 },
    { t: now - 2950, c: 65 },
    // Hidden/frozen time gap (> SONIC_TRACE_GAP_MS)
    { t: now - 2950 + SONIC_TRACE_GAP_MS + 400, c: 10 },
    { t: now - 2950 + SONIC_TRACE_GAP_MS + 450, c: 8 }
  ];

  const segs = extractVoicedTraceSegments(trace, now, SONIC_TRACE_WINDOW_MS, padL, plotW, yOf);
  assert.equal(segs.length, 3);
  assert.equal(segs[0].length, 3);
  assert.equal(segs[0].inLockFraction, 1);
  assert.equal(segs[1].length, 2);
  assert.equal(segs[1].inLockFraction, 0);
  assert.equal(segs[2].length, 2);
  assert.equal(segs[2].inLockFraction, 1);
  // Strictly ascending X coordinates within every segment (required by traceMonotoneSpline)
  for (const seg of segs) {
    for (let i = 1; i < seg.length; i++) {
      assert.ok(seg.xs[i] > seg.xs[i - 1], 'segment X coordinates must be strictly ascending');
    }
  }
});

test('buildVoiceEmission suppresses unready perturbation fields and gates duplicate emissions', () => {
  const first = buildVoiceEmission(SONIC_ZERO_VOICE, {
    f0: 136.1,
    clarity: 0.92,
    jitter: 0.45,
    shimmer: 2.1,
    hnr: 22.3,
    pertReady: false
  });
  assert.equal(first.changed, true);
  assert.equal(first.next.f0Hz, 136.1);
  assert.equal(first.next.formantTuning, 92);
  assert.equal(first.next.jitter, 0);
  assert.equal(first.next.shimmer, 0);
  assert.equal(first.next.hnr, 0);

  const unchanged = buildVoiceEmission(first.next, {
    f0: 136.5,
    clarity: 0.93,
    jitter: 0,
    shimmer: 0,
    hnr: 0,
    pertReady: false
  });
  assert.equal(unchanged.changed, false);

  const silent = buildVoiceEmission(first.next, {
    f0: 0,
    clarity: 0,
    jitter: 0,
    shimmer: 0,
    hnr: 0,
    pertReady: false
  });
  assert.equal(silent.changed, true);
  assert.deepEqual(silent.next, SONIC_ZERO_VOICE);
});

test('mergeSonicRecords strictly enforces real-hardware persistence gate and updates PRs when allowed', () => {
  const hum: HumRecord = {
    id: 1,
    endedAt: 10000,
    durationSec: 6.4,
    meanF0: 136.2,
    centsSd: 4.5,
    meanCentsVsTarget: 1.3,
    lockFraction: 0.94,
    hnr: 21.4,
    jitter: 0.32,
    shimmer: 1.9,
    steadiness: 88.2
  };

  // Blocked while simulating / disconnected / noisy SQI
  const blocked = mergeSonicRecords(EMPTY_SONIC_RECORDS, hum, 5.5, false);
  assert.equal(blocked.updated, false);
  assert.deepEqual(blocked.next, EMPTY_SONIC_RECORDS);

  // Permitted on verified hardware
  const saved = mergeSonicRecords(EMPTY_SONIC_RECORDS, hum, 5.5, true);
  assert.equal(saved.updated, true);
  assert.equal(saved.next.totalHums, 1);
  assert.equal(saved.next.bestSteadiness, 88.2);
  assert.equal(saved.next.longestHumSec, 6.4);
  assert.equal(saved.next.longestLockSec, 5.5);
  assert.equal(saved.next.bestHnrDb, 21.4);

  // Sanitize corrupt localStorage payload cleanly
  const sanitized = sanitizeSonicRecords({
    bestSteadiness: 999,
    longestHumSec: -12,
    longestLockSec: Number.NaN,
    bestHnrDb: 18.5,
    totalHums: 4.7
  });
  assert.equal(sanitized.bestSteadiness, 100);
  assert.equal(sanitized.longestHumSec, 0);
  assert.equal(sanitized.longestLockSec, 0);
  assert.equal(sanitized.bestHnrDb, 18.5);
  assert.equal(sanitized.totalHums, 5);
});

test('summarizeHumSession and buildHumCsvExport produce clean chronological CSV with provenance', () => {
  const hums: HumRecord[] = [
    {
      id: 2,
      endedAt: 20000,
      durationSec: 7.5,
      meanF0: 136.0,
      centsSd: 3.0,
      meanCentsVsTarget: -1.2,
      lockFraction: 0.98,
      hnr: 24.0,
      jitter: 0.25,
      shimmer: 1.5,
      steadiness: 92.0
    },
    {
      id: 1,
      endedAt: 10000,
      durationSec: 4.5,
      meanF0: 137.0,
      centsSd: 8.0,
      meanCentsVsTarget: 11.4,
      lockFraction: 0.8,
      hnr: 18.0,
      jitter: 0.55,
      shimmer: 2.8,
      steadiness: 76.0
    }
  ];

  const stats = summarizeHumSession(hums);
  assert.equal(stats.count, 2);
  assert.equal(stats.bestSteadiness, 92);
  assert.equal(stats.avgSteadiness, 84);
  assert.equal(stats.longestHumSec, 7.5);
  assert.equal(stats.avgHnrDb, 21);
  assert.ok(Math.abs(stats.avgLockPct - 89) < 1e-6);

  const csv = buildHumCsvExport(hums, {
    targetHz: 136.1,
    hardwareConnected: true,
    simulating: false
  });
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 4);
  assert.ok(lines[0].includes('MIC_AND_HARDWARE_MEASURED'));
  assert.ok(lines[2].startsWith('1,4.50,')); // chronological: id 1 before id 2
  assert.ok(lines[3].startsWith('2,7.50,'));
});

test('end-to-end synthetic 136.1 Hz hum locks cleanly with YIN, perturbation, and HumTracker', () => {
  const sr = 48000;
  const targetHz = 136.1;
  const yinBuf = synthTone(targetHz, sr, 4096, 0.35);
  const pertBuf = synthTone(targetHz, sr, Math.round(sr * 0.22), 0.35);

  const fq = assessAcousticFrameQuality(yinBuf);
  assert.equal(fq.clipping, false);
  assert.equal(fq.silent, false);

  const frame = detectPitchYin(yinBuf, sr);
  assert.equal(frame.voiced, true);
  assert.ok(Math.abs(centsBetween(frame.f0, targetHz)) < 3, `f0=${frame.f0}`);

  const pert = measurePerturbation(pertBuf, sr, frame.f0);
  assert.ok(pert.cycles >= 15, `cycles=${pert.cycles}`);
  assert.ok(pert.jitter < 0.5, `jitter=${pert.jitter}`);
  assert.ok(pert.hnr > 20, `hnr=${pert.hnr}`);

  const tracker = new HumTracker();
  const trace: PitchTraceSample[] = [];
  for (let k = 0; k < 25; k++) {
    const tMs = 1000 + k * 50;
    const res = tracker.push(tMs, frame, pert, targetHz);
    trace.push({ t: tMs, c: centsBetween(res.f0, targetHz) });
  }
  const steadiness = computeRecentSteadiness(trace, 2200, pert.jitter);
  assert.notEqual(steadiness, null);
  assert.ok((steadiness as number) > 92, `steadiness=${steadiness}`);

  const rec = tracker.flush(2300);
  assert.notEqual(rec, null);
  assert.ok((rec as HumRecord).lockFraction >= 0.95);
  assert.ok(Math.abs((rec as HumRecord).meanCentsVsTarget) < LOCK_CENTS);
});

/** Damped pulses through two resonances, each with its own period and strength, plus breath noise. */
function wobblyVoice(sr: number, f0: number, periodSd: number, strengthSd: number, noise: number, seed = 11) {
  const uniform = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const gauss = () => Math.sqrt(-2 * Math.log(uniform() + 1e-12)) * Math.cos(2 * Math.PI * uniform());
  const buf = new Float32Array(Math.round(sr * 0.22));
  const starts: number[] = [];
  for (let t = -4 * (sr / f0); t < buf.length; t += (sr / f0) * (1 + periodSd * gauss())) {
    starts.push(t);
    const strength = 0.2 * (1 + strengthSd * gauss());
    for (let i = Math.max(0, Math.ceil(t)); i < Math.min(buf.length, t + 0.03 * sr); i++) {
      const s = (i - t) / sr;
      const attack = 1 - Math.exp(-s * 6000);
      buf[i] += strength * attack * Math.exp(-s * 280) * (Math.sin(2 * Math.PI * 700 * s) + 0.5 * Math.sin(2 * Math.PI * 1200 * s));
    }
  }
  for (let i = 0; i < buf.length; i++) buf[i] += noise * gauss();
  const heard = starts.filter(t => t >= 0);
  const periods = heard.slice(1).map((t, i) => t - heard[i]);
  const steps = periods.slice(1).map((p, i) => Math.abs(p - periods[i]));
  const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  return { buf, jitter: (100 * avg(steps)) / avg(periods) };
}

test('a steady voice reads steady through breath noise, and a wobble reads its true size', () => {
  const sr = 48000;
  for (const f0 of [110, 205]) {
    const steady = wobblyVoice(sr, f0, 0, 0, 0.004);
    const still = measurePerturbation(steady.buf, sr, detectPitchYin(steady.buf.subarray(0, 4096), sr).f0);
    assert.ok(still.cycles > 18 && still.jitter < 0.12 && still.shimmer < 1.5, JSON.stringify(still));

    let read = 0;
    let real = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const wobbly = wobblyVoice(sr, f0, 0.01, 0.05, 0.004, seed);
      read += measurePerturbation(wobbly.buf, sr, detectPitchYin(wobbly.buf.subarray(0, 4096), sr).f0).jitter;
      real += wobbly.jitter;
    }
    // At a high pitch each pulse still rings into the next one, which evens the cycles out a little
    assert.ok(read / real > (f0 > 150 ? 0.7 : 0.9) && read / real < 1.1, `${read / 6} for ${real / 6}`);
  }
});
