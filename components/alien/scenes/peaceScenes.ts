/** Chamber V, The Planetary Peace Loom: one heart, another heart, and the planet they share. */

import * as THREE from 'three';
import type { PeaceStarNode } from '../alienTypes.ts';
import { partnerPresence } from '../renderers/renderChamber5Peace.ts';
import {
  TAU, clamp, glassPearl, glassRing, glassTube, goldTint, grains, hairline, hash, lightGrains, mix, smoothstep, type GlassTextures, type Living
} from '../livingGlassKit.ts';
import type { GlassScene } from './sceneTypes.ts';
import { glassHeart } from './vesselScenes.ts';

const RIPPLES = 6;

/** The planet as black glass: a lit edge of air, fine lines of latitude, and waves that leave the heart. */
function planet(radius: number, detail = 96) {
  const uniforms: Record<string, THREE.IUniform> = {
    uT: { value: 0 }, uGold: { value: 0 }, uPulse: { value: 0 }, uBreath: { value: 0.5 },
    uFrom: { value: new THREE.Vector3(0, 0, 1) }, uRipple: { value: new Array<number>(RIPPLES).fill(9) }, uPower: { value: new Array<number>(RIPPLES).fill(0) },
    uGrid: { value: 1 }, uAir: { value: 3.4 }, uSheen: { value: 1 }, uFine: { value: 1 }
  };
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, detail, Math.round(detail * 0.75)),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `varying vec3 vN, vV, vD; void main() { vD = normalize(position); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `
        uniform float uT, uGold, uPulse, uBreath, uGrid, uAir, uSheen, uFine; uniform vec3 uFrom; uniform float uRipple[${RIPPLES}], uPower[${RIPPLES}];
        varying vec3 vN, vV, vD;
        float hair(float x) { float d = abs(fract(x - 0.5) - 0.5) / max(fwidth(x), 1e-4); return 1.0 - smoothstep(0.0, 1.3, d); }
        void main() {
          vec3 N = normalize(vN), V = normalize(vV), D = normalize(vD);
          float nv = clamp(dot(N, V), 0.0, 1.0);
          float air = pow(1.0 - nv, uAir);
          vec3 R = reflect(-V, N);
          float sheen = smoothstep(0.30, 0.0, abs(R.y - 0.72)) * smoothstep(0.95, 0.2, abs(R.x + 0.1)) * 0.10 * uSheen;
          float lat = hair(asin(clamp(D.y, -1.0, 1.0)) * 5.73), lon = hair(atan(D.x, D.z) * 3.8197) * smoothstep(0.98, 0.7, abs(D.y));
          vec3 cool = vec3(0.05, 0.36, 0.95), warm = vec3(1.15, 0.42, 0.03);
          vec3 col = vec3(0.0015, 0.0035, 0.008) + vec3(0.6, 0.8, 1.1) * sheen;
          col += mix(cool, warm, smoothstep(0.25, 0.75, uGold)) * air * (0.75 + uBreath * 0.35);
          col += mix(cool, warm, uGold) * (lat + lon) * 0.045 * uGrid * smoothstep(0.0, 0.5, nv);
          float ang = acos(clamp(dot(D, normalize(uFrom)), -1.0, 1.0));
          for (int i = 0; i < ${RIPPLES}; i++) {
            float d = ang - uRipple[i] * 0.52;
            float w = exp(-d * d * 420.0 * uFine) + exp(-d * d * 26.0 * uFine) * 0.14;
            col += mix(vec3(0.35, 0.80, 1.40), vec3(1.55, 0.80, 0.18), clamp(uGold + 0.25, 0.0, 1.0)) * w * uPower[i] * exp(-uRipple[i] * 0.30) * mix(0.35, 1.0, uSheen) * smoothstep(0.0, 0.35, nv);
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `
    })
  );
  mesh.renderOrder = 0;
  return {
    mesh, uniforms,
    light: (L: Living) => {
      uniforms.uT.value = L.t;
      uniforms.uGold.value = L.gold;
      uniforms.uPulse.value = L.pulse;
      uniforms.uBreath.value = L.breath;
    }
  };
}

const HALF_TURN = Math.PI / 2;

/** Only sessions the person really saved become stars. */
function savedStars(tex: GlassTextures, max: number, place: (s: PeaceStarNode, i: number, out: THREE.Vector3) => void) {
  const group = new THREE.Group();
  const sprites = Array.from({ length: max }, () => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.star, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.visible = false;
    group.add(s);
    return s;
  });
  return {
    group,
    update: (stars: PeaceStarNode[], L: Living) => {
      const shown = stars.slice(-max);
      sprites.forEach((sp, i) => {
        const s = shown[i];
        sp.visible = Boolean(s);
        if (!s) return;
        place(s, i, sp.position);
        const c = clamp(s.coherence / 100, 0, 1);
        goldTint(sp.material.color, smoothstep(0.25, 0.65, c));
        sp.material.opacity = 0.55 + c * 0.4;
        sp.scale.setScalar((0.34 + c * 0.42) * (1 + Math.sin(L.t * 0.5 + i * 2.4) * 0.07));
      });
    }
  };
}

/** V-A: two great rings around the planet. One is yours; the other waits for whoever joins you. */
export function buildTwinTorus(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const globe = planet(0.92);
  group.add(globe.mesh);
  const mine = glassTube(200, true, { comet: true, floor: 0.34, sharpness: 1.2, radial: 24 });
  const theirs = glassRing(2.2, 0.2, { floor: 0.2, sharpness: 1.4, bands: true });
  mine.group.rotation.set(1.02, 0.62, 0);
  theirs.group.rotation.set(1.02, -0.62, 0);
  group.add(mine.group, theirs.group);
  const sky = savedStars(tex, 60, (s, i, o) => {
    const a = HALF_TURN - s.hourAngleRad;
    const r = 2.95 + hash(i + 11) * 0.95;
    o.set(Math.cos(a) * r * 1.25, Math.sin(a) * r * 0.78, -0.8 - hash(i) * 1.2);
  });
  group.add(sky.group);
  const kiss = [0, 1].map((i) => {
    const p = glassPearl(0.11, tex, 11);
    p.group.position.set(0, i ? -1.17 : 1.17, i ? 1.87 : -1.87);
    group.add(p.group);
    return p;
  });
  return {
    group, camera: { z: 8.2, y: 0.2 }, center: [0, 0.15], beatReach: 1.7,
    update: (f, L) => {
      globe.light(L);
      globe.mesh.rotation.y = L.t * 0.05;
      mine.shape(
        (u, o) => { const a = u * TAU; const r = 2.2 * (1 + (L.breath - 0.5) * 0.05) + L.loopWave(u) * 0.10; o.set(Math.cos(a) * r, Math.sin(a) * r, 0); },
        () => 0.21, () => 0.09
      );
      mine.light(L, { head: L.t * 0.04 });
      const here = partnerPresence(f.dyadicPlv);
      theirs.light(L, { head: -L.t * 0.04, gold: L.gold * here, hdr: 0.22 + here * 1.1, reward: L.reward * here });
      kiss.forEach((p) => p.light(L, L.gold, 0.25 + here * 0.75));
      sky.update(f.peaceStars, L);
      group.position.y = 0.15;
    }
  };
}

/** V-B: a galaxy turned once a day. Your calm hours light up where they happened. */
export function buildGalaxy(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const disc = new THREE.Group();
  disc.rotation.x = -0.92;
  group.add(disc);
  const dust = grains(
    16000, {}, '',
    /* glsl */ `
      float k = pow(aRnd.x, 0.62);
      float r = 0.22 + k * 3.0;
      float arm = floor(aRnd.y * 3.0) / 3.0 * 6.28318;
      float scatter = (aRnd.z - 0.5) * (aRnd.w - 0.5) * 4.0;
      float a = arm + log(r + 0.25) * 2.5 + scatter * (0.75 + 0.25 / r) - uT * 0.05 / (0.55 + r * 0.55);
      r *= 0.97 + uBreath * 0.06;
      float lift = 0.0; float surge = 0.0;
      for (int i = 0; i < 5; i++) { float d = r - uAges[i] * 1.15; float w = exp(-d * d * 9.0) * exp(-uAges[i] * 0.45); lift += w * 0.13; surge += w; }
      p = vec3(cos(a) * r, sin(a) * r, (aRnd.z - 0.5) * 0.22 * exp(-r * 0.7) * 2.0 + lift);
      size = 0.34 + aRnd.w * aRnd.w * 0.8;
      float warm = clamp(uGold * 1.3 - k * 0.55 + exp(-r * 1.6) * 0.6, 0.0, 1.0);
      vColor = mix(mix(ICE, SAPPHIRE, k), mix(CHAMPAGNE, MOLTEN, k), warm);
      vAlpha = (0.26 + 0.42 * exp(-r * 0.75) + surge * 0.42) * (1.0 - smoothstep(0.85, 1.0, k) * 0.7);
    `
  );
  disc.add(dust.points);
  const clock = glassRing(3.32, 0.10, { comet: true, floor: 0.12, sharpness: 2.6 });
  disc.add(clock.group);
  const ticks = Array.from({ length: 24 }, (_, i) => {
    const h = hairline(i % 6 === 0 ? 0.085 : 0.04, i % 6 === 0 ? 0.8 : 0.4, 24);
    const a = HALF_TURN - (i / 24) * TAU;
    h.position.set(Math.cos(a) * 3.62, Math.sin(a) * 3.62, 0);
    disc.add(h);
    return h;
  });
  const stars = savedStars(tex, 80, (s, _i, o) => {
    const a = HALF_TURN - s.hourAngleRad;
    const r = 0.9 + (1 - clamp(s.coherence / 100, 0, 1)) * 2.1;
    o.set(Math.cos(a) * r, Math.sin(a) * r, 0.18);
  });
  disc.add(stars.group);
  const sun = glassPearl(0.2, tex, 11);
  sun.group.position.z = 0.1;
  disc.add(sun.group);
  const hour = glassPearl(0.1, tex, 9);
  disc.add(hour.group);
  return {
    group, camera: { z: 9.9, y: 0.3 }, center: [0, 0.1], beatReach: 0,
    update: (f, L) => {
      lightGrains(dust.uniforms, L);
      const d = new Date();
      const day = (d.getHours() + d.getMinutes() / 60) / 24;
      const a = HALF_TURN - day * TAU;
      hour.group.position.set(Math.cos(a) * 3.32, Math.sin(a) * 3.32, 0.02);
      hour.light(L);
      clock.light(L, { head: a / TAU });
      ticks.forEach((t) => goldTint(t.material.color, L.gold));
      stars.update(f.peaceStars, L);
      sun.light(L, Math.max(0.45, L.gold));
      group.position.y = 0.15;
    }
  };
}

/** V-C: two glass hearts. The bridge between them is made of the measured lock, and nothing else. */
export function buildTwoHearts(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const X = 2.35;
  const mine = glassHeart(), theirs = glassHeart();
  mine.group.scale.setScalar(0.82);
  theirs.group.scale.set(-0.82, 0.82, 0.82);
  group.add(mine.group, theirs.group);
  const strands = Array.from({ length: 7 }, () => {
    const t = glassTube(96, false, { radial: 12, fadeEnds: true });
    group.add(t.group);
    return t;
  });
  const field = [mine, theirs].map((_, side) => Array.from({ length: 4 }, () => {
    const h = hairline(1, 0, 150);
    h.position.set(side ? X : -X, 0.1, -0.6);
    group.add(h);
    return h;
  }));
  const meet = glassPearl(0.16, tex, 13);
  group.add(meet.group);
  let x = X;
  return {
    group, camera: { z: 8.8 }, center: [0, 0.15], beatReach: 0,
    update: (f, L, visHalfW) => {
      x = Math.min(X, visHalfW * 0.56);
      const here = partnerPresence(f.dyadicPlv);
      const lock = smoothstep(0.25, 0.9, f.dyadicPlv);
      const near = x * (1 - lock * 0.08);
      mine.group.position.set(-near, 0.05, 0);
      theirs.group.position.set(near, 0.05, 0);
      mine.group.rotation.y = 0.35 + Math.sin(L.t * 0.13) * 0.18;
      theirs.group.rotation.y = -0.35 - Math.sin(L.t * 0.13) * 0.18;
      mine.update(f.beatPhase, L.pulse, L.t, f.hvmbTwistDeg, L.gold);
      theirs.update(f.beatPhase, L.pulse * here, L.t, f.hvmbTwistDeg, L.gold, here);
      strands.forEach((s, i) => {
        s.group.visible = here > 0.02;
        if (!s.group.visible) return;
        const ph = (i / strands.length) * TAU;
        s.shape(
          (u, o) => {
            const env = Math.sin(Math.PI * u);
            const twist = u * TAU * 1.5 + ph + L.t * 0.3;
            const amp = env * (0.30 + L.breath * 0.12) * (1 + Math.sin(u * TAU * 3 - L.t * 0.6 + ph) * 0.3 * (1 - lock));
            o.set(mix(-near + 0.55, near - 0.55, u), Math.cos(twist) * amp, Math.sin(twist) * amp);
          },
          (u) => (0.022 + 0.038 * Math.sin(Math.PI * u)) * (0.5 + lock * 0.6), (u) => (0.010 + 0.018 * Math.sin(Math.PI * u)) * (0.4 + lock * 0.6)
        );
        s.light(L, { gold: lock, hdr: 0.3 + lock * 1.2, reward: lock });
      });
      field.forEach((rings, side) => rings.forEach((h, i) => {
        const age = L.beatAges[i] / 2.4;
        const strength = side ? here : 1;
        h.visible = age < 1 && strength > 0.02;
        h.position.x = side ? near : -near;
        h.scale.setScalar(0.7 + age * 2.6);
        h.material.opacity = (1 - age) * 0.32 * strength;
        goldTint(h.material.color, lock);
      }));
      meet.group.visible = lock > 0.01;
      meet.light(L, 1, lock);
      group.position.y = 0.2;
    }
  };
}

/** V-D: the edge of the planet at night. The light in the sky moves with your rhythm and the real solar wind. */
export function buildPlanetHorizon(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const R = 9.2;
  const CY = -10.5;
  const globe = planet(R, 160);
  globe.mesh.position.y = CY;
  globe.uniforms.uFrom.value.set(0, 1, 0.12);
  globe.uniforms.uGrid.value = 0;
  globe.uniforms.uAir.value = 9;
  globe.uniforms.uSheen.value = 0;
  globe.uniforms.uFine.value = 14;
  group.add(globe.mesh);

  const SEG = 260;
  const curtains = [0, 1, 2].map((k) => {
    const geo = new THREE.PlaneGeometry(1, 1, SEG, 14);
    const uniforms: Record<string, THREE.IUniform> = {
      uT: { value: 0 }, uGold: { value: 0 }, uBreath: { value: 0.5 }, uKp: { value: 2 }, uPulse: { value: 0 }, uK: { value: k }, uWave: { value: null }
    };
    const data = new Uint8Array(128 * 4);
    const texWave = new THREE.DataTexture(data, 128, 1, THREE.RGBAFormat);
    texWave.minFilter = THREE.LinearFilter;
    texWave.magFilter = THREE.LinearFilter;
    uniforms.uWave.value = texWave;
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        uniform float uT, uBreath, uKp, uK; uniform sampler2D uWave; varying vec2 vUv; varying float vH;
        void main() {
          vUv = uv;
          float a = (uv.x - 0.5) * 1.35;
          float heart = texture2D(uWave, vec2(uv.x, 0.5)).r * 2.0 - 1.0;
          float fold = sin(uv.x * 17.0 + uT * 0.16 + uK * 2.1) * 0.35 + sin(uv.x * 31.0 - uT * 0.11 + uK) * 0.16;
          float h = (1.35 + uKp * 0.16 + heart * 0.62 + uBreath * 0.45) * (0.72 + 0.28 * sin(uv.x * 9.0 + uK * 1.7 + uT * 0.08)) * (1.0 - uK * 0.12);
          h *= smoothstep(0.0, 0.18, uv.x) * smoothstep(1.0, 0.82, uv.x);
          vH = h;
          float r = ${R.toFixed(1)} - 0.14 + uv.y * (h + 0.14);
          vec3 q = vec3(sin(a) * r, cos(a) * r + ${CY.toFixed(1)}, -0.6 - uK * 0.7 + fold);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uT, uGold, uPulse, uK, uKp; varying vec2 vUv; varying float vH;
        void main() {
          float x = vUv.x * 150.0 + sin(vUv.x * 22.0 + uT * 0.14 + uK) * 5.0;
          float ray = 0.5 + 0.5 * sin(x + sin(x * 0.37 + uT * 0.22) * 2.2);
          ray = 0.30 + 0.70 * pow(ray, 2.0) * (0.6 + 0.4 * sin(x * 0.21 + uT * 0.1 + uK * 2.0));
          float y = vUv.y;
          float foot = smoothstep(0.0, 0.05, y) * exp(-y * 3.0) * smoothstep(1.0, 0.45, y);
          vec3 low = mix(vec3(0.03, 0.66, 0.92), vec3(1.25, 0.50, 0.05), uGold);
          vec3 high = mix(vec3(0.10, 0.18, 0.95), vec3(0.70, 0.16, 0.05), uGold);
          vec3 col = mix(low, high, smoothstep(0.08, 0.75, y));
          gl_FragColor = vec4(col * ray * foot * (0.42 + uKp * 0.05 + uPulse * 0.06), 1.0);
        }
      `,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    group.add(mesh);
    return { uniforms, data, texWave };
  });
  const ring = glassTube(180, true, { comet: true, floor: 0.35, sharpness: 1.2 });
  ring.group.position.y = 1.22;
  ring.group.rotation.x = 1.2;
  group.add(ring.group);
  const heart = glassPearl(0.15, tex, 11);
  heart.group.position.y = 1.22;
  group.add(heart.group);
  let ages = new Array<number>(RIPPLES).fill(9);
  return {
    group, camera: { z: 10.2, y: 0.35, lookY: 0.1 }, center: [0, 1.22], beatReach: 0,
    update: (f, L) => {
      globe.light(L);
      ages = ages.map((_, i) => (i < 5 ? L.beatAges[i] : 9));
      for (let i = 0; i < RIPPLES; i++) {
        globe.uniforms.uRipple.value[i] = ages[i] * 0.42;
        globe.uniforms.uPower.value[i] = 0.35;
      }
      curtains.forEach((c) => {
        for (let i = 0; i < 128; i++) {
          const v = Math.round(clamp(L.wave(i / 127) * 0.5 + 0.5, 0, 1) * 255);
          c.data[i * 4] = c.data[i * 4 + 1] = c.data[i * 4 + 2] = v;
          c.data[i * 4 + 3] = 255;
        }
        c.texWave.needsUpdate = true;
        c.uniforms.uT.value = L.t;
        c.uniforms.uGold.value = L.gold * 0.85;
        c.uniforms.uBreath.value = L.breath;
        c.uniforms.uKp.value = clamp(f.kpIndex, 0, 9);
        c.uniforms.uPulse.value = L.pulse;
      });
      const s = 1 + (L.breath - 0.5) * 0.09;
      ring.shape((u, o) => { const a = u * TAU; const r = 1.2 * s; o.set(Math.cos(a) * r, Math.sin(a) * r, L.loopWave(u + 0.35) * 0.12); }, () => 0.095, () => 0.04);
      ring.light(L, { head: L.t * 0.05 });
      heart.light(L);
    }
  };
}

/** V-E: the whole planet. Every calm breath and every touch sends a wave of light across it. */
export function buildRippleDome(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const globe = planet(1.95, 128);
  globe.uniforms.uFrom.value.set(0.12, 0.32, 1);
  group.add(globe.mesh);
  const cities = grains(
    3800, { uFrom: globe.uniforms.uFrom, uRipple: globe.uniforms.uRipple, uPower: globe.uniforms.uPower },
    `uniform vec3 uFrom; uniform float uRipple[${RIPPLES}], uPower[${RIPPLES}];`,
    /* glsl */ `
      vec3 D = normalize(position);
      float ang = acos(clamp(dot(D, normalize(uFrom)), -1.0, 1.0));
      float hit = 0.0;
      for (int i = 0; i < ${RIPPLES}; i++) { float d = ang - uRipple[i] * 0.52; hit += exp(-d * d * 60.0) * uPower[i] * exp(-uRipple[i] * 0.22); }
      p = D * (1.965 + hit * 0.10);
      vec3 vn = normalize(normalMatrix * D);
      vec3 ve = normalize(-(modelViewMatrix * vec4(p, 1.0)).xyz);
      float facing = smoothstep(0.02, 0.25, dot(vn, ve));
      size = 0.34 + aRnd.w * aRnd.w * 0.62 + hit * 0.42;
      vColor = mix(mix(SAPPHIRE, ICE, aRnd.x), mix(MOLTEN, CHAMPAGNE, aRnd.x), clamp(uGold + hit * 0.8, 0.0, 1.0));
      vAlpha = facing * (0.36 + aRnd.y * 0.55 + hit * 1.3);
    `,
    (i, o) => {
      // Lights gather in clusters, the way people do
      const c = Math.floor(hash(i) * 90);
      const lone = hash(i + 7000) < 0.35;
      const y = lone ? 1 - 2 * hash(i + 100) : 1 - 2 * hash(c + 40000);
      const a = lone ? hash(i + 200) * TAU : hash(c + 41000) * TAU;
      const s = Math.sqrt(Math.max(0, 1 - y * y));
      o.set(Math.cos(a) * s, y, Math.sin(a) * s);
      if (!lone) o.add(new THREE.Vector3(hash(i + 300) - 0.5, hash(i + 400) - 0.5, hash(i + 500) - 0.5).multiplyScalar(0.42)).normalize();
    }
  );
  group.add(cities.points);
  const halo = glassTube(200, true, { comet: true, floor: 0.32, sharpness: 1.2 });
  halo.group.rotation.x = 0.0;
  group.add(halo.group);
  const outer = [2.95, 3.2, 3.55].map((r, i) => { const h = hairline(r, 0.18 - i * 0.045); h.position.z = -0.5; group.add(h); return h; });
  const origin = glassPearl(0.09, tex, 13);
  origin.group.position.copy(globe.uniforms.uFrom.value).normalize().multiplyScalar(2.0);
  group.add(origin.group);
  return {
    group, camera: { z: 9.3 }, center: [0, 0.2], beatReach: 0,
    update: (f, L) => {
      globe.light(L);
      lightGrains(cities.uniforms, L);
      const now = f.clockSec ?? f.nowSec;
      const sent = f.peaceRipples;
      for (let i = 0; i < RIPPLES; i++) {
        const r = sent[sent.length - 1 - i];
        const beat = i >= 4 ? L.beatAges[i - 4] : 9;
        globe.uniforms.uRipple.value[i] = r && i < 4 ? Math.min(9, now - r.bornAt) : beat;
        globe.uniforms.uPower.value[i] = r && i < 4 ? r.strength : i >= 4 ? 0.22 : 0;
      }
      halo.shape(
        (u, o) => { const a = u * TAU + 0.5; const r = 2.5 * (1 + (L.breath - 0.5) * 0.05) + L.loopWave(u) * 0.10; o.set(Math.cos(a) * r, Math.sin(a) * r, 0); },
        () => 0.10, () => 0.042
      );
      halo.light(L, { head: 0.9 });
      outer.forEach((h) => goldTint(h.material.color, L.gold));
      origin.light(L, Math.max(0.4, L.gold));
      group.position.y = 0.2;
    }
  };
}
