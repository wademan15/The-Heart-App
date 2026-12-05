/**
 * Pass 3 Concept C Optical Smoked-Crystal + Molten Champagne-Gold Buckberg Heart
 * Matched iteratively against glass_heart_c_smoked_gold_helix_1796420959448.jpg:
 *  - Seamless single-manifold SDF glass body (ZERO colliding spheres or internal cut lines!)
 *  - Analytical Rectangular Studio Softbox Reflections in reflection vector space (ZERO round plastic dots!)
 *  - Precision beveled blown-glass rim collars seated cleanly on all 8 vessel mouths (ZERO chewed voxels!)
 *  - Rich, velvety, translucent honey-champagne-gold Buckberg double-helix (ZERO chalky white blowout,
 *    ZERO cut-off stub ends!) with hypnotic open glowing Apical Vortex curl
 *  - Smoky diffused molten-gold Aortic Arch & 3-branch internal luminescence
 *  - Burnished 24k metallic gold coronary filigree projected cleanly onto the exact SDF glass skin
 */

import * as THREE from 'three';
import {
  CONCEPT_C_AORTA_BRANCHES,
  CONCEPT_C_AORTA_NODES,
  CONCEPT_C_VESSEL_MOUTHS,
  evalConceptCHeartSdf,
  projectPointOntoConceptCSurface,
  type SeamlessHeartMeshData
} from './smokedHeartSdf.ts';

const _pPrev = new THREE.Vector3();
const _pCurr = new THREE.Vector3();
const _pNext = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _prevTan = new THREE.Vector3();
const _norm = new THREE.Vector3();
const _binorm = new THREE.Vector3();
const _rotAxis = new THREE.Vector3();
const _rotQuat = new THREE.Quaternion();

export function createGlassStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x010204);

  const addBlade = (
    w: number,
    h: number,
    hex: number,
    intensity: number,
    pos: [number, number, number]
  ) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(intensity), side: THREE.DoubleSide })
    );
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
  };

  addBlade(1.6, 12.0, 0xf4f8ff, 7.5, [-7.5, 1.0, 3.0]);
  addBlade(1.5, 11.0, 0xe8f2ff, 6.8, [7.5, 0.8, 3.0]);
  addBlade(9.0, 1.2, 0xffffff, 7.0, [0, 8.2, 2.0]);
  addBlade(4.0, 2.5, 0xf59e0b, 1.6, [0.2, -7.2, 2.2]);

  const envRT = pmrem.fromScene(envScene, 0.025);
  envScene.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  });
  pmrem.dispose();
  return envRT;
}

/**
 * Cinema Smoked Obsidian-Crystal Shader using TRUE ANALYTICAL RECTANGULAR STUDIO SOFTBOXES
 * in reflection space (R.x, R.y, R.z) — produces long, sleek, liquid-platinum studio reflection
 * ribbons along every curved glass chamber & arch with ZERO plastic polka-dot highlights and ZERO milky fog!
 */
export function createSmokedObsidianShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPulse: { value: 0.45 },
      uOpacity: { value: 1.0 },
      uNetTwistRad: { value: 0.0 },
      uSystolicEnv: { value: 0.0 }
    },
    vertexShader: /* glsl */ `
      uniform float uNetTwistRad;
      uniform float uSystolicEnv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        float ventMask = clamp((0.95 - position.y) / 0.72, 0.04, 1.0);
        float apexDepth = clamp((0.48 - position.y) / 2.02, 0.0, 1.0);
        float localTwist = uNetTwistRad * (apexDepth - 0.24) * ventMask;
        float cosTw = cos(localTwist);
        float sinTw = sin(localTwist);
        float dx = position.x - 0.08;
        float dz = position.z - 0.02;
        float rx = dx * cosTw - dz * sinTw;
        float rz = dx * sinTw + dz * cosTw;
        float rScale = 1.0 - uSystolicEnv * 0.044 * sin(apexDepth * 2.7646) * ventMask;
        float baseDescent = uSystolicEnv * (1.0 - apexDepth) * 0.068 * ventMask;
        vec3 defPos = vec3(0.08 + rx * rScale, position.y - baseDescent, 0.02 + rz * rScale);
        vec3 defNorm = normalize(vec3(
          normal.x * cosTw - normal.z * sinTw,
          normal.y,
          normal.x * sinTw + normal.z * cosTw
        ));
        vLocalPos = defPos;
        vec4 mvPos = modelViewMatrix * vec4(defPos, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * defNorm);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uPulse;
      uniform float uOpacity;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;

      // Evaluates a crisp curved rectangular studio softbox strip in reflection direction R
      float studioStrip(vec3 R, float cx, float cy, float halfW, float halfH, float soft) {
        float dx = abs(R.x - cx);
        float dy = abs(R.y - cy);
        float bx = 1.0 - smoothstep(halfW - soft, halfW + soft, dx);
        float by = 1.0 - smoothstep(halfH - soft, halfH + soft, dy);
        float frontFacing = smoothstep(-0.35, 0.25, R.z);
        return bx * by * frontFacing;
      }

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);

        // Jet-black obsidian glass Fresnel: ultra-clear center (N.V -> 1), crisp reflective curved rims (N.V -> 0)
        float fresnelMid = pow(1.0 - ndotv, 2.8);
        float fresnelRim = pow(1.0 - ndotv, 5.4);
        float fresnelRazor = pow(1.0 - ndotv, 12.0);

        vec3 R = reflect(-V, N);

        // Tall narrow curved studio softbox strips (exact Venetian dark-glass photography lighting!)
        float leftBlade  = studioStrip(R, -0.68, 0.10, 0.14, 0.78, 0.070);
        float leftCore   = studioStrip(R, -0.68, 0.12, 0.055, 0.68, 0.028);
        float rightBlade = studioStrip(R, 0.70, 0.04, 0.13, 0.74, 0.068);
        float rightCore  = studioStrip(R, 0.70, 0.06, 0.048, 0.64, 0.026);
        float topBlade   = studioStrip(R, 0.02, 0.78, 0.52, 0.11, 0.060);
        float archSheen  = studioStrip(R, -0.20, 0.50, 0.11, 0.32, 0.085) * 0.48;

        float stripBroad = clamp(leftBlade * 0.62 + rightBlade * 0.56 + topBlade * 0.62 + archSheen, 0.0, 1.15);
        float stripHot   = clamp(leftCore * 1.05 + rightCore * 0.92 + topBlade * 0.68, 0.0, 1.25);

        // Deep jet-obsidian smoked crystal palette (rich warm honey caustics along lower flanks + aortic arch!)
        vec3 jetObsidian = vec3(0.006, 0.011, 0.022);
        vec3 coolSteel   = vec3(0.44, 0.58, 0.74);
        vec3 platinum    = vec3(0.95, 0.98, 1.00);
        vec3 warmHoney   = vec3(0.98, 0.68, 0.20);

        float upperDark = smoothstep(0.05, 0.68, vLocalPos.y);
        float lowerZone = smoothstep(0.45, -0.35, vLocalPos.y);
        float aortaZone = smoothstep(0.55, 1.35, vLocalPos.y) * smoothstep(0.65, 0.12, abs(vLocalPos.x - 0.12));

        // Warm golden internal caustic glow illuminating the lower glass rim & aortic arch!
        float goldCaustic = (lowerZone * 0.72 + aortaZone * 0.78) * (fresnelMid * 0.52 + fresnelRim * 0.60) * (0.80 + uPulse * 0.24);

        vec3 col = jetObsidian * (1.0 + upperDark * 0.6);
        col += coolSteel * (fresnelRim * 0.54 + stripBroad * 0.40);
        col += platinum * (fresnelRazor * 1.00 + stripHot * 0.88);
        col += warmHoney * goldCaustic * 0.78;

        float baseA = mix(0.025, 0.26, upperDark);
        float alpha = clamp(baseA + fresnelMid * 0.16 + fresnelRim * 0.60 + stripBroad * 0.30 + stripHot * 0.54, 0.02, 0.96) * uOpacity;

        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide
  });
}

/**
 * Subtle dark smoked interior back-wall (gives genuine dark glass silhouette depth behind the golden helix
 * without ANY milky grey fog!).
 */
export function createSmokedBackWallMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPulse: { value: 0.45 },
      uOpacity: { value: 1.0 },
      uNetTwistRad: { value: 0.0 },
      uSystolicEnv: { value: 0.0 }
    },
    vertexShader: /* glsl */ `
      uniform float uNetTwistRad;
      uniform float uSystolicEnv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        float ventMask = clamp((0.95 - position.y) / 0.72, 0.04, 1.0);
        float apexDepth = clamp((0.48 - position.y) / 2.02, 0.0, 1.0);
        float localTwist = uNetTwistRad * (apexDepth - 0.24) * ventMask;
        float cosTw = cos(localTwist);
        float sinTw = sin(localTwist);
        float dx = position.x - 0.08;
        float dz = position.z - 0.02;
        float rx = dx * cosTw - dz * sinTw;
        float rz = dx * sinTw + dz * cosTw;
        float rScale = 1.0 - uSystolicEnv * 0.044 * sin(apexDepth * 2.7646) * ventMask;
        float baseDescent = uSystolicEnv * (1.0 - apexDepth) * 0.068 * ventMask;
        vec3 defPos = vec3(0.08 + rx * rScale, position.y - baseDescent, 0.02 + rz * rScale);
        vec3 defNorm = normalize(vec3(
          normal.x * cosTw - normal.z * sinTw,
          normal.y,
          normal.x * sinTw + normal.z * cosTw
        ));
        vLocalPos = defPos;
        vec4 mvPos = modelViewMatrix * vec4(defPos, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * defNorm);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uPulse;
      uniform float uOpacity;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float rim = pow(1.0 - ndotv, 3.8);

        vec3 base = vec3(0.008, 0.013, 0.022);
        vec3 steelRim = vec3(0.24, 0.34, 0.48) * rim * 0.72;
        float ventGlow = smoothstep(0.65, -0.55, vLocalPos.y) * smoothstep(0.95, 0.05, length(vLocalPos.xz));
        vec3 warmBounce = vec3(0.38, 0.22, 0.05) * ventGlow * (0.18 + uPulse * 0.12);

        float alpha = (0.16 + rim * 0.48) * uOpacity;
        gl_FragColor = vec4(base + steelRim + warmBounce, clamp(alpha, 0.0, 0.78));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide
  });
}

/**
 * Precision Polished Blown-Glass Rim Collars & Recessed Dark Bores seated cleanly at all 8 SDF vessel mouths
 * (eliminates voxel stair-stepping at vessel openings and produces Concept C's crisp glowing circular crystal lips!).
 */
export function createVesselRimCollars(): { group: THREE.Group; lipMats: THREE.ShaderMaterial[] } {
  const group = new THREE.Group();

  const makeLipMat = (goldTint: number) =>
    new THREE.ShaderMaterial({
      uniforms: {
        uOpacity: { value: 1.0 },
        uGoldTint: { value: goldTint }
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewDir = normalize(-mvPos.xyz);
          vNormalView = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        uniform float uGoldTint;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          vec3 N = normalize(vNormalView);
          vec3 V = normalize(vViewDir);
          float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
          float rim = pow(1.0 - ndotv, 1.8);
          float topGlint = pow(max(N.y, 0.0), 2.2);
          vec3 baseCol = mix(vec3(0.32, 0.42, 0.56), vec3(0.88, 0.62, 0.24), uGoldTint);
          vec3 hiCol   = mix(vec3(0.95, 0.98, 1.00), vec3(1.00, 0.92, 0.72), uGoldTint * 0.65);
          vec3 col = mix(baseCol, hiCol, clamp(rim * 0.72 + topGlint * 0.65, 0.0, 1.0));
          gl_FragColor = vec4(col, (0.46 + rim * 0.38) * uOpacity);
        }
      `,
      transparent: true,
      depthWrite: false
    });

  const coolLipMat = makeLipMat(0.0);
  const goldLipMat = makeLipMat(0.75);

  const boreMat = new THREE.MeshBasicMaterial({
    color: 0x020408,
    transparent: true,
    opacity: 0.94,
    depthWrite: false
  });

  const zAxis = new THREE.Vector3(0, 0, 1);
  const dir = new THREE.Vector3();
  const quat = new THREE.Quaternion();

  for (const m of CONCEPT_C_VESSEL_MOUTHS) {
    dir.set(m.dx, m.dy, m.dz).normalize();
    quat.setFromUnitVectors(zAxis, dir);

    const holder = new THREE.Group();
    holder.position.set(m.ox, m.oy, m.oz);
    holder.quaternion.copy(quat);

    const bore = new THREE.Mesh(new THREE.CircleGeometry(m.outerR * 0.85, 32), boreMat);
    bore.position.z = -0.008;
    bore.renderOrder = 5;
    holder.add(bore);

    const tubeR = Math.max(0.008, m.outerR * 0.068);
    const lip = new THREE.Mesh(
      new THREE.TorusGeometry(m.outerR * 0.92, tubeR, 14, 36),
      m.isAorta ? goldLipMat : coolLipMat
    );
    lip.position.z = -0.002;
    lip.renderOrder = 6;
    holder.add(lip);

    group.add(holder);
  }

  return { group, lipMats: [coolLipMat, goldLipMat] };
}

export function updateSeamlessHeartMechanics(
  meshData: SeamlessHeartMeshData,
  netTwistRad: number,
  systolicEnv: number
) {
  const posAttr = meshData.geometry.getAttribute('position') as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const rest = meshData.restPositions;
  const n = meshData.vertexCount;
  const cx = 0.08;
  const cz = 0.02;

  for (let i = 0; i < n; i++) {
    const idx = i * 3;
    const x = rest[idx];
    const y = rest[idx + 1];
    const z = rest[idx + 2];

    const ventMask = Math.max(0.04, Math.min(1.0, (0.95 - y) / 0.72));
    const apexDepth = Math.max(0, Math.min(1, (0.48 - y) / 2.02));
    const localTwist = netTwistRad * (apexDepth - 0.24) * ventMask;
    const cosTw = Math.cos(localTwist);
    const sinTw = Math.sin(localTwist);

    const dx = x - cx;
    const dz = z - cz;
    const rx = dx * cosTw - dz * sinTw;
    const rz = dx * sinTw + dz * cosTw;

    const narrow = systolicEnv * 0.044 * Math.sin(apexDepth * Math.PI * 0.88) * ventMask;
    const rScale = 1 - narrow;
    const baseDescent = systolicEnv * (1 - apexDepth) * 0.068 * ventMask;

    posArr[idx] = cx + rx * rScale;
    posArr[idx + 1] = y - baseDescent;
    posArr[idx + 2] = cz + rz * rScale;
  }
  posAttr.needsUpdate = true;
}

// ============================================================================
// HERO VELVETY TRANSLUCENT MOLTEN CHAMPAGNE-GOLD BUCKBERG DOUBLE-HELIX
// ============================================================================

/**
 * Iconic, sculptural Concept C molten-gold Buckberg double-helix:
 *  - ZERO awkward extra pretzel loops! Clean sweeping figure-8 geometry:
 *    1. Enters smoothly from upper-left shoulder (curving gently down-left -> across posterior)
 *    2. Emerges upper-right -> bold sweeping luminous ANTERIOR DIAGONAL (upper-right to lower-left!)
 *    3. Curves cleanly under lower-left -> curls into a crisp, FRONT-FACING 1.5-turn glowing
 *       APICAL VORTEX SPIRAL WHORL (vortex cordis!) nestled right inside the pointed glass apex!
 *    4. Sweeps cleanly up the right counter-helix -> climbs gracefully behind into the glowing Aortic Arch!
 */
const CONCEPT_C_HELIX_PTS: readonly [number, number, number][] = [
  [-0.08, 0.36, -0.04],  // 0  Seamless Aortic Root origin
  [-0.36, 0.08, 0.16],   // 1  Upper-left smooth curve (visible curving along left shoulder!)
  [-0.50, -0.18, 0.14],  // 2  Mid-left turn
  [-0.14, -0.34, -0.26], // 3  Posterior deep-bronze diagonal sweep
  [0.44, -0.08, -0.08],  // 4  Upper-right posterior turnaround
  // HERO LUMINOUS ANTERIOR DIAGONAL RIBBON (exact Concept C signature sweep upper-right -> lower-left!)
  [0.50, 0.02, 0.24],    // 5  Upper-right radiant shoulder
  [0.06, -0.26, 0.42],   // 6  Hero front diagonal centerline!
  [-0.44, -0.60, 0.30],  // 7  Lower-left luminous bend
  [-0.34, -0.92, 0.16],  // 8  Bottom-left smooth arc
  // CRISP OPEN FRONT-FACING APICAL VORTEX SPIRAL WHORL (clear dark spiral eye right inside LV apex!)
  [-0.04, -1.04, 0.18],  // 9  Spiral entry upper-left
  [0.34, -1.14, 0.20],   // 10 Spiral outer right rim
  [0.24, -1.36, 0.16],   // 11 Spiral bottom apex tip
  [-0.02, -1.26, 0.22],  // 12 Spiral outer left rim (opens clean dark eye!)
  [0.14, -1.13, 0.26],   // 13 Spiral inner top curve
  [0.24, -1.23, 0.28],   // 14 Spiral tight golden inner curl
  [0.38, -1.00, 0.20],   // 15 Spiral exit lifting smoothly into ascending counter-helix
  // ASCENDING COUNTER-HELIX (lower-right -> upper-center directly into glowing Aortic Arch!)
  [0.52, -0.70, 0.24],   // 16 Lower-right bright counter-sweep
  [0.24, -0.44, -0.18],  // 17 Posterior bronze crossover
  [-0.12, -0.04, -0.10], // 18 Septal ascent
  [-0.08, 0.42, -0.04]   // 19 Direct insertion into glowing Aortic Arch!
];

const HELIX_SEGS = 240;
const HELIX_RING = 20;

export interface MoltenHelixBundle {
  mesh: THREE.Mesh;
  auraMesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  auraGeometry: THREE.BufferGeometry;
  material: THREE.ShaderMaterial;
  auraMaterial: THREE.ShaderMaterial;
}

function sampleConceptCHelix(
  u: number,
  explode: number,
  netTwistRad: number,
  systolicEnv: number,
  target: THREE.Vector3
) {
  const clampedU = Math.max(0, Math.min(1, u));
  const maxIdx = CONCEPT_C_HELIX_PTS.length - 1;
  const scaled = clampedU * maxIdx;
  const i1 = Math.min(maxIdx - 1, Math.floor(scaled));
  const i0 = Math.max(0, i1 - 1);
  const i2 = Math.min(maxIdx, i1 + 1);
  const i3 = Math.min(maxIdx, i1 + 2);
  const t = scaled - i1;
  const t2 = t * t;
  const t3 = t2 * t;

  const p0 = CONCEPT_C_HELIX_PTS[i0];
  const p1 = CONCEPT_C_HELIX_PTS[i1];
  const p2 = CONCEPT_C_HELIX_PTS[i2];
  const p3 = CONCEPT_C_HELIX_PTS[i3];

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

  const cx = 0.08;
  const cz = 0.02;
  const apexDepth = Math.max(0, Math.min(1, (0.48 - fy) / 2.02));
  const localTwist = netTwistRad * (apexDepth - 0.24);
  const cosTw = Math.cos(localTwist);
  const sinTw = Math.sin(localTwist);
  const dx = fx - cx;
  const dz = fz - cz;
  const rx = dx * cosTw - dz * sinTw;
  const rz = dx * sinTw + dz * cosTw;
  const rScale = 1 - systolicEnv * 0.068 * Math.sin(apexDepth * Math.PI * 0.85);
  const baseDescent = systolicEnv * (1 - apexDepth) * 0.07;

  let tx = cx + rx * rScale;
  let ty = fy - baseDescent;
  let tz = cz + rz * rScale;

  if (explode > 0.0001) {
    const ux = (clampedU - 0.5) * 4.6;
    const uy = Math.sin(clampedU * Math.PI * 2.0) * 0.24 - 0.10;
    const uz = Math.cos(clampedU * Math.PI * 3.0) * 0.16;
    tx = tx * (1 - explode) + ux * explode;
    ty = ty * (1 - explode) + uy * explode;
    tz = tz * (1 - explode) + uz * explode;
  }

  target.set(tx, ty, tz);
}

export function getHelixMaxSdfClearance(): number {
  let maxSdf = -Infinity;
  const p = new THREE.Vector3();
  for (let i = 0; i <= 80; i++) {
    sampleConceptCHelix(i / 80, 0, 0, 0, p);
    const d = evalConceptCHeartSdf(p.x, p.y, p.z);
    if (d > maxSdf) maxSdf = d;
  }
  return maxSdf;
}

export function createMoltenBuckbergHelix(): MoltenHelixBundle {
  const vertexCount = (HELIX_SEGS + 1) * HELIX_RING;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const indices: number[] = [];

  for (let i = 0; i <= HELIX_SEGS; i++) {
    const u = i / HELIX_SEGS;
    for (let j = 0; j < HELIX_RING; j++) {
      const uvIdx = (i * HELIX_RING + j) * 2;
      uvs[uvIdx] = u;
      uvs[uvIdx + 1] = j / (HELIX_RING - 1);
    }
    if (i < HELIX_SEGS) {
      const rA = i * HELIX_RING;
      const rB = (i + 1) * HELIX_RING;
      for (let j = 0; j < HELIX_RING - 1; j++) {
        indices.push(rA + j, rB + j, rA + j + 1, rA + j + 1, rB + j, rB + j + 1);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 8);

  const auraGeometry = new THREE.BufferGeometry();
  auraGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3));
  auraGeometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3));
  auraGeometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  auraGeometry.setIndex(indices);
  auraGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 8);

  // Rich Saturated Translucent Liquid-Gold Glass-Conduit Shader (deep honey-gold saturation, NEVER beige clay!)
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uBeatPhase: { value: 0.28 },
      uPulse: { value: 0.45 },
      uTime: { value: 0.0 },
      uExplode: { value: 0.0 }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vUv = uv;
        vLocalPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uBeatPhase;
      uniform float uPulse;
      uniform float uTime;
      uniform float uExplode;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);

        float midBody   = pow(ndotv, 1.45);
        float hotSpine  = pow(ndotv, 4.8);
        float glassEdge = pow(1.0 - ndotv, 2.4);

        // Silky translucent spun-gold longitudinal glass-fiber light ribs (clearly readable — never whiteout!)
        float fibers = 0.72 + 0.28 * sin(vUv.y * 37.7 + vUv.x * 28.0);
        float micro  = 0.85 + 0.15 * sin(vUv.y * 75.4 - vUv.x * 18.0);

        float waveU = fract(uBeatPhase * 1.08);
        float dw = abs(vUv.x - waveU);
        dw = min(dw, 1.0 - dw);
        float peristaltic = exp(-dw * dw * 34.0);

        float vortexBoost = exp(-pow((vUv.x - 0.66) / 0.10, 2.0)) * 0.26;

        float zFront = mix(smoothstep(-0.30, 0.34, vLocalPos.z), 1.0, uExplode);
        float zAtten = 0.28 + 0.72 * zFront;

        vec3 deepBronze    = vec3(0.30, 0.11, 0.01);
        vec3 liquidAmber   = vec3(0.92, 0.50, 0.08);
        vec3 radiantGold   = vec3(0.99, 0.76, 0.24);
        vec3 incandescent  = vec3(1.00, 0.94, 0.70);

        vec3 col = mix(deepBronze, liquidAmber, smoothstep(0.04, 0.52, ndotv) * fibers);
        col = mix(col, radiantGold, midBody * micro);
        col = mix(col, incandescent, clamp(hotSpine * 0.72 + peristaltic * 0.22 + vortexBoost * 0.42, 0.0, 0.86));

        // Crisp glowing amber-gold blown-glass outer wall edge
        col += vec3(1.00, 0.72, 0.24) * glassEdge * 0.46;

        float endMelt = mix(smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x), 1.0, uExplode);
        // Tightly calibrated luminance so rich honey-gold texture & silky ribs stay razor-visible!
        float hdr = (0.68 + hotSpine * 0.42 + peristaltic * 0.22 + uPulse * 0.10 + vortexBoost * 0.22) * zAtten;
        gl_FragColor = vec4(col * hdr, endMelt * 0.92);
      }
    `,
    transparent: true,
    depthWrite: true,
    side: THREE.FrontSide
  });

  const auraMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uPulse: { value: 0.45 },
      uExplode: { value: 0.0 }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vUv = uv;
        vLocalPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uPulse;
      uniform float uExplode;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        float ndotv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
        float soft = pow(ndotv, 3.4);
        float zFront = mix(smoothstep(-0.30, 0.34, vLocalPos.z), 1.0, uExplode);
        float endMelt = mix(smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x), 1.0, uExplode);
        vec3 col = vec3(0.98, 0.62, 0.14);
        float alpha = soft * (0.11 + uPulse * 0.07) * (0.30 + 0.70 * zFront) * endMelt;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 2;
  const auraMesh = new THREE.Mesh(auraGeometry, auraMaterial);
  auraMesh.renderOrder = 3;
  return { mesh, auraMesh, geometry, auraGeometry, material, auraMaterial };
}

export function updateMoltenBuckbergHelix(
  bundle: MoltenHelixBundle,
  explode: number,
  netTwistRad: number,
  systolicEnv: number,
  beatPhase: number,
  beatPulse: number,
  nowSec: number
) {
  const posAttr = bundle.geometry.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = bundle.geometry.getAttribute('normal') as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const normArr = normAttr.array as Float32Array;

  const auraPosAttr = bundle.auraGeometry.getAttribute('position') as THREE.BufferAttribute;
  const auraNormAttr = bundle.auraGeometry.getAttribute('normal') as THREE.BufferAttribute;
  const auraPosArr = auraPosAttr.array as Float32Array;
  const auraNormArr = auraNormAttr.array as Float32Array;

  for (let i = 0; i <= HELIX_SEGS; i++) {
    const u = i / HELIX_SEGS;
    sampleConceptCHelix(Math.max(0, u - 0.004), explode, netTwistRad, systolicEnv, _pPrev);
    sampleConceptCHelix(u, explode, netTwistRad, systolicEnv, _pCurr);
    sampleConceptCHelix(Math.min(1, u + 0.004), explode, netTwistRad, systolicEnv, _pNext);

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
        _rotQuat.setFromAxisAngle(_rotAxis.divideScalar(axisLen), Math.acos(dot));
        _norm.applyQuaternion(_rotQuat).normalize();
      }
      _binorm.crossVectors(_tan, _norm).normalize();
      _norm.crossVectors(_binorm, _tan).normalize();
      _prevTan.copy(_tan);
    }

    const vortexPinch = 1 - 0.44 * Math.exp(-Math.pow((u - 0.66) / 0.08, 2));
    const endTaper = 0.80 + 0.20 * Math.sin(u * Math.PI);
    const rad = 0.088 * vortexPinch * endTaper * (1 + systolicEnv * 0.05);
    const auraRad = rad * 1.38;

    const ringBase = i * HELIX_RING;
    for (let j = 0; j < HELIX_RING; j++) {
      const a = (j / (HELIX_RING - 1)) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const nx = _binorm.x * ca + _norm.x * sa;
      const ny = _binorm.y * ca + _norm.y * sa;
      const nz = _binorm.z * ca + _norm.z * sa;

      const idx = (ringBase + j) * 3;
      posArr[idx] = _pCurr.x + nx * rad;
      posArr[idx + 1] = _pCurr.y + ny * rad;
      posArr[idx + 2] = _pCurr.z + nz * rad;
      normArr[idx] = nx;
      normArr[idx + 1] = ny;
      normArr[idx + 2] = nz;

      auraPosArr[idx] = _pCurr.x + nx * auraRad;
      auraPosArr[idx + 1] = _pCurr.y + ny * auraRad;
      auraPosArr[idx + 2] = _pCurr.z + nz * auraRad;
      auraNormArr[idx] = nx;
      auraNormArr[idx + 1] = ny;
      auraNormArr[idx + 2] = nz;
    }
  }

  posAttr.needsUpdate = true;
  normAttr.needsUpdate = true;

  auraPosAttr.needsUpdate = true;
  auraNormAttr.needsUpdate = true;

  bundle.material.uniforms.uBeatPhase.value = beatPhase;
  bundle.material.uniforms.uPulse.value = beatPulse;
  bundle.material.uniforms.uTime.value = nowSec;
  bundle.material.uniforms.uExplode.value = explode;

  bundle.auraMaterial.uniforms.uPulse.value = beatPulse;
  bundle.auraMaterial.uniforms.uExplode.value = explode;
}

// ============================================================================
// SMOKY DIFFUSED MOLTEN-GOLD AORTIC ARCH & 3-BRANCH INTERNAL LUMINESCENCE
// ============================================================================

export interface MoltenAorticGlowBundle {
  group: THREE.Group;
  material: THREE.ShaderMaterial;
}

function createTaperedTube(
  curve: THREE.CatmullRomCurve3,
  tubularSegs: number,
  radialSegs: number,
  radiusFn: (t: number) => number
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const vertCount = (tubularSegs + 1) * (radialSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];
  const pt = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, pt);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const r = radiusFn(t);

    for (let j = 0; j <= radialSegs; j++) {
      const frac = j / radialSegs;
      const theta = frac * Math.PI * 2;
      const ca = Math.cos(theta);
      const sa = Math.sin(theta);
      const nx = ca * N.x + sa * B.x;
      const ny = ca * N.y + sa * B.y;
      const nz = ca * N.z + sa * B.z;

      const idx = (i * (radialSegs + 1) + j) * 3;
      positions[idx] = pt.x + r * nx;
      positions[idx + 1] = pt.y + r * ny;
      positions[idx + 2] = pt.z + r * nz;
      normals[idx] = nx;
      normals[idx + 1] = ny;
      normals[idx + 2] = nz;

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
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export function createMoltenAorticGlow(): MoltenAorticGlowBundle {
  const group = new THREE.Group();

  // Soft volumetric Gaussian-falloff smoky gold plasma (zero hard solid sausage edges!)
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uWaveFront: { value: 0.35 },
      uPulse: { value: 0.45 },
      uOpacity: { value: 1.0 }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uWaveFront;
      uniform float uPulse;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        float ndotv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
        // Steep soft volumetric falloff so golden light feathers smokily into the dark glass arch!
        float cloud = pow(ndotv, 2.2);
        float core  = pow(ndotv, 4.4);
        float endFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.66, vUv.x);

        float d = vUv.x - uWaveFront;
        float bolus = exp(-d * d * 20.0);

        vec3 richHoney = vec3(0.95, 0.50, 0.08);
        vec3 champagne = vec3(1.00, 0.76, 0.24);
        vec3 cream     = vec3(1.00, 0.94, 0.70);

        vec3 col = mix(richHoney, champagne, cloud);
        col = mix(col, cream, clamp(core * 0.62 + bolus * 0.35, 0.0, 0.85));

        float hdr = 0.82 + bolus * 0.34 + uPulse * 0.16;
        float alpha = cloud * endFade * (0.72 + bolus * 0.22) * uOpacity;
        gl_FragColor = vec4(col * hdr, clamp(alpha, 0.0, 0.88));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });

  const mainCurve = new THREE.CatmullRomCurve3(
    CONCEPT_C_AORTA_NODES.slice(0, 6).map((n) => new THREE.Vector3(n[0], n[1], n[2]))
  );
  const mainGeo = createTaperedTube(mainCurve, 48, 20, (t) => 0.172 - t * 0.028);
  const mainMesh = new THREE.Mesh(mainGeo, material);
  mainMesh.renderOrder = 2;
  group.add(mainMesh);

  CONCEPT_C_AORTA_BRANCHES.forEach((nodes, idx) => {
    // End golden luminance cleanly inside each branch neck (84% height) so zero gold pokes above the crystal rim!
    const p0 = new THREE.Vector3(nodes[0][0], nodes[0][1], nodes[0][2]);
    const p1 = new THREE.Vector3(nodes[1][0], nodes[1][1], nodes[1][2]);
    const p2 = new THREE.Vector3(nodes[2][0], nodes[2][1], nodes[2][2]).lerp(p1, 0.28);
    const bCurve = new THREE.CatmullRomCurve3([p0, p1, p2]);
    const baseR = idx === 0 ? 0.072 : idx === 1 ? 0.062 : 0.068;
    const bGeo = createTaperedTube(bCurve, 18, 14, (t) => baseR * (1 - t * 0.35));
    const bMesh = new THREE.Mesh(bGeo, material);
    bMesh.renderOrder = 2;
    group.add(bMesh);
  });

  return { group, material };
}

export function updateMoltenAorticGlow(
  bundle: MoltenAorticGlowBundle,
  beatPhase: number,
  beatPulse: number,
  opacity: number
) {
  bundle.material.uniforms.uWaveFront.value = ((beatPhase - 0.08 + 1) % 1) * 1.35 - 0.15;
  bundle.material.uniforms.uPulse.value = beatPulse;
  bundle.material.uniforms.uOpacity.value = opacity;
}

// ============================================================================
// BURNISHED 24K GOLD CORONARY FILIGREE (PROJECTED CLEANLY ONTO EXACT SDF SKIN!)
// ============================================================================

export interface CoronaryFiligreeBundle {
  group: THREE.Group;
  material: THREE.ShaderMaterial;
}

export function createCoronaryFiligree(): CoronaryFiligreeBundle {
  const group = new THREE.Group();

  // Bespoke 24k Sunlit Liquid-Gold Filigree Shader (gleaming antique gold spine + crisp dark bronze contour!)
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: 0.96 },
      uPulse: { value: 0.45 }
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform float uPulse;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float spec = pow(max(dot(reflect(-V, N), normalize(vec3(-0.35, 0.72, 0.60))), 0.0), 18.0);
        vec3 darkContour = vec3(0.30, 0.16, 0.03);
        vec3 goldBody    = vec3(0.92, 0.68, 0.24);
        vec3 brightGlint = vec3(1.00, 0.94, 0.72);
        vec3 col = mix(darkContour, goldBody, smoothstep(0.10, 0.68, ndotv));
        col = mix(col, brightGlint, clamp(pow(ndotv, 3.0) * 0.48 + spec * 0.65, 0.0, 0.92));
        col *= (0.90 + uPulse * 0.22);
        gl_FragColor = vec4(col, uOpacity);
      }
    `,
    transparent: true,
    depthWrite: true
  });

  // Seamless organically-rooted branching arteries (taper smoothly at root AND tip — zero blunt cuts!)
  const rawBranches: [THREE.Vector3[], number, number][] = [
    // Right-anterior main LAD emerging cleanly from beneath the Pulmonary/LA crease and sweeping down-center
    [
      [
        new THREE.Vector3(0.30, 0.44, 0.36),
        new THREE.Vector3(0.42, 0.16, 0.62),
        new THREE.Vector3(0.36, -0.18, 0.68),
        new THREE.Vector3(0.26, -0.52, 0.64),
        new THREE.Vector3(0.20, -0.84, 0.50),
        new THREE.Vector3(0.24, -1.10, 0.36)
      ],
      0.020,
      0.0028
    ],
    // First diagonal branch arcing smoothly right across LV shoulder
    [
      [
        new THREE.Vector3(0.42, 0.14, 0.62),
        new THREE.Vector3(0.62, -0.04, 0.50),
        new THREE.Vector3(0.76, -0.30, 0.30),
        new THREE.Vector3(0.78, -0.56, 0.16)
      ],
      0.014,
      0.0024
    ],
    // Delicate leftward sinuous septal twig crossing gently over the glowing front helix!
    [
      [
        new THREE.Vector3(0.36, -0.18, 0.68),
        new THREE.Vector3(0.14, -0.28, 0.72),
        new THREE.Vector3(-0.08, -0.44, 0.66)
      ],
      0.011,
      0.0020
    ],
    // Lower delicate diagonal fork
    [
      [
        new THREE.Vector3(0.26, -0.52, 0.64),
        new THREE.Vector3(0.44, -0.68, 0.52),
        new THREE.Vector3(0.50, -0.90, 0.34)
      ],
      0.010,
      0.0018
    ],
    // Lower fine leftward micro-twig
    [
      [
        new THREE.Vector3(0.25, -0.56, 0.62),
        new THREE.Vector3(0.06, -0.70, 0.62),
        new THREE.Vector3(-0.08, -0.82, 0.52)
      ],
      0.009,
      0.0016
    ],
    // Graceful left-shoulder RCA filigree emerging from beneath RA/Pulmonary crease along left contour
    [
      [
        new THREE.Vector3(-0.34, 0.36, 0.34),
        new THREE.Vector3(-0.56, 0.08, 0.52),
        new THREE.Vector3(-0.68, -0.24, 0.38),
        new THREE.Vector3(-0.60, -0.58, 0.26)
      ],
      0.016,
      0.0026
    ],
    // Fine rightward marginal twig off RCA
    [
      [
        new THREE.Vector3(-0.56, 0.08, 0.52),
        new THREE.Vector3(-0.34, -0.12, 0.62),
        new THREE.Vector3(-0.16, -0.30, 0.64)
      ],
      0.010,
      0.0018
    ]
  ];

  for (const [pts, rStart, rEnd] of rawBranches) {
    const rough = new THREE.CatmullRomCurve3(pts);
    const snapped: THREE.Vector3[] = [];
    for (let k = 0; k <= 16; k++) {
      snapped.push(projectPointOntoConceptCSurface(rough.getPoint(k / 16), 0.006, 7));
    }
    const exact = new THREE.CatmullRomCurve3(snapped);
    const geo = createTaperedTube(exact, 28, 8, (t) => {
      const rootEase = Math.min(1, t * 7.5);
      return (rStart + (rEnd - rStart) * Math.pow(t, 0.65)) * (0.35 + 0.65 * rootEase);
    });
    const mesh = new THREE.Mesh(geo, material);
    mesh.renderOrder = 7;
    group.add(mesh);
  }

  return { group, material };
}

// ============================================================================
// REFINED 3D VOLUMETRIC DOUBLE-TORUS FIELD (FOR LOOK III-A)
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

export function create3DDoubleTorusField(): TorusFieldBundle {
  const group = new THREE.Group();
  const nStrands = 128;
  const steps = 48;
  const R = 2.55;
  const rTube = 1.52;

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
  const lines = new THREE.LineSegments(
    geo,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  group.add(lines);

  const equatorialRing = new THREE.Mesh(
    new THREE.TorusGeometry(4.35, 0.02, 12, 128),
    new THREE.MeshBasicMaterial({
      color: 0x60a5fa,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  equatorialRing.rotation.x = Math.PI / 2;
  group.add(equatorialRing);

  const equatorialHalo = new THREE.Mesh(
    new THREE.TorusGeometry(4.35, 0.08, 12, 128),
    new THREE.MeshBasicMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  equatorialHalo.rotation.x = Math.PI / 2;
  group.add(equatorialHalo);

  const flareTex = createSoftGlowSpriteTexture('rgba(255,255,255,0.92)', 'rgba(125,232,246,0.42)');
  const sprMat = new THREE.SpriteMaterial({
    map: flareTex,
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const polarLeft = new THREE.Sprite(sprMat);
  polarLeft.position.set(-2.45, 0, 0);
  polarLeft.scale.set(1.2, 1.2, 1);
  group.add(polarLeft);

  const polarRight = new THREE.Sprite(sprMat);
  polarRight.position.set(2.45, 0, 0);
  polarRight.scale.set(1.2, 1.2, 1);
  group.add(polarRight);

  return { group, lines, equatorialRing, equatorialHalo, polarLeft, polarRight };
}
