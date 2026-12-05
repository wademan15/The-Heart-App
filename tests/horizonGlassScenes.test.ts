import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  ALIEN_CHAMBERS,
  DEFAULT_HORIZON_1A_TUNING,
  resolveAlienQuality,
  type AlienChamberId,
  type AlienLookIndex,
  type AlienRenderFrame
} from '../components/alien/alienTypes.ts';
import { HorizonGlassController } from '../components/alien/horizonGlassScenes.ts';
import { getLookDataStreamReport, LOOK_DATA_STREAMS } from '../components/alien/alienDataStreams.ts';
import { getTutorialForLook } from '../components/alien/alienTutorialData.ts';
import { evaluateHorizonAudioState } from '../services/alienAudioEngine.ts';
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

  // Look I-A: uGoldMix on smoked glass warms strongly from cool cyan/sapphire (~0.16) to molten gold (~0.82)
  ctrl.update(0, makeTestFrame({ coherence: 0.1, mayerLock: 0.1 }), 16 / 9);
  const iaLowMix = Math.max(...collectUniforms('uGoldMix'));
  ctrl.update(0, makeTestFrame({ coherence: 0.94, mayerLock: 0.95 }), 16 / 9);
  const iaHighMix = Math.max(...collectUniforms('uGoldMix'));
  assert.ok(iaHighMix - iaLowMix > 0.5, `Look 0 uGoldMix should warm sapphire->gold (${iaLowMix} vs ${iaHighMix})`);

  // Look I-E: uGoldBlend transitions from cool cyan (~0) to molten gold (~1)
  ctrl.update(4, makeTestFrame({ coherence: 0.1, mayerLock: 0.1 }), 16 / 9);
  const ieLowMax = Math.max(...collectUniforms('uGoldBlend'));
  ctrl.update(4, makeTestFrame({ coherence: 0.94, mayerLock: 0.95 }), 16 / 9);
  const ieHighMax = Math.max(...collectUniforms('uGoldBlend'));
  assert.ok(ieHighMax - ieLowMax > 0.7, `Look 4 uGoldBlend should span cyan->gold (${ieLowMax} vs ${ieHighMax})`);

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

test('I-A 4-stage rolling gold history & pastGoldOverride drive aGoldHist cleanly', () => {
  const ctrl = new HorizonGlassController(16 / 9);

  const avgGoldHist = (): number => {
    let sum = 0;
    let cnt = 0;
    ctrl.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.visible && obj.material instanceof THREE.ShaderMaterial) {
        if (obj.material.uniforms.uUseVertexGold?.value > 0.5) {
          const attr = obj.geometry.getAttribute('aGoldHist');
          if (attr) {
            for (let i = 0; i < attr.count; i += Math.max(1, Math.floor(attr.count / 120))) {
              sum += attr.getX(i);
              cnt++;
            }
          }
        }
      }
    });
    return cnt > 0 ? sum / cnt : 0;
  };

  ctrl.update(0, makeTestFrame({ coherence: 0.14, mayerLock: 0.12, pastGoldOverride: 0 }), 16 / 9);
  const lowGold = avgGoldHist();
  ctrl.update(0, makeTestFrame({ coherence: 0.94, mayerLock: 0.95, pastGoldOverride: 1 }), 16 / 9);
  const fullGold = avgGoldHist();
  assert.ok(lowGold < 0.05, `Stage 1 scattered should have near-zero gold history (${lowGold})`);
  assert.ok(fullGold > 0.95, `Stage 4 transmuted should saturate past gold history (${fullGold})`);

  // Verify sustained high lock accumulates molten gold backward without overrides
  const liveCtrl = new HorizonGlassController(16 / 9);
  liveCtrl.update(0, makeTestFrame({ coherence: 0.25, mayerLock: 0.25 }), 16 / 9);
  const readLiveAvg = () => {
    let s = 0;
    let n = 0;
    liveCtrl.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.ShaderMaterial && obj.material.uniforms.uUseVertexGold?.value > 0.5) {
        const attr = obj.geometry.getAttribute('aGoldHist');
        if (attr) {
          for (let i = 0; i < attr.count; i += Math.max(1, Math.floor(attr.count / 120))) {
            s += attr.getX(i);
            n++;
          }
        }
      }
    });
    return n > 0 ? s / n : 0;
  };
  const initialLow = readLiveAvg();
  for (let step = 0; step < 25; step++) {
    liveCtrl.update(
      0,
      makeTestFrame({ nowSec: 12.5 + step * 0.1, dt: 0.1, coherence: 0.94, mayerLock: 0.95 }),
      16 / 9
    );
  }
  const sustainedGold = readLiveAvg();
  assert.ok(
    sustainedGold > initialLow + 0.45,
    `Sustained lock should pour gold backward (${initialLow.toFixed(2)} -> ${sustainedGold.toFixed(2)})`
  );

  liveCtrl.dispose();
  ctrl.dispose();
});

test('evaluateHorizonAudioState enforces ignition hysteresis and mono-safe midrange harmonics', () => {
  const pre = evaluateHorizonAudioState(0.77, false, 0.5);
  assert.equal(pre.ignited, false);
  assert.equal(pre.justIgnited, false);

  const hit = evaluateHorizonAudioState(0.8, false, 0.8);
  assert.equal(hit.ignited, true);
  assert.equal(hit.justIgnited, true);

  const hold = evaluateHorizonAudioState(0.65, true, 0.4);
  assert.equal(hold.ignited, true);
  assert.equal(hold.justIgnited, false);

  const drop = evaluateHorizonAudioState(0.6, true, 0.4);
  assert.equal(drop.ignited, false);

  // Midrange harmonics for phone/laptop speaker audibility (136.1 Hz * 2..4.5 = 272..612 Hz)
  assert.deepEqual(hit.ratios, [1.0, 2.0, 3.0, 4.0, 4.5]);
  assert.ok(hit.lpfHz > 1200, `Locked LPF should open bright (> 1200 Hz), got ${hit.lpfHz}`);
  assert.ok(pre.lpfHz < hit.lpfHz, 'LPF brightness should increase with coherence');
  const exhaleState = evaluateHorizonAudioState(0.9, true, 0.05);
  const inhaleState = evaluateHorizonAudioState(0.9, true, 0.95);
  assert.ok(inhaleState.noiseFreqHz > exhaleState.noiseFreqHz, 'Breath noise center frequency rises on inhale');
  assert.ok(inhaleState.padBreathGain > exhaleState.padBreathGain, 'Pad gain swells subtly on inhale');
});

test('Chamber I-A Alien-to-English visual tutorial defines 5 valid cinematic beats', () => {
  const beats = getTutorialForLook('horizon', 0);
  const validTargets = new Set(['future_arc', 'hr_scattered', 'now_star', 'past_gold', 'audio_btn']);
  assert.ok(beats && beats.length === 5, 'I-A should provide 5 tutorial beats');
  for (const beat of beats!) {
    assert.ok(validTargets.has(beat.targetKey), `Invalid targetKey ${beat.targetKey}`);
    assert.ok(beat.alienGlyphs.trim().length >= 3);
    assert.ok(beat.decodedText.trim().length > 15);
    assert.ok(beat.tagDesktop.xPct >= 10 && beat.tagDesktop.xPct <= 90);
    assert.ok(beat.tagDesktop.yPct >= 10 && beat.tagDesktop.yPct <= 92);
    assert.ok(beat.tagMobile.xPct >= 10 && beat.tagMobile.xPct <= 90);
    assert.ok(beat.tagMobile.yPct >= 10 && beat.tagMobile.yPct <= 92);
    assert.ok(beat.anchorDesktop.xPct >= 0 && beat.anchorDesktop.xPct <= 100);
    assert.ok(beat.anchorDesktop.yPct >= 0 && beat.anchorDesktop.yPct <= 100);
    assert.ok(beat.anchorMobile.xPct >= 0 && beat.anchorMobile.xPct <= 100);
    assert.ok(beat.anchorMobile.yPct >= 0 && beat.anchorMobile.yPct <= 100);
  }
});

test('I-A C2 smin SDF curve texture packs finite telemetry, collapses crossing Z-planes, propagates tuning, and tracks breath', () => {
  const ctrl = new HorizonGlassController(1.0);

  const findSdfUniforms = () => {
    let backUniforms: Record<string, THREE.IUniform> | null = null;
    let frontUniforms: Record<string, THREE.IUniform> | null = null;
    let filUniforms: Record<string, THREE.IUniform> | null = null;
    let baoUniforms: Record<string, THREE.IUniform> | null = null;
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
        const u = obj.material.uniforms;
        if (u.uPlasmaSpillReach) backUniforms = u;
        else if (u.uStripBoost && u.uMeniscusWidth) frontUniforms = u;
        else if (u.uFlowSpeed && u.uPhaseOff) filUniforms = u;
        else if (u.uBaoIntensity) baoUniforms = u;
      }
    });
    return { backUniforms, frontUniforms, filUniforms, baoUniforms };
  };

  // Scattered crossing waveform: verify finite 3-row curveData, Row 2 envelope bounds & Z-collapse at XY crossing
  const wfScat = new Float64Array(160);
  for (let i = 0; i < wfScat.length; i++) wfScat[i] = 68 + Math.sin(i * 0.45) * 14;
  ctrl.update(0, makeTestFrame({ coherence: 0.12, mayerLock: 0.10, waveformSmooth: wfScat }), 1.0);

  const { backUniforms, frontUniforms, filUniforms, baoUniforms } = findSdfUniforms();
  assert.ok(
    backUniforms && frontUniforms && filUniforms && baoUniforms,
    'Look I-A SDF, Birkeland filaments, and Superfluid BAO shaders must be mounted'
  );

  const tex = backUniforms!.uCurveTex.value as THREE.DataTexture;
  assert.ok(tex instanceof THREE.DataTexture);
  const w = tex.image.width;
  const h = tex.image.height;
  assert.equal(h, 3, 'curveTex must pack 3 rows (Breath, Heart, Conservative Envelope)');
  const data = tex.image.data as Float32Array;
  assert.equal(data.length, w * 3 * 4);
  for (let i = 0; i < data.length; i++) {
    assert.ok(Number.isFinite(data[i]), `curveData[${i}] must be finite`);
  }

  // Row 2 envelope must strictly enclose combined sky bounds (R,G) and Heart spill bounds (B,A)
  for (let i = 0; i < w; i++) {
    const by = data[i * 4];
    const rB = data[i * 4 + 2];
    const hy = data[(w + i) * 4];
    const rH = data[(w + i) * 4 + 2];
    const envMinYAll = data[(w * 2 + i) * 4];
    const envMaxYAll = data[(w * 2 + i) * 4 + 1];
    const envMinYH = data[(w * 2 + i) * 4 + 2];
    const envMaxYH = data[(w * 2 + i) * 4 + 3];
    assert.ok(envMinYAll <= Math.min(by - rB, hy - rH), `Row 2 envMinYAll[${i}] must bound curves`);
    assert.ok(envMaxYAll >= Math.max(by + rB, hy + rH), `Row 2 envMaxYAll[${i}] must bound curves`);
    assert.ok(envMinYH <= hy - rH, `Row 2 envMinYH[${i}] must bound Heart`);
    assert.ok(envMaxYH >= hy + rH, `Row 2 envMaxYH[${i}] must bound Heart`);
  }

  let crossingZDiffSum = 0;
  let crossingCount = 0;
  let farZDiffSum = 0;
  let farCount = 0;
  for (let i = 8; i < w - 16; i++) {
    const by = data[i * 4];
    const bz = data[i * 4 + 1];
    const hy = data[(w + i) * 4];
    const hz = data[(w + i) * 4 + 1];
    const sep = Math.abs(hy - by);
    if (sep < 0.14) {
      crossingZDiffSum += Math.abs(bz - hz);
      crossingCount++;
    } else if (sep > 1.05) {
      farZDiffSum += Math.abs(bz - hz);
      farCount++;
    }
  }
  if (crossingCount > 0) {
    assert.ok(
      crossingZDiffSum / crossingCount < 0.08,
      `Scattered XY crossing segments must collapse Z-planes cleanly (${(crossingZDiffSum / crossingCount).toFixed(3)})`
    );
  }
  if (farCount > 0 && crossingCount > 0) {
    assert.ok(
      farZDiffSum / farCount > crossingZDiffSum / crossingCount,
      'Far separated segments retain subtle Z depth relative to crossing merges'
    );
  }

  // Verify custom look1ATuning (including BAO & Perfect Damping Well sliders) + adaptive quality tiers
  const customTuning = {
    ...DEFAULT_HORIZON_1A_TUNING,
    meniscusWidth: 0.77,
    plasmaSpillReach: 1.35,
    plasmaDensity: 1.25,
    glassRimIntensity: 1.64,
    filamentFlowSpeed: 8.6,
    baoIntensity: 1.32,
    baoWaveSpeed: 1.75,
    starGravityWell: 1.25,
    phiDampingDepth: 1.15,
    coriolisSpiral: 1.05
  };
  ctrl.update(0, makeTestFrame({ coherence: 0.94, mayerLock: 0.95, pastGoldOverride: 0.42, look1ATuning: customTuning }), 1.0);
  assert.ok(Math.abs(backUniforms!.uMeniscusWidth.value - 0.77) < 1e-4);
  assert.ok(Math.abs(frontUniforms!.uMeniscusWidth.value - 0.77) < 1e-4);
  assert.ok(Math.abs(backUniforms!.uPlasmaSpillReach.value - 1.35) < 1e-4);
  assert.ok(backUniforms!.uPlasmaDensity.value >= 1.24);
  assert.ok(Math.abs(frontUniforms!.uRimBoost.value - 1.64) < 1e-4);
  assert.ok(Math.abs(filUniforms!.uFlowSpeed.value - 8.6) < 1e-4);
  assert.ok(Math.abs(baoUniforms!.uBaoIntensity.value - 1.32) < 1e-4);
  assert.ok(Math.abs(baoUniforms!.uBaoSpeed.value - 1.75) < 1e-4);
  assert.ok(Math.abs(baoUniforms!.uWellStrength.value - 1.25) < 1e-4);
  assert.ok(Math.abs(baoUniforms!.uPhiDamping.value - 1.15) < 1e-4);
  assert.ok(Math.abs(baoUniforms!.uCoriolisSpiral.value - 1.05) < 1e-4);
  assert.ok(
    Number.isFinite(baoUniforms!.uWellCapture.value) && baoUniforms!.uWellCapture.value >= 0,
    'uWellCapture must be finite and non-negative'
  );
  assert.ok(baoUniforms!.uIgnitionShock.value > 0.4, 'Stage 3 ignited override must emit BAO shockfront');

  // Perfect Damping Well behavior: scattered deflects at outer Phi barrier vs locked capture inside inner well
  const innerStart = Math.floor(w * 0.78);
  const measureInnerSep = () => {
    let sum = 0;
    let cnt = 0;
    for (let i = innerStart; i < w - 1; i++) {
      sum += Math.abs(data[(w + i) * 4] - data[i * 4]);
      cnt++;
    }
    return sum / Math.max(1, cnt);
  };
  ctrl.update(0, makeTestFrame({ coherence: 0.12, mayerLock: 0.10, waveformSmooth: wfScat }), 1.0);
  const scatteredInnerSep = measureInnerSep();
  ctrl.update(0, makeTestFrame({ coherence: 0.94, mayerLock: 0.95, waveformSmooth: wfScat }), 1.0);
  const lockedInnerSep = measureInnerSep();
  assert.ok(
    lockedInnerSep < scatteredInnerSep,
    `Locked inner-well separation (${lockedInnerSep.toFixed(4)}) must be strictly smaller than scattered outer-barrier deflection (${scatteredInnerSep.toFixed(4)})`
  );

  // Zero-NaN invariant at extreme gravity/damping tuning bounds
  for (const extreme of [
    { ...DEFAULT_HORIZON_1A_TUNING, starGravityWell: 0, phiDampingDepth: 0, coriolisSpiral: 0 },
    { ...DEFAULT_HORIZON_1A_TUNING, starGravityWell: 1.6, phiDampingDepth: 1.5, coriolisSpiral: 1.4 }
  ]) {
    ctrl.update(0, makeTestFrame({ coherence: 0.12, mayerLock: 0.10, waveformSmooth: wfScat, look1ATuning: extreme }), 1.0);
    for (let i = 0; i < data.length; i++) {
      assert.ok(Number.isFinite(data[i]), `Extreme well tuning produced non-finite curveData[${i}]`);
    }
  }

  ctrl.setQuality('performance');
  assert.equal(frontUniforms!.uMarchSteps.value, 20);
  assert.equal(backUniforms!.uPlasmaSamples.value, 3);
  assert.equal(frontUniforms!.uQualityTier.value, 0);
  assert.equal(backUniforms!.uQualityTier.value, 0);
  ctrl.setQuality('balanced');
  assert.equal(frontUniforms!.uQualityTier.value, 1);
  ctrl.setQuality('high');
  assert.equal(frontUniforms!.uQualityTier.value, 2);
  ctrl.setQuality('ultra');
  assert.equal(frontUniforms!.uMarchSteps.value, 48);
  assert.equal(backUniforms!.uPlasmaSamples.value, 6);
  assert.equal(frontUniforms!.uQualityTier.value, 3);
  assert.equal(backUniforms!.uQualityTier.value, 3);
  assert.equal(resolveAlienQuality('performance'), 'performance');
  assert.ok(['balanced', 'high'].includes(resolveAlienQuality('auto')));

  // Verify live 3D projection tracks NOW mouth vertically while the Cinematic 3D Black Hole stays STATIONARY
  const outTrough: Record<string, { xPct: number; yPct: number }> = {};
  ctrl.update(0, makeTestFrame({ breathPhaseRad: 0.0, coherence: 0.88, mayerLock: 0.9 }), 1.0);
  ctrl.projectAnchors(0, outTrough);
  const bhTroughX = baoUniforms!.uOrigin.value.x;
  const bhTroughY = baoUniforms!.uOrigin.value.y;
  const bhTroughZ = baoUniforms!.uOriginZ.value;

  const outPeak: Record<string, { xPct: number; yPct: number }> = {};
  ctrl.update(0, makeTestFrame({ breathPhaseRad: Math.PI, coherence: 0.88, mayerLock: 0.9 }), 1.0);
  ctrl.projectAnchors(0, outPeak);
  const bhPeakX = baoUniforms!.uOrigin.value.x;
  const bhPeakY = baoUniforms!.uOrigin.value.y;
  const bhPeakZ = baoUniforms!.uOriginZ.value;

  for (const key of ['future_arc', 'hr_scattered', 'now_star', 'past_gold']) {
    assert.ok(Number.isFinite(outPeak[key]?.xPct) && Number.isFinite(outPeak[key]?.yPct));
    assert.ok(outPeak[key].xPct >= 2 && outPeak[key].xPct <= 98);
  }
  assert.ok(
    outPeak.now_star.yPct < outTrough.now_star.yPct - 15,
    `Peak inhale NOW yPct (${outPeak.now_star.yPct}) should sit higher on screen than exhale trough (${outTrough.now_star.yPct})`
  );
  assert.ok(
    Math.abs(bhPeakX - bhTroughX) < 1e-5 &&
      Math.abs(bhPeakY - bhTroughY) < 1e-5 &&
      Math.abs(bhPeakZ - bhTroughZ) < 1e-5,
    `Cinematic 3D Black Hole must stay stationary across inhale/exhale (trough=(${bhTroughX},${bhTroughY},${bhTroughZ}), peak=(${bhPeakX},${bhPeakY},${bhPeakZ}))`
  );
  assert.equal(baoUniforms!.uQualityTier.value, 3, 'Ultra quality syncs Schwarzschild RK4 uQualityTier');

  // Portrait mobile aspect projection check (Cinematic 3D default + Classic Flat toggle)
  const outMobile: Record<string, { xPct: number; yPct: number }> = {};
  ctrl.update(0, makeTestFrame({ breathPhaseRad: Math.PI * 0.5 }), 9 / 16);
  ctrl.projectAnchors(0, outMobile);
  assert.ok(outMobile.now_star.xPct > 50 && outMobile.now_star.xPct < 90, `Mobile now_star.xPct=${outMobile.now_star.xPct}`);
  assert.ok(Number.isFinite(baoUniforms!.uOriginZ.value) && baoUniforms!.uOriginZ.value < 0, 'Cinematic 3D projects stationary Black Hole deeper into -Z');

  // Classic Flat toggle restores zero-Z depth and gallery front-on framing
  const outClassic: Record<string, { xPct: number; yPct: number }> = {};
  ctrl.update(
    0,
    makeTestFrame({
      breathPhaseRad: Math.PI * 0.5,
      look1ATuning: { ...DEFAULT_HORIZON_1A_TUNING, cinematicPerspective: 0 }
    }),
    16 / 9
  );
  ctrl.projectAnchors(0, outClassic);
  assert.ok(Math.abs(baoUniforms!.uOriginZ.value) < 1e-4, 'Classic Flat places NOW at z = 0');
  assert.ok(outClassic.now_star.xPct >= 55 && outClassic.now_star.xPct <= 85);

  ctrl.dispose();
});
