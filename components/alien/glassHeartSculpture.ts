/**
 * The full glass heart as one object: the hero of III-A and III-E. It lives apart from the React
 * stage so the same sculpture can be driven by the app, a test, or a preview.
 */

import * as THREE from 'three';
import {
  createBiventricularStructures,
  createDtMriTractographyGeometry,
  updateDtMriTractsInPlace,
  updatePurkinjeConductionInPlace
} from '../modules/hvmb/hvmbAnatomy.ts';
import type { AlienRenderFrame } from './alienTypes.ts';
import {
  create3DDoubleTorusField,
  createCoronaryFiligree,
  createMoltenAorticGlow,
  createMoltenBuckbergHelix,
  createSmokedBackWallMaterial,
  createSmokedObsidianShaderMaterial,
  createVesselRimCollars,
  updateMoltenAorticGlow,
  updateMoltenBuckbergHelix
} from './glassHeartAnatomy.ts';
import {
  TAU, clamp, createGlassTextures, createLivingAir, createLivingTracker, glassTube, goldTint, grains, hairline, lightGrains
} from './livingGlassKit.ts';
import { buildSeamlessConceptCHeartMesh } from './smokedHeartSdf.ts';

export type GlassHeartMode = 'aorta' | 'torus';

const QRS_END = 0.11;
const PHASE = { ivcEnd: 0.16, ejectEnd: 0.44, ivrEnd: 0.56 };

/** Where the heart is in its squeeze and release, from the progress through one beat. */
export function systolicEnvelope(phase: number): number {
  if (phase < PHASE.ivcEnd) return 0.25 * (phase / PHASE.ivcEnd);
  if (phase < PHASE.ejectEnd) return 0.25 + 0.75 * Math.sin(((phase - PHASE.ivcEnd) / (PHASE.ejectEnd - PHASE.ivcEnd)) * Math.PI * 0.68);
  if (phase < PHASE.ivrEnd) return (1 - (phase - PHASE.ejectEnd) / (PHASE.ivrEnd - PHASE.ejectEnd)) * 0.84;
  return 0.03 * Math.sin(phase * TAU);
}

/** The heart's field as light that streams along a double torus, up through the heart and around it. */
function fieldStream() {
  return grains(
    15000, { uStill: { value: 0 } }, 'uniform float uStill;',
    /* glsl */ `
      float strand = floor(aRnd.x * 96.0);
      float phi = strand / 96.0 * 6.28318;
      float shell = 0.62 + fract(strand * 0.618) * 0.46;
      float u = (aRnd.y + uT * 0.022) * 6.28318;
      float rough = (1.0 - uStill) * 0.22;
      float tube = 1.52 * shell * (0.94 + uBreath * 0.12) + sin(u * 3.0 + phi * 5.0 + uT * 0.5) * rough;
      float R = 2.05;
      float v = phi + u * 1.5 + uT * 0.05;
      float rad = R + tube * cos(u);
      p = vec3(rad * cos(v), tube * sin(u) * 0.98, rad * sin(v));
      float surge = 0.0;
      for (int i = 0; i < 5; i++) { float d = length(p) - uAges[i] * 1.7; surge += exp(-d * d * 4.0) * exp(-uAges[i] * 0.55); }
      float inner = exp(-max(0.0, rad - 0.45) * 0.9);
      size = 0.42 + aRnd.w * aRnd.w * 0.75 + surge * 0.25;
      vColor = mix(mix(SAPPHIRE, ICE, inner), mix(MOLTEN, CHAMPAGNE, inner), clamp(uGold * 1.25 - aRnd.z * 0.25, 0.0, 1.0));
      vAlpha = 0.20 + inner * 0.34 + surge * 0.55;
    `
  );
}

export function createGlassHeartSculpture(resolution = 74, coarse = false) {
  const root = new THREE.Group();

  const hemi = new THREE.HemisphereLight(0xdbeafe, 0x050914, 0.55);
  const keyLeft = new THREE.DirectionalLight(0xf1f7ff, 2.4);
  keyLeft.position.set(-5.5, 4.0, 5.0);
  const keyRight = new THREE.DirectionalLight(0xe0efff, 1.8);
  keyRight.position.set(5.5, 2.5, 4.5);
  const warm = new THREE.PointLight(0xfbbf24, 3.2, 6.0, 1.8);
  warm.position.set(0.08, -0.35, 0.35);
  root.add(hemi, keyLeft, keyRight, warm);

  const heart = new THREE.Group();
  root.add(heart);
  const mesh = buildSeamlessConceptCHeartMesh(resolution);
  const backMat = createSmokedBackWallMaterial();
  const back = new THREE.Mesh(mesh.geometry, backMat);
  back.renderOrder = 1;
  const helix = createMoltenBuckbergHelix();
  const aortic = createMoltenAorticGlow();
  const frontMat = createSmokedObsidianShaderMaterial();
  const front = new THREE.Mesh(mesh.geometry, frontMat);
  front.renderOrder = 5;
  const collars = createVesselRimCollars();
  const coronaries = createCoronaryFiligree();
  heart.add(back, helix.mesh, helix.auraMesh, aortic.group, front, collars.group, coronaries.group);

  const tex = createGlassTextures();
  const air = createLivingAir(tex);
  root.add(air.group);
  const track = createLivingTracker();

  // The person's own heart rate, wrapped around the heart as a ring of glass
  const rhythm = glassTube(200, true, { comet: true, floor: 0.34, sharpness: 1.2, radial: 18 });
  root.add(rhythm.group);
  const lines = [0.22, 0.44].map((d, i) => {
    const h = hairline(1, 0.2 - i * 0.07);
    h.rotation.x = -Math.PI / 2;
    root.add(h);
    return { h, d };
  });

  let field: ReturnType<typeof fieldStream> | null = null;
  const loom = create3DDoubleTorusField();
  loom.equatorialRing.visible = loom.equatorialHalo.visible = loom.polarLeft.visible = loom.polarRight.visible = false;
  root.add(loom.group);
  const loomMat = loom.lines.material as THREE.LineBasicMaterial;

  let fibers: { tracts: ReturnType<typeof createDtMriTractographyGeometry>; mat: THREE.LineBasicMaterial; lines: THREE.LineSegments; bi: ReturnType<typeof createBiventricularStructures> } | null = null;
  const ensureFibers = () => {
    if (fibers) return fibers;
    const tracts = createDtMriTractographyGeometry();
    const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const fl = new THREE.LineSegments(tracts.geometry, mat);
    fl.renderOrder = 3;
    const bi = createBiventricularStructures(coarse);
    for (const part of [bi.vesselsGroup, bi.septumMesh, bi.lvMesh, bi.rvMesh]) part.visible = false;
    for (const part of [fl, bi.anatomyGroup]) {
      part.scale.set(0.86, 0.88, 0.86);
      part.position.set(0, -0.10, 0.02);
      heart.add(part);
    }
    fibers = { tracts, mat, lines: fl, bi };
    return fibers;
  };

  let unfold = 0;
  let weave = 0;
  const update = (
    f: AlienRenderFrame,
    opts: { mode: GlassHeartMode; dt: number; aspect: number; unfoldHelix?: boolean; emphasizeFibers?: boolean }
  ) => {
    const L = track(f);
    const torus = opts.mode === 'torus';
    const still = clamp(f.stillness, 0.1, 1);
    unfold += ((opts.unfoldHelix ? 1 : 0) - unfold) * (1 - Math.exp(-opts.dt * 4.2));
    weave += ((opts.emphasizeFibers ? 1 : 0) - weave) * (1 - Math.exp(-opts.dt * 5));
    const env = systolicEnvelope(f.beatPhase);
    const twist = ((clamp(f.hvmbTwistDeg || 15, 6, 26) * Math.PI) / 180) * env;
    updateMoltenBuckbergHelix(helix, unfold, twist, env, f.beatPhase, f.beatPulse, f.nowSec, L.gold);

    const shell = clamp(1 - unfold * 1.45, 0, 1);
    const shown = shell > 0.02;
    for (const part of [front, back, collars.group, aortic.group, coronaries.group]) part.visible = shown;
    if (shown) {
      for (const m of [frontMat, backMat]) {
        m.uniforms.uPulse.value = f.beatPulse;
        m.uniforms.uOpacity.value = shell;
        m.uniforms.uNetTwistRad.value = twist;
        m.uniforms.uSystolicEnv.value = env;
      }
      collars.lipMats.forEach((m) => { m.uniforms.uOpacity.value = shell; });
      updateMoltenAorticGlow(aortic, f.beatPhase, f.beatPulse, shell, L.gold);
      coronaries.material.uniforms.uOpacity.value = 0.95 * shell;
      coronaries.material.uniforms.uPulse.value = f.beatPulse;
      coronaries.material.uniforms.uGoldBlend.value = L.gold;
    }

    const fiberVis = weave * shell;
    if (opts.emphasizeFibers || fibers) {
      const fb = ensureFibers();
      fb.lines.visible = fb.bi.anatomyGroup.visible = fiberVis > 0.02;
      if (fiberVis > 0.02) {
        updateDtMriTractsInPlace(fb.tracts, twist, env);
        updatePurkinjeConductionInPlace(fb.bi.purkinjeLines, fb.bi.purkinjeOrder, f.beatPhase, QRS_END);
        fb.mat.opacity = 0.58 * fiberVis;
        fb.bi.purkinjeMat.opacity = (0.65 + f.beatPulse * 0.35) * fiberVis;
      }
    }

    const narrow = opts.aspect < 0.85;
    const size = (torus ? 0.92 : 0.95) * (1 - unfold * (narrow ? 0.32 : 0.14)) * (1 + (L.breath - 0.5) * 0.05);
    heart.scale.setScalar(size);
    heart.position.y = torus ? -0.10 : 0.12;
    warm.intensity = 2.6 + f.beatPulse * 2.4;
    goldTint(warm.color, L.gold);

    loom.group.visible = torus;
    if (torus) {
      field ??= fieldStream();
      if (!field.points.parent) root.add(field.points);
      lightGrains(field.uniforms, L);
      field.uniforms.uStill.value = still;
      loom.lines.rotation.y = f.nowSec * 0.05;
      loom.lines.scale.setScalar(0.94 + L.breath * 0.05);
      goldTint(loomMat.color, L.gold);
      loomMat.opacity = 0.016 + L.gold * 0.012;
    }
    if (field) field.points.visible = torus;

    const R = torus ? 3.75 : 1.62;
    const y0 = torus ? 0 : -1.36;
    const flat = 1 + (L.breath - 0.5) * 0.08;
    rhythm.shape(
      (u, o) => {
        const a = u * TAU + 0.9;
        o.set(Math.cos(a) * R * flat, y0 + L.loopWave(u) * (torus ? 0.16 : 0.13), Math.sin(a) * R * flat);
      },
      () => (torus ? 0.10 : 0.075), () => (torus ? 0.042 : 0.032)
    );
    rhythm.light(L, { head: 0.9 });
    for (const { h, d } of lines) {
      h.position.y = y0;
      h.scale.setScalar((R + d) * flat);
      goldTint(h.material.color, L.gold);
    }
    air.update(L, 0, 0, 0);
  };

  return {
    root, update,
    dispose: () => { tex.star.dispose(); tex.gold.dispose(); tex.cyan.dispose(); }
  };
}

/** The framing each view of the heart opens on. */
export function heartCamera(mode: GlassHeartMode, width: number, height: number) {
  const aspect = Math.max(0.45, width / Math.max(1, height));
  if (mode === 'torus') {
    const d = aspect < 1.0 ? 11.4 / Math.max(0.56, aspect * 1.08) : 9.8;
    return { pos: new THREE.Vector3(0.35, 2.7, d), target: new THREE.Vector3(0, 0.02, 0) };
  }
  const d = aspect < 0.85 ? 7.6 / Math.max(0.56, aspect * 1.15) : 7.0;
  return { pos: new THREE.Vector3(0.14, 0.72, d), target: new THREE.Vector3(0.02, 0.16, 0) };
}
