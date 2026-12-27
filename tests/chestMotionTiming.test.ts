import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HemodynamicAnalyzer, KinematicAnalyzer } from '../services/signalProcessing.ts';
import { SeismicAnalyzer, evaluateSeismicState, resolveSeismicProvenance } from '../services/seismicDsp.ts';
import { resetSharedHwTime } from '../services/polarPmd.ts';
import { SparkPepEngine } from '../components/modules/spark/sparkPepEngine.ts';
import { loadH10Recording } from './helpers/h10Replay.ts';

const HOST0 = 1_700_000_000_000;

function randomSource(seed: number) {
  let s = seed >>> 0;
  const uniform = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = () => Math.sqrt(-2 * Math.log(uniform() || 1e-9)) * Math.cos(2 * Math.PI * uniform());
  return { uniform, gauss };
}

const tap = (x: number, hz: number, amp: number) =>
  x < 0 || x > 120 ? 0 : amp * Math.sin((2 * Math.PI * hz * x) / 1000) * Math.exp(-x / 18);

/** 200 Hz chest motion with the H10's 1 mG steps. `pushMg` 0 is a strap nobody is wearing. */
function chestMotion(opts: { seed: number; pushMg: number; noiseMg: number; opensMs?: number; ejectionMs?: number }) {
  const { seed, pushMg, noiseMg, opensMs = 110, ejectionMs = 290 } = opts;
  const { gauss } = randomSource(seed);
  const beats: number[] = [];
  for (let t = 300; t < 30_000; t += 923 * (1 + 0.03 * gauss())) beats.push(t);
  const toG = (mg: number) => Math.round(mg + noiseMg * gauss()) / 1000;
  const samples = [];
  for (let i = 0; i < 6000; i++) {
    const t = i * 5;
    let push = 0;
    for (const r of beats) {
      if (r > t) break;
      if (t - r > 700) continue;
      push += tap(t - r - opensMs, 25, pushMg) + tap(t - r - opensMs - ejectionMs, 35, pushMg / 2);
    }
    samples.push({ t: HOST0 + t, hwT: t, x: toG(0), y: toG(-1000), z: toG(100 + push) });
  }
  return { samples, beats: beats.map(b => HOST0 + b) };
}

type Motion = ReturnType<typeof chestMotion>;

function pepsFromAnalyzer({ samples, beats }: Motion): number[] {
  const kin = new KinematicAnalyzer();
  const peps: number[] = [];
  let next = 0;
  for (const s of samples) {
    while (next < beats.length && beats[next] <= s.t) {
      kin.notifyRPeak(beats[next++]);
      if (kin.valveDelayMs > 0) peps.push(kin.valveDelayMs);
    }
    kin.pushSample(s.t, s.x, s.y, s.z);
  }
  return peps;
}

function valves({ samples, beats }: Motion, mode: 'TEMPLATE' | 'ECG_GATED') {
  resetSharedHwTime();
  const analyzer = new SeismicAnalyzer();
  for (let i = 0; i < samples.length; i += 40) {
    analyzer.ingest(samples.slice(i, i + 40));
    analyzer.updateSpectrogram(1);
  }
  const snap = analyzer.updateEnsemble(mode, mode === 'ECG_GATED' ? beats : null);
  const live = resolveSeismicProvenance({
    hasAccData: true,
    isConnected: true,
    isSimulating: false,
    isAccActive: true,
    lastSampleWallMs: 1,
    nowWallMs: 2
  });
  return { state: evaluateSeismicState(snap, live), aoMarks: analyzer.getAoMarkersInRange(0, Infinity) };
}

test('A strap that feels no heartbeat reports no valve timing, no PEP and no heart rate', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const still = chestMotion({ seed, pushMg: 0, noiseMg: seed % 2 ? 2 : 5 });
    assert.deepEqual(pepsFromAnalyzer(still), [], `seed ${seed}: PEP from noise`);
    for (const mode of ['TEMPLATE', 'ECG_GATED'] as const) {
      const { state, aoMarks } = valves(still, mode);
      assert.equal(state.opState, 'NO_CLEAR_BEAT', `seed ${seed} ${mode}`);
      assert.equal(state.fiducialsValid, false);
      const { markers, pepMs, lvetMs, ivctMs, latestAoMs } = state.snapshot;
      assert.deepEqual({ ...markers, pepMs, lvetMs, ivctMs, latestAoMs }, {
        mc: null, ao: null, ac: null, pepMs: null, lvetMs: null, ivctMs: null, latestAoMs: null
      });
      assert.equal(aoMarks.length, 0, 'no tap marks on the live trace either');
      if (mode === 'TEMPLATE') assert.equal(state.snapshot.bpm, null, 'no heart rate counted from noise');
    }
  }
});

test('Real chest taps are timed to within a sample or two, and a faint closing tap stays blank', () => {
  // The marker is the peak of the push, about 9 ms after the valve starts to open
  const clear = chestMotion({ seed: 3, pushMg: 15, noiseMg: 2 });
  const peps = pepsFromAnalyzer(clear);
  assert.ok(peps.length > 15, `PEP on ${peps.length} beats`);
  assert.ok(Math.max(...peps) - Math.min(...peps) < 4, 'steady from beat to beat');
  assert.ok(Math.abs(peps[peps.length - 1] - 119) < 5, `PEP ${peps[peps.length - 1]}`);
  const { state } = valves(clear, 'ECG_GATED');
  assert.equal(state.fiducialsValid, true);
  assert.ok(Math.abs(state.snapshot.pepMs! - 119) <= 5, `PEP ${state.snapshot.pepMs}`);
  assert.ok(Math.abs(state.snapshot.lvetMs! - 290) <= 8, `LVET ${state.snapshot.lvetMs}`);

  const faint = valves(chestMotion({ seed: 4, pushMg: 6, noiseMg: 3 }), 'ECG_GATED').state.snapshot;
  assert.ok(Math.abs(faint.pepMs! - 119) <= 6, `faint PEP ${faint.pepMs}`);
  assert.equal(faint.lvetMs, null, 'the closing tap is under the noise');
});

test('Spark to Thud times the push only when the averaged beat stands out', () => {
  const run = (pushMg: number, seed: number) => {
    const { samples, beats } = chestMotion({ seed, pushMg, noiseMg: 2 });
    const ecg: { i: number; v: number }[] = [];
    for (let t = 0; t < 30_000; t += 1000 / 130) {
      const abs = HOST0 + t;
      const near = beats.reduce((v, r) => v + 1.2 * Math.exp(-((abs - r) ** 2) / (2 * 11 * 11)), 0);
      ecg.push({ i: abs, v: near });
    }
    const engine = new SparkPepEngine();
    let shown = 0;
    engine.onBeat = r => {
      if (r.pepMs !== null) shown++;
    };
    for (let from = HOST0; from < HOST0 + 30_000; from += 500) {
      const inStep = (t: number) => t >= from && t < from + 500;
      engine.ingest(ecg.filter(s => inStep(s.i)), samples.filter(s => inStep(s.t)));
    }
    return { shown, last: engine.latest };
  };
  for (let seed = 1; seed <= 4; seed++) assert.equal(run(0, seed).shown, 0, `seed ${seed}: PEP from noise`);
  const real = run(15, 5);
  assert.ok(real.shown > 15, `PEP on ${real.shown} beats`);
  assert.ok(Math.abs(real.last!.rAoMs! - 119) <= 6, `R to push ${real.last!.rAoMs}`);
});

test('Spark to Thud finds R, not the S-wave, wherever a real recording starts', () => {
  const reference = JSON.parse(
    readFileSync(new URL('./fixtures/polar-h10/reference-rpeaks.json', import.meta.url), 'utf8')
  );
  for (const name of ['rest', 'run']) {
    const { tNs, uV } = loadH10Recording(name);
    const t = Array.from(tNs, ns => Number((ns - tNs[0]) / 1000n) / 1000);
    const truth: number[] = reference[name];
    for (let start = 0; start < 8; start++) {
      const from = 5000 + start * 137;
      const engine = new SparkPepEngine();
      const found: number[] = [];
      (engine as unknown as { addBeat: (r: number) => void }).addBeat = r => found.push(r);
      const span = t.map((ms, i) => ({ ms, v: uV[i] / 1000 })).filter(s => s.ms >= from && s.ms < from + 20_000);
      for (let k = 0; k < span.length; k += 73) {
        const packet = span.slice(k, k + 73);
        engine.ingest(packet.map(s => ({ i: s.ms, v: s.v })), packet.map(s => ({ t: s.ms, x: 0, y: -1, z: 0 })));
      }
      const misses = found.map(r => Math.min(...truth.map(b => Math.abs(b - r)))).sort((a, b) => a - b);
      assert.ok(misses.length > 10 && misses[misses.length >> 1] < 8, `${name} from ${from} ms: ${misses[misses.length >> 1]}`);
    }
  }
});

/** A 60 bpm finger pulse; `at` gives the true arrival time, camera delay and strap PEP for a moment. */
function pulseSession(at: (t: number) => { pat?: number; delay?: number; pep?: number }) {
  const { uniform, gauss } = randomSource(1);
  const hemo = new HemodynamicAnalyzer();
  const feet: number[] = [];
  const pulse = (x: number) => (x < 0 ? 0 : x < 150 ? 0.5 * (1 - Math.cos((Math.PI * x) / 150)) : Math.exp(-(x - 150) / 250));
  const readings: { t: number; sys: number; dia: number; ptt: number }[] = [];
  let nextR = 500;
  let nextFrame = 0;
  for (let t = 0; t < 90_000; t++) {
    const { pat = 250, delay = 80, pep = 0 } = at(t);
    if (t >= nextR) {
      hemo.registerRPeak(nextR, 1);
      feet.push(nextR + pat);
      nextR += 1000 * (1 + 0.02 * gauss());
    }
    if (t >= nextFrame) {
      const v = feet.slice(-3).reduce((sum, foot) => sum + pulse(nextFrame - foot), 0);
      hemo.processPPG(150 + 12 * v + 0.15 * gauss(), nextFrame + delay + uniform() * 4, 0.9);
      nextFrame += 1000 / 30 + (uniform() - 0.5) * 2;
    }
    if (t % 1000 === 0) {
      const m = hemo.compute(60, pep);
      if (t === 25_000) assert.ok(hemo.setCalibration(120, 80, m.patMs));
      if (t > 25_000) readings.push({ t, sys: m.estSys, dia: m.estDia, ptt: m.pttMs });
    }
  }
  return readings;
}

test('Cuff-matched pressure moves with the pulse, not with the sensors', () => {
  const steady = (label: string, readings: ReturnType<typeof pulseSession>) => {
    const sys = readings.map(r => r.sys);
    assert.ok(Math.min(...sys) > 114 && Math.max(...sys) < 126, `${label}: ${Math.min(...sys)} to ${Math.max(...sys)}`);
  };
  steady('chest timing arrives mid-session', pulseSession(t => ({ pep: t < 50_000 ? 0 : 100 })));
  steady('chest timing is lost mid-session', pulseSession(t => ({ pep: t < 50_000 ? 100 : 0 })));
  steady('camera falls 40 ms behind', pulseSession(t => ({ delay: t < 50_000 ? 80 : 120 })));

  const faster = pulseSession(t => ({ pat: t < 50_000 ? 250 : 230 }));
  const rise = faster[faster.length - 1].sys - faster[10].sys;
  assert.ok(rise > 4 && rise < 12, `a pulse arriving 20 ms sooner reads ${rise.toFixed(1)} mmHg higher`);
});

test('Transit time keeps one meaning when chest timing comes and goes', () => {
  const readings = pulseSession(t => ({ pep: t < 40_000 || t > 60_000 ? 0 : 100 }));
  const after = readings.filter(r => r.t >= 41_000).map(r => r.ptt);
  assert.ok(Math.max(...after) - Math.min(...after) < 12, `transit ${Math.min(...after)} to ${Math.max(...after)} ms`);
});
