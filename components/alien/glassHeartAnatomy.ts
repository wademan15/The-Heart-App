/**
 * Full-3D Optical Glassmorphic Anatomical Helical Heart Engine
 * Grounded in Gerald D. Buckberg (2002) "Basic science review: The helix and the heart",
 * Journal of Thoracic and Cardiovascular Surgery 124(5):863-883 (S0022522302001691),
 * Francisco Torrent-Guasp's Helical Ventricular Myocardial Band (HVMB),
 * and Poveda et al. (2013) DT-MRI transmural helical tractography.
 *
 * All dynamic meshes deform in-place using reusable module-scope scratch vectors
 * for zero per-frame garbage collection at locked 60+ fps.
 */

import * as THREE from 'three';
import {
  applyVentricularMechanics,
  getMechanicalActivationAtU,
  sampleHvmbPoint,
  type CyclePhaseBounds
} from '../modules/hvmb/hvmbAnatomy';

// Module-scope zero-GC scratch vectors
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
const _vTmp = new THREE.Vector3();

// Glassmorphic cosmic-optical Buckberg HVMB color palette:
// Basal Loop (horizontal buttress wrap): deep luminous sapphire -> icy aquamarine
// Descending Segment (+60 deg inner helix): electric bioluminescent cyan
// Apical Vortex (figure-8 turnaround): incandescent diamond-pearl
// Ascending Segment (-60 deg outer counter-helix -> Aorta): warm champagne-gold
const C_GLASS_RB = new THREE.Color(0x38bdf8);   // Right Basal sapphire-sky
const C_GLASS_LB = new THREE.Color(0x67e8f9);   // Left Basal luminous cyan-aqua
const C_GLASS_DS = new THREE.Color(0x2dd4bf);   // Descending +60 deg aquamarine
const C_GLASS_VORTEX = new THREE.Color(0xf0f9ff); // Apical Vortex crystal white
const C_GLASS_AS = new THREE.Color(0xfbbf24);   // Ascending -60 deg liquid gold
const C_GLASS_ACT = new THREE.Color(0xfffbeb);  // Active peristaltic contraction crest

/**
 * Generates a bespoke high-contrast HDR dark-studio lightbox environment via PMREMGenerator.
 * Crisp white, electric-cyan, and warm champagne-gold softbox light strips against pitch black
 * give refractive MeshPhysicalMaterial glass genuine museum-grade Fresnel highlights and caustics.
 */
export function createGlassStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x010308);

  const addPanel = (
    w: number,
    h: number,
    colorHex: number,
    intensity: number,
    pos: [number, number, number],
    lookAt: [number, number, number] = [0, 0, 0]
  ) => {
    const col = new THREE.Color(colorHex).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(mesh);
  };

  // Overhead curved studio crown softbox (razor-crisp top glass sheen across aortic arch & dome)
  addPanel(9.5, 2.2, 0xe8f6ff, 5.2, [0, 7.5, 2.5]);
  // Left electric aquamarine-cyan rim panel (sculptural Fresnel glass edge on anatomical right)
  addPanel(3.4, 9.0, 0x38e8ff, 4.6, [-7.2, 1.0, 1.8]);
  // Right warm champagne-gold rim panel (golden caustic edge on anatomical left / LV wall)
  addPanel(3.2, 8.8, 0xffd17a, 4.1, [7.2, 0.8, 2.2]);
  // Front-upper subtle pearl key highlight
  addPanel(3.6, 1.8, 0xffffff, 3.4, [1.8, 3.2, 7.8]);
  // Back sapphire rim glow (transmits luminous cool depth through the glass heart!)
  addPanel(6.5, 6.5, 0x0ea5e9, 2.8, [0, -0.5, -7.5]);
  // Soft deep ocean bounce below
  addPanel(8.0, 4.0, 0x164e63, 1.5, [0, -7.0, 1.0]);

  const envRT = pmrem.fromScene(envScene, 0.035);

  // Dispose temporary studio scene meshes
  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
      else obj.material.dispose();
    }
  });
  pmrem.dispose();

  return envRT;
}

/**
 * Generates a subtle procedural normal/roughness micro-striation texture
 * so the glass HVMB band catches light along true helical myocardial fiber lines.
 */
export function createGlassFiberNormalTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y++) {
      const f = y / h;
      const g =
        Math.sin(f * Math.PI * 24) * 0.45 +
        Math.sin(f * Math.PI * 52 + 0.9) * 0.30 +
        Math.cos(f * Math.PI * 10) * 0.25;
      const v = Math.round(128 + g * 58);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, w, 1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 1);
  return tex;
}

/**
 * Custom thin-film Fresnel Glass Edge Rim ShaderMaterial.
 * Adds luminous blown-glass silhouette edges & internal iridescence without obscuring the interior HVMB band.
 */
export function createGlassRimOverlayMaterial(
  baseColorHex = 0x7dd3fc,
  goldColorHex = 0xfde68a,
  intensity = 0.72
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColorCool: { value: new THREE.Color(baseColorHex) },
      uColorWarm: { value: new THREE.Color(goldColorHex) },
      uIntensity: { value: intensity },
      uPulse: { value: 0.0 },
      uOpacity: { value: 1.0 }
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColorCool;
      uniform vec3 uColorWarm;
      uniform float uIntensity;
      uniform float uPulse;
      uniform float uOpacity;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewPos);
        float ndotv = abs(dot(N, V));
        // Sharp physical glass Schlick-like Fresnel edge
        float fresnel = pow(1.0 - clamp(ndotv, 0.0, 1.0), 2.8);
        float fineEdge = pow(1.0 - clamp(ndotv, 0.0, 1.0), 6.2);
        // Subtle warm-to-cool spectral dispersion across curvature
        float warmMix = clamp(0.35 + vLocalPos.x * 0.28 + vLocalPos.y * 0.16, 0.0, 1.0);
        vec3 col = mix(uColorCool, uColorWarm, warmMix * 0.42);
        col = mix(col, vec3(0.96, 0.99, 1.0), fineEdge * 0.75);
        float alpha = (fresnel * 0.62 + fineEdge * 0.58) * (uIntensity + uPulse * 0.26) * uOpacity;
        gl_FragColor = vec4(col * (1.0 + uPulse * 0.35), clamp(alpha, 0.0, 0.95));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide
  });
}

// ============================================================================
// 1. SCULPTED ANATOMICAL BIVENTRICULAR + BIATRIAL BLOWN-GLASS HEART SHELL
// ============================================================================

export interface SculptedHeartShell {
  geometry: THREE.BufferGeometry;
  restPositions: Float32Array;
  wallFactors: Float32Array;
  vertexCount: number;
}

/**
 * Sculpts a continuous, anatomically faithful biventricular glass myocardium shell:
 *  - Conical prolate Left Ventricle tapering cleanly to an asymmetric apex (+X left, -Y)
 *  - Subtle apical vortex dimple at the exact cardiac apex
 *  - Crescentic Right Ventricular bulge wrapping the anterior-right face (-X, +Z)
 *  - Sculpted anterior & posterior interventricular sulci (grooves where LAD/PDA sit)
 *  - Conus arteriosus (RV infundibulum) rising smoothly toward the pulmonary valve root
 *  - Rounded basal ventricular crown tapering cleanly into the fibrous trigone plane
 */
export function createSculptedVentricularShell(): SculptedHeartShell {
  const radialSegs = 80;
  const heightSegs = 56;
  const geo = new THREE.SphereGeometry(1.0, radialSegs, heightSegs);
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const count = posAttr.count;
  const restPositions = new Float32Array(count * 3);
  const wallFactors = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const ux = posAttr.getX(i);
    const uy = posAttr.getY(i); // -1 at apex, +1 at base
    const uz = posAttr.getZ(i);

    const phi = Math.atan2(uz, ux); // 0 = +X (LV lateral), PI = -X (RV free wall), +PI/2 = +Z (anterior)
    const vNorm = (uy + 1) * 0.5; // 0 = apex, 1 = base

    // Conical Gothic-arch ventricular height mapping (Buckberg 2002 elliptical cone, NOT a sphere!)
    const y = -1.52 + Math.pow(vNorm, 0.88) * 2.42; // [-1.52 apex .. +0.90 base]

    // Elliptical cone taper from base to apex
    const coneProfile = Math.pow(Math.sin(Math.min(1, vNorm * 0.94) * Math.PI * 0.72), 0.78);
    let r = 0.07 + 1.12 * coneProfile;

    // Gentle flattening toward the mitral/tricuspid fibrous base crown (y > 0.65)
    if (vNorm > 0.82) {
      const capT = (vNorm - 0.82) / 0.18;
      r *= 1 - capT * capT * 0.22;
    }

    // Anatomical LV + RV biventricular asymmetry:
    // +X is thicker elliptical LV free wall; -X/+Z is crescentic RV free wall wrapping forward
    const rvLobe = Math.exp(-Math.pow(angleDiff(phi, Math.PI * 0.72) / 0.82, 2));
    const rvHeightEnv = Math.sin(Math.max(0, Math.min(1, (vNorm - 0.18) / 0.82)) * Math.PI * 0.88);
    const rvBulge = rvLobe * rvHeightEnv * 0.34;

    // Conus arteriosus (RV outflow tract bulge ascending anterior-right near base)
    const conusAng = Math.exp(-Math.pow(angleDiff(phi, Math.PI * 0.64) / 0.45, 2));
    const conusH = Math.exp(-Math.pow((vNorm - 0.86) / 0.16, 2));
    const conusBulge = conusAng * conusH * 0.26;

    // LV posterolateral muscular dome (+X, slight -Z)
    const lvLobe = Math.exp(-Math.pow(angleDiff(phi, -0.18) / 1.05, 2));
    const lvBulge = lvLobe * Math.sin(vNorm * Math.PI * 0.9) * 0.16;

    // Anterior interventricular sulcus (distinct anatomical groove between RV and LV where LAD runs!)
    const antSulcusAng = Math.PI * 0.36 - (1 - vNorm) * 0.28; // sweeps obliquely toward apex
    const antSulcus =
      Math.exp(-Math.pow(angleDiff(phi, antSulcusAng) / 0.19, 2)) *
      Math.sin(vNorm * Math.PI) *
      0.11;

    // Posterior interventricular sulcus (diaphragmatic face)
    const postSulcusAng = -Math.PI * 0.62;
    const postSulcus =
      Math.exp(-Math.pow(angleDiff(phi, postSulcusAng) / 0.22, 2)) *
      Math.sin(vNorm * Math.PI) *
      0.08;

    // Subtle helical rib fluting echoing the underlying Buckberg subepicardial (-60 deg) band!
    const helicalFlute = Math.sin(phi * 2 + vNorm * Math.PI * 2.2) * 0.022 * Math.sin(vNorm * Math.PI);

    const finalR = Math.max(0.015, r + rvBulge + conusBulge + lvBulge - antSulcus - postSulcus + helicalFlute);

    // Subtle anteroposterior thoracic compression (diaphragmatic surface slightly flatter)
    const zScale = uz < 0 ? 0.86 : 0.96;

    // Apical curve: LV apex curves gently toward +X (anatomical left) and +Z (anterior)
    const apexCurve = Math.pow(1 - vNorm, 2.2);
    const xCenterShift = apexCurve * 0.22 - (1 - apexCurve) * 0.06;
    const zCenterShift = apexCurve * 0.08 + conusBulge * 0.25;

    // Authentic subtle apical vortex dimple at very tip (vNorm < 0.06)
    const apexDimple = vNorm < 0.07 ? (1 - vNorm / 0.07) * 0.065 : 0;

    const px = xCenterShift + Math.cos(phi) * finalR;
    const py = y + apexDimple;
    const pz = zCenterShift + Math.sin(phi) * finalR * zScale;

    posAttr.setXYZ(i, px, py, pz);
    const idx = i * 3;
    restPositions[idx] = px;
    restPositions[idx + 1] = py;
    restPositions[idx + 2] = pz;
    wallFactors[i] = 0.96; // Outer epicardial wall
  }

  geo.computeVertexNormals();

  return {
    geometry: geo,
    restPositions,
    wallFactors,
    vertexCount: count
  };
}

function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Deforms the sculpted glass ventricular shell in-place using real Buckberg / HVMB
 * systolic torsion (apex CCW, base CW), radial narrowing, and base-to-apex descent.
 */
export function updateSculptedVentricularShell(
  shell: SculptedHeartShell,
  netTwistRad: number,
  systolicEnv: number
) {
  const posAttr = shell.geometry.getAttribute('position') as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const rest = shell.restPositions;
  const wf = shell.wallFactors;
  const n = shell.vertexCount;

  for (let i = 0; i < n; i++) {
    const idx = i * 3;
    applyVentricularMechanics(
      rest[idx],
      rest[idx + 1],
      rest[idx + 2],
      netTwistRad,
      systolicEnv,
      wf[i],
      _vTmp
    );
    posArr[idx] = _vTmp.x;
    posArr[idx + 1] = _vTmp.y;
    posArr[idx + 2] = _vTmp.z;
  }

  posAttr.needsUpdate = true;
  shell.geometry.computeVertexNormals();
}

// ============================================================================
// 2. HIGH-RESOLUTION SMOOTH GLASS BUCKBERG / TORRENT-GUASP HVMB RIBBON
// ============================================================================

const GLASS_BAND_SEGS = 220;
const GLASS_RING_VERTS = 16; // Smooth 15-sided rounded oval crystal ribbon cross-section + seam

const GLASS_PROF_W = new Float32Array(GLASS_RING_VERTS);
const GLASS_PROF_T = new Float32Array(GLASS_RING_VERTS);
const GLASS_PROF_V = new Float32Array(GLASS_RING_VERTS);
for (let j = 0; j < GLASS_RING_VERTS; j++) {
  const frac = j / (GLASS_RING_VERTS - 1);
  const a = frac * Math.PI * 2;
  // Smooth superellipse beveled ribbon profile (sleek sculpted glass strap)
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  GLASS_PROF_W[j] = Math.sign(ca) * Math.pow(Math.abs(ca), 0.72);
  GLASS_PROF_T[j] = Math.sign(sa) * Math.pow(Math.abs(sa), 0.85);
  GLASS_PROF_V[j] = frac;
}

export function createHighResGlassHvmbGeometry(): THREE.BufferGeometry {
  const vertexCount = (GLASS_BAND_SEGS + 1) * GLASS_RING_VERTS;
  const positions = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const indices: number[] = [];

  for (let i = 0; i <= GLASS_BAND_SEGS; i++) {
    const u = i / GLASS_BAND_SEGS;
    for (let j = 0; j < GLASS_RING_VERTS; j++) {
      const uvIdx = (i * GLASS_RING_VERTS + j) * 2;
      uvs[uvIdx] = u;
      uvs[uvIdx + 1] = GLASS_PROF_V[j];
    }
    if (i < GLASS_BAND_SEGS) {
      const rowA = i * GLASS_RING_VERTS;
      const rowB = (i + 1) * GLASS_RING_VERTS;
      for (let j = 0; j < GLASS_RING_VERTS - 1; j++) {
        const a = rowA + j;
        const b = rowA + j + 1;
        const c = rowB + j;
        const d = rowB + j + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Updates the high-resolution sculpted glass Torrent-Guasp / Buckberg double-helix band in-place
 * with zero heap allocations. Smoothly supports real-time anatomical unfolding (`explode` 0..1)
 * so the continuous single myocardial ribbon (RB -> LB -> DS -> Vortex -> AS) can be inspected!
 */
export function updateHighResGlassHvmbInPlace(
  geo: THREE.BufferGeometry,
  explode: number,
  netTwistRad: number,
  systolicEnv: number,
  cyclePhase: number,
  pb: CyclePhaseBounds,
  halfWidth = 0.245,
  halfThick = 0.058
) {
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const colAttr = geo.getAttribute('color') as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const colArr = colAttr.array as Float32Array;

  for (let i = 0; i <= GLASS_BAND_SEGS; i++) {
    const u = i / GLASS_BAND_SEGS;
    sampleHvmbPoint(Math.max(0, u - 0.003), explode, netTwistRad, systolicEnv, _pPrev);
    sampleHvmbPoint(u, explode, netTwistRad, systolicEnv, _pCurr);
    sampleHvmbPoint(Math.min(1, u + 0.003), explode, netTwistRad, systolicEnv, _pNext);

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

    const ribbonRoll = u * Math.PI * 1.92 * (1 - explode * 0.88);
    const cosR = Math.cos(ribbonRoll);
    const sinR = Math.sin(ribbonRoll);

    const apicalThin = 1 - 0.22 * Math.exp(-Math.pow((u - 0.72) / 0.06, 2));
    const rvThin = u < 0.22 ? 0.78 + 0.22 * (u / 0.22) : 1.0;
    const endTaper = (0.74 + 0.26 * Math.sin(u * Math.PI)) * apicalThin;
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

    // Smooth optical-crystal color progression across Buckberg's 4 continuous segments
    if (u < 0.22) {
      _cTmp.copy(C_GLASS_RB);
    } else if (u < 0.45) {
      _cTmp.copy(C_GLASS_RB).lerp(C_GLASS_LB, Math.min(1, (u - 0.22) / 0.12));
      if (u > 0.39) _cTmp.lerp(C_GLASS_DS, (u - 0.39) / 0.06);
    } else if (u < 0.70) {
      _cTmp.copy(C_GLASS_DS);
    } else if (u < 0.76) {
      // Incandescent crystal vortex highlight at apex turnaround
      const vMix = Math.sin(((u - 0.70) / 0.06) * Math.PI);
      _cTmp.copy(C_GLASS_DS).lerp(C_GLASS_AS, (u - 0.70) / 0.06).lerp(C_GLASS_VORTEX, vMix * 0.55);
    } else {
      _cTmp.copy(C_GLASS_AS);
    }

    // Sequential Buckberg mechanical contraction luminescence wave
    const mechAct = getMechanicalActivationAtU(u, cyclePhase, pb);
    if (mechAct > 0.015) {
      _cTmp.lerp(C_GLASS_ACT, mechAct * 0.58);
    }

    const ringBase = i * GLASS_RING_VERTS;
    for (let j = 0; j < GLASS_RING_VERTS; j++) {
      const pw = GLASS_PROF_W[j];
      const pt = GLASS_PROF_T[j];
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

// ============================================================================
// 3. COMPLETE BLOWN-GLASS GREAT VESSELS, ATRIA, CORONARIES & AORTIC PULSE STREAM
// ============================================================================

export interface GlassGreatVesselsBundle {
  group: THREE.Group;
  aortaMainCurve: THREE.CatmullRomCurve3;
  branchCurves: THREE.CatmullRomCurve3[];
  aorticFlowMesh: THREE.Mesh;
  aorticFlowMat: THREE.ShaderMaterial;
  coronaryMat: THREE.MeshBasicMaterial;
  valveRingsMat: THREE.MeshBasicMaterial;
  pulseParticles: THREE.Points;
  pulseParticlePhases: Float32Array;
  pulseParticleBranch: Uint8Array;
  glassMaterials: THREE.MeshPhysicalMaterial[];
  rimMaterials: THREE.ShaderMaterial[];
}

/**
 * Helper to create a smooth variable-radius sculpted blown-glass tubular vessel.
 */
function createTaperedTubeGeometry(
  curve: THREE.CatmullRomCurve3,
  tubularSegs: number,
  radialSegs: number,
  radiusFn: (t: number) => number
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const vertCount = (tubularSegs + 1) * (radialSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, pt);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const r = radiusFn(t);

    for (let j = 0; j <= radialSegs; j++) {
      const frac = j / radialSegs;
      const theta = frac * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      v.set(
        pt.x + r * (cosT * N.x + sinT * B.x),
        pt.y + r * (cosT * N.y + sinT * B.y),
        pt.z + r * (cosT * N.z + sinT * B.z)
      );
      const idx = (i * (radialSegs + 1) + j) * 3;
      positions[idx] = v.x;
      positions[idx + 1] = v.y;
      positions[idx + 2] = v.z;

      const uvIdx = (i * (radialSegs + 1) + j) * 2;
      uvs[uvIdx] = t;
      uvs[uvIdx + 1] = frac;
    }

    if (i < tubularSegs) {
      for (let j = 0; j < radialSegs; j++) {
        const a = i * (radialSegs + 1) + j;
        const b = (i + 1) * (radialSegs + 1) + j;
        const c = (i + 1) * (radialSegs + 1) + (j + 1);
        const d = i * (radialSegs + 1) + (j + 1);
        indices.push(a, b, d, b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds anatomically faithful blown-glass Great Vessels + Atria + Epicardial Coronaries
 * + internal golden systolic aortic flow shader + flowing blood-light vortex particles.
 */
export function createGlassGreatVessels(isSoftwareGl: boolean): GlassGreatVesselsBundle {
  const group = new THREE.Group();
  const glassMaterials: THREE.MeshPhysicalMaterial[] = [];
  const rimMaterials: THREE.ShaderMaterial[] = [];

  const makeGlassVesselMat = (tintHex: number, attenHex: number, op = 0.34) => {
    const mat = new THREE.MeshPhysicalMaterial({
      color: tintHex,
      roughness: 0.045,
      metalness: 0.02,
      transmission: isSoftwareGl ? 0 : 0.92,
      ior: 1.50,
      thickness: 0.95,
      attenuationColor: new THREE.Color(attenHex),
      attenuationDistance: 2.6,
      clearcoat: 1.0,
      clearcoatRoughness: 0.025,
      iridescence: 0.88,
      iridescenceIOR: 1.38,
      iridescenceThicknessRange: [150, 500],
      transparent: isSoftwareGl,
      opacity: isSoftwareGl ? op : 1.0,
      depthWrite: !isSoftwareGl,
      side: THREE.FrontSide
    });
    glassMaterials.push(mat);
    return mat;
  };

  const aortaGlassMat = makeGlassVesselMat(0xdbeafe, 0x7dd3fc, 0.32);
  const aortaRimMat = createGlassRimOverlayMaterial(0x7dd3fc, 0xfde68a, 0.78);
  rimMaterials.push(aortaRimMat);

  const pulmGlassMat = makeGlassVesselMat(0xcffafe, 0x22d3ee, 0.30);
  const pulmRimMat = createGlassRimOverlayMaterial(0x38bdf8, 0xa5f3fc, 0.68);
  rimMaterials.push(pulmRimMat);

  const venaGlassMat = makeGlassVesselMat(0xbae6fd, 0x38bdf8, 0.28);
  const venaRimMat = createGlassRimOverlayMaterial(0x60a5fa, 0xbae6fd, 0.56);
  rimMaterials.push(venaRimMat);

  const addGlassVessel = (
    geo: THREE.BufferGeometry,
    glassMat: THREE.MeshPhysicalMaterial,
    rimMat: THREE.ShaderMaterial
  ) => {
    const outer = new THREE.Mesh(geo, glassMat);
    outer.renderOrder = 5;
    group.add(outer);

    const rim = new THREE.Mesh(geo, rimMat);
    rim.scale.setScalar(1.006);
    rim.renderOrder = 6;
    group.add(rim);
  };

  // 1. Aortic Root (with Sinuses of Valsalva bulge!) -> Ascending Aorta -> Aortic Arch -> Descending Aorta
  const aortaMainCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.14, 0.62, 0.06),   // Aortic valve root (AS termination)
    new THREE.Vector3(0.06, 0.98, 0.14),   // Sinuses of Valsalva / ascending root
    new THREE.Vector3(-0.08, 1.44, 0.16),  // Ascending aorta sweeping slightly right-anterior
    new THREE.Vector3(0.04, 1.88, 0.02),   // Crest of aortic arch (anterior-to-posterior sweep)
    new THREE.Vector3(0.40, 1.94, -0.26),  // Mid aortic arch over left pulmonary artery
    new THREE.Vector3(0.62, 1.62, -0.56),  // Isthmus curving posteriorly
    new THREE.Vector3(0.56, 0.94, -0.78),  // Descending thoracic aorta behind left atrium
    new THREE.Vector3(0.42, -0.15, -0.82)  // Lower descending thoracic aorta
  ]);
  const aortaGeo = createTaperedTubeGeometry(aortaMainCurve, 64, 24, (t) => {
    // Bulge at Sinuses of Valsalva (t ~ 0.10), graceful taper into descending arch
    const sinusBulge = 0.055 * Math.exp(-Math.pow((t - 0.11) / 0.08, 2));
    return 0.245 - t * 0.065 + sinusBulge;
  });
  addGlassVessel(aortaGeo, aortaGlassMat, aortaRimMat);

  // 2. Three Superior Aortic Arch Branches (Brachiocephalic, Left Common Carotid, Left Subclavian)
  const branch1Curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.01, 1.80, 0.06),
    new THREE.Vector3(-0.18, 2.22, 0.05),
    new THREE.Vector3(-0.34, 2.54, 0.02)
  ]);
  const branch2Curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.18, 1.92, -0.08),
    new THREE.Vector3(0.18, 2.34, -0.11),
    new THREE.Vector3(0.16, 2.66, -0.14)
  ]);
  const branch3Curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.42, 1.90, -0.28),
    new THREE.Vector3(0.52, 2.30, -0.34),
    new THREE.Vector3(0.62, 2.58, -0.38)
  ]);
  const branchCurves = [branch1Curve, branch2Curve, branch3Curve];
  const branchBaseRadii = [0.095, 0.072, 0.082];
  branchCurves.forEach((curve, idx) => {
    const r0 = branchBaseRadii[idx];
    const bGeo = createTaperedTubeGeometry(curve, 24, 16, (t) => r0 * (1 - t * 0.22));
    addGlassVessel(bGeo, aortaGlassMat, aortaRimMat);
  });

  // 3. Pulmonary Trunk (emerging anteriorly from RV conus arteriosus, wrapping left under aortic arch)
  const pulmMainCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.32, 0.56, 0.62),  // RV infundibulum / pulmonary valve
    new THREE.Vector3(-0.16, 1.00, 0.56),  // Pulmonary trunk rising anterior to aorta
    new THREE.Vector3(0.14, 1.38, 0.34),   // Curving leftward beneath aortic arch
    new THREE.Vector3(0.46, 1.48, 0.04)    // Bifurcation hub
  ]);
  const pulmMainGeo = createTaperedTubeGeometry(pulmMainCurve, 34, 20, (t) => 0.215 - t * 0.03);
  addGlassVessel(pulmMainGeo, pulmGlassMat, pulmRimMat);

  // Left Pulmonary Artery (continuing leftward & posterior)
  const lpaCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.42, 1.46, 0.06),
    new THREE.Vector3(0.84, 1.44, -0.18),
    new THREE.Vector3(1.18, 1.38, -0.34)
  ]);
  addGlassVessel(
    createTaperedTubeGeometry(lpaCurve, 20, 16, (t) => 0.145 * (1 - t * 0.16)),
    pulmGlassMat,
    pulmRimMat
  );

  // Right Pulmonary Artery (tucking cleanly right behind the ascending aorta!)
  const rpaCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.36, 1.44, 0.08),
    new THREE.Vector3(-0.18, 1.38, -0.22),
    new THREE.Vector3(-0.92, 1.30, -0.32)
  ]);
  addGlassVessel(
    createTaperedTubeGeometry(rpaCurve, 24, 16, (t) => 0.145 * (1 - t * 0.16)),
    pulmGlassMat,
    pulmRimMat
  );

  // 4. Superior & Inferior Vena Cava + Sculpted Translucent Right & Left Atria
  const svcCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.74, 0.78, -0.08),
    new THREE.Vector3(-0.76, 1.48, -0.12),
    new THREE.Vector3(-0.72, 2.26, -0.14)
  ]);
  addGlassVessel(
    createTaperedTubeGeometry(svcCurve, 22, 16, (t) => 0.185 - t * 0.015),
    venaGlassMat,
    venaRimMat
  );

  const ivcCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.62, 0.24, -0.46),
    new THREE.Vector3(-0.64, -0.38, -0.58),
    new THREE.Vector3(-0.62, -0.96, -0.62)
  ]);
  addGlassVessel(
    createTaperedTubeGeometry(ivcCurve, 18, 14, (t) => 0.175 - t * 0.01),
    venaGlassMat,
    venaRimMat
  );

  // Sculpted Right Atrium & Auricle (organic glass dome on right superior border)
  const raGeo = new THREE.SphereGeometry(0.50, 28, 22);
  raGeo.scale(0.95, 1.05, 0.88);
  const raGlass = new THREE.Mesh(raGeo, venaGlassMat);
  raGlass.position.set(-0.78, 0.56, -0.02);
  raGlass.renderOrder = 4;
  group.add(raGlass);
  const raRim = new THREE.Mesh(raGeo, venaRimMat);
  raRim.position.copy(raGlass.position);
  raRim.scale.setScalar(1.01);
  raRim.renderOrder = 5;
  group.add(raRim);

  // Sculpted Left Atrium (posterior superior dome beneath pulmonary bifurcation)
  const laGeo = new THREE.SphereGeometry(0.48, 28, 22);
  laGeo.scale(1.12, 0.86, 0.84);
  const laGlass = new THREE.Mesh(laGeo, venaGlassMat);
  laGlass.position.set(0.18, 0.72, -0.52);
  laGlass.renderOrder = 4;
  group.add(laGlass);
  const laRim = new THREE.Mesh(laGeo, venaRimMat);
  laRim.position.copy(laGlass.position);
  laRim.scale.setScalar(1.01);
  laRim.renderOrder = 5;
  group.add(laRim);

  // 5. Glowing Fibrous Valve Annulus Rings (Aortic & Pulmonary roots)
  const valveRingsMat = new THREE.MeshBasicMaterial({
    color: 0xfde68a,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const aorticAnnulus = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.018, 10, 36), valveRingsMat);
  aorticAnnulus.position.set(0.12, 0.76, 0.09);
  aorticAnnulus.rotation.set(Math.PI / 2 - 0.16, 0.14, 0);
  group.add(aorticAnnulus);

  const pulmAnnulus = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.016, 10, 36), valveRingsMat);
  pulmAnnulus.position.set(-0.27, 0.72, 0.60);
  pulmAnnulus.rotation.set(Math.PI / 2 + 0.18, -0.22, -0.18);
  group.add(pulmAnnulus);

  // 6. Luminous Epicardial Coronary Artery Tree (LAD + Diagonal + Circumflex + RCA)
  const coronaryMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.44,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const coronaryCurves: [THREE.Vector3[], number][] = [
    // Left Anterior Descending (LAD) sweeping cleanly down the anterior interventricular sulcus!
    [
      [
        new THREE.Vector3(0.18, 0.82, 0.34),
        new THREE.Vector3(0.24, 0.44, 0.78),
        new THREE.Vector3(0.16, -0.08, 0.94),
        new THREE.Vector3(0.20, -0.68, 0.76),
        new THREE.Vector3(0.26, -1.24, 0.36)
      ],
      0.017
    ],
    // First Diagonal branch off LAD across LV anterolateral wall
    [
      [
        new THREE.Vector3(0.22, 0.24, 0.88),
        new THREE.Vector3(0.62, -0.06, 0.74),
        new THREE.Vector3(0.92, -0.44, 0.42)
      ],
      0.011
    ],
    // Left Circumflex (LCx) wrapping around the left AV sulcus
    [
      [
        new THREE.Vector3(0.22, 0.72, 0.42),
        new THREE.Vector3(0.76, 0.56, 0.52),
        new THREE.Vector3(1.08, 0.34, 0.02),
        new THREE.Vector3(0.92, 0.18, -0.62)
      ],
      0.014
    ],
    // Right Coronary Artery (RCA) wrapping around right AV groove
    [
      [
        new THREE.Vector3(-0.08, 0.82, 0.34),
        new THREE.Vector3(-0.68, 0.52, 0.68),
        new THREE.Vector3(-1.14, 0.14, 0.32),
        new THREE.Vector3(-1.02, -0.26, -0.46)
      ],
      0.014
    ]
  ];
  for (const [pts, rad] of coronaryCurves) {
    const cCurve = new THREE.CatmullRomCurve3(pts);
    const cGeo = createTaperedTubeGeometry(cCurve, 28, 8, (t) => rad * (1 - t * 0.58));
    const cMesh = new THREE.Mesh(cGeo, coronaryMat);
    cMesh.renderOrder = 7;
    group.add(cMesh);
  }

  // 7. Internal Golden Systolic Ejection Pulse Wave inside the Aortic Arch!
  const aorticFlowGeo = createTaperedTubeGeometry(aortaMainCurve, 64, 16, (t) => (0.145 - t * 0.035));
  const aorticFlowMat = new THREE.ShaderMaterial({
    uniforms: {
      uWaveFront: { value: 0.0 },
      uPulse: { value: 0.5 },
      uTime: { value: 0.0 }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uWaveFront;
      uniform float uPulse;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        // Travelling systolic bolus from aortic valve (vUv.x = 0) through arch (0.5) to descending (1.0)
        float d = vUv.x - uWaveFront;
        float crest = exp(-d * d * 36.0);
        float trail = smoothstep(-0.35, 0.0, d) * smoothstep(0.08, -0.02, d) * 0.45;
        float flow = crest + trail;
        // Core luminance higher at center of stream
        float core = pow(abs(dot(normalize(vNormalView), normalize(vViewPos))), 0.8);
        vec3 col = mix(vec3(0.98, 0.72, 0.18), vec3(1.0, 0.98, 0.88), crest * 0.85);
        float alpha = (0.08 + flow * (0.68 + uPulse * 0.25)) * (0.45 + 0.55 * core);
        gl_FragColor = vec4(col * (1.1 + crest * 0.7), clamp(alpha, 0.0, 0.95));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const aorticFlowMesh = new THREE.Mesh(aorticFlowGeo, aorticFlowMat);
  aorticFlowMesh.renderOrder = 3;
  group.add(aorticFlowMesh);

  // 8. Swirling Luminous Golden Blood-Light Micro-Particles surging through Aorta & 3 Arch Branches
  const pCount = 96;
  const pPos = new Float32Array(pCount * 3);
  const pPhases = new Float32Array(pCount);
  const pBranches = new Uint8Array(pCount);
  for (let i = 0; i < pCount; i++) {
    pPhases[i] = i / pCount;
    pBranches[i] = i % 4 === 0 ? 1 : i % 4 === 1 ? 2 : i % 4 === 2 ? 3 : 0; // 0 = main arch, 1..3 = branches
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const pMat = new THREE.PointsMaterial({
    color: 0xfef08a,
    size: 0.055,
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true
  });
  const pulseParticles = new THREE.Points(pGeo, pMat);
  pulseParticles.renderOrder = 4;
  group.add(pulseParticles);

  return {
    group,
    aortaMainCurve,
    branchCurves,
    aorticFlowMesh,
    aorticFlowMat,
    coronaryMat,
    valveRingsMat,
    pulseParticles,
    pulseParticlePhases: pPhases,
    pulseParticleBranch: pBranches,
    glassMaterials,
    rimMaterials
  };
}

/**
 * Advances the golden systolic pulse bolus and streaming light particles along the Aortic Arch
 * and its 3 superior arterial trunks in-place (zero allocations).
 */
export function updateGlassAorticFlow(
  bundle: GlassGreatVesselsBundle,
  beatPhase: number,
  beatPulse: number,
  nowSec: number
) {
  // Systolic ejection bolus launches at beatPhase ~ 0.08 and sweeps through arch by 0.65
  const waveFront = ((beatPhase - 0.06 + 1) % 1) * 1.45 - 0.12;
  bundle.aorticFlowMat.uniforms.uWaveFront.value = waveFront;
  bundle.aorticFlowMat.uniforms.uPulse.value = beatPulse;
  bundle.aorticFlowMat.uniforms.uTime.value = nowSec;

  bundle.coronaryMat.opacity = 0.28 + beatPulse * 0.42;
  bundle.valveRingsMat.opacity = 0.50 + beatPulse * 0.48;

  const posAttr = bundle.pulseParticles.geometry.getAttribute('position') as THREE.BufferAttribute;
  const arr = posAttr.array as Float32Array;
  const n = bundle.pulseParticlePhases.length;

  for (let i = 0; i < n; i++) {
    const speed = 0.34 + (i % 7) * 0.025 + beatPulse * 0.14;
    const t = (bundle.pulseParticlePhases[i] + nowSec * speed) % 1;
    const branchId = bundle.pulseParticleBranch[i];
    if (branchId === 0 || t < 0.46) {
      bundle.aortaMainCurve.getPointAt(Math.min(0.99, t), _vTmp);
    } else {
      const bt = (t - 0.46) / 0.54;
      bundle.branchCurves[branchId - 1].getPointAt(Math.min(0.99, bt), _vTmp);
    }
    const swirl = nowSec * 4.5 + i * 1.7;
    const rJit = 0.032 + (i % 5) * 0.011;
    const idx = i * 3;
    arr[idx] = _vTmp.x + Math.cos(swirl) * rJit;
    arr[idx + 1] = _vTmp.y + Math.sin(swirl * 0.8) * rJit;
    arr[idx + 2] = _vTmp.z + Math.sin(swirl) * rJit;
  }
  posAttr.needsUpdate = true;
}

// ============================================================================
// 4. REAL 3D VOLUMETRIC DOUBLE-TORUS FIELD (FOR LOOK III-A) & ACOUSTIC SHELLS (FOR III-E)
// ============================================================================

export interface TorusFieldBundle {
  group: THREE.Group;
  lines: THREE.LineSegments;
  equatorialRing: THREE.Mesh;
  equatorialHalo: THREE.Mesh;
  polarLeft: THREE.Sprite;
  polarRight: THREE.Sprite;
}

function createSoftGlowSpriteTexture(coreRgba: string, midRgba: string): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
    g.addColorStop(0, coreRgba);
    g.addColorStop(0.28, midRgba);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a genuine 3D optical-fiber double-torus plasma field wrapping around the 3D glass heart.
 * Because it lives in the same Three.js scene, the glass heart optically refracts the glowing torus behind it!
 */
export function create3DDoubleTorusField(): TorusFieldBundle {
  const group = new THREE.Group();
  const nStrands = 128;
  const steps = 48;
  const R = 2.45;
  const rTube = 1.48;

  const positions: number[] = [];
  const colors: number[] = [];

  const cAqua = new THREE.Color(0x4ce0d4);
  const cPearl = new THREE.Color(0xe8f8ff);
  const cGold = new THREE.Color(0xfee094);

  for (let s = 0; s < nStrands; s++) {
    const phi0 = (s / nStrands) * Math.PI * 2;
    const rVar = rTube * (0.78 + ((s * 37) % 100) / 280);
    const col = s % 4 === 0 || s % 7 === 0 ? cGold : s % 3 === 1 ? cPearl : cAqua;

    for (let k = 0; k < steps; k++) {
      const u0 = (k / steps) * Math.PI * 2;
      const u1 = ((k + 1) / steps) * Math.PI * 2;
      const v0 = phi0 + u0 * 1.5;
      const v1 = phi0 + u1 * 1.5;

      const rad0 = R + rVar * Math.cos(u0);
      const rad1 = R + rVar * Math.cos(u1);

      positions.push(
        rad0 * Math.cos(v0),
        rVar * Math.sin(u0) * 0.88,
        rad0 * Math.sin(v0),
        rad1 * Math.cos(v1),
        rVar * Math.sin(u1) * 0.88,
        rad1 * Math.sin(v1)
      );
      colors.push(col.r, col.g, col.b, col.r, col.g, col.b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
  const mat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const lines = new THREE.LineSegments(geo, mat);
  group.add(lines);

  // Electric-sapphire equatorial breath horizon ring encircling the torus
  const eqGeo = new THREE.TorusGeometry(4.25, 0.022, 12, 128);
  const eqMat = new THREE.MeshBasicMaterial({
    color: 0x60a5fa,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const equatorialRing = new THREE.Mesh(eqGeo, eqMat);
  equatorialRing.rotation.x = Math.PI / 2;
  group.add(equatorialRing);

  const haloGeo = new THREE.TorusGeometry(4.25, 0.085, 12, 128);
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0x3b82f6,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const equatorialHalo = new THREE.Mesh(haloGeo, haloMat);
  equatorialHalo.rotation.x = Math.PI / 2;
  group.add(equatorialHalo);

  // Twin soft luminous vortex foci on left & right torus axis
  const flareTex = createSoftGlowSpriteTexture('rgba(255,255,255,0.95)', 'rgba(125,232,246,0.45)');
  const sprMat = new THREE.SpriteMaterial({
    map: flareTex,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const polarLeft = new THREE.Sprite(sprMat);
  polarLeft.position.set(-2.35, 0, 0);
  polarLeft.scale.set(1.25, 1.25, 1);
  group.add(polarLeft);

  const polarRight = new THREE.Sprite(sprMat);
  polarRight.position.set(2.35, 0, 0);
  polarRight.scale.set(1.25, 1.25, 1);
  group.add(polarRight);

  return { group, lines, equatorialRing, equatorialHalo, polarLeft, polarRight };
}

export interface AcousticWavefrontsBundle {
  group: THREE.Group;
  arcs: THREE.Mesh[];
}

/**
 * Builds 5 pairs of soft volumetric 3D aquamarine acoustic wavefront arcs radiating left & right
 * around the Glassmorphic Heart-Aorta sculpture (Look III-E).
 */
export function create3DAcousticWavefronts(): AcousticWavefrontsBundle {
  const group = new THREE.Group();
  const arcs: THREE.Mesh[] = [];
  for (let i = 0; i < 5; i++) {
    for (const side of [-1, 1] as const) {
      const geo = new THREE.TorusGeometry(2.2, 0.022, 10, 48, Math.PI * 0.44);
      const mat = new THREE.MeshBasicMaterial({
        color: 0x67e8f9,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.z = side === 1 ? -Math.PI * 0.22 : Math.PI - Math.PI * 0.22;
      mesh.userData = { index: i, side };
      group.add(mesh);
      arcs.push(mesh);
    }
  }
  return { group, arcs };
}
