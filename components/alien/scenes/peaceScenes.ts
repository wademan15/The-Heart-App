/** Chamber V, The Planetary Peace Loom: one heart, another heart, and the planet they share. */

import * as THREE from 'three';
import type { PeaceStarNode } from '../alienTypes.ts';
import { partnerPresence } from '../renderers/renderChamber5Peace.ts';
import {
  NOISE_GLSL, TAU, clamp, fullView, glassPearl, glassTube, goldTint, grains, hash, lightGrains, mix, smoothstep,
  type GlassTextures, type Living
} from '../livingGlassKit.ts';
import { isLand } from './landMask.ts';
import type { GlassScene } from './sceneTypes.ts';
import { glassHeart } from './vesselScenes.ts';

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
      size = 0.46 + aRnd.w * aRnd.w * 1.0;
      float warm = clamp(uGold * 1.3 - k * 0.55 + exp(-r * 1.6) * 0.6, 0.0, 1.0);
      vColor = mix(mix(ICE, SAPPHIRE, k), mix(CHAMPAGNE, MOLTEN, k), warm);
      vAlpha = (0.26 + 0.42 * exp(-r * 0.75) + surge * 0.42) * (1.0 - smoothstep(0.85, 1.0, k) * 0.7);
    `
  );
  disc.add(dust.points);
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
    group, camera: { z: 9.9, y: 0.3 }, center: [0, 0.1],
    update: (f, L) => {
      lightGrains(dust.uniforms, L);
      const d = new Date();
      const day = (d.getHours() + d.getMinutes() / 60) / 24;
      const a = HALF_TURN - day * TAU;
      hour.group.position.set(Math.cos(a) * 3.32, Math.sin(a) * 3.32, 0.02);
      hour.light(L);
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
  const mine = glassHeart(0.82), theirs = glassHeart(0.82);
  theirs.group.scale.set(-0.82, 0.82, 0.82);
  group.add(mine.group, theirs.group);
  const strands = Array.from({ length: 7 }, () => {
    const t = glassTube(96, false, { radial: 12, fadeEnds: true });
    group.add(t.group);
    return t;
  });
  const meet = glassPearl(0.16, tex, 13);
  group.add(meet.group);
  let x = X;
  return {
    group, camera: { z: 8.8 }, center: [0, 0.15],
    update: (f, L, visHalfW) => {
      x = Math.min(X, visHalfW * 0.56);
      const here = partnerPresence(f.dyadicPlv);
      const lock = smoothstep(0.25, 0.9, f.dyadicPlv);
      const near = x * (1 - lock * 0.08);
      mine.group.position.set(-near, 0.05, 0);
      theirs.group.position.set(near, 0.05, 0);
      mine.group.rotation.y = 0.35 + Math.sin(L.t * 0.13) * 0.18;
      theirs.group.rotation.y = -0.35 - Math.sin(L.t * 0.13) * 0.18;
      mine.update(f, L);
      theirs.update(f, L, here);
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
      meet.group.visible = lock > 0.01;
      meet.light(L, 1, lock);
      group.position.y = 0.2;
    }
  };
}


/** V-A: two suns in one orbit. Yours burns; the other stays an ember until someone joins you, and then they feed each other. */
export function buildTwoSuns(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const orbit = new THREE.Group();
  orbit.rotation.x = 0.30;
  group.add(orbit);
  const suns = [0, 1].map((i) => {
    const uniforms: Record<string, THREE.IUniform> = { uT: { value: 0 }, uGold: { value: 0 }, uPulse: { value: 0 }, uLive: { value: 1 }, uSeed: { value: i * 13.7 } };
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(i ? 0.66 : 0.80, 64, 48),
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader: 'varying vec3 vN, vV, vP; void main() { vP = normalize(position); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }',
        fragmentShader: /* glsl */ `
          uniform float uT, uGold, uPulse, uLive, uSeed; varying vec3 vN, vV, vP;
          ${NOISE_GLSL}
          void main() {
            float nv = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
            vec3 s = vP * 3.2 + uSeed;
            float warp = fbm(s + vec3(0.0, uT * 0.05, 0.0));
            float cell = fbm(s * 1.7 + warp * 2.4 + uT * 0.03);
            float vein = pow(1.0 - abs(cell * 2.0 - 1.0), 6.0);
            vec3 body = mix(vec3(0.02, 0.24, 0.80), vec3(1.05, 0.34, 0.015), uGold);
            vec3 hot = mix(vec3(0.60, 0.92, 1.40), vec3(1.75, 1.10, 0.36), uGold);
            vec3 c = body * (0.30 + cell * 0.72) + hot * vein * (0.16 + uPulse * 0.22);
            c = c * (0.35 + 0.65 * nv) + body * pow(1.0 - nv, 2.5) * 0.9;
            vec3 ember = vec3(0.006, 0.012, 0.026) + vec3(0.020, 0.075, 0.170) * (vein * 0.8 + pow(1.0 - nv, 3.0));
            gl_FragColor = vec4(mix(ember, c, uLive), 1.0);
          }
        `
      })
    );
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.glow, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.renderOrder = -1;
    orbit.add(ball, halo);
    return { ball, halo, uniforms };
  });
  // The stream they share: a figure of eight around both suns, brightest where they give to each other
  const stream = grains(
    22000, { uLink: { value: 0 }, uGap: { value: 1.6 } }, 'uniform float uLink, uGap;',
    /* glsl */ `
      float share = step(0.42, aRnd.z);
      float a = aRnd.x * 6.28318 + uT * (0.16 + aRnd.y * 0.06);
      float spread = pow(aRnd.w, 1.6);
      // Alone, a disc turns around your own sun
      float rr = 1.02 + spread * 0.95 * (0.9 + uBreath * 0.25);
      vec3 disc = vec3(-uGap + cos(a * 1.0) * rr, sin(uT * 0.3 + aRnd.x * 40.0) * 0.03 * rr, sin(a) * rr);
      float g = 1.0 + spread * 0.42 + uBreath * 0.05;
      float s = sin(a), c = cos(a);
      vec3 eight = vec3(c * (uGap + 1.05) * g, (aRnd.y - 0.5) * 0.10 * g + s * c * 0.12, s * c * 2.35 * g);
      p = mix(disc, eight, smoothstep(aRnd.z * 0.5, aRnd.z * 0.5 + 0.5, uLink));
      float surge = 0.0;
      for (int i = 0; i < 5; i++) { float d = length(p + vec3(uGap, 0.0, 0.0)) - 0.8 - uAges[i] * 1.6; surge += exp(-d * d * 7.0) * exp(-uAges[i] * 0.5); }
      size = 0.46 + aRnd.w * 0.62 + surge * 0.2;
      vColor = mix(mix(ICE, SAPPHIRE, spread), mix(CHAMPAGNE, MOLTEN, spread * 0.9), uGold);
      vAlpha = (0.34 * (1.0 - spread * 0.7) + surge * 0.34);
    `
  );
  orbit.add(stream.points);
  const sky = savedStars(tex, 60, (s, i, o) => {
    const a = HALF_TURN - s.hourAngleRad;
    const r = 3.0 + hash(i + 11) * 1.1;
    o.set(Math.cos(a) * r * 1.45, Math.sin(a) * r * 0.74, -2.5 - hash(i) * 1.5);
  });
  group.add(sky.group);
  let turn = 0.5;
  return {
    group, camera: { z: 8.6, y: 1.5, lookY: 0.0 }, center: [0, 0],
    update: (f, L) => {
      const here = partnerPresence(f.dyadicPlv);
      const lock = smoothstep(0.2, 0.9, f.dyadicPlv);
      const gap = mix(2.15, 1.42, lock) * (1 + (L.breath - 0.5) * 0.05);
      turn += L.dt * mix(0.03, 0.10, lock);
      orbit.rotation.y = turn;
      suns.forEach((s, i) => {
        const live = i ? here : 1;
        s.ball.position.x = s.halo.position.x = i ? gap : -gap;
        s.ball.scale.setScalar(1 + L.pulse * 0.02 * live);
        s.uniforms.uT.value = L.t;
        s.uniforms.uGold.value = i ? Math.min(L.gold, lock) : L.gold;
        s.uniforms.uPulse.value = L.pulse * live;
        s.uniforms.uLive.value = live;
        s.halo.scale.setScalar((i ? 3.4 : 4.1) * (1 + L.pulse * 0.05 + L.breath * 0.08));
        s.halo.material.opacity = 0.55 * live;
        goldTint(s.halo.material.color, s.uniforms.uGold.value as number);
      });
      lightGrains(stream.uniforms, L);
      stream.uniforms.uLink.value = lock;
      stream.uniforms.uGap.value = gap;
      sky.update(f.peaceStars, L);
    }
  };
}

/** V-D: the night side of the planet. Aurora moves with the heart rate and the real solar wind; calm brings the sun up. */
export function buildSunrise(): GlassScene {
  const group = new THREE.Group();
  const view = fullView(
    { uKp: { value: 2 }, uRise: { value: 0 } },
    /* glsl */ `
      uniform float uKp, uRise;
      float ridge(vec3 p) { return 1.0 - abs(noise(p) * 2.0 - 1.0); }
    `,
    /* glsl */ `
      float fit = min(1.0, uAspect * 0.95);
      q /= mix(1.0, fit, 0.55);
      vec2 c = vec2(0.0, -2.62);
      float R = 2.16;
      vec2 p = q - c;
      float r = length(p), d = r - R;
      float lon = atan(p.x, p.y);
      vec3 cool = vec3(0.05, 0.34, 0.92), warm = vec3(1.30, 0.50, 0.06);
      col = vec3(0.0015, 0.003, 0.008);
      col += vec3(0.75, 0.88, 1.1) * stars(q) * smoothstep(0.02, 0.35, d) * 0.8;
      // The sun comes up over the edge as the goal comes near
      vec2 sunAt = vec2(0.0, R - 0.085 + uRise * 0.115);
      vec2 toSun = p - sunAt;
      float sd = length(toSun);
      float side = exp(-lon * lon * mix(18.0, 5.0, uRise));
      vec3 light = mix(cool, warm, uGold);
      if (d > 0.0) {
        float air = exp(-d * 30.0) * 0.95 + exp(-d * 9.0) * 0.26;
        col += mix(cool, warm, side * uGold) * air * (0.32 + side * (0.25 + uRise * 1.5));
        col += vec3(1.70, 1.02, 0.38) * uRise * (smoothstep(0.052, 0.044, sd) * 1.5 + exp(-sd * 9.0) * 0.55 + exp(-sd * 2.6) * 0.16);
        float ray = pow(noise(vec3(normalize(toSun) * 7.0, uT * 0.03)), 2.0);
        col += vec3(1.3, 0.62, 0.16) * uRise * ray * exp(-sd * 2.8) * 0.45;
        // Curtains of aurora, as tall as the heart rate was at that moment
        for (int k = 0; k < 3; k++) {
          float fk = float(k);
          float x = lon + 0.030 * sin(lon * 13.0 + uT * 0.10 + fk * 2.0) + fk * 0.015;
          float u = clamp(x / 1.55 + 0.5, 0.0, 1.0);
          float tall = (0.17 + uKp * 0.030 + 0.115 * wave(u) + uBreath * 0.05) * (0.80 + 0.30 * noise(vec3(x * 7.0, uT * 0.05, fk * 9.0)));
          float folds = ridge(vec3(x * 15.0 + fk * 5.0, uT * 0.06, fk));
          float rays = noise(vec3(x * 110.0 + folds * 5.0, uT * 0.12, fk * 3.0)) * 0.6 + noise(vec3(x * 260.0, uT * 0.10, fk * 7.0)) * 0.4;
          float base = 0.022 + fk * 0.020 + 0.018 * folds;
          float h = (d - base) / tall;
          float curtain = smoothstep(-0.10, 0.06, h) * exp(-max(h, 0.0) * 2.3) * (0.25 + 0.95 * rays * rays) * pow(folds, 1.5);
          vec3 low = mix(vec3(0.04, 0.80, 0.86), vec3(1.10, 0.62, 0.16), uGold * 0.75);
          vec3 high = mix(vec3(0.16, 0.16, 0.92), vec3(0.62, 0.16, 0.28), uGold * 0.75);
          col += mix(low, high, clamp(h * 1.1, 0.0, 1.0)) * curtain * (0.52 - fk * 0.11) * (1.0 - uRise * side * 0.55);
        }
      } else {
        float depth = -d;
        float persp = 1.0 / (depth + 0.045);
        vec3 g = vec3(lon * persp * 1.6, persp * 0.9, 0.0);
        float cloud = fbm(vec3(lon * 9.0 + uT * 0.004, log(depth + 0.03) * 3.2, 1.0));
        float lit = exp(-depth * 11.0);
        col = vec3(0.0015, 0.0035, 0.009) + mix(cool, warm, side * uGold) * (exp(-depth * 48.0) * 0.55 + lit * smoothstep(0.42, 0.75, cloud) * (0.12 + uRise * side * 0.75));
        // Light on the sea, straight down from the sun
        col += vec3(1.5, 0.72, 0.18) * uRise * exp(-lon * lon * 700.0 / (1.0 + depth * 26.0)) * exp(-depth * 5.0) * (0.35 + 0.65 * noise(vec3(g.xy * 3.0, uT * 0.3))) * 0.55;
        // Every beat brightens the thin air along the edge and travels round the planet with it
        for (int i = 0; i < 5; i++) { float w = abs(lon) - uAges[i] * 0.30; col += light * exp(-w * w * 160.0) * exp(-uAges[i] * 0.6) * exp(-depth * 26.0) * 0.22; }
      }
      col *= 0.95 + uBreath * 0.10;
    `
  );
  group.add(view.mesh);
  let rise = 0;
  return {
    group, camera: { z: 9 }, center: [0, -0.4], dust: 0,
    update: (f, L, _w, aspect) => {
      view.light(L, aspect);
      const want = smoothstep(0.42, 0.92, L.goal);
      rise += (want - rise) * (L.reset ? 1 : 1 - Math.exp(-L.dt * 0.5));
      view.uniforms.uRise.value = rise;
      view.uniforms.uKp.value = clamp(f.kpIndex, 0, 9);
    }
  };
}

const RIPPLES = 6;
const RAD = Math.PI / 180;
const onGlobe = (lat: number, lon: number, out: THREE.Vector3) =>
  out.set(Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD));

/** The land mask as a picture the shader can read. */
function landTexture(): THREE.DataTexture {
  const W = 512, H = 256;
  const px = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    px[y * W + x] = isLand(90 - ((y + 0.5) / H) * 180, ((x + 0.5) / W) * 360 - 180) ? 255 : 0;
  }
  const tex = new THREE.DataTexture(px, W, H, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** V-E: the real Earth, close. Its land is drawn from true coastlines, with day and night where they are right now. */
export function buildEarth(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const globe = new THREE.Group();
  group.add(globe);
  const R = 2.75;
  // Roughly where the person is: their clock says how far around the world they are
  const homeLon = -new Date().getTimezoneOffset() / 4;
  const from = onGlobe(38, homeLon, new THREE.Vector3());
  const shared: Record<string, THREE.IUniform> = {
    uFrom: { value: from }, uSun: { value: new THREE.Vector3(0, 0, 1) },
    uRipple: { value: new Array<number>(RIPPLES).fill(9) }, uPower: { value: new Array<number>(RIPPLES).fill(0) }
  };
  const skin: Record<string, THREE.IUniform> = { ...shared, uGold: { value: 0 }, uBreath: { value: 0.5 }, uLand: { value: landTexture() }, uDrift: { value: 0 } };
  const HIT = `float hit = 0.0; for (int i = 0; i < ${RIPPLES}; i++) { float d = ang - uRipple[i] * 0.42; hit += exp(-d * d * SHARP) * uPower[i] * exp(-uRipple[i] * 0.24); }`;
  const ocean = new THREE.Mesh(
    new THREE.SphereGeometry(R, 128, 96),
    new THREE.ShaderMaterial({
      uniforms: skin,
      vertexShader: 'varying vec3 vN, vV, vD; void main() { vD = normalize(position); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }',
      fragmentShader: /* glsl */ `
        uniform vec3 uFrom, uSun; uniform float uRipple[${RIPPLES}], uPower[${RIPPLES}], uGold, uBreath; uniform sampler2D uLand; uniform float uDrift;
        varying vec3 vN, vV, vD;
        ${NOISE_GLSL}
        void main() {
          vec3 D = normalize(vD), N = normalize(vN), V = normalize(vV);
          float nv = clamp(dot(N, V), 0.0, 1.0);
          float day = smoothstep(-0.18, 0.30, dot(D, uSun));
          vec3 cool = vec3(0.04, 0.32, 0.92), warm = vec3(1.15, 0.42, 0.04);
          vec3 tone = mix(cool, warm, smoothstep(0.2, 0.8, uGold));
          vec2 at = vec2(atan(D.x, D.z) / 6.2831853 + 0.5, 0.5 - asin(clamp(D.y, -1.0, 1.0)) / 3.14159265);
          float ground = smoothstep(0.35, 0.65, texture2D(uLand, at).r + (noise(D * 60.0) - 0.5) * 0.25);
          float rough = fbm(D * 9.0), high = fbm(D * 22.0 + 4.0);
          float ice = smoothstep(0.80, 0.92, abs(D.y) + (rough - 0.5) * 0.12);
          vec3 sea = vec3(0.0010, 0.0030, 0.009) + vec3(0.004, 0.030, 0.085) * day * (0.7 + 0.5 * rough);
          vec3 soil = mix(vec3(0.050, 0.105, 0.150), vec3(0.210, 0.260, 0.270), smoothstep(0.35, 0.7, rough) * 0.7 + high * 0.3);
          soil = mix(soil, mix(vec3(0.240, 0.120, 0.035), vec3(0.560, 0.360, 0.150), rough), uGold * 0.75);
          soil = mix(soil, vec3(0.62, 0.72, 0.82), ice);
          vec3 c = mix(sea, soil * (0.055 + day * 0.80) * (0.55 + high * 0.9), ground);
          float shore = 1.0 - abs(texture2D(uLand, at).r * 2.0 - 1.0);
          c += tone * shore * 0.07;
          // Weather, thin and slow
          float cloud = smoothstep(0.50, 0.78, fbm(D * vec3(4.0, 7.5, 4.0) + vec3(0.0, 0.0, uDrift)));
          c = mix(c, vec3(0.34, 0.42, 0.52) * (0.03 + day * 0.85), cloud * 0.62);
          c += tone * (pow(1.0 - nv, 6.0) * (0.80 + uBreath * 0.45) + pow(1.0 - nv, 2.4) * 0.028);
          vec3 H = normalize(vec3(-0.5, 0.62, 0.6));
          c += vec3(0.35, 0.55, 0.85) * pow(max(dot(N, H), 0.0), 40.0) * 0.10;
          gl_FragColor = vec4(c, 1.0);
        }
      `
    })
  );
  globe.add(ocean);
  // Lights scattered at random over the sphere, keeping only the ones that fall on land
  const NET = 90000;
  const spots: number[] = [];
  for (let i = 0; i < NET; i++) {
    const lat = Math.asin(1 - 2 * hash(i + 0.37)) / RAD;
    const lon = hash(i + 50000.61) * 360 - 180;
    if (isLand(lat, lon)) spots.push(lat, lon);
  }
  const land = grains(
    spots.length / 2, shared, `uniform vec3 uFrom, uSun; uniform float uRipple[${RIPPLES}], uPower[${RIPPLES}];`,
    /* glsl */ `
      vec3 D = normalize(position);
      float ang = acos(clamp(dot(D, uFrom), -1.0, 1.0));
      ${HIT.replace('SHARP', '110.0')}
      p = D * (${(R * 1.004).toFixed(3)} + hit * 0.085);
      vec3 vn = normalize(normalMatrix * D);
      vec3 ve = normalize(-(modelViewMatrix * vec4(p, 1.0)).xyz);
      float facing = smoothstep(0.02, 0.30, dot(vn, ve));
      float day = smoothstep(-0.18, 0.30, dot(D, uSun));
      size = 0.26 + aRnd.w * aRnd.w * 0.62 + hit * 0.25;
      vColor = mix(mix(SAPPHIRE, ICE, day * 0.8), mix(MOLTEN, CHAMPAGNE, day * 0.8), clamp(uGold * 1.15 + hit * 0.7 - ang * 0.12, 0.0, 1.0));
      vAlpha = facing * (0.10 + (1.0 - day) * 0.34 + aRnd.x * 0.16 + uBreath * 0.08 + hit * 0.9);
    `,
    (i, o) => { onGlobe(spots[i * 2], spots[i * 2 + 1], o); }
  );
  globe.add(land.points);
  const you = glassPearl(0.045, tex, 15);
  you.group.position.copy(from).multiplyScalar(R * 1.012);
  globe.add(you.group);
  return {
    group, camera: { z: 8.6, y: 0.4 }, center: [0, 0],
    update: (f, L) => {
      globe.rotation.set(0.42, -homeLon * RAD + 0.12 + Math.sin(L.t * 0.045) * 0.42, 0, 'XYZ');
      group.position.y = -0.62;
      const now = new Date();
      const days = (Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - Date.UTC(now.getUTCFullYear(), 0, 1)) / 864e5;
      const hour = now.getUTCHours() + now.getUTCMinutes() / 60;
      onGlobe(-23.44 * Math.cos(((days + 10) / 365.25) * TAU), (12 - hour) * 15, shared.uSun.value);
      skin.uGold.value = L.gold;
      skin.uBreath.value = L.breath;
      skin.uDrift.value = L.t * 0.006;
      lightGrains(land.uniforms, L);
      const t = f.clockSec ?? f.nowSec;
      for (let i = 0; i < RIPPLES; i++) {
        const sent = i < 3 ? f.peaceRipples[f.peaceRipples.length - 1 - i] : undefined;
        shared.uRipple.value[i] = sent ? Math.min(9, t - sent.bornAt) : i >= 3 ? L.beatAges[i - 3] : 9;
        shared.uPower.value[i] = sent ? sent.strength : i >= 3 ? 0.30 : 0;
      }
      you.light(L, Math.max(0.4, L.gold));
    }
  };
}
