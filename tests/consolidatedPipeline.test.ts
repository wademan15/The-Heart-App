import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BioSimEngine } from '../services/simulationEngine.ts';
import {
  createBeatPipelineState,
  resetBeatPipelineState,
  runBeatPipeline
} from '../services/beatPipeline.ts';
import {
  ALL_CONSOLIDATED_SUITE_IDS,
  CONSOLIDATED_SUITE_SPECS,
  getParentSuiteId,
  isConsolidatedSuiteId
} from '../services/engineCapabilities.ts';
import { ALL_MODULE_IDS, MODULE_MAP, SUITE_CATALOG, WORKSPACE_PRESETS } from '../config/moduleCatalog.ts';
import { ALIEN_CHAMBERS } from '../components/alien/alienTypes.ts';

/**
 * Recursively asserts that no numeric value anywhere in `node` is NaN or +/-Infinity.
 */
function assertDeepFinite(node: unknown, path = 'root', seen = new WeakSet<object>()): void {
  if (typeof node === 'number') {
    assert.ok(Number.isFinite(node), `Non-finite number (${node}) at ${path}`);
    return;
  }
  if (!node || typeof node !== 'object') return;
  if (seen.has(node)) return;
  seen.add(node);

  if (Array.isArray(node) || ArrayBuffer.isView(node)) {
    const arr = node as unknown as ArrayLike<unknown>;
    for (let i = 0; i < arr.length; i++) {
      assertDeepFinite(arr[i], `${path}[${i}]`, seen);
    }
    return;
  }
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    assertDeepFinite(v, `${path}.${k}`, seen);
  }
}

/**
 * Generates realistic synchronized 130 Hz ECG, ACC, and RR intervals from BioSimEngine
 * and feeds them through the exact unified runBeatPipeline() used by bio.worker.ts & useBioEngine.ts.
 */
function simulateOdeSession(beatTarget: number, preset: 'RESONANCE_FLOW' | 'SYMPATHETIC_SURGE' = 'RESONANCE_FLOW') {
  const fs = 130;
  const dtSec = 1 / fs;
  const dtMs = 1000 / fs;
  const sim = new BioSimEngine(fs, preset);

  const rrBuffer: number[] = [];
  const rawEcg: number[] = [];
  const accAll: { t: number; x: number; y: number; z: number }[] = [];
  let prevPhase = -Math.PI;
  let lastBeatMs = 0;
  let tMs = 1_700_000_000_000;
  let bpm = 64;

  const maxSteps = beatTarget * 220;
  for (let step = 0; step < maxSteps && rrBuffer.length < beatTarget; step++) {
    tMs += dtMs;
    const pkt = sim.nextSample(dtSec);
    rawEcg.push(pkt.voltage);
    if (rawEcg.length > 1300) rawEcg.shift();
    accAll.push({ t: tMs, x: pkt.acc.x, y: pkt.acc.y, z: pkt.acc.z });
    bpm = pkt.bpm;

    const crossed = prevPhase <= 0 && prevPhase > -1.5 && pkt.phase > 0;
    if (crossed) {
      const rrMs = lastBeatMs > 0 ? Math.max(300, Math.min(2000, tMs - lastBeatMs)) : 60000 / pkt.bpm;
      lastBeatMs = tMs;
      rrBuffer.push(rrMs);
    }
    prevPhase = pkt.phase;
  }

  return { rrBuffer, rawEcg, accAll, bpm };
}

test('End-to-end 150-beat ODE pipeline populates all Frontier, 9-Track, 4-Pillar & rescued metrics under consolidated suites with zero NaNs', () => {
  const { rrBuffer, rawEcg, accAll, bpm } = simulateOdeSession(150, 'RESONANCE_FLOW');
  assert.ok(rrBuffer.length >= 140, `Expected >=140 simulated beats, got ${rrBuffer.length}`);

  const state = createBeatPipelineState();
  // Feed ACC stream continuously ahead of beat evaluation
  for (let i = 0; i < accAll.length; i++) {
    const s = accAll[i];
    state.kinematic.pushSample(s.t, s.x, s.y, s.z);
  }
  assert.ok(state.kinematic.accResp4Hz.length >= 64, 'Expected >=64 4 Hz ACC respiratory samples');

  // 1. Run under default Holistic Biofeedback Console + Master Vagal Hub + Resonance + Nonlinear + Contemplative
  const output = runBeatPipeline(state, {
    rrBuffer,
    bpm,
    userAge: 34,
    tuningSystem: 'JUST_INTONATION',
    rawEcgBuffer: rawEcg,
    voiceMetrics: { formantTuning: 0, jitter: 0, shimmer: 0, hnr: 0 },
    accSnapshot: [],
    poweredModules: {
      holistic_dashboard: true,
      master_vagal_hub: true,
      resonance_suite: true,
      nonlinear_suite: true,
      contemplative_lab_suite: true,
      diagnostics: false
    },
    telemetryMeta: {
      source: 'SIMULATOR',
      deviceName: 'ODE Sim',
      ecgSource: 'McSharry-Clifford ODE',
      ecgProtocol: 'SIM 130Hz',
      ecgSampleRate: 130,
      accSampleRate: 130,
      packetsPerSec: 50,
      batteryLevel: 100,
      hasBattery: false
    },
    cimvaBaseline: null,
    contextTags: null
  });

  const d = output.diagnostics;

  // Recursive deep finiteness sweep across every nested pipeline output field (zero NaN / Infinity)
  assertDeepFinite(output, 'pipelineOutput');

  // Core numeric finiteness checks (zero NaN / Infinity)
  for (const key of ['rmssd', 'sdnn', 'meanRr', 'meanHr', 'lf', 'hf', 'coherenceScore', 'alpha1', 'sampEn', 'decelerationCapacity', 'accelerationCapacity'] as const) {
    assert.ok(Number.isFinite(d[key]), `Expected finite diagnostics.${key}, got ${d[key]}`);
  }

  // 2024-2026 Frontier HRV Discoveries must ALL run under holistic_dashboard/nonlinear_suite with diagnostics=false!
  assert.equal(d.ddfa?.ready, true, 'DDFA must run under holistic_dashboard/nonlinear_suite');
  assert.equal(d.ddfa?.detrendOrder, 2, 'DDFA must default to quadratic DFA-2 detrending');
  assert.ok(Number.isFinite(d.ddfa!.alphaT) && d.ddfa!.alphaT > 0);
  assert.equal(d.distEntropy?.ready, true, 'DistEn must run under holistic_dashboard/nonlinear_suite');
  assert.ok(d.distEntropy!.entropyRateH.length >= 3, 'DistEn must emit multiscale entropy rate h(tau)');
  assert.equal(
    d.highOrderInfo?.ready,
    false,
    'Trivariate O-Info/PID must hard-gate off in 2-channel mode without real PPG/PTT'
  );
  assert.equal(
    d.highOrderInfo?.bivariateRespReady,
    true,
    '2-channel Polar/ODE mode must expose genuine Bivariate Cardiorespiratory MI I(RR; ACC)'
  );
  assert.ok(
    (d.highOrderInfo?.bivariateRespMiNats ?? -1) >= 0,
    'Bivariate I(RR; ACC) must be finite and non-negative'
  );
  assert.equal(
    d.highOrderInfo?.independentChannels,
    2,
    `Expected 2 independent channels with beat-aligned 4 Hz ACC, got ${d.highOrderInfo?.independentChannels}`
  );
  assert.equal(d.dynamicHrvGuardrails?.ready, true, 'C-GRASP + IQRRMSSD must be ready');

  // 9-Track Neurocardiology & Single-Source PRSA parity
  assert.equal(d.shortTermPrsa?.ready, true, 'Short-Term PRSA must be ready');
  assert.equal(d.decelerationCapacity, d.shortTermPrsa!.dcMs, 'Top-level DC must match shortTermPrsa.dcMs');
  assert.equal(d.accelerationCapacity, d.shortTermPrsa!.acMs, 'Top-level AC must match shortTermPrsa.acMs');
  assert.equal(d.hdigPointProcess?.ready, true, 'HDIG Point Process BAND must be ready');
  assert.equal(d.costaHrf?.ready, true, 'Kamath-gated Costa HRF must be ready');
  assert.equal(d.hrCorrectedHrv?.ready, true, 'Sacha HR-corrected HRV must be ready');
  assert.equal(d.porgesBohrerRsa?.ready, true, 'Porges-Bohrer RSA must be ready');
  assert.equal(d.cgsa?.ready, true, 'CGSA fractal/harmonic separation must be ready');
  assert.equal(d.maestriNonlinear?.ready, true, 'Maestri non-collinear core must be ready');

  // 4-Pillar Frameworks
  assert.equal(d.bivariateAutonomic?.ready, true, 'Berntson bivariate plane must be ready');
  assert.equal(d.tvArPoles?.ready, true, 'TV-AR poles must be ready');
  assert.equal(d.arxRespSplit?.ready, true, 'Baselli ARX chest-ACC split must be ready');
  assert.equal(d.poincareExtended?.ready, true, 'Multi-lag Poincare must be ready');
  assert.equal(d.mbdCpl?.ready, true, 'MBD + CPL TFD surface must be ready');
  assert.equal(d.takensInfoFlow?.ready, true, 'Takens info flow must be ready');
  assert.equal(d.advancedComplexity?.ready, true, 'RC-FuzzyEn/PD2/Lambda25 must be ready');

  // Rescued previously-orphaned metrics must compute under consolidated suites!
  assert.ok(d.symbolic && (d.symbolic.zeroV + d.symbolic.oneV + d.symbolic.twoV) > 0, 'Symbolic 0V/1V/2V must run under nonlinear_suite');
  assert.ok(d.topology && d.topology.visibilityGraphDensity > 0, 'Visibility Graph topology must run under nonlinear_suite');
  assert.ok(output.oracle && Number.isFinite(output.oracle.igMeanMs), 'Oracle Inverse Gaussian must run under contemplative_lab_suite');
  assert.ok(d.mse && d.mse.scales.length >= 3, 'RCMSE must run under holistic_dashboard/nonlinear_suite');

  // Clean reset verification
  resetBeatPipelineState(state);
  assert.equal(state.hysteresis.length, 0);
  assert.equal(state.cachedDistEntropy, undefined);
});

test('Catalog, Presets, and Deep-Link Routing invariants hold for all 11 consolidated suites and 44 legacy modules', () => {
  assert.equal(SUITE_CATALOG.length, 11);
  assert.equal(ALL_CONSOLIDATED_SUITE_IDS.length, 11);
  assert.equal(ALL_MODULE_IDS.length, 44);
  assert.equal(WORKSPACE_PRESETS[0].id, 'alien_temple');
  assert.deepEqual(WORKSPACE_PRESETS[0].modules, ['alien_temple']);
  const holisticPreset = WORKSPACE_PRESETS.find(p => p.id === 'holistic_biofeedback');
  assert.ok(holisticPreset, 'holistic_biofeedback preset must remain available');
  assert.deepEqual(holisticPreset.modules, ['holistic_dashboard']);

  // Alien Temple Plan 1 invariants: 5 Chambers x 5 Looks = 25, and all 44 modules wired with zero orphans
  assert.equal(ALIEN_CHAMBERS.length, 5);
  const alienWiredIds = new Set<string>();
  for (const ch of ALIEN_CHAMBERS) {
    assert.equal(ch.looks.length, 5, `Chamber ${ch.id} must define 5 live looks`);
    for (const modId of ch.underlyingModules) {
      assert.ok(MODULE_MAP[modId], `Alien chamber ${ch.id} references unknown module ${modId}`);
      alienWiredIds.add(modId);
    }
  }
  assert.equal(alienWiredIds.size, ALL_MODULE_IDS.length, 'All 44 modules must be wired across the 5 Alien Chambers');

  // Every suite ID resolves in MODULE_MAP and isConsolidatedSuiteId
  for (const spec of CONSOLIDATED_SUITE_SPECS) {
    assert.equal(isConsolidatedSuiteId(spec.id), true);
    assert.ok(MODULE_MAP[spec.id], `Suite ${spec.id} missing from MODULE_MAP`);
  }

  // Every single one of the 44 legacy modules maps cleanly to a valid consolidated suite tab
  for (const modId of ALL_MODULE_IDS) {
    const parent = getParentSuiteId(modId);
    assert.ok(parent !== null, `Legacy module ${modId} has no parent suite`);
    assert.ok(MODULE_MAP[modId], `Legacy module ${modId} missing from MODULE_MAP`);
  }
  assert.equal(getParentSuiteId('reflex_battery'), 'master_vagal_hub');
});
