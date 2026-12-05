import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import * as THREE from 'three';

import { HorizonGlassController } from '../components/alien/horizonGlassScenes.ts';
import { createMoltenBuckbergHelix } from '../components/alien/glassHeartAnatomy.ts';
import { AdaptiveQualityGovernor, type AlienLookIndex, type AlienRenderFrame } from '../components/alien/alienTypes.ts';
import { createBeatPipelineState, runBeatPipeline } from '../services/beatPipeline.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function makeRenderFrame(nowSec: number): AlienRenderFrame {
  const wf = new Float64Array(160);
  const bh = new Float32Array(160);
  for (let i = 0; i < wf.length; i++) {
    wf[i] = 64 + Math.sin(i * 0.08 + nowSec) * 7.5;
    bh[i] = 0.5 + 0.45 * Math.sin(i * 0.08 + nowSec);
  }
  return {
    nowSec,
    dt: 0.016,
    width: 1280,
    height: 720,
    hasLiveSignal: true,
    bpm: 64,
    rrMs: 938,
    beatPulse: 0.55,
    beatPhase: 0.28,
    beatCount: 40,
    breathVal: 0.62,
    breathPhaseRad: 1.5,
    breathPhase: 'Inhale',
    breathRateBpm: 5.5,
    pacerActive: true,
    coherence: 0.86,
    mayerLock: 0.88,
    rmssd: 65,
    pbRsa: 6.2,
    streakCount: 8,
    waveformSmooth: wf,
    hrScrollFrac: 0.25,
    breathHistory: bh,
    breathHistoryCount: bh.length,
    spectrum: [
      { f: 0.05, p: 80 },
      { f: 0.1, p: 900 },
      { f: 0.2, p: 120 }
    ],
    alphaT: 1.0,
    spectralBeta: -1.0,
    fractalPct: 0.84,
    distEn: 0.82,
    mdeScales: [0.8, 0.82, 0.84, 0.81, 0.79],
    pip: 36,
    rqaDet: 0.74,
    lorenzPoints: [],
    hvmbTwistDeg: 15,
    valveCrispness: 0.84,
    postureAngleDeg: 1.2,
    stillness: 0.88,
    pttMs: 215,
    rawEcgTail: [],
    harmonicRatio: 0.82,
    consonance: 0.78,
    voiceLevel: 0.12,
    voiceFormant: 0.45,
    oraclePhase: 0.25,
    neuroCap: 0.78,
    interoStars: [],
    interoArcFlash: 0,
    interoArcAngle: 0,
    blindFeelMode: false,
    holdDurationSec: 0,
    lastHoldRatio: 0.5,
    dyadicPlv: 0.76,
    kpIndex: 2.2,
    solarWindKms: 385,
    peaceStars: [],
    peaceRipples: [],
    syntropy: 0.84
  };
}

test('Performance Contract: No Optimus high-performance GPU stall or legacy EffectComposer stack', () => {
  const webglFiles = [
    'components/alien/AlienHorizonGlass3D.tsx',
    'components/alien/AlienGlassHeart3D.tsx',
    'components/shared/ThreeStage.tsx'
  ];

  for (const file of webglFiles) {
    const src = readRepoFile(file);
    assert.ok(
      !src.includes("powerPreference: 'high-performance'") &&
        !src.includes('powerPreference: "high-performance"'),
      `${file} must use powerPreference: 'default' to avoid Optimus cross-adapter stalls`
    );
  }

  for (const alien3DFile of [
    'components/alien/AlienHorizonGlass3D.tsx',
    'components/alien/AlienGlassHeart3D.tsx'
  ]) {
    const src = readRepoFile(alien3DFile);
    assert.ok(!src.includes('EffectComposer'), `${alien3DFile} must not use EffectComposer`);
    assert.ok(!src.includes('UnrealBloomPass'), `${alien3DFile} must not use UnrealBloomPass`);
    assert.ok(!src.includes('OutputPass'), `${alien3DFile} must not use OutputPass`);
    assert.ok(src.includes('FastHdrBloomPipeline'), `${alien3DFile} must use FastHdrBloomPipeline`);
    assert.ok(src.includes('antialias: false'), `${alien3DFile} must set antialias: false`);
    assert.ok(src.includes('renderStepRef'), `${alien3DFile} must support external renderStepRef`);
  }

  const glassHeartSrc = readRepoFile('components/alien/AlienGlassHeart3D.tsx');
  assert.ok(
    !glassHeartSrc.includes('createGlassStudioEnvironment'),
    'AlienGlassHeart3D must not allocate unused PMREM studio environment render target'
  );
});

test('Performance Contract: Build-time Tailwind CSS (no runtime CDN or importmap)', () => {
  const indexHtml = readRepoFile('index.html');
  const indexTsx = readRepoFile('index.tsx');
  assert.ok(!indexHtml.includes('cdn.tailwindcss.com'), 'index.html must not load runtime Tailwind CDN');
  assert.ok(!indexHtml.includes('type="importmap"'), 'index.html must not ship a stale external importmap');
  assert.ok(indexTsx.includes('./index.css'), 'index.tsx must import compiled ./index.css');
  assert.ok(fs.existsSync(path.join(ROOT, 'tailwind.config.js')), 'tailwind.config.js must exist');
  assert.ok(fs.existsSync(path.join(ROOT, 'postcss.config.js')), 'postcss.config.js must exist');
});

test('Performance Contract: 2D OpticalBloomPass enforces GPU-resident canvas floor (>= 264px)', () => {
  const bloomSrc = readRepoFile('components/alien/renderers/alienBloom.ts');
  assert.ok(bloomSrc.includes('Math.max(264, w)'), 'OpticalBloomPass width must stay >= 264px (GPU resident)');
  assert.ok(bloomSrc.includes('Math.max(264, h)'), 'OpticalBloomPass height must stay >= 264px (GPU resident)');
  assert.ok(
    !bloomSrc.includes("imageSmoothingQuality = 'high'"),
    'OpticalBloomPass must use bilinear low smoothing quality'
  );
});

test('Performance Contract: Dynamic geometries mark DynamicDrawUsage and share buffers', () => {
  const helix = createMoltenBuckbergHelix();
  const posAttr = helix.geometry.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = helix.geometry.getAttribute('normal') as THREE.BufferAttribute;
  assert.equal(posAttr.usage, THREE.DynamicDrawUsage, 'Molten helix position must use DynamicDrawUsage');
  assert.equal(normAttr.usage, THREE.DynamicDrawUsage, 'Molten helix normal must use DynamicDrawUsage');
  assert.strictEqual(
    helix.auraMesh.geometry,
    helix.mesh.geometry,
    'Molten helix auraMesh must share GPU geometry with mesh (no duplicate CPU copy)'
  );
  helix.geometry.dispose();
  helix.material.dispose();
  helix.auraMaterial.dispose();

  const controller = new HorizonGlassController(16 / 9);
  for (const look of [0, 1, 2, 3, 4] as AlienLookIndex[]) {
    controller.setLook(look, 16 / 9);
    const group = controller.scene.children.find((c) => c.visible);
    assert.ok(group, `Expected visible group for Look ${look}`);
  }
  const scenesSrc = readRepoFile('components/alien/horizonGlassScenes.ts');
  const dynamicUsageHits = (scenesSrc.match(/DynamicDrawUsage/g) ?? []).length;
  assert.ok(dynamicUsageHits >= 6, `Expected >= 6 DynamicDrawUsage markers in horizonGlassScenes.ts, got ${dynamicUsageHits}`);
  controller.dispose();
});

test('Performance Contract: HorizonGlassController frame CPU update stays under budget across all 5 looks', () => {
  const controller = new HorizonGlassController(16 / 9);
  for (const look of [0, 1, 2, 3, 4] as AlienLookIndex[]) {
    controller.setLook(look, 16 / 9);
    // Warmup frame
    controller.update(look, makeRenderFrame(1.0), 16 / 9, 0.1, -0.1);
    const t0 = performance.now();
    const ITERS = 60;
    for (let i = 0; i < ITERS; i++) {
      controller.update(look, makeRenderFrame(1.0 + (i + 1) * 0.016), 16 / 9, 0.1, -0.1);
    }
    const avgMs = (performance.now() - t0) / ITERS;
    assert.ok(avgMs < 4.5, `Look ${look} average CPU update exceeded 4.5ms budget: ${avgMs.toFixed(2)}ms`);
  }
  controller.dispose();
});

test('Performance Contract: AlienTempleStage unified loop, warmup governor, and SVG GPU transform', () => {
  const stageSrc = readRepoFile('components/alien/AlienTempleStage.tsx');
  assert.ok(stageSrc.includes('MIN_FRAME_INTERVAL_MS = 6.2'), 'AlienTempleStage must cap rAF at 120 FPS (6.2ms)');
  assert.ok(stageSrc.includes('renderStepRef={stage3DRenderRef}'), 'AlienTempleStage must drive 3D stages via stage3DRenderRef');
  assert.ok(!stageSrc.includes("setAttribute('r'"), 'AlienTempleStage must animate SVG iris ring via CSS transform, not setAttribute(r)');

  const gov = new AdaptiveQualityGovernor('high');
  gov.setWarmup(5000);
  // Simulate slow startup frames during warmup — tier must NOT drop
  assert.equal(gov.sample(20, 1000, 500), 'high');
  assert.equal(gov.sample(20, 2000, 500), 'high');
  assert.equal(gov.sample(20, 3000, 500), 'high');
});

test('Performance Contract: BeatPipeline stationary bounds and slimmed Alien Temple IPC payload', () => {
  const rrBuffer = Array.from({ length: 1500 }, (_, i) => 920 + Math.round(Math.sin(i * 0.35) * 48));
  const state = createBeatPipelineState();
  const basePayload = {
    rrBuffer,
    bpm: 65,
    userAge: 34,
    tuningSystem: 'JUST_INTONATION' as const,
    rawEcgBuffer: [] as number[],
    voiceMetrics: { pitch: 0, volume: 0, resonanceScore: 0, vowel: '-', formantTuning: 0, hnr: 0, jitter: 0, shimmer: 0 },
    accSnapshot: [],
    lastRmssd: 45,
    slimVisualArrays: true,
    telemetryMeta: {
      source: 'SIMULATOR' as const,
      deviceName: 'Sim',
      ecgSource: 'ODE',
      ecgProtocol: 'SIM',
      ecgSampleRate: 130,
      accSampleRate: 130,
      packetsPerSec: 50,
      batteryLevel: 100,
      hasBattery: false
    },
    cimvaBaseline: null,
    contextTags: null
  };

  // Warmup heavy pass
  const out = runBeatPipeline(state, {
    ...basePayload,
    poweredModules: { alien_temple: true, lorenz: true },
    activeVisualTabs: ['lorenz']
  });
  assert.equal(out.rawSignal.length, 0, 'slimVisualArrays must strip unused rawSignal');
  assert.equal(out.signal.length, 0, 'alien_temple without holistic_dashboard/strata must strip unused signal');
  assert.equal(out.vagalVisuals.rsaWave.length, 0, 'alien_temple without vagal_age must strip vagalVisuals');

  const payloadBytes = Buffer.byteLength(JSON.stringify(out), 'utf8');
  assert.ok(payloadBytes < 140_000, `Alien Temple IPC JSON payload exceeded 140KB budget: ${payloadBytes} bytes`);

  // Steady-state cached beat speed check (must remain bounded at 1500 RRs)
  const t0 = performance.now();
  const steadyOut = runBeatPipeline(state, {
    ...basePayload,
    poweredModules: { alien_temple: true, lorenz: true },
    activeVisualTabs: ['lorenz']
  });
  const steadyMs = performance.now() - t0;
  assert.ok(steadyOut.diagnostics, 'Steady runBeatPipeline must produce diagnostics');
  assert.ok(steadyMs < 150, `Steady BeatPipeline exceeded 150ms budget at 1500 RRs: ${steadyMs.toFixed(1)}ms`);
});
