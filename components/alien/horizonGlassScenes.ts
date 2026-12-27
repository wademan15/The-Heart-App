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
  computeHorizonChaseLagX,
  createStarLock,
  createTravel,
  softNormalizeHrOffset,
  starLockReach,
  type AlienLookIndex,
  type AlienRenderFrame,
  type HorizonLook1ATuning,
  type ResolvedAlienQuality
} from './alienTypes.ts';
import {
  createAstrolabeDialMaterial,
  createCanyonMirrorFloorMaterial,
  createCanyonRiverMaterial,
  createConcentricHairlineRings,
  createCrystalBeadMaterial,
  createGlassStrataSheetMaterial,
  createHarpOuterStringMaterial,
  createHarpRibbonMaterial,
  createHorologicalBezelMaterial,
  createLiquidCoreMaterial,
  createPhasePearlMaterial,
  createSmokedGlassBackMaterial,
  createSmokedGlassTubeMaterial,
  createSoftGlowTexture,
  createStarLensTexture,
  createVerticalLightBladeTexture
} from './horizonGlassShaders.ts';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Monotonic frame-reference & timestamp clock for 60 fps shaders/scenes.
 * Prevents double-stepping when WebGL RAF reads the same frame object twice,
 * while snapping cleanly on first frame, tab resume (>250 ms), or static single-frame renders.
 */
export function createFrameClock() {
  let lastFrame: AlienRenderFrame | null = null;
  let lastNowSec = -1;
  return (f: AlienRenderFrame) => {
    const nowSec = f.clockSec ?? f.nowSec;
    if (f === lastFrame && nowSec === lastNowSec) {
      return { dt: 0, reset: false };
    }
    const rawDelta = nowSec - lastNowSec;
    const reset = lastFrame === null || rawDelta <= 0 || rawDelta > 0.25;
    lastFrame = f;
    lastNowSec = nowSec;
    return { dt: reset ? 0 : rawDelta, reset };
  };
}

/**
 * Shared 3-stage intuitive biofeedback reward envelope across all 5 Chamber I looks:
 *  - Scattered (< 0.35): cool cyan/sapphire, visibly divergent/turbulent geometry
 *  - Approaching (0.35..0.75): aligning geometry, warm gold emerging at active contact point
 *  - Accomplished (> 0.75): unmistakable 24k molten-gold ignition + sustained resonance bloom
 * Completely continuous everywhere on [0, 1] with zero threshold knees or 72% flicker.
 */
function createResonanceTracker() {
  const clock = createFrameClock();
  let smoothLock = 0;
  let smoothGold = 0;
  let smoothReward = 0;

  return (f: AlienRenderFrame) => {
    const { dt, reset } = clock(f);
    const rawLock = clamp(Math.max(f.mayerLock, f.coherence), 0, 1);
    const goldTarget = smoothstep(0.24, 0.84, rawLock);
    const accomplishedTarget = smoothstep(0.68, 0.90, rawLock);
    const streakBoost = clamp(0.76 + Math.min(0.24, (f.streakCount || 0) * 0.04), 0.76, 1.0);
    const rewardTarget = accomplishedTarget * streakBoost;

    if (reset) {
      smoothLock = rawLock;
      smoothGold = goldTarget;
      smoothReward = rewardTarget;
    } else if (dt > 0) {
      smoothLock += (rawLock - smoothLock) * (1 - Math.exp(-dt * 3.2));
      smoothGold += (goldTarget - smoothGold) * (1 - Math.exp(-dt * 2.8));
      const rRate = rewardTarget > smoothReward ? 2.2 : 1.8;
      smoothReward += (rewardTarget - smoothReward) * (1 - Math.exp(-dt * rRate));
    }

    return {
      dt,
      reset,
      lock: smoothLock,
      goldBlend: smoothGold,
      accomplished: smoothstep(0.68, 0.90, smoothLock),
      reward: smoothReward
    };
  };
}

/**
 * Continuous sub-sample HR waveform reader with 3-pass spatial smoothing + damped mean/range.
 * Eliminates 10 Hz stair-step snaps when `waveformSmooth` shifts every ~100 ms.
 */
export function createSmoothWaveformReader() {
  let wfA: Float64Array | null = null;
  let wfB: Float64Array | null = null;
  let curLen = 0;
  let curSubFrac = 0;
  let smoothMean = 65;
  let smoothRange = 6;
  let curNorm = 0;
  let slope = 0;

  const sampleNorm = (u: number): number => {
    if (!wfA || curLen < 2) return 0;
    const uc = clamp(u, 0, 1);
    if (curLen === 2) {
      const val = wfA[0] * (1 - uc) + wfA[1] * uc;
      return softNormalizeHrOffset(val, smoothMean, smoothRange);
    }
    const ageSteps = (1 - uc) * (curLen - 2);
    let val: number;
    if (ageSteps <= curSubFrac && curSubFrac > 1e-5) {
      const t = ageSteps / curSubFrac;
      val = wfA[curLen - 1] * (1 - t) + wfA[curLen - 2] * t;
    } else {
      const fIdx = clamp((curLen - 2) - (ageSteps - curSubFrac), 0, curLen - 2);
      const i0 = Math.floor(fIdx);
      const i1 = Math.min(curLen - 1, i0 + 1);
      const frac = fIdx - i0;
      val = wfA[i0] * (1 - frac) + wfA[i1] * frac;
    }
    return softNormalizeHrOffset(val, smoothMean, smoothRange);
  };

  const update = (wf: Float64Array | undefined, hrScrollFrac: number | undefined, dt: number, reset: boolean) => {
    if (!wf || wf.length < 4) {
      curLen = 0;
      curNorm = 0;
      slope = 0;
      return;
    }
    const len = wf.length;
    curLen = len;
    curSubFrac = clamp(hrScrollFrac ?? 0, 0, 0.999);
    if (!wfA || wfA.length !== len) {
      wfA = new Float64Array(len);
      wfB = new Float64Array(len);
    }
    for (let i = 0; i < len; i++) wfA[i] = wf[i];
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < len; i++) {
        const maxR = Math.min(3, i, len - 1 - i);
        if (maxR <= 0) {
          wfB![i] = wfA[i];
          continue;
        }
        let sum = 0;
        let wSum = 0;
        for (let d = -maxR; d <= maxR; d++) {
          const w = maxR + 1 - Math.abs(d);
          sum += wfA[i + d] * w;
          wSum += w;
        }
        wfB![i] = sum / wSum;
      }
      wfA.set(wfB!);
    }

    const recentStart = Math.max(0, len - Math.max(16, Math.round(len * 0.42)));
    let minV = wfA[recentStart];
    let maxV = wfA[recentStart];
    for (let i = recentStart + 1; i < len; i++) {
      const v = wfA[i];
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const rawMean = 0.5 * (minV + maxV);
    const rawRange = clamp(0.5 * (maxV - minV), 4.5, 22);

    if (reset) {
      smoothMean = rawMean;
      smoothRange = rawRange;
    } else if (dt > 0) {
      const kMean = 1 - Math.exp(-dt * 2.4);
      const kRange =
        rawRange > smoothRange ? 1 - Math.exp(-dt * 12.0) : 1 - Math.exp(-dt * 2.2);
      smoothMean += (rawMean - smoothMean) * kMean;
      smoothRange += (rawRange - smoothRange) * kRange;
    }

    curNorm = sampleNorm(1.0);
    slope = clamp((sampleNorm(1.0) - sampleNorm(0.95)) * 2.6, -1.5, 1.5);
  };

  return {
    update,
    sampleNorm,
    get len() {
      return curLen;
    },
    get range() {
      return smoothRange;
    },
    get mean() {
      return smoothMean;
    },
    get curNorm() {
      return curNorm;
    },
    get slope() {
      return slope;
    }
  };
}

// Reusable scratch vectors & typed buffers for zero-GC 60fps Bishop parallel-transport tube sweeps
const _pPrev = new THREE.Vector3();
const _pCurr = new THREE.Vector3();
const _pNext = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _prevTan = new THREE.Vector3();
const _norm = new THREE.Vector3();
const _binorm = new THREE.Vector3();
const _rotAxis = new THREE.Vector3();
const _rotQuat = new THREE.Quaternion();
const _firstNorm = new THREE.Vector3();
const _endN = new THREE.Vector3();
const _endBi = new THREE.Vector3();
let _tubeCap = 0;
let _tubeCenters = new Float32Array(0);
let _tubeNorms = new Float32Array(0);
let _tubeBinorms = new Float32Array(0);
const _ringTrigCache = new Map<number, { cos: Float32Array; sin: Float32Array }>();

function getRingTrig(radialSegs: number): { cos: Float32Array; sin: Float32Array } {
  let entry = _ringTrigCache.get(radialSegs);
  if (entry) return entry;
  const ringVerts = radialSegs + 1;
  const cos = new Float32Array(ringVerts);
  const sin = new Float32Array(ringVerts);
  for (let j = 0; j < ringVerts; j++) {
    const theta = (j / radialSegs) * Math.PI * 2;
    cos[j] = Math.cos(theta);
    sin[j] = Math.sin(theta);
  }
  entry = { cos, sin };
  _ringTrigCache.set(radialSegs, entry);
  return entry;
}

function ensureTubeScratch(neededFloats: number) {
  if (_tubeCap >= neededFloats) return;
  _tubeCap = neededFloats;
  _tubeCenters = new Float32Array(neededFloats);
  _tubeNorms = new Float32Array(neededFloats);
  _tubeBinorms = new Float32Array(neededFloats);
}

export function createDynamicTubeGeometry(tubularSegs: number, radialSegs: number): THREE.BufferGeometry {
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
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 40);
  return geo;
}

export function computeBishopTubeFrames(
  tubularSegs: number,
  closed: boolean,
  samplePos: (u: number, out: THREE.Vector3) => void,
  preferUpY = false
): number {
  ensureTubeScratch((tubularSegs + 1) * 3);
  const centers = _tubeCenters;
  const norms = _tubeNorms;
  const binorms = _tubeBinorms;

  // Pass 1: Evaluate curve centerline once per station (67% fewer samplePos calls)
  for (let i = 0; i <= tubularSegs; i++) {
    samplePos(i / tubularSegs, _pCurr);
    const base = i * 3;
    centers[base] = _pCurr.x;
    centers[base + 1] = _pCurr.y;
    centers[base + 2] = _pCurr.z;
  }

  // Pass 2: Parallel-transport Bishop frames across pre-sampled stations
  for (let i = 0; i <= tubularSegs; i++) {
    const prevIdx = i === 0 ? (closed ? tubularSegs - 1 : 0) : i - 1;
    const nextIdx = i === tubularSegs ? (closed ? 1 : tubularSegs) : i + 1;
    const pBase = prevIdx * 3;
    const nBase = nextIdx * 3;
    _tan.set(
      centers[nBase] - centers[pBase],
      centers[nBase + 1] - centers[pBase + 1],
      centers[nBase + 2] - centers[pBase + 2]
    );
    if (_tan.lengthSq() < 1e-10) _tan.set(1, 0, 0);
    else _tan.normalize();

    if (i === 0) {
      if (preferUpY) {
        _norm.set(0, 1, 0);
        if (Math.abs(_tan.dot(_norm)) > 0.92) _norm.set(0, 0, 1);
      } else {
        _norm.set(0, 0, 1);
        if (Math.abs(_tan.dot(_norm)) > 0.92) _norm.set(0, 1, 0);
      }
      _binorm.crossVectors(_tan, _norm).normalize();
      _norm.crossVectors(_binorm, _tan).normalize();
      _firstNorm.copy(_norm);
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
    _endN.set(norms[endB], norms[endB + 1], norms[endB + 2]);
    _endBi.set(binorms[endB], binorms[endB + 1], binorms[endB + 2]);
    const cosA = clamp(_endN.dot(_firstNorm), -1, 1);
    const sinA = _endBi.dot(_firstNorm);
    twistFix = Math.atan2(sinA, cosA);
  }

  return twistFix;
}

export function writeTubeGeometryFromFrames(
  geo: THREE.BufferGeometry,
  tubularSegs: number,
  radialSegs: number,
  closed: boolean,
  twistFix: number,
  sampleRadius: (u: number) => number,
  ovalScaleN = 1.0,
  ovalScaleB = 1.0
) {
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const normArr = normAttr.array as Float32Array;
  const ringVerts = radialSegs + 1;
  const centers = _tubeCenters;
  const norms = _tubeNorms;
  const binorms = _tubeBinorms;
  const trig = getRingTrig(radialSegs);
  const cosArr = trig.cos;
  const sinArr = trig.sin;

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
      const ca = cosArr[j] * ovalScaleB;
      const sa = sinArr[j] * ovalScaleN;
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
  preferUpY = false
) {
  const twistFix = computeBishopTubeFrames(tubularSegs, closed, samplePos, preferUpY);
  writeTubeGeometryFromFrames(geo, tubularSegs, radialSegs, closed, twistFix, sampleRadius, ovalScaleN, ovalScaleB);
}

// ============================================================================
// LOOK I-A: SMOKED BLOWN-GLASS & MOLTEN-GOLD PHASE-LOCK RIBBON SURFER
// Target mockup: c1_ia_1_smoked_glass_ribbon_1796424126375.jpg
// ============================================================================
interface LookBundle {
  group: THREE.Group;
  update: (f: AlienRenderFrame, visHalfW?: number) => void;
  anchors?: Record<string, THREE.Vector3>;
  setQuality?: (q: ResolvedAlienQuality) => void;
  setTuning?: (t: HorizonLook1ATuning) => void;
}

function buildLook1ARibbonSurfer(starTex: THREE.Texture, goldGlowTex: THREE.Texture): LookBundle {
  const group = new THREE.Group();
  const SEGS = 148;
  const RAD = 30;
  const trackResonance = createResonanceTracker();
  let tuning: HorizonLook1ATuning = { ...DEFAULT_HORIZON_1A_TUNING };

  // 1. Heart-Rate = Single Volumetric Blown-Glass Plasma Conduit + Real Scrolling Gold History (zero competing lines behind)
  const HIST_LEN = 160;
  const historyVals = new Float32Array(HIST_LEN);
  const historyData = new Uint8Array(HIST_LEN * 4);
  const historyTex = new THREE.DataTexture(historyData, HIST_LEN, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  historyTex.minFilter = THREE.LinearFilter;
  historyTex.magFilter = THREE.LinearFilter;
  historyTex.wrapS = THREE.ClampToEdgeWrapping;
  historyTex.wrapT = THREE.ClampToEdgeWrapping;
  let histScrollAcc = 0;

  const smoothCurveY = new Float32Array(SEGS + 1);
  const smoothCurveTmp = new Float32Array(SEGS + 1);
  let curveInited = false;

  const hrGlassGeo = createDynamicTubeGeometry(SEGS, RAD);
  const hrCoreGeo = createDynamicTubeGeometry(SEGS, 16);
  const hrBackMat = createSmokedGlassBackMaterial({ tintHex: 0x0c3468, opacity: tuning.glassBackOpacity });
  const hrFrontMat = createSmokedGlassTubeMaterial({
    causticTint: new THREE.Color(0x9a4006),
    causticStrength: tuning.glassCausticStrength,
    baseAlpha: tuning.glassBaseAlpha,
    rimBoost: tuning.glassRimIntensity,
    stripBoost: tuning.glassStripIntensity
  });
  hrFrontMat.uniforms.uGoldMix.value = 0.5;
  const hrCoreMat = createLiquidCoreMaterial({
    palette: 'gold',
    hdrScale: tuning.coreHdrScale,
    fadeEnds: false,
    cometMode: false
  });
  hrCoreMat.uniforms.uMaskStart.value = 0.0;
  hrCoreMat.uniforms.uMaskEnd.value = 1.0;
  hrCoreMat.uniforms.uUseHistoryTex.value = 1.0;
  hrCoreMat.uniforms.uHistoryTex.value = historyTex;

  const hrBackMesh = new THREE.Mesh(hrGlassGeo, hrBackMat);
  hrBackMesh.renderOrder = 1;
  const hrCoreMesh = new THREE.Mesh(hrCoreGeo, hrCoreMat);
  hrCoreMesh.renderOrder = 3;
  const hrFrontMesh = new THREE.Mesh(hrGlassGeo, hrFrontMat);
  hrFrontMesh.renderOrder = 6;
  group.add(hrBackMesh, hrCoreMesh, hrFrontMesh);

  // 2. Live Heart Cursor Orb seated at x = nowX (clearly shows above/below offset vs Star, fuses gold on lock)
  const hrTipOrbMat = createPhasePearlMaterial(true, true);
  const hrTipOrbMesh = new THREE.Mesh(new THREE.SphereGeometry(1.0, 22, 16), hrTipOrbMat);
  hrTipOrbMesh.scale.setScalar(tuning.orbRadius);
  hrTipOrbMesh.renderOrder = 7;
  group.add(hrTipOrbMesh);

  // 3. Convergence Crest Group (razor 4-point star-lens + warm reward aura + 5 launching antique-gold resonance rings)
  const crestGroup = new THREE.Group();
  const launchedRings: { line: THREE.Line; mat: THREE.LineBasicMaterial; phaseOff: number }[] = [];
  const launchTravel = createTravel();
  const ringSegs = 128;
  const ringUnitPts = new Float32Array((ringSegs + 1) * 3);
  for (let i = 0; i <= ringSegs; i++) {
    const a = (i / ringSegs) * Math.PI * 2;
    ringUnitPts[i * 3] = Math.cos(a);
    ringUnitPts[i * 3 + 1] = Math.sin(a);
    ringUnitPts[i * 3 + 2] = 0;
  }
  const RING_COUNT = 5;
  for (let k = 0; k < RING_COUNT; k++) {
    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.BufferAttribute(ringUnitPts.slice(), 3));
    const rMat = new THREE.LineBasicMaterial({
      color: 0xd4a448,
      transparent: true,
      opacity: 0.25,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const rLine = new THREE.Line(rGeo, rMat);
    rLine.position.z = 0.08;
    crestGroup.add(rLine);
    rLine.visible = false;
    launchedRings.push({ line: rLine, mat: rMat, phaseOff: k / RING_COUNT });
  }

  const starRewardHaloMat = new THREE.SpriteMaterial({
    map: goldGlowTex,
    color: 0xfde68a,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const starRewardHalo = new THREE.Sprite(starRewardHaloMat);
  starRewardHalo.position.z = 0.12;
  starRewardHalo.scale.set(2.8, 2.8, 1);
  crestGroup.add(starRewardHalo);

  const starMat = new THREE.SpriteMaterial({
    map: starTex,
    color: 0xffffff,
    transparent: true,
    opacity: 1.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const starSprite = new THREE.Sprite(starMat);
  starSprite.position.z = 0.18;
  starSprite.scale.set(3.25, 3.45, 1);
  crestGroup.add(starSprite);
  group.add(crestGroup);

  const cSapBack = new THREE.Color(0x0c3468);
  const cGoldBack = new THREE.Color(0x3a1803);
  const cRingCool = new THREE.Color(0x38bdf8);
  const cRingGold = new THREE.Color(0xd4a448);
  const cStarCool = new THREE.Color(0xbae6fd);
  const cStarGold = new THREE.Color(0xffffff);

  // 4. Crisp dashed ice-platinum future breath guide curve (right of NOW star-lens)
  const DASH_COUNT = 38;
  const dashPositions = new Float32Array(DASH_COUNT * 2 * 3);
  const dashGeo = new THREE.BufferGeometry();
  dashGeo.setAttribute('position', new THREE.BufferAttribute(dashPositions, 3).setUsage(THREE.DynamicDrawUsage));
  const dashMat = new THREE.LineBasicMaterial({
    color: 0xa5b4fc,
    transparent: true,
    opacity: tuning.dashOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const dashLines = new THREE.LineSegments(dashGeo, dashMat);
  dashLines.renderOrder = 4;
  group.add(dashLines);

  const wfReader = createSmoothWaveformReader();
  let smoothRmssd = 56;
  let smoothLagX = 0;
  let dashPhase = 0;

  const anchors: Record<string, THREE.Vector3> = {
    future_arc: new THREE.Vector3(3.4, 0, 0.02),
    hr_scattered: new THREE.Vector3(-1.8, 0, 0),
    now_star: new THREE.Vector3(2.18, 0, 0.18),
    past_gold: new THREE.Vector3(0.7, 0, 0)
  };
  const _anchorTmp = new THREE.Vector3();
  const _tipTmp = new THREE.Vector3();

  const starLock = createStarLock();

  const update = (f: AlienRenderFrame, visHalfW = 5.5) => {
    const { dt, reset, lock, goldBlend, reward } = trackResonance(f);
    const grip = starLock(lock, dt, reset);
    const rateBpm = clamp(f.breathRateBpm || 5.5, 4.0, 12.0);
    const periodSec = 60 / rateBpm;
    const windowSec = periodSec * clamp(tuning.waveCycles, 1.2, 3.6);

    const targetRmssd = clamp(f.rmssd || 56, 15, 110);
    if (reset) smoothRmssd = targetRmssd;
    else if (dt > 0) smoothRmssd += (targetRmssd - smoothRmssd) * (1 - Math.exp(-dt * 2.5));

    const leftX = -6.35;
    const nowX = Math.min(2.18, Math.max(0.85, visHalfW * 0.44));
    const rightX = Math.max(nowX + 1.8, Math.min(6.35, visHalfW * 0.96));
    const spanFull = 12.7;
    const ampY = 1.24 * clamp(tuning.waveAmplitude, 0.4, 1.75) * (0.86 + 0.16 * clamp(smoothRmssd / 70, 0.3, 1.1));

    const breathYAt = (x: number) => {
      const dtFromNow = ((x - nowX) / spanFull) * windowSec;
      const ph = f.breathPhaseRad + (dtFromNow / periodSec) * Math.PI * 2;
      return -Math.cos(ph) * ampY;
    };

    wfReader.update(f.waveformSmooth, f.hrScrollFrac, dt, reset);

    // Update scrolling molten-gold history ring buffer matched to past timeline travel speed
    const useHistory = tuning.historySpeed >= 0.02;
    hrCoreMat.uniforms.uUseHistoryTex.value = useHistory ? 1.0 : 0.0;
    const histSpanSec = windowSec * ((nowX - leftX) / spanFull);
    const histStepSec = Math.max(0.02, histSpanSec / HIST_LEN);
    if (reset) {
      historyVals.fill(goldBlend);
      histScrollAcc = 0;
    } else if (dt > 0 && useHistory) {
      histScrollAcc += dt * clamp(tuning.historySpeed, 0.02, 2.5);
      const steps = Math.min(HIST_LEN, Math.floor(histScrollAcc / histStepSec));
      if (steps > 0) {
        histScrollAcc -= steps * histStepSec;
        if (steps >= HIST_LEN) {
          historyVals.fill(goldBlend);
        } else {
          historyVals.copyWithin(0, steps);
          for (let i = HIST_LEN - steps; i < HIST_LEN; i++) {
            historyVals[i] = goldBlend;
          }
        }
      }
      historyVals[HIST_LEN - 1] = goldBlend;
      historyVals[HIST_LEN - 2] = historyVals[HIST_LEN - 2] * 0.5 + goldBlend * 0.5;
    }
    for (let i = 0; i < HIST_LEN; i++) {
      const b = Math.round(clamp(historyVals[i], 0, 1) * 255);
      const off = i * 4;
      historyData[off] = b;
      historyData[off + 1] = b;
      historyData[off + 2] = b;
      historyData[off + 3] = 255;
    }
    historyTex.needsUpdate = true;

    const trailSpanX = nowX - leftX;
    const targetLagX = computeHorizonChaseLagX(
      goldBlend,
      trailSpanX,
      clamp(tuning.scatteredDrift, 0, 1)
    );
    if (reset || !curveInited) {
      smoothLagX = targetLagX;
    } else if (dt > 0) {
      smoothLagX += (targetLagX - smoothLagX) * (1 - Math.exp(-dt * 2.4));
    }
    const hrHeadX = nowX - smoothLagX * (1 - grip);

    // 1:1 chronological waveform time mapping locked to the breath wave time scale (zero wall or squishing)
    const wfSpanSec = Math.max(4, f.waveformSpanSec || periodSec * 2.6);
    const wfHistorySec = wfReader.len > 2 ? wfSpanSec * ((wfReader.len - 2) / wfReader.len) : wfSpanSec;
    const trailTimeSec = (trailSpanX / spanFull) * windowSec;
    const sampleHrY = (u: number) => {
      const backSec = (1 - u) * trailTimeSec;
      const uWf = clamp(1 - backSec / Math.max(1, wfHistorySec), 0, 1);
      return wfReader.sampleNorm(uWf) * ampY;
    };

    const sparkY = breathYAt(nowX);

    // Pure chronological spine curve across SEGS + 1 stations (zero fixed-screen temporal smear)
    const fluidity = clamp(tuning.hrFluidity, 0, 1);
    for (let i = 0; i <= SEGS; i++) {
      smoothCurveTmp[i] = sampleHrY(i / SEGS);
    }
    if (fluidity > 0.2) {
      const spBlend = clamp((fluidity - 0.2) / 0.8, 0, 1) * 0.55;
      smoothCurveY[0] = smoothCurveTmp[0];
      smoothCurveY[SEGS] = smoothCurveTmp[SEGS];
      for (let i = 1; i < SEGS; i++) {
        const avg = 0.25 * smoothCurveTmp[i - 1] + 0.5 * smoothCurveTmp[i] + 0.25 * smoothCurveTmp[i + 1];
        smoothCurveY[i] = smoothCurveTmp[i] * (1 - spBlend) + avg * spBlend;
      }
    } else {
      smoothCurveY.set(smoothCurveTmp);
    }
    // Goal reached: the newest stretch of the trail closes onto the Star. The past stays exactly as it was beaten
    if (grip > 0) {
      const gap = (sparkY - smoothCurveY[SEGS]) * grip;
      for (let i = 0; i <= SEGS; i++) smoothCurveY[i] += gap * starLockReach(i / SEGS);
    }
    curveInited = true;

    const sampleHrPos = (u: number, out: THREE.Vector3) => {
      const uc = clamp(u, 0, 1);
      const x = hrHeadX - (1 - uc) * trailSpanX;
      const fIdx = uc * SEGS;
      const i0 = Math.floor(fIdx);
      const i1 = Math.min(SEGS, i0 + 1);
      const frac = fIdx - i0;
      const y = smoothCurveY[i0] * (1 - frac) + smoothCurveY[i1] * frac;
      const z = Math.sin(uc * Math.PI * 2.0 + 0.4) * clamp(tuning.depthSwing, 0, 0.6) * (1 - Math.pow(uc, 3.5));
      out.set(x, y, z);
    };

    // Sleek blown-glass plasma filament that smoothly pinches down to a razor tip approaching NOW
    const hrGlassRad = (u: number) => {
      const uc = clamp(u, 0, 1);
      const leftEnv = smoothstep(0.0, 0.08, uc);
      const taperStart = clamp(1.0 - tuning.starTaperSpan, 0.08, 0.96);
      const starTaper = 1.0 - smoothstep(taperStart, 1.0, uc);
      const starPinch = Math.pow(clamp(starTaper, 0, 1), clamp(tuning.starTaperCurve, 0.4, 3.2));
      const bellyMix = clamp(tuning.tubeTaper, 0, 1);
      const bodyBelly = (1.0 - bellyMix) + bellyMix * Math.sin(uc * Math.PI);
      return Math.max(0.006, tuning.tubeTipRadius + tuning.tubeRadius * bodyBelly * leftEnv * starPinch);
    };

    const ovalAspect = clamp(tuning.tubeOvalRatio, 0.6, 1.8);
    const ovalScaleN = 1.0 / Math.sqrt(ovalAspect);
    const ovalScaleB = Math.sqrt(ovalAspect);

    const hrTwistFix = computeBishopTubeFrames(SEGS, false, sampleHrPos, false);
    writeTubeGeometryFromFrames(hrGlassGeo, SEGS, RAD, false, hrTwistFix, hrGlassRad, ovalScaleN, ovalScaleB);
    writeTubeGeometryFromFrames(
      hrCoreGeo,
      SEGS,
      16,
      false,
      hrTwistFix,
      (u) => Math.max(0.005, hrGlassRad(u) * clamp(tuning.coreRatio, 0.06, 0.92)),
      ovalScaleN,
      ovalScaleB * 0.92
    );

    hrCoreMat.uniforms.uTime.value = f.nowSec;
    hrCoreMat.uniforms.uPulse.value = f.beatPulse;
    hrCoreMat.uniforms.uGoldBlend.value = goldBlend;
    hrCoreMat.uniforms.uReward.value = reward;
    hrCoreMat.uniforms.uHdrScale.value = tuning.coreHdrScale;
    hrFrontMat.uniforms.uPulse.value = f.beatPulse;
    hrFrontMat.uniforms.uGoldMix.value = 0.04 + goldBlend * 0.72 + reward * 0.20;
    hrFrontMat.uniforms.uRimBoost.value = tuning.glassRimIntensity;
    hrFrontMat.uniforms.uStripBoost.value = tuning.glassStripIntensity;
    hrFrontMat.uniforms.uCausticStrength.value = tuning.glassCausticStrength;
    hrFrontMat.uniforms.uBaseAlpha.value = tuning.glassBaseAlpha;
    hrBackMat.uniforms.uTint.value.copy(cSapBack).lerp(cGoldBack, goldBlend);
    hrBackMat.uniforms.uOpacity.value = tuning.glassBackOpacity;

    // Position Heart Cursor Orb cleanly at leading tip of Heart Conduit
    sampleHrPos(1.0, _tipTmp);
    hrTipOrbMesh.visible = tuning.orbRadius >= 0.005;
    hrTipOrbMesh.position.set(_tipTmp.x, _tipTmp.y, 0.10);
    hrTipOrbMesh.scale.setScalar(Math.max(0.005, tuning.orbRadius) * (1.0 + f.beatPulse * 0.18 + reward * 0.12));
    hrTipOrbMat.uniforms.uGoldBlend.value = goldBlend;
    hrTipOrbMat.uniforms.uPulse.value = f.beatPulse;

    crestGroup.position.set(nowX, sparkY, 0);
    const starScale = ((1.55 + goldBlend * 1.65 + reward * 0.65) + f.beatPulse * (0.28 + reward * 0.32)) * clamp(tuning.starScale, 0.2, 2.5);
    starSprite.scale.set(starScale, starScale * 1.12, 1);
    starMat.opacity = 0.28 + goldBlend * 0.62 + reward * 0.10;
    starMat.color.copy(cStarCool).lerp(cStarGold, goldBlend);

    const haloSz = (1.8 + reward * 2.4 + f.beatPulse * 0.45 * reward) * clamp(tuning.starScale, 0.35, 2.2);
    starRewardHalo.scale.set(haloSz, haloSz, 1);
    starRewardHaloMat.opacity = clamp(reward * (0.28 + f.beatPulse * 0.18) * tuning.starHaloOpacity, 0, 1);

    // Continuously launch expanding concentric golden resonance rings from the NOW crest when locked!
    const launched = launchTravel(f.nowSec, (0.30 + goldBlend * 0.26 + reward * 0.10) * clamp(tuning.ringSpeed, 0.15, 2.8));
    for (let k = 0; k < launchedRings.length; k++) {
      const lr = launchedRings[k];
      const t = (launched + lr.phaseOff) % 1;
      const rad = 0.22 + t * (0.55 + goldBlend * 0.68 + reward * 0.38);
      lr.line.scale.setScalar(rad);
      const env = Math.sin(t * Math.PI) * (1 - t * 0.38);
      lr.mat.opacity = clamp(env * (0.02 + goldBlend * 0.36 + reward * 0.24 + f.beatPulse * 0.12 * reward) * tuning.ringOpacity, 0, 1);
      lr.mat.color.copy(cRingCool).lerp(cRingGold, goldBlend);
    }

    dashLines.visible = tuning.dashOpacity > 0.005;
    dashMat.opacity = clamp(tuning.dashOpacity, 0, 1);
    const dAttr = dashGeo.getAttribute('position') as THREE.BufferAttribute;
    const dArr = dAttr.array as Float32Array;
    const futureSpan = rightX - nowX;
    const dashWaveSpeed =
      ((spanFull / Math.max(4, windowSec)) / Math.max(0.5, futureSpan)) * DASH_COUNT;
    if (reset) dashPhase = 0;
    else if (dt > 0) dashPhase = (dashPhase + dt * dashWaveSpeed) % 1;
    for (let i = 0; i < DASH_COUNT; i++) {
      const u0 = clamp((i - dashPhase) / DASH_COUNT, 0, 1);
      const u1 = clamp((i - dashPhase + 0.52) / DASH_COUNT, 0, 1);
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

    // Viewport-safe Guide anchors locked onto visible 3D features across both wide & portrait screens
    const futureX = clamp(nowX + futureSpan * 0.52, nowX + 0.4, rightX - 0.25);
    anchors.future_arc.set(futureX, breathYAt(futureX), 0.02);
    const scatterX = Math.max(leftX + 0.8, -Math.min(2.1, visHalfW * 0.45));
    const uScatter = clamp((scatterX - leftX) / (nowX - leftX), 0.35, 0.82);
    sampleHrPos(uScatter, _anchorTmp);
    anchors.hr_scattered.copy(_anchorTmp);
    anchors.now_star.set(nowX, sparkY, 0.18);
    const goldX = clamp(nowX - Math.min(1.6, visHalfW * 0.35), -visHalfW * 0.30, nowX - 0.45);
    const uGold = clamp((goldX - leftX) / (nowX - leftX), 0.65, 0.93);
    sampleHrPos(uGold, _anchorTmp);
    anchors.past_gold.copy(_anchorTmp);
  };

  return { group, update, anchors, setTuning: (next) => { tuning = next; } };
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

  // 1. 9 Razor-Thin Concentric Astrolabe Halo Rings (cool muted slate when scattered -> radiant rippled gold on tandem lock!)
  const haloRadii = [2.36, 2.55, 2.75, 2.96, 3.18, 3.41, 3.65, 3.90, 4.16];
  const haloOpacities = [0.38, 0.31, 0.25, 0.20, 0.16, 0.12, 0.09, 0.06, 0.04];
  const outerHairlines = createConcentricHairlineRings(haloRadii, 0xd4a448, haloOpacities, 160);
  outerHairlines.position.z = -0.25;
  outerHairlines.visible = false;
  group.add(outerHairlines);
  const outerHaloMats = outerHairlines.children.map((c) => (c as THREE.Line).material as THREE.LineBasicMaterial);
  const trackResonance = createResonanceTracker();
  const cHaloCool = new THREE.Color(0x64748b);
  const cHaloGold = new THREE.Color(0xf5b942);
  const cInnerCool = new THREE.Color(0x050e1c);
  const cInnerGold = new THREE.Color(0x5c2102);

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

  // 4. Calibrated Horological Dial (360-deg etched scale, cardinal fiducials, live phase-delta arc, single vernier lock sightline)
  const dialMat = createAstrolabeDialMaterial(3.2);
  const dialMesh = new THREE.Mesh(new THREE.RingGeometry(0.55, 2.56, 96, 1), dialMat);
  dialMesh.position.z = 0.08;
  dialMesh.renderOrder = 6;
  group.add(dialMesh);

  // 5. Seated Precision Horological Jewel Bezels (Titanium + Smoked Sapphire Breath / Gunmetal->24k Bronze + Faceted Heart Jewel)
  const outerBezelMat = createHorologicalBezelMaterial(false);
  const outerCursor = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.78), outerBezelMat);
  outerCursor.renderOrder = 8;

  const innerBezelMat = createHorologicalBezelMaterial(true);
  const innerCursor = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.58), innerBezelMat);
  innerCursor.renderOrder = 8;

  group.add(outerCursor, innerCursor);

  const pIn = new THREE.Vector3();
  const pOut = new THREE.Vector3();
  const bridgeMid = new THREE.Vector3();
  const wfReader = createSmoothWaveformReader();
  let smoothHrOffset = -0.72;
  let smoothBridge = 0;
  const anchors: Record<string, THREE.Vector3> = {
    ib_breath_pearl: new THREE.Vector3(0, -OUTER_R, 0.28),
    ib_hr_pearl: new THREE.Vector3(0, -INNER_R, 0.28),
    ib_bridge: new THREE.Vector3(0, -(OUTER_R + INNER_R) * 0.5, 0.14),
    ib_halo_rings: new THREE.Vector3(0, 2.75, -0.25)
  };

  const update = (f: AlienRenderFrame) => {
    const { dt, reset, lock, goldBlend, reward } = trackResonance(f);

    // True 360-deg breath cycle: 6 o'clock (0 rad, start inhale) -> clockwise up to 12 o'clock (PI, peak inhale) -> down to 6 o'clock (2*PI, exhale)
    const breathAng = -Math.PI * 0.5 - f.breathPhaseRad;

    // Filter relative HR-to-Breath phase offset (eliminates steady-state rotational tracking lag so lock aligns to 0 deg!)
    wfReader.update(f.waveformSmooth, f.hrScrollFrac, dt, reset);
    const scatterEnvelope = Math.pow(1 - lock, 1.25);
    let targetOffset = -0.86 * scatterEnvelope;
    if (wfReader.len >= 12) {
      const hrCyclePhase = Math.atan2(wfReader.slope, -wfReader.curNorm);
      const rawHrAng = -Math.PI * 0.5 - hrCyclePhase;
      const phaseDiff = Math.atan2(Math.sin(rawHrAng - breathAng), Math.cos(rawHrAng - breathAng));
      // Guarantee non-canceling angular separation during low coherence (never accidentally 0 deg at 14% lock)
      targetOffset = (-0.86 - 0.24 * Math.sin(phaseDiff * 0.7) + 0.14 * Math.sin(f.nowSec * 0.55)) * scatterEnvelope;
    }

    if (reset) {
      smoothHrOffset = targetOffset;
    } else if (dt > 0) {
      const dOff = Math.atan2(Math.sin(targetOffset - smoothHrOffset), Math.cos(targetOffset - smoothHrOffset));
      smoothHrOffset += dOff * (1 - Math.exp(-dt * 4.4));
    }
    const hrAng = breathAng + smoothHrOffset;

    const bx = Math.cos(breathAng) * OUTER_R;
    const by = Math.sin(breathAng) * OUTER_R;
    const hx = Math.cos(hrAng) * INNER_R;
    const hy = Math.sin(hrAng) * INNER_R;

    pOut.set(bx, by, 0.28);
    pIn.set(hx, hy, 0.28);

    outerCursor.position.copy(pOut);
    innerCursor.position.copy(pIn);

    // Subtle mechanical breath/beat breathing without distorting crisp horological geometry
    outerCursor.scale.setScalar(1 + f.breathVal * 0.025);
    innerCursor.scale.setScalar(1 + f.beatPulse * 0.028);

    // Radial tandem alignment: smoothly damped optical lock engagement (zero grazing flicker)
    const angErr = Math.atan2(Math.sin(hrAng - breathAng), Math.cos(hrAng - breathAng));
    const cosErr = clamp(Math.cos(angErr), 0, 1);
    const radialAlign = Math.pow(cosErr, 8.0) * smoothstep(0.76, 0.96, cosErr);
    const rawBridge = clamp(radialAlign * smoothstep(0.32, 0.86, lock), 0, 1);

    if (reset) {
      smoothBridge = rawBridge;
    } else if (dt > 0) {
      const kB = 1 - Math.exp(-dt * 5.5);
      smoothBridge += (rawBridge - smoothBridge) * kB;
    }
    const bridgeIgnition = smoothBridge;

    // Inner HR bezel/jewel stays cool gunmetal/smoked-teal when out of phase -> fiery 24k amber-gold in tandem lock!
    const innerJewelGold = clamp(goldBlend * 0.62 + bridgeIgnition * 0.45, 0, 1);
    bridgeMid.addVectors(pIn, pOut).multiplyScalar(0.5);

    dialMat.uniforms.uBreathAng.value = breathAng;
    dialMat.uniforms.uHrAng.value = hrAng;
    dialMat.uniforms.uPhaseErr.value = angErr;
    dialMat.uniforms.uGoldBlend.value = goldBlend;
    dialMat.uniforms.uLock.value = bridgeIgnition;
    dialMat.uniforms.uReward.value = reward;
    dialMat.uniforms.uPulse.value = f.beatPulse;

    outerBezelMat.uniforms.uAngle.value = breathAng;
    outerBezelMat.uniforms.uLock.value = bridgeIgnition;
    outerBezelMat.uniforms.uPulse.value = f.beatPulse;

    innerBezelMat.uniforms.uAngle.value = hrAng;
    innerBezelMat.uniforms.uGoldBlend.value = innerJewelGold;
    innerBezelMat.uniforms.uLock.value = bridgeIgnition;
    innerBezelMat.uniforms.uPulse.value = f.beatPulse;

    const normAng = (a: number) => ((a / (Math.PI * 2)) % 1 + 1) % 1;
    // Align seamless C-infinity comet wake right behind each cursor!
    outerCoreMat.uniforms.uHeadU.value = normAng(breathAng + 0.16);
    outerCoreMat.uniforms.uTime.value = f.nowSec;
    outerCoreMat.uniforms.uPulse.value = f.beatPulse;
    outerCoreMat.uniforms.uReward.value = reward * 0.25;
    outerFrontMat.uniforms.uPulse.value = f.beatPulse;
    outerFrontMat.uniforms.uGoldMix.value = goldBlend * 0.08 + reward * 0.12;

    innerCoreMat.uniforms.uHeadU.value = normAng(hrAng + 0.22);
    innerCoreMat.uniforms.uTime.value = f.nowSec;
    innerCoreMat.uniforms.uPulse.value = f.beatPulse;
    innerCoreMat.uniforms.uGoldBlend.value = goldBlend;
    innerCoreMat.uniforms.uReward.value = reward;
    innerCoreMat.uniforms.uHdrScale.value = 0.12 + goldBlend * 0.86 + reward * 0.22;
    innerFrontMat.uniforms.uPulse.value = f.beatPulse;
    innerFrontMat.uniforms.uGoldMix.value = goldBlend * 0.94;
    innerFrontMat.uniforms.uCausticStrength.value = 0.14 + goldBlend * 0.36;
    innerBackMat.uniforms.uTint.value.copy(cInnerCool).lerp(cInnerGold, goldBlend);

    // 9 concentric astrolabe rings: subtle slate etching in Regular -> radiant brushed gold with outward beat wave on tandem lock
    const ringWavePhase = ((f.nowSec * 0.65) % 1 + 1) % 1;
    for (let r = 0; r < outerHaloMats.length; r++) {
      const frac = r / Math.max(1, outerHaloMats.length - 1);
      const distWave = Math.abs(frac - ringWavePhase);
      const ripple = Math.exp(-(distWave * distWave) * 24.0) * reward * (0.55 + f.beatPulse * 0.35);
      outerHaloMats[r].color.copy(cHaloCool).lerp(cHaloGold, goldBlend);
      outerHaloMats[r].opacity = clamp(haloOpacities[r] * (0.48 + goldBlend * 0.56 + reward * 0.42) + ripple * 0.26, 0.025, 0.88);
    }
    outerHairlines.scale.setScalar(0.97 + f.breathVal * 0.04 + reward * 0.02);

    anchors.ib_breath_pearl.copy(pOut);
    anchors.ib_hr_pearl.copy(pIn);
    anchors.ib_bridge.copy(bridgeMid);
  };

  return { group, update, anchors };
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
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 10);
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
  const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const normArr = normAttr.array as Float32Array;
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

  // Analytical finite-difference grid normals (zero triangle index traversal)
  for (let i = 0; i <= lenSegs; i++) {
    const iPrev = i > 0 ? i - 1 : 0;
    const iNext = i < lenSegs ? i + 1 : lenSegs;
    for (let j = 0; j < rowVerts; j++) {
      const jPrev = j > 0 ? j - 1 : 0;
      const jNext = j < widthSegs ? j + 1 : widthSegs;
      const idx = (i * rowVerts + j) * 3;
      const idxL = (i * rowVerts + jPrev) * 3;
      const idxR = (i * rowVerts + jNext) * 3;
      const idxD = (iPrev * rowVerts + j) * 3;
      const idxU = (iNext * rowVerts + j) * 3;

      const tx = posArr[idxR] - posArr[idxL];
      const ty = posArr[idxR + 1] - posArr[idxL + 1];
      const tz = posArr[idxR + 2] - posArr[idxL + 2];
      const ux = posArr[idxU] - posArr[idxD];
      const uy = posArr[idxU + 1] - posArr[idxD + 1];
      const uz = posArr[idxU + 2] - posArr[idxD + 2];

      let nx = ty * uz - tz * uy;
      let ny = tz * ux - tx * uz;
      let nz = tx * uy - ty * ux;
      const len = Math.hypot(nx, ny, nz);
      if (len > 1e-8) {
        const inv = 1 / len;
        normArr[idx] = nx * inv;
        normArr[idx + 1] = ny * inv;
        normArr[idx + 2] = nz * inv;
      } else {
        normArr[idx] = 0;
        normArr[idx + 1] = 0;
        normArr[idx + 2] = 1;
      }
    }
  }

  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;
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

  // 1. 15 Crisp Concentric Acoustic Ripple Rings (cool slate when scattered -> radiant rippled brushed gold at 0.10 Hz lock!)
  const rippleRadii: number[] = [];
  const rippleAlphas: number[] = [];
  for (let r = 0; r < 15; r++) {
    const frac = r / 14;
    rippleRadii.push(0.44 + frac * 3.15);
    rippleAlphas.push(clamp((1 - frac * 0.88) * 0.42, 0.03, 0.42));
  }
  const acousticRings = createConcentricHairlineRings(rippleRadii, 0xd4a448, rippleAlphas, 160, 2.08);
  acousticRings.position.set(0, 0, -0.35);
  acousticRings.visible = false;
  group.add(acousticRings);
  const acousticRingMats = acousticRings.children.map((c) => (c as THREE.Line).material as THREE.LineBasicMaterial);
  const trackResonance = createResonanceTracker();
  const cAcousticCool = new THREE.Color(0x38bdf8);
  const cAcousticGold = new THREE.Color(0xf5b942);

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

    if (!isGold && !isSap) {
      const strMat = createHarpOuterStringMaterial();
      strMat.uniforms.uFreqSeed.value = i + 1;
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, yTop * 2, 8, 72), strMat);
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

  const smoothBands = new Float64Array(N_STRINGS);
  let smoothMaxP = 350;
  let smoothResFocus = 0.5;
  const anchors: Record<string, THREE.Vector3> = {
    ic_outer_strings: new THREE.Vector3(stringX(2), 0.35, 0),
    ic_gold_pillar: new THREE.Vector3(stringX(GOLD_IDX), 0.15, 0.1),
    ic_kiss_blade: new THREE.Vector3(0, 0, 0.25),
    ic_acoustic_rings: new THREE.Vector3(2.25, 0.85, -0.35)
  };

  const update = (f: AlienRenderFrame) => {
    const { dt, reset, lock, reward } = trackResonance(f);
    const spec = f.spectrum || [];
    const rateBpm = clamp(f.breathRateBpm || 5.5, 4.0, 10.0);
    const targetResHz = clamp(rateBpm / 60, 0.065, 0.14);

    // Sample all 12 clinical HRV spectral bands plus active pacer resonant target Hz
    let rawTotalP = 1e-4;
    let rawMaxP = 1e-4;
    const bandRaw: number[] = new Array(N_STRINGS);
    for (let i = 0; i < N_STRINGS; i++) {
      const p = Math.max(0, sampleSpectrumHz(spec, STRING_FREQS_HZ[i]));
      bandRaw[i] = p;
      rawTotalP += p;
      if (p > rawMaxP) rawMaxP = p;
    }
    const goldP = Math.max(bandRaw[GOLD_IDX], sampleSpectrumHz(spec, targetResHz));
    const sapP = Math.max(bandRaw[SAPPHIRE_IDX], sampleSpectrumHz(spec, targetResHz + 0.015));
    const hasSpecPower = spec.length > 0 && rawTotalP > 1.0;
    const centralShare = hasSpecPower ? (goldP + sapP) / rawTotalP : lock;
    const rawResFocus = hasSpecPower
      ? clamp(clamp(centralShare * 2.15, 0, 1) * 0.55 + lock * 0.45, 0.06, 1.0)
      : clamp(lock, 0.06, 1.0);

    // Exponentially smooth 1-2 Hz FFT band steps so harp ribbons & strings sustain smoothly without snapping
    if (reset) {
      for (let i = 0; i < N_STRINGS; i++) smoothBands[i] = bandRaw[i];
      smoothMaxP = rawMaxP;
      smoothResFocus = rawResFocus;
    } else if (dt > 0) {
      const kBand = 1 - Math.exp(-dt * 3.0);
      const kMax = 1 - Math.exp(-dt * 2.5);
      for (let i = 0; i < N_STRINGS; i++) {
        smoothBands[i] += (bandRaw[i] - smoothBands[i]) * kBand;
      }
      smoothMaxP += (rawMaxP - smoothMaxP) * kMax;
      smoothResFocus += (rawResFocus - smoothResFocus) * kBand;
    }
    const resFocus = smoothResFocus;
    const harpReward = clamp(Math.max(reward * 0.85, smoothstep(0.68, 0.92, resFocus)), 0, 1);

    // Live breath tide gently swells & breathes through both central resonant pillars!
    const breathSwell = 0.88 + f.breathVal * 0.24;
    const paceBias = clamp((rateBpm - 5.5) / 1.5, -0.25, 0.25);
    const goldHalfW = (0.048 + resFocus * 0.285 + harpReward * 0.045 + f.beatPulse * 0.024 * resFocus) * breathSwell * (1 - paceBias * 0.16);
    const sapHalfW = (0.048 + resFocus * 0.285 + harpReward * 0.045 + f.beatPulse * 0.024 * resFocus) * breathSwell * (1 + paceBias * 0.16);

    const gx = stringX(GOLD_IDX);
    const sx = stringX(SAPPHIRE_IDX);
    const gy = anchorY(GOLD_IDX);
    const sy = anchorY(SAPPHIRE_IDX);

    // Perfectly mirrored standing-wave phase so both ribbons swell harmoniously side-by-side!
    const symTwistPhase = Math.sin(f.nowSec * 0.55) * (0.20 + (1 - resFocus) * 0.38) + (f.breathVal - 0.5) * 0.18;
    updateTwistedHarpRibbon(goldRibbonGeo, RIB_LEN, RIB_W, gx, gy, -gy, goldHalfW, symTwistPhase, 1);
    updateTwistedHarpRibbon(sapRibbonGeo, RIB_LEN, RIB_W, sx, sy, -sy, sapHalfW, symTwistPhase, -1);

    goldRibbonMat.uniforms.uTime.value = f.nowSec;
    goldRibbonMat.uniforms.uPulse.value = f.beatPulse;
    goldRibbonMat.uniforms.uEnergy.value = clamp(resFocus + harpReward * 0.18, 0, 1.15);

    sapRibbonMat.uniforms.uTime.value = f.nowSec;
    sapRibbonMat.uniforms.uPulse.value = f.beatPulse;
    sapRibbonMat.uniforms.uEnergy.value = clamp(resFocus + harpReward * 0.15, 0, 1.12);

    // Outer strings track smoothed true HRV band energy without synthetic noise injection when real bins are quiet!
    for (let k = 0; k < outerStrings.length; k++) {
      const sObj = outerStrings[k];
      const specNorm = clamp(smoothBands[sObj.idx] / Math.max(smoothMaxP, 350), 0, 1);
      const fallbackMotion = !hasSpecPower
        ? (1 - resFocus) * (0.30 + 0.22 * Math.abs(Math.sin(f.nowSec * 1.1 + sObj.idx * 1.1)))
        : 0;
      const rawEnergy = hasSpecPower ? specNorm * (1.05 - resFocus * 0.72) : fallbackMotion;
      const strEnergy = clamp(rawEnergy * (1 - harpReward * 0.55), 0.02, 1.0);
      sObj.mat.uniforms.uTime.value = f.nowSec;
      sObj.mat.uniforms.uEnergy.value = strEnergy;
      const thick = 0.85 + strEnergy * 0.90;
      sObj.mesh.scale.set(thick, 1.0, thick);
    }

    const flareScale = (0.32 + resFocus * 0.62 + harpReward * 0.26) + f.beatPulse * 0.20 * resFocus;
    kissNeedle.scale.set(0.68 * flareScale, (3.25 + f.breathVal * 0.70) * flareScale, 1);
    (kissNeedle.material as THREE.SpriteMaterial).opacity = 0.05 + resFocus * 0.72 + harpReward * 0.16;
    (kissHalo.material as THREE.SpriteMaterial).opacity = 0.02 + resFocus * 0.20 + harpReward * 0.16 + f.beatPulse * 0.08 * resFocus;

    // 15 concentric acoustic rings: cool dim slate when scattered -> radiant golden chord with outward harmonic pulse on lock!
    const ringWave = ((f.nowSec * 0.58) % 1 + 1) % 1;
    const goldTint = smoothstep(0.28, 0.82, resFocus);
    for (let r = 0; r < acousticRingMats.length; r++) {
      const frac = r / Math.max(1, acousticRingMats.length - 1);
      const d = Math.abs(frac - ringWave);
      const wavePulse = Math.exp(-(d * d) * 28.0) * harpReward * (0.45 + f.beatPulse * 0.30);
      acousticRingMats[r].color.copy(cAcousticCool).lerp(cAcousticGold, goldTint);
      acousticRingMats[r].opacity = clamp(rippleAlphas[r] * (0.24 + goldTint * 0.76 + harpReward * 0.45) + wavePulse * 0.24, 0.012, 0.92);
    }
    acousticRings.scale.setScalar(0.92 + f.breathVal * 0.10 + harpReward * 0.04);
  };

  // The strings run on past the top and bottom of the view
  group.scale.set(1.12, 1.5, 1.12);
  return { group, update, anchors };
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
  starPoints.visible = false;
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

  // Gaussian-feathered live breath-pacing aperture halo around the eclipse rim (exhale -> inhale)
  const eclipseBreathMat = new THREE.ShaderMaterial({
    uniforms: {
      uRadius: { value: 0.62 },
      uColor: { value: new THREE.Color(0xfde68a) },
      uOpacity: { value: 0.45 }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uRadius;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float d = r - uRadius;
        float spine = exp(-(d * d) / 0.00055);
        float halo = exp(-(d * d) / 0.0075) * 0.36;
        float mask = smoothstep(1.0, 0.92, r);
        float a = (spine + halo) * uOpacity * mask;
        vec3 col = uColor * (0.85 + spine * 0.65);
        gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const eclipseBreathRing = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 9.6), eclipseBreathMat);
  eclipseBreathRing.position.z = 0.28;
  eclipseBreathRing.renderOrder = 7;
  eclipseGroup.add(eclipseBreathRing);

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

  eclipseGroup.visible = false;
  group.add(eclipseGroup);

  // 5. Blazing 6-Strand Additive Fiber-Optic Molten-Gold & Electric Ice-Sapphire Valley River (+ mirror reflection!)
  const RIVER_SEGS = 152;
  const strands = [
    { geo: createDynamicTubeGeometry(RIVER_SEGS, 10), mat: createCanyonRiverMaterial(true, 2.75), mesh: null as unknown as THREE.Mesh, lat: -0.95, ph: 0.0, y: 0.06, rad: 0.032 },
    { geo: createDynamicTubeGeometry(RIVER_SEGS, 8), mat: createCanyonRiverMaterial(true, 2.10), mesh: null as unknown as THREE.Mesh, lat: -0.42, ph: 1.2, y: 0.055, rad: 0.018 },
    { geo: createDynamicTubeGeometry(RIVER_SEGS, 8), mat: createCanyonRiverMaterial(true, 1.65), mesh: null as unknown as THREE.Mesh, lat: -0.05, ph: 2.5, y: 0.052, rad: 0.012 },
    { geo: createDynamicTubeGeometry(RIVER_SEGS, 10), mat: createCanyonRiverMaterial(false, 2.85), mesh: null as unknown as THREE.Mesh, lat: 1.00, ph: 2.1, y: 0.06, rad: 0.030 },
    { geo: createDynamicTubeGeometry(RIVER_SEGS, 8), mat: createCanyonRiverMaterial(false, 2.15), mesh: null as unknown as THREE.Mesh, lat: 0.48, ph: 3.4, y: 0.055, rad: 0.018 },
    { geo: createDynamicTubeGeometry(RIVER_SEGS, 8), mat: createCanyonRiverMaterial(false, 1.60), mesh: null as unknown as THREE.Mesh, lat: 0.12, ph: 4.7, y: 0.052, rad: 0.012 },
    // Soft twin mirror floor reflection streams right beneath!
    { geo: createDynamicTubeGeometry(RIVER_SEGS, 8), mat: createCanyonRiverMaterial(true, 0.52), mesh: null as unknown as THREE.Mesh, lat: -0.68, ph: 0.0, y: 0.012, rad: 0.095 },
    { geo: createDynamicTubeGeometry(RIVER_SEGS, 8), mat: createCanyonRiverMaterial(false, 0.48), mesh: null as unknown as THREE.Mesh, lat: 0.72, ph: 2.1, y: 0.012, rad: 0.095 }
  ];

  for (let i = 0; i < strands.length; i++) {
    const m = new THREE.Mesh(strands[i].geo, strands[i].mat);
    m.renderOrder = i < 6 ? 6 : 2;
    strands[i].mesh = m;
    group.add(m);
  }

  const setQuality = (q: ResolvedAlienQuality) => {
    for (let i = 0; i < strands.length; i++) {
      if (q === 'performance') {
        strands[i].mesh.visible = i === 0 || i === 1 || i === 3 || i === 4;
      } else if (q === 'balanced') {
        strands[i].mesh.visible = i < 6;
      } else {
        strands[i].mesh.visible = true;
      }
    }
  };

  const cCoronaCool = new THREE.Color(0x38bdf8);
  const cCoronaGold = new THREE.Color(0xfde68a);
  const cMistCool = new THREE.Color(0x93c5fd);
  const cMistGold = new THREE.Color(0xfef3c7);
  const trackResonance = createResonanceTracker();
  const wfReader = createSmoothWaveformReader();
  const anchors: Record<string, THREE.Vector3> = {
    id_eclipse_breath: new THREE.Vector3(0, 3.8, -31.2),
    id_river_stream: new THREE.Vector3(0, 0.15, -7.5),
    id_canyon_strata: new THREE.Vector3(-4.2, 1.35, -10.0),
    id_golden_highway: new THREE.Vector3(0, 0.18, -14.0)
  };

  const update = (f: AlienRenderFrame) => {
    const { dt, reset, lock, goldBlend, reward } = trackResonance(f);
    const flowZ = f.nowSec * 0.82;
    wfReader.update(f.waveformSmooth, f.hrScrollFrac, dt, reset);

    floorMat.uniforms.uFlowZ.value = flowZ;
    floorMat.uniforms.uCoherence.value = lock;

    strataMat.uniforms.uFlowZ.value = flowZ;
    strataMat.uniforms.uBreath.value = f.breathVal;
    strataMat.uniforms.uCoherence.value = lock;
    strataMat.uniforms.uPulse.value = f.beatPulse;
    strataMat.uniforms.uReward.value = reward;

    eclipseRingMat.uniforms.uPulse.value = f.beatPulse;
    eclipseRingMat.uniforms.uCoherence.value = lock;
    const coronaMat = eclipseCorona.material as THREE.SpriteMaterial;
    coronaMat.opacity = 0.16 + goldBlend * 0.24 + reward * 0.28 + f.beatPulse * 0.10;
    coronaMat.color.copy(cCoronaCool).lerp(cCoronaGold, goldBlend);
    const coronaSz = 7.4 + f.breathVal * 1.6 + reward * 2.8;
    eclipseCorona.scale.set(coronaSz, coronaSz, 1);

    // Live Gaussian-softened visual breath-pace aperture around the horizon eclipse
    eclipseBreathMat.uniforms.uRadius.value = 0.50 + f.breathVal * 0.28;
    eclipseBreathMat.uniforms.uColor.value.copy(cCoronaCool).lerp(cCoronaGold, goldBlend);
    eclipseBreathMat.uniforms.uOpacity.value = 0.38 + f.breathVal * 0.44 + reward * 0.16;

    (mistCloud.material as THREE.SpriteMaterial).color.copy(cMistCool).lerp(cMistGold, goldBlend);
    eclipseGroup.position.y = 1.92 + f.breathVal * 0.26;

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
    // Scattered: wide separated turbulent strands; Locked: tight unified golden river highway!
    const sepBase = 0.16 + (1 - lock) * 0.32 - reward * 0.04;
    const chopAmp = 0.025 + (1 - lock) * 0.11;

    for (let s = 0; s < strands.length; s++) {
      const st = strands[s];
      if (!st.mesh.visible) continue;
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
          // Continuous sub-sample HR waveform coupling into the flowing river (zero 10 Hz steps)
          const hrNorm = wfReader.len > 4 ? wfReader.sampleNorm(1 - u) : 0;
          const hrWave = hrNorm * (0.36 * (1 - lock) + 0.08) * (1 - u * 0.65);
          const braid = Math.sin(u * Math.PI * (6.5 + (1 - lock) * 4.0) - flowZ * 1.4 + st.ph) * chopAmp;
          const sep = sepBase * (1 - u * 0.74);
          out.set(cx + st.lat * sep + braid + hrWave * (isGoldStrand ? 1 : -0.6), st.y, z);
        },
        (u) => (isRefl ? 0.025 : 0.009) + (1 - u) * st.rad * (1 + reward * 0.15),
        isRefl ? 0.12 : 0.42,
        isRefl ? 2.4 : 1.5,
        true
      );
      st.mat.uniforms.uTime.value = f.nowSec;
      // Scattered: all-cyan river; Approaching: twin gold+sapphire; Accomplished: unified blazing molten gold with diamond-ice sparkle!
      if (isGoldStrand) {
        st.mat.uniforms.uIsGold.value = s === 0 ? Math.max(goldBlend, smoothstep(0.16, 0.72, lock)) : goldBlend;
      } else {
        st.mat.uniforms.uIsGold.value = reward * 0.68;
      }
    }

    anchors.id_eclipse_breath.set(0, eclipseGroup.position.y + 1.85, -31.2);
    anchors.id_river_stream.set(riverCenterX(-7.5), 0.15, -7.5);
    anchors.id_golden_highway.set(riverCenterX(-14.0), 0.18, -14.0);
  };

  return { group, update, anchors, setQuality };
}

// ============================================================================
// LOOK I-E: SMOKED BLOWN-GLASS & MOLTEN-GOLD HARMONIC LISSAJOUS MÖBIUS KNOT
// Target mockup: c1_ie_1_smoked_glass_knot_1796424328134.jpg
// ============================================================================
function buildLook1ELissajousKnot(
  goldGlowTex: THREE.Texture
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
  const GHOST_PTS = 180;
  const gSin1 = new Float32Array(GHOST_PTS + 1);
  const gSin2 = new Float32Array(GHOST_PTS + 1);
  const gCos2 = new Float32Array(GHOST_PTS + 1);
  const gSin3 = new Float32Array(GHOST_PTS + 1);
  const gCos3 = new Float32Array(GHOST_PTS + 1);
  const gSin4 = new Float32Array(GHOST_PTS + 1);
  const gCos4 = new Float32Array(GHOST_PTS + 1);
  const gSin5 = new Float32Array(GHOST_PTS + 1);
  const gCos5 = new Float32Array(GHOST_PTS + 1);
  for (let i = 0; i <= GHOST_PTS; i++) {
    const a = (i / GHOST_PTS) * Math.PI * 2;
    gSin1[i] = Math.sin(a);
    gSin2[i] = Math.sin(a * 2);
    gCos2[i] = Math.cos(a * 2);
    gSin3[i] = Math.sin(a * 3);
    gCos3[i] = Math.cos(a * 3);
    gSin4[i] = Math.sin(a * 4);
    gCos4[i] = Math.cos(a * 4);
    gSin5[i] = Math.sin(a * 5);
    gCos5[i] = Math.cos(a * 5);
  }
  const baseKnotX = new Float32Array(SEGS + 1);
  const baseKnotY = new Float32Array(SEGS + 1);
  const baseKnotZ = new Float32Array(SEGS + 1);
  const baseSwirlSin = new Float32Array(SEGS + 1);
  const baseSwirlCos = new Float32Array(SEGS + 1);
  for (let i = 0; i <= SEGS; i++) {
    const sw = (i / SEGS) * Math.PI * 4;
    baseSwirlSin[i] = Math.sin(sw);
    baseSwirlCos[i] = Math.cos(sw);
  }
  const ghostLines: { geo: THREE.BufferGeometry; mat: THREE.LineBasicMaterial; scale: number; phaseOff: number; isGold: boolean }[] = [];
  for (let g = 0; g < GHOST_COUNT; g++) {
    const frac = (g / (GHOST_COUNT - 1)) * 2 - 1;
    const scale = 1.0 + frac * 0.25;
    const pts = new Float32Array(181 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pts, 3).setUsage(THREE.DynamicDrawUsage));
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
  ghostGroup.visible = false;
  group.add(ghostGroup);

  // 2. Hero Seamless Closed 3D Smoked Blown-Glass Figure-8 Torus Knot (Crystal-Clear Jet Obsidian!)
  const glassGeo = createDynamicTubeGeometry(SEGS, RAD);
  const backMat = createSmokedGlassBackMaterial({ tintHex: 0x0b2545, opacity: 0.62 });
  const frontMat = createSmokedGlassTubeMaterial({
    causticTint: new THREE.Color(0x0a5ea8),
    causticStrength: 0.36,
    baseAlpha: 0.055,
    rimBoost: 1.16,
    stripBoost: 1.14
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

  group.add(pearlMesh, pearlHalo);

  // 5. Central Crossover Harmonic Resonance Halo (blooms into crisp golden rings when figure-8 locks clean!)
  const crossRings = createConcentricHairlineRings([0.48, 0.78, 1.12, 1.50], 0xf5b942, [0.46, 0.34, 0.22, 0.12], 128);
  crossRings.position.set(0, 0, -0.18);
  crossRings.visible = false;
  group.add(crossRings);
  const crossRingMats = crossRings.children.map((c) => (c as THREE.Line).material as THREE.LineBasicMaterial);

  const trackResonance = createResonanceTracker();
  const wfReader = createSmoothWaveformReader();
  const cHaloCool = new THREE.Color(0x38bdf8);
  const cHaloGold = new THREE.Color(0xfde68a);
  const cGhostCool = new THREE.Color(0x38bdf8);
  const cGhostGold = new THREE.Color(0xf5b942);
  const PHASE_BUF_LEN = 128;
  const phasePortraitX = new Float32Array(PHASE_BUF_LEN);
  const phasePortraitY = new Float32Array(PHASE_BUF_LEN);
  const targetPortraitX = new Float32Array(PHASE_BUF_LEN);
  const targetPortraitY = new Float32Array(PHASE_BUF_LEN);
  const phaseSmoothTmpX = new Float32Array(PHASE_BUF_LEN);
  const phaseSmoothTmpY = new Float32Array(PHASE_BUF_LEN);
  let smoothMinB = 0.05;
  let smoothMaxB = 0.95;
  let smoothRealWeight = 0;
  let smoothMismatch = 0;
  const anchors: Record<string, THREE.Vector3> = {
    ie_orbiter_pearl: new THREE.Vector3(-2.2, -1.0, 0),
    ie_knot_loop: new THREE.Vector3(RX, 0, 0),
    ie_crossover_heart: new THREE.Vector3(0, 0, 0.55),
    ie_ghost_echoes: new THREE.Vector3(-2.9, 1.65, -0.75)
  };
  const _loopTmp = new THREE.Vector3();

  // Parametric figure-8 coupled smoothly to real (breathHistory, waveformSmooth) phase portrait:
  // Zero 10 Hz jolts or mode-flip teleports; discord warps cleanly -> synchrony snaps into golden symmetry!
  const knotPoint = (
    u: number,
    phaseDrift: number,
    chaos: number,
    hrSkew: number,
    realWeight: number,
    phaseBlend: number,
    tSec: number,
    out: THREE.Vector3
  ) => {
    const a = u * Math.PI * 2;
    const sa = Math.sin(a);
    const crossFocus = Math.exp(-(sa * sa) / 0.28);

    const fIdx = (((u % 1) + 1) % 1) * PHASE_BUF_LEN;
    const i0 = Math.floor(fIdx) % PHASE_BUF_LEN;
    const i1 = (i0 + 1) % PHASE_BUF_LEN;
    const frac = fIdx - Math.floor(fIdx);
    const realTx = (phasePortraitX[i0] * (1 - frac) + phasePortraitX[i1] * frac) * phaseBlend;
    const realTy = (phasePortraitY[i0] * (1 - frac) + phasePortraitY[i1] * frac) * phaseBlend;

    const fbTx = (Math.sin(a * 3 + tSec * 0.72) * 0.34 + hrSkew * 0.32 * Math.cos(a)) * chaos;
    const fbTy = (Math.cos(a * 3 - tSec * 0.62) * 0.32 + hrSkew * 0.28 * Math.sin(a)) * chaos;

    const tx = realTx * realWeight + fbTx * (1 - realWeight);
    const ty = realTy * realWeight + fbTy * (1 - realWeight);
    const tz = Math.sin(a * 3 + tSec * 0.45) * 0.28 * chaos;
    out.set(
      sa * RX + tx,
      Math.sin(a * 2 + phaseDrift) * RY + ty,
      Math.cos(a) * RZ * crossFocus + tz
    );
  };

  const update = (f: AlienRenderFrame) => {
    const { dt, reset, lock, goldBlend, reward } = trackResonance(f);
    const wf = f.waveformSmooth;
    const bh = f.breathHistory;
    const bhCount = Math.min(f.breathHistoryCount || 0, bh ? bh.length : 0);
    wfReader.update(wf, f.hrScrollFrac, dt, reset);

    let rawMinB = 0.2;
    let rawMaxB = 0.8;
    if (bh && bhCount >= 16) {
      rawMinB = Infinity;
      rawMaxB = -Infinity;
      for (let i = 0; i < bhCount; i++) {
        if (bh[i] < rawMinB) rawMinB = bh[i];
        if (bh[i] > rawMaxB) rawMaxB = bh[i];
      }
    }
    if (reset) {
      smoothMinB = rawMinB;
      smoothMaxB = rawMaxB;
    } else if (dt > 0) {
      const kB = 1 - Math.exp(-dt * 2.2);
      smoothMinB += (rawMinB - smoothMinB) * kB;
      smoothMaxB += (rawMaxB - smoothMaxB) * kB;
    }

    const bSpan = Math.max(1e-4, smoothMaxB - smoothMinB);
    const rawRealWeight =
      bhCount >= 16 && wfReader.len >= 16
        ? smoothstep(0.03, 0.14, bSpan) * smoothstep(0.4, 2.0, wfReader.range)
        : 0;
    if (reset) {
      smoothRealWeight = rawRealWeight;
    } else if (dt > 0) {
      smoothRealWeight += (rawRealWeight - smoothRealWeight) * (1 - Math.exp(-dt * 2.5));
    }

    if (wf && wf.length >= 16 && bh && bhCount >= 16) {
      for (let k = 0; k < PHASE_BUF_LEN; k++) {
        const frac = k / (PHASE_BUF_LEN - 1);
        const bf = frac * (bhCount - 1);
        const bi0 = Math.floor(bf);
        const bi1 = Math.min(bhCount - 1, bi0 + 1);
        const bVal = bh[bi0] * (1 - (bf - bi0)) + bh[bi1] * (bf - bi0);
        const bNorm = clamp(((bVal - smoothMinB) / bSpan) * 2 - 1, -1, 1);
        const hNorm = wfReader.sampleNorm(frac);
        const discord = hNorm - bNorm;
        const a = frac * Math.PI * 2;
        const seam = 0.5 - 0.5 * Math.cos(a);
        const cycDiscord = discord * (0.35 + 0.65 * seam);
        targetPortraitX[k] = cycDiscord * Math.cos(a * 2) * 0.42;
        targetPortraitY[k] =
          ((hNorm * 0.34 - Math.sin(a * 2) * 0.20) * (0.35 + 0.65 * seam) + cycDiscord * 0.24 * Math.sin(a)) * 0.85;
      }
      // 3-pass cyclic Gaussian spatial smoothing
      for (let pass = 0; pass < 3; pass++) {
        for (let k = 0; k < PHASE_BUF_LEN; k++) {
          let sx = 0;
          let sy = 0;
          let wSum = 0;
          for (let d = -6; d <= 6; d++) {
            const idx = (k + d + PHASE_BUF_LEN) % PHASE_BUF_LEN;
            const w = 7 - Math.abs(d);
            sx += targetPortraitX[idx] * w;
            sy += targetPortraitY[idx] * w;
            wSum += w;
          }
          phaseSmoothTmpX[k] = sx / wSum;
          phaseSmoothTmpY[k] = sy / wSum;
        }
        targetPortraitX.set(phaseSmoothTmpX);
        targetPortraitY.set(phaseSmoothTmpY);
      }
      // Frame-to-frame temporal EMA across portrait buffer so 10 Hz shifts stay completely silky
      if (reset) {
        phasePortraitX.set(targetPortraitX);
        phasePortraitY.set(targetPortraitY);
      } else if (dt > 0) {
        const kPort = 1 - Math.exp(-dt * 2.8);
        for (let k = 0; k < PHASE_BUF_LEN; k++) {
          phasePortraitX[k] += (targetPortraitX[k] - phasePortraitX[k]) * kPort;
          phasePortraitY[k] += (targetPortraitY[k] - phasePortraitY[k]) * kPort;
        }
      }
    }

    // Damped live breath-vs-HR mismatch drives authentic loop skew when out of sync!
    const breathIdeal = -Math.cos(f.breathPhaseRad);
    const rawMismatch = clamp(wfReader.curNorm - breathIdeal, -1.5, 1.5);
    if (reset) {
      smoothMismatch = rawMismatch;
    } else if (dt > 0) {
      smoothMismatch += (rawMismatch - smoothMismatch) * (1 - Math.exp(-dt * 2.8));
    }
    const chaos = Math.pow(1 - lock, 1.45);
    const phaseBlend = clamp(1 - smoothstep(0.18, 0.88, goldBlend) * 0.88, 0, 1);
    const phaseDrift = Math.pow(1 - lock, 1.30) * (0.42 * smoothMismatch + 0.28 * Math.sin(f.nowSec * 0.55));

    const c5x = Math.cos(-f.nowSec * 0.55);
    const s5x = Math.sin(-f.nowSec * 0.55);
    const c4y = Math.cos(f.nowSec * 0.85);
    const s4y = Math.sin(f.nowSec * 0.85);
    for (let g = 0; g < ghostLines.length; g++) {
      const gl = ghostLines[g];
      const posAttr = gl.geo.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const gChaos = chaos * (1.0 + Math.abs(gl.phaseOff) * 7.5);
      const rxScale = RX * gl.scale;
      const ryScale = RY * gl.scale;
      const p3x = f.nowSec * 0.72 + gl.phaseOff * 14;
      const c3x = Math.cos(p3x);
      const s3x = Math.sin(p3x);
      const p3y = -f.nowSec * 0.62 - gl.phaseOff * 14;
      const c3y = Math.cos(p3y);
      const s3y = Math.sin(p3y);
      const pd = phaseDrift + gl.phaseOff;
      const cpd = Math.cos(pd);
      const spd = Math.sin(pd);
      for (let i = 0; i <= GHOST_PTS; i++) {
        const sin3 = gSin3[i] * c3x + gCos3[i] * s3x;
        const cos5 = gCos5[i] * c5x - gSin5[i] * s5x;
        const cos3 = gCos3[i] * c3y - gSin3[i] * s3y;
        const sin4 = gSin4[i] * c4y + gCos4[i] * s4y;
        const sin2 = gSin2[i] * cpd + gCos2[i] * spd;
        const tx = (sin3 * 0.44 + cos5 * 0.22) * gChaos;
        const ty = (cos3 * 0.40 + sin4 * 0.24) * gChaos;
        const idx = i * 3;
        arr[idx] = gSin1[i] * rxScale + tx;
        arr[idx + 1] = sin2 * ryScale + ty;
        arr[idx + 2] = 0;
      }
      posAttr.needsUpdate = true;
      gl.mat.color.copy(cGhostCool).lerp(cGhostGold, gl.isGold ? goldBlend : reward * 0.65);
      gl.mat.opacity = clamp((0.045 - Math.abs(gl.phaseOff) * 0.35) * (0.55 + goldBlend * 0.65 + reward * 0.65), 0.012, 0.14);
    }

    for (let i = 0; i <= SEGS; i++) {
      knotPoint(i / SEGS, phaseDrift, chaos, smoothMismatch, smoothRealWeight, phaseBlend, f.nowSec, _loopTmp);
      baseKnotX[i] = _loopTmp.x;
      baseKnotY[i] = _loopTmp.y;
      baseKnotZ[i] = _loopTmp.z;
    }

    const glassTwistFix = computeBishopTubeFrames(
      SEGS,
      true,
      (u, out) => {
        const idx = Math.min(SEGS, Math.max(0, Math.round(u * SEGS)));
        out.set(baseKnotX[idx], baseKnotY[idx], baseKnotZ[idx]);
      },
      false
    );
    writeTubeGeometryFromFrames(
      glassGeo,
      SEGS,
      RAD,
      true,
      glassTwistFix,
      () => 0.54 - chaos * 0.10,
      0.95,
      1.05
    );

    const swirlBase = f.nowSec * 0.45;
    const cSw = Math.cos(swirlBase);
    const sSw = Math.sin(swirlBase);
    updateDynamicTubeGeometry(
      goldCoreGeo,
      SEGS,
      18,
      true,
      (u, out) => {
        const idx = Math.min(SEGS, Math.max(0, Math.round(u * SEGS)));
        const sinSw = baseSwirlSin[idx] * cSw + baseSwirlCos[idx] * sSw;
        const cosSw = baseSwirlCos[idx] * cSw - baseSwirlSin[idx] * sSw;
        out.set(baseKnotX[idx], baseKnotY[idx] + sinSw * 0.11, baseKnotZ[idx] + cosSw * 0.11);
      },
      (u) => {
        const idx = Math.min(SEGS, Math.max(0, Math.round(u * SEGS)));
        return 0.108 + 0.028 * baseSwirlSin[idx];
      },
      0.9,
      1.05
    );

    updateDynamicTubeGeometry(
      cyanCoreGeo,
      SEGS,
      18,
      true,
      (u, out) => {
        const idx = Math.min(SEGS, Math.max(0, Math.round(u * SEGS)));
        const sinSw = baseSwirlSin[idx] * cSw + baseSwirlCos[idx] * sSw;
        const cosSw = baseSwirlCos[idx] * cSw - baseSwirlSin[idx] * sSw;
        out.set(baseKnotX[idx], baseKnotY[idx] - sinSw * 0.11, baseKnotZ[idx] - cosSw * 0.11);
      },
      (u) => {
        const idx = Math.min(SEGS, Math.max(0, Math.round(u * SEGS)));
        return 0.094 + 0.024 * baseSwirlCos[idx];
      },
      0.9,
      1.05
    );

    // Lower-left curve sits cleanly at u = 0.875 (front-facing ascending sweep into center crossover!)
    const cometU = (((f.breathPhaseRad / (Math.PI * 2)) + 0.0) % 1 + 1) % 1;
    knotPoint(cometU, phaseDrift, chaos, smoothMismatch, smoothRealWeight, phaseBlend, f.nowSec, pearlMesh.position);
    pearlHalo.position.copy(pearlMesh.position);

    const pScale = 1.0 + f.beatPulse * 0.12 + reward * 0.08;
    pearlMesh.scale.setScalar(pScale);
    pearlHalo.scale.set((2.15 + reward * 0.45) * pScale, (2.15 + reward * 0.45) * pScale, 1);
    (pearlHalo.material as THREE.SpriteMaterial).color.copy(cHaloCool).lerp(cHaloGold, goldBlend);

    // Seamless C-infinity molten gold on lock -> cools to electric cyan when scattered/tangled!
    goldCoreMat.uniforms.uHeadU.value = (cometU + 0.22) % 1;
    goldCoreMat.uniforms.uTime.value = f.nowSec;
    goldCoreMat.uniforms.uPulse.value = f.beatPulse;
    goldCoreMat.uniforms.uGoldBlend.value = goldBlend;
    goldCoreMat.uniforms.uReward.value = reward;

    // Seamless C-infinity ice-sapphire sweeps across upper-right lobe leaving outer lower-right dark crystal!
    cyanCoreMat.uniforms.uHeadU.value = (cometU + 0.36) % 1;
    cyanCoreMat.uniforms.uTime.value = f.nowSec;
    cyanCoreMat.uniforms.uPulse.value = f.beatPulse;
    cyanCoreMat.uniforms.uReward.value = reward * 0.55;

    frontMat.uniforms.uPulse.value = f.beatPulse;
    frontMat.uniforms.uGoldMix.value = 0.04 + goldBlend * 0.34 + reward * 0.22;
    pearlMat.uniforms.uPulse.value = f.beatPulse;
    pearlMat.uniforms.uGoldBlend.value = goldBlend;

    // Crossover resonance reward halo: invisible when scattered -> blooms golden rings when locked!
    const crossPulse = ((f.nowSec * 0.55) % 1 + 1) % 1;
    for (let r = 0; r < crossRingMats.length; r++) {
      const frac = r / Math.max(1, crossRingMats.length - 1);
      const d = Math.abs(frac - crossPulse);
      const ringWave = Math.exp(-(d * d) * 20.0) * 0.35;
      crossRingMats[r].opacity = clamp(reward * ([0.44, 0.32, 0.20, 0.11][r] + ringWave * 0.28), 0, 0.72);
    }
    crossRings.scale.setScalar(0.90 + reward * 0.16 + f.breathVal * 0.08);

    anchors.ie_orbiter_pearl.copy(pearlMesh.position);
    knotPoint(0.25, phaseDrift, chaos, smoothMismatch, smoothRealWeight, phaseBlend, f.nowSec, _loopTmp);
    anchors.ie_knot_loop.copy(_loopTmp);

    // Level gallery framing with imperceptible living studio shimmer
    group.rotation.x = Math.sin(f.nowSec * 0.35) * 0.012;
    group.rotation.y = Math.cos(f.nowSec * 0.28) * 0.008;
  };

  return { group, update, anchors };
}

// ============================================================================
// UNIFIED CHAMBER I CONTROLLER
// ============================================================================
export class HorizonGlassController {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  private readonly lookGroups: THREE.Group[];
  private readonly lookUpdaters: ((f: AlienRenderFrame, visHalfW?: number) => void)[];
  private readonly lookAnchors: (Record<string, THREE.Vector3> | undefined)[];
  private readonly lookQualitySetters: (((q: ResolvedAlienQuality) => void) | undefined)[];
  private readonly setLook1ATuningCb?: (t: HorizonLook1ATuning) => void;
  private readonly sharedTextures: THREE.Texture[];
  private readonly _proj = new THREE.Vector3();
  private activeLook: AlienLookIndex = 0;
  private lastCamLook: AlienLookIndex | -1 = -1;
  private lastCamAspect = -1;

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

    const l0 = buildLook1ARibbonSurfer(starTex, goldGlowTex);
    const l1 = buildLook1BAstrolabe(starTex, goldGlowTex, cyanGlowTex);
    const l2 = buildLook1CSpectralHarp(bladeTex, goldGlowTex);
    const l3 = buildLook1DWaveCanyon(goldGlowTex, cyanGlowTex);
    const l4 = buildLook1ELissajousKnot(goldGlowTex);

    this.lookGroups = [l0.group, l1.group, l2.group, l3.group, l4.group];
    this.lookUpdaters = [l0.update, l1.update, l2.update, l3.update, l4.update];
    this.lookAnchors = [l0.anchors, l1.anchors, l2.anchors, l3.anchors, l4.anchors];
    this.lookQualitySetters = [undefined, undefined, undefined, l3.setQuality, undefined];
    this.setLook1ATuningCb = l0.setTuning;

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

  public applyCameraForLook(look: AlienLookIndex, aspect: number, pointerX = 0, pointerY = 0, breathVal = 0.5) {
    const safeAspect = Math.max(0.35, aspect);
    const projDirty = look !== this.lastCamLook || Math.abs(safeAspect - this.lastCamAspect) > 1e-5;
    if (projDirty) {
      this.camera.aspect = safeAspect;
      this.lastCamLook = look;
      this.lastCamAspect = safeAspect;
    }

    if (look === 3) {
      // Look I-D: First-person elevated obsidian glass wave-canyon glide with gentle breath-tide elevation!
      if (projDirty) this.camera.fov = safeAspect < 0.85 ? 54 : 44;
      this.camera.position.set(pointerX * 0.45, 1.92 + breathVal * 0.24 + pointerY * 0.25, 4.6);
      this.camera.lookAt(0, 1.02 + (breathVal - 0.5) * 0.10, -24.0);
    } else {
      // Gallery-calibrated distances so each sculpture commands the frame just like Concept 1 mockups!
      if (projDirty) this.camera.fov = 36;
      if (look === 4) {
        const halfTanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
        const requiredHalfW = 5.35;
        const zDist = Math.max(10.2, requiredHalfW / (halfTanV * safeAspect));
        this.camera.position.set(pointerX * 0.25, pointerY * 0.25, zDist);
      } else {
        const baseZ = look === 1 ? 8.1 : look === 2 ? 9.2 : 10.6;
        const zDist = safeAspect < 1.0 ? baseZ / Math.max(0.56, safeAspect * 1.08) : baseZ;
        this.camera.position.set(pointerX * 0.45, pointerY * 0.35, zDist);
      }
      this.camera.lookAt(0, 0, 0);
    }
    if (projDirty) {
      this.camera.updateProjectionMatrix();
    }
  }

  public update(look: AlienLookIndex, frame: AlienRenderFrame, aspect: number, pointerX = 0, pointerY = 0) {
    if (look !== this.activeLook) {
      this.setLook(look, aspect);
    }
    this.applyCameraForLook(look, aspect, pointerX, pointerY, frame.breathVal);
    const halfTanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const visHalfW = halfTanV * this.camera.position.z * Math.max(0.35, aspect);
    this.lookUpdaters[look](frame, visHalfW);
  }

  public setQuality(quality: ResolvedAlienQuality) {
    for (let i = 0; i < this.lookQualitySetters.length; i++) {
      this.lookQualitySetters[i]?.(quality);
    }
  }

  public setLook1ATuning(tuning: HorizonLook1ATuning) {
    this.setLook1ATuningCb?.(tuning);
  }

  public projectAnchors(look: AlienLookIndex, out: Record<string, { xPct: number; yPct: number }>) {
    const map = this.lookAnchors[look];
    if (!map) return;
    this.camera.updateMatrixWorld();
    const grp = this.lookGroups[look];
    if (grp) grp.updateMatrixWorld();
    for (const key in map) {
      this._proj.copy(map[key]);
      if (grp) this._proj.applyMatrix4(grp.matrixWorld);
      this._proj.project(this.camera);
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
        const disposeMat = (mat: THREE.Material) => {
          if (mat instanceof THREE.ShaderMaterial && mat.uniforms) {
            for (const key in mat.uniforms) {
              const val = mat.uniforms[key]?.value;
              if (val instanceof THREE.DataTexture) val.dispose();
            }
          }
          mat.dispose();
        };
        if (Array.isArray(m)) m.forEach(disposeMat);
        else if (m) disposeMat(m);
      } else if (obj instanceof THREE.Sprite) {
        obj.material.dispose();
      }
    });
  }
}
