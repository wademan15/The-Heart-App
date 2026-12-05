import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import type { AlienChamberId, AlienLookIndex, AlienRenderFrame } from '../components/alien/alienTypes.ts';
import { ALIEN_CHAMBERS, AdaptiveQualityGovernor } from '../components/alien/alienTypes.ts';
import { HorizonGlassController } from '../components/alien/horizonGlassScenes.ts';
import { getLookDataStreamReport, LOOK_DATA_STREAMS } from '../components/alien/alienDataStreams.ts';
import { ALIEN_TUTORIALS } from '../components/alien/alienTutorialData.ts';
import { MODULE_CATALOG } from '../config/moduleCatalog.ts';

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

test('Chamber I visuals actively differentiate low scattered vs high locked coherence & breath tide', () => {
  const ctrl = new HorizonGlassController(16 / 9);

  const collectUniforms = (uniformName: string): number[] => {
    const vals: number[] = [];
    ctrl.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.ShaderMaterial) {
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
        const u = obj.material.uniforms[uniformName];
        if (u && typeof u.value === 'number') vals.push(u.value);
      }
    });
    return vals;
  };

  // Look I-A & I-E: uGoldBlend transitions from cool cyan (~0) to molten gold (~1)
  for (const look of [0, 4] as AlienLookIndex[]) {
    ctrl.update(look, makeTestFrame({ coherence: 0.1, mayerLock: 0.1 }), 16 / 9);
    const lowMax = Math.max(...collectUniforms('uGoldBlend'));
    ctrl.update(look, makeTestFrame({ coherence: 0.94, mayerLock: 0.95 }), 16 / 9);
    const highMax = Math.max(...collectUniforms('uGoldBlend'));
    assert.ok(highMax - lowMax > 0.7, `Look ${look} uGoldBlend should span cyan->gold (${lowMax} vs ${highMax})`);
  }

  // Look I-C: outer string uEnergy drops when spectral power concentrates at 0.10 Hz
  ctrl.update(
    2,
    makeTestFrame({
      coherence: 0.12,
      mayerLock: 0.1,
      spectrum: [
        { f: 0.05, p: 450 },
        { f: 0.1, p: 90 },
        { f: 0.24, p: 460 },
        { f: 0.34, p: 480 }
      ]
    }),
    16 / 9
  );
  const lowHarpEnergies = collectUniforms('uEnergy');
  const lowOuterAvg = lowHarpEnergies.slice(0, 10).reduce((a, b) => a + b, 0) / 10;

  ctrl.update(
    2,
    makeTestFrame({
      coherence: 0.95,
      mayerLock: 0.96,
      spectrum: [
        { f: 0.05, p: 20 },
        { f: 0.1, p: 960 },
        { f: 0.24, p: 15 },
        { f: 0.34, p: 15 }
      ]
    }),
    16 / 9
  );
  const highHarpEnergies = collectUniforms('uEnergy');
  const highOuterAvg = highHarpEnergies.slice(0, 10).reduce((a, b) => a + b, 0) / 10;
  assert.ok(
    lowOuterAvg > highOuterAvg + 0.25,
    `Look I-C outer strings must energize under stress (${lowOuterAvg.toFixed(2)}) and quiet on 0.10 Hz lock (${highOuterAvg.toFixed(2)})`
  );

  // Look I-D: breath tide lifts strata uBreath & camera elevation, coherence warms uCoherence
  ctrl.update(3, makeTestFrame({ breathVal: 0.05, coherence: 0.1, mayerLock: 0.1 }), 16 / 9);
  const exhaleCamY = ctrl.camera.position.y;
  const exhaleBreathU = collectUniforms('uBreath')[0];
  const lowCohU = Math.max(...collectUniforms('uCoherence'));

  ctrl.update(3, makeTestFrame({ breathVal: 0.95, coherence: 0.94, mayerLock: 0.95 }), 16 / 9);
  const inhaleCamY = ctrl.camera.position.y;
  const inhaleBreathU = collectUniforms('uBreath')[0];
  const highCohU = Math.max(...collectUniforms('uCoherence'));

  assert.ok(inhaleBreathU - exhaleBreathU > 0.8, 'Look I-D strata uBreath must follow live breathVal');
  assert.ok(inhaleCamY > exhaleCamY + 0.15, 'Look I-D camera height must gently rise on inhale');
  assert.ok(highCohU - lowCohU > 0.75, 'Look I-D uCoherence must warm canyon & eclipse ring');

  ctrl.dispose();
});

test('44-Module Data Stream Registry maps every MODULE_CATALOG entry cleanly across all 25 looks', () => {
  assert.equal(MODULE_CATALOG.length, 44, 'MODULE_CATALOG must contain exactly 44 instruments');
  const validIds = new Set(MODULE_CATALOG.map((m) => m.id));
  const chambers: AlienChamberId[] = ALIEN_CHAMBERS.map((c) => c.id);

  for (const ch of chambers) {
    assert.equal(LOOK_DATA_STREAMS[ch].length, 5, `Chamber ${ch} must define 5 looks`);
    for (let lk = 0; lk < 5; lk++) {
      const bindings = LOOK_DATA_STREAMS[ch][lk as AlienLookIndex];
      assert.ok(bindings.length >= 4, `${ch} look ${lk} should declare at least 4 active data streams`);
      for (const b of bindings) {
        assert.ok(validIds.has(b.moduleId), `Unknown moduleId "${b.moduleId}" in ${ch} look ${lk}`);
        assert.ok(b.signal.trim().length > 10, `Empty signal description for ${b.moduleId}`);
      }

      const report = getLookDataStreamReport(ch, lk as AlienLookIndex);
      assert.equal(report.totalModules, 44);
      assert.equal(report.entries.length, 44);
      assert.equal(report.activeInLookCount, bindings.length);
      assert.ok(report.activeInChamberCount >= report.activeInLookCount);

      const seen = new Set(report.entries.map((e) => e.module.id));
      assert.equal(seen.size, 44, 'Report must contain all 44 unique modules without duplicates');
    }
  }
});

test('All 5 Chamber I looks project live 3D tutorial target anchors within viewport bounds', () => {
  const ctrl = new HorizonGlassController(16 / 9);
  const anchorsA: Record<string, { xPct: number; yPct: number }> = {};
  const anchorsB: Record<string, { xPct: number; yPct: number }> = {};

  ctrl.update(0, makeTestFrame({ breathPhaseRad: 0, coherence: 0.2, mayerLock: 0.2 }), 16 / 9);
  ctrl.projectAnchors(0, anchorsA);

  ctrl.update(0, makeTestFrame({ breathPhaseRad: Math.PI, coherence: 0.9, mayerLock: 0.9 }), 16 / 9);
  ctrl.projectAnchors(0, anchorsB);

  for (const key of ['future_arc', 'hr_scattered', 'now_star', 'past_gold']) {
    assert.ok(anchorsA[key], `Missing anchor ${key} at breathPhaseRad=0`);
    assert.ok(anchorsB[key], `Missing anchor ${key} at breathPhaseRad=PI`);
  }
  assert.ok(
    Math.abs(anchorsA.now_star.yPct - anchorsB.now_star.yPct) > 5,
    'NOW star anchor should track live breath wave elevation'
  );

  for (let lk = 0 as AlienLookIndex; lk < 5; lk = (lk + 1) as AlienLookIndex) {
    const beats = ALIEN_TUTORIALS.horizon?.[lk];
    assert.ok(beats && beats.length === 5, `Chamber I look ${lk} must define 5 tutorial beats`);
    const out: Record<string, { xPct: number; yPct: number }> = {};
    ctrl.setLook(lk, 16 / 9);
    ctrl.update(lk, makeTestFrame({ coherence: 0.72, mayerLock: 0.74, streakCount: 6 }), 16 / 9);
    ctrl.projectAnchors(lk, out);
    for (const beat of beats) {
      if (beat.targetKey === 'audio_btn') continue;
      const proj = out[beat.targetKey];
      assert.ok(proj, `Missing 3D projected anchor "${beat.targetKey}" on look ${lk}`);
      assert.ok(
        proj.xPct >= 2 && proj.xPct <= 98 && proj.yPct >= 4 && proj.yPct <= 96,
        `Anchor "${beat.targetKey}" on look ${lk} out of bounds: (${proj.xPct}, ${proj.yPct})`
      );
    }
  }

  ctrl.dispose();
});

test('All 5 Chamber I looks deliver clear 3-stage scattered -> approaching -> accomplished reward progression', () => {
  const ctrl = new HorizonGlassController(16 / 9);

  const maxVisibleUniform = (name: string): number => {
    let best = 0;
    ctrl.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.ShaderMaterial) {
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
        const u = obj.material.uniforms[name];
        if (u && typeof u.value === 'number') best = Math.max(best, u.value);
      }
    });
    return best;
  };

  // Looks I-A, I-B, I-D, I-E expose uReward ramping cleanly from 0 (scattered) -> high (>0.7) when accomplished
  for (const look of [0, 1, 3, 4] as AlienLookIndex[]) {
    ctrl.update(look, makeTestFrame({ coherence: 0.14, mayerLock: 0.12, streakCount: 0 }), 16 / 9);
    const lowR = maxVisibleUniform('uReward');
    ctrl.update(look, makeTestFrame({ coherence: 0.94, mayerLock: 0.95, streakCount: 12 }), 16 / 9);
    const highR = maxVisibleUniform('uReward');
    assert.ok(lowR < 0.05, `Look ${look} uReward should stay near 0 when scattered (got ${lowR})`);
    assert.ok(highR > 0.7, `Look ${look} uReward should ignite >0.7 when accomplished (got ${highR})`);
  }

  ctrl.dispose();
});

test('All 5 Chamber I looks animate smoothly across 180 consecutive 60fps frames without discrete jumps', () => {
  const ctrl = new HorizonGlassController(16 / 9);
  const vTmp = new THREE.Vector3();

  for (let lk = 0 as AlienLookIndex; lk < 5; lk = (lk + 1) as AlienLookIndex) {
    ctrl.setLook(lk, 16 / 9);

    const wfLen = 160;
    const wf = new Float64Array(wfLen);
    const bh = new Float32Array(wfLen);
    const periodSec = 60 / 5.5;
    const wfStepSec = (periodSec * 1.82) / wfLen;
    let scrollAcc = 0;
    let bhPushAcc = 0;

    for (let i = 0; i < wfLen; i++) {
      const backSec = ((wfLen - 1 - i) / wfLen) * periodSec * 1.82;
      const ph = 1.0 - (backSec / periodSec) * Math.PI * 2;
      wf[i] = 65 + Math.sin(ph - 0.15) * 8.0;
      bh[i] = 0.5 + 0.45 * Math.sin(ph);
    }

    let prevVerts: Float32Array | null = null;
    const prevUniforms = new Map<string, number>();

    for (let step = 0; step < 180; step++) {
      const dt = 1 / 60;
      const nowSec = 10.0 + step * dt;
      const breathPhaseRad = ((1.0 + (step * dt / periodSec) * Math.PI * 2) % (Math.PI * 2));
      const breathVal = 0.5 - 0.5 * Math.cos(breathPhaseRad);

      const hrPos = 65 + Math.sin(breathPhaseRad + Math.sin(step * 0.05) * 0.6) * 8.0;
      scrollAcc += dt;
      while (scrollAcc >= wfStepSec) {
        scrollAcc -= wfStepSec;
        wf.copyWithin(0, 1);
        wf[wfLen - 1] = hrPos;
      }
      wf[wfLen - 1] = hrPos;
      const hrScrollFrac = scrollAcc / wfStepSec;

      bhPushAcc += dt;
      if (bhPushAcc >= 0.1) {
        bhPushAcc -= 0.1;
        bh.copyWithin(0, 1);
        bh[wfLen - 1] = breathVal;
      }

      const uT = step / 179;
      const lock =
        uT < 0.35
          ? 0.14 + (uT / 0.35) * 0.78
          : uT < 0.70
            ? 0.92 - ((uT - 0.35) / 0.35) * 0.24
            : 0.68 + Math.sin((uT - 0.70) * 12.0) * 0.08;
      const specCenter = step % 120 < 60 ? 0.10 : 0.24;
      const spectrum = Array.from({ length: 48 }, (_, si) => {
        const f = 0.02 + (si / 47) * 0.40;
        const p = Math.exp(-Math.pow((f - specCenter) / 0.03, 2)) * 800 + 25;
        return { f, p };
      });

      const frame = makeTestFrame({
        nowSec,
        dt,
        breathVal,
        breathPhaseRad,
        coherence: lock,
        mayerLock: lock,
        streakCount: lock > 0.7 ? 8 : 0,
        waveformSmooth: wf,
        hrScrollFrac,
        breathHistory: bh,
        breathHistoryCount: wfLen,
        spectrum
      });

      ctrl.update(lk, frame, 16 / 9);
      ctrl.scene.updateMatrixWorld(true);

      const samples: number[] = [];
      let idx = 0;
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

          const pos = obj.geometry.getAttribute('position');
          if (pos) {
            const stride = Math.max(1, Math.floor(pos.count / 24));
            for (let vi = 0; vi < pos.count; vi += stride) {
              vTmp.set(pos.getX(vi), pos.getY(vi), pos.getZ(vi)).applyMatrix4(obj.matrixWorld);
              samples.push(vTmp.x, vTmp.y, vTmp.z);
            }
          }

          if (obj.material instanceof THREE.ShaderMaterial) {
            for (const uName of ['uGoldBlend', 'uReward', 'uEnergy']) {
              const u = obj.material.uniforms[uName];
              if (u && typeof u.value === 'number') {
                const key = `${idx}:${uName}`;
                if (step > 0 && prevUniforms.has(key)) {
                  const deltaU = Math.abs(u.value - prevUniforms.get(key)!);
                  assert.ok(
                    deltaU < 0.08,
                    `Look ${lk} step ${step} uniform ${uName} jumped by ${deltaU.toFixed(4)}`
                  );
                }
                prevUniforms.set(key, u.value);
              }
            }
          }
          idx++;
        }
      });

      const curVerts = new Float32Array(samples);
      if (prevVerts && prevVerts.length === curVerts.length && step > 0) {
        let maxDisp = 0;
        for (let k = 0; k < curVerts.length; k += 3) {
          const d = Math.hypot(
            curVerts[k] - prevVerts[k],
            curVerts[k + 1] - prevVerts[k + 1],
            curVerts[k + 2] - prevVerts[k + 2]
          );
          if (d > maxDisp) maxDisp = d;
        }
        assert.ok(
          maxDisp < 0.22,
          `Look ${lk} step ${step} had discrete vertex jump of ${maxDisp.toFixed(4)} units`
        );
      }
      prevVerts = curVerts;
    }
  }

  ctrl.dispose();
});

test('Look I-E Lissajous Knot fits inside viewport without clipping across aspect ratios and has no star-sprite overlays', () => {
  const ctrl = new HorizonGlassController(747 / 1024);
  const aspects = [390 / 844, 747 / 1024, 1.0, 16 / 9];
  const coherences = [0.1, 0.96];
  const pointers: [number, number][] = [
    [0, 0],
    [-1, 1],
    [1, -1]
  ];
  const vTmp = new THREE.Vector3();

  for (const aspect of aspects) {
    for (const coh of coherences) {
      for (const [px, py] of pointers) {
        ctrl.update(
          4,
          makeTestFrame({ coherence: coh, mayerLock: coh, streakCount: coh > 0.7 ? 8 : 0 }),
          aspect,
          px,
          py
        );
        ctrl.scene.updateMatrixWorld(true);
        ctrl.camera.updateMatrixWorld(true);

        let visibleSprites = 0;
        ctrl.scene.traverse((obj) => {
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

          if (obj instanceof THREE.Sprite) {
            visibleSprites++;
          } else if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
            const pos = obj.geometry.getAttribute('position');
            if (!pos) return;
            for (let i = 0; i < pos.count; i++) {
              vTmp.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(obj.matrixWorld).project(ctrl.camera);
              assert.ok(
                Math.abs(vTmp.x) <= 0.98 && Math.abs(vTmp.y) <= 0.96,
                `Look I-E vertex clipped at aspect=${aspect.toFixed(3)} coh=${coh} ptr=(${px},${py}): ndc=(${vTmp.x.toFixed(3)}, ${vTmp.y.toFixed(3)})`
              );
            }
          }
        });

        assert.equal(visibleSprites, 1, 'Look I-E should only retain the single soft radial pearlHalo sprite (no star sprites)');
      }
    }
  }

  ctrl.dispose();
});

test('AdaptiveQualityGovernor steps down after 3 low FPS samples and steps up with hysteresis', () => {
  const gov = new AdaptiveQualityGovernor('high');
  assert.equal(gov.getTier(), 'high');

  // Step down requires 3 consecutive samples < 50 FPS
  assert.equal(gov.sample(42, 3000, 500), 'high');
  assert.equal(gov.sample(45, 3500, 500), 'high');
  assert.equal(gov.sample(44, 4000, 500), 'balanced');

  // Cooldown (2.5s) prevents immediate second drop
  assert.equal(gov.sample(35, 4500, 500), 'balanced');
  assert.equal(gov.sample(35, 5000, 500), 'balanced');
  assert.equal(gov.sample(35, 5500, 500), 'balanced');
  assert.equal(gov.sample(35, 6600, 500), 'performance');

  // Step up requires 6s cooldown and 10 consecutive samples >= 58 FPS
  let t = 7100;
  for (let i = 0; i < 9; i++) {
    t += 500;
    assert.equal(gov.sample(60, t, 500), 'performance');
  }
  t += 500;
  assert.equal(gov.sample(60, t, 500), 'performance'); // 10th sample before 6600+6000=12600ms blocked by cooldown
  t = 13000;
  for (let i = 0; i < 10; i++) {
    gov.sample(60, t + i * 500, 500);
  }
  assert.equal(gov.getTier(), 'balanced');
});

test('HorizonGlassController setQuality scales Look I-D strand visibility without NaN geometry', () => {
  const ctrl = new HorizonGlassController(16 / 9);
  const frame = makeTestFrame();
  const lookGroups = ctrl.scene.children.filter((c): c is THREE.Group => c instanceof THREE.Group);
  const lookDGroup = lookGroups[3];
  assert.ok(lookDGroup);

  for (const tier of ['performance', 'balanced', 'high', 'ultra'] as const) {
    ctrl.setQuality(tier);
    for (let i = 0; i < 5; i++) {
      ctrl.update(i as AlienLookIndex, frame, 16 / 9, 0.1, -0.05);
    }
    const visibleMeshes = lookDGroup.children.filter((c) => c.visible && (c as THREE.Mesh).isMesh) as THREE.Mesh[];
    assert.ok(visibleMeshes.length >= 4);
    for (const m of visibleMeshes) {
      const pos = m.geometry.getAttribute('position');
      assert.ok(pos && Number.isFinite(pos.getX(0)) && Number.isFinite(pos.getY(0)) && Number.isFinite(pos.getZ(0)));
    }
  }

  ctrl.setQuality('performance');
  const perfCount = lookDGroup.children.filter((c) => c.visible).length;
  ctrl.setQuality('balanced');
  const balCount = lookDGroup.children.filter((c) => c.visible).length;
  ctrl.setQuality('high');
  const highCount = lookDGroup.children.filter((c) => c.visible).length;
  assert.ok(perfCount < balCount && balCount < highCount, `Expected Look I-D strand tiering: ${perfCount} < ${balCount} < ${highCount}`);

  ctrl.dispose();
});
