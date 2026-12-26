import test from 'node:test';
import assert from 'node:assert/strict';
import { createBeatPipelineState, runBeatPipeline } from '../services/beatPipeline.ts';
import { synthesizeHolisticState } from '../services/holisticDashboardDsp.ts';
import { CimvaCsdEngine } from '../services/criticalityCimva.ts';
import { classifyBaevskyZone } from '../services/distributionDsp.ts';
import { BioSimEngine } from '../services/simulationEngine.ts';
import { vagalReservePct } from '../services/vagalAgeNorms.ts';

/** Seeded normal noise. */
function gaussian(seed: number): () => number {
  let s = seed >>> 0;
  const uniform = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
}

interface Person {
  bpm: number;
  breathsPerMin: number;
  breathSwingMs: number;
  slowWaveMs?: number;
  driftMs?: number;
  beats?: number;
}

/** A resting heart: breathing swing, 0.095 Hz blood-pressure wave, slow drift and a little noise. */
function heart(p: Person, seed = 11): number[] {
  const g = gaussian(seed);
  const mean = 60000 / p.bpm;
  const rr: number[] = [];
  let breath = g();
  let wave = g();
  let drift = 0;
  let wander = 0;
  for (let i = 0; i < (p.beats ?? 300); i++) {
    const sec = (rr[i - 1] ?? mean) / 1000;
    drift = 0.95 * drift + 0.31 * g();
    wander = 0.95 * wander + 0.004 * g();
    breath += ((2 * Math.PI * p.breathsPerMin) / 60) * (1 + wander) * sec;
    wave += 2 * Math.PI * 0.095 * (1 + 2 * wander) * sec;
    rr.push(
      mean +
        p.breathSwingMs * Math.sin(breath) +
        (p.slowWaveMs ?? 15) * Math.sin(wave) +
        (p.driftMs ?? 15) * drift +
        0.3 * p.breathSwingMs * g()
    );
  }
  return rr;
}

function read(rr: number[], bpm: number, opts: { age?: number; pacer?: boolean } = {}) {
  const out = runBeatPipeline(createBeatPipelineState(), {
    rrBuffer: rr,
    bpm,
    userAge: opts.age ?? 40,
    tuningSystem: 'JUST_INTONATION',
    rawEcgBuffer: [],
    voiceMetrics: null,
    accSnapshot: [],
    poweredModules: { holistic_dashboard: true, master_vagal_hub: true },
    cimvaBaseline: null,
    contextTags: null
  });
  const home = synthesizeHolisticState({
    bpm,
    diagnostics: out.diagnostics,
    vagal: out.vagal,
    spectral: out.spectral,
    mayer: out.mayerWave,
    syntropy: out.syntropy,
    targetBreathBpm: 6,
    pacerActive: Boolean(opts.pacer),
    epochRejected: Boolean(out.diagnostics.sanitizerReport?.epochRejected),
    artifactRate: 0,
    hasLiveSignal: true
  });
  return { out, home };
}

test('the Balance score uses its whole range and rises with variability', () => {
  const swings = [1, 5, 12, 24, 45, 80];
  const scores = swings.map(
    ms => read(heart({ bpm: 66, breathsPerMin: 15, breathSwingMs: ms, slowWaveMs: ms, driftMs: ms }), 66).home.holisticScore
  );
  for (let i = 1; i < scores.length; i++) {
    assert.ok(scores[i] > scores[i - 1], `more variability must score higher, got ${scores.join(', ')}`);
  }
  assert.ok(scores[0] < 10, `almost no variability must score near the bottom, got ${scores[0]}`);
  assert.ok(scores[5] > 85, `strong variability must score near the top, got ${scores[5]}`);
});

test('a stressed heart, faster with less variation, scores far below the same person at rest', () => {
  const calm = read(heart({ bpm: 64, breathsPerMin: 14, breathSwingMs: 26 }), 64);
  const tense = read(heart({ bpm: 92, breathsPerMin: 18, breathSwingMs: 9, slowWaveMs: 10, driftMs: 10 }), 92);
  assert.ok(
    calm.home.holisticScore - tense.home.holisticScore > 25,
    `rest ${calm.home.holisticScore} against stress ${tense.home.holisticScore}`
  );
  assert.ok(calm.out.readiness.readinessScore - tense.out.readiness.readinessScore > 25);
});

test('a slow athletic heart is not a skipped-beat pattern and is not capped', () => {
  for (const [bpm, breathsPerMin, breathSwingMs] of [[40, 13, 60], [38, 12, 110], [45, 16, 70], [50, 18, 80]]) {
    const { out, home } = read(heart({ bpm, breathsPerMin, breathSwingMs, slowWaveMs: 30 }), bpm, { age: 30 });
    assert.equal(out.diagnostics.sanitizerReport?.rhythmPattern, 'NORMAL_SINUS', `${bpm} bpm at ${breathsPerMin}/min`);
    assert.equal(out.diagnostics.costaHrf?.paradoxFlag, false, `${bpm} bpm at ${breathsPerMin}/min`);
    assert.ok(home.holisticScore >= 70, `${bpm} bpm scored ${home.holisticScore}`);
  }
});

test('early beats every second or third beat are still caught, and readiness waits', () => {
  const g = gaussian(5);
  for (const pattern of [[600, 1100], [850, 740, 930]]) {
    const rr = Array.from({ length: 180 }, (_, i) => pattern[i % pattern.length] + 8 * g());
    const { out, home } = read(rr, 75);
    assert.equal(out.diagnostics.sanitizerReport?.rhythmPattern, 'ECTOPY_BIGEMINY');
    assert.equal(out.readiness.readinessScore, 0);
    assert.equal(out.diagnostics.cognitive?.state, 'CALIBRATING');
    assert.ok(home.holisticScore <= 35);
  }
});

test('Natural Flow needs slow breathing, not just a slow wave under normal breathing', () => {
  const normal = read(heart({ bpm: 62, breathsPerMin: 15, breathSwingMs: 30, slowWaveMs: 45 }), 62);
  assert.notEqual(normal.home.plainStateLabel, 'Natural Flow');
  const slow = read(heart({ bpm: 62, breathsPerMin: 6, breathSwingMs: 55, slowWaveMs: 0 }), 62);
  assert.equal(slow.home.plainStateLabel, 'Natural Flow');
});

test('effort zones and strain warnings appear only while the body works', () => {
  const rest = read(heart({ bpm: 66, breathsPerMin: 15, breathSwingMs: 24 }), 66);
  assert.equal(rest.out.diagnostics.ddfa?.hrvtZone, 'RESTING');
  assert.equal(rest.out.diagnostics.ddfa?.pemOverexertionRisk, false);
  const effort = rest.out.diagnostics.effortPct ?? 0;
  assert.ok(effort > 33 && effort < 41, `66 bpm of 180 is about 37%, got ${effort}`);

  const running = read(heart({ bpm: 150, breathsPerMin: 34, breathSwingMs: 2, slowWaveMs: 3, driftMs: 5, beats: 500 }), 150);
  assert.equal(running.out.diagnostics.isExercising, true);
  assert.notEqual(running.out.diagnostics.ddfa?.hrvtZone, 'RESTING');
  assert.ok(['Active', 'High Physical Strain'].includes(running.home.plainStateLabel), running.home.plainStateLabel);
});

test('the score waits for the first minute, and the demo opens with it already behind', () => {
  const early = read(heart({ bpm: 66, breathsPerMin: 15, breathSwingMs: 24, beats: 50 }), 66);
  assert.equal(early.home.ready, false);
  assert.equal(early.home.plainStateLabel, 'Warming Up');

  const rr = new BioSimEngine(130, 'RESONANCE_FLOW').warmUp(120);
  const seconds = rr.reduce((a, b) => a + b, 0) / 1000;
  assert.ok(seconds > 115 && seconds <= 120, `${seconds} s`);
  assert.ok(rr.every(v => v > 400 && v < 1500));
  assert.equal(read(rr, 62).home.ready, true);
});

test('early warnings mean slowing recovery, not noise, rest or slow breathing', () => {
  const warned = (make: (seed: number) => number[]) => {
    let n = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { csdRiskLevel } = new CimvaCsdEngine().evaluate(make(seed), 1_000_000, null);
      if (csdRiskLevel === 'EARLY_WARNING' || csdRiskLevel === 'TIPPING_RISK') n++;
    }
    return n;
  };
  const noise = (seed: number) => {
    const g = gaussian(seed);
    return Array.from({ length: 240 }, () => 900 + 30 * g());
  };
  const slowing = (seed: number) => {
    const g = gaussian(seed);
    let x = 0;
    return Array.from({ length: 360 }, (_, i) => {
      const memory = 0.1 + 0.85 * (i / 360);
      x = memory * x + 18 * g();
      return 900 + x;
    });
  };
  assert.ok(warned(noise) <= 1, 'plain noise');
  assert.ok(warned(seed => heart({ bpm: 66, breathsPerMin: 15, breathSwingMs: 24, beats: 240 }, seed)) <= 1, 'rest');
  assert.ok(warned(seed => heart({ bpm: 66, breathsPerMin: 6, breathSwingMs: 50, slowWaveMs: 0, beats: 240 }, seed)) <= 1, 'slow breathing');
  assert.ok(warned(slowing) >= 28, 'recovery that really slows down');
});

test('reserve reads against age, and a stuck signal is not an athlete', () => {
  assert.equal(Math.round(vagalReservePct(29.5, 40)), 73);
  assert.ok(vagalReservePct(20, 25) < vagalReservePct(20, 65));
  assert.equal(vagalReservePct(0, 40), 0);
  assert.equal(classifyBaevskyZone(0, true), 'READY');
  assert.equal(classifyBaevskyZone(35, true), 'ATHLETE');
});
