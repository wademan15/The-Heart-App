import * as THREE from 'three';

export type SegmentFocus = 'ALL' | 'BASAL' | 'APICAL' | 'SEPTUM';

export interface CyclePhaseBounds {
  qrsEnd: number;
  ivcEnd: number;
  ejectEnd: number;
  ivrEnd: number;
  fillEnd: number;
}

/**
 * 24 anatomical control points tracing Torrent-Guasp's continuous biventricular HVMB
 * aligned to Poveda et al. (2013, Rev Esp Cardiol 66(10):782-790) DT-MRI tractography.
 *
 * Local ventricular coordinate frame (before thoracic oblique tilt):
 *   +Y = Base (fibrous trigone / valve plane), -Y = LV Apex
 *   -X = Anatomical Right (RV free wall), +X = Anatomical Left (LV free wall)
 *   +Z = Anterior (sternocostal surface), -Z = Posterior (diaphragmatic surface)
 *
 * Segment parameterization u in [0, 1]:
 *   [0.00 - 0.22] Right Basal (RB): Pulmonary root -> RV anterior/right free wall -> posterior
 *   [0.22 - 0.45] Left Basal (LB): Posterior LV -> lateral LV -> anterior interventricular fold
 *   [0.45 - 0.72] Descending (DS): Subendocardial +60° right-handed helix down septum & LV to apex
 *   [0.72 - 1.00] Ascending (AS): Apical figure-8 hairpin -> -60° left-handed counter-helix across septum -> Aortic root
 */
export const HVMB_CONTROL_PTS: [number, number, number][] = [
  // Right Basal (RB) — originates at anterior pulmonary outflow root, wraps RV crescent (-X)
  [-0.24, 0.86, 0.92],   // 0  Pulmonary outflow root (anterior-right)
  [-0.86, 0.80, 0.78],   // 1  RV outflow anterior-right wrap
  [-1.24, 0.68, 0.34],   // 2  RV right lateral margin
  [-1.18, 0.56, -0.34],  // 3  RV posterior-right border
  [-0.64, 0.50, -0.88],  // 4  Posterior interventricular sulcus
  // Left Basal (LB) — wraps posterior & lateral LV base (+X), folds at anterior sulcus
  [0.14, 0.48, -1.04],   // 5  LB posterior LV wall
  [0.84, 0.46, -0.78],   // 6  LB posterolateral LV
  [1.16, 0.42, -0.10],   // 7  LB lateral LV wall
  [1.02, 0.38, 0.62],    // 8  LB anterolateral LV
  [0.34, 0.30, 0.94],    // 9  Anterior basal-to-apical fold (interventricular groove)
  // Descending Segment (DS) — subendocardial +60° right-handed spiral into apex
  [-0.08, 0.04, 0.66],   // 10 DS upper anterior-septal dive
  [-0.14, -0.36, 0.22],  // 11 DS mid interventricular septum crossover (inner layer)
  [0.26, -0.76, -0.46],  // 12 DS lower posterolateral LV spiral
  [0.64, -1.08, -0.12],  // 13 DS apical lateral descent
  [0.38, -1.36, 0.22],   // 14 Apical vortex outer rim
  // Apical figure-8 hairpin vortex dimple
  [0.18, -1.46, 0.04],   // 15 Apical vortex dimple (LV apex)
  [0.06, -1.26, -0.20],  // 16 Apical inner reflection (DS -> AS)
  // Ascending Segment (AS) — subepicardial/septal -60° left-handed counter-helix back to Aorta
  [0.48, -0.94, 0.38],   // 17 AS lower anterior climb
  [0.74, -0.48, 0.50],   // 18 AS mid anterolateral counter-helix
  [0.26, -0.06, 0.46],   // 19 AS mid-septal 120° crossover with DS
  [-0.12, 0.28, 0.14],   // 20 AS upper septal ascent
  [0.28, 0.56, -0.34],   // 21 AS posterior sub-aortic turn
  [0.22, 0.78, -0.08],   // 22 AS fibrous trigone climb
  [0.14, 0.98, 0.12]     // 23 Aortic root insertion
];

export const BAND_SEGMENTS = 168;
export const RING_VERTS = 7; // 6-sided beveled muscular strap + seam closure

const PROFILE_W = [-1.0, -0.76, 0.76, 1.0, 0.76, -0.76, -1.0];
const PROFILE_T = [0.0, 1.0, 1.0, 0.0, -1.0, -1.0, 0.0];
const PROFILE_V = [0.0, 0.18, 0.38, 0.5, 0.68, 0.88, 1.0];

// Reusable module-scope scratch math objects (ZERO per-frame heap allocations)
const _pPrev = new THREE.Vector3();
const _pCurr = new THREE.Vector3();
const _pNext = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _prevTan = new THREE.Vector3();
const _norm = new THREE.Vector3();
const _binorm = new THREE.Vector3();
const _rotAxis = new THREE.Vector3();
const _rotQuat = new THREE.Quaternion();
const _wVec = new THREE.Vector3();
const _tVec = new THREE.Vector3();
const _cTmp = new THREE.Color();

// Anatomical HVMB palette (distinct per Torrent-Guasp region)
const C_RB = new THREE.Color(0xe11d48);   // Right Basal deep crimson
const C_LB = new THREE.Color(0xfb7185);   // Left Basal warm coral-rose
const C_DS = new THREE.Color(0x06b6d4);   // Descending subendocardial cyan (+60°)
const C_AS = new THREE.Color(0xf59e0b);   // Ascending counter-helix amber (-60°)
const C_ACT = new THREE.Color(0xfef3c7);  // Active mechanical contraction crest
const C_DIM = new THREE.Color(0x1e293b);  // Muted non-focused slate

// DT-MRI Helix Angle color ramp (Poveda et al. 2013 convention):
// -60° Epicardium (amber-orange) -> 0° Mid-wall (crimson-rose) -> +60° Endocardium (cyan)
const C_EPI = new THREE.Color(0xf59e0b);
const C_MID = new THREE.Color(0xf43f5e);
const C_ENDO = new THREE.Color(0x22d3ee);
const C_RV_FIBER = new THREE.Color(0xfb7185);

/**
 * Physiological biventricular systolic deformation applied consistently across
 * the HVMB band, DT-MRI transmural tracts, and chamber meshes.
 *
 * Sign convention verified in Three.js (+X left, +Y base, +Z anterior):
 *   When viewed from the apex (-Y looking toward +Y), positive angle rotates
 *   +X toward +Z which is COUNTERCLOCKWISE — matching human LV apical systole.
 *   Base rotates slightly CLOCKWISE (negative angle), creating true net twist
 *   theta_net = theta_apex - theta_base.
 */
export function applyVentricularMechanics(
  x: number,
  y: number,
  z: number,
  netTwistRad: number,
  systolicEnv: number,
  radialWallFactor: number, // 0 = endocardium (narrows more), 1 = epicardium (wall thickens radially)
  target: THREE.Vector3
) {
  // Normalized base-to-apex depth (0 at base y >= +0.85, 1 at LV apex y <= -1.45)
  const apexDepth = Math.max(0, Math.min(1, (0.85 - y) / 2.3));

  // Net twist split anatomically: ~72% apex CCW (+), ~28% base CW (-)
  const localTwist = netTwistRad * (apexDepth * 1.0 - 0.28);
  const cosTw = Math.cos(localTwist);
  const sinTw = Math.sin(localTwist);

  // Rotate around the LV long axis centered at (0.20, y, 0.02)
  const cx = 0.20;
  const cz = 0.02;
  const dx = x - cx;
  const dz = z - cz;
  const rx = dx * cosTw - dz * sinTw;
  const rz = dx * sinTw + dz * cosTw;

  // Radial systolic narrowing (endocardium narrows ~15%, epicardium ~6% -> real systolic wall thickening!)
  const endoNarrow = 0.14 * (0.55 + 0.45 * Math.sin(apexDepth * Math.PI * 0.85));
  const epiNarrow = 0.055 * (0.55 + 0.45 * Math.sin(apexDepth * Math.PI * 0.85));
  const radialNarrow = endoNarrow * (1 - radialWallFactor) + epiNarrow * radialWallFactor;
  const radialScale = 1 - systolicEnv * radialNarrow;

  // Longitudinal systolic shortening: base descends slightly toward apex while apex remains anchored
  // (true cardiac physiology: mitral/tricuspid base moves ~12-16mm toward relatively stationary apex!)
  const baseDescent = systolicEnv * (1 - apexDepth) * 0.14;

  target.set(
    cx + rx * radialScale,
    y - baseDescent,
    cz + rz * radialScale
  );
}

/**
 * Zero-allocation C1-smooth Catmull-Rom evaluation along the 24 anatomical HVMB points,
 * with exact physiological twist, base-to-apex shortening, and smooth Torrent-Guasp dissection unwrap.
 */
export function sampleHvmbPoint(
  u: number,
  explode: number,
  netTwistRad: number,
  systolicEnv: number,
  target: THREE.Vector3
) {
  const clampedU = Math.max(0, Math.min(1, u));
  const maxIdx = HVMB_CONTROL_PTS.length - 1;
  const scaled = clampedU * maxIdx;
  const i1 = Math.min(maxIdx - 1, Math.floor(scaled));
  const i0 = Math.max(0, i1 - 1);
  const i2 = Math.min(maxIdx, i1 + 1);
  const i3 = Math.min(maxIdx, i1 + 2);
  const t = scaled - i1;
  const t2 = t * t;
  const t3 = t2 * t;

  const p0 = HVMB_CONTROL_PTS[i0];
  const p1 = HVMB_CONTROL_PTS[i1];
  const p2 = HVMB_CONTROL_PTS[i2];
  const p3 = HVMB_CONTROL_PTS[i3];

  const fx =
    0.5 *
    (2 * p1[0] +
      (-p0[0] + p2[0]) * t +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
      (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
  const fy =
    0.5 *
    (2 * p1[1] +
      (-p0[1] + p2[1]) * t +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
  const fz =
    0.5 *
    (2 * p1[2] +
      (-p0[2] + p2[2]) * t +
      (2 * p0[2] - 5 * p1[2] + 4 * p2[2] - p3[2]) * t2 +
      (-p0[2] + 3 * p1[2] - 3 * p2[2] + p3[2]) * t3);

  // Descending segment sits deeper (subendocardial ~0.25); Ascending/Basal sit outer (~0.8)
  const wallFactor = clampedU > 0.45 && clampedU < 0.72 ? 0.25 : 0.78;
  applyVentricularMechanics(fx, fy, fz, netTwistRad, systolicEnv, wallFactor, target);

  if (explode > 0.0001) {
    // Dissected Torrent-Guasp anatomical flat strap (RB -> LB -> DS -> AS)
    const ux = (clampedU - 0.5) * 5.4;
    const uy = Math.sin(clampedU * Math.PI * 2) * 0.20 - 0.05;
    const uz = Math.cos(clampedU * Math.PI * 3) * 0.14;
    const k = explode;
    target.set(
      target.x * (1 - k) + ux * k,
      target.y * (1 - k) + uy * k,
      target.z * (1 - k) + uz * k
    );
  }
}

/**
 * Computes physiological mechanical contraction activation [0..1] along the HVMB band u
 * for a given cardiac cycle phase, matching Torrent-Guasp / Buckberg sequential contraction:
 *   1. IVC (0 -> ivcEnd): Basal loop (RB + LB, u in 0..0.45) narrows & stiffens the collar
 *   2. Early/Mid Ejection: Descending segment (DS, u in 0.45..0.72) drives systolic wringing
 *   3. Mid/Late Ejection: Ascending segment (AS, u in 0.72..1.0) co-contracts for peak ejection
 *   4. IVR (ejectEnd -> ivrEnd): DS relaxes while residual AS contraction + elastic recoil untwists apex
 */
export function getMechanicalActivationAtU(
  u: number,
  phase: number,
  pb: CyclePhaseBounds
): number {
  let act = 0;

  // 1. Basal loop stiffening (IVC into early ejection)
  if (u < 0.47 && phase >= pb.qrsEnd * 0.3 && phase < pb.ejectEnd * 0.82) {
    const tEnv =
      phase < pb.ivcEnd
        ? (phase - pb.qrsEnd * 0.3) / Math.max(0.03, pb.ivcEnd - pb.qrsEnd * 0.3)
        : 1 - (phase - pb.ivcEnd) / Math.max(0.1, pb.ejectEnd * 0.82 - pb.ivcEnd);
    const spatial = u < 0.42 ? 1 : (0.47 - u) / 0.05;
    act = Math.max(act, Math.max(0, tEnv) * spatial * 0.78);
  }

  // 2. Descending segment strong systolic drive (IVC end -> late ejection)
  if (u >= 0.42 && u <= 0.76 && phase >= pb.ivcEnd * 0.75 && phase < pb.ejectEnd * 1.02) {
    const normT = (phase - pb.ivcEnd * 0.75) / Math.max(0.12, pb.ejectEnd * 1.02 - pb.ivcEnd * 0.75);
    const tEnv = Math.sin(Math.max(0, Math.min(1, normT)) * Math.PI);
    const spatial =
      u < 0.46 ? (u - 0.42) / 0.04 : u > 0.72 ? (0.76 - u) / 0.04 : 1;
    act = Math.max(act, tEnv * spatial * 0.92);
  }

  // 3. Ascending segment delayed contraction extending into IVR (Buckberg active untwist/suction)
  const asStart = pb.ivcEnd + (pb.ejectEnd - pb.ivcEnd) * 0.22;
  if (u >= 0.68 && phase >= asStart && phase < pb.ivrEnd) {
    const normT = (phase - asStart) / Math.max(0.12, pb.ivrEnd - asStart);
    const tEnv = Math.sin(Math.max(0, Math.min(1, normT)) * Math.PI);
    const spatial = u < 0.73 ? (u - 0.68) / 0.05 : 1;
    act = Math.max(act, tEnv * spatial * 0.90);
  }

  return Math.max(0, Math.min(1, act));
}

/**
 * Allocates the single persistent volumetric HVMB BufferGeometry once.
 */
export function createPersistentHvmbGeometry(): THREE.BufferGeometry {
  const vertexCount = (BAND_SEGMENTS + 1) * RING_VERTS;
  const positions = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const indices: number[] = [];

  for (let i = 0; i <= BAND_SEGMENTS; i++) {
    const u = i / BAND_SEGMENTS;
    for (let j = 0; j < RING_VERTS; j++) {
      const uvIdx = (i * RING_VERTS + j) * 2;
      uvs[uvIdx] = u;
      uvs[uvIdx + 1] = PROFILE_V[j];
    }
    if (i < BAND_SEGMENTS) {
      const rowA = i * RING_VERTS;
      const rowB = (i + 1) * RING_VERTS;
      for (let j = 0; j < RING_VERTS - 1; j++) {
        const a = rowA + j;
        const b = rowA + j + 1;
        const c = rowB + j;
        const d = rowB + j + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Updates the persistent volumetric HVMB geometry in-place using a parallel-transport frame
 * (zero twist-flip at apex, zero heap allocations per frame).
 */
export function updateHvmbGeometryInPlace(
  geo: THREE.BufferGeometry,
  explode: number,
  netTwistRad: number,
  systolicEnv: number,
  cyclePhase: number,
  pb: CyclePhaseBounds,
  focus: SegmentFocus,
  halfWidth = 0.21,
  halfThick = 0.048
) {
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const colAttr = geo.getAttribute('color') as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const colArr = colAttr.array as Float32Array;

  for (let i = 0; i <= BAND_SEGMENTS; i++) {
    const u = i / BAND_SEGMENTS;
    sampleHvmbPoint(Math.max(0, u - 0.004), explode, netTwistRad, systolicEnv, _pPrev);
    sampleHvmbPoint(u, explode, netTwistRad, systolicEnv, _pCurr);
    sampleHvmbPoint(Math.min(1, u + 0.004), explode, netTwistRad, systolicEnv, _pNext);

    _tan.subVectors(_pNext, _pPrev).normalize();

    if (i === 0) {
      _norm.set(0, 1, 0);
      if (Math.abs(_tan.dot(_norm)) > 0.92) _norm.set(1, 0, 0);
      _binorm.crossVectors(_tan, _norm).normalize();
      _norm.crossVectors(_binorm, _tan).normalize();
      _prevTan.copy(_tan);
    } else {
      _rotAxis.crossVectors(_prevTan, _tan);
      const axisLen = _rotAxis.length();
      if (axisLen > 1e-5) {
        const dot = Math.max(-1, Math.min(1, _prevTan.dot(_tan)));
        const angle = Math.acos(dot);
        _rotQuat.setFromAxisAngle(_rotAxis.divideScalar(axisLen), angle);
        _norm.applyQuaternion(_rotQuat).normalize();
      }
      _binorm.crossVectors(_tan, _norm).normalize();
      _norm.crossVectors(_binorm, _tan).normalize();
      _prevTan.copy(_tan);
    }

    // Smooth anatomical ribbon roll around the apical hairpin (unrolls flat on dissection)
    const ribbonRoll = u * Math.PI * 1.92 * (1 - explode * 0.88);
    const cosR = Math.cos(ribbonRoll);
    const sinR = Math.sin(ribbonRoll);

    // Thinner at the RV free wall (u < 0.2) and apical dimple (u ~ 0.72), thicker across LV & septum
    const apicalThin = 1 - 0.24 * Math.exp(-Math.pow((u - 0.72) / 0.06, 2));
    const rvThin = u < 0.22 ? 0.78 + 0.22 * (u / 0.22) : 1.0;
    const endTaper = (0.76 + 0.24 * Math.sin(u * Math.PI)) * apicalThin;
    const wMag = halfWidth * endTaper;
    const tMag = halfThick * rvThin * (0.82 + 0.18 * endTaper);

    _wVec
      .set(0, 0, 0)
      .addScaledVector(_binorm, cosR * wMag)
      .addScaledVector(_norm, sinR * wMag);
    _tVec
      .set(0, 0, 0)
      .addScaledVector(_binorm, -sinR * tMag)
      .addScaledVector(_norm, cosR * tMag);

    // True 4-segment Torrent-Guasp coloring
    if (u < 0.22) {
      _cTmp.copy(C_RB);
    } else if (u < 0.45) {
      _cTmp.copy(C_RB).lerp(C_LB, Math.min(1, (u - 0.22) / 0.06));
      if (u > 0.41) _cTmp.lerp(C_DS, (u - 0.41) / 0.04);
    } else if (u < 0.72) {
      _cTmp.copy(C_DS);
      if (u > 0.68) _cTmp.lerp(C_AS, (u - 0.68) / 0.04);
    } else {
      _cTmp.copy(C_AS);
    }

    // Segment isolation dimming
    const isBasal = u < 0.45;
    const isSeptumZone =
      (u >= 0.44 && u <= 0.56) || (u >= 0.78 && u <= 0.90);
    if (
      (focus === 'BASAL' && !isBasal) ||
      (focus === 'APICAL' && isBasal) ||
      (focus === 'SEPTUM' && !isSeptumZone)
    ) {
      _cTmp.lerp(C_DIM, 0.80);
    }

    // Physiological sequential mechanical contraction illumination (IVC -> DS -> AS -> IVR)
    const mechAct = getMechanicalActivationAtU(u, cyclePhase, pb);
    if (mechAct > 0.02) {
      _cTmp.lerp(C_ACT, mechAct * 0.42);
    }

    const ringBase = i * RING_VERTS;
    for (let j = 0; j < RING_VERTS; j++) {
      const pw = PROFILE_W[j];
      const pt = PROFILE_T[j];
      const vIdx = (ringBase + j) * 3;
      posArr[vIdx] = _pCurr.x + _wVec.x * pw + _tVec.x * pt;
      posArr[vIdx + 1] = _pCurr.y + _wVec.y * pw + _tVec.y * pt;
      posArr[vIdx + 2] = _pCurr.z + _wVec.z * pw + _tVec.z * pt;

      colArr[vIdx] = _cTmp.r;
      colArr[vIdx + 1] = _cTmp.g;
      colArr[vIdx + 2] = _cTmp.b;
    }
  }

  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
}

/**
 * Poveda et al. (2013) Multiresolution DT-MRI Transmural Helical Tractography.
 *
 * Generates continuous 3D fiber streamlines across the full ventricular wall thickness:
 *   - Subepicardial shell (r = 1.00): left-handed -60° helical pitch (amber)
 *   - Mid-wall layer (r = 0.84): circumferential ~0° constrictor ring (crimson-rose)
 *   - Subendocardial shell (r = 0.68): right-handed +60° helical pitch (cyan)
 *   - RV free-wall crescent wrap: oblique superficial tracts merging across the anterior sulcus
 *
 * Stores rest coordinates & wall depth in typed arrays so per-frame systolic twist and
 * wall thickening run in-place with zero heap allocations.
 */
export interface DtMriTractData {
  geometry: THREE.BufferGeometry;
  restPositions: Float32Array;
  wallFactors: Float32Array;
  layerIds: Uint8Array; // 0 = endo (+60°), 1 = mid (0°), 2 = epi (-60°), 3 = RV wrap
  vertexCount: number;
}

export function createDtMriTractographyGeometry(): DtMriTractData {
  const segPositions: number[] = [];
  const segColors: number[] = [];
  const segWallFactors: number[] = [];
  const segLayerIds: number[] = [];

  const lvCx = 0.22;
  const lvCz = 0.02;

  const pushFiber = (
    pts: [number, number, number][],
    col: THREE.Color,
    wallFactor: number,
    layerId: number
  ) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      segPositions.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      segColors.push(col.r, col.g, col.b, col.r, col.g, col.b);
      segWallFactors.push(wallFactor, wallFactor);
      segLayerIds.push(layerId, layerId);
    }
  };

  // Helper: conical prolate LV wall radius at vertical coordinate y in [-1.42, 0.72]
  const lvProfileRadius = (y: number): number => {
    const t = Math.max(0, Math.min(1, (y + 1.44) / 2.22)); // 0 at apex, 1 at base
    return 0.14 + 0.84 * Math.pow(Math.sin(t * Math.PI * 0.64), 0.76);
  };

  // 1. Subendocardial (+60° right-handed helix, 14 tracts)
  const endoStrands = 14;
  const endoSteps = 26;
  for (let s = 0; s < endoStrands; s++) {
    const phi0 = (s / endoStrands) * Math.PI * 2;
    const pts: [number, number, number][] = [];
    for (let k = 0; k <= endoSteps; k++) {
      const f = k / endoSteps; // 0 = base, 1 = apex
      const y = 0.68 - f * 2.08;
      const r = lvProfileRadius(y) * 0.69;
      // +60° right-handed pitch (tan(60°) ≈ 1.73 -> ~0.88 rad sweep per unit height)
      const phi = phi0 + f * Math.PI * 1.15;
      pts.push([lvCx + Math.cos(phi) * r * 0.96, y, lvCz + Math.sin(phi) * r * 0.92]);
    }
    pushFiber(pts, C_ENDO, 0.08, 0);
  }

  // 2. Mid-wall circumferential (~0° equatorial constrictor hoops, 8 rings)
  const midRings = 8;
  const midSteps = 32;
  for (let m = 0; m < midRings; m++) {
    const yBase = -0.82 + (m / (midRings - 1)) * 1.38;
    const pts: [number, number, number][] = [];
    for (let k = 0; k <= midSteps; k++) {
      const f = k / midSteps;
      const phi = f * Math.PI * 2;
      // Slight gentle ~±5° undulation
      const y = yBase + Math.sin(phi) * 0.05;
      const r = lvProfileRadius(y) * 0.85;
      pts.push([lvCx + Math.cos(phi) * r * 0.98, y, lvCz + Math.sin(phi) * r * 0.94]);
    }
    pushFiber(pts, C_MID, 0.50, 1);
  }

  // 3. Subepicardial (-60° left-handed counter-helix, 16 tracts crossing endo at ~120°)
  const epiStrands = 16;
  const epiSteps = 26;
  for (let s = 0; s < epiStrands; s++) {
    const phi0 = (s / epiStrands) * Math.PI * 2;
    const pts: [number, number, number][] = [];
    for (let k = 0; k <= epiSteps; k++) {
      const f = k / epiSteps;
      const y = 0.72 - f * 2.12;
      const r = lvProfileRadius(y) * 1.01;
      // -60° left-handed opposing spiral
      const phi = phi0 - f * Math.PI * 1.18;
      pts.push([lvCx + Math.cos(phi) * r, y, lvCz + Math.sin(phi) * r * 0.95]);
    }
    pushFiber(pts, C_EPI, 0.95, 2);
  }

  // 4. Right Ventricular crescentic free-wall superficial tracts (10 tracts)
  // Sweeping from anterior-right RV outflow across the crescentic RV free wall (-X)
  const rvStrands = 10;
  const rvSteps = 22;
  for (let s = 0; s < rvStrands; s++) {
    const vFrac = s / (rvStrands - 1);
    const yStart = 0.74 - vFrac * 1.18;
    const pts: [number, number, number][] = [];
    for (let k = 0; k <= rvSteps; k++) {
      const f = k / rvSteps;
      // Sweep arc around right-anterior crescent (angle from +55° anterior to +235° posterior-right)
      const ang = 0.95 + f * 2.95;
      const y = yStart - f * 0.36;
      const rvScale = 0.72 + 0.36 * Math.sin((1 - vFrac * 0.65) * Math.PI * 0.7);
      const rx = -0.34 + Math.cos(ang) * 0.88 * rvScale;
      const rz = 0.10 + Math.sin(ang) * 0.82 * rvScale;
      pts.push([rx, y, rz]);
    }
    pushFiber(pts, C_RV_FIBER, 0.92, 3);
  }

  const vertexCount = segPositions.length / 3;
  const restPositions = new Float32Array(segPositions);
  const livePositions = new Float32Array(segPositions);
  const colors = new Float32Array(segColors);
  const wallFactors = new Float32Array(segWallFactors);
  const layerIds = new Uint8Array(segLayerIds);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(livePositions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  return {
    geometry,
    restPositions,
    wallFactors,
    layerIds,
    vertexCount
  };
}

/**
 * Updates all DT-MRI transmural fiber vertices in-place with physiological twist and
 * transmural radial wall thickening (zero allocations per frame).
 */
export function updateDtMriTractsInPlace(
  tracts: DtMriTractData,
  netTwistRad: number,
  systolicEnv: number
) {
  const posAttr = tracts.geometry.getAttribute('position') as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const rest = tracts.restPositions;
  const wf = tracts.wallFactors;
  const n = tracts.vertexCount;

  for (let i = 0; i < n; i++) {
    const idx = i * 3;
    applyVentricularMechanics(
      rest[idx],
      rest[idx + 1],
      rest[idx + 2],
      netTwistRad,
      systolicEnv,
      wf[i],
      _pCurr
    );
    posArr[idx] = _pCurr.x;
    posArr[idx + 1] = _pCurr.y;
    posArr[idx + 2] = _pCurr.z;
  }

  posAttr.needsUpdate = true;
}

/**
 * Creates the composite anatomical sub-structures (composite 3-12 part Three.js model):
 *   1. Sculpted prolate-conical LV endocardial cavity (LatheGeometry)
 *   2. Crescentic RV cavity wrapping the anterior-right free wall
 *   3. Aortic Root & Ascending Arch trunk (TubeGeometry — AS termination)
 *   4. Pulmonary Artery trunk (TubeGeometry — RB origin)
 *   5. Interventricular Septum translucent crossover plane
 *   6. Bifurcating His–Purkinje electrical conduction network (AV node -> His -> LBB/RBB -> Purkinje)
 */
export interface BiventricularStructures {
  anatomyGroup: THREE.Group;
  lvMesh: THREE.Mesh;
  lvMat: THREE.MeshPhysicalMaterial;
  rvMesh: THREE.Mesh;
  rvMat: THREE.MeshPhysicalMaterial;
  vesselsGroup: THREE.Group;
  septumMesh: THREE.Mesh;
  septumMat: THREE.MeshBasicMaterial;
  purkinjeLines: THREE.LineSegments;
  purkinjeMat: THREE.LineBasicMaterial;
  purkinjeOrder: Float32Array; // normalized activation arrival time [0..1] per vertex
}

export function createBiventricularStructures(isSoftwareGl: boolean): BiventricularStructures {
  const anatomyGroup = new THREE.Group();

  // 1. Anatomically sculpted conical Left Ventricle cavity via LatheGeometry
  const lvPts: THREE.Vector2[] = [];
  const lvSteps = 22;
  for (let i = 0; i <= lvSteps; i++) {
    const t = i / lvSteps; // 0 = apex, 1 = mitral/aortic base
    const y = -1.24 + t * 1.94;
    const r =
      t < 0.05
        ? t * 2.2
        : 0.08 + 0.50 * Math.pow(Math.sin(t * Math.PI * 0.74), 0.72);
    lvPts.push(new THREE.Vector2(Math.max(0.001, r), y));
  }
  const lvGeo = new THREE.LatheGeometry(lvPts, 32);
  lvGeo.scale(0.95, 1.0, 0.90);
  const lvMat = new THREE.MeshPhysicalMaterial({
    color: 0x0ea5e9,
    roughness: 0.22,
    metalness: 0.05,
    transmission: isSoftwareGl ? 0 : 0.48,
    ior: 1.38,
    thickness: 0.7,
    transparent: true,
    opacity: isSoftwareGl ? 0.18 : 0.28,
    depthWrite: false,
    emissive: new THREE.Color(0x0369a1),
    emissiveIntensity: 0.18
  });
  const lvMesh = new THREE.Mesh(lvGeo, lvMat);
  lvMesh.position.set(0.22, 0.0, 0.02);
  lvMesh.renderOrder = 2;
  anatomyGroup.add(lvMesh);

  // 2. Crescentic Right Ventricular cavity wrapping anterior-right wall (-X, +Z)
  // Built as a parametric curved crescent shell around the LV septum
  const rvGeo = new THREE.SphereGeometry(0.68, 26, 20, Math.PI * 0.55, Math.PI * 0.95, 0.22, Math.PI * 0.76);
  const rvPos = rvGeo.attributes.position;
  for (let i = 0; i < rvPos.count; i++) {
    const x = rvPos.getX(i);
    const y = rvPos.getY(i);
    const z = rvPos.getZ(i);
    // Flatten radially into a crescent wrapping the right-anterior surface of the septum
    rvPos.setXYZ(i, x * 1.08 - 0.34, y * 1.32 - 0.10, z * 0.94 + 0.16);
  }
  rvGeo.computeVertexNormals();
  const rvMat = new THREE.MeshPhysicalMaterial({
    color: 0x6366f1,
    roughness: 0.38,
    metalness: 0.04,
    transparent: true,
    opacity: 0.20,
    side: THREE.DoubleSide,
    depthWrite: false,
    emissive: new THREE.Color(0x312e81),
    emissiveIntensity: 0.18
  });
  const rvMesh = new THREE.Mesh(rvGeo, rvMat);
  rvMesh.renderOrder = 2;
  anatomyGroup.add(rvMesh);

  // 3. Great Vessel Fibrous Roots (Aorta + Pulmonary Trunk) — distinct PBR roughness/hue
  const vesselsGroup = new THREE.Group();

  const aortaCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.14, 0.72, 0.08),
    new THREE.Vector3(0.10, 1.08, 0.06),
    new THREE.Vector3(-0.02, 1.42, -0.02),
    new THREE.Vector3(0.14, 1.66, -0.22)
  ]);
  const aortaGeo = new THREE.TubeGeometry(aortaCurve, 24, 0.21, 18, false);
  const aortaMat = new THREE.MeshPhysicalMaterial({
    color: 0xd97706,
    roughness: 0.42,
    metalness: 0.12,
    clearcoat: 0.45,
    transparent: true,
    opacity: 0.76
  });
  const aortaMesh = new THREE.Mesh(aortaGeo, aortaMat);
  vesselsGroup.add(aortaMesh);

  // Aortic fibrous annulus ring
  const aortaRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.23, 0.032, 10, 28),
    new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.55, metalness: 0.15 })
  );
  aortaRing.position.set(0.14, 0.84, 0.08);
  aortaRing.rotation.x = Math.PI / 2;
  vesselsGroup.add(aortaRing);

  // Pulmonary artery trunk (anterior to aorta, emerging from RV outflow tract)
  const pulmCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.34, 0.66, 0.56),
    new THREE.Vector3(-0.22, 1.02, 0.52),
    new THREE.Vector3(0.06, 1.32, 0.36),
    new THREE.Vector3(0.32, 1.44, 0.18)
  ]);
  const pulmGeo = new THREE.TubeGeometry(pulmCurve, 22, 0.19, 16, false);
  const pulmMat = new THREE.MeshPhysicalMaterial({
    color: 0xe11d48,
    roughness: 0.48,
    metalness: 0.08,
    clearcoat: 0.35,
    transparent: true,
    opacity: 0.72
  });
  const pulmMesh = new THREE.Mesh(pulmGeo, pulmMat);
  vesselsGroup.add(pulmMesh);

  const pulmRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.21, 0.03, 10, 28),
    new THREE.MeshStandardMaterial({ color: 0xfb7185, roughness: 0.55, metalness: 0.12 })
  );
  pulmRing.position.set(-0.28, 0.82, 0.55);
  pulmRing.rotation.set(Math.PI / 2 + 0.18, 0, -0.25);
  vesselsGroup.add(pulmRing);

  anatomyGroup.add(vesselsGroup);

  // 4. Interventricular Septum translucent divider (where DS +60° and AS -60° cross at 120°)
  const septumGeo = new THREE.PlaneGeometry(0.92, 1.75, 1, 1);
  const septumMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.07,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const septumMesh = new THREE.Mesh(septumGeo, septumMat);
  septumMesh.position.set(-0.14, -0.20, 0.16);
  septumMesh.rotation.y = Math.PI * 0.38;
  septumMesh.renderOrder = 1;
  anatomyGroup.add(septumMesh);

  // 5. Bifurcating His–Purkinje Electrophysiological Network
  // Activates rapidly during the real QRS duration: AV node -> Bundle of His -> LBB/RBB -> Apex -> Walls
  const pPos: number[] = [];
  const pCol: number[] = [];
  const pOrder: number[] = [];

  const addBranch = (pts: [number, number, number][], tStart: number, tEnd: number) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const ta = tStart + (i / (pts.length - 1)) * (tEnd - tStart);
      const tb = tStart + ((i + 1) / (pts.length - 1)) * (tEnd - tStart);
      pPos.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      pCol.push(0.25, 0.65, 0.85, 0.25, 0.65, 0.85);
      pOrder.push(ta, tb);
    }
  };

  // AV node -> Bundle of His (basal septum)
  addBranch(
    [
      [-0.08, 0.62, -0.02],
      [-0.10, 0.36, 0.04],
      [-0.12, 0.14, 0.08]
    ],
    0.0,
    0.22
  );

  // Left Bundle Branch -> Anterior & Posterior Fascicles -> LV subendocardial Purkinje up-sweep
  addBranch(
    [
      [-0.12, 0.14, 0.08],
      [-0.08, -0.28, 0.14],
      [0.04, -0.78, 0.18],
      [0.20, -1.24, 0.06],
      [0.54, -0.94, 0.26],
      [0.68, -0.34, 0.34],
      [0.62, 0.22, 0.24]
    ],
    0.22,
    0.92
  );
  addBranch(
    [
      [-0.12, 0.14, 0.08],
      [-0.04, -0.34, -0.14],
      [0.14, -0.84, -0.26],
      [0.22, -1.22, -0.04],
      [0.58, -0.84, -0.24],
      [0.68, -0.20, -0.28],
      [0.54, 0.32, -0.24]
    ],
    0.22,
    0.95
  );
  // Lateral LV Purkinje arborization
  addBranch(
    [
      [0.20, -1.24, 0.06],
      [0.56, -0.96, 0.02],
      [0.74, -0.44, 0.04],
      [0.72, 0.14, 0.04]
    ],
    0.52,
    0.98
  );

  // Right Bundle Branch -> Moderator band -> RV free-wall Purkinje sweep
  addBranch(
    [
      [-0.12, 0.14, 0.08],
      [-0.24, -0.24, 0.26],
      [-0.44, -0.68, 0.42],
      [-0.78, -0.58, 0.48],
      [-0.94, -0.12, 0.36],
      [-0.86, 0.36, 0.22]
    ],
    0.24,
    0.96
  );

  const purkinjeGeo = new THREE.BufferGeometry();
  purkinjeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pPos), 3));
  purkinjeGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pCol), 3).setUsage(THREE.DynamicDrawUsage));
  const purkinjeMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const purkinjeLines = new THREE.LineSegments(purkinjeGeo, purkinjeMat);
  purkinjeLines.renderOrder = 3;
  anatomyGroup.add(purkinjeLines);

  return {
    anatomyGroup,
    lvMesh,
    lvMat,
    rvMesh,
    rvMat,
    vesselsGroup,
    septumMesh,
    septumMat,
    purkinjeLines,
    purkinjeMat,
    purkinjeOrder: new Float32Array(pOrder)
  };
}

/**
 * Updates the His–Purkinje electrical conduction wavefront colors in-place during the real QRS window.
 */
export function updatePurkinjeConductionInPlace(
  purkinjeLines: THREE.LineSegments,
  purkinjeOrder: Float32Array,
  cyclePhase: number,
  qrsEnd: number
) {
  const colAttr = purkinjeLines.geometry.getAttribute('color') as THREE.BufferAttribute;
  const colArr = colAttr.array as Float32Array;
  const n = purkinjeOrder.length;

  // Electrical activation front advances rapidly from 0 -> 1.15 during QRS
  const activeQrs = cyclePhase <= qrsEnd * 1.45;
  const front = cyclePhase / Math.max(0.05, qrsEnd);

  for (let i = 0; i < n; i++) {
    const tNode = purkinjeOrder[i];
    let spark = 0;
    if (activeQrs) {
      const dist = front - tNode;
      if (dist >= -0.08 && dist <= 0.42) {
        spark = dist < 0
          ? Math.exp(-Math.pow(dist / 0.05, 2))
          : Math.exp(-Math.pow(dist / 0.20, 2));
      }
    }
    const idx = i * 3;
    // Resting dim slate-cyan -> incandescent golden-white electrical spark
    colArr[idx] = 0.16 + spark * 0.84;
    colArr[idx + 1] = 0.42 + spark * 0.56;
    colArr[idx + 2] = 0.58 + spark * 0.34;
  }
  colAttr.needsUpdate = true;
}

/**
 * Generates procedural striated myocardial fiber albedo & bump textures (zero 404 dependencies).
 */
export function createMyocardialFiberTextures(maxAnisotropy: number): {
  albedoMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 256;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const actx = albedoCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bctx = bumpCanvas.getContext('2d');

  if (actx && bctx) {
    actx.fillStyle = '#e2e8f0';
    actx.fillRect(0, 0, w, h);

    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, w, h);

    // Longitudinal helical fascicle striations
    for (let y = 0; y < h; y += 2) {
      const wave =
        Math.sin((y / h) * Math.PI * 28) * 0.52 +
        Math.sin((y / h) * Math.PI * 66 + 1.3) * 0.32 +
        Math.cos((y / h) * Math.PI * 14) * 0.16;
      const lumA = Math.round(212 + wave * 34);
      actx.fillStyle = `rgb(${lumA},${lumA},${Math.min(255, lumA + 4)})`;
      actx.fillRect(0, y, w, 2);

      const lumB = Math.round(128 + wave * 64);
      bctx.fillStyle = `rgb(${lumB},${lumB},${lumB})`;
      bctx.fillRect(0, y, w, 2);
    }

    // Subtle sarcomere micro-banding perpendicular to fiber bundles
    actx.fillStyle = 'rgba(255,255,255,0.06)';
    bctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (let x = 0; x < w; x += 12) {
      actx.fillRect(x, 0, 2, h);
      bctx.fillRect(x, 0, 2, h);
    }
  }

  const albedoMap = new THREE.CanvasTexture(albedoCanvas);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.wrapT = THREE.RepeatWrapping;
  albedoMap.repeat.set(10, 1);
  albedoMap.anisotropy = Math.min(8, maxAnisotropy);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(10, 1);
  bumpMap.anisotropy = Math.min(8, maxAnisotropy);

  return { albedoMap, bumpMap };
}

/**
 * Generates a soft radial ground contact shadow texture (procedural CanvasTexture).
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.04,
      size / 2,
      size / 2,
      size * 0.48
    );
    grad.addColorStop(0, 'rgba(6, 182, 212, 0.22)');
    grad.addColorStop(0.42, 'rgba(15, 23, 42, 0.36)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
