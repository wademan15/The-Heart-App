/** Chamber II as places: the flock, the great eye, and the sea. */

import * as THREE from 'three';
import {
  NOISE_GLSL, WAVE_GLSL, clamp, createWaveStrip, fullView, grains, lightGrains, smoothstep
} from '../livingGlassKit.ts';
import type { GlassScene } from './sceneTypes.ts';

/** II-C: a murmuration. The path it flies is the person's heart rate drawn against its own past. */
export function buildFlock(): GlassScene {
  const group = new THREE.Group();
  const strip = createWaveStrip();
  const flock = grains(
    46000, { uWave: { value: strip.tex }, uLoose: { value: 1 } }, `uniform float uLoose; ${WAVE_GLSL}`,
    /* glsl */ `
      // The flock is one sheet of birds. Its spine is the heart rate, now at the head, older toward the tail
      float u = aRnd.x, v = aRnd.y * 2.0 - 1.0;
      float t = uT * 0.32;
      float body = pow(sin(3.14159 * pow(u, 0.72)), 0.75) * (0.62 + 0.30 * sin(u * 7.0 - t * 1.6)) * (0.88 + uBreath * 0.26);
      float spine = wave(1.0 - u * 0.62);
      // It rolls along its length, and where it turns edge-on the birds crowd into a dark fold
      float roll = u * 5.2 - t * 1.1 + 0.8 * sin(u * 3.0 + t);
      float across = v * body, bow = (1.0 - v * v) * body * 0.45 * sin(u * 4.0 - t * 1.3);
      p = vec3(2.55 - u * 5.1, spine * 0.62 + 0.42 * sin(u * 3.4 - t), 0.5 * cos(u * 2.6 + t * 0.7));
      p.y += across * cos(roll) - bow * sin(roll);
      p.z += across * sin(roll) + bow * cos(roll);
      p.x += 0.35 * across * sin(u * 5.0 + t);
      p += (aRnd.xzw - 0.5) * vec3(0.05, 0.07, 0.07);
      // Out of tune, each bird keeps its own idea of where to go
      vec3 own = vec3(sin(aRnd.z * 91.0 + uT * 0.23), cos(aRnd.w * 77.0 - uT * 0.19), sin(aRnd.x * 383.0 + uT * 0.27));
      p = mix(p, p * 0.75 + own * vec3(2.5, 1.35, 1.2) * (0.25 + aRnd.w * 0.75), uLoose * 0.80);
      float surge = 0.0;
      for (int i = 0; i < 5; i++) { float d = u * 3.4 - uAges[i] * 1.2; surge += exp(-d * d * 9.0) * exp(-uAges[i] * 0.4); }
      size = 0.24 + aRnd.w * aRnd.w * 0.34;
      vColor = mix(mix(SAPPHIRE, ICE, 0.35 + surge * 0.6), mix(MOLTEN, CHAMPAGNE, 0.30 + surge * 0.7), uGold);
      vAlpha = 0.20 + surge * 0.34;
    `
  );
  // Looking straight up into evening: high thin cloud, lit from somewhere below the edge of the world
  const dusk = fullView(
    {}, '', /* glsl */ `
      float up = q.y * 0.5 + 0.5;
      // Cloud drawn out in long combed streets
      vec2 c = vec2(q.x * 0.8 + q.y * 0.55, q.y * 2.3 - q.x * 0.35);
      float bank = fbm(vec3(c * vec2(0.9, 1.5) + vec2(uT * 0.010, 0.0), uT * 0.006));
      float g = smoothstep(0.0, 0.50, uGold * 1.65 - up * 1.10 - abs(q.x - 0.7) * 0.10 + (bank - 0.5) * 0.25);
      vec3 low = kindle(vec3(0.020, 0.095, 0.260), vec3(0.560, 0.200, 0.036), g);
      col = mix(low, vec3(0.0016, 0.0050, 0.0170), smoothstep(-0.10, 0.95, up)) * (0.46 + uBreath * 0.08);
      float comb = fbm(vec3(c * vec2(2.4, 9.0) + bank * 2.0, 3.0));
      float cloud = smoothstep(0.42, 0.78, bank * 0.75 + comb * 0.35);
      col += low * cloud * (0.22 + comb * 0.42) * smoothstep(1.05, 0.10, up);
      col += vec3(0.75, 0.86, 1.05) * stars(q) * smoothstep(0.35, 0.9, up) * (1.0 - cloud) * 0.6;
    `
  );
  group.add(dusk.mesh, flock.points);
  return {
    group, camera: { z: 7.6 }, center: [0, 0], dust: 0,
    update: (_f, L, _w, aspect) => {
      dusk.light(L, aspect);
      strip.update(L);
      lightGrains(flock.uniforms, L);
      flock.uniforms.uLoose.value = 1 - smoothstep(0.1, 0.9, L.goal);
      group.rotation.set(0, Math.sin(L.t * 0.05) * 0.35, 0);
      group.position.y = 0.10;
      group.scale.setScalar(1.22);
    }
  };
}

/** II-D: a living eye, close enough to fall into. Its five zones are five time scales of the rhythm. */
export function buildGreatEye(): GlassScene {
  const group = new THREE.Group();
  const scales = new Array<number>(5).fill(0.6);
  const view = fullView(
    { uScale: { value: scales } }, 'uniform float uScale[5];',
    /* glsl */ `
      q *= 0.62;
      q += vec2(sin(uT * 0.11), cos(uT * 0.13)) * 0.012;
      float r = length(q);
      vec2 dir = q / max(r, 1e-4);
      float ang = atan(q.y, q.x) / 6.28318 + 0.5;
      float seam = smoothstep(0.90, 1.0, ang);
      float beat = mix(wave(min(1.0, ang / 0.9)), wave(0.0), seam);
      float pupil = 0.17 + uBreath * 0.085 + fbm(vec3(dir * 3.0, uT * 0.05)) * 0.018;
      float rim = 0.93;
      float s = clamp((r - pupil) / (rim - pupil), 0.0, 1.0);
      int zone = int(min(4.0, s * 5.0));
      float alive = uScale[zone];
      // Fibres run from the pupil outward and pull tighter as it opens
      float bend = (fbm(vec3(dir * 2.4, s * 1.8)) - 0.45) * 0.34;
      vec2 fd = mat2(cos(bend * s), sin(bend * s), -sin(bend * s), cos(bend * s)) * dir;
      float coarse = noise(vec3(fd * 17.0, s * 1.6 + 4.0));
      float fine = noise(vec3(fd * 46.0, s * 2.4));
      float hair = noise(vec3(fd * 105.0, s * 3.2 + 9.0));
      float fibre = (0.25 + 0.75 * coarse) * (pow(fine, 2.4) * 0.80 + pow(hair, 2.6) * 0.75);
      float crypt = smoothstep(0.50, 0.72, fbm(vec3(dir * 5.2, s * 4.6 + 2.0))) * smoothstep(0.12, 0.35, s) * smoothstep(0.95, 0.6, s);
      fibre *= 1.0 - crypt * 0.75;
      // The collarette, the bright ruffled ring, is the heart rate itself
      float ruff = 0.27 + beat * 0.060 + (coarse - 0.5) * 0.045;
      float collar = exp(-pow((s - ruff) / 0.040, 2.0));
      float inner = smoothstep(ruff + 0.05, ruff - 0.05, s);
      float glow = 0.0;
      for (int i = 0; i < 5; i++) { float d = s - uAges[i] * 0.62; glow += exp(-d * d * 70.0) * exp(-uAges[i] * 0.55); }
      float spread = smoothstep(s * 0.95 - 0.16, s * 0.95 + 0.16, uGold * 1.12 - 0.02 + (coarse - 0.5) * 0.22) * smoothstep(0.02, 0.15, uGold);
      vec3 deep = mix(vec3(0.003, 0.040, 0.150), vec3(0.130, 0.032, 0.002), spread);
      vec3 body = mix(vec3(0.030, 0.300, 0.820), vec3(1.050, 0.390, 0.030), spread);
      vec3 hot = mix(vec3(0.550, 0.880, 1.300), vec3(1.650, 1.060, 0.360), spread);
      col = deep * (0.6 + coarse) + body * fibre * (0.62 + alive * 0.45) + hot * pow(fibre, 2.4) * (0.35 + alive * 0.35);
      col += hot * collar * fibre * 0.80 + body * inner * fibre * 0.35;
      col += hot * glow * fibre * 0.85;
      col *= smoothstep(0.0, 0.055, s);
      col *= mix(1.0, 0.10, smoothstep(0.80, 1.0, s));
      float outside = smoothstep(rim - 0.01, rim + 0.05, r);
      col = mix(col, body * 0.030 * exp(-(r - rim) * 3.2), outside);
      // Deep in the pupil, the heart
      float spark = exp(-r * r * 2600.0) + exp(-r * r * 420.0) * 0.05;
      col += mix(vec3(0.5, 0.85, 1.3), vec3(1.6, 1.0, 0.35), uGold) * spark * (0.5 + uPulse * 0.8);
      col *= 0.92 + uBreath * 0.16;
    `
  );
  group.add(view.mesh);
  return {
    group, camera: { z: 9 }, center: [0, 0], dust: 0,
    update: (f, L, _w, aspect) => {
      view.light(L, aspect);
      for (let i = 0; i < 5; i++) scales[i] = clamp(f.mdeScales[i] ?? 0.6, 0, 1);
    }
  };
}

/** How far out the water is drawn. */
const SEA_REACH = 46;

/** II-E: the sea. Frozen when the rhythm is rigid, storm when it is scattered, one long swell when it is alive. */
export function buildSea(): GlassScene {
  const group = new THREE.Group();
  const sky = fullView(
    { uStorm: { value: 0 }, uEdge: { value: 0.17 } }, 'uniform float uStorm, uEdge;',
    /* glsl */ `
      float y = q.y - uEdge;
      float gone = smoothstep(0.0, 1.0, uGold * 2.2 - length(vec2(q.x * 0.62, y * 1.4)));
      vec3 night = vec3(0.004, 0.010, 0.026), dusk = kindle(vec3(0.015, 0.085, 0.230), vec3(0.420, 0.130, 0.018), gone);
      col = mix(dusk, night, smoothstep(0.0, 0.62, y));
      float cloud = fbm(vec3(q.x * 1.1 + uT * 0.012, y * 4.6, uT * 0.01));
      col *= 1.0 - smoothstep(0.42, 0.72, cloud) * (0.35 + uStorm * 0.5) * smoothstep(0.02, 0.3, y);
      vec2 sun = vec2(q.x, y - 0.03 - uGold * 0.10);
      float d = length(sun);
      vec3 light = mix(vec3(0.42, 0.72, 1.15), vec3(1.70, 0.92, 0.26), smoothstep(0.05, 0.45, uGold));
      col += light * (exp(-d * d * 1500.0) * 0.0 + smoothstep(0.074, 0.066, d) * (0.75 + uGold * 1.1) + exp(-d * 6.5) * (0.12 + uGold * 0.40) + exp(-abs(y) * 16.0) * exp(-abs(q.x) * 0.9) * (0.10 + uGold * 0.25));
      col += vec3(0.7, 0.85, 1.1) * stars(q) * smoothstep(0.18, 0.6, y) * (0.5 - uGold * 0.2) * (1.0 - uStorm * 0.6);
      col *= 0.94 + uBreath * 0.12;
    `
  );
  group.add(sky.mesh);
  // The sky starts exactly where the water ends
  const rim = new THREE.Vector3();
  sky.mesh.onBeforeRender = (_r, _s, camera) => {
    sky.uniforms.uEdge.value = rim.set(0, 0, camera.position.z - SEA_REACH).project(camera).y;
  };
  const strip = createWaveStrip();
  const uniforms: Record<string, THREE.IUniform> = {
    uT: { value: 0 }, uGold: { value: 0 }, uBreath: { value: 0.5 }, uStorm: { value: 0 }, uIce: { value: 0 }, uAlive: { value: 0 },
    uPulse: { value: 0 }, uWave: { value: strip.tex }, uAges: { value: [99, 99, 99, 99, 99] }
  };
  const FIELD = /* glsl */ `
    uniform float uT, uGold, uBreath, uStorm, uIce, uAlive, uPulse; uniform float uAges[5];
    ${WAVE_GLSL}
    // The swell is the heart rate: the wave under you is now, the ones far out are your last breaths
    float sea(vec2 p) {
      float far = clamp(-p.y / 26.0, 0.0, 1.0);
      float roll = wave(1.0 - far * 0.92 + 0.030 * sin(p.x * 0.22 + 0.6) + 0.012 * sin(p.x * 0.61)) * (0.17 + uAlive * 0.10);
      float h = roll * (1.0 - uIce * 0.9);
      float t = uT * 0.75;
      float chop = 0.0, amp = 0.17, k = 0.85, a = 0.4;
      vec2 w = p;
      for (int i = 0; i < 6; i++) {
        vec2 d = vec2(cos(a), sin(a));
        float s = sin(dot(w, d) * k + t * sqrt(k) * 1.5);
        // Rounded backs with a soft crest, not folded paper
        chop += (1.0 - sqrt(s * s + 0.05 + 0.10 * float(i))) * amp;
        w += d * s * amp * 0.55;
        amp *= 0.60; k *= 1.72; a += 2.17;
      }
      h += chop * (0.10 + uStorm * 1.65) * (1.0 - uIce);
      vec2 g = fract(p * 0.55 + vec2(floor(p.y * 0.55) * 0.5, 0.0)) - 0.5;
      h += uIce * (0.06 - 0.30 * max(abs(g.x), abs(g.y)) * 0.25);
      return h;
    }
  `;
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1, 220, 200),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        varying vec3 vW; ${FIELD}
        void main() {
          // The sheet starts right under the viewer, wherever they stand, so its near edge is never in view
          float near = cameraPosition.z - 0.7, z = near - pow(uv.y, 2.3) * ${SEA_REACH.toFixed(1)};
          vec3 w = vec3((uv.x - 0.5) * (9.0 + (near - z) * 2.6), 0.0, z);
          w.y = sea(w.xz) * smoothstep(30.0, 9.0, near - z);
          w.y = min(w.y, cameraPosition.y - 0.45); // no wave ever rises over the eye
          vW = w;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vW; ${FIELD} ${NOISE_GLSL}
        void main() {
          vec2 p = vW.xz;
          float dist = length(vW - cameraPosition);
          float e = 0.018 + dist * 0.0045;
          float h = sea(p);
          vec3 n = normalize(vec3(h - sea(p + vec2(e, 0.0)), e, h - sea(p + vec2(0.0, e))));
          float ripple = (1.0 - uIce) * exp(-dist * 0.13);
          n.xz += ripple * 0.055 * vec2(sin(p.x * 13.0 + p.y * 7.0 + uT * 1.9) + sin(p.x * 23.0 - p.y * 17.0 - uT * 2.3), cos(p.y * 15.0 - p.x * 5.0 + uT * 1.7) + cos(p.y * 29.0 + p.x * 11.0 + uT * 2.6));
          n = normalize(n);
          vec3 v = normalize(vW - cameraPosition);
          float nv = clamp(-dot(v, n), 0.0, 1.0);
          float fres = 0.03 + 0.97 * pow(1.0 - nv, 5.0);
          vec3 r = reflect(v, n); r.y = abs(r.y);
          float g = smoothstep(0.0, 0.55, uGold * 1.75 - abs(p.x) / max(1.0, dist) * 1.7);
          vec3 dusk = kindle(vec3(0.018, 0.105, 0.280), vec3(0.520, 0.170, 0.024), g);
          vec3 sky = mix(dusk, vec3(0.004, 0.010, 0.026), smoothstep(0.0, 0.42, r.y));
          vec3 sun = normalize(vec3(0.0, 0.055 + uGold * 0.05, -1.0));
          vec3 light = mix(vec3(0.42, 0.72, 1.15), vec3(1.75, 0.90, 0.22), g);
          float glint = pow(max(dot(r, sun), 0.0), 260.0) * 2.6 + pow(max(dot(r, sun), 0.0), 26.0) * 0.30;
          vec3 deep = mix(vec3(0.001, 0.012, 0.034), vec3(0.020, 0.008, 0.006), g);
          // Light shines through the thin top of each wave
          float crest = smoothstep(0.05, 0.62, h) * pow(clamp(dot(v, vec3(0.0, 0.0, -1.0)), 0.0, 1.0), 2.0);
          vec3 through = mix(vec3(0.010, 0.220, 0.420), vec3(0.720, 0.250, 0.020), g);
          vec3 c = deep + through * crest * (0.22 + uBreath * 0.16) * (1.0 - uIce) + sky * fres + light * glint * (0.45 + uGold * 0.85);
          float foam = smoothstep(0.24, 0.52, h - 0.10) * uStorm * (0.5 + 0.5 * sin(p.x * 19.0 + sin(p.y * 23.0) * 2.0));
          c += vec3(0.30, 0.44, 0.62) * foam * 0.30;
          vec2 plate = fract(p * 0.55 + vec2(floor(p.y * 0.55) * 0.5, 0.0)) - 0.5;
          float crack = smoothstep(0.455, 0.5, max(abs(plate.x), abs(plate.y)));
          c = mix(c, vec3(0.045, 0.110, 0.190) + sky * 0.7 + light * glint * 0.4 + vec3(0.15, 0.55, 1.0) * crack * 0.5, uIce);
          // Each beat leaves you as a line of light on the water
          float reach = length(p - vec2(0.0, 3.2));
          for (int i = 0; i < 5; i++) { float d = reach - uAges[i] * 3.4; c += light * exp(-d * d * 3.5) * exp(-uAges[i] * 0.75) * (0.05 + pow(1.0 - nv, 3.0) * 0.20); }
          c = mix(c, dusk * 0.62, smoothstep(16.0, 46.0, dist));
          gl_FragColor = vec4(c, 1.0);
        }
      `
    })
  );
  water.frustumCulled = false;
  water.renderOrder = -5;
  group.add(water);
  return {
    group, camera: { z: 6.4, y: 1.5, lookY: 0.83, fov: 46, hold: true }, center: [0, 0.8], dust: 0,
    update: (f, L, _w, aspect) => {
      const alive = smoothstep(0.15, 0.85, L.goal);
      const rigid = smoothstep(1.12, 1.4, f.alphaT) * (1 - alive);
      strip.update(L);
      sky.light(L, aspect);
      const u = uniforms;
      u.uT.value = L.t; u.uGold.value = L.gold; u.uBreath.value = L.breath; u.uPulse.value = L.pulse;
      const k = L.reset ? 1 : 1 - Math.exp(-L.dt * 0.6);
      u.uAlive.value += (alive - u.uAlive.value) * k;
      u.uIce.value += (rigid - u.uIce.value) * k;
      u.uStorm.value += ((1 - alive) * (1 - rigid) - u.uStorm.value) * k;
      sky.uniforms.uStorm.value = u.uStorm.value;
      for (let i = 0; i < 5; i++) u.uAges.value[i] = L.beatAges[i];
    }
  };
}
