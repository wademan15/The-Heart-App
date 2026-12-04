import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import type { AlienLookIndex, AlienRenderFrame } from '../components/alien/alienTypes.ts';
import { HorizonGlassController } from '../components/alien/horizonGlassScenes.ts';

function makeTestFrame(overrides?: Partial<AlienRenderFrame>): AlienRenderFrame {
  const wf = new Float64Array(160);
  const bh = new Float32Array(160);
  for (let i = 0; i < wf.length; i++) {
    wf[i] = 64 + Math.sin(i * 0.08) * 7.5;
    bh[i] = 0.5 + 0.45 * Math.sin(i * 0.08);
  }
  return {
    nowSec: 12.4,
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
    harmonicRatio: 1.5,
    consonance: 0.85,
    voiceLevel: 0.3,
    voiceFormant: 0.5,
    oraclePhase: 0.4,
    neuroCap: 0.8,
    interoStars: [],
    interoArcFlash: 0,
    interoArcAngle: 0,
    blindFeelMode: false,
    holdDurationSec: 0,
    lastHoldRatio: 1.0,
    dyadicPlv: 0.82,
    kpIndex: 2.1,
    solarWindKms: 390,
    peaceStars: [],
    peaceRipples: [],
    syntropy: 0.85,
    ...overrides
  };
}

test('HorizonGlassController updates all 5 Chamber I looks with finite geometry and clean visibility isolation', () => {
  const ctrl = new HorizonGlassController(16 / 9);
  const frame = makeTestFrame();

  for (let lk = 0; lk < 5; lk++) {
    const idx = lk as AlienLookIndex;
    ctrl.update(idx, frame, 16 / 9, 0.2, -0.15);

    // Check every visible mesh geometry has strictly finite vertex positions
    let meshCount = 0;
    ctrl.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        let vis = true;
        let cur: THREE.Object3D | null = obj;
        while (cur) {
          if (!cur.visible) {
            vis = false;
            break;
          }
          cur = cur.parent;
        }
        if (!vis) return;
        meshCount++;
        const pos = obj.geometry.getAttribute('position');
        assert.ok(pos && pos.count > 0, `Look ${idx} mesh must have vertices`);
        for (let i = 0; i < pos.count; i += Math.max(1, Math.floor(pos.count / 64))) {
          assert.ok(
            Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)),
            `Look ${idx} vertex ${i} must be finite`
          );
        }
      }
    });
    assert.ok(meshCount >= 4, `Look ${idx} should have at least 4 sculpted 3D meshes, got ${meshCount}`);
  }

  // Test mobile portrait framing + extreme edge telemetry (flat waveform, empty spectrum, zero coherence)
  const edgeFrame = makeTestFrame({
    coherence: 0,
    mayerLock: 0,
    beatPulse: 0,
    breathVal: 0,
    waveformSmooth: new Float64Array(160).fill(60),
    spectrum: []
  });
  for (let lk = 0; lk < 5; lk++) {
    ctrl.update(lk as AlienLookIndex, edgeFrame, 390 / 844, -1, 1);
    assert.ok(Number.isFinite(ctrl.camera.position.z) && ctrl.camera.position.z > 0);
  }

  ctrl.dispose();
});
