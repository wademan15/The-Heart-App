import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';
import { breathPace, rateAt, recentBeats } from '../components/alien/liveHeartTrace.ts';
import { breathPhase, BreathTracker } from '../services/breathRate.ts';
import { EcgProcessor } from '../services/ecgDsp.ts';
import { clearPpgBus, pushRPeak, readRecentRPeaks } from '../services/ppgBus.ts';
import { BioSimEngine } from '../services/simulationEngine.ts';
import { loadH10Recording } from './helpers/h10Replay.ts';

const NOW = 1_700_000_000_000;
const seededRandom = (seed: number) => {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
};
const wrap = (rad: number) => Math.atan2(Math.sin(rad), Math.cos(rad));
const deg = (rad: number) => (rad * 180) / Math.PI;
const spreadDeg = (errors: number[]) => {
  const mean = Math.atan2(errors.reduce((s, e) => s + Math.sin(e), 0), errors.reduce((s, e) => s + Math.cos(e), 0));
  return { mean: deg(mean), sd: deg(Math.sqrt(errors.reduce((s, e) => s + wrap(e - mean) ** 2, 0) / errors.length)) };
};

/** Beats of a heart that swings between 55 and 75 with each ten second breath. */
function breathingHeart(count: number): number[] {
  const peaks = [NOW - count * 950];
  while (peaks.length < count) {
    const t = peaks[peaks.length - 1];
    peaks.push(t + 60_000 / (65 + 10 * Math.sin((2 * Math.PI * t) / 10_000)));
  }
  return peaks;
}

describe('the ribbon in Alien', () => {
  test('swings as far as the heart does, which a ten second average does not', () => {
    const peaks = breathingHeart(60);
    const beats = recentBeats(peaks, [], peaks[peaks.length - 1] + 800);
    const rates = beats.slice(3).map(b => rateAt(beats, b.t) as number);
    assert.ok(Math.max(...rates) > 72 && Math.min(...rates) < 58, `${Math.min(...rates)} to ${Math.max(...rates)}`);
    const last = 60_000 / (peaks[59] - peaks[58]);
    assert.ok(Math.abs((rateAt(beats, Infinity) as number) - last) < 6, 'and its tip is the newest beats');
  });

  test('one skipped or early beat leaves no spike', () => {
    const rr = [900, 900, 900, 520, 1280, 900, 900];
    const beats = recentBeats([], rr, NOW);
    for (const b of beats) assert.ok(Math.abs((rateAt(beats, b.t) as number) - 60_000 / 900) < 0.5);
  });

  test('uses the ECG while it runs and the strap\'s own intervals when it does not', () => {
    clearPpgBus();
    for (let i = 0; i < 70; i++) pushRPeak(NOW - (69 - i) * 800);
    const peaks = readRecentRPeaks();
    assert.equal(peaks.length, 64, 'the newest beats are kept');
    assert.equal(peaks[63], NOW);
    assert.equal(rateAt(recentBeats(peaks, [1000, 1000, 1000], NOW + 500), Infinity), 75);
    assert.equal(rateAt(recentBeats(peaks, [1000, 1000, 1000], NOW + 9000), Infinity), 60, 'an ECG that stopped is left alone');
    assert.equal(rateAt(recentBeats([], [], NOW), Infinity), null);
    clearPpgBus();
  });

  test('the star hurries or lingers to meet the breath, and never turns back', () => {
    assert.equal(breathPace(1, 1), 1);
    for (let gap = -3.1; gap <= 3.1; gap += 0.1) {
      const pace = breathPace(2, 2 + gap);
      assert.ok(pace >= 0.4 && pace <= 1.8);
      assert.equal(Math.sign(+(pace - 1).toFixed(6)), Math.sign(+gap.toFixed(6)));
    }
    let drawn = 0;
    const rate = (2 * Math.PI) / 10;
    for (let t = 0; t < 15; t += 1 / 60) drawn += (rate / 60) * breathPace(drawn, rate * t + 2.8);
    assert.ok(Math.abs(wrap(drawn - (rate * 15 + 2.8))) < 0.1, 'half a breath out is made up within a breath and a half');
  });
});

describe('where the breath is', () => {
  // The demo's noise is random and moves the average by up to 25 degrees between runs, so the runs are fixed
  test('the demo heart: found at every beat, within a second of the breath that moved it', t => {
    for (const [preset, hz] of [['RESONANCE_FLOW', 0.1], ['VAGAL_RECOVERY', 0.14]] as const) {
      const errors: number[] = [];
      let asked = 0;
      for (const seed of [1, 2, 3]) {
        const random = t.mock.method(Math, 'random', seededRandom(seed));
        const heart = new BioSimEngine(200, preset);
        heart.warmUp(60);
        const breath = () => (heart as unknown as { breathPhase: number }).breathPhase;
        const ecg = new EcgProcessor(130);
        const ring: { i: number; v: number }[] = [];
        const truth: number[] = [];
        let sent = 0;
        let seen = 0;
        for (let i = 0; i < 200 * 120; i++) {
          const at = NOW + i * 5;
          const s = heart.nextSample(1 / 200);
          // Lungs rise and fall as the sine of the demo's breath: empty a quarter turn before zero
          truth.push(breath() + Math.PI / 2);
          if (i * 5 >= sent * (1000 / 130)) {
            ring.push({ i: at, v: s.voltage });
            sent++;
          }
          if (i % 100 !== 99) continue;
          if (ring.length > 1300) ring.splice(0, 300);
          ecg.ingest(ring);
          const newest = ecg.peaks[ecg.peaks.length - 1]?.t ?? 0;
          if (i < 200 * 60 || newest === seen) continue;
          seen = newest;
          asked++;
          const p = ecg.getBreathPhase(hz * 60);
          if (p) errors.push(wrap(p.rad - truth[Math.round((p.atMs - NOW) / 5)]));
        }
        random.mock.restore();
      }
      assert.ok(errors.length > 0.9 * asked, `${preset}: ${errors.length} of ${asked}`);
      const { mean, sd } = spreadDeg(errors);
      // The level the demo's beats sit on follows its breath with a time constant of one second
      const lag = deg(Math.atan(2 * Math.PI * hz));
      assert.ok(Math.abs(mean + lag) < 25 && sd < 30, `${preset}: off by ${mean.toFixed(0)} deg, spread ${sd.toFixed(0)}`);
    }
  });

  test('real recordings: each reading lands where the last one said it would', () => {
    for (const name of ['rest', 'sleep-dropout']) {
      const rec = loadH10Recording(name);
      const ecg = new EcgProcessor(130);
      const tracker = new BreathTracker();
      const ring: { i: number; v: number }[] = [];
      const surprises: number[] = [];
      let last: { rad: number; atMs: number } | null = null;
      let seen = 0;
      for (let i = 0; i < rec.uV.length; i++) {
        ring.push({ i: Number(rec.tNs[i]) / 1e6, v: rec.uV[i] / 1000 });
        if (i % 73 !== 72) continue;
        if (ring.length > 1300) ring.splice(0, 300);
        ecg.ingest(ring);
        const newest = ecg.peaks[ecg.peaks.length - 1]?.t ?? 0;
        if (ecg.peaks.length < 6 || newest === seen) continue;
        seen = newest;
        const bpm = tracker.update(newest, ecg.analyze().edr?.reading ?? null);
        const p = bpm ? ecg.getBreathPhase(bpm) : null;
        if (p && last && bpm && p.atMs - last.atMs < 4000) {
          surprises.push(wrap(p.rad - last.rad - ((2 * Math.PI * bpm) / 60) * ((p.atMs - last.atMs) / 1000)));
        }
        last = p;
      }
      assert.ok(surprises.length > 40, `${name}: ${surprises.length} readings`);
      const { mean, sd } = spreadDeg(surprises);
      assert.ok(Math.abs(mean) < 10 && sd < 45, `${name}: ${mean.toFixed(0)} deg, spread ${sd.toFixed(0)}`);
    }
  });

  test('a heart that does not swing with the breath gives no answer', () => {
    const beats = Array.from({ length: 40 }, (_, i) => ({
      t: NOW + i * 1000,
      height: Math.sin(i * 0.9),
      area: Math.sin(i * 0.9),
      level: 0.1 * i,
      steepness: 1
    }));
    assert.equal(breathPhase(beats, 0.2), null);
    assert.equal(breathPhase(beats.slice(0, 5), 0.2), null);
  });
});
