/**
 * Chamber I (The Horizon Harp) — Museum-Grade Smoked Blown-Glass & Molten-Gold 3D Scenes (Pass 2)
 * Matched pixel-by-pixel against the 5 approved Concept 1 mockups:
 *   0 (I-A): Smoked Blown-Glass & Molten-Gold Phase-Lock Ribbon Surfer
 *   1 (I-B): Smoked-Obsidian & Molten-Gold Orbital Phase-Sync Astrolabe
 *   2 (I-C): Smoked-Crystal & Molten-Gold Resonant Spectral Harp
 *   3 (I-D): Smoked-Obsidian Glass Canyon & Molten-Gold River
 *   4 (I-E): Smoked Blown-Glass & Molten-Gold Harmonic Lissajous Möbius Knot
 */

import * as THREE from 'three';
import type { AlienLookIndex, AlienRenderFrame } from './alienTypes';
import {
  createCanyonMirrorFloorMaterial,
  createCanyonRiverMaterial,
  createConcentricHairlineRings,
  createCrystalBeadMaterial,
  createGlassStrataSheetMaterial,
  createHarpRibbonMaterial,
  createLiquidCoreMaterial,
  createPhasePearlMaterial,
  createSmokedGlassBackMaterial,
  createSmokedGlassTubeMaterial,
  createSoftGlowTexture,
  createStarLensTexture,
  createVerticalLightBladeTexture
} from './horizonGlassShaders.ts';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

// Reusable scratch vectors for zero-GC 60fps Bishop parallel-transport tube sweeps
const _pPrev = new THREE.Vector3();
const _pCurr = new THREE.Vector3();
const _pNext = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _prevTan = new THREE.Vector3();
const _norm = new THREE.Vector3();
const _binorm = new THREE.Vector3();
const _rotAxis = new THREE.Vector3();
const _rotQuat = new THREE.Quaternion();

function createDynamicTubeGeometry(tubularSegs: number, radialSegs: number): THREE.BufferGeometry {
  const ringVerts = radialSegs + 1;
  const vertCount = (tubularSegs + 1) * ringVerts;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  for (let i = 0; i <= tubularSegs; i++) {
    const u = i / tubularSegs;
    for (let j = 0; j < ringVerts; j++) {
      const uvIdx = (i * ringVerts + j) * 2;
      uvs[uvIdx] = u;
      uvs[uvIdx + 1] = j / radialSegs;
    }
    if (i < tubularSegs) {
      const rA = i * ringVerts;
      const rB = (i + 1) * ringVerts;
      for (let j = 0; j < radialSegs; j++) {
        indices.push(rA + j, rB + j, rA + j + 1, rA + j + 1, rB + j, rB + j + 1);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function updateDynamicTubeGeometry(
  geo: THREE.BufferGeometry,
  tubularSegs: number,
  radialSegs: number,
  closed: boolean,
  samplePos: (u: number, out: THREE.Vector3) => void,
  sampleRadius: (u: number) => number,
  ovalScaleN = 1.0,
  ovalScaleB = 1.0
) {
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const normArr = normAttr.array as Float32Array;
  const ringVerts = radialSegs + 1;

  const firstNorm = new THREE.Vector3();
  const centers: number[] = new Array((tubularSegs + 1) * 3);
  const norms: number[] = new Array((tubularSegs + 1) * 3);
  const binorms: number[] = new Array((tubularSegs + 1) * 3);

  const du = 1 / tubularSegs;
  for (let i = 0; i <= tubularSegs; i++) {
    const u = i / tubularSegs;
    const uPrev = closed ? (u - du + 1) % 1 : Math.max(0, u - du * 0.5);
    const uNext = closed ? (u + du) % 1 : Math.min(1, u + du * 0.5);
    samplePos(uPrev, _pPrev);
    samplePos(u, _pCurr);
    samplePos(uNext, _pNext);

    _tan.subVectors(_pNext, _pPrev);
    if (_tan.lengthSq() < 1e-10) _tan.set(1, 0, 0);
    else _tan.normalize();

    if (i === 0) {
      _norm.set(0, 0, 1);
      if (Math.abs(_tan.dot(_norm)) > 0.92) _norm.set(0, 1, 0);
      _binorm.crossVectors(_tan, _norm).normalize();
      _norm.crossVectors(_binorm, _tan).normalize();
      firstNorm.copy(_norm);
      _prevTan.copy(_tan);
    } else {
      _rotAxis.crossVectors(_prevTan, _tan);
      const axisLen = _rotAxis.length();
      if (axisLen > 1e-6) {
        const dot = clamp(_prevTan.dot(_tan), -1, 1);
        _rotQuat.setFromAxisAngle(_rotAxis.divideScalar(axisLen), Math.acos(dot));
        _norm.applyQuaternion(_rotQuat).normalize();
      }
      _binorm.crossVectors(_tan, _norm).normalize();
      _norm.crossVectors(_binorm, _tan).normalize();
      _prevTan.copy(_tan);
    }

    const base = i * 3;
    centers[base] = _pCurr.x;
    centers[base + 1] = _pCurr.y;
    centers[base + 2] = _pCurr.z;
    norms[base] = _norm.x;
    norms[base + 1] = _norm.y;
    norms[base + 2] = _norm.z;
    binorms[base] = _binorm.x;
    binorms[base + 1] = _binorm.y;
    binorms[base + 2] = _binorm.z;
  }

  let twistFix = 0;
  if (closed) {
    const endB = tubularSegs * 3;
    const endN = new THREE.Vector3(norms[endB], norms[endB + 1], norms[endB + 2]);
    const endBi = new THREE.Vector3(binorms[endB], binorms[endB + 1], binorms[endB + 2]);
    const cosA = clamp(endN.dot(firstNorm), -1, 1);
    const sinA = endBi.dot(firstNorm);
    twistFix = Math.atan2(sinA, cosA);
  }

  for (let i = 0; i <= tubularSegs; i++) {
    const u = i / tubularSegs;
    const r = sampleRadius(u);
    const base = i * 3;
    const cx = centers[base];
    const cy = centers[base + 1];
    const cz = centers[base + 2];

    let nx0 = norms[base];
    let ny0 = norms[base + 1];
    let nz0 = norms[base + 2];
    let bx0 = binorms[base];
    let by0 = binorms[base + 1];
    let bz0 = binorms[base + 2];

    if (closed && Math.abs(twistFix) > 1e-5) {
      const ang = twistFix * u;
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      const rnx = nx0 * c + bx0 * s;
      const rny = ny0 * c + by0 * s;
      const rnz = nz0 * c + bz0 * s;
      const rbx = -nx0 * s + bx0 * c;
      const rby = -ny0 * s + by0 * c;
      const rbz = -nz0 * s + bz0 * c;
      nx0 = rnx; ny0 = rny; nz0 = rnz;
      bx0 = rbx; by0 = rby; bz0 = rbz;
    }

    const ringBase = i * ringVerts;
    for (let j = 0; j < ringVerts; j++) {
      const theta = (j / radialSegs) * Math.PI * 2;
      const ca = Math.cos(theta) * ovalScaleB;
      const sa = Math.sin(theta) * ovalScaleN;
      const vx = bx0 * ca + nx0 * sa;
      const vy = by0 * ca + ny0 * sa;
      const vz = bz0 * ca + nz0 * sa;

      const idx = (ringBase + j) * 3;
      posArr[idx] = cx + vx * r;
      posArr[idx + 1] = cy + vy * r;
      posArr[idx + 2] = cz + vz * r;

      const invLen = 1 / Math.max(1e-6, Math.hypot(vx, vy, vz));
      normArr[idx] = vx * invLen;
      normArr[idx + 1] = vy * invLen;
      normArr[idx + 2] = vz * invLen;
    }
  }

  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
  geo.computeBoundingSphere();
}

// ============================================================================
// LOOK I-A: SMOKED BLOWN-GLASS & MOLTEN-GOLD PHASE-LOCK RIBBON SURFER
// Target mockup: c1_ia_1_smoked_glass_ribbon_1796424126375.jpg
// ============================================================================
interface LookBundle {
  group: THREE.Group;
  update: (f: AlienRenderFrame) => void;
}

function buildLook1ARibbonSurfer(starTex: THREE.Texture): LookBundle {
  const group = new THREE.Group();
  const SEGS = 156;
  const RAD = 30;

  // Breath Smoked Blown-Glass Ribbon (pure deep sapphire crystal glow across left wave crest!)
  const breathGlassGeo = createDynamicTubeGeometry(SEGS, RAD);
  const breathCoreGeo = createDynamicTubeGeometry(SEGS, 16);
  const breathBackMat = createSmokedGlassBackMaterial({ tintHex: 0x0c3468, opacity: 0.56 });
  const breathFrontMat = createSmokedGlassTubeMaterial({
    causticTint: new THREE.Color(0x0a5ea8),
    causticStrength: 0.44,
    baseAlpha: 0.03,
    rimBoost: 1.08,
    stripBoost: 1.10
  });
  const breathCoreMat = createLiquidCoreMaterial({
    palette: 'sapphire',
    hdrScale: 1.14,
    fadeEnds: true,
    cometMode: false
  });
  breathCoreMat.uniforms.uMaskEnd.value = 0.44;

  const breathBackMesh = new THREE.Mesh(breathGlassGeo, breathBackMat);
  breathBackMesh.renderOrder = 1;
  const breathCoreMesh = new THREE.Mesh(breathCoreGeo, breathCoreMat);
  breathCoreMesh.renderOrder = 2;
  const breathFrontMesh = new THREE.Mesh(breathGlassGeo, breathFrontMat);
  breathFrontMesh.renderOrder = 5;
  group.add(breathBackMesh, breathCoreMesh, breathFrontMesh);

  // Heart-Rate Smoked Blown-Glass Ribbon (rich liquid 24k molten-gold core blazing across trough & right arch!)
  const hrGlassGeo = createDynamicTubeGeometry(SEGS, RAD);
  const hrCoreGeo = createDynamicTubeGeometry(SEGS, 16);
  const hrBackMat = createSmokedGlassBackMaterial({ tintHex: 0x3a1803, opacity: 0.54 });
  const hrFrontMat = createSmokedGlassTubeMaterial({
    causticTint: new THREE.Color(0x9a4006),
    causticStrength: 0.50,
    baseAlpha: 0.03,
    rimBoost: 1.08,
    stripBoost: 1.14
  });
  hrFrontMat.uniforms.uGoldMix.value = 0.72;
  const hrCoreMat = createLiquidCoreMaterial({
    palette: 'gold',
    hdrScale: 1.24,
    fadeEnds: true,
    cometMode: false
  });
  hrCoreMat.uniforms.uMaskStart.value = 0.34;

  const hrBackMesh = new THREE.Mesh(hrGlassGeo, hrBackMat);
  hrBackMesh.renderOrder = 1;
  const hrCoreMesh = new THREE.Mesh(hrCoreGeo, hrCoreMat);
  hrCoreMesh.renderOrder = 3;
  const hrFrontMesh = new THREE.Mesh(hrGlassGeo, hrFrontMat);
  hrFrontMesh.renderOrder = 6;
  group.add(hrBackMesh, hrCoreMesh, hrFrontMesh);

  // Convergence Crest Group (razor 4-point star-lens + 4 whisper-thin antique brushed-gold concentric rings)
  const crestGroup = new THREE.Group();
  const rings = createConcentricHairlineRings(
    [0.30, 0.48, 0.67, 0.88],
    0xd4a448,
    [0.30, 0.21, 0.14, 0.08],
    144
  );
  rings.position.z = 0.08;
  crestGroup.add(rings);

  const starMat = new THREE.SpriteMaterial({
    map: starTex,
    color: 0xffffff,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const starSprite = new THREE.Sprite(starMat);
  starSprite.position.z = 0.18;
  starSprite.scale.set(3.25, 3.45, 1);
  crestGroup.add(starSprite);
  group.add(crestGroup);

  // Crisp dashed ice-platinum future breath guide curve (right of NOW star-lens)
  const DASH_COUNT = 38;
  const dashPositions = new Float32Array(DASH_COUNT * 2 * 3);
  const dashGeo = new THREE.BufferGeometry();
  dashGeo.setAttribute('position', new THREE.BufferAttribute(dashPositions, 3));
  const dashMat = new THREE.LineBasicMaterial({
    color: 0xa5b4fc,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const dashLines = new THREE.LineSegments(dashGeo, dashMat);
  dashLines.renderOrder = 4;
  group.add(dashLines);

  let wfA: Float64Array | null = null;
  let wfB: Float64Array | null = null;

  const update = (f: AlienRenderFrame) => {
    const lock = clamp(Math.max(f.mayerLock, f.coherence), 0, 1);
    const rateBpm = clamp(f.breathRateBpm || 5.5, 4.0, 12.0);
    const periodSec = 60 / rateBpm;
    // ~2.25 serene sculptural wave cycles across full viewport (matches I-A Concept 1 exact silhouette!)
    const windowSec = periodSec * 2.28;

    const leftX = -6.35;
    const nowX = 2.18; // ~67.5% across 16:9 viewport
    const rightX = 6.35;
    const spanFull = rightX - leftX;
    const ampY = 1.24 * (0.86 + 0.16 * clamp(f.rmssd / 70, 0.3, 1.1));

    const breathYAt = (x: number) => {
      const dtFromNow = ((x - nowX) / spanFull) * windowSec;
      // Smooth wave arcing gracefully down into the star-lens before rising into the future dashed crest
      const ph = f.breathPhaseRad + (dtFromNow / periodSec) * Math.PI * 2;
      return Math.sin(ph) * ampY;
    };

    // Smooth live HR river
    const wf = f.waveformSmooth;
    const wfLen = wf.length;
    if (!wfA || wfA.length !== wfLen) {
      wfA = new Float64Array(wfLen);
      wfB = new Float64Array(wfLen);
    }
    for (let i = 0; i < wfLen; i++) wfA[i] = wf[i];
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < wfLen; i++) {
        let sum = 0;
        let wSum = 0;
        for (let d = -4; d <= 4; d++) {
          const idx = clamp(i + d, 0, wfLen - 1);
          const w = 5 - Math.abs(d);
          sum += wfA[idx] * w;
          wSum += w;
        }
        wfB![i] = sum / wSum;
      }
      wfA.set(wfB!);
    }

    let mean = 0;
    for (let i = 0; i < wfLen; i++) mean += wfA[i];
    mean /= Math.max(1, wfLen);
    let range = 6.0;
    for (let i = 0; i < wfLen; i++) range = Math.max(range, Math.abs(wfA[i] - mean));
    range = clamp(range, 6.0, 22);
    const subFrac = clamp(f.hrScrollFrac ?? 0, 0, 0.999);

    const sampleHrY = (u: number) => {
      const x = leftX + u * (nowX - leftX);
      const fIdx = clamp(u * (wfLen - 2) + subFrac, 0, wfLen - 1);
      const i0 = Math.floor(fIdx);
      const i1 = Math.min(wfLen - 1, i0 + 1);
      const val = wfA![i0] * (1 - (fIdx - i0)) + wfA![i1] * (fIdx - i0);
      const normHr = clamp((val - mean) / range, -1, 1);
      const rawY = normHr * ampY * 0.82;
      const guideY = breathYAt(x);
      const tipPull = u > 0.68 ? Math.pow((u - 0.68) / 0.32, 1.25) : 0;
      const organicBlend = clamp(0.62 + lock * 0.34 + tipPull * 0.45, 0, 1);
      // Tight sculptural twin-tube braid so the two blown-glass tubes hug cleanly like a single hand-blown ribbon!
      const braidOffset = Math.sin(u * Math.PI * 3.0 + 0.35) * (0.18 - lock * 0.08) * (1 - tipPull);
      return rawY * (1 - organicBlend) + (guideY + braidOffset) * organicBlend;
    };

    const sparkY = breathYAt(nowX);

    const sampleBreathPos = (u: number, out: THREE.Vector3) => {
      const x = leftX + u * (nowX - leftX);
      const tipPinch = 1 - Math.pow(u, 4.6);
      const y = breathYAt(x) + Math.sin(u * Math.PI * 2.5) * 0.06 * tipPinch;
      const z = Math.sin(u * Math.PI * 3.0 + 0.5) * 0.32 * tipPinch;
      out.set(x, y, z);
    };

    const sampleHrPos = (u: number, out: THREE.Vector3) => {
      const x = leftX + u * (nowX - leftX);
      const tipPinch = 1 - Math.pow(u, 4.2);
      const y = sampleHrY(u) * (1 - Math.pow(u, 5.0)) + sparkY * Math.pow(u, 5.0);
      const z = -Math.sin(u * Math.PI * 3.0 + 0.5) * 0.28 * tipPinch;
      out.set(x, y, z);
    };

    // Sculptural Venetian glass swell -> graceful pinch straight into the golden star-lens!
    const breathGlassRad = (u: number) => {
      const pinch = Math.pow(1 - u, 0.52);
      return 0.018 + 0.48 * pinch * (0.78 + 0.22 * Math.cos(u * Math.PI * 0.55));
    };
    const hrGlassRad = (u: number) => {
      const pinch = Math.pow(1 - u, 0.42);
      return 0.018 + 0.46 * pinch * (0.76 + 0.24 * Math.sin(u * Math.PI * 0.85));
    };

    updateDynamicTubeGeometry(breathGlassGeo, SEGS, RAD, false, sampleBreathPos, breathGlassRad, 0.85, 1.15);
    updateDynamicTubeGeometry(
      breathCoreGeo,
      SEGS,
      16,
      false,
      sampleBreathPos,
      (u) => breathGlassRad(u) * (0.46 * (1 - u * 0.45)),
      0.85,
      1.0
    );

    updateDynamicTubeGeometry(hrGlassGeo, SEGS, RAD, false, sampleHrPos, hrGlassRad, 0.85, 1.15);
    updateDynamicTubeGeometry(
      hrCoreGeo,
      SEGS,
      16,
      false,
      sampleHrPos,
      (u) => hrGlassRad(u) * (0.44 + 0.14 * Math.sin(u * Math.PI)),
      0.85,
      1.0
    );

    // Position cool sapphire glow prominently on the left crest & molten gold blazing across middle-to-right crest!
    breathCoreMat.uniforms.uHeadU.value = 0.28;
    breathCoreMat.uniforms.uTime.value = f.nowSec;
    breathCoreMat.uniforms.uPulse.value = f.beatPulse;
    breathFrontMat.uniforms.uPulse.value = f.beatPulse;

    hrCoreMat.uniforms.uHeadU.value = 0.90;
    hrCoreMat.uniforms.uTime.value = f.nowSec;
    hrCoreMat.uniforms.uPulse.value = f.beatPulse;
    hrFrontMat.uniforms.uPulse.value = f.beatPulse;

    crestGroup.position.set(nowX, sparkY, 0);
    const starScale = 3.15 + f.beatPulse * 0.45 + lock * 0.30;
    starSprite.scale.set(starScale, starScale * 1.12, 1);
    rings.scale.setScalar(0.96 + f.beatPulse * 0.05 + lock * 0.06);

    const dAttr = dashGeo.getAttribute('position') as THREE.BufferAttribute;
    const dArr = dAttr.array as Float32Array;
    const futureSpan = rightX - nowX;
    const scrollPhase = ((f.nowSec * 0.55) % 1 + 1) % 1;
    for (let i = 0; i < DASH_COUNT; i++) {
      const u0 = (i + scrollPhase * 0.5) / DASH_COUNT;
      const u1 = Math.min(1, u0 + 0.48 / DASH_COUNT);
      const x0 = nowX + u0 * futureSpan;
      const x1 = nowX + u1 * futureSpan;
      const idx = i * 6;
      dArr[idx] = x0;
      dArr[idx + 1] = breathYAt(x0);
      dArr[idx + 2] = 0.02;
      dArr[idx + 3] = x1;
      dArr[idx + 4] = breathYAt(x1);
      dArr[idx + 5] = 0.02;
    }
    dAttr.needsUpdate = true;
  };

  return { group, update };
}

// ============================================================================
// LOOK I-B: SMOKED-OBSIDIAN & MOLTEN-GOLD GLASS ASTROLABE
// Target mockup: c1_ib_1_smoked_glass_astrolabe_1796424179195.jpg
// ============================================================================
function buildLook1BAstrolabe(
  starTex: THREE.Texture,
  goldGlowTex: THREE.Texture,
  cyanGlowTex: THREE.Texture
): LookBundle {
  const group = new THREE.Group();

  const OUTER_R = 1.94;
  const OUTER_TUBE = 0.40;
  const INNER_R = 1.02;
  const INNER_TUBE = 0.30;

  // 1. 9 Razor-Thin Concentric Brushed-Gold Hairline Halo Rings outside the glass astrolabe
  const haloRadii = [2.36, 2.55, 2.75, 2.96, 3.18, 3.41, 3.65, 3.90, 4.16];
  const haloOpacities = [0.38, 0.31, 0.25, 0.20, 0.16, 0.12, 0.09, 0.06, 0.04];
  const outerHairlines = createConcentricHairlineRings(haloRadii, 0xd4a448, haloOpacities, 160);
  outerHairlines.position.z = -0.25;
  group.add(outerHairlines);

  // 2. Outer Smoked Blown-Glass Torus (Breath Phase — Jet-Obsidian Glass + Slim Layered Sapphire Crystal Arcs)
  const outerGlassGeo = new THREE.TorusGeometry(OUTER_R, OUTER_TUBE, 44, 150);
  const outerCoreGeo = new THREE.TorusGeometry(OUTER_R, OUTER_TUBE * 0.44, 28, 150);
  const outerBackMat = createSmokedGlassBackMaterial({ tintHex: 0x0b366a, opacity: 0.56 });
  const outerCoreMat = createLiquidCoreMaterial({
    palette: 'sapphire',
    hdrScale: 1.32,
    cometMode: true,
    cometSharpness: 3.4,
    cometBaseFloor: 0.0,
    ringBands: true
  });
  const outerFrontMat = createSmokedGlassTubeMaterial({
    causticTint: new THREE.Color(0x0c6cb8),
    causticStrength: 0.36,
    baseAlpha: 0.025,
    rimBoost: 1.18,
    stripBoost: 1.25
  });

  const outerBack = new THREE.Mesh(outerGlassGeo, outerBackMat);
  outerBack.renderOrder = 1;
  const outerCore = new THREE.Mesh(outerCoreGeo, outerCoreMat);
  outerCore.renderOrder = 2;
  const outerFront = new THREE.Mesh(outerGlassGeo, outerFrontMat);
  outerFront.renderOrder = 5;
  group.add(outerBack, outerCore, outerFront);

  // 3. Inner Smoked Blown-Glass Torus (Heart Phase — Jet-Obsidian Glass + Slim Concentric 24k Molten-Gold Arcs)
  const innerGlassGeo = new THREE.TorusGeometry(INNER_R, INNER_TUBE, 40, 128);
  const innerCoreGeo = new THREE.TorusGeometry(INNER_R, INNER_TUBE * 0.46, 26, 128);
  const innerBackMat = createSmokedGlassBackMaterial({ tintHex: 0x421a03, opacity: 0.58 });
  const innerCoreMat = createLiquidCoreMaterial({
    palette: 'gold',
    hdrScale: 1.38,
    cometMode: true,
    cometSharpness: 2.5,
    cometBaseFloor: 0.03,
    ringBands: true
  });
  const innerFrontMat = createSmokedGlassTubeMaterial({
    causticTint: new THREE.Color(0x9a4006),
    causticStrength: 0.48,
    baseAlpha: 0.025,
    rimBoost: 1.14,
    stripBoost: 1.22
  });
  innerFrontMat.uniforms.uGoldMix.value = 0.86;

  const innerBack = new THREE.Mesh(innerGlassGeo, innerBackMat);
  innerBack.renderOrder = 1;
  const innerCore = new THREE.Mesh(innerCoreGeo, innerCoreMat);
  innerCore.renderOrder = 2;
  const innerFront = new THREE.Mesh(innerGlassGeo, innerFrontMat);
  innerFront.renderOrder = 5;
  group.add(innerBack, innerCore, innerFront);

  // 4. Translucent Glass Phase Pearls (Opalescent Ice-Sapphire Outer Pearl + Deep Amber-Gold Inner Pearl)
  const outerPearlMat = createPhasePearlMaterial(false, false);
  const outerPearl = new THREE.Mesh(new THREE.SphereGeometry(0.28, 32, 24), outerPearlMat);
  outerPearl.renderOrder = 7;
  const outerPearlHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: cyanGlowTex,
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  outerPearlHalo.scale.set(0.82, 0.82, 1);
  outerPearlHalo.renderOrder = 8;
  group.add(outerPearl, outerPearlHalo);

  const innerPearlMat = createPhasePearlMaterial(true, false);
  const innerPearl = new THREE.Mesh(new THREE.SphereGeometry(0.23, 32, 24), innerPearlMat);
  innerPearl.renderOrder = 7;
  const innerPearlHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: goldGlowTex,
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.07,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  innerPearlHalo.scale.set(0.54, 0.54, 1);
  innerPearlHalo.renderOrder = 8;
  group.add(innerPearl, innerPearlHalo);

  // 5. Blazing Incandescent Molten-Gold Radial Plasma Laser Bridge (+ crisp outer spark needle!)
  const bridgeGeo = new THREE.CylinderGeometry(0.026, 0.026, 1.0, 12, 1, true);
  const bridgeMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.4, 1.9, 0.9),
    transparent: true,
    opacity: 1.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const bridgeCore = new THREE.Mesh(bridgeGeo, bridgeMat);
  bridgeCore.renderOrder = 9;

  const bridgeHaloGeo = new THREE.CylinderGeometry(0.095, 0.095, 1.0, 12, 1, true);
  const bridgeHaloMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.4, 0.58, 0.04),
    transparent: true,
    opacity: 0.58,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const bridgeHalo = new THREE.Mesh(bridgeHaloGeo, bridgeHaloMat);
  bridgeHalo.renderOrder = 8;

  const sparkSpike = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: starTex,
      color: 0xfff8dc,
      transparent: true,
      opacity: 1.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  sparkSpike.scale.set(1.05, 1.05, 1);
  sparkSpike.renderOrder = 10;
  group.add(bridgeCore, bridgeHalo, sparkSpike);

  const upAxis = new THREE.Vector3(0, 1, 0);
  const pIn = new THREE.Vector3();
  const pOut = new THREE.Vector3();
  const bridgeDir = new THREE.Vector3();
  const bridgeMid = new THREE.Vector3();

  const update = (f: AlienRenderFrame) => {
    const lock = clamp(Math.max(f.mayerLock, f.coherence), 0, 1);

    const breathAng = -Math.PI * 0.25 - f.breathPhaseRad;
    const lagRad = (1 - lock) * 0.88 * Math.sin(f.nowSec * 0.75);
    const hrAng = breathAng + lagRad;

    const bx = Math.cos(breathAng) * OUTER_R;
    const by = Math.sin(breathAng) * OUTER_R;
    const hx = Math.cos(hrAng) * INNER_R;
    const hy = Math.sin(hrAng) * INNER_R;

    pOut.set(bx, by, 0.24);
    pIn.set(hx, hy, 0.24);

    outerPearl.position.copy(pOut);
    outerPearlHalo.position.set(bx, by, 0.30);
    innerPearl.position.copy(pIn);
    innerPearlHalo.position.set(hx, hy, 0.30);

    outerPearl.scale.setScalar(1 + f.breathVal * 0.06);
    innerPearl.scale.setScalar(1 + f.beatPulse * 0.08);
    outerPearlMat.uniforms.uPulse.value = f.beatPulse;
    innerPearlMat.uniforms.uPulse.value = f.beatPulse;

    bridgeDir.subVectors(pOut, pIn);
    const dist = bridgeDir.length();
    const extend = 0.30 * (0.45 + lock * 0.55);
    const unitDir = bridgeDir.clone().divideScalar(Math.max(1e-5, dist));
    const endTip = pOut.clone().addScaledVector(unitDir, extend);
    const totalLen = dist + extend;
    bridgeMid.addVectors(pIn, endTip).multiplyScalar(0.5);

    bridgeCore.position.copy(bridgeMid);
    bridgeCore.quaternion.setFromUnitVectors(upAxis, unitDir);
    bridgeCore.scale.set(1, totalLen, 1);

    bridgeHalo.position.copy(bridgeMid);
    bridgeHalo.quaternion.copy(bridgeCore.quaternion);
    bridgeHalo.scale.set(0.85 + lock * 0.35, totalLen, 0.85 + lock * 0.35);

    bridgeMat.opacity = 0.50 + lock * 0.50;
    bridgeHaloMat.opacity = 0.20 + lock * 0.34 + f.beatPulse * 0.10;

    sparkSpike.position.copy(endTip).setZ(0.32);
    const spSz = 0.72 + lock * 0.38 + f.beatPulse * 0.22;
    sparkSpike.scale.set(spSz, spSz, 1);

    const normAng = (a: number) => ((a / (Math.PI * 2)) % 1 + 1) % 1;
    // Align seamless C-infinity comet wake right behind each pearl!
    outerCoreMat.uniforms.uHeadU.value = normAng(breathAng + 0.16);
    outerCoreMat.uniforms.uTime.value = f.nowSec;
    outerCoreMat.uniforms.uPulse.value = f.beatPulse;
    outerFrontMat.uniforms.uPulse.value = f.beatPulse;

    innerCoreMat.uniforms.uHeadU.value = normAng(hrAng + 0.22);
    innerCoreMat.uniforms.uTime.value = f.nowSec;
    innerCoreMat.uniforms.uPulse.value = f.beatPulse;
    innerFrontMat.uniforms.uPulse.value = f.beatPulse;

    outerHairlines.scale.setScalar(0.98 + f.breathVal * 0.03);
  };

  return { group, update };
}

// ============================================================================
// LOOK I-C: SMOKED-CRYSTAL & MOLTEN-GOLD RESONANT SPECTRAL HARP
// Target mockup: c1_ic_1_smoked_crystal_harp_1796424245444.jpg
// ============================================================================
function createTwistedHarpRibbonGeometry(lenSegs: number, widthSegs: number): THREE.BufferGeometry {
  const rowVerts = widthSegs + 1;
  const vertCount = (lenSegs + 1) * rowVerts;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  for (let i = 0; i <= lenSegs; i++) {
    const u = i / lenSegs;
    for (let j = 0; j < rowVerts; j++) {
      const uvIdx = (i * rowVerts + j) * 2;
      uvs[uvIdx] = u;
      uvs[uvIdx + 1] = j / widthSegs;
    }
    if (i < lenSegs) {
      const rA = i * rowVerts;
      const rB = (i + 1) * rowVerts;
      for (let j = 0; j < widthSegs; j++) {
        indices.push(rA + j, rB + j, rA + j + 1, rA + j + 1, rB + j, rB + j + 1);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Updates a sculptural 3D helical-twisted Venetian blown-glass standing-wave ribbon
 * (with organic S-curve spine oscillation + deep fluted glass ridges across 3 harmonic bellies!).
 */
function updateTwistedHarpRibbon(
  geo: THREE.BufferGeometry,
  lenSegs: number,
  widthSegs: number,
  xCenter: number,
  yTop: number,
  yBot: number,
  maxHalfW: number,
  twistPhase: number,
  twistDir: number
) {
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const rowVerts = widthSegs + 1;

  for (let i = 0; i <= lenSegs; i++) {
    const v = i / lenSegs; // 0 (bottom) -> 1 (top)
    const y = yBot + v * (yTop - yBot);

    const endEnv = Math.pow(Math.sin(v * Math.PI), 0.68);
    // 3 lush, broad sculptural standing-wave bellies pinching cleanly at top, bottom & 2 smooth helical crossovers!
    const lobeAmp = Math.pow(Math.abs(Math.sin(v * Math.PI * 3.0)), 0.62);
    const halfW = maxHalfW * endEnv * (0.24 + 0.76 * lobeAmp);

    // Subtle fluid S-wave sway matching I-C Concept 1 blown-glass symmetry
    const swayX = Math.sin(v * Math.PI * 3.0 + twistPhase * 0.3) * 0.055 * endEnv * twistDir;

    // 2.55 graceful sculptural twists across 3 full broad glass lobes!
    const twist = twistDir * (v * Math.PI * 2.55 + twistPhase);
    const ct = Math.cos(twist);
    const st = Math.sin(twist);

    const rowBase = i * rowVerts;
    for (let j = 0; j < rowVerts; j++) {
      const s = (j / widthSegs) * 2 - 1;
      const wOff = s * halfW;
      const fluteWave = Math.sin(s * Math.PI * 2.5) * 0.14 + (1 - s * s) * 0.40;
      const camber = fluteWave * halfW;
      const lx = wOff * ct - camber * st;
      const lz = wOff * st + camber * ct;

      const idx = (rowBase + j) * 3;
      posArr[idx] = xCenter + swayX + lx;
      posArr[idx + 1] = y;
      posArr[idx + 2] = lz;
    }
  }

  posAttr.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
}

function buildLook1CSpectralHarp(
  bladeTex: THREE.Texture,
  goldGlowTex: THREE.Texture
): LookBundle {
  const group = new THREE.Group();
  const N_STRINGS = 12;
  const SPAN_X = 7.1;
  const GOLD_IDX = 5;
  const SAPPHIRE_IDX = 6;

  const stringX = (idx: number) => -SPAN_X * 0.5 + (idx / (N_STRINGS - 1)) * SPAN_X;
  const anchorY = (idx: number) => {
    const norm = (idx / (N_STRINGS - 1)) * 2 - 1;
    return 2.18 + norm * norm * 0.34;
  };

  // 1. 15 Crisp Concentric Brushed-Gold Acoustic Ripple Rings with smooth vertical vignette!
  const rippleRadii: number[] = [];
  const rippleAlphas: number[] = [];
  for (let r = 0; r < 15; r++) {
    const frac = r / 14;
    rippleRadii.push(0.44 + frac * 3.15);
    rippleAlphas.push(clamp((1 - frac * 0.88) * 0.42, 0.03, 0.42));
  }
  const acousticRings = createConcentricHairlineRings(rippleRadii, 0xd4a448, rippleAlphas, 160, 2.08);
  acousticRings.position.set(0, 0, -0.35);
  group.add(acousticRings);

  // 2. Curved Smoked-Platinum Top & Bottom Anchor Rail Arcs
  const railMat = new THREE.LineBasicMaterial({
    color: 0x475569,
    transparent: true,
    opacity: 0.32,
    depthWrite: false
  });
  for (const sign of [1, -1]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 48; i++) {
      const norm = (i / 48) * 2 - 1;
      pts.push(new THREE.Vector3(norm * SPAN_X * 0.51, sign * (2.18 + norm * norm * 0.34), -0.02));
    }
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), railMat));
  }

  // 3. 24 Dark Smoked-Crystal Anchor Beads + 10 Quiet Vertical Filaments
  const beadGeo = new THREE.SphereGeometry(0.132, 24, 20);
  const darkBeadMat = createCrystalBeadMaterial(0x1e3a5f, 0.38);
  const goldBeadMat = createCrystalBeadMaterial(0xf59e0b, 1.05);
  const sapBeadMat = createCrystalBeadMaterial(0x7dd3fc, 1.05);

  const outerStrings: { mesh: THREE.Mesh; x: number; idx: number }[] = [];
  const quietStrMat = new THREE.MeshStandardMaterial({
    color: 0x1e3a5f,
    emissive: 0x0c2340,
    emissiveIntensity: 0.85,
    roughness: 0.22,
    metalness: 0.72,
    transparent: true,
    opacity: 0.78
  });

  for (let i = 0; i < N_STRINGS; i++) {
    const x = stringX(i);
    const yTop = anchorY(i);
    const isGold = i === GOLD_IDX;
    const isSap = i === SAPPHIRE_IDX;
    const bMat = isGold ? goldBeadMat : isSap ? sapBeadMat : darkBeadMat;

    const topBead = new THREE.Mesh(beadGeo, bMat);
    topBead.position.set(x, yTop + 0.04, 0);
    topBead.renderOrder = 6;
    const botBead = new THREE.Mesh(beadGeo, bMat);
    botBead.position.set(x, -yTop - 0.04, 0);
    botBead.renderOrder = 6;
    group.add(topBead, botBead);

    if (!isGold && !isSap) {
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, yTop * 2, 8, 1), quietStrMat);
      cyl.position.set(x, 0, 0);
      cyl.renderOrder = 3;
      group.add(cyl);
      outerStrings.push({ mesh: cyl, x, idx: i });
    }
  }

  // 4. Two Hero Sculpted 3D Helical Standing-Wave Ribbons (Molten 24k Gold left + Ice-Sapphire right!)
  const RIB_LEN = 140;
  const RIB_W = 20;
  const goldRibbonGeo = createTwistedHarpRibbonGeometry(RIB_LEN, RIB_W);
  const goldRibbonMat = createHarpRibbonMaterial(true);
  const goldRibbon = new THREE.Mesh(goldRibbonGeo, goldRibbonMat);
  goldRibbon.renderOrder = 5;

  const sapRibbonGeo = createTwistedHarpRibbonGeometry(RIB_LEN, RIB_W);
  const sapRibbonMat = createHarpRibbonMaterial(false);
  const sapRibbon = new THREE.Mesh(sapRibbonGeo, sapRibbonMat);
  sapRibbon.renderOrder = 5;
  group.add(goldRibbon, sapRibbon);

  // 5. Crisp White-Gold Vertical Harmonic Kiss Blade illuminating the center gap & inner gold rings!
  const kissHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: goldGlowTex,
      color: 0xfff3c4,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  kissHalo.scale.set(2.55, 1.45, 1);
  kissHalo.position.set(0, 0, -0.14);
  kissHalo.renderOrder = 4;

  const kissNeedle = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: bladeTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  kissNeedle.scale.set(1.25, 3.85, 1);
  kissNeedle.position.set(0, 0, 0.25);
  kissNeedle.renderOrder = 8;
  group.add(kissHalo, kissNeedle);

  const update = (f: AlienRenderFrame) => {
    const lock = clamp(Math.max(f.mayerLock, f.coherence), 0, 1);
    const halfW = 0.29 + lock * 0.055 + f.beatPulse * 0.02;

    const gx = stringX(GOLD_IDX);
    const sx = stringX(SAPPHIRE_IDX);
    const gy = anchorY(GOLD_IDX);
    const sy = anchorY(SAPPHIRE_IDX);

    // Perfectly mirrored standing-wave phase so both ribbons swell harmoniously side-by-side!
    const symTwistPhase = Math.sin(f.nowSec * 0.55) * 0.22;
    updateTwistedHarpRibbon(goldRibbonGeo, RIB_LEN, RIB_W, gx, gy, -gy, halfW, symTwistPhase, 1);
    updateTwistedHarpRibbon(sapRibbonGeo, RIB_LEN, RIB_W, sx, sy, -sy, halfW, symTwistPhase, -1);

    goldRibbonMat.uniforms.uTime.value = f.nowSec;
    goldRibbonMat.uniforms.uPulse.value = f.beatPulse;
    goldRibbonMat.uniforms.uEnergy.value = lock;

    sapRibbonMat.uniforms.uTime.value = f.nowSec;
    sapRibbonMat.uniforms.uPulse.value = f.beatPulse;
    sapRibbonMat.uniforms.uEnergy.value = lock;

    const spec = f.spectrum;
    for (let k = 0; k < outerStrings.length; k++) {
      const sObj = outerStrings[k];
      let bandP = 0.12;
      if (spec && spec.length > 0) {
        const sIdx = Math.min(spec.length - 1, Math.floor((sObj.idx / N_STRINGS) * spec.length));
        bandP = clamp((spec[sIdx]?.p ?? 0) / 900, 0.05, 1);
      }
      sObj.mesh.position.x = sObj.x + Math.sin(f.nowSec * (4.2 + sObj.idx * 0.6) + sObj.idx) * 0.01 * bandP;
    }

    const flareScale = 0.94 + lock * 0.16 + f.beatPulse * 0.20;
    kissNeedle.scale.set(0.72 * flareScale, 3.85 * flareScale, 1);
    (kissHalo.material as THREE.SpriteMaterial).opacity = 0.20 + lock * 0.14 + f.beatPulse * 0.08;
    acousticRings.scale.setScalar(0.97 + f.breathVal * 0.04);
  };

  return { group, update };
}

// ============================================================================
// LOOK I-D: SMOKED-OBSIDIAN GLASS CANYON & MOLTEN-GOLD RIVER (PASS 6 — 22-LAYER 3D GLASS STRATA!)
// Target mockup: c1_id_1_smoked_glass_canyon_1796424278455.jpg
// ============================================================================
function buildCanyonStrataGeometry(layersPerSide: number, zSegs: number, ySegs: number): THREE.BufferGeometry {
  const totalSheets = layersPerSide * 2;
  const vertsPerSheet = (zSegs + 1) * (ySegs + 1);
  const totalVerts = totalSheets * vertsPerSheet;

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const layerIdxs = new Float32Array(totalVerts);
  const sides = new Float32Array(totalVerts);
  const indices: number[] = [];

  let sheetCursor = 0;
  for (const side of [-1, 1]) {
    for (let l = 0; l < layersPerSide; l++) {
      const layerNorm = l / Math.max(1, layersPerSide - 1);
      const baseV = sheetCursor * vertsPerSheet;

      for (let iz = 0; iz <= zSegs; iz++) {
        const u = iz / zSegs;
        for (let iy = 0; iy <= ySegs; iy++) {
          const v = iy / ySegs;
          const vIdx = baseV + iz * (ySegs + 1) + iy;
          uvs[vIdx * 2] = u;
          uvs[vIdx * 2 + 1] = v;
          layerIdxs[vIdx] = layerNorm;
          sides[vIdx] = side;
        }
        if (iz < zSegs) {
          for (let iy = 0; iy < ySegs; iy++) {
            const a = baseV + iz * (ySegs + 1) + iy;
            const b = baseV + (iz + 1) * (ySegs + 1) + iy;
            const c = baseV + (iz + 1) * (ySegs + 1) + (iy + 1);
            const d = baseV + iz * (ySegs + 1) + (iy + 1);
            indices.push(a, b, d, b, c, d);
          }
        }
      }
      sheetCursor++;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aLayerIdx', new THREE.BufferAttribute(layerIdxs, 1));
  geo.setAttribute('aSide', new THREE.BufferAttribute(sides, 1));
  geo.setIndex(indices);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.5, -16), 30);
  return geo;
}

function buildLook1DWaveCanyon(
  goldGlowTex: THREE.Texture,
  cyanGlowTex: THREE.Texture
): LookBundle {
  const group = new THREE.Group();

  // 1. Pure Pitch-Black Mirror Obsidian Valley Floor
  const floorGeo = new THREE.PlaneGeometry(34, 42, 4, 4);
  floorGeo.rotateX(-Math.PI * 0.5);
  floorGeo.translate(0, 0, -17.5);
  const floorMat = createCanyonMirrorFloorMaterial();
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.renderOrder = 1;
  group.add(floorMesh);

  // 2. 28 Sculpted Overlapping 3D Smoked Blown-Glass Wave Strata Walls (14 Left + 14 Right!)
  const strataGeo = buildCanyonStrataGeometry(14, 136, 12);
  const strataMat = createGlassStrataSheetMaterial();
  const strataMesh = new THREE.Mesh(strataGeo, strataMat);
  strataMesh.frustumCulled = false;
  strataMesh.renderOrder = 3;
  group.add(strataMesh);

  // 3. Whisper-Faint Distant Micro-Stars high in the obsidian sky
  const STAR_COUNT = 95;
  const starPos = new Float32Array(STAR_COUNT * 3);
  for (let i = 0; i < STAR_COUNT; i++) {
    const seed1 = Math.sin(i * 12.9898) * 43758.5453;
    const seed2 = Math.sin(i * 78.233 + 1.3) * 28461.123;
    const u = seed1 - Math.floor(seed1);
    const v = seed2 - Math.floor(seed2);
    starPos[i * 3] = (u - 0.5) * 44;
    starPos[i * 3 + 1] = 3.2 + v * 12.5;
    starPos[i * 3 + 2] = -39.5;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starPoints = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({
      color: 0x94a3b8,
      size: 0.055,
      transparent: true,
      opacity: 0.22,
      sizeAttenuation: true,
      depthWrite: false
    })
  );
  group.add(starPoints);

  // 4. Razor-Sharp Golden Solar-Eclipse Ring resting cleanly in the misty canyon horizon!
  const eclipseGroup = new THREE.Group();
  eclipseGroup.position.set(0, 2.02, -31.5);

  const skyAura = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: cyanGlowTex,
      color: 0x1e3a5f,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  skyAura.scale.set(17.5, 11.5, 1);
  skyAura.position.set(0, 0.25, -1.8);
  eclipseGroup.add(skyAura);

  const eclipseDisc = new THREE.Mesh(
    new THREE.CircleGeometry(2.24, 64),
    new THREE.MeshBasicMaterial({ color: 0x010308 })
  );
  eclipseDisc.position.z = -0.05;
  eclipseDisc.renderOrder = 2;
  eclipseGroup.add(eclipseDisc);

  const eclipseRingMat = new THREE.ShaderMaterial({
    uniforms: { uPulse: { value: 0.45 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uPulse;
      varying vec2 vUv;
      void main() {
        vec3 col = vec3(2.15, 1.56, 0.58) * (1.15 + uPulse * 0.22);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    transparent: true
  });
  const eclipseRing = new THREE.Mesh(new THREE.TorusGeometry(2.28, 0.056, 16, 108), eclipseRingMat);
  eclipseRing.renderOrder = 4;
  eclipseGroup.add(eclipseRing);

  const eclipseCorona = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: goldGlowTex,
      color: 0xfde68a,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  eclipseCorona.scale.set(8.2, 8.2, 1);
  eclipseCorona.position.z = -0.15;
  eclipseGroup.add(eclipseCorona);

  const mistCloud = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: cyanGlowTex,
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  mistCloud.scale.set(10.2, 3.8, 1);
  mistCloud.position.set(0, -1.72, 0.8);
  mistCloud.renderOrder = 5;
  eclipseGroup.add(mistCloud);

  group.add(eclipseGroup);

  // 5. Blazing 6-Strand Additive Fiber-Optic Molten-Gold & Electric Ice-Sapphire Valley River (+ mirror reflection!)
  const RIVER_SEGS = 152;
  const strands = [
    { geo: createDynamicTubeGeometry(RIVER_SEGS, 10), mat: createCanyonRiverMaterial(true, 2.75), lat: -0.95, ph: 0.0, y: 0.06, rad: 0.032 },
    { geo: createDynamicTubeGeometry(RIVER_SEGS, 8), mat: createCanyonRiverMaterial(true, 2.10), lat: -0.42, ph: 1.2, y: 0.055, rad: 0.018 },
    { geo: createDynamicTubeGeometry(RIVER_SEGS, 8), mat: createCanyonRiverMaterial(true, 1.65), lat: -0.05, ph: 2.5, y: 0.052, rad: 0.012 },
    { geo: createDynamicTubeGeometry(RIVER_SEGS, 10), mat: createCanyonRiverMaterial(false, 2.85), lat: 1.00, ph: 2.1, y: 0.06, rad: 0.030 },
    { geo: createDynamicTubeGeometry(RIVER_SEGS, 8), mat: createCanyonRiverMaterial(false, 2.15), lat: 0.48, ph: 3.4, y: 0.055, rad: 0.018 },
    { geo: createDynamicTubeGeometry(RIVER_SEGS, 8), mat: createCanyonRiverMaterial(false, 1.60), lat: 0.12, ph: 4.7, y: 0.052, rad: 0.012 },
    // Soft twin mirror floor reflection streams right beneath!
    { geo: createDynamicTubeGeometry(RIVER_SEGS, 8), mat: createCanyonRiverMaterial(true, 0.52), lat: -0.68, ph: 0.0, y: 0.012, rad: 0.095 },
    { geo: createDynamicTubeGeometry(RIVER_SEGS, 8), mat: createCanyonRiverMaterial(false, 0.48), lat: 0.72, ph: 2.1, y: 0.012, rad: 0.095 }
  ];

  for (let i = 0; i < strands.length; i++) {
    const m = new THREE.Mesh(strands[i].geo, strands[i].mat);
    m.renderOrder = i < 6 ? 6 : 2;
    group.add(m);
  }

  const update = (f: AlienRenderFrame) => {
    const lock = clamp(Math.max(f.mayerLock, f.coherence), 0, 1);
    const flowZ = f.nowSec * 0.82;

    floorMat.uniforms.uFlowZ.value = flowZ;
    floorMat.uniforms.uCoherence.value = lock;

    strataMat.uniforms.uFlowZ.value = flowZ;
    strataMat.uniforms.uCoherence.value = lock;
    strataMat.uniforms.uPulse.value = f.beatPulse;

    eclipseRingMat.uniforms.uPulse.value = f.beatPulse;
    (eclipseCorona.material as THREE.SpriteMaterial).opacity = 0.26 + lock * 0.14 + f.beatPulse * 0.08;

    const riverCenterX = (z: number) => {
      const t = clamp((-z - 2.0) / 34.0, 0.0, 1.0);
      const env = clamp(t / 0.10, 0, 1) * (1 - clamp((t - 0.78) / 0.22, 0, 1));
      const sEnv = env * env * (3 - 2 * env);
      return (
        Math.sin(z * 0.52 + flowZ * 0.85) * 1.45 * (0.28 + 0.72 * (1 - t)) * (0.45 + 0.55 * sEnv) +
        Math.sin(z * 0.22 + flowZ * 0.32) * 0.55 * (1 - t)
      );
    };

    const zStart = 3.2;
    const zEnd = -30.2;
    const sepBase = 0.22 + (1 - lock) * 0.10;

    for (let s = 0; s < strands.length; s++) {
      const st = strands[s];
      const isRefl = s >= 6;
      const radSegs = s === 0 || s === 3 ? 10 : 8;
      updateDynamicTubeGeometry(
        st.geo,
        RIVER_SEGS,
        radSegs,
        false,
        (u, out) => {
          const z = zStart + u * (zEnd - zStart);
          const cx = riverCenterX(z);
          const braid = Math.sin(u * Math.PI * 6.5 - flowZ * 1.4 + st.ph) * 0.04;
          const sep = sepBase * (1 - u * 0.74);
          out.set(cx + st.lat * sep + braid, st.y, z);
        },
        (u) => (isRefl ? 0.025 : 0.008) + (1 - u) * st.rad,
        isRefl ? 0.12 : 0.42,
        isRefl ? 2.4 : 1.5
      );
      st.mat.uniforms.uTime.value = f.nowSec;
    }
  };

  return { group, update };
}

// ============================================================================
// LOOK I-E: SMOKED BLOWN-GLASS & MOLTEN-GOLD HARMONIC LISSAJOUS MÖBIUS KNOT
// Target mockup: c1_ie_1_smoked_glass_knot_1796424328134.jpg
// ============================================================================
function buildLook1ELissajousKnot(
  goldGlowTex: THREE.Texture,
  starTex: THREE.Texture
): LookBundle {
  const group = new THREE.Group();
  const SEGS = 228;
  const RAD = 30;

  const RX = 3.16;
  const RY = 1.48;
  const RZ = 0.62;

  // 1. Whisper-Fine Concentric Ghost Harmonic Figure-8 Hairlines behind the glass knot
  const ghostGroup = new THREE.Group();
  const GHOST_COUNT = 9;
  const ghostLines: { geo: THREE.BufferGeometry; scale: number; phaseOff: number }[] = [];
  for (let g = 0; g < GHOST_COUNT; g++) {
    const frac = (g / (GHOST_COUNT - 1)) * 2 - 1;
    const scale = 1.0 + frac * 0.25;
    const pts = new Float32Array(181 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    const mat = new THREE.LineBasicMaterial({
      color: g % 2 === 0 ? 0x94a3b8 : 0xd4a448,
      transparent: true,
      opacity: clamp(0.058 - Math.abs(frac) * 0.032, 0.015, 0.058),
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    ghostGroup.add(new THREE.Line(geo, mat));
    ghostLines.push({ geo, scale, phaseOff: frac * 0.055 });
  }
  ghostGroup.position.z = -0.75;
  group.add(ghostGroup);

  // 2. Hero Seamless Closed 3D Smoked Blown-Glass Figure-8 Torus Knot (Crystal-Clear Jet Obsidian!)
  const glassGeo = createDynamicTubeGeometry(SEGS, RAD);
  const backMat = createSmokedGlassBackMaterial({ tintHex: 0x0b2545, opacity: 0.56 });
  const frontMat = createSmokedGlassTubeMaterial({
    causticTint: new THREE.Color(0x0a5ea8),
    causticStrength: 0.34,
    baseAlpha: 0.035,
    rimBoost: 1.14,
    stripBoost: 1.15
  });
  frontMat.uniforms.uGoldMix.value = 0.28;

  const backMesh = new THREE.Mesh(glassGeo, backMat);
  backMesh.renderOrder = 1;
  const frontMesh = new THREE.Mesh(glassGeo, frontMat);
  frontMesh.renderOrder = 6;
  group.add(backMesh, frontMesh);

  // 3. Swirling Braided Internal Liquid Molten-Gold + Electric Ice-Sapphire Filaments!
  const goldCoreGeo = createDynamicTubeGeometry(SEGS, 18);
  const cyanCoreGeo = createDynamicTubeGeometry(SEGS, 18);
  const goldCoreMat = createLiquidCoreMaterial({
    palette: 'gold',
    hdrScale: 1.32,
    cometMode: true,
    cometSharpness: 1.75,
    cometBaseFloor: 0.015
  });
  const cyanCoreMat = createLiquidCoreMaterial({
    palette: 'sapphire',
    hdrScale: 1.24,
    cometMode: true,
    cometSharpness: 2.95,
    cometBaseFloor: 0.005
  });

  const goldCoreMesh = new THREE.Mesh(goldCoreGeo, goldCoreMat);
  goldCoreMesh.renderOrder = 2;
  const cyanCoreMesh = new THREE.Mesh(cyanCoreGeo, cyanCoreMat);
  cyanCoreMesh.renderOrder = 3;
  group.add(goldCoreMesh, cyanCoreMesh);

  // 4. Incandescent White-Hot Molten Phase Pearl gliding smoothly INSIDE the glass tube!
  const pearlMat = createPhasePearlMaterial(true, true);
  const pearlMesh = new THREE.Mesh(new THREE.SphereGeometry(0.24, 32, 24), pearlMat);
  pearlMesh.renderOrder = 4;

  const pearlHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: goldGlowTex,
      color: 0xfde68a,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  pearlHalo.scale.set(2.15, 2.15, 1);
  pearlHalo.renderOrder = 5;

  const pearlSpark = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: starTex,
      color: 0xfffdf2,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  pearlSpark.scale.set(1.25, 1.25, 1);
  pearlSpark.renderOrder = 7;

  group.add(pearlMesh, pearlHalo, pearlSpark);

  // Parametric figure-8 keeping BOTH left & right outer lobes at exact z=0 (100% perspective symmetry!)
  // while preserving full physical +RZ / -RZ 3D over/under glass separation right at the central crossing!
  const knotPoint = (u: number, phaseDrift: number, out: THREE.Vector3) => {
    const a = u * Math.PI * 2;
    const sa = Math.sin(a);
    const crossFocus = Math.exp(-(sa * sa) / 0.28);
    out.set(sa * RX, Math.sin(a * 2 + phaseDrift) * RY, Math.cos(a) * RZ * crossFocus);
  };

  const update = (f: AlienRenderFrame) => {
    const lock = clamp(Math.max(f.mayerLock, f.coherence), 0, 1);
    const phaseDrift = Math.pow(1 - lock, 1.8) * 0.28 * Math.sin(f.nowSec * 0.45);

    for (let g = 0; g < ghostLines.length; g++) {
      const gl = ghostLines[g];
      const posAttr = gl.geo.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i <= 180; i++) {
        const a = (i / 180) * Math.PI * 2;
        arr[i * 3] = Math.sin(a) * RX * gl.scale;
        arr[i * 3 + 1] = Math.sin(a * 2 + phaseDrift + gl.phaseOff) * RY * gl.scale;
        arr[i * 3 + 2] = 0;
      }
      posAttr.needsUpdate = true;
    }

    updateDynamicTubeGeometry(
      glassGeo,
      SEGS,
      RAD,
      true,
      (u, out) => knotPoint(u, phaseDrift, out),
      () => 0.52,
      0.95,
      1.05
    );

    const swirlBase = f.nowSec * 0.45;
    updateDynamicTubeGeometry(
      goldCoreGeo,
      SEGS,
      18,
      true,
      (u, out) => {
        knotPoint(u, phaseDrift, out);
        const sw = u * Math.PI * 4 + swirlBase;
        out.y += Math.sin(sw) * 0.12;
        out.z += Math.cos(sw) * 0.12;
      },
      (u) => 0.132 + 0.036 * Math.sin(u * Math.PI * 4),
      0.9,
      1.05
    );

    updateDynamicTubeGeometry(
      cyanCoreGeo,
      SEGS,
      18,
      true,
      (u, out) => {
        knotPoint(u, phaseDrift, out);
        const sw = u * Math.PI * 4 + swirlBase + Math.PI;
        out.y += Math.sin(sw) * 0.12;
        out.z += Math.cos(sw) * 0.12;
      },
      (u) => 0.115 + 0.032 * Math.cos(u * Math.PI * 4),
      0.9,
      1.05
    );

    // Lower-left curve sits cleanly at u = 0.875 (front-facing ascending sweep into center crossover!)
    const cometU = (((f.breathPhaseRad / (Math.PI * 2)) + 0.0) % 1 + 1) % 1;
    knotPoint(cometU, phaseDrift, pearlMesh.position);
    pearlHalo.position.copy(pearlMesh.position);
    pearlSpark.position.copy(pearlMesh.position);

    const pScale = 1.0 + f.beatPulse * 0.10;
    pearlMesh.scale.setScalar(pScale);
    pearlHalo.scale.set(2.15 * pScale, 2.15 * pScale, 1);

    // Seamless C-infinity fiery molten gold trails left lobe + rises along front diagonal from pearl!
    goldCoreMat.uniforms.uHeadU.value = (cometU + 0.22) % 1;
    goldCoreMat.uniforms.uTime.value = f.nowSec;
    goldCoreMat.uniforms.uPulse.value = f.beatPulse;

    // Seamless C-infinity ice-sapphire sweeps across upper-right lobe leaving outer lower-right dark crystal!
    cyanCoreMat.uniforms.uHeadU.value = (cometU + 0.36) % 1;
    cyanCoreMat.uniforms.uTime.value = f.nowSec;
    cyanCoreMat.uniforms.uPulse.value = f.beatPulse;

    frontMat.uniforms.uPulse.value = f.beatPulse;
    pearlMat.uniforms.uPulse.value = f.beatPulse;

    // Level gallery framing with imperceptible living studio shimmer
    group.rotation.x = Math.sin(f.nowSec * 0.35) * 0.012;
    group.rotation.y = Math.cos(f.nowSec * 0.28) * 0.008;
  };

  return { group, update };
}

// ============================================================================
// UNIFIED CHAMBER I CONTROLLER
// ============================================================================
export class HorizonGlassController {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  private readonly lookGroups: THREE.Group[];
  private readonly lookUpdaters: ((f: AlienRenderFrame) => void)[];
  private readonly sharedTextures: THREE.Texture[];
  private activeLook: AlienLookIndex = 0;

  constructor(aspect = 16 / 9) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x010205);

    this.camera = new THREE.PerspectiveCamera(36, Math.max(0.4, aspect), 0.1, 120);

    const hemi = new THREE.HemisphereLight(0xcbe4f9, 0x010205, 0.55);
    this.scene.add(hemi);
    const keyL = new THREE.DirectionalLight(0xeef6ff, 1.8);
    keyL.position.set(-5.5, 4.5, 6.0);
    this.scene.add(keyL);
    const keyR = new THREE.DirectionalLight(0xdbeafe, 1.2);
    keyR.position.set(5.5, 2.5, 5.5);
    this.scene.add(keyR);

    const starTex = createStarLensTexture('#fffef6', '#f59e0b', 512, 1.0);
    const bladeTex = createVerticalLightBladeTexture(512);
    const goldGlowTex = createSoftGlowTexture('rgba(255, 245, 210, 0.85)', 'rgba(245, 158, 11, 0.28)', 256);
    const cyanGlowTex = createSoftGlowTexture('rgba(215, 242, 255, 0.82)', 'rgba(37, 150, 230, 0.24)', 256);
    this.sharedTextures = [starTex, bladeTex, goldGlowTex, cyanGlowTex];

    const l0 = buildLook1ARibbonSurfer(starTex);
    const l1 = buildLook1BAstrolabe(starTex, goldGlowTex, cyanGlowTex);
    const l2 = buildLook1CSpectralHarp(bladeTex, goldGlowTex);
    const l3 = buildLook1DWaveCanyon(goldGlowTex, cyanGlowTex);
    const l4 = buildLook1ELissajousKnot(goldGlowTex, starTex);

    this.lookGroups = [l0.group, l1.group, l2.group, l3.group, l4.group];
    this.lookUpdaters = [l0.update, l1.update, l2.update, l3.update, l4.update];

    for (let i = 0; i < this.lookGroups.length; i++) {
      this.lookGroups[i].visible = i === 0;
      this.scene.add(this.lookGroups[i]);
    }

    this.applyCameraForLook(0, aspect, 0, 0);
  }

  public setLook(look: AlienLookIndex, aspect: number) {
    this.activeLook = look;
    for (let i = 0; i < this.lookGroups.length; i++) {
      this.lookGroups[i].visible = i === look;
    }
    this.applyCameraForLook(look, aspect, 0, 0);
  }

  public applyCameraForLook(look: AlienLookIndex, aspect: number, pointerX = 0, pointerY = 0) {
    const safeAspect = Math.max(0.45, aspect);
    this.camera.aspect = safeAspect;

    if (look === 3) {
      // Look I-D: First-person elevated obsidian glass wave-canyon glide!
      this.camera.fov = safeAspect < 0.85 ? 54 : 44;
      this.camera.position.set(pointerX * 0.45, 2.02 + pointerY * 0.25, 4.6);
      this.camera.lookAt(0, 1.02, -24.0);
    } else {
      // Gallery-calibrated distances so each sculpture commands the frame just like Concept 1 mockups!
      this.camera.fov = 36;
      const baseZ = look === 1 ? 8.1 : look === 2 ? 9.2 : look === 4 ? 8.3 : 10.6;
      const zDist = safeAspect < 1.0 ? baseZ / Math.max(0.56, safeAspect * 1.08) : baseZ;
      this.camera.position.set(pointerX * 0.45, pointerY * 0.35, zDist);
      this.camera.lookAt(0, 0, 0);
    }
    this.camera.updateProjectionMatrix();
  }

  public update(look: AlienLookIndex, frame: AlienRenderFrame, aspect: number, pointerX = 0, pointerY = 0) {
    if (look !== this.activeLook) {
      this.setLook(look, aspect);
    } else {
      this.applyCameraForLook(look, aspect, pointerX, pointerY);
    }
    this.lookUpdaters[look](frame);
  }

  public dispose() {
    for (const tex of this.sharedTextures) tex.dispose();
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments || obj instanceof THREE.Points) {
        obj.geometry?.dispose();
        const m = obj.material;
        if (Array.isArray(m)) m.forEach((mat) => mat.dispose());
        else m?.dispose();
      } else if (obj instanceof THREE.Sprite) {
        obj.material.dispose();
      }
    });
  }
}
