/** IV-A: a jellyfish in deep water. It has no brain and no heart, only a pulse, and for now that pulse is yours. */

import * as THREE from 'three';
import { TAU, clamp, fullView, glassPearl, grains, hash, lightGrains, mix, smoothstep, type GlassTextures } from '../livingGlassKit.ts';
import type { GlassScene } from './sceneTypes.ts';

const SHAPE = /* glsl */ `
  uniform float uSqueeze, uT2;
  // From the crown (s 0) to the hem (s 1), and around by a
  vec3 bell(float s, float a) {
    float hem = pow(s, 5.0);
    float k = s * (1.72 + uSqueeze * 0.22);
    float r = sin(min(k, 1.95)) * 1.42 * (1.0 - uSqueeze * 0.30 * s * s);
    float y = cos(k) * (0.98 + uSqueeze * 0.16);
    r *= 1.0 + hem * (0.045 * sin(a * 16.0) + 0.035 * sin(a * 5.0 + uT2 * 0.5));
    y += hem * (0.06 * sin(a * 8.0 + uT2 * 0.7) - 0.05);
    return vec3(cos(a) * r, y, sin(a) * r);
  }
`;

export function buildJellyfish(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const sea = fullView(
    {}, '', /* glsl */ `
      float up = q.y * 0.5 + 0.5;
      float g = smoothstep(0.0, 0.6, uGold * 1.5 - (1.0 - up) * 1.0);
      col = mix(vec3(0.0008, 0.0035, 0.0110), mix(vec3(0.004, 0.034, 0.088), vec3(0.110, 0.058, 0.020), g), pow(up, 2.2));
      // Daylight from the surface, far above, moving with the swell
      vec2 from = q - vec2(0.25, 2.3);
      float a = atan(from.x, -from.y);
      float rays = pow(noise(vec3(a * 11.0, uT * 0.05, 1.0)), 2.0) * 0.8 + pow(noise(vec3(a * 27.0, uT * 0.07, 6.0)), 3.0) * 0.6;
      col += mix(vec3(0.014, 0.090, 0.200), vec3(0.330, 0.170, 0.050), g) * rays * smoothstep(-0.7, 1.1, q.y) * (0.45 + uBreath * 0.30);
      col += mix(vec3(0.004, 0.040, 0.110), vec3(0.120, 0.050, 0.010), uGold) * exp(-dot(q - vec2(0.0, 0.2), q - vec2(0.0, 0.2)) * 1.9) * 0.55;
    `
  );
  group.add(sea.mesh);
  const body = new THREE.Group();
  body.rotation.set(0.30, 0, -0.16);
  body.scale.setScalar(1.28);
  group.add(body);
  const uniforms: Record<string, THREE.IUniform> = {
    uSqueeze: { value: 0 }, uT2: { value: 0 }, uGold: { value: 0 }, uPulse: { value: 0 }, uGoal: { value: 0 }, uAges: { value: [99, 99, 99, 99, 99] }
  };
  const S = 60, A = 144;
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= S; i++) for (let j = 0; j <= A; j++) {
    pos.push(i / S, (j / A) * TAU, 0);
    if (i < S && j < A) { const k = i * (A + 1) + j; idx.push(k, k + A + 1, k + 1, k + 1, k + A + 1, k + A + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const bellMesh = (inner: number, order: number) => {
    const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        varying vec3 vN, vV; varying vec2 vS; ${SHAPE}
        void main() {
          float s = position.x, a = position.y;
          vec3 p = bell(s, a);
          vec3 ds = bell(s + 0.004, a) - p, da = bell(s, a + 0.004) - p;
          vec3 n = s < 0.01 ? vec3(0.0, 1.0, 0.0) : normalize(cross(da, ds));
          p *= ${inner.toFixed(3)}; p.y -= ${((1 - inner) * 0.35).toFixed(3)};
          vS = vec2(s, a);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vV = normalize(-mv.xyz); vN = normalize(normalMatrix * n);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uGold, uPulse, uGoal, uT2; uniform float uAges[5]; varying vec3 vN, vV; varying vec2 vS;
        void main() {
          vec3 N = normalize(vN), V = normalize(vV); if (dot(N, V) < 0.0) N = -N;
          float nv = clamp(dot(N, V), 0.0, 1.0), s = vS.x, a = vS.y;
          float rim = pow(1.0 - nv, 2.6);
          float g = smoothstep(0.0, 0.35, uGold * 1.4 - s * 1.0);
          vec3 body = mix(vec3(0.030, 0.270, 0.800), vec3(1.000, 0.330, 0.030), g), hot = mix(vec3(0.560, 0.900, 1.400), vec3(1.700, 1.060, 0.380), g);
          // Fine canals from the crown to the hem
          float c1 = pow(0.5 + 0.5 * cos(a * 16.0 + 0.25 * sin(s * 9.0)), 26.0), c2 = pow(0.5 + 0.5 * cos(a * 64.0 + 0.6 * sin(s * 14.0 + a * 3.0)), 7.0);
          float surge = 0.0;
          for (int i = 0; i < 5; i++) { float d = s * 0.9 - uAges[i] * 1.4 + 0.05; surge += exp(-d * d * 26.0) * exp(-uAges[i] * 0.8); }
          float hem = smoothstep(0.90, 1.0, s);
          vec3 H = normalize(V + normalize(vec3(0.25, 0.90, 0.45)));
          float wet = pow(clamp(dot(N, H), 0.0, 1.0), 60.0);
          vec3 col = body * (0.035 + rim * 0.55 + c1 * smoothstep(0.08, 0.3, s) * 0.16 + c2 * 0.045 * s + hem * 0.35);
          col += hot * (surge * (0.10 + c1 * 0.50 + c2 * 0.16 + rim * 0.35) + hem * (0.10 + surge * 0.35) + wet * 0.35);
          gl_FragColor = vec4(col * ${inner < 1 ? '0.55' : '1.0'}, clamp(0.05 + rim * 0.35 + hem * 0.2, 0.0, 0.6));
        }
      `,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor
    }));
    m.frustumCulled = false;
    m.renderOrder = order;
    body.add(m);
  };
  bellMesh(0.80, 3);
  bellMesh(1, 6);
  const trail = grains(
    64000, uniforms, SHAPE,
    /* glsl */ `
      float arm = step(0.62, aRnd.x);
      float s = pow(aRnd.y, 0.85);
      // Hair-thin tentacles from the hem; four soft arms from the middle
      float n = arm > 0.5 ? floor(aRnd.z * 5.0) : floor(aRnd.z * 72.0);
      float a = arm > 0.5 ? n / 5.0 * 6.28318 : n / 72.0 * 6.28318;
      float seed = fract(n * 0.618);
      float len = arm > 0.5 ? 2.6 + seed * 0.7 : 2.3 + seed * 2.6;
      vec3 root = arm > 0.5 ? vec3(cos(a) * 0.20, 0.30, sin(a) * 0.20) : bell(1.0, a);
      float down = s * len * (1.0 - uSqueeze * 0.10);
      float lag = uT * 0.75 - down * 1.25;
      vec2 sway = vec2(sin(lag + seed * 1.6), cos(lag * 0.83 + seed * 1.2)) * (0.05 + down * 0.13);
      float pull = arm > 0.5 ? 1.0 : mix(1.0, 0.62, smoothstep(0.0, 2.6, down));
      p = vec3(root.x * pull + sway.x, root.y - down, root.z * pull + sway.y);
      if (arm > 0.5) {
        // The arms are ruffled, like lace drawn through water
        float side = aRnd.w * 2.0 - 1.0, wide = 0.24 * sin(3.14159 * pow(s, 0.6)) + 0.03;
        float turn = a + down * 2.6 + uT * 0.12;
        p += vec3(cos(turn), 0.0, sin(turn)) * side * wide;
        p += 0.16 * wide * abs(side) * vec3(sin(down * 9.0 + n + side), 0.0, cos(down * 8.0 + n * 2.0 - side));
      }
      float surge = 0.0;
      for (int i = 0; i < 5; i++) { float d = down - 0.1 - uAges[i] * 1.7; surge += exp(-d * d * 6.0) * exp(-uAges[i] * 0.45); }
      size = (arm > 0.5 ? 0.18 : 0.13) + aRnd.w * 0.12 + surge * 0.12;
      vColor = mix(mix(SAPPHIRE, ICE, 0.25 + surge * 0.6), mix(MOLTEN, CHAMPAGNE, 0.2 + surge * 0.7), smoothstep(0.0, 0.3, uGoldAll * 1.35 - s));
      vAlpha = (1.0 - s * 0.85) * ((arm > 0.5 ? 0.055 : 0.17) + surge * (arm > 0.5 ? 0.20 : 0.55));
    `
  );
  body.add(trail.points);
  const heart = glassPearl(0.075, tex, 13);
  heart.group.position.y = 0.42;
  body.add(heart.group);
  // Every beat you truly felt becomes a small drifting light of its own
  const found = Array.from({ length: 18 }, () => {
    const p = glassPearl(0.035, tex, 13);
    p.group.visible = false;
    group.add(p.group);
    return p;
  });
  let squeeze = 0;
  return {
    group, camera: { z: 8.6 }, center: [0, 0.5], dust: 1,
    update: (f, L, _w, aspect) => {
      sea.light(L, aspect);
      // With the eyes-closed trainer on, nothing on screen may give the beat away, so it swims with the breath
      const blind = f.blindFeelMode;
      const want = blind ? L.breath * 0.6 : L.pulse;
      squeeze += (want - squeeze) * (L.reset ? 1 : 1 - Math.exp(-L.dt * 7));
      uniforms.uSqueeze.value = squeeze;
      uniforms.uT2.value = L.t;
      const gold = clamp(L.gold + f.interoArcFlash * 0.35, 0, 1);
      uniforms.uGold.value = gold;
      uniforms.uGoal.value = L.goal;
      for (let i = 0; i < 5; i++) uniforms.uAges.value[i] = blind ? 99 : L.beatAges[i];
      lightGrains(trail.uniforms, L, gold);
      if (blind) for (let i = 0; i < 5; i++) trail.uniforms.uAges.value[i] = 99;
      body.rotation.y = L.t * 0.06;
      body.position.set(Math.sin(L.t * 0.13) * 0.18, 0.62 + squeeze * 0.09 + (L.breath - 0.5) * 0.14, 0);
      heart.light(blind ? { ...L, pulse: 0 } : L, gold);
      const now = f.clockSec ?? f.nowSec;
      found.forEach((b, i) => {
        const s = f.interoStars[f.interoStars.length - 1 - i];
        b.group.visible = Boolean(s);
        if (!s) return;
        const born = smoothstep(0, 1.6, now - s.birthTime);
        const h = (k: number) => hash(s.birthTime * k);
        const a = h(3.7) * TAU + L.t * (0.03 + h(5.1) * 0.04), r = mix(0.5, 1.9 + h(7.3) * 1.5, born);
        b.group.position.set(Math.cos(a) * r, mix(0.8, (h(9.9) - 0.45) * 3.0, born) + Math.sin(L.t * 0.3 + h(2.2) * 9) * 0.1, Math.sin(a) * r * 0.7);
        b.group.scale.setScalar((0.6 + s.accuracy * 0.8) * (0.3 + born * 0.7));
        b.light(blind ? { ...L, pulse: 0 } : L, s.accuracy, 0.5 + s.accuracy * 0.5);
      });
    }
  };
}
