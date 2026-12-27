/** Chamber III, The Living Vessel: the field around the heart, a lake that holds the sky, and the heart itself. */

import * as THREE from 'three';
import { createBandHeart } from '../bandHeart.ts';
import { clamp, fullView, glassPearl, grains, lightGrains, smoothstep, type GlassTextures } from '../livingGlassKit.ts';
import { buildChest } from './chest.ts';
import type { GlassScene } from './sceneTypes.ts';

/** III-A: the heart's field, and you are inside it. Lines of light leave from one end and come home to the other. */
export function buildHeartField(tex: GlassTextures): GlassScene {
  const group = new THREE.Group();
  const field = new THREE.Group();
  field.rotation.set(0.25, 0, -0.62);
  group.add(field);
  const lines = grains(
    90000, { uCalm: { value: 0 } }, 'uniform float uCalm;',
    /* glsl */ `
      const float LINES = 150.0;
      float line = floor(aRnd.x * LINES);
      float seed = fract(line * 0.61803), seed2 = fract(line * 0.7548777);
      // Each line is a true dipole line: out from one pole, around, and back into the other
      float reach = 0.9 + pow(seed, 1.4) * 6.4;
      float way = fract(aRnd.y + uT * 0.018 * (1.3 - seed * 0.6));
      float th = 0.10 + way * 2.9416;
      float s = sin(th);
      float r = reach * s * s * (0.95 + uBreath * 0.11);
      float phi = seed2 * 6.28318 + uT * 0.03 + (th - 1.57) * 0.55;
      float rough = 1.0 - uCalm;
      phi += rough * 0.55 * sin(th * 5.0 + line * 1.7 + uT * 0.30) * s;
      r *= 1.0 + rough * 0.20 * sin(th * 7.0 + line * 2.3 - uT * 0.36);
      vec3 q = vec3(cos(phi) * r * s, r * cos(th), sin(phi) * r * s);
      p = q + (aRnd.zxw - 0.5) * (0.010 + 0.035 * rough);
      float surge = 0.0;
      for (int i = 0; i < 5; i++) { float d = length(q) - uAges[i] * 2.3; surge += exp(-d * d * 3.2) * exp(-uAges[i] * 0.55); }
      float near = exp(-length(q) * 0.85);
      float mouth = smoothstep(0.05, 1.0, length(q));
      size = 0.16 + aRnd.w * aRnd.w * 0.24 + surge * 0.12;
      vColor = mix(mix(SAPPHIRE, ICE, near + surge * 0.4), mix(MOLTEN, CHAMPAGNE, near + surge * 0.4), uGold);
      vAlpha = (0.15 + near * 0.30 + surge * 0.46) * (1.0 - 0.45 * seed) * (0.10 + 0.90 * mouth);
    `
  );
  field.add(lines.points);
  const source = glassPearl(0.10, tex, 26);
  group.add(source.group);
  return {
    group, camera: { z: 7.2 }, center: [0, 0], dust: 0.4,
    update: (f, L) => {
      field.rotation.y = L.t * 0.05;
      lightGrains(lines.uniforms, L);
      lines.uniforms.uCalm.value = smoothstep(0.1, 0.9, (clamp(f.stillness, 0, 1) + L.goal) * 0.5);
      source.light(L);
    }
  };
}

/** III-B: a lake at night. While you move, the wind breaks the sky into pieces. Be still and it holds every star. */
export function buildStillPool(): GlassScene {
  const group = new THREE.Group();
  const view = fullView(
    { uStill: { value: 0 } },
    /* glsl */ `
      uniform float uStill;
      // The Milky Way standing up out of the lake
      vec3 heavens(vec2 p, float soft) {
        vec2 c = p - vec2(0.10, 0.0);
        float a = 1.02;
        vec2 m = vec2(c.x * sin(a) - c.y * cos(a), c.x * cos(a) + c.y * sin(a));
        float wander = (fbm(vec3(m.y * 1.6, 2.0, 0.0)) - 0.5) * 0.22;
        float d = m.x - wander;
        float band = exp(-d * d * 14.0);
        float cloud = fbm(vec3(m * 3.4, 1.0)), fine = fbm(vec3(m * 9.0, 4.0));
        float rift = smoothstep(0.42, 0.66, fbm(vec3(m.x * 5.5, m.y * 2.4, 7.0))) * exp(-pow((d + 0.02) / 0.13, 2.0));
        float bulge = exp(-dot(c - vec2(0.02, 0.26), c - vec2(0.02, 0.26)) * 9.0);
        float g = smoothstep(0.0, 0.7, uGold * 1.8 - length(c - vec2(0.02, 0.26)) * 1.05 - (cloud - 0.5) * 0.7);
        vec3 cool = vec3(0.085, 0.190, 0.420), warm = vec3(0.640, 0.330, 0.105);
        vec3 col = vec3(0.0016, 0.0042, 0.0125) + kindle(cool, warm, g) * 0.055 * exp(-p.y * 2.6);
        float beat = 0.0;
        for (int i = 0; i < 5; i++) { float w = length(c - vec2(0.02, 0.26)) - uAges[i] * 0.55; beat += exp(-w * w * 9.0) * exp(-uAges[i] * 0.8); }
        float milk = band * (0.22 + 0.95 * cloud * cloud) * (0.55 + 0.75 * fine) + bulge * (0.40 + uPulse * 0.12);
        col += kindle(cool, warm, g) * milk * (1.0 - rift * 0.86) * (0.80 + uBreath * 0.30 + beat * 0.55);
        float s = stars(p) + stars(p * 1.7 + 5.0) * 0.5 + (stars(p * 2.6 + 11.0) + stars(p * 3.7 + 23.0)) * band * 0.9;
        col += mix(vec3(0.80, 0.90, 1.10), vec3(1.25, 1.00, 0.68), g * 0.8) * s * (1.0 - rift * 0.6) * soft;
        return col;
      }
    `,
    /* glsl */ `
      float shore = -0.04;
      float y = q.y - shore;
      float land = 0.030 + 0.034 * wave(clamp(q.x / (2.0 * uAspect) + 0.5, 0.0, 1.0)) + 0.050 * fbm(vec3(q.x * 2.3, 1.0, 0.0)) + 0.006 * noise(vec3(q.x * 70.0, 3.0, 0.0));
      if (y > 0.0) {
        col = mix(vec3(0.0006, 0.0012, 0.0026), heavens(vec2(q.x, y), 1.0), smoothstep(-0.002, 0.002, y - land));
      } else {
        float far = 1.0 / (0.045 - y);
        vec2 w = vec2(q.x * far, far);
        float wind = 1.0 - uStill;
        // Wind over water: small steep waves near, a shimmer far off
        vec2 n = vec2(noise(vec3(w * vec2(1.6, 1.3), uT * 0.35)), noise(vec3(w * vec2(1.5, 1.7) + 9.0, uT * 0.32))) - 0.5;
        n += 0.55 * (vec2(noise(vec3(w * vec2(4.1, 3.2), uT * 0.55)), noise(vec3(w * vec2(3.9, 3.6) + 5.0, uT * 0.6))) - 0.5);
        float amp = (0.004 + wind * 0.17) * smoothstep(0.0, 0.5, -y + 0.06);
        vec2 r = vec2(q.x + n.x * amp * 0.9, max(0.0, -y + n.y * amp * 2.2));
        float landR = land + n.y * amp;
        vec3 sky = heavens(r, 1.0 - wind * 0.65);
        col = mix(vec3(0.0006, 0.0012, 0.0026), sky, smoothstep(-0.003 - wind * 0.02, 0.003 + wind * 0.02, r.y - landR));
        col *= mix(0.86, 0.60, smoothstep(0.0, 1.0, -y));
        col += vec3(0.0008, 0.0022, 0.0052);
      }
      // Mist lying along the far shore, breathing
      col += mix(vec3(0.020, 0.055, 0.125), vec3(0.200, 0.095, 0.030), uGold) * exp(-abs(y) * 26.0) * (0.25 + uBreath * 0.45) * (0.5 + fbm(vec3(q.x * 1.6 + uT * 0.01, y * 9.0, 1.0)));
    `
  );
  group.add(view.mesh);
  let still = 0;
  return {
    group, camera: { z: 9 }, center: [0, 0.6], dust: 0,
    update: (f, L, _w, aspect) => {
      view.light(L, aspect);
      const want = smoothstep(0.15, 0.95, clamp(f.stillness, 0, 1));
      still += (want - still) * (L.reset ? 1 : 1 - Math.exp(-L.dt * 0.9));
      view.uniforms.uStill.value = still;
    }
  };
}

/** III-E: the heart as it really is, one band of muscle wound into a double helix, at home between the lungs. */
export function buildGlassHeart(): GlassScene {
  const group = new THREE.Group();
  const heart = createBandHeart(1.3, 14000);
  const chest = buildChest();
  group.add(chest.group, heart.group);
  return {
    group, camera: { z: 7.4, y: 0.25 }, center: [0, 0], dust: 0,
    update: (f, L, _w, aspect) => {
      chest.light(L, aspect);
      chest.group.rotation.y = Math.sin(L.t * 0.11) * 0.16;
      heart.group.rotation.y = Math.sin(L.t * 0.11) * 0.75;
      heart.group.scale.setScalar(1.3 * (1 + (L.breath - 0.5) * 0.04));
      heart.group.position.set(0.12, -0.30, 0);
      heart.update(f, L);
    }
  };
}
