/** V-C: two flames. Yours burns; the other waits unlit until someone joins you. In step, they lean in and burn as one. */

import * as THREE from 'three';
import { partnerPresence } from '../renderers/renderChamber5Peace.ts';
import { fullView, mix, smoothstep } from '../livingGlassKit.ts';
import type { GlassScene } from './sceneTypes.ts';

export function buildTwoFlames(): GlassScene {
  const group = new THREE.Group();
  const view = fullView(
    { uHere: { value: 0 }, uLock: { value: 0 }, uApart: { value: 0.6 } },
    /* glsl */ `
      uniform float uHere, uLock, uApart;
      const float TOP = -0.30;
      // How deep inside a flame this point is: 0 outside, 1 along its core. t is its height, 0 at the wick
      vec2 flame(vec2 p, float tall, float lean, float seed) {
        float t = p.y / tall;
        if (t < -0.06 || t > 0.995) return vec2(0.0);
        float tt = clamp(t, 0.0, 1.2);
        float air = (noise(vec3(p.y * 3.2 - uT * 0.85, seed, uT * 0.22)) - 0.5) * 0.055 + (noise(vec3(p.y * 8.0 - uT * 1.5, seed + 4.0, 0.0)) - 0.5) * 0.014;
        float x = p.x - lean * tt * tt - air * tt * 1.6;
        float half_ = tall * 0.170 * pow(max(0.0, tt + 0.055), 0.50) * pow(max(0.0, 1.0 - tt), 0.86) * 1.75;
        float in_ = 1.0 - abs(x) / max(0.0004, half_);
        return vec2(clamp(in_, 0.0, 1.0) * smoothstep(-0.055, 0.02, t), tt);
      }
      vec3 burn(vec2 f, float gold) {
        float a = f.x, t = f.y;
        // A candle is blue at the foot, dark around the wick, and bright above
        float skin = smoothstep(0.0, 0.34, a), core = smoothstep(0.18, 0.95, a);
        vec3 blue = vec3(0.045, 0.240, 1.000), ice = vec3(0.620, 0.930, 1.500), amber = vec3(1.500, 0.520, 0.050), cream = vec3(1.950, 1.460, 0.720);
        vec3 edge = mix(blue, amber, gold), mid = mix(ice, cream, gold);
        float body = smoothstep(0.02, 0.36, t);
        vec3 c = mix(blue * 0.55, mix(edge, mid, core), body) * skin;
        c *= 1.0 - 0.72 * exp(-pow((t - 0.10) / 0.10, 2.0)) * smoothstep(0.35, 1.0, a);
        return c * mix(0.74, 0.46, smoothstep(0.50, 1.00, t));
      }
      vec3 candle(vec2 p, float lit, vec3 glow, float seed) {
        float w = 0.082 + 0.004 * noise(vec3(p.y * 12.0, seed, 0.0));
        float lip = TOP + 0.012 * pow(p.x / w, 2.0) + 0.004 * sin(p.x * 60.0 + seed);
        float in_ = smoothstep(w + 0.003, w - 0.003, abs(p.x)) * smoothstep(lip + 0.004, lip - 0.004, p.y);
        float round_ = sqrt(max(0.0, 1.0 - pow(p.x / w, 2.0)));
        float depth = lip - p.y;
        // Wax takes the light in and gives it back from inside
        vec3 c = vec3(0.0040, 0.0060, 0.0110) * round_ + glow * lit * (exp(-depth * 5.5) * (0.26 + 0.34 * round_) + 0.015);
        c += vec3(0.010, 0.018, 0.034) * pow(1.0 - round_, 2.0);
        return c * in_;
      }
      float waxMask(vec2 p) { return smoothstep(0.086, 0.080, abs(p.x)) * smoothstep(TOP + 0.010, TOP, p.y); }
      vec3 scene(vec2 p) {
        float mine = 0.50 * (0.94 + uBreath * 0.10 + uPulse * 0.055), theirs = 0.50 * uHere * (0.94 + uBreath * 0.08 + uPulse * 0.055 * uLock);
        vec2 a = p - vec2(-uApart, TOP + 0.030), b = p - vec2(uApart, TOP + 0.030);
        float lean = uLock * uApart * 1.02;
        float gold1 = smoothstep(0.0, 0.7, uGold * 1.5 - clamp(a.y / 0.5, 0.0, 1.0) * 0.5), gold2 = smoothstep(0.1, 0.8, min(uGold, uLock) * 1.5 - clamp(b.y / 0.5, 0.0, 1.0) * 0.5);
        vec3 tone1 = kindle(vec3(0.10, 0.38, 1.10), vec3(1.45, 0.62, 0.14), smoothstep(0.15, 0.75, uGold)), tone2 = kindle(vec3(0.10, 0.38, 1.10), vec3(1.45, 0.62, 0.14), smoothstep(0.25, 0.85, min(uGold, uLock)));
        // The air around each flame, and the room it lights
        vec2 h1 = p - vec2(-uApart + lean * 0.35, TOP + 0.24), h2 = p - vec2(uApart - lean * 0.35, TOP + 0.24);
        float d1 = length(h1), d2 = length(h2);
        float grain = 0.75 + 0.5 * fbm(vec3(p * 2.0, 3.0));
        vec3 c = vec3(0.0010, 0.0018, 0.0040);
        c += tone1 * (exp(-d1 * 5.5) * 0.36 + exp(-d1 * 1.7) * 0.060 * grain) * (0.90 + uPulse * 0.16);
        c += tone2 * uHere * (exp(-d2 * 5.5) * 0.36 + exp(-d2 * 1.7) * 0.060 * grain) * (0.90 + uPulse * 0.16 * uLock);
        vec2 pa = p - vec2(-uApart, 0.0), pb = p - vec2(uApart, 0.0);
        c = mix(c, candle(pa, 1.0, tone1, 1.0) + tone2 * uHere * 0.02, waxMask(pa));
        c = mix(c, candle(pb, uHere, tone2, 5.0) + tone1 * 0.030 * smoothstep(0.09, -0.09, pb.x), waxMask(pb));
        for (int i = 0; i < 2; i++) {
          vec2 w = i == 0 ? pa : pb;
          float wick = smoothstep(0.0055, 0.0030, abs(w.x - 0.006 * sin(w.y * 40.0))) * step(TOP - 0.004, w.y) * smoothstep(TOP + 0.062, TOP + 0.056, w.y);
          c = mix(c, vec3(0.004, 0.005, 0.008) + (i == 0 ? tone1 : tone2 * uHere + tone1 * 0.05) * 0.12, wick);
        }
        vec2 fa = flame(a, mine * (1.0 + uLock * 0.12), lean, 1.0), fb = flame(b, max(0.001, theirs * (1.0 + uLock * 0.12)), -lean, 7.0);
        c += burn(fa, gold1);
        if (uHere > 0.02) c += burn(fb, gold2) * smoothstep(0.0, 0.3, uHere);
        return c;
      }
    `,
    /* glsl */ `
      q /= min(1.0, uAspect * 0.95);
      float table = -0.74;
      if (q.y > table) col = scene(q);
      else {
        // Dark polished wood keeps a long, soft copy
        float d = table - q.y;
        float ripple = (noise(vec3(q.x * 5.0, q.y * 60.0, 0.0)) - 0.5) * 0.020 * (0.3 + d * 4.0);
        vec3 m = scene(vec2(q.x + ripple, table + d * 1.15)) + scene(vec2(q.x - ripple * 1.7, table + d * 1.25));
        float wood = 0.75 + 0.5 * fbm(vec3(q.x * 1.6, q.y * 24.0, 5.0));
        col = m * 0.17 * wood * exp(-d * 2.4) + vec3(0.0008, 0.0013, 0.0028);
      }
    `
  );
  group.add(view.mesh);
  let lock = 0;
  return {
    group, camera: { z: 9 }, center: [0, 0], dust: 0,
    update: (f, L, _w, aspect) => {
      view.light(L, aspect);
      const want = smoothstep(0.25, 0.9, f.dyadicPlv);
      lock += (want - lock) * (L.reset ? 1 : 1 - Math.exp(-L.dt * 0.9));
      view.uniforms.uLock.value = lock;
      view.uniforms.uHere.value = partnerPresence(f.dyadicPlv);
      view.uniforms.uApart.value = mix(0.52, 0.155, lock);
    }
  };
}
