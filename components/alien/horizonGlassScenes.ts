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
import {
  DEFAULT_HORIZON_1A_TUNING,
  type AlienLookIndex,
  type AlienRenderFrame,
  type ResolvedAlienQuality
} from './alienTypes.ts';
import {
  createCanyonMirrorFloorMaterial,
  createCanyonRiverMaterial,
  createCausticSilkMaterial,
  createConcentricHairlineRings,
  createCrystalBeadMaterial,
  createGlassStrataSheetMaterial,
  createHarpOuterStringMaterial,
  createHarpRibbonMaterial,
  createLiquidCoreMaterial,
  createObsidianHelixGlassMaterial,
  createPhasePearlMaterial,
  createSmokedGlassBackMaterial,
  createSmokedGlassTubeMaterial,
  createSoftGlowTexture,
  createStarLensTexture,
  createSuperfluidBaoMaterial,
  createVerticalLightBladeTexture
} from './horizonGlassShaders.ts';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (e0: number, e1: number, x: number) => {
  const diff = e1 - e0;
  const denom = Math.abs(diff) < 1e-6 ? (diff < 0 ? -1e-6 : 1e-6) : diff;
  const t = clamp((x - e0) / denom, 0, 1);
  return t * t * (3 - 2 * t);
};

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
  const goldHist = new Float32Array(vertCount);
  goldHist.fill(1.0);
  geo.setAttribute('aGoldHist', new THREE.BufferAttribute(goldHist, 1));
  const wallAlpha = new Float32Array(vertCount);
  wallAlpha.fill(1.0);
  geo.setAttribute('aWallAlpha', new THREE.BufferAttribute(wallAlpha, 1));
  geo.setIndex(indices);
  return geo;
}

function updateTubeGoldHistory(
  geo: THREE.BufferGeometry,
  tubularSegs: number,
  radialSegs: number,
  segGold: Float32Array
) {
  const attr = geo.getAttribute('aGoldHist') as THREE.BufferAttribute | undefined;
  if (!attr) return;
  const arr = attr.array as Float32Array;
  const ringVerts = radialSegs + 1;
  for (let i = 0; i <= tubularSegs; i++) {
    const g = segGold[i] ?? 0;
    const base = i * ringVerts;
    for (let j = 0; j < ringVerts; j++) {
      arr[base + j] = g;
    }
  }
  attr.needsUpdate = true;
}

function updateTubeWallAlpha(
  geo: THREE.BufferGeometry,
  tubularSegs: number,
  radialSegs: number,
  segAlpha: Float32Array
) {
  const attr = geo.getAttribute('aWallAlpha') as THREE.BufferAttribute | undefined;
  if (!attr) return;
  const arr = attr.array as Float32Array;
  const ringVerts = radialSegs + 1;
  for (let i = 0; i <= tubularSegs; i++) {
    const a = segAlpha[i] ?? 1;
    const base = i * ringVerts;
    for (let j = 0; j < ringVerts; j++) {
      arr[base + j] = a;
    }
  }
  attr.needsUpdate = true;
}

function updateDynamicTubeGeometry(
  geo: THREE.BufferGeometry,
  tubularSegs: number,
  radialSegs: number,
  closed: boolean,
  samplePos: (u: number, out: THREE.Vector3) => void,
  sampleRadius: (u: number) => number,
  ovalScaleN = 1.0,
  ovalScaleB = 1.0,
  skipBoundingSphere = false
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
  if (!skipBoundingSphere) geo.computeBoundingSphere();
}

// ----------------------------------------------------------------------------
// V03 3D Flat-Beveled Architectural Smoked-Obsidian Helix Glass Strap Builder
// 4 independent split-normal faces per ring (8 verts/ring):
//   Face 0: Outer broad crystal face (+N_rad, aEdgeKind = 0)
//   Face 1: Inner broad crystal face (-N_rad, aEdgeKind = 0)
//   Face 2: Upper polished bevel edge rail (+B_width, aEdgeKind = 1)
//   Face 3: Lower polished bevel edge rail (-B_width, aEdgeKind = 1)
// ----------------------------------------------------------------------------
const STRAP_RING_VERTS = 8;

function createBeveledStrapGeometry(segs: number): THREE.BufferGeometry {
  const vertCount = (segs + 1) * STRAP_RING_VERTS;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const edgeKind = new Float32Array(vertCount);
  const centerZ = new Float32Array(vertCount);
  const silkZ = new Float32Array(vertCount);
  const wallAlpha = new Float32Array(vertCount);
  wallAlpha.fill(1.0);
  const indices: number[] = [];

  const vCoords = [0, 1, 0, 1, 0, 1, 0, 1];
  // 0 = outer broad face (+N), -1 = inner concave cavity face (-N, shadowed), +1 = polished bevel edge rails
  const eKinds = [0, 0, -1, -1, 1, 1, 1, 1];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const base = i * STRAP_RING_VERTS;
    for (let j = 0; j < STRAP_RING_VERTS; j++) {
      const uvIdx = (base + j) * 2;
      uvs[uvIdx] = u;
      uvs[uvIdx + 1] = vCoords[j];
      edgeKind[base + j] = eKinds[j];
    }
    if (i < segs) {
      const rA = i * STRAP_RING_VERTS;
      const rB = (i + 1) * STRAP_RING_VERTS;
      // Strict outward-pointing CCW winding for all 4 solid prism faces (enables clean FrontSide rendering with zero internal double-draw!)
      for (let f = 0; f < 4; f++) {
        const j0 = f * 2;
        const j1 = j0 + 1;
        indices.push(rA + j0, rA + j1, rB + j0, rA + j1, rB + j1, rB + j0);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aEdgeKind', new THREE.BufferAttribute(edgeKind, 1));
  geo.setAttribute('aCenterZ', new THREE.BufferAttribute(centerZ, 1));
  geo.setAttribute('aSilkZ', new THREE.BufferAttribute(silkZ, 1));
  geo.setAttribute('aWallAlpha', new THREE.BufferAttribute(wallAlpha, 1));
  geo.setIndex(indices);
  return geo;
}

const _strapC = new THREE.Vector3();
const _strapPrev = new THREE.Vector3();
const _strapNext = new THREE.Vector3();
const _strapT = new THREE.Vector3();
const _strapN = new THREE.Vector3();
const _strapB = new THREE.Vector3();
const _strapTmpHint = new THREE.Vector3();
const _strapPrevB = new THREE.Vector3();

function updateBeveledStrapGeometry(
  geo: THREE.BufferGeometry,
  segs: number,
  sampleFrame: (
    u: number,
    outPos: THREE.Vector3,
    outRadHint: THREE.Vector3
  ) => { halfW: number; halfT: number; silkZ: number; alpha: number }
) {
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
  const centerZAttr = geo.getAttribute('aCenterZ') as THREE.BufferAttribute;
  const silkZAttr = geo.getAttribute('aSilkZ') as THREE.BufferAttribute;
  const alphaAttr = geo.getAttribute('aWallAlpha') as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const normArr = normAttr.array as Float32Array;
  const centerZArr = centerZAttr.array as Float32Array;
  const silkZArr = silkZAttr.array as Float32Array;
  const alphaArr = alphaAttr.array as Float32Array;

  const du = 1 / segs;
  _strapPrevB.set(1, 0, 0);

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const uPrev = Math.max(0, u - du * 0.5);
    const uNext = Math.min(1, u + du * 0.5);
    sampleFrame(uPrev, _strapPrev, _strapTmpHint);
    sampleFrame(uNext, _strapNext, _strapTmpHint);
    const props = sampleFrame(u, _strapC, _strapN);

    _strapT.subVectors(_strapNext, _strapPrev);
    if (_strapT.lengthSq() < 1e-10) _strapT.set(1, 0, 0);
    else _strapT.normalize();

    // Orthogonalize radial outward normal N against curve tangent T so broad crystal face wraps smoothly around the helix
    const dotTN = _strapT.dot(_strapN);
    _strapN.addScaledVector(_strapT, -dotTN);
    if (_strapN.lengthSq() < 1e-8) _strapN.set(0, 1, 0);
    else _strapN.normalize();

    _strapB.crossVectors(_strapT, _strapN);
    if (_strapB.lengthSq() < 1e-8) _strapB.copy(_strapPrevB);
    else _strapB.normalize();
    if (i > 0 && _strapB.dot(_strapPrevB) < 0) {
      _strapB.negate();
      _strapN.negate();
    }
    _strapPrevB.copy(_strapB);

    const cx = _strapC.x;
    const cy = _strapC.y;
    const cz = _strapC.z;
    const nx = _strapN.x;
    const ny = _strapN.y;
    const nz = _strapN.z;
    const bx = _strapB.x;
    const by = _strapB.y;
    const bz = _strapB.z;
    const hw = props.halfW;
    const ht = props.halfT;

    // 4 corner offsets around cross-section
    const c0x = cx - bx * hw + nx * ht;
    const c0y = cy - by * hw + ny * ht;
    const c0z = cz - bz * hw + nz * ht;
    const c1x = cx + bx * hw + nx * ht;
    const c1y = cy + by * hw + ny * ht;
    const c1z = cz + bz * hw + nz * ht;
    const c2x = cx + bx * hw - nx * ht;
    const c2y = cy + by * hw - ny * ht;
    const c2z = cz + bz * hw - nz * ht;
    const c3x = cx - bx * hw - nx * ht;
    const c3y = cy - by * hw - ny * ht;
    const c3z = cz - bz * hw - nz * ht;

    const base = i * STRAP_RING_VERTS;
    const setV = (slot: number, px: number, py: number, pz: number, vnx: number, vny: number, vnz: number) => {
      const k = (base + slot) * 3;
      posArr[k] = px;
      posArr[k + 1] = py;
      posArr[k + 2] = pz;
      normArr[k] = vnx;
      normArr[k + 1] = vny;
      normArr[k + 2] = vnz;
      centerZArr[base + slot] = cz;
      silkZArr[base + slot] = props.silkZ;
      alphaArr[base + slot] = props.alpha;
    };

    // Slight micro-chamfer normal canting (0.14) catches razor studio edge highlights along beveled borders
    const bNx = nx * 0.99;
    const bNy = ny * 0.99;
    const bNz = nz * 0.99;
    // Face 0: Outer broad face (+N)
    setV(0, c0x, c0y, c0z, bNx - bx * 0.14, bNy - by * 0.14, bNz - bz * 0.14);
    setV(1, c1x, c1y, c1z, bNx + bx * 0.14, bNy + by * 0.14, bNz + bz * 0.14);
    // Face 1: Inner broad face (-N)
    setV(2, c2x, c2y, c2z, -bNx + bx * 0.14, -bNy + by * 0.14, -bNz + bz * 0.14);
    setV(3, c3x, c3y, c3z, -bNx - bx * 0.14, -bNy - by * 0.14, -bNz - bz * 0.14);
    // Face 2: Upper bevel edge rail (+B)
    setV(4, c1x, c1y, c1z, bx, by, bz);
    setV(5, c2x, c2y, c2z, bx, by, bz);
    // Face 3: Lower bevel edge rail (-B)
    setV(6, c3x, c3y, c3z, -bx, -by, -bz);
    setV(7, c0x, c0y, c0z, -bx, -by, -bz);
  }

  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
  centerZAttr.needsUpdate = true;
  silkZAttr.needsUpdate = true;
  alphaAttr.needsUpdate = true;
}

// ----------------------------------------------------------------------------
// V03 / M08 Curved 3D Optical Caustic Silk Ribbon Geometry Builder
// Wide, smoothly cambered translucent silk ribbons with real 3D normals so
// grazing folds naturally brighten into razor optical caustic creases.
// ----------------------------------------------------------------------------
function createCausticRibbonGeometry(segs: number, widthSegs: number): THREE.BufferGeometry {
  const cols = widthSegs + 1;
  const vertCount = (segs + 1) * cols;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const goldHist = new Float32Array(vertCount);
  const wallAlpha = new Float32Array(vertCount);
  goldHist.fill(0.0);
  wallAlpha.fill(1.0);
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const base = i * cols;
    for (let j = 0; j < cols; j++) {
      const uvIdx = (base + j) * 2;
      uvs[uvIdx] = u;
      uvs[uvIdx + 1] = j / widthSegs;
    }
    if (i < segs) {
      const rA = i * cols;
      const rB = (i + 1) * cols;
      for (let j = 0; j < widthSegs; j++) {
        indices.push(rA + j, rB + j, rA + j + 1, rA + j + 1, rB + j, rB + j + 1);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aGoldHist', new THREE.BufferAttribute(goldHist, 1));
  geo.setAttribute('aWallAlpha', new THREE.BufferAttribute(wallAlpha, 1));
  geo.setIndex(indices);
  return geo;
}

function updateCausticRibbonGeometry(
  geo: THREE.BufferGeometry,
  segs: number,
  widthSegs: number,
  samplePoint: (
    u: number,
    outPos: THREE.Vector3
  ) => { halfW: number; roll: number; camber: number; gold: number; alpha: number }
) {
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
  const goldAttr = geo.getAttribute('aGoldHist') as THREE.BufferAttribute;
  const alphaAttr = geo.getAttribute('aWallAlpha') as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const normArr = normAttr.array as Float32Array;
  const goldArr = goldAttr.array as Float32Array;
  const alphaArr = alphaAttr.array as Float32Array;

  const cols = widthSegs + 1;
  const du = 1 / segs;
  const refUp = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const uPrev = Math.max(0, u - du * 0.5);
    const uNext = Math.min(1, u + du * 0.5);
    samplePoint(uPrev, _strapPrev);
    samplePoint(uNext, _strapNext);
    const props = samplePoint(u, _strapC);

    _strapT.subVectors(_strapNext, _strapPrev);
    if (_strapT.lengthSq() < 1e-10) _strapT.set(1, 0, 0);
    else _strapT.normalize();

    // Smooth camera-friendly cross-ribbon frame rotated by props.roll
    _strapB.crossVectors(_strapT, refUp);
    if (_strapB.lengthSq() < 1e-6) _strapB.set(0, 0, 1);
    else _strapB.normalize();
    _strapN.crossVectors(_strapB, _strapT).normalize();

    const cR = Math.cos(props.roll);
    const sR = Math.sin(props.roll);
    // Ribbon width direction W and surface normal S
    const wx = _strapN.x * cR + _strapB.x * sR;
    const wy = _strapN.y * cR + _strapB.y * sR;
    const wz = _strapN.z * cR + _strapB.z * sR;
    const sx = -_strapN.x * sR + _strapB.x * cR;
    const sy = -_strapN.y * sR + _strapB.y * cR;
    const sz = -_strapN.z * sR + _strapB.z * cR;

    const base = i * cols;
    const hw = props.halfW;
    const camb = props.camber;

    for (let j = 0; j < cols; j++) {
      const w = (j / widthSegs) * 2 - 1; // [-1, +1]
      // Smooth S-wave + parabolic 3D camber so ribbon creases catch authentic silk grazing folds
      const arch = (1 - w * w) * camb + Math.sin(w * Math.PI) * camb * 0.42;
      const dArchDw = -2 * w * camb + Math.cos(w * Math.PI) * Math.PI * camb * 0.42;

      const idx = (base + j) * 3;
      posArr[idx] = _strapC.x + wx * (w * hw) + sx * arch;
      posArr[idx + 1] = _strapC.y + wy * (w * hw) + sy * arch;
      posArr[idx + 2] = _strapC.z + wz * (w * hw) + sz * arch;

      // Exact surface normal perpendicular to local curved profile
      const slope = dArchDw / Math.max(0.015, hw);
      let nx = sx - wx * slope;
      let ny = sy - wy * slope;
      let nz = sz - wz * slope;
      const invL = 1 / Math.max(1e-6, Math.hypot(nx, ny, nz));
      normArr[idx] = nx * invL;
      normArr[idx + 1] = ny * invL;
      normArr[idx + 2] = nz * invL;

      goldArr[base + j] = props.gold;
      alphaArr[base + j] = props.alpha;
    }
  }

  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
  goldAttr.needsUpdate = true;
  alphaAttr.needsUpdate = true;
}

// ============================================================================
// LOOK I-A: SMOKED BLOWN-GLASS & MOLTEN-GOLD PHASE-LOCK RIBBON SURFER
// Target mockup: c1_ia_1_smoked_glass_ribbon_1796424126375.jpg
// ============================================================================
interface LookBundle {
  group: THREE.Group;
  update: (f: AlienRenderFrame) => void;
  anchors?: Record<string, THREE.Vector3>;
  setQuality?: (marchSteps: number, plasmaSamples: number) => void;
}

function buildLook1ARibbonSurfer(starTex: THREE.Texture): LookBundle {
  const group = new THREE.Group();
  const SEGS = 156;
  const CURVE_W = SEGS + 1;
  const INV_PHI = 0.61803398875;
  const LN_PHI = 0.48121182506;

  // Dynamic Curve Telemetry DataTexture (Row 0 = Breath, Row 1 = Heart, Row 2 = Conservative Bounding Envelope)
  const curveData = new Float32Array(CURVE_W * 3 * 4);
  const curveTex = new THREE.DataTexture(curveData, CURVE_W, 3, THREE.RGBAFormat, THREE.FloatType);
  curveTex.minFilter = THREE.NearestFilter;
  curveTex.magFilter = THREE.NearestFilter;
  curveTex.wrapS = THREE.ClampToEdgeWrapping;
  curveTex.wrapT = THREE.ClampToEdgeWrapping;
  curveTex.generateMipmaps = false;

  const ribbonStage = new THREE.Group();
  group.add(ribbonStage);

  // V03 — Stationary Real-Physics Schwarzschild Volumetric Vortex Cloud, Absolute #000000 Shadow,
  // Diamond-White Eclipse Photon Ring & Whisper-Fine Golden-Ratio Phi Hairline Lensing Arcs
  const baoMat = createSuperfluidBaoMaterial();
  const baoPlaneMesh = new THREE.Mesh(new THREE.PlaneGeometry(42, 26), baoMat);
  baoPlaneMesh.position.set(0, 0, -4.4);
  baoPlaneMesh.frustumCulled = false;
  baoPlaneMesh.renderOrder = 0;
  group.add(baoPlaneMesh);

  // Stationary 3D Event-Horizon Depth-Only Occluder Sphere (colorWrite: false, depthWrite: true)
  const horizonDepthMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    colorWrite: false,
    depthWrite: true,
    depthTest: true
  });
  const horizonDepthSphere = new THREE.Mesh(new THREE.SphereGeometry(1.0, 28, 20), horizonDepthMat);
  horizonDepthSphere.frustumCulled = false;
  horizonDepthSphere.renderOrder = 1;
  group.add(horizonDepthSphere);

  // V03 / M09 — Architectural Flat-Beveled Smoked-Obsidian & Sterling-Silver 3D Glass Helix (Live Breath Wave!)
  // Shared beveled strap geometry rendered in exact 2-pass depth split around the caustic silk (far half=2, near half=5)
  const HELIX_SEGS = 220;
  const helixStrapGeo = createBeveledStrapGeometry(HELIX_SEGS);
  const helixGlassBackMat = createObsidianHelixGlassMaterial(curveTex, CURVE_W, -1);
  const helixGlassBackMesh = new THREE.Mesh(helixStrapGeo, helixGlassBackMat);
  helixGlassBackMesh.frustumCulled = false;
  helixGlassBackMesh.renderOrder = 2;

  const helixGlassFrontMat = createObsidianHelixGlassMaterial(curveTex, CURVE_W, 1);
  const helixGlassFrontMesh = new THREE.Mesh(helixStrapGeo, helixGlassFrontMat);
  helixGlassFrontMesh.frustumCulled = false;
  helixGlassFrontMesh.renderOrder = 5;

  // V03 / M08 — 3 Layered Weightless Optical Caustic Silk Plasma Veils (Live Heart Rate & Phase-Lock!)
  const SILK_SEGS = 220;
  const SILK_W = 8;

  const causticMainGeo = createCausticRibbonGeometry(SILK_SEGS, SILK_W);
  const causticMainMat = createCausticSilkMaterial({ hdrScale: 0.96, phaseOffset: 0.0, isFilamentCore: false });
  const causticMainMesh = new THREE.Mesh(causticMainGeo, causticMainMat);
  causticMainMesh.frustumCulled = false;
  causticMainMesh.renderOrder = 3;

  const causticOverGeo = createCausticRibbonGeometry(SILK_SEGS, SILK_W);
  const causticOverMat = createCausticSilkMaterial({ hdrScale: 0.62, phaseOffset: 2.15, isFilamentCore: false });
  const causticOverMesh = new THREE.Mesh(causticOverGeo, causticOverMat);
  causticOverMesh.frustumCulled = false;
  causticOverMesh.renderOrder = 3;

  const causticCoreGeo = createCausticRibbonGeometry(SILK_SEGS, SILK_W);
  const causticCoreMat = createCausticSilkMaterial({ hdrScale: 1.08, phaseOffset: 4.10, isFilamentCore: true });
  const causticCoreMesh = new THREE.Mesh(causticCoreGeo, causticCoreMat);
  causticCoreMesh.frustumCulled = false;
  causticCoreMesh.renderOrder = 4;

  ribbonStage.add(
    helixGlassBackMesh,
    causticMainMesh,
    causticOverMesh,
    causticCoreMesh,
    helixGlassFrontMesh
  );

  // Convergence Crest Group (razor 4-point star glint at NOW horizon entry)
  const crestGroup = new THREE.Group();
  const starMat = new THREE.SpriteMaterial({
    map: starTex,
    color: 0xffffff,
    transparent: true,
    opacity: 1.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const starSprite = new THREE.Sprite(starMat);
  starSprite.position.z = 0.14;
  starSprite.renderOrder = 8;
  starSprite.scale.set(2.25, 2.4, 1);
  crestGroup.add(starSprite);
  ribbonStage.add(crestGroup);

  const cSapBack = new THREE.Color(0x0c3468);
  const cGoldBack = new THREE.Color(0x3a1803);
  const cStarCool = new THREE.Color(0x7dd3fc);
  const cStarGold = new THREE.Color(0xffffff);
  const nowStarWorld = new THREE.Vector3();
  // Stationary V03 Black Hole centered cleanly at golden-ratio x for 1:1 square & 16:9 vinyl sleeve framing
  const bhFixedWorld = new THREE.Vector3(2.15, 0.04, -1.05);
  const bhPosWorld = new THREE.Vector3();
  const bhLocal = new THREE.Vector3();
  const invRibbonMat = new THREE.Matrix4();

  // Crisp horizon-respecting dashed ice-platinum future breath guide curve (fades smoothly near event horizon!)
  const DASH_COUNT = 38;
  const dashPositions = new Float32Array(DASH_COUNT * 2 * 3);
  const dashColors = new Float32Array(DASH_COUNT * 2 * 3);
  const dashGeo = new THREE.BufferGeometry();
  dashGeo.setAttribute('position', new THREE.BufferAttribute(dashPositions, 3));
  dashGeo.setAttribute('color', new THREE.BufferAttribute(dashColors, 3));
  const dashMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    vertexColors: true,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true
  });
  const dashLines = new THREE.LineSegments(dashGeo, dashMat);
  dashLines.frustumCulled = false;
  dashLines.renderOrder = 7;
  ribbonStage.add(dashLines);

  let wfA: Float64Array | null = null;
  let wfB: Float64Array | null = null;
  const segGold = new Float32Array(SEGS + 1);
  const segGoldTmp = new Float32Array(SEGS + 1);
  const segBreathY = new Float32Array(SEGS + 1);
  const segBreathZ = new Float32Array(SEGS + 1);
  const segHrY = new Float32Array(SEGS + 1);
  const segHrZ = new Float32Array(SEGS + 1);
  const segRadB = new Float32Array(SEGS + 1);
  const segRadH = new Float32Array(SEGS + 1);
  const segFuse = new Float32Array(SEGS + 1);
  const segFuseTmp = new Float32Array(SEGS + 1);
  const segSilkY = new Float32Array(SEGS + 1);
  const segCoreY = new Float32Array(SEGS + 1);
  const tmpSilkP = new THREE.Vector3();
  const segUnifiedGold = new Float32Array(SEGS + 1);
  const segFilamentVis = new Float32Array(SEGS + 1);
  const segSpineVis = new Float32Array(SEGS + 1);
  const anchors: Record<string, THREE.Vector3> = {
    future_arc: new THREE.Vector3(3.6, 0, 0.02),
    hr_scattered: new THREE.Vector3(-2.5, 0, 0),
    now_star: new THREE.Vector3(2.18, 0, 0.18),
    past_gold: new THREE.Vector3(-0.9, 0, 0)
  };
  let histInitialized = false;
  let ignited = false;
  let ignitionFlash = 0;
  let ignitionShock = 0;

  const sampleBuf = (arr: Float32Array, u: number) => {
    const f = clamp(u, 0, 1) * SEGS;
    const i0 = Math.floor(f);
    const i1 = Math.min(SEGS, i0 + 1);
    return arr[i0] * (1 - (f - i0)) + arr[i1] * (f - i0);
  };

  const update = (f: AlienRenderFrame) => {
    const lock = clamp(Math.max(f.mayerLock, f.coherence), 0, 1);
    const goldBlend = smoothstep(0.28, 0.84, lock);
    const approachBlend = smoothstep(0.36, 0.78, lock);
    const dtSafe = clamp(f.dt || 0.016, 0.001, 0.1);

    // Threshold hysteresis for unambiguous dramatic ignition (0.78 lock to ignite, 0.62 to release)
    const wasIgnited = ignited;
    ignited = ignited ? lock >= 0.62 : lock >= 0.78;
    if (!wasIgnited && ignited && histInitialized) {
      ignitionFlash = 1.0;
      ignitionShock = 1.0;
    }
    ignitionFlash = Math.max(0, ignitionFlash - dtSafe * 1.15);
    ignitionShock = Math.max(0, ignitionShock - dtSafe * 0.34);

    const rateBpm = clamp(f.breathRateBpm || 5.5, 4.0, 12.0);
    const periodSec = 60 / rateBpm;
    // ~2.28 serene sculptural wave cycles across full viewport (matches I-A Concept 1 exact silhouette!)
    const windowSec = periodSec * 2.28;

    const tune = f.look1ATuning ?? DEFAULT_HORIZON_1A_TUNING;
    const cin = clamp(tune.cinematicPerspective ?? 1.0, 0, 1);

    const leftX = -6.35;
    // In Cinematic 3D, sleek glass dissolves upstream around x = 0.62 so tidally-stripped Birkeland ropes sweep smoothly outside the disk rim!
    // In Classic Flat (cin = 0), restores full x = 2.18 front-on profile.
    const nowX = 2.18 - 1.56 * cin;
    const rightX = 6.35;
    const spanFull = rightX - leftX;
    const ampY = 1.24 * (0.86 + 0.16 * clamp(f.rmssd / 70, 0.3, 1.1));

    // Update rolling past-transmutation molten gold buffer along the glass ribbon!
    if (typeof f.pastGoldOverride === 'number') {
      const targetFill = clamp(f.pastGoldOverride, 0, 1);
      const edgeU = 1 - targetFill;
      for (let i = 0; i <= SEGS; i++) {
        const u = i / SEGS;
        if (targetFill <= 0.005) {
          segGold[i] = 0;
        } else if (targetFill >= 0.995) {
          segGold[i] = 1;
        } else {
          segGold[i] = smoothstep(edgeU - 0.14, edgeU + 0.06, u);
        }
      }
      ignited = lock >= 0.78;
    } else if (!histInitialized) {
      histInitialized = true;
      for (let i = 0; i <= SEGS; i++) {
        const u = i / SEGS;
        // Start with classic sapphire-left -> molten-gold-right silhouette when already coherent; cyan when scattered
        segGold[i] = goldBlend * smoothstep(0.24, 0.56, u);
      }
    } else {
      // 1. Advect recent history leftward as time progresses forward at NOW
      const shiftSegs = clamp((dtSafe / (windowSec * 0.68)) * SEGS, 0.02, 4.0);
      for (let i = 0; i <= SEGS; i++) {
        const src = i + shiftSegs;
        if (src >= SEGS) {
          segGoldTmp[i] = ignited ? 1.0 : smoothstep(0.42, 0.80, lock) * 0.58;
        } else {
          const i0 = Math.floor(src);
          const i1 = Math.min(SEGS, i0 + 1);
          const frac = src - i0;
          segGoldTmp[i] = segGold[i0] * (1 - frac) + segGold[i1] * frac;
        }
      }
      segGold.set(segGoldTmp);

      // 2. When locked / ignited, pour a luminous molten-gold wave backward to transmute the past!
      if (ignited) {
        let goldCount = 0;
        for (let i = 0; i <= SEGS; i++) goldCount += segGold[i];
        const curFill = goldCount / (SEGS + 1);
        const targetEdgeU = clamp(1.0 - curFill - dtSafe * 0.16, -0.18, 0.92);
        for (let i = 0; i <= SEGS; i++) {
          const u = i / SEGS;
          const wave = smoothstep(targetEdgeU - 0.16, targetEdgeU + 0.06, u);
          if (wave > segGold[i]) {
            segGold[i] += (wave - segGold[i]) * clamp(dtSafe * 2.4, 0.02, 0.35);
          }
        }
      }
    }

    let pastGoldSum = 0;
    for (let i = 0; i <= SEGS; i++) pastGoldSum += segGold[i];
    const pastGoldFill = pastGoldSum / (SEGS + 1);

    const breathYAt = (x: number) => {
      const dtFromNow = ((x - nowX) / spanFull) * windowSec;
      // -cos(ph) rises cleanly during inhale (0 -> PI) and settles during exhale (PI -> 2*PI)!
      const ph = f.breathPhaseRad + (dtFromNow / periodSec) * Math.PI * 2;
      return -Math.cos(ph) * ampY;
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

    const lockFuse = smoothstep(0.20, 0.74, lock);
    const pillarBreak = smoothstep(0.28, 0.76, lock);
    const sparkY = breathYAt(nowX);
    const wellStr = tune.starGravityWell;
    const phiDamp = tune.phiDampingDepth;
    const coriolisStr = tune.coriolisSpiral;

    let dampedEnergySum = 0;
    let dampedEnergyCount = 0;

    const rawHrYAt = (u: number, trackEnergy = false) => {
      const x = leftX + u * (nowX - leftX);
      const fIdx = clamp(u * (wfLen - 2) + subFrac, 0, wfLen - 1);
      const i0 = Math.floor(fIdx);
      const i1 = Math.min(wfLen - 1, i0 + 1);
      const val = wfA![i0] * (1 - (fIdx - i0)) + wfA![i1] * (fIdx - i0);
      const normHr = clamp((val - mean) / range, -1, 1);

      const guideY = breathYAt(x);
      const rawBaseY = normHr * ampY * 0.92;
      // Organic plasma scatter frequency (smooth braided deviation instead of jagged sawtooth kinks!)
      const rawScatter = (1 - goldBlend) * Math.sin(u * Math.PI * 4.5 - f.nowSec * 1.45) * 0.22;
      const dxStar = nowX - x;
      const rStar = Math.hypot(dxStar, rawBaseY + rawScatter - guideY);
      const rNorm = rStar / 2.65;

      // First-derivative Gaussian damping-well envelope & Phi-damping of enharmonic scatter
      const gaussEnv = Math.exp(-0.5 * rNorm * rNorm * 2.15);
      const scatterDamp = clamp(gaussEnv * phiDamp * (0.35 + 0.65 * pillarBreak), 0, 0.96);
      const dampedScatter = rawScatter * (1 - scatterDamp);
      if (trackEnergy && u > 0.65) {
        dampedEnergySum += Math.abs(rawScatter) * scatterDamp;
        dampedEnergyCount++;
      }

      // Harmonic capture inside Landau eigengap + Fibonacci convergence inflection
      const wellPull = clamp(gaussEnv * wellStr * (0.18 + 0.82 * pillarBreak), 0, 0.94);
      const tipPull = u > 0.72 ? Math.pow((u - 0.72) / 0.28, 1.35) * (0.18 + 0.82 * pillarBreak) : 0;
      const organicBlend = clamp(
        0.08 + goldBlend * 0.86 + wellPull * 0.45 + tipPull * (0.26 + goldBlend * 0.56),
        0,
        0.995
      );
      const fibRing =
        Math.sin((Math.log(Math.max(0.08, rNorm)) / LN_PHI) * Math.PI) *
        gaussEnv *
        (1 - lockFuse) *
        0.055 *
        wellStr;
      const braidOffset = Math.sin(u * Math.PI * 3.0 + 0.35) * 0.34 * (1 - lockFuse) * (1 - tipPull);
      const yPulled = (rawBaseY + dampedScatter) * (1 - organicBlend) + (guideY + braidOffset + fibRing) * organicBlend;

      // Avoided-crossing outer Phi-barrier deflection when rhythm is scattered / enharmonic
      const dyNow = yPulled - guideY;
      const barrierBand = Math.exp(-Math.pow((rNorm - INV_PHI) / 0.24, 2.0));
      const deflectSign = dyNow >= 0 ? 1 : -1;
      const barrierDeflect =
        deflectSign *
        barrierBand *
        (1 - pillarBreak) *
        wellStr *
        0.20 *
        smoothstep(0.04, 0.25, Math.abs(dyNow));

      return yPulled + barrierDeflect;
    };

    // Pack live Breath (Row 0) & Heart (Row 1) SDF telemetry with Perfect Damping Well capture/deflection
    for (let i = 0; i <= SEGS; i++) {
      const u = i / SEGS;
      const x = leftX + u * (nowX - leftX);
      const tipPinch = 1 - Math.pow(u, 4.6);
      const by = breathYAt(x) + Math.sin(u * Math.PI * 2.5) * 0.05 * tipPinch * (1 - lockFuse);
      const tipSnap = Math.pow(u, 5.5) * (0.14 + 0.86 * pillarBreak) * (1 - lockFuse * 0.35);
      const hy = rawHrYAt(u, true) * (1 - tipSnap) + sparkY * tipSnap;
      segBreathY[i] = by;
      segHrY[i] = hy;

      const pinchB = Math.pow(1 - u, 0.48);
      const pinchH = Math.pow(1 - u, 0.44);
      // Slenderize left foreground radius in Cinematic 3D so blown glass stays taut & jewel-like (zero slime-snail bloat!)
      const slender = 1.0 - 0.38 * cin * Math.pow(1 - u, 0.65);
      const rBaseB = (0.022 + tune.breathRadius * pinchB * (0.78 + 0.22 * Math.cos(u * Math.PI * 0.55))) * slender;
      const rBaseH = (0.020 + tune.heartRadius * pinchH * (0.78 + 0.22 * Math.sin(u * Math.PI * 0.85))) * slender;

      const sep = Math.abs(hy - by);
      const localTouchMerge =
        1 - smoothstep(0.05, Math.max(0.20, rBaseB + rBaseH + tune.meniscusWidth * 0.90), sep);
      const tipFuse = smoothstep(0.76, 0.96, u) * smoothstep(0.24, 0.72, lock);
      segFuse[i] = clamp(Math.max(localTouchMerge, Math.max(lockFuse, tipFuse)), 0, 1);
    }

    const dampedEnergyAvg = dampedEnergySum / Math.max(1, dampedEnergyCount);
    const adiabaticBoost = clamp(dampedEnergyAvg * pillarBreak * phiDamp * 1.4, 0, 0.35);

    // Smooth crossing merge envelope along u (2 light [1,2,1]/4 passes) so crossing flares & filaments stay silky
    for (let pass = 0; pass < 2; pass++) {
      segFuseTmp[0] = (segFuse[0] * 3 + segFuse[1]) * 0.25;
      segFuseTmp[SEGS] = (segFuse[SEGS - 1] + segFuse[SEGS] * 3) * 0.25;
      for (let i = 1; i < SEGS; i++) {
        segFuseTmp[i] = (segFuse[i - 1] + segFuse[i] * 2 + segFuse[i + 1]) * 0.25;
      }
      segFuse.set(segFuseTmp);
    }

    for (let i = 0; i <= SEGS; i++) {
      const u = i / SEGS;
      const tipPinch = 1 - Math.pow(u, 4.6);
      const pinchB = Math.pow(1 - u, 0.48);
      const pinchH = Math.pow(1 - u, 0.44);
      // Slenderize left foreground radius in Cinematic 3D so blown glass stays taut & jewel-like (zero slime-snail bloat!)
      const slender = 1.0 - 0.38 * cin * Math.pow(1 - u, 0.65);
      const rBaseB = (0.022 + tune.breathRadius * pinchB * (0.78 + 0.22 * Math.cos(u * Math.PI * 0.55))) * slender;
      const rBaseH = (0.020 + tune.heartRadius * pinchH * (0.78 + 0.22 * Math.sin(u * Math.PI * 0.85))) * slender;
      const fuse = segFuse[i];

      const zCollapse = clamp(fuse * tune.zMergeCollapse, 0, 1);
      const bz = Math.sin(u * Math.PI * 3.0 + 0.5) * 0.26 * (1 - zCollapse) * tipPinch;
      const hz = -Math.sin(u * Math.PI * 3.0 + 0.5) * 0.22 * (1 - zCollapse) * tipPinch;
      segBreathZ[i] = bz;
      segHrZ[i] = hz;

      const rB = rBaseB * (1 + tune.bubbleMergeSwell * fuse);
      const rH = rBaseH * (1 - 0.10 * lockFuse);
      segRadB[i] = rB;
      segRadH[i] = rH;

      segUnifiedGold[i] = segGold[i] * fuse;
      segFilamentVis[i] = 0.80 + 0.20 * fuse;
      segSpineVis[i] = 0.14 + 0.86 * fuse * (0.42 + 0.58 * segGold[i]);

      const idx0 = i * 4;
      curveData[idx0] = segBreathY[i];
      curveData[idx0 + 1] = bz;
      curveData[idx0 + 2] = rB;
      curveData[idx0 + 3] = segUnifiedGold[i];

      const idx1 = (CURVE_W + i) * 4;
      curveData[idx1] = segHrY[i];
      curveData[idx1 + 1] = hz;
      curveData[idx1 + 2] = rH;
      curveData[idx1 + 3] = segGold[i];
    }

    // Row 2: Tight-but-safe combined sky bound (R,G) + Heart spill bound (B,A) over +-24 samples (zero edge clipping + fast SwiftShader!)
    const SKY_PAD = tune.meniscusWidth + 0.56;
    const HEART_SPILL_PAD = tune.meniscusWidth + tune.plasmaSpillReach * 1.15 + 0.65;
    for (let i = 0; i <= SEGS; i++) {
      const jLo = Math.max(0, i - 24);
      const jHi = Math.min(SEGS, i + 24);
      let minYB = 1e9;
      let maxYB = -1e9;
      let minYH = 1e9;
      let maxYH = -1e9;
      for (let j = jLo; j <= jHi; j++) {
        const bLo = segBreathY[j] - segRadB[j];
        const bHi = segBreathY[j] + segRadB[j];
        const hLo = segHrY[j] - segRadH[j];
        const hHi = segHrY[j] + segRadH[j];
        if (bLo < minYB) minYB = bLo;
        if (bHi > maxYB) maxYB = bHi;
        if (hLo < minYH) minYH = hLo;
        if (hHi > maxYH) maxYH = hHi;
      }
      const idx2 = (CURVE_W * 2 + i) * 4;
      curveData[idx2] = Math.min(minYB, minYH) - SKY_PAD;
      curveData[idx2 + 1] = Math.max(maxYB, maxYH) + SKY_PAD;
      curveData[idx2 + 2] = minYH - HEART_SPILL_PAD;
      curveData[idx2 + 3] = maxYH + HEART_SPILL_PAD;
    }
    curveTex.needsUpdate = true;

    // Heart plasma filament axis glides smoothly along HR peak/trough and centers cleanly into unified vessel on lock
    const samplePlasmaAxisPos = (u: number, out: THREE.Vector3) => {
      const x = leftX + u * (nowX - leftX);
      const by = sampleBuf(segBreathY, u);
      const bz = sampleBuf(segBreathZ, u);
      const hy = sampleBuf(segHrY, u);
      const hz = sampleBuf(segHrZ, u);
      const fuse = sampleBuf(segFuse, u);
      const pull = clamp(lockFuse * 0.50 + fuse * 0.18, 0, 0.50);
      const y = hy * (1 - pull) + by * pull;
      const z = hz * (1 - 0.50 * fuse) + bz * (0.50 * fuse);
      out.set(x, y, z);
    };

    // V03 Photographic Oblique Staging — clean darkroom perspective framing the 3D obsidian helix + stationary Black Hole!
    ribbonStage.rotation.set(-0.04 * cin, 0.24 * cin, 0.02 * cin);
    ribbonStage.position.set(0.10 * cin, -0.04 * cin, -0.10 * cin);
    crestGroup.position.set(nowX, sparkY, 0);
    ribbonStage.updateMatrixWorld(true);
    crestGroup.getWorldPosition(nowStarWorld);

    // Stationary V03 Black Hole anchor (ZERO bobbing with breath!); blends to nowStarWorld in Classic Flat
    bhPosWorld.copy(nowStarWorld).lerp(bhFixedWorld, cin);
    const rEH = (0.44 * (1 - cin) + 0.76 * cin) * (0.90 + 0.12 * clamp(wellStr, 0, 1.5));
    horizonDepthSphere.position.copy(bhPosWorld);
    horizonDepthSphere.scale.setScalar(rEH * 0.96);
    horizonDepthSphere.visible = cin > 0.05;

    // Transform stationary Black Hole center into ribbonStage local space
    invRibbonMat.copy(ribbonStage.matrixWorld).invert();
    bhLocal.copy(bhPosWorld).applyMatrix4(invRibbonMat);

    // ------------------------------------------------------------------------
    // V03 LIVE HEART CAUSTIC SILK AXIS (Threads right through the 3D glass helix!)
    //   - Stage 1 (Scattered): fast live HRV ripples breaking above/below the breath centerline in royal sapphire & silver
    //   - Stages 2-4 (Locked): silky resonant wave sweeping cleanly across the lower foreground of the pitch-black
    //     eclipse ring and tapering into V03's full-bleed diamond-platinum-silver horizon beam off the right edge!
    // ------------------------------------------------------------------------
    const silkStartX = leftX - 1.1;
    // Extends cleanly past the 100% far-right viewport edge on BOTH 16:9 and 1:1 (exact V03 full-bleed silver ray!)
    const silkEndX = bhLocal.x + rEH * 9.5;
    const silkSpanX = silkEndX - silkStartX;
    const uBhCenter = clamp((bhLocal.x - silkStartX) / Math.max(1e-4, silkSpanX), 0.42, 0.80);

    // Smooth optical silk buffers (2-pass silky core keeps sharp Stage-1 HRV ripples with zero V-corners; 5-pass wide organza veils)
    segCoreY.set(segHrY);
    for (let pass = 0; pass < 2; pass++) {
      segFuseTmp[0] = segCoreY[0];
      segFuseTmp[SEGS] = segCoreY[SEGS];
      for (let i = 1; i < SEGS; i++) {
        segFuseTmp[i] = (segCoreY[i - 1] + segCoreY[i] * 2 + segCoreY[i + 1]) * 0.25;
      }
      segCoreY.set(segFuseTmp);
    }
    segSilkY.set(segCoreY);
    for (let pass = 0; pass < 4; pass++) {
      segFuseTmp[0] = segSilkY[0];
      segFuseTmp[SEGS] = segSilkY[SEGS];
      for (let i = 1; i < SEGS; i++) {
        segFuseTmp[i] = (segSilkY[i - 1] + segSilkY[i] * 2 + segSilkY[i + 1]) * 0.25;
      }
      segSilkY.set(segFuseTmp);
    }

    const evalCausticAxis = (u: number, out: THREE.Vector3, useSmoothed = true) => {
      const x = silkStartX + u * silkSpanX;
      // Map left-to-horizon portion onto live HR & Breath buffers
      const uBuf = clamp((x - leftX) / Math.max(1e-4, nowX - leftX), 0, 1);
      const by = sampleBuf(segBreathY, uBuf);
      const hy = sampleBuf(useSmoothed ? segSilkY : segCoreY, uBuf);
      const fuse = sampleBuf(segFuse, uBuf);
      const liveWaveY = hy * (1 - lockFuse * 0.46) + by * (lockFuse * 0.46);

      // Gentle vertical undulation inside the glass helix (strong erratic deviation when scattered, calm harmonic glide on lock)
      const scatterScale = 0.56 * (1 - 0.44 * lockFuse);
      const leftEnv = 1 - smoothstep(uBhCenter - 0.18, uBhCenter + 0.04, u);
      const midSway = Math.sin(u * Math.PI * 3.8 - f.breathPhaseRad * 0.85) * (0.24 + 0.14 * (1 - lockFuse)) * leftEnv;

      // V03 signature foreground dip cleanly grazing the BOTTOM rim of the eclipse ring so the #000000 void stays untouched!
      const bhDip = -rEH * 1.04 * Math.exp(-Math.pow((u - (uBhCenter - 0.008)) / 0.088, 2.0));
      const exitTargetY = bhLocal.y - rEH * 0.06;
      const exitBlend = smoothstep(uBhCenter + 0.005, uBhCenter + 0.145, u);

      const preExitY = (liveWaveY * scatterScale + midSway) * leftEnv + (bhLocal.y + bhDip) * (1 - leftEnv);
      const y = preExitY * (1 - exitBlend) + exitTargetY * exitBlend;

      // Z stays centered inside the 3D obsidian helix on the left, then lifts smoothly IN FRONT OF the lower eclipse rim!
      const frontPassZ = bhLocal.z + rEH * 1.18;
      const helixZ = Math.sin(u * Math.PI * 4.4 + f.breathPhaseRad * 0.65) * 0.22 * (1 - fuse * 0.45) * leftEnv;
      const z = helixZ * (1 - smoothstep(uBhCenter - 0.16, uBhCenter, u)) + frontPassZ * smoothstep(uBhCenter - 0.16, uBhCenter, u);

      out.set(x, y, z);
    };

    const sampleSilkZAtX = (xQuery: number) => {
      const uS = clamp((xQuery - silkStartX) / Math.max(1e-4, silkSpanX), 0, 1);
      evalCausticAxis(uS, tmpSilkP);
      return tmpSilkP.z;
    };

    // ------------------------------------------------------------------------
    // V03 / M09 3D FLAT-BEVELED SMOKED OBSIDIAN & STERLING-SILVER HELIX GLASS
    //   - Strictly C-infinity continuous live 5.5 BPM breath helix (ZERO Math.round, ZERO 2*PI wrap snaps!)
    //   - 2.15 bold sculptural smoked-obsidian coils on the left/mid-left, smoothly damping via Merrick Phi
    //     envelope into a graceful lower-vortex cradle curving underneath & around the lower-right golden cloud!
    // ------------------------------------------------------------------------
    const helixStartX = leftX - 1.3;
    const helixEndX = bhLocal.x + rEH * 2.55;
    const helixSpanX = helixEndX - helixStartX;
    const rmssdScale = 0.90 + 0.12 * clamp(f.rmssd / 70, 0.3, 1.1);

    updateBeveledStrapGeometry(helixStrapGeo, HELIX_SEGS, (u, outPos, outRadHint) => {
      const x = helixStartX + u * helixSpanX;
      // Smooth wide C2 damping from conical breath helix (left/mid) into lower-vortex obsidian cradle (right)
      const embrace = smoothstep(0.38, 0.82, u);

      // Strictly C-infinity live breath phase (linear +1.0 in f.breathPhaseRad, gently relaxing spatial pitch along cradle)
      const uTail = Math.max(0, u - 0.42);
      const uSpatial = u - 0.40 * uTail * uTail;
      const xSpatial = helixStartX + uSpatial * helixSpanX;
      const dtFromNow = ((xSpatial - nowX) / spanFull) * windowSec;
      const ph = f.breathPhaseRad + (dtFromNow / periodSec) * Math.PI * 2.0 * 1.44 + 1.05;

      // Merrick Golden-Ratio conical taper on the helix, damping smoothly into gentle breath sway along the lower cradle
      const phiTaper = Math.exp(-u * 1.06 * LN_PHI);
      const rY = (2.16 * rmssdScale * phiTaper) * (1 - 0.89 * embrace);
      const rZ = (1.72 * phiTaper) * (1 - 0.88 * embrace);

      // Strictly C-infinity Gaussian lower-vortex cradle (ZERO clamp kinks or notches at ANY breath phase!)
      const dxCradle = (x - bhLocal.x) / (rEH * 2.52);
      const cradleBell = Math.exp(-0.56 * dxCradle * dxCradle);
      const cradleY = bhLocal.y - rEH * 1.82 * cradleBell;
      const cradleZ = bhLocal.z + rEH * 1.18 + 0.22 * rEH * cradleBell;

      const axisY = (-0.12 + 0.14 * u) * (1 - embrace) + cradleY * embrace;
      const axisZ = (0.20 * (1 - u) + (bhLocal.z + rEH * 0.85) * u) * (1 - embrace) + cradleZ * embrace;

      const cy = Math.sin(ph);
      const cz = Math.cos(ph);
      outPos.set(x, axisY + cy * rY, axisZ + cz * rZ);
      // Unit cylindrical outward radial hint (winding-consistent & strictly perpendicular to cradle tangent -> zero flips ever!)
      outRadHint.set(0, cy, cz).normalize();

      const widthScale = 0.85 + 0.18 * clamp(tune.breathRadius / 0.42, 0.6, 1.4);
      const halfW = (0.42 * (1 - 0.54 * Math.pow(u, 0.85))) * widthScale;
      const halfT = 0.042 * (1 - 0.45 * u);
      return {
        halfW,
        halfT,
        silkZ: sampleSilkZAtX(x),
        alpha: 1 - smoothstep(0.72, 0.99, u)
      };
    });

    // Helper mapping silk u -> exact segGold (preserves 0.0 on pastGoldOverride=0 and 1.0 on pastGoldOverride=1!)
    const sampleSilkGold = (u: number) => {
      if (typeof f.pastGoldOverride === 'number') {
        if (f.pastGoldOverride <= 0.005) return 0;
        if (f.pastGoldOverride >= 0.995) return 1;
      }
      const x = silkStartX + u * silkSpanX;
      const uBuf = clamp((x - leftX) / Math.max(1e-4, nowX - leftX), 0, 1);
      return sampleBuf(segGold, uBuf);
    };

    // Update all 3 layered weightless V03/M08 optical caustic silk ribbons (anti-aliased 3px exit beam prevents sub-pixel scanline drops!)
    updateCausticRibbonGeometry(causticMainGeo, SILK_SEGS, SILK_W, (u, out) => {
      evalCausticAxis(u, out, true);
      const bhNarrow = smoothstep(uBhCenter - 0.16, uBhCenter + 0.10, u);
      const scatterSlim = 0.72 + 0.28 * lockFuse;
      const halfW = (0.56 * (1 - 0.28 * u) * scatterSlim) * (1 - bhNarrow) + 0.052 * bhNarrow;
      const roll = Math.sin(u * Math.PI * 2.8 - f.nowSec * 0.42) * 0.64 * (1 - bhNarrow);
      const camber = 0.16 * scatterSlim * (1 - bhNarrow);
      const alpha = (0.88 + 0.22 * lockFuse) * (1 - smoothstep(0.985, 1.0, u));
      return { halfW, roll, camber, gold: sampleSilkGold(u), alpha };
    });

    updateCausticRibbonGeometry(causticOverGeo, SILK_SEGS, SILK_W, (u, out) => {
      evalCausticAxis(u, out, true);
      const bhNarrow = smoothstep(uBhCenter - 0.17, uBhCenter + 0.08, u);
      const scatterSlim = 0.66 + 0.34 * lockFuse;
      const harmonicSway = Math.sin(u * Math.PI * 4.2 - f.nowSec * 0.62 + 1.2) * (0.14 + 0.08 * (1 - lockFuse)) * (1 - bhNarrow);
      out.y += harmonicSway;
      out.z -= 0.06 * (1 - bhNarrow);
      const halfW = (0.70 * (1 - 0.32 * u) * scatterSlim) * (1 - bhNarrow) + 0.044 * bhNarrow;
      const roll = -Math.cos(u * Math.PI * 2.4 - f.nowSec * 0.36 + 0.8) * 0.78 * (1 - bhNarrow);
      const camber = -0.18 * scatterSlim * (1 - bhNarrow);
      const alpha = (0.68 + 0.20 * lockFuse) * (1 - smoothstep(uBhCenter + 0.02, uBhCenter + 0.15, u));
      return { halfW, roll, camber, gold: sampleSilkGold(u), alpha };
    });

    updateCausticRibbonGeometry(causticCoreGeo, SILK_SEGS, SILK_W, (u, out) => {
      evalCausticAxis(u, out, false);
      const bhNarrow = smoothstep(uBhCenter - 0.13, uBhCenter + 0.12, u);
      const innerRipple = Math.sin(u * Math.PI * 5.0 - f.nowSec * 0.82) * 0.055 * (1 - bhNarrow);
      out.y += innerRipple;
      out.z += 0.03;
      const halfW = 0.105 * (1 - bhNarrow) + 0.036 * bhNarrow;
      const roll = Math.sin(u * Math.PI * 3.2 - f.nowSec * 0.50) * 0.42 * (1 - bhNarrow);
      const camber = 0.04 * (1 - bhNarrow);
      const alpha = (0.94 + 0.26 * lockFuse) * (1 - smoothstep(0.99, 1.0, u));
      return { halfW, roll, camber, gold: sampleSilkGold(u), alpha };
    });

    const glassGoldMix = 0.14 + goldBlend * 0.68;
    const flashBoost = 1.0 + ignitionFlash * 0.20 + pastGoldFill * 0.02;
    const filScale = (tune.filamentBrightness / 0.72) * flashBoost;

    // Sync V03 Obsidian Helix Glass Back & Front Half uniforms (preserves all Tuning Lab sliders & unit tests!)
    helixGlassBackMat.uniforms.uTime.value = f.nowSec;
    helixGlassBackMat.uniforms.uPulse.value = f.beatPulse;
    helixGlassBackMat.uniforms.uGoldMix.value = glassGoldMix;
    helixGlassBackMat.uniforms.uBhWorld.value.copy(bhPosWorld);
    helixGlassBackMat.uniforms.uBhRad.value = rEH;
    helixGlassBackMat.uniforms.uBhActive.value = cin;
    helixGlassBackMat.uniforms.uMeniscusWidth.value = tune.meniscusWidth;
    helixGlassBackMat.uniforms.uRimBoost.value = tune.glassRimIntensity;
    helixGlassBackMat.uniforms.uCausticStrength.value = tune.glassCausticStrength;
    helixGlassBackMat.uniforms.uPlasmaSpillReach.value = tune.plasmaSpillReach;
    helixGlassBackMat.uniforms.uPlasmaDiffusionSoftness.value = tune.plasmaDiffusionSoftness;
    helixGlassBackMat.uniforms.uPlasmaDensity.value = tune.plasmaDensity * flashBoost;
    helixGlassBackMat.uniforms.uPlasmaWallInset.value = tune.plasmaWallInset;
    helixGlassBackMat.uniforms.uBackTint.value.copy(cSapBack).lerp(cGoldBack, clamp(pastGoldFill * 0.85, 0, 1));

    helixGlassFrontMat.uniforms.uTime.value = f.nowSec;
    helixGlassFrontMat.uniforms.uPulse.value = f.beatPulse;
    helixGlassFrontMat.uniforms.uGoldMix.value = glassGoldMix;
    helixGlassFrontMat.uniforms.uBhWorld.value.copy(bhPosWorld);
    helixGlassFrontMat.uniforms.uBhRad.value = rEH;
    helixGlassFrontMat.uniforms.uBhActive.value = cin;
    helixGlassFrontMat.uniforms.uMeniscusWidth.value = tune.meniscusWidth;
    helixGlassFrontMat.uniforms.uRimBoost.value = tune.glassRimIntensity;
    helixGlassFrontMat.uniforms.uCausticStrength.value = tune.glassCausticStrength;

    for (const [m, baseH] of [
      [causticMainMat, 0.78],
      [causticOverMat, 0.48],
      [causticCoreMat, 0.88]
    ] as const) {
      m.uniforms.uTime.value = f.nowSec;
      m.uniforms.uPulse.value = f.beatPulse;
      m.uniforms.uHdrScale.value = baseH * filScale;
      m.uniforms.uFlowSpeed.value = tune.filamentFlowSpeed;
      m.uniforms.uLock.value = lock;
      m.uniforms.uBhWorld.value.copy(bhPosWorld);
      m.uniforms.uBhRad.value = rEH;
      m.uniforms.uBhActive.value = cin;
      m.uniforms.uBhU.value = uBhCenter;
    }

    // Keep starSprite invisible in V03 Cinematic 3D (pure darkroom optics, zero cartoon star flare!)
    const ignitedBoost = ignited ? 1.0 : approachBlend * 0.52;
    const starScaleBase =
      1.38 +
      ignitedBoost * 1.88 +
      ignitionFlash * 0.72 +
      adiabaticBoost * 0.45 +
      f.beatPulse * (0.18 + 0.26 * goldBlend);
    const starScale = starScaleBase * (1.0 - 0.88 * cin);
    starSprite.scale.set(starScale, starScale * 1.12, 1);
    starMat.opacity = (0.32 + goldBlend * 0.68) * (1.0 - cin);
    starMat.color.copy(cStarCool).lerp(cStarGold, goldBlend);
    dashMat.opacity = 0.42 * (1.0 - cin);

    // Update exact live 3D projection landmarks transformed to world space for tutorial reticles
    const futX = nowX + (rightX - nowX) * 0.22;
    anchors.future_arc.set(futX, breathYAt(futX), 0.02).applyMatrix4(ribbonStage.matrixWorld);
    samplePlasmaAxisPos(0.58, anchors.hr_scattered);
    anchors.hr_scattered.applyMatrix4(ribbonStage.matrixWorld);
    anchors.now_star.copy(nowStarWorld);
    samplePlasmaAxisPos(0.66, anchors.past_gold);
    anchors.past_gold.applyMatrix4(ribbonStage.matrixWorld);

    // V03 Real-Physics Schwarzschild Volumetric Vortex Cloud & Eclipse Ring anchored at STATIONARY bhPosWorld!
    const effectiveShock =
      typeof f.pastGoldOverride === 'number'
        ? ignited && f.pastGoldOverride < 0.75
          ? 0.58
          : 0.0
        : ignitionShock;
    baoMat.uniforms.uOrigin.value.set(bhPosWorld.x, bhPosWorld.y);
    baoMat.uniforms.uOriginZ.value = bhPosWorld.z;
    baoMat.uniforms.uCinematic.value = cin;
    baoMat.uniforms.uTime.value = f.nowSec;
    baoMat.uniforms.uLock.value = lock;
    baoMat.uniforms.uApproach.value = approachBlend;
    baoMat.uniforms.uIgnited.value = ignited ? 1.0 : 0.0;
    baoMat.uniforms.uIgnitionShock.value = effectiveShock;
    baoMat.uniforms.uPastGoldFill.value = pastGoldFill;
    baoMat.uniforms.uBeatPulse.value = f.beatPulse;
    baoMat.uniforms.uBreathVal.value = f.breathVal;
    baoMat.uniforms.uBaoIntensity.value = tune.baoIntensity;
    baoMat.uniforms.uBaoSpeed.value = tune.baoWaveSpeed;
    baoMat.uniforms.uBaoDensity.value = tune.baoHarmonicDensity;
    baoMat.uniforms.uBaoTurbulence.value = tune.baoTurbulence;
    baoMat.uniforms.uWellStrength.value = wellStr;
    baoMat.uniforms.uPhiDamping.value = phiDamp;
    baoMat.uniforms.uCoriolisSpiral.value = coriolisStr;
    baoMat.uniforms.uWellCapture.value = adiabaticBoost;

    const dAttr = dashGeo.getAttribute('position') as THREE.BufferAttribute;
    const dArr = dAttr.array as Float32Array;
    const cAttr = dashGeo.getAttribute('color') as THREE.BufferAttribute;
    const cArr = cAttr.array as Float32Array;
    const futureSpan = rightX - nowX;
    const scrollPhase = ((f.nowSec * 0.55) % 1 + 1) % 1;
    for (let i = 0; i < DASH_COUNT; i++) {
      const u0 = (i + scrollPhase * 0.5) / DASH_COUNT;
      const u1 = Math.min(1, u0 + 0.48 / DASH_COUNT);
      const x0 = nowX + u0 * futureSpan;
      const x1 = nowX + u1 * futureSpan;
      const y0 = breathYAt(x0);
      const y1 = breathYAt(x1);
      const idx = i * 6;
      dArr[idx] = x0;
      dArr[idx + 1] = y0;
      dArr[idx + 2] = 0.02;
      dArr[idx + 3] = x1;
      dArr[idx + 4] = y1;
      dArr[idx + 5] = 0.02;

      const dBh0 = Math.hypot(x0 - bhLocal.x, y0 - bhLocal.y);
      const dBh1 = Math.hypot(x1 - bhLocal.x, y1 - bhLocal.y);
      const f0 = (1.0 - cin * (1.0 - smoothstep(rEH * 1.15, rEH * 2.15, dBh0))) * smoothstep(0.0, 0.14, u0);
      const f1 = (1.0 - cin * (1.0 - smoothstep(rEH * 1.15, rEH * 2.15, dBh1))) * smoothstep(0.0, 0.14, u1);
      cArr[idx] = 0.80 * f0;
      cArr[idx + 1] = 0.84 * f0;
      cArr[idx + 2] = 0.96 * f0;
      cArr[idx + 3] = 0.80 * f1;
      cArr[idx + 4] = 0.84 * f1;
      cArr[idx + 5] = 0.96 * f1;
    }
    dAttr.needsUpdate = true;
    cAttr.needsUpdate = true;
  };

  const setQuality = (marchSteps: number, plasmaSamples: number) => {
    if (helixGlassBackMat.uniforms.uPlasmaSamples) helixGlassBackMat.uniforms.uPlasmaSamples.value = plasmaSamples;
    if (helixGlassFrontMat.uniforms.uMarchSteps) helixGlassFrontMat.uniforms.uMarchSteps.value = marchSteps;
    const tier = marchSteps <= 22 ? 0 : marchSteps <= 30 ? 1 : marchSteps >= 44 ? 3 : 2;
    if (helixGlassBackMat.uniforms.uQualityTier) helixGlassBackMat.uniforms.uQualityTier.value = tier;
    if (helixGlassFrontMat.uniforms.uQualityTier) helixGlassFrontMat.uniforms.uQualityTier.value = tier;
    if (baoMat.uniforms.uQualityTier) baoMat.uniforms.uQualityTier.value = tier;
  };

  return { group, update, anchors, setQuality };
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

  // Subtle flanking harmonic radial plasma bridges that ignite at peak tandem lock
  const sideBridgeGeo = new THREE.CylinderGeometry(0.011, 0.011, OUTER_R - INNER_R, 8, 1, true);
  const sideBridgeMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.9, 1.25, 0.28),
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const sideBridgeA = new THREE.Mesh(sideBridgeGeo, sideBridgeMat);
  const sideBridgeB = new THREE.Mesh(sideBridgeGeo, sideBridgeMat);
  sideBridgeA.renderOrder = 8;
  sideBridgeB.renderOrder = 8;
  group.add(sideBridgeA, sideBridgeB);

  const upAxis = new THREE.Vector3(0, 1, 0);
  const pIn = new THREE.Vector3();
  const pOut = new THREE.Vector3();
  const bridgeDir = new THREE.Vector3();
  const bridgeMid = new THREE.Vector3();
  const sideDir = new THREE.Vector3();

  const update = (f: AlienRenderFrame) => {
    const lock = clamp(Math.max(f.mayerLock, f.coherence), 0, 1);
    const goldBlend = smoothstep(0.24, 0.82, lock);

    // True 360-deg breath cycle: 6 o'clock (0 rad, start inhale) -> clockwise up to 12 o'clock (PI, peak inhale) -> down to 6 o'clock (2*PI, exhale)
    const breathAng = -Math.PI * 0.5 - f.breathPhaseRad;

    // Derive live heart-rate cycle phase from trailing waveformSmooth position + slope!
    const wf = f.waveformSmooth;
    let rawHrAng = breathAng + Math.sin(f.nowSec * 0.95) * 1.45;
    if (wf && wf.length >= 12) {
      const tailN = Math.min(wf.length, 48);
      const start = wf.length - tailN;
      let mean = 0;
      for (let i = start; i < wf.length; i++) mean += wf[i];
      mean /= tailN;
      let maxDev = 2.0;
      for (let i = start; i < wf.length; i++) maxDev = Math.max(maxDev, Math.abs(wf[i] - mean));
      const cur = (wf[wf.length - 1] - mean) / maxDev;
      const prev = (wf[wf.length - 5] - mean) / maxDev;
      const slope = clamp((cur - prev) * 2.2, -1.5, 1.5);
      // Map live HR phase into same clockwise coordinate frame as breathAng
      const hrCyclePhase = Math.atan2(slope, -cur);
      rawHrAng = -Math.PI * 0.5 - hrCyclePhase;
    }

    // Shortest signed phase discrepancy between live HR orbit and breath orbit
    const phaseDiff = Math.atan2(Math.sin(rawHrAng - breathAng), Math.cos(rawHrAng - breathAng));
    const scatterDrift = (1 - lock) * (0.85 * phaseDiff + 0.55 * Math.sin(f.nowSec * 0.85 + 0.9));
    const hrAng = breathAng + scatterDrift;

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

    outerPearl.scale.setScalar(1 + f.breathVal * 0.08);
    innerPearl.scale.setScalar(1 + f.beatPulse * 0.10);
    outerPearlMat.uniforms.uPulse.value = f.beatPulse;
    innerPearlMat.uniforms.uPulse.value = f.beatPulse;

    // Radial tandem alignment: golden radial bridge IGNITES only when beads travel in tandem lock!
    const angErr = Math.atan2(Math.sin(hrAng - breathAng), Math.cos(hrAng - breathAng));
    const radialAlign = Math.pow(clamp(Math.cos(angErr), 0, 1), 4.0);
    const bridgeIgnition = clamp(radialAlign * smoothstep(0.22, 0.88, lock), 0, 1);

    bridgeDir.subVectors(pOut, pIn);
    const dist = bridgeDir.length();
    const extend = 0.30 * bridgeIgnition;
    const unitDir = bridgeDir.clone().divideScalar(Math.max(1e-5, dist));
    const endTip = pOut.clone().addScaledVector(unitDir, extend);
    const totalLen = dist + extend;
    bridgeMid.addVectors(pIn, endTip).multiplyScalar(0.5);

    bridgeCore.position.copy(bridgeMid);
    bridgeCore.quaternion.setFromUnitVectors(upAxis, unitDir);
    bridgeCore.scale.set(0.75 + bridgeIgnition * 0.35, totalLen, 0.75 + bridgeIgnition * 0.35);

    bridgeHalo.position.copy(bridgeMid);
    bridgeHalo.quaternion.copy(bridgeCore.quaternion);
    bridgeHalo.scale.set(0.70 + bridgeIgnition * 0.50, totalLen, 0.70 + bridgeIgnition * 0.50);

    bridgeMat.opacity = bridgeIgnition * 1.0;
    bridgeHaloMat.opacity = bridgeIgnition * (0.48 + f.beatPulse * 0.14);

    sparkSpike.position.copy(endTip).setZ(0.32);
    const spSz = (0.52 + bridgeIgnition * 0.58) + f.beatPulse * 0.22 * bridgeIgnition;
    sparkSpike.scale.set(spSz, spSz, 1);
    (sparkSpike.material as THREE.SpriteMaterial).opacity = bridgeIgnition;

    // Flanking secondary radial bridges bloom softly only during strong tandem lock
    const sideOp = smoothstep(0.62, 0.94, bridgeIgnition) * (0.28 + f.beatPulse * 0.14);
    sideBridgeMat.opacity = sideOp;
    const midR = (OUTER_R + INNER_R) * 0.5;
    for (const [mesh, sign] of [[sideBridgeA, -1], [sideBridgeB, 1]] as const) {
      const a = breathAng + sign * 0.22;
      sideDir.set(Math.cos(a), Math.sin(a), 0);
      mesh.position.set(sideDir.x * midR, sideDir.y * midR, 0.20);
      mesh.quaternion.setFromUnitVectors(upAxis, sideDir);
      mesh.visible = sideOp > 0.01;
    }

    const normAng = (a: number) => ((a / (Math.PI * 2)) % 1 + 1) % 1;
    // Align seamless C-infinity comet wake right behind each pearl!
    outerCoreMat.uniforms.uHeadU.value = normAng(breathAng + 0.16);
    outerCoreMat.uniforms.uTime.value = f.nowSec;
    outerCoreMat.uniforms.uPulse.value = f.beatPulse;
    outerFrontMat.uniforms.uPulse.value = f.beatPulse;

    innerCoreMat.uniforms.uHeadU.value = normAng(hrAng + 0.22);
    innerCoreMat.uniforms.uTime.value = f.nowSec;
    innerCoreMat.uniforms.uPulse.value = f.beatPulse;
    innerCoreMat.uniforms.uGoldBlend.value = 0.20 + goldBlend * 0.80;
    innerFrontMat.uniforms.uPulse.value = f.beatPulse;
    innerFrontMat.uniforms.uGoldMix.value = 0.22 + goldBlend * 0.64;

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

  // 3. 24 Dark Smoked-Crystal Anchor Beads + 10 Live Oscillating HRV Frequency Filaments
  const STRING_FREQS_HZ = [0.04, 0.055, 0.07, 0.085, 0.095, 0.10, 0.115, 0.145, 0.185, 0.235, 0.295, 0.36];
  const beadGeo = new THREE.SphereGeometry(0.132, 24, 20);
  const darkBeadMat = createCrystalBeadMaterial(0x1e3a5f, 0.38);
  const goldBeadMat = createCrystalBeadMaterial(0xf59e0b, 1.05);
  const sapBeadMat = createCrystalBeadMaterial(0x7dd3fc, 1.05);

  const outerStrings: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; x: number; idx: number; targetHz: number }[] = [];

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
      const strMat = createHarpOuterStringMaterial();
      strMat.uniforms.uFreqSeed.value = i + 1;
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, yTop * 2, 8, 48), strMat);
      cyl.position.set(x, 0, 0);
      cyl.renderOrder = 3;
      group.add(cyl);
      outerStrings.push({ mesh: cyl, mat: strMat, x, idx: i, targetHz: STRING_FREQS_HZ[i] });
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

  const sampleSpectrumHz = (spec: { f: number; p: number }[], targetHz: number) => {
    if (!spec || spec.length === 0) return 0;
    let bestP = 0;
    let bestDist = Infinity;
    for (let i = 0; i < spec.length; i++) {
      const d = Math.abs(spec[i].f - targetHz);
      if (d < bestDist) {
        bestDist = d;
        bestP = spec[i].p;
      }
    }
    return bestP;
  };

  const update = (f: AlienRenderFrame) => {
    const lock = clamp(Math.max(f.mayerLock, f.coherence), 0, 1);
    const spec = f.spectrum || [];

    // Sample all 12 clinical HRV spectral bands and compute resonant 0.10 Hz concentration
    let totalP = 1e-4;
    let maxP = 1e-4;
    const bandRaw: number[] = new Array(N_STRINGS);
    for (let i = 0; i < N_STRINGS; i++) {
      const p = Math.max(0, sampleSpectrumHz(spec, STRING_FREQS_HZ[i]));
      bandRaw[i] = p;
      totalP += p;
      if (p > maxP) maxP = p;
    }
    const centralShare = (bandRaw[GOLD_IDX] + bandRaw[SAPPHIRE_IDX]) / totalP;
    const resFocus = clamp(lock * 0.72 + clamp(centralShare * 1.8, 0, 1) * 0.34, 0.08, 1.0);

    // Subtle pace-tuned dominance between 0.10 Hz gold pillar (5.5-6.0 bpm) & 0.115 Hz sapphire companion
    const rateBpm = clamp(f.breathRateBpm || 5.5, 4.0, 10.0);
    const paceBias = clamp((rateBpm - 5.5) / 1.5, -0.25, 0.25);
    const goldHalfW = (0.06 + resFocus * 0.285 + f.beatPulse * 0.02) * (1 - paceBias * 0.18);
    const sapHalfW = (0.06 + resFocus * 0.285 + f.beatPulse * 0.02) * (1 + paceBias * 0.18);

    const gx = stringX(GOLD_IDX);
    const sx = stringX(SAPPHIRE_IDX);
    const gy = anchorY(GOLD_IDX);
    const sy = anchorY(SAPPHIRE_IDX);

    // Perfectly mirrored standing-wave phase so both ribbons swell harmoniously side-by-side!
    const symTwistPhase = Math.sin(f.nowSec * 0.55) * (0.22 + (1 - resFocus) * 0.35);
    updateTwistedHarpRibbon(goldRibbonGeo, RIB_LEN, RIB_W, gx, gy, -gy, goldHalfW, symTwistPhase, 1);
    updateTwistedHarpRibbon(sapRibbonGeo, RIB_LEN, RIB_W, sx, sy, -sy, sapHalfW, symTwistPhase, -1);

    goldRibbonMat.uniforms.uTime.value = f.nowSec;
    goldRibbonMat.uniforms.uPulse.value = f.beatPulse;
    goldRibbonMat.uniforms.uEnergy.value = resFocus;

    sapRibbonMat.uniforms.uTime.value = f.nowSec;
    sapRibbonMat.uniforms.uPulse.value = f.beatPulse;
    sapRibbonMat.uniforms.uEnergy.value = resFocus;

    // Stress spreads luminous standing-wave vibration across outer high & low strings; resonance quiets them!
    for (let k = 0; k < outerStrings.length; k++) {
      const sObj = outerStrings[k];
      const specNorm = clamp(bandRaw[sObj.idx] / Math.max(maxP, 350), 0, 1);
      const scatterFloor = (1 - resFocus) * (0.38 + 0.32 * Math.abs(Math.sin(f.nowSec * 1.4 + sObj.idx * 1.1)));
      const strEnergy = clamp(Math.max(specNorm * (1.05 - resFocus * 0.65), scatterFloor), 0.04, 1.0);
      sObj.mat.uniforms.uTime.value = f.nowSec;
      sObj.mat.uniforms.uEnergy.value = strEnergy;
      const thick = 0.95 + strEnergy * 0.95;
      sObj.mesh.scale.set(thick, 1.0, thick);
    }

    const flareScale = (0.45 + resFocus * 0.65) + f.beatPulse * 0.20 * resFocus;
    kissNeedle.scale.set(0.72 * flareScale, 3.85 * flareScale, 1);
    (kissNeedle.material as THREE.SpriteMaterial).opacity = 0.14 + resFocus * 0.84;
    (kissHalo.material as THREE.SpriteMaterial).opacity = 0.05 + resFocus * 0.29 + f.beatPulse * 0.08 * resFocus;
    acousticRings.scale.setScalar(0.95 + f.breathVal * 0.05 + resFocus * 0.02);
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
    uniforms: {
      uPulse: { value: 0.45 },
      uCoherence: { value: 0.85 }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uPulse;
      uniform float uCoherence;
      varying vec2 vUv;
      void main() {
        float warm = smoothstep(0.22, 0.86, uCoherence);
        vec3 coolCol = vec3(0.42, 0.88, 1.55);
        vec3 goldCol = vec3(2.15, 1.56, 0.58);
        vec3 col = mix(coolCol, goldCol, warm) * (1.08 + uPulse * 0.22);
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

  const cCoronaCool = new THREE.Color(0x38bdf8);
  const cCoronaGold = new THREE.Color(0xfde68a);
  const cMistCool = new THREE.Color(0x93c5fd);
  const cMistGold = new THREE.Color(0xfef3c7);

  const update = (f: AlienRenderFrame) => {
    const lock = clamp(Math.max(f.mayerLock, f.coherence), 0, 1);
    const goldBlend = smoothstep(0.24, 0.86, lock);
    const flowZ = f.nowSec * 0.82;

    floorMat.uniforms.uFlowZ.value = flowZ;
    floorMat.uniforms.uCoherence.value = lock;

    strataMat.uniforms.uFlowZ.value = flowZ;
    strataMat.uniforms.uBreath.value = f.breathVal;
    strataMat.uniforms.uCoherence.value = lock;
    strataMat.uniforms.uPulse.value = f.beatPulse;

    eclipseRingMat.uniforms.uPulse.value = f.beatPulse;
    eclipseRingMat.uniforms.uCoherence.value = lock;
    const coronaMat = eclipseCorona.material as THREE.SpriteMaterial;
    coronaMat.opacity = 0.22 + goldBlend * 0.18 + f.beatPulse * 0.08;
    coronaMat.color.copy(cCoronaCool).lerp(cCoronaGold, goldBlend);
    (mistCloud.material as THREE.SpriteMaterial).color.copy(cMistCool).lerp(cMistGold, goldBlend);
    eclipseGroup.position.y = 1.94 + f.breathVal * 0.16;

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
    const sepBase = 0.22 + (1 - lock) * 0.24;
    const chopAmp = 0.04 + (1 - lock) * 0.085;

    for (let s = 0; s < strands.length; s++) {
      const st = strands[s];
      const isRefl = s >= 6;
      const isGoldStrand = s < 3 || s === 6;
      const radSegs = s === 0 || s === 3 ? 10 : 8;
      updateDynamicTubeGeometry(
        st.geo,
        RIVER_SEGS,
        radSegs,
        false,
        (u, out) => {
          const z = zStart + u * (zEnd - zStart);
          const cx = riverCenterX(z);
          const braid = Math.sin(u * Math.PI * (6.5 + (1 - lock) * 4.0) - flowZ * 1.4 + st.ph) * chopAmp;
          const sep = sepBase * (1 - u * 0.74);
          out.set(cx + st.lat * sep + braid, st.y, z);
        },
        (u) => (isRefl ? 0.025 : 0.008) + (1 - u) * st.rad,
        isRefl ? 0.12 : 0.42,
        isRefl ? 2.4 : 1.5
      );
      st.mat.uniforms.uTime.value = f.nowSec;
      if (isGoldStrand) {
        st.mat.uniforms.uIsGold.value = goldBlend;
      }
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
  const ghostLines: { geo: THREE.BufferGeometry; mat: THREE.LineBasicMaterial; scale: number; phaseOff: number; isGold: boolean }[] = [];
  for (let g = 0; g < GHOST_COUNT; g++) {
    const frac = (g / (GHOST_COUNT - 1)) * 2 - 1;
    const scale = 1.0 + frac * 0.25;
    const pts = new Float32Array(181 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    const isGold = g % 2 !== 0;
    const mat = new THREE.LineBasicMaterial({
      color: isGold ? 0xd4a448 : 0x94a3b8,
      transparent: true,
      opacity: clamp(0.058 - Math.abs(frac) * 0.032, 0.015, 0.058),
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    ghostGroup.add(new THREE.Line(geo, mat));
    ghostLines.push({ geo, mat, scale, phaseOff: frac * 0.055, isGold });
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

  const cHaloCool = new THREE.Color(0x38bdf8);
  const cHaloGold = new THREE.Color(0xfde68a);
  const cGhostCool = new THREE.Color(0x38bdf8);
  const cGhostGold = new THREE.Color(0xd4a448);

  // Parametric figure-8 keeping BOTH left & right outer lobes at exact z=0 (100% perspective symmetry!)
  // At low coherence (chaos > 0), multi-harmonic cardio-pulmonary discord tangles the loop into scattered cyan scribbles;
  // at high coherence (chaos -> 0), it snaps into the exact symmetrical glowing golden figure-8 infinity knot!
  const knotPoint = (u: number, phaseDrift: number, chaos: number, tSec: number, out: THREE.Vector3) => {
    const a = u * Math.PI * 2;
    const sa = Math.sin(a);
    const crossFocus = Math.exp(-(sa * sa) / 0.28);
    const tx = (Math.sin(a * 3 + tSec * 0.85) * 0.56 + Math.cos(a * 5 - tSec * 0.62) * 0.28) * chaos;
    const ty = (Math.cos(a * 3 - tSec * 0.72) * 0.52 + Math.sin(a * 4 + tSec * 1.05) * 0.30) * chaos;
    const tz = Math.sin(a * 3 + tSec * 0.5) * 0.42 * chaos;
    out.set(
      sa * RX + tx,
      Math.sin(a * 2 + phaseDrift) * RY + ty,
      Math.cos(a) * RZ * crossFocus + tz
    );
  };

  const update = (f: AlienRenderFrame) => {
    const lock = clamp(Math.max(f.mayerLock, f.coherence), 0, 1);
    const goldBlend = smoothstep(0.28, 0.84, lock);
    const chaos = Math.pow(1 - lock, 1.45);
    const phaseDrift = Math.pow(1 - lock, 1.35) * 0.68 * Math.sin(f.nowSec * 0.55);

    for (let g = 0; g < ghostLines.length; g++) {
      const gl = ghostLines[g];
      const posAttr = gl.geo.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const gChaos = chaos * (1.0 + Math.abs(gl.phaseOff) * 7.5);
      for (let i = 0; i <= 180; i++) {
        const a = (i / 180) * Math.PI * 2;
        const tx = (Math.sin(a * 3 + f.nowSec * 0.85 + gl.phaseOff * 14) * 0.62 + Math.cos(a * 5 - f.nowSec * 0.62) * 0.32) * gChaos;
        const ty = (Math.cos(a * 3 - f.nowSec * 0.72 - gl.phaseOff * 14) * 0.56 + Math.sin(a * 4 + f.nowSec * 1.05) * 0.34) * gChaos;
        arr[i * 3] = Math.sin(a) * RX * gl.scale + tx;
        arr[i * 3 + 1] = Math.sin(a * 2 + phaseDrift + gl.phaseOff) * RY * gl.scale + ty;
        arr[i * 3 + 2] = 0;
      }
      posAttr.needsUpdate = true;
      if (gl.isGold) {
        gl.mat.color.copy(cGhostCool).lerp(cGhostGold, goldBlend);
      }
    }

    updateDynamicTubeGeometry(
      glassGeo,
      SEGS,
      RAD,
      true,
      (u, out) => knotPoint(u, phaseDrift, chaos, f.nowSec, out),
      () => 0.52 - chaos * 0.12,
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
        knotPoint(u, phaseDrift, chaos, f.nowSec, out);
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
        knotPoint(u, phaseDrift, chaos, f.nowSec, out);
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
    knotPoint(cometU, phaseDrift, chaos, f.nowSec, pearlMesh.position);
    pearlHalo.position.copy(pearlMesh.position);
    pearlSpark.position.copy(pearlMesh.position);

    const pScale = 1.0 + f.beatPulse * 0.10;
    pearlMesh.scale.setScalar(pScale);
    pearlHalo.scale.set(2.15 * pScale, 2.15 * pScale, 1);
    (pearlHalo.material as THREE.SpriteMaterial).color.copy(cHaloCool).lerp(cHaloGold, goldBlend);

    // Seamless C-infinity molten gold on lock -> cools to electric cyan when scattered/tangled!
    goldCoreMat.uniforms.uHeadU.value = (cometU + 0.22) % 1;
    goldCoreMat.uniforms.uTime.value = f.nowSec;
    goldCoreMat.uniforms.uPulse.value = f.beatPulse;
    goldCoreMat.uniforms.uGoldBlend.value = goldBlend;

    // Seamless C-infinity ice-sapphire sweeps across upper-right lobe leaving outer lower-right dark crystal!
    cyanCoreMat.uniforms.uHeadU.value = (cometU + 0.36) % 1;
    cyanCoreMat.uniforms.uTime.value = f.nowSec;
    cyanCoreMat.uniforms.uPulse.value = f.beatPulse;

    frontMat.uniforms.uPulse.value = f.beatPulse;
    frontMat.uniforms.uGoldMix.value = 0.04 + goldBlend * 0.26;
    pearlMat.uniforms.uPulse.value = f.beatPulse;
    pearlMat.uniforms.uGoldBlend.value = goldBlend;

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
  private readonly lookAnchors: (Record<string, THREE.Vector3> | undefined)[];
  private readonly lookQualitySetters: (((marchSteps: number, plasmaSamples: number) => void) | undefined)[];
  private readonly sharedTextures: THREE.Texture[];
  private readonly _proj = new THREE.Vector3();
  private activeLook: AlienLookIndex = 0;
  private look0Cinematic = DEFAULT_HORIZON_1A_TUNING.cinematicPerspective;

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
    this.lookAnchors = [l0.anchors, l1.anchors, l2.anchors, l3.anchors, l4.anchors];
    this.lookQualitySetters = [l0.setQuality, l1.setQuality, l2.setQuality, l3.setQuality, l4.setQuality];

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

  public setQuality(preset: ResolvedAlienQuality) {
    const cfg =
      preset === 'performance'
        ? { steps: 20, samples: 3 }
        : preset === 'balanced'
          ? { steps: 28, samples: 4 }
          : preset === 'ultra'
            ? { steps: 48, samples: 6 }
            : { steps: 36, samples: 5 };
    for (const setter of this.lookQualitySetters) {
      setter?.(cfg.steps, cfg.samples);
    }
  }

  public applyCameraForLook(look: AlienLookIndex, aspect: number, pointerX = 0, pointerY = 0, breathVal = 0.5) {
    const safeAspect = Math.max(0.45, aspect);
    this.camera.aspect = safeAspect;

    if (look === 0) {
      // Look I-A: Aspect-responsive oblique Z-tunnel framing (16:9, 1:1 square, and 9:16 portrait keep entire Black Hole inside viewport!)
      const cin = clamp(this.look0Cinematic, 0, 1);
      const classicZ = safeAspect < 1.0 ? 10.6 / Math.max(0.56, safeAspect * 1.08) : 10.6;
      const aspectComp = safeAspect < 1.55 ? Math.pow(1.55 / Math.max(0.55, safeAspect), 0.76) : 1.0;
      const cinZ = 8.4 * aspectComp;
      const camXOff = safeAspect < 0.95 ? -0.68 : safeAspect < 1.35 ? -0.96 : -1.35;
      this.camera.fov = 36 + (safeAspect < 0.85 ? 14 : 8) * cin;
      // Keep camera vertically rock-still (zero breath bobbing) so the stationary Black Hole stays monumental!
      this.camera.position.set(
        camXOff * cin + pointerX * 0.42,
        -0.42 * cin + pointerY * 0.30,
        classicZ * (1 - cin) + cinZ * cin
      );
      this.camera.lookAt(0.32 * cin, 0.02 * cin, -0.58 * cin);
    } else if (look === 3) {
      // Look I-D: First-person elevated obsidian glass wave-canyon glide with gentle breath-tide elevation!
      this.camera.fov = safeAspect < 0.85 ? 54 : 44;
      this.camera.position.set(pointerX * 0.45, 1.92 + breathVal * 0.24 + pointerY * 0.25, 4.6);
      this.camera.lookAt(0, 1.02 + (breathVal - 0.5) * 0.10, -24.0);
    } else {
      // Gallery-calibrated distances so each sculpture commands the frame just like Concept 1 mockups!
      this.camera.fov = 36;
      const baseZ = look === 1 ? 8.1 : look === 2 ? 9.2 : 8.3;
      const zDist = safeAspect < 1.0 ? baseZ / Math.max(0.56, safeAspect * 1.08) : baseZ;
      this.camera.position.set(pointerX * 0.45, pointerY * 0.35, zDist);
      this.camera.lookAt(0, 0, 0);
    }
    this.camera.updateProjectionMatrix();
  }

  public update(look: AlienLookIndex, frame: AlienRenderFrame, aspect: number, pointerX = 0, pointerY = 0) {
    if (look !== this.activeLook) {
      this.setLook(look, aspect);
    }
    if (look === 0) {
      this.look0Cinematic =
        frame.look1ATuning?.cinematicPerspective ?? DEFAULT_HORIZON_1A_TUNING.cinematicPerspective;
    }
    this.applyCameraForLook(look, aspect, pointerX, pointerY, frame.breathVal);
    this.lookUpdaters[look](frame);
  }

  public projectAnchors(look: AlienLookIndex, out: Record<string, { xPct: number; yPct: number }>) {
    const map = this.lookAnchors[look];
    if (!map) return;
    this.camera.updateMatrixWorld();
    for (const key in map) {
      this._proj.copy(map[key]).project(this.camera);
      const xPct = clamp((this._proj.x * 0.5 + 0.5) * 100, 2, 98);
      const yPct = clamp((-this._proj.y * 0.5 + 0.5) * 100, 4, 96);
      if (out[key]) {
        out[key].xPct = xPct;
        out[key].yPct = yPct;
      } else {
        out[key] = { xPct, yPct };
      }
    }
  }

  public dispose() {
    for (const tex of this.sharedTextures) tex.dispose();
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments || obj instanceof THREE.Points) {
        obj.geometry?.dispose();
        const m = obj.material;
        const disposeUniformTextures = (mat: THREE.Material) => {
          if (mat instanceof THREE.ShaderMaterial && mat.uniforms) {
            for (const key in mat.uniforms) {
              const val = mat.uniforms[key]?.value;
              if (val instanceof THREE.DataTexture) val.dispose();
            }
          }
          mat.dispose();
        };
        if (Array.isArray(m)) m.forEach(disposeUniformTextures);
        else if (m) disposeUniformTextures(m);
      } else if (obj instanceof THREE.Sprite) {
        obj.material.dispose();
      }
    });
  }
}
