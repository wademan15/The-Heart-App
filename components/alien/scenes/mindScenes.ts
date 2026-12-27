/** Chamber IV, The Harmonic Mind Sphere: feeling the heart from the inside. */

import * as THREE from 'three';
import {
  createCanyonRiverMaterial, createCrystalBeadMaterial, createPhasePearlMaterial, createSmokedGlassBackMaterial, createSmokedGlassTubeMaterial
} from '../horizonGlassShaders.ts';
import {
  TAU, clamp, glassPearl, glassRing, glassTube, goldTint, grains, hairline, hash, lightGrains, mix, smoothstep, type GlassTextures
} from '../livingGlassKit.ts';
import type { GlassScene } from './sceneTypes.ts';

const NOISE = /* glsl */ `
  float h31(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float vnoise(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float smoke(vec3 p) { return vnoise(p) * 0.55 + vnoise(p * 2.1 + 3.1) * 0.29 + vnoise(p * 4.3 + 7.7) * 0.16; }
`;

/** Liquid light turning slowly inside a sphere of glass. */
function liquidOrb(radius: number) {
  const uniforms: Record<string, THREE.IUniform> = {
    uT: { value: 0 }, uGold: { value: 0 }, uPulse: { value: 0 }, uBreath: { value: 0.5 }, uGoal: { value: 0 }
  };
  const vertexShader = /* glsl */ `
    varying vec3 vN, vV, vP;
    void main() { vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }
  `;
  const liquid = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.95, 64, 48),
    new THREE.ShaderMaterial({
      uniforms, vertexShader,
      fragmentShader: /* glsl */ `
        uniform float uT, uGold, uPulse, uBreath, uGoal; varying vec3 vN, vV, vP;
        ${NOISE}
        void main() {
          vec3 d = -normalize(vV); vec3 N = normalize(vN);
          float nv = clamp(dot(N, normalize(vV)), 0.0, 1.0);
          vec3 q = vP / ${radius.toFixed(2)};
          float acc = 0.0, vein = 0.0;
          for (int i = 0; i < 5; i++) {
            vec3 s = q * (1.0 - float(i) * 0.17) * 1.9;
            float w = smoke(s + vec3(0.0, uT * 0.05, uT * 0.03));
            float m = smoke(s * 1.25 + w * 2.3 + vec3(uT * 0.04, 0.0, float(i) * 0.6));
            float ridge = 1.0 - abs(m * 2.0 - 1.0);
            vein += pow(ridge, 11.0 - uGoal * 3.0) * (0.34 - float(i) * 0.05);
            acc += m * 0.2;
          }
          float centre = pow(nv, 3.0);
          vec3 deep = mix(vec3(0.002, 0.016, 0.060), vec3(0.070, 0.016, 0.001), uGold);
          vec3 body = mix(vec3(0.02, 0.22, 0.75), vec3(0.90, 0.27, 0.010), uGold);
          vec3 hot = mix(vec3(0.55, 0.92, 1.45), vec3(1.70, 1.05, 0.32), uGold);
          vec3 col = deep * (0.4 + acc) + body * vein * (0.50 + uBreath * 0.35) + hot * vein * vein * 0.75;
          col += body * centre * (0.05 + uPulse * 0.16);
          // One soft window of light, high on the left, as on a blown glass ball
          vec3 H = normalize(vec3(-0.46, 0.66, 0.60));
          float lamp = pow(clamp(dot(N, H), 0.0, 1.0), 26.0);
          col = col * smoothstep(0.0, 0.35, nv) * (0.72 + 0.28 * nv) + vec3(0.62, 0.78, 1.0) * lamp * 0.34;
          gl_FragColor = vec4(col, 1.0);
        }
      `
    })
  );
  liquid.renderOrder = 0;
  const geo = new THREE.SphereGeometry(radius, 72, 54);
  const front = createSmokedGlassTubeMaterial({ causticTint: new THREE.Color(0x0c6cb8), causticStrength: 0.6, baseAlpha: 0.02, rimBoost: 1.35, stripBoost: 0 });
  const shell = new THREE.Mesh(geo, front);
  shell.renderOrder = 6;
  const group = new THREE.Group();
  group.add(liquid, shell);
  return { group, uniforms, front };
}

/** IV-A: tap when you feel your beat. Every true one leaves a golden bead in orbit. */
export function buildMindSphere(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const orb = liquidOrb(1.62);
  group.add(orb.group);
  const orbit = new THREE.Group();
  orbit.rotation.set(1.22, 0.24, 0);
  group.add(orbit);
  const ring = glassRing(2.45, 0.075, { floor: 0.28, sharpness: 1.2 });
  orbit.add(ring.group);
  const beadGeo = new THREE.SphereGeometry(0.085, 24, 18);
  const beads = Array.from({ length: 18 }, () => {
    const mat = createPhasePearlMaterial(true, true);
    const m = new THREE.Mesh(beadGeo, mat);
    m.renderOrder = 7;
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.gold, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.scale.setScalar(0.72);
    m.add(halo);
    m.visible = false;
    orbit.add(m);
    return { m, mat, halo };
  });
  const slots = Array.from({ length: 18 }, (_, i) => {
    const h = hairline(0.05, 0.3, 20);
    const a = (i / 18) * TAU;
    h.position.set(Math.cos(a) * 2.45, Math.sin(a) * 2.45, 0.1);
    orbit.add(h);
    return h;
  });
  return {
    group, camera: { z: 8.2, y: 0.1 }, center: [0, 0.2], beatReach: 0,
    update: (f, L) => {
      // With the eyes-closed trainer on, nothing on screen may give the beat away
      const pulse = f.blindFeelMode ? 0 : L.pulse;
      orb.uniforms.uT.value = L.t;
      orb.uniforms.uGold.value = clamp(L.gold + f.interoArcFlash * 0.45, 0, 1);
      orb.uniforms.uGoal.value = L.goal;
      orb.uniforms.uPulse.value = pulse + f.interoArcFlash * 0.8;
      orb.uniforms.uBreath.value = L.breath;
      orb.front.uniforms.uPulse.value = pulse;
      orb.front.uniforms.uGoldMix.value = 0.05 + L.gold * 0.5 + f.interoArcFlash * 0.3;
      orb.group.scale.setScalar(1 + (L.breath - 0.5) * 0.05 + pulse * 0.012);
      orb.group.rotation.y = L.t * 0.04;
      orbit.rotation.z = L.t * 0.05;
      ring.light(L, { head: 0.2, hdr: 0.95 });
      const now = f.clockSec ?? f.nowSec;
      const stars = f.interoStars;
      beads.forEach((b, i) => {
        const s = stars[stars.length - 1 - i];
        b.m.visible = Boolean(s);
        slots[i].visible = !s;
        if (!s) return;
        const born = smoothstep(0, 1.2, now - s.birthTime);
        const a = ((i + 0.0) / 18) * TAU;
        const r = mix(1.4, 2.45, born);
        b.m.position.set(Math.cos(a) * r, Math.sin(a) * r, 0);
        b.m.scale.setScalar((0.6 + s.accuracy * 0.6) * (0.4 + born * 0.6));
        b.mat.uniforms.uGoldBlend.value = s.accuracy;
        b.halo.material.opacity = 0.16 + s.accuracy * 0.30;
        goldTint(b.halo.material.color, s.accuracy);
      });
      group.position.y = 0.2;
    }
  };
}

/** IV-B: twelve crystals and the chord between this beat and the last, strung as light. */
export function buildRatioHarp(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const wheel = new THREE.Group();
  group.add(wheel);
  const R = 2.4;
  const beadGeo = new THREE.SphereGeometry(0.16, 32, 24);
  const beads = Array.from({ length: 12 }, (_, i) => {
    const mat = createCrystalBeadMaterial(0x38bdf8, 0.7);
    const m = new THREE.Mesh(beadGeo, mat);
    const a = (i / 12) * TAU + Math.PI / 2;
    m.position.set(Math.cos(a) * R, Math.sin(a) * R, 0);
    m.renderOrder = 7;
    wheel.add(m);
    return mat;
  });
  const lightGeo = new THREE.CylinderGeometry(0.017, 0.017, 1, 8, 1, true);
  const sleeveGeo = new THREE.CylinderGeometry(0.062, 0.062, 1, 14, 1, true);
  const strings = Array.from({ length: 12 }, () => {
    const mat = createCanyonRiverMaterial(false, 1.0);
    const sleeve = createSmokedGlassTubeMaterial({ causticTint: new THREE.Color(0x0c6cb8), causticStrength: 0.4, baseAlpha: 0.02 });
    const g = new THREE.Group();
    const a = new THREE.Mesh(lightGeo, mat);
    a.renderOrder = 3;
    const b = new THREE.Mesh(sleeveGeo, sleeve);
    b.renderOrder = 6;
    g.add(a, b);
    wheel.add(g);
    return { g, mat, sleeve };
  });
  const rim = glassTube(180, true, { comet: true, floor: 0.3, sharpness: 1.3, radial: 16 });
  wheel.add(rim.group);
  const heart = glassPearl(0.2, tex, 9);
  group.add(heart.group);
  let step = 7;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  return {
    group, camera: { z: 10 }, center: [0, 0.2], beatReach: 2.4,
    update: (f, L) => {
      const target = clamp(12 * Math.log2(clamp(f.harmonicRatio || 1.5, 1.05, 2)), 1, 11);
      step = L.reset ? target : step + (target - step) * (1 - Math.exp(-L.dt * 0.7));
      wheel.rotation.x = Math.sin(L.t * 0.11) * 0.22;
      wheel.rotation.y = Math.sin(L.t * 0.09) * 0.34;
      wheel.scale.setScalar(1 + (L.breath - 0.5) * 0.05);
      strings.forEach((s, i) => {
        const a0 = (i / 12) * TAU + Math.PI / 2, a1 = ((i + step) / 12) * TAU + Math.PI / 2;
        const z = 0.16 * Math.sin(i * 2.4);
        a.set(Math.cos(a0) * R, Math.sin(a0) * R, 0);
        b.set(Math.cos(a1) * R, Math.sin(a1) * R, z);
        d.subVectors(b, a);
        const len = d.length();
        s.g.position.addVectors(a, b).multiplyScalar(0.5);
        s.g.quaternion.setFromUnitVectors(up, d.divideScalar(Math.max(1e-4, len)));
        s.g.scale.set(1, len, 1);
        // The newest beat rings one string, and it fades as the next ones answer
        let ring = 0;
        for (let k = 0; k < 5; k++) if ((((f.beatCount - k) * 5) % 12 + 12) % 12 === i) ring += Math.exp(-L.beatAges[k] * 0.9);
        s.mat.uniforms.uTime.value = L.t * 0.4;
        s.mat.uniforms.uIsGold.value = L.gold;
        s.mat.uniforms.uHdr.value = 0.16 + L.gold * 0.34 + ring * 0.95;
        s.sleeve.uniforms.uGoldMix.value = L.gold * 0.6;
        s.sleeve.uniforms.uPulse.value = ring;
        goldTint(beads[i].uniforms.uAccent.value, L.gold);
        beads[i].uniforms.uAccentStr.value = 0.5 + ring * 1.5 + L.gold * 0.5;
      });
      rim.shape(
        (u, o) => { const q = u * TAU + 0.6; const r = R + 0.36 + L.loopWave(u) * 0.12; o.set(Math.cos(q) * r, Math.sin(q) * r, 0); },
        () => 0.075, () => 0.032
      );
      rim.light(L, { head: 0.9 });
      heart.light(L);
      group.position.y = 0.2;
    }
  };
}

/** IV-C: hold for what feels like five seconds. The ring fills with felt time, then shows it beside clock time. */
export function buildTimeAperture(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const voidMat = new THREE.ShaderMaterial({
    uniforms: { uGold: { value: 0 }, uPulse: { value: 0 } },
    vertexShader: `varying vec3 vN, vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      uniform float uGold, uPulse; varying vec3 vN, vV;
      void main() {
        float nv = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
        float rim = pow(1.0 - nv, 7.0);
        vec3 c = mix(vec3(0.25, 0.70, 1.50), vec3(1.80, 0.95, 0.24), uGold);
        gl_FragColor = vec4(c * rim * (1.5 + uPulse * 0.8), 1.0);
      }
    `
  });
  const dark = new THREE.Mesh(new THREE.SphereGeometry(1.08, 72, 54), voidMat);
  dark.renderOrder = 2;
  group.add(dark);
  const coronaMat = new THREE.SpriteMaterial({ map: tex.gold, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false });
  const corona = new THREE.Sprite(coronaMat);
  corona.position.z = -1.4;
  group.add(corona);
  const mist = grains(
    5200, { uNear: { value: 0 } }, 'uniform float uNear;',
    /* glsl */ `
      float a = aRnd.x * 6.28318 + uT * (0.02 + aRnd.y * 0.03);
      float spread = pow(aRnd.y, 2.2);
      float r = 1.16 + spread * (1.2 + uBreath * 0.35) + uNear * 0.07 * (1.0 - spread);
      r += sin(a * 5.0 + uT * 0.4 + aRnd.z * 2.0) * 0.05 * spread;
      p = vec3(cos(a) * r, sin(a) * r, (aRnd.z - 0.5) * 0.7);
      size = 0.24 + aRnd.w * 0.5;
      vColor = mix(mix(ICE, SAPPHIRE, spread), mix(CHAMPAGNE, MOLTEN, spread), uGold);
      vAlpha = (1.0 - spread) * (0.16 + uNear * 0.34) + 0.03;
    `
  );
  group.add(mist.points);
  const felt = glassRing(2.12, 0.2, { comet: false });
  felt.group.rotation.z = -Math.PI / 2;
  felt.group.scale.x = -1;
  const holder = new THREE.Group();
  holder.add(felt.group);
  group.add(holder);
  const outer = [2.5, 2.72, 3.0, 3.4].map((r, i) => { const h = hairline(r, 0.24 - i * 0.05); group.add(h); return h; });
  const mark = glassPearl(0.09, tex, 10);
  const tip = glassPearl(0.13, tex, 9);
  group.add(mark.group, tip.group);
  let fill = 0;
  return {
    group, camera: { z: 9.2 }, center: [0, 0.2], beatReach: 0,
    update: (f, L) => {
      const holding = f.holdDurationSec > 0;
      const target = holding ? f.holdDurationSec / 6.25 : clamp(f.lastHoldRatio, 0, 1.24) / 1.25;
      fill = L.reset || holding ? target : fill + (target - fill) * (1 - Math.exp(-L.dt * 3));
      const near = Math.exp(-Math.pow((1 - f.oraclePhase) / 0.16, 2));
      voidMat.uniforms.uGold.value = L.gold;
      voidMat.uniforms.uPulse.value = holding ? 0 : L.pulse;
      goldTint(coronaMat.color, L.gold);
      coronaMat.opacity = 0.2 + L.breath * 0.16 + near * 0.05;
      corona.scale.setScalar(5.4 + L.breath * 0.9);
      lightGrains(mist.uniforms, L);
      mist.uniforms.uNear.value = holding ? 0 : near;
      felt.core.uniforms.uMaskEnd.value = clamp(fill, 0.001, 0.998);
      felt.light(L, { hdr: 1.4, gold: holding ? 0.15 : L.gold });
      const angle = (u: number) => Math.PI / 2 - u * TAU;
      const place = (g: THREE.Group, u: number, r: number) => g.position.set(Math.cos(angle(u)) * r, Math.sin(angle(u)) * r, 0.1);
      place(tip.group, clamp(fill, 0, 0.995), 2.12);
      tip.light(L, holding ? 0.15 : L.gold);
      // Clock time is shown only after letting go, so it cannot be used as a guide
      mark.group.visible = !holding;
      place(mark.group, 0.8, 2.5);
      mark.light(L, 1, 0.8);
      outer.forEach((h) => goldTint(h.material.color, L.gold));
      dark.scale.setScalar(1 + (L.breath - 0.5) * 0.04);
      group.position.y = 0.2;
    }
  };
}

/** IV-D: two rings of glass, your heart and your voice. A steady hum braids them into one. */
export function buildVoiceHalos(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const heartRing = glassTube(220, true, { comet: true, floor: 0.4, sharpness: 1.1 });
  const voiceRing = glassTube(220, true, { comet: true, floor: 0.32, sharpness: 1.3 });
  group.add(heartRing.group, voiceRing.group);
  const core = glassPearl(0.16, tex, 12);
  group.add(core.group);
  const rays = [0.7, 1.0, 1.3].map((r) => { const h = hairline(r, 0.14); group.add(h); return h; });
  const outer = [2.95, 3.2, 3.55].map((r, i) => { const h = hairline(r, 0.16 - i * 0.04); h.position.z = -0.6; group.add(h); return h; });
  let level = 0;
  let tone = 0;
  return {
    group, camera: { z: 9.2 }, center: [0, 0.2], beatReach: 1.8,
    update: (f, L) => {
      level += (clamp(f.voiceLevel, 0, 1) - level) * (L.reset ? 1 : 1 - Math.exp(-L.dt * 4));
      tone += (clamp(f.voiceFormant, 0, 1) - tone) * (L.reset ? 1 : 1 - Math.exp(-L.dt * 2));
      const join = smoothstep(0.2, 0.9, L.goal);
      const R = 2.02 * (1 + (L.breath - 0.5) * 0.06);
      const strands = 5;
      const thick = (u: number) => 0.155 + 0.02 * Math.sin(u * TAU * strands);
      heartRing.shape(
        (u, o) => {
          const a = u * TAU;
          const r = R + L.loopWave(u) * 0.24 + Math.cos(a * strands) * 0.21 * join;
          o.set(Math.cos(a) * r, Math.sin(a) * r, Math.sin(a * strands) * 0.21 * join);
        }, thick, () => 0.066
      );
      voiceRing.shape(
        (u, o) => {
          const a = u * TAU;
          const petals = Math.round(mix(4, 9, tone));
          const hum = level * 0.26 * Math.sin(a * petals + L.t * 0.7) * (1 - join * 0.6);
          const r = R + (1 - join) * 0.46 + hum - Math.cos(a * strands) * 0.21 * join;
          o.set(Math.cos(a) * r, Math.sin(a) * r, -Math.sin(a * strands) * 0.21 * join - (1 - join) * 0.3);
        }, (u) => thick(u) * 0.9, () => 0.056
      );
      heartRing.light(L, { head: 0.9 });
      voiceRing.light(L, { head: L.t * 0.05, gold: L.gold * 0.35, hdr: 0.55 + level * 0.95 });
      voiceRing.group.rotation.set(Math.sin(L.t * 0.2) * 0.3 * (1 - join), Math.cos(L.t * 0.17) * 0.34 * (1 - join), 0);
      core.light(L);
      rays.forEach((h, i) => { h.scale.setScalar(1 + level * 0.18 * Math.sin(L.t * 1.1 + i)); goldTint(h.material.color, L.gold); });
      outer.forEach((h) => goldTint(h.material.color, L.gold));
      group.position.y = 0.2;
    }
  };
}

function petalGeometry(length: number, width: number, cup: number): THREE.BufferGeometry {
  const U = 26, V = 14;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= U; i++) {
    const u = i / U;
    const w = width * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.72)), 0.85) * (1 - u * 0.1);
    for (let j = 0; j <= V; j++) {
      const s = (j / V) * 2 - 1;
      pos.push(s * w, u * length, cup * (s * s * w * 1.5) + Math.sin(u * Math.PI * 0.9) * -0.16 * length + u * u * 0.30 * length);
      uv.push(u, j / V);
    }
  }
  for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) {
    const a = i * (V + 1) + j, b = a + V + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** IV-E: a glass lotus. Each circle of petals opens as the heart's reserve fills. */
export function buildLotus(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const flower = new THREE.Group();
  flower.rotation.x = -0.92;
  group.add(flower);
  const TIERS = [5, 8, 8, 13, 13];
  const tiers = TIERS.map((count, k) => {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uGold: { value: 0 }, uLit: { value: 0 }, uPulse: { value: 0 }, uAges: { value: [99, 99, 99, 99, 99] } },
      vertexShader: `varying vec3 vN, vV; varying vec2 vUv; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `
        uniform float uGold, uLit, uPulse; uniform float uAges[5]; varying vec3 vN, vV; varying vec2 vUv;
        void main() {
          vec3 V = normalize(vV); vec3 N = normalize(vN); if (dot(N, V) < 0.0) N = -N;
          float nv = clamp(dot(N, V), 0.0, 1.0);
          float rim = pow(1.0 - nv, 3.0);
          float edge = pow(abs(vUv.y * 2.0 - 1.0), 9.0) + pow(vUv.x, 24.0);
          vec3 R = reflect(-V, N);
          float strip = smoothstep(0.12, 0.0, abs(R.y - 0.62)) * smoothstep(0.9, 0.4, abs(R.x)) + smoothstep(0.10, 0.0, abs(R.x + 0.66)) * smoothstep(0.9, 0.3, abs(R.y));
          float s = abs(vUv.y * 2.0 - 1.0);
          float vein = pow(0.5 + 0.5 * cos((s * 7.0 - vUv.x * 2.6) * 6.28318), 10.0) * (1.0 - vUv.x * 0.5) * (1.0 - s * 0.6);
          float mid = exp(-s * s * 90.0) * (1.0 - vUv.x * 0.7);
          float surge = 0.0;
          float along = vUv.x * 0.5 + ${(k * 0.24).toFixed(2)};
          for (int i = 0; i < 5; i++) { float d = along - uAges[i] * 0.95; surge += exp(-d * d * 26.0) * exp(-uAges[i] * 0.4); }
          vec3 body = mix(vec3(0.03, 0.24, 0.78), vec3(1.00, 0.30, 0.010), uGold);
          vec3 hot = mix(vec3(0.62, 0.95, 1.45), vec3(1.75, 1.10, 0.34), uGold);
          float root = exp(-vUv.x * 3.4);
          vec3 col = vec3(0.002, 0.005, 0.011) + vec3(0.40, 0.58, 0.86) * (rim * 0.20 + strip * 0.30);
          col += body * (root * 0.46 + vein * 0.24 + mid * 0.40 + edge * 0.40) * (0.10 + uLit * 0.80) + hot * (edge * 0.30 + mid * 0.5) * (uLit * 0.45 + surge * 0.6 * uLit) + body * surge * 0.10 * uLit;
          gl_FragColor = vec4(col * (1.0 + uLit * 0.35), clamp(0.26 + rim * 0.4 + strip * 0.3 + edge * 0.5 + (root + mid) * 0.3 * uLit, 0.0, 0.96));
        }
      `,
      transparent: true, depthWrite: false, side: THREE.DoubleSide
    });
    const geo = petalGeometry(1.15 + k * 0.40, 0.36 + k * 0.045, 0.75);
    const petals = Array.from({ length: count }, (_, i) => {
      const turn = new THREE.Group();
      turn.rotation.z = (i / count) * TAU + k * 0.38;
      const hinge = new THREE.Group();
      const m = new THREE.Mesh(geo, mat);
      m.renderOrder = 3 + (5 - k);
      hinge.position.y = 0.10 + k * 0.05;
      hinge.add(m);
      turn.add(hinge);
      flower.add(turn);
      return hinge;
    });
    return { mat, petals, sway: hash(k + 3) * TAU };
  });
  const seed = glassPearl(0.24, tex, 9);
  seed.group.position.z = 0.35;
  flower.add(seed.group);
  const ripples = [2.9, 3.3, 3.8].map((r, i) => { const h = hairline(r, 0.16 - i * 0.04); h.position.z = -0.35; flower.add(h); return h; });
  const pollen = grains(
    420, {}, '',
    /* glsl */ `
      float life = fract(aRnd.x + uT * (0.025 + aRnd.y * 0.02));
      float a = aRnd.z * 6.28318 + life * 1.6;
      float r = 0.15 + life * (0.7 + aRnd.w * 1.6);
      p = vec3(cos(a) * r, sin(a) * r, 0.35 + life * 2.3);
      size = 0.3 + aRnd.w * 0.5;
      vColor = mix(ICE, CHAMPAGNE, uGold);
      vAlpha = sin(life * 3.14159) * (0.10 + uGold * 0.55);
    `
  );
  flower.add(pollen.points);
  return {
    group, camera: { z: 9.2 }, center: [0, 0.1], beatReach: 0,
    update: (f, L) => {
      const reserve = clamp(f.neuroCap, 0, 1);
      flower.rotation.z = L.t * 0.03;
      tiers.forEach((t, k) => {
        const open = smoothstep(k * 0.15, k * 0.15 + 0.42, mix(L.goal, reserve, 0.4) * 1.05);
        // 0 lies flat and open, 1.45 stands closed around the seed
        const tilt = mix(1.42 - k * 0.05, 1.02 - k * 0.235, open) - (L.breath - 0.5) * 0.13;
        t.petals.forEach((h, i) => { h.rotation.x = tilt + Math.sin(L.t * 0.35 + i * 1.9 + t.sway) * 0.02; });
        t.mat.uniforms.uGold.value = L.gold;
        t.mat.uniforms.uLit.value = 0.16 + open * 0.84;
        t.mat.uniforms.uPulse.value = L.pulse;
        for (let i = 0; i < 5; i++) t.mat.uniforms.uAges.value[i] = L.beatAges[i];
      });
      seed.light(L, Math.max(0.3, L.gold));
      lightGrains(pollen.uniforms, L);
      ripples.forEach((h, i) => { goldTint(h.material.color, L.gold); h.scale.setScalar(1 + (L.breath - 0.5) * 0.05 * (i + 1)); });
      group.position.y = -0.55;
    }
  };
}
