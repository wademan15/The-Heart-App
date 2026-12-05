/**
 * Shared Museum-Grade Smoked Blown-Glass & Molten-Gold 3D Shader Kit (Pass 4)
 * Precision-matched against all 5 approved Chamber I Concept 1 mockups:
 *  - Razor-smooth anti-aliased Venetian double-wall blown glass (zero grazing stippling)
 *  - High-contrast liquid-metal internal veins (sculpted dark bronze/cobalt troughs + blazing 24k gold/ice crests)
 *  - Seamless C-infinity periodic comet wakes
 *  - Infinite-resolution ultra-fine layered blown-glass wave strata for Look I-D Canyon
 *  - Dedicated incandescent fiber-optic river stream shader for Look I-D
 */

import * as THREE from 'three';

/**
 * Museum-Grade Double-Wall Smoked Blown-Glass Outer Shell (FrontSide).
 */
export function createSmokedGlassTubeMaterial(opts?: {
  causticTint?: THREE.Color;
  causticStrength?: number;
  baseAlpha?: number;
  rimBoost?: number;
  stripBoost?: number;
  useVertexGold?: boolean;
  useWallAlpha?: boolean;
}): THREE.ShaderMaterial {
  const causticTint = opts?.causticTint ?? new THREE.Color(0x0a5ea8);
  return new THREE.ShaderMaterial({
    uniforms: {
      uCausticTint: { value: causticTint },
      uCausticStrength: { value: opts?.causticStrength ?? 0.34 },
      uBaseAlpha: { value: opts?.baseAlpha ?? 0.03 },
      uRimBoost: { value: opts?.rimBoost ?? 1.0 },
      uStripBoost: { value: opts?.stripBoost ?? 1.0 },
      uGoldMix: { value: 0.0 },
      uUseVertexGold: { value: opts?.useVertexGold ? 1.0 : 0.0 },
      uUseWallAlpha: { value: opts?.useWallAlpha ? 1.0 : 0.0 },
      uPulse: { value: 0.4 }
    },
    vertexShader: /* glsl */ `
      attribute float aGoldHist;
      attribute float aWallAlpha;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vGoldHist;
      varying float vWallAlpha;
      void main() {
        vUv = uv;
        vGoldHist = aGoldHist;
        vWallAlpha = aWallAlpha;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vec4 mvPos = viewMatrix * worldPos;
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uCausticTint;
      uniform float uCausticStrength;
      uniform float uBaseAlpha;
      uniform float uRimBoost;
      uniform float uStripBoost;
      uniform float uGoldMix;
      uniform float uUseVertexGold;
      uniform float uUseWallAlpha;
      uniform float uPulse;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vGoldHist;
      varying float vWallAlpha;

      float studioStrip(vec3 R, float cx, float cy, float halfW, float halfH, float soft) {
        float dx = abs(R.x - cx);
        float dy = abs(R.y - cy);
        float bx = 1.0 - smoothstep(halfW - soft, halfW + soft, dx);
        float by = 1.0 - smoothstep(halfH - soft, halfH + soft, dy);
        float frontFacing = smoothstep(-0.20, 0.25, R.z);
        return bx * by * frontFacing;
      }

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);

        // Silky anti-aliased silhouette rolloff -> ZERO dotted grazing pixel stippling!
        float aaEdge = smoothstep(0.085, 0.28, ndotv);
        float fresnelMid   = pow(1.0 - ndotv, 3.0) * smoothstep(0.05, 0.20, ndotv);
        float fresnelRim   = pow(1.0 - ndotv, 4.6) * aaEdge;
        float fresnelRazor = pow(1.0 - ndotv, 8.0) * aaEdge;

        // Thick blown-crystal secondary inner-wall refraction ribbon
        float innerWallBand = exp(-pow((ndotv - 0.52) / 0.068, 2.0)) * 0.48;

        vec3 R = reflect(-V, N);

        // Crisp Venetian studio softbox highlight arcs
        float topArc    = studioStrip(R, 0.00, 0.74, 0.78, 0.070, 0.035);
        float topHot    = studioStrip(R, 0.00, 0.75, 0.68, 0.026, 0.015);
        float botArc    = studioStrip(R, 0.00, -0.76, 0.72, 0.060, 0.032);
        float leftArc   = studioStrip(R, -0.75, 0.10, 0.068, 0.74, 0.032);
        float leftHot   = studioStrip(R, -0.76, 0.12, 0.026, 0.64, 0.015);
        float rightArc  = studioStrip(R, 0.75, 0.06, 0.064, 0.70, 0.030);
        float rightHot  = studioStrip(R, 0.76, 0.08, 0.024, 0.60, 0.015);
        float diagArc1  = studioStrip(R, -0.54, 0.54, 0.18, 0.052, 0.030) * 0.68;
        float diagArc2  = studioStrip(R, 0.54, -0.52, 0.18, 0.052, 0.030) * 0.55;

        float stripBroad = clamp((topArc * 0.70 + botArc * 0.42 + leftArc * 0.65 + rightArc * 0.60 + diagArc1 + diagArc2) * uStripBoost, 0.0, 1.25);
        float stripHot   = clamp((topHot * 1.15 + leftHot * 1.00 + rightHot * 0.92 + diagArc1 * 0.55) * uStripBoost, 0.0, 1.45);

        vec3 jetObsidian = vec3(0.0005, 0.0010, 0.0022);
        vec3 coolSteel   = vec3(0.085, 0.175, 0.30);
        vec3 platinum    = vec3(0.82, 0.91, 1.02);
        vec3 warmGold    = vec3(0.92, 0.34, 0.012);

        float gm = uUseVertexGold > 0.5
          ? clamp(vGoldHist * uGoldMix, 0.0, 1.0)
          : clamp(uGoldMix, 0.0, 1.0);
        vec3 causticCol = mix(uCausticTint, warmGold, gm);

        vec3 col = jetObsidian;
        col += coolSteel * (fresnelRim * 0.85 * uRimBoost + innerWallBand * 0.72 + stripBroad * 0.55);
        col += platinum * (fresnelRazor * 1.20 * uRimBoost + stripHot * 1.05 + innerWallBand * stripBroad * 0.68);
        col += causticCol * (fresnelMid * 0.36 + fresnelRim * 0.64 + innerWallBand * 0.50) * uCausticStrength * (0.86 + uPulse * 0.20);

        float alpha = clamp(
          uBaseAlpha + fresnelMid * 0.14 + fresnelRim * 0.58 * uRimBoost + innerWallBand * 0.26 + stripBroad * 0.28 + stripHot * 0.54,
          0.02,
          0.94
        );
        float wallVis = uUseWallAlpha > 0.5 ? clamp(vWallAlpha, 0.0, 1.0) : 1.0;
        float colFade = smoothstep(0.0, 0.14, wallVis);
        gl_FragColor = vec4(col * colFade, alpha * wallVis);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide
  });
}

/**
 * Smoked-obsidian blown-glass back wall (BackSide) — deep dark crystal depth.
 */
export function createSmokedGlassBackMaterial(opts?: {
  tintHex?: number;
  opacity?: number;
  useWallAlpha?: boolean;
}): THREE.ShaderMaterial {
  const tint = new THREE.Color(opts?.tintHex ?? 0x0b2545);
  return new THREE.ShaderMaterial({
    uniforms: {
      uTint: { value: tint },
      uOpacity: { value: opts?.opacity ?? 0.50 },
      uUseWallAlpha: { value: opts?.useWallAlpha ? 1.0 : 0.0 }
    },
    vertexShader: /* glsl */ `
      attribute float aWallAlpha;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vWallAlpha;
      void main() {
        vWallAlpha = aWallAlpha;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint;
      uniform float uOpacity;
      uniform float uUseWallAlpha;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vWallAlpha;
      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float aa = smoothstep(0.06, 0.22, ndotv);
        float rim = pow(1.0 - ndotv, 3.6) * aa;
        vec3 base = vec3(0.0006, 0.0012, 0.0024);
        vec3 col = base + uTint * rim * 0.48;
        float wallVis = uUseWallAlpha > 0.5 ? clamp(vWallAlpha, 0.0, 1.0) : 1.0;
        float colFade = smoothstep(0.0, 0.14, wallVis);
        gl_FragColor = vec4(col * colFade, clamp((0.10 + rim * 0.46) * uOpacity, 0.0, 0.68) * wallVis);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide
  });
}

/**
 * Dark Smoked-Crystal Sphere Bead Shader (Look I-C harp anchor beads).
 */
export function createCrystalBeadMaterial(accentHex: number, accentStrength = 0.25): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uAccent: { value: new THREE.Color(accentHex) },
      uAccentStr: { value: accentStrength }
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
      uniform vec3 uAccent;
      uniform float uAccentStr;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float rim = pow(1.0 - ndotv, 3.0) * smoothstep(0.04, 0.18, ndotv);

        vec3 L1 = normalize(vec3(-0.42, 0.68, 0.60));
        vec3 H1 = normalize(L1 + V);
        float glint = pow(clamp(dot(N, H1), 0.0, 1.0), 48.0);
        float topArc = pow(clamp(dot(N, L1), 0.0, 1.0), 2.4) * rim;
        float botBounce = pow(clamp(-N.y, 0.0, 1.0), 2.5) * rim;

        vec3 col = vec3(0.001, 0.002, 0.004);
        col += vec3(0.08, 0.14, 0.22) * (rim * 0.72 + topArc * 0.95);
        col += uAccent * (rim * 0.65 + botBounce * 1.6) * uAccentStr;
        col += vec3(0.85, 0.93, 1.05) * glint * 1.05;
        gl_FragColor = vec4(col, 0.82);
      }
    `,
    transparent: true,
    depthWrite: true
  });
}

/**
 * High-Contrast Sculpted Liquid-Gold / Ice-Sapphire Internal Conduit Shader (Pass 4).
 * Uses sharp refractive obsidian striations between blazing liquid-gold/sapphire filaments
 * + optional linear U-range masking (`uMaskMin`, `uMaskMax`) for crisp color separation along open ribbons
 * + C-infinity seamless periodic comet wakes on closed rings & knots!
 */
export function createLiquidCoreMaterial(opts?: {
  palette?: 'gold' | 'sapphire' | 'dual';
  hdrScale?: number;
  fadeEnds?: boolean;
  cometMode?: boolean;
  cometSharpness?: number;
  cometBaseFloor?: number;
  ringBands?: boolean;
  useVertexGold?: boolean;
  useWallAlpha?: boolean;
}): THREE.ShaderMaterial {
  const palMode = opts?.palette === 'sapphire' ? 1.0 : opts?.palette === 'dual' ? 2.0 : 0.0;
  return new THREE.ShaderMaterial({
    uniforms: {
      uPaletteMode: { value: palMode },
      uTime: { value: 0.0 },
      uPulse: { value: 0.45 },
      uHdrScale: { value: opts?.hdrScale ?? 1.0 },
      uFadeEnds: { value: opts?.fadeEnds ? 1.0 : 0.0 },
      uCometMode: { value: opts?.cometMode ? 1.0 : 0.0 },
      uCometSharpness: { value: opts?.cometSharpness ?? 2.6 },
      uCometFloor: { value: opts?.cometBaseFloor ?? 0.04 },
      uHeadU: { value: 0.0 },
      uMaskStart: { value: 0.0 },
      uMaskEnd: { value: 1.0 },
      uRingBands: { value: opts?.ringBands ? 1.0 : 0.0 },
      uGoldBlend: { value: opts?.palette === 'sapphire' ? 0.0 : 1.0 },
      uUseVertexGold: { value: opts?.useVertexGold ? 1.0 : 0.0 },
      uUseWallAlpha: { value: opts?.useWallAlpha ? 1.0 : 0.0 }
    },
    vertexShader: /* glsl */ `
      attribute float aGoldHist;
      attribute float aWallAlpha;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vGoldHist;
      varying float vWallAlpha;
      void main() {
        vUv = uv;
        vGoldHist = aGoldHist;
        vWallAlpha = aWallAlpha;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uPaletteMode;
      uniform float uTime;
      uniform float uPulse;
      uniform float uHdrScale;
      uniform float uFadeEnds;
      uniform float uCometMode;
      uniform float uCometSharpness;
      uniform float uCometFloor;
      uniform float uHeadU;
      uniform float uMaskStart;
      uniform float uMaskEnd;
      uniform float uRingBands;
      uniform float uGoldBlend;
      uniform float uUseVertexGold;
      uniform float uUseWallAlpha;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vGoldHist;
      varying float vWallAlpha;

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);

        float midBody  = pow(ndotv, 1.50);
        float hotSpine = pow(ndotv, 5.2);
        float rimEdge  = pow(1.0 - ndotv, 3.0) * smoothstep(0.04, 0.18, ndotv);

        // High-contrast molten-glass concentric & twisted filament veins (sculptural dark valleys -> bright liquid crests!)
        float wPhase = vUv.y * 18.8495 + sin(vUv.x * 12.5663 - uTime * 0.8) * 1.1;
        float veinA  = pow(0.5 + 0.5 * sin(wPhase), 3.6);
        float veinB  = pow(0.5 + 0.5 * sin(wPhase * 2.0 + vUv.x * 25.1327 + uTime * 1.1), 4.2);
        // Optional crisp concentric dark-glass refraction bands (gives I-B tori true blown-crystal depth!)
        float bandCut = uRingBands > 0.5
          ? (0.08 + 0.92 * pow(0.5 + 0.5 * cos((ndotv * 3.14159) * 3.2), 2.8))
          : 1.0;
        float liquidMix = clamp((0.10 + 0.92 * veinA + 0.42 * veinB) * bandCut, 0.03, 1.35);

        // TRUE LINEAR-sRGB 24k Molten Gold (rich obsidian-bronze troughs -> blazing saturated 24k gold -> champagne glint)
        vec3 gDeep = vec3(0.008, 0.0012, 0.0001);
        vec3 gMid  = vec3(0.56, 0.125, 0.0012);
        vec3 gHi   = vec3(1.18, 0.44, 0.010);
        vec3 gHot  = vec3(1.78, 1.08, 0.22);
        vec3 goldCol = mix(gDeep, gMid, smoothstep(0.06, 0.50, ndotv) * liquidMix);
        goldCol = mix(goldCol, gHi, clamp(midBody * liquidMix, 0.0, 1.0));
        goldCol = mix(goldCol, gHot, clamp(hotSpine * (0.42 + 0.58 * veinA), 0.0, 0.86));
        goldCol += vec3(0.65, 0.18, 0.003) * rimEdge * 0.42;

        // TRUE LINEAR-sRGB Electric Ice-Sapphire Crystal (deep midnight navy -> vivid electric sapphire -> icy white-blue)
        vec3 sDeep = vec3(0.0004, 0.004, 0.020);
        vec3 sMid  = vec3(0.008, 0.15, 0.54);
        vec3 sHi   = vec3(0.14, 0.56, 1.12);
        vec3 sHot  = vec3(0.84, 1.02, 1.48);
        vec3 sapCol = mix(sDeep, sMid, smoothstep(0.06, 0.50, ndotv) * liquidMix);
        sapCol = mix(sapCol, sHi, clamp(midBody * liquidMix, 0.0, 1.0));
        sapCol = mix(sapCol, sHot, clamp(hotSpine * (0.42 + 0.58 * veinA), 0.0, 0.86));
        sapCol += vec3(0.06, 0.34, 0.82) * rimEdge * 0.42;

        // Smooth biofeedback color morph: per-segment past-transmutation or global gold blend!
        float goldFactor = uUseVertexGold > 0.5 ? clamp(vGoldHist, 0.0, 1.0) : clamp(uGoldBlend, 0.0, 1.0);
        vec3 col = uPaletteMode > 0.5 ? sapCol : mix(sapCol, goldCol, goldFactor);

        // SEAMLESS C-infinity periodic comet wake (zero wrap cut seam!)
        float wakeMul = 1.0;
        if (uCometMode > 0.5) {
          float behind = fract(uHeadU - vUv.x);
          float frontSoft = smoothstep(0.0, 0.11, behind);
          float tailDecay = exp(-behind * uCometSharpness);
          float symDist = min(behind, 1.0 - behind);
          float headGlow = exp(-symDist * symDist * 95.0);
          // Secondary quiet harmonic reflection arc opposite the main wake on glass tori!
          float oppDist = abs(behind - 0.56);
          float oppArc = uRingBands > 0.5 ? exp(-oppDist * oppDist * 38.0) * 0.55 : 0.0;
          wakeMul = uCometFloor + 1.05 * tailDecay * frontSoft + 0.62 * headGlow + oppArc;
        }

        // Optional smooth U-range mask (for crisp sapphire-left -> molten-gold-right color choreography on I-A!)
        float rangeMask = 1.0;
        if (uMaskStart > 0.001) rangeMask *= smoothstep(uMaskStart - 0.10, uMaskStart + 0.10, vUv.x);
        if (uMaskEnd < 0.999)   rangeMask *= 1.0 - smoothstep(uMaskEnd - 0.10, uMaskEnd + 0.10, vUv.x);

        float endFade = uFadeEnds > 0.5
          ? smoothstep(0.0, 0.025, vUv.x) * smoothstep(1.0, 0.975, vUv.x)
          : 1.0;

        float hdr = (0.80 + hotSpine * 0.45 + uPulse * 0.12) * uHdrScale * wakeMul * rangeMask;
        float alpha = clamp((0.58 + midBody * 0.36) * endFade * rangeMask * clamp(wakeMul * 1.45, 0.03, 0.96), 0.0, 0.96);
        float wallVis = uUseWallAlpha > 0.5 ? clamp(vWallAlpha, 0.0, 1.0) : 1.0;
        float colFade = smoothstep(0.0, 0.16, wallVis);
        gl_FragColor = vec4(col * hdr * colFade, alpha * wallVis);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide
  });
}

/**
 * Dedicated Additive Incandescent Fiber-Optic Canyon River Stream Shader (Look I-D Pass 6).
 * Blazing luminous molten-gold & electric-cyan fiber-optic light threads with white-hot inner cores!
 */
export function createCanyonRiverMaterial(isGold: boolean, hdrBoost = 2.65): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uIsGold: { value: isGold ? 1.0 : 0.0 },
      uTime: { value: 0.0 },
      uHdr: { value: hdrBoost }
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
      uniform float uIsGold;
      uniform float uTime;
      uniform float uHdr;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        float ndotv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
        float softFalloff = pow(ndotv, 1.25);
        float hotCore     = pow(ndotv, 3.2);
        float flowPulse   = 0.84 + 0.16 * sin(vUv.x * 54.0 - uTime * 4.2);

        float gMix = clamp(uIsGold, 0.0, 1.0);
        vec3 auraC = mix(vec3(0.03, 0.56, 1.15), vec3(0.95, 0.40, 0.018), gMix);
        vec3 coreC = mix(vec3(1.55, 2.05, 2.45), vec3(2.45, 1.95, 1.05), gMix);
        vec3 col = mix(auraC, coreC, hotCore);

        float farFade = 1.0 - smoothstep(0.84, 1.0, vUv.x);
        gl_FragColor = vec4(col * uHdr * flowPulse * softFalloff * farFade, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide
  });
}

/**
 * Sculptural 3D Fluted Blown-Glass Standing-Wave Ribbon Shader (Look I-C — Pass 4).
 */
export function createHarpRibbonMaterial(isGold: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uIsGold: { value: isGold ? 1.0 : 0.0 },
      uTime: { value: 0.0 },
      uPulse: { value: 0.45 },
      uEnergy: { value: 0.85 }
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
      uniform float uIsGold;
      uniform float uTime;
      uniform float uPulse;
      uniform float uEnergy;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 2.0);

        float fPhase = vUv.y * 18.849 + vUv.x * 14.0 - uTime * 0.9;
        float ridgeA = pow(0.5 + 0.5 * sin(fPhase), 2.8);
        float ridgeB = pow(0.5 + 0.5 * sin(fPhase * 2.1 - vUv.x * 22.0), 3.4);

        vec3 L1 = normalize(vec3(-0.68, 0.48, 0.56));
        vec3 L2 = normalize(vec3(0.68, -0.25, 0.62));
        vec3 H1 = normalize(L1 + V);
        vec3 H2 = normalize(L2 + V);
        float spec1 = pow(clamp(abs(dot(N, H1)), 0.0, 1.0), 36.0);
        float spec2 = pow(clamp(abs(dot(N, H2)), 0.0, 1.0), 22.0);
        float diff  = clamp(abs(dot(N, L1)) * 0.58 + abs(dot(N, L2)) * 0.42, 0.0, 1.0);

        float widthEdge = pow(abs(vUv.y * 2.0 - 1.0), 3.4);

        vec3 col;
        float alpha;
        float endTaper = smoothstep(0.0, 0.02, vUv.x) * smoothstep(1.0, 0.98, vUv.x);

        if (uIsGold > 0.5) {
          vec3 gDeep = vec3(0.012, 0.002, 0.0001);
          vec3 gMid  = vec3(0.45, 0.12, 0.003);
          vec3 gHi   = vec3(1.12, 0.52, 0.024);
          vec3 gSpec = vec3(1.70, 1.28, 0.48);
          float tone = clamp(diff * 0.48 + ridgeA * 0.58 + ridgeB * 0.25, 0.0, 1.15);
          col = mix(gDeep, gMid, smoothstep(0.08, 0.52, tone));
          col = mix(col, gHi, smoothstep(0.48, 1.02, tone));
          col += gSpec * (spec1 * 1.00 + spec2 * 0.48 + fresnel * 0.52 + widthEdge * 0.65);
          alpha = clamp((0.68 + fresnel * 0.28 + widthEdge * 0.24) * endTaper, 0.0, 0.98);
        } else {
          vec3 sDeep = vec3(0.002, 0.012, 0.044);
          vec3 sMid  = vec3(0.032, 0.155, 0.46);
          vec3 sHi   = vec3(0.32, 0.66, 1.12);
          vec3 sSpec = vec3(1.05, 1.18, 1.48);
          float tone = clamp(diff * 0.36 + ridgeA * 0.46 + ridgeB * 0.22, 0.0, 1.10);
          col = mix(sDeep, sMid, smoothstep(0.08, 0.55, tone));
          col = mix(col, sHi, smoothstep(0.52, 1.02, tone));
          col += sSpec * (spec1 * 1.10 + spec2 * 0.52 + fresnel * 0.90 + widthEdge * 0.92);
          alpha = clamp((0.34 + fresnel * 0.56 + widthEdge * 0.48 + ridgeA * 0.20) * endTaper, 0.0, 0.96);
        }

        // Warm champagne kiss illumination on inner center belly facing the vertical light blade!
        float midWarm = exp(-vLocalPos.y * vLocalPos.y * 2.2) * (0.28 + uPulse * 0.16);
        col += vec3(1.05, 0.72, 0.24) * midWarm * (uIsGold > 0.5 ? 0.28 : 0.18);

        gl_FragColor = vec4(col * (0.76 + uEnergy * 0.14), alpha);
      }
    `,
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide
  });
}

/**
 * Live Oscillating HRV Frequency Filament Material (Look I-C outer 10 spectral strings).
 * Vibrates in a standing wave and brightens in luminous electric sapphire-cyan whenever
 * stress or non-resonant HRV frequencies carry power in that string's Hz bin!
 */
export function createHarpOuterStringMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uEnergy: { value: 0.12 },
      uFreqSeed: { value: 1.0 }
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uEnergy;
      uniform float uFreqSeed;
      varying vec2 vUv;
      varying float vDisp;
      void main() {
        vUv = uv;
        // Standing wave envelope pinned cleanly at top (uv.y=1) & bottom (uv.y=0) crystal anchor beads!
        float env = sin(uv.y * 3.14159265);
        float harmonic = sin(uv.y * 3.14159265 * (2.0 + floor(mod(uFreqSeed, 3.0))));
        float wave = sin(uTime * (6.5 + uFreqSeed * 1.4) + uFreqSeed * 2.1);
        float dispX = env * harmonic * wave * (0.012 + uEnergy * 0.14);
        vDisp = abs(dispX);
        vec3 p = position;
        p.x += dispX;
        // Slightly thicken luminous filament belly when carrying active HRV band power
        p.x += (p.x - position.x) * 0.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uEnergy;
      varying vec2 vUv;
      varying float vDisp;
      void main() {
        float midGlow = sin(vUv.y * 3.14159265);
        vec3 quietCol = vec3(0.018, 0.055, 0.135);
        vec3 activeCol = vec3(0.14, 0.62, 1.15);
        vec3 hotCol = vec3(0.75, 0.94, 1.35);
        float act = clamp(uEnergy * 1.15, 0.0, 1.0);
        vec3 col = mix(quietCol, activeCol, act * (0.45 + 0.55 * midGlow));
        col = mix(col, hotCol, clamp(act * act * midGlow * 0.65, 0.0, 0.8));
        float alpha = clamp(0.55 + act * 0.42, 0.45, 0.96);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false
  });
}

/**
 * 16-Layer Sculpted 3D Smoked Blown-Glass Wave Strata Sheet Shader (Look I-D Pass 7 + Live Breath Tide & Coherence).
 *  - uBreath (0..1) smoothly lifts & widens the obsidian wave tide on inhale and settles it on exhale
 *  - uCoherence (0..1) smooths out choppy stress ripples into glassy serenity & bathes the canyon in liquid gold!
 */
export function createGlassStrataSheetMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uFlowZ: { value: 0.0 },
      uBreath: { value: 0.55 },
      uPulse: { value: 0.45 },
      uCoherence: { value: 0.85 }
    },
    vertexShader: /* glsl */ `
      uniform float uFlowZ;
      uniform float uBreath;
      uniform float uCoherence;
      attribute float aLayerIdx; // 0 (innermost low) .. 1 (outermost tall)
      attribute float aSide;     // -1 left, +1 right
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying float vLayerIdx;
      varying float vCrestH;

      float riverCenterX(float z) {
        float t = clamp((-z - 2.0) / 34.0, 0.0, 1.0);
        float env = smoothstep(0.0, 0.10, t) * (1.0 - smoothstep(0.78, 1.0, t));
        return sin(z * 0.52 + uFlowZ * 0.85) * 1.45 * (0.28 + 0.72 * (1.0 - t)) * (0.45 + 0.55 * env)
             + sin(z * 0.22 + uFlowZ * 0.32) * 0.55 * (1.0 - t);
      }

      float waveCrestY(float z, float layerIdx, float side) {
        float zScroll = z + uFlowZ * 2.2;
        float farAtten = 1.0 - smoothstep(-23.0, -34.5, z);
        float nearEase = 0.56 + 0.44 * smoothstep(2.8, -5.0, z);
        // Live breath tide smoothly lifts the canyon walls on inhale & settles them on exhale!
        float breathLift = 0.84 + uBreath * 0.30;
        float baseH = (0.28 + pow(layerIdx, 1.22) * 3.95) * nearEase * breathLift;
        float ph = layerIdx * 1.15 + side * 0.65;
        float swell = sin(zScroll * 0.30 + ph) * (0.22 + layerIdx * 0.68)
                    + cos(zScroll * 0.60 - ph * 0.85) * (0.10 + layerIdx * 0.26);
        // Low coherence adds choppy higher-frequency wave turbulence; high coherence smooths it to pure glass!
        float chopAmp = (1.0 - clamp(uCoherence, 0.0, 1.0)) * (0.18 + layerIdx * 0.32);
        float chop = sin(zScroll * 1.85 + layerIdx * 7.4) * cos(zScroll * 1.15 - side * 2.2) * chopAmp;
        return max(0.05, (baseH + (swell + chop) * nearEase) * farAtten);
      }

      float waveLatX(float z, float layerIdx, float side) {
        float rcx = riverCenterX(z);
        float zNorm = clamp((-z) / 34.0, 0.0, 1.0);
        float gapHalf = mix(1.92, 0.80, zNorm) + (uBreath - 0.5) * 0.28;
        float zScroll = z + uFlowZ * 2.2;
        float sway = sin(zScroll * 0.26 + layerIdx * 0.95 + side) * (0.14 + layerIdx * 0.16);
        return rcx + side * (gapHalf + pow(layerIdx, 1.14) * 7.2 + sway);
      }

      void main() {
        vUv = uv;
        vLayerIdx = aLayerIdx;

        float z = mix(3.2, -34.5, uv.x);
        float h = waveCrestY(z, aLayerIdx, aSide);
        float xBase = waveLatX(z, aLayerIdx, aSide);

        // Smooth rounded glass-ridge arch profile (graceful rolling obsidian wave crest!)
        float archOut = sin(uv.y * 2.1) * (0.24 + aLayerIdx * 0.18) * aSide;
        float x = xBase + archOut;
        float lipRoll = sin(uv.y * 1.5708);
        float y = h * lipRoll;
        vCrestH = h;

        float eps = 0.25;
        float hNext = waveCrestY(z - eps, aLayerIdx, aSide);
        float xNext = waveLatX(z - eps, aLayerIdx, aSide) + archOut;
        vec3 tanZ = normalize(vec3(xNext - x, (hNext - h) * lipRoll, -eps));
        vec3 tanY = normalize(vec3(aSide * 0.28 * cos(uv.y * 2.1), max(0.08, h * cos(uv.y * 1.5708) * 1.5708), 0.0));
        vec3 nWorld = normalize(cross(tanY, tanZ)) * aSide;
        if (nWorld.y < 0.0) nWorld = -nWorld;

        vec4 wp = modelMatrix * vec4(x, y, z, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * nWorld);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uPulse;
      uniform float uCoherence;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying float vLayerIdx;
      varying float vCrestH;

      void main() {
        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);

        float fresnel = pow(1.0 - ndotv, 3.6);
        vec3 R = reflect(-V, N);

        // Refined smooth blown-glass top rim lip (anti-aliased at top edge so it glows like sleek dark crystal!)
        float topLip   = smoothstep(0.84, 0.985, vUv.y) * (1.0 - smoothstep(0.988, 1.0, vUv.y) * 0.25);
        float topRazor = smoothstep(0.94, 0.992, vUv.y);
        float subRib   = exp(-pow((vUv.y - 0.72) / 0.055, 2.0)) * 0.36;
        float lowerRib = exp(-pow((vUv.y - 0.44) / 0.065, 2.0)) * 0.16;

        float skySheen = pow(clamp(R.y, 0.0, 1.0), 4.8);
        vec3 toEclipse = normalize(vec3(0.0, 2.0, -31.5) - vWorldPos);
        float eclipseCatch = pow(clamp(abs(dot(N, normalize(toEclipse + V))), 0.0, 1.0), 48.0);

        // Warm 24k molten-gold reflection gleaming along the innermost canyon glass ribs — scales with live coherence!
        float cohWarm = smoothstep(0.25, 0.88, uCoherence);
        float innerGoldZone = (1.0 - smoothstep(0.0, 0.42 + cohWarm * 0.16, vLayerIdx)) * smoothstep(-30.0, -2.0, vWorldPos.z);
        float goldEdge = innerGoldZone * (topLip * 0.95 + subRib * 0.85 + lowerRib * 0.50) * (0.15 + cohWarm * 0.85) * (0.75 + uPulse * 0.22);

        // TRUE LINEAR-sRGB VENETIAN DARK OBSIDIAN GLASS (deep smoky crystal with refined silver/sapphire lips!)
        vec3 jetGlass    = vec3(0.0007, 0.0014, 0.0030);
        vec3 steelSlate  = vec3(0.020, 0.044, 0.082);
        vec3 silverIce   = vec3(0.14, 0.24, 0.38);
        vec3 hotPlatinum = vec3(0.56, 0.68, 0.84);
        vec3 moltenGold  = vec3(0.94, 0.38, 0.015);

        vec3 col = jetGlass;
        col += steelSlate  * (fresnel * 0.58 + skySheen * 0.42 + lowerRib * 0.45);
        col += silverIce   * (topLip * 0.65 + subRib * 0.55 + eclipseCatch * 0.55);
        col += hotPlatinum * (topRazor * 0.78 + topLip * eclipseCatch * 0.85);
        col += moltenGold  * goldEdge * 0.68;

        float distFog = smoothstep(-20.0, -34.2, vWorldPos.z);
        vec3 mistCol = mix(vec3(0.018, 0.044, 0.088), vec3(0.045, 0.058, 0.082), cohWarm);
        col = mix(col, mistCol, distFog * 0.88);

        float farFade = 1.0 - smoothstep(0.90, 1.0, vUv.x);
        float alpha = clamp((0.86 + topLip * 0.12) * farFade, 0.0, 0.98);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide
  });
}

/**
 * Pure Pitch-Black Mirror Obsidian Valley Floor Shader (Look I-D Pass 6).
 * Reflects the distant golden eclipse light pool + faint twin-river mirror sheen cleanly!
 */
export function createCanyonMirrorFloorMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uFlowZ: { value: 0.0 },
      uCoherence: { value: 0.85 }
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uFlowZ;
      uniform float uCoherence;
      varying vec3 vWorldPos;

      float riverCenterX(float z) {
        float t = clamp((-z - 2.0) / 34.0, 0.0, 1.0);
        float env = smoothstep(0.0, 0.10, t) * (1.0 - smoothstep(0.78, 1.0, t));
        return sin(z * 0.52 + uFlowZ * 0.85) * 1.45 * (0.28 + 0.72 * (1.0 - t)) * (0.45 + 0.55 * env)
             + sin(z * 0.22 + uFlowZ * 0.32) * 0.55 * (1.0 - t);
      }

      void main() {
        float rcx = riverCenterX(vWorldPos.z);
        float dx = abs(vWorldPos.x - rcx);

        // Sleek vertical golden-white reflection column of the eclipse ring on obsidian water
        float eclipseRefl = exp(-vWorldPos.x * vWorldPos.x * 0.36) * smoothstep(-3.0, -29.0, vWorldPos.z);
        // Subtle twin gold/cyan water-mirror sheen right underneath the winding laser river
        float riverGlow = exp(-dx * dx * 4.5);

        vec3 jetBlack = vec3(0.0005, 0.0010, 0.0022);
        float cohWarm = smoothstep(0.25, 0.88, uCoherence);
        vec3 eclipseTint = mix(vec3(0.08, 0.18, 0.32), vec3(0.36, 0.25, 0.12), cohWarm);
        vec3 col = jetBlack;
        col += eclipseTint * eclipseRefl * (0.55 + uCoherence * 0.30);
        vec3 riverLeft = mix(vec3(0.04, 0.44, 0.88), vec3(0.88, 0.36, 0.015), cohWarm);
        col += mix(riverLeft, vec3(0.03, 0.42, 0.88), smoothstep(-0.3, 0.3, vWorldPos.x - rcx)) * riverGlow * 0.18;

        // Melt far floor into soft blue-silver/warm-gold eclipse mist basin
        float distFog = smoothstep(-22.0, -35.0, vWorldPos.z);
        vec3 basinMist = mix(vec3(0.0006, 0.0014, 0.0036), mix(vec3(0.04, 0.10, 0.20), vec3(0.085, 0.115, 0.165), cohWarm), exp(-vWorldPos.x * vWorldPos.x * 0.10));
        col = mix(col, basinMist, distFog * 0.92);

        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
}

function createFallbackDataTexture(): THREE.Texture {
  const data = new Uint8Array([255, 245, 220, 255]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a razor-crisp 4-point anamorphic diamond star-lens sprite texture.
 */
export function createStarLensTexture(
  coreHex = '#fffef6',
  rayHex = '#f59e0b',
  size = 512,
  aspectStretch = 1.0
): THREE.Texture {
  if (typeof document === 'undefined') return createFallbackDataTexture();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return createFallbackDataTexture();
  canvas.width = size;
  canvas.height = size;
  const c = size * 0.5;
  ctx.clearRect(0, 0, size, size);

  ctx.globalCompositeOperation = 'lighter';

  const halo = ctx.createRadialGradient(c, c, 0, c, c, c * 0.22);
  halo.addColorStop(0, 'rgba(255, 253, 240, 0.86)');
  halo.addColorStop(0.24, 'rgba(251, 191, 36, 0.26)');
  halo.addColorStop(0.68, 'rgba(180, 83, 9, 0.03)');
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  const drawRay = (angle: number, len: number, width: number, alpha: number) => {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(angle);
    const g = ctx.createLinearGradient(-len, 0, len, 0);
    g.addColorStop(0, 'rgba(251,191,36,0)');
    g.addColorStop(0.22, `${rayHex}42`);
    g.addColorStop(0.45, `${coreHex}f8`);
    g.addColorStop(0.50, '#ffffff');
    g.addColorStop(0.55, `${coreHex}f8`);
    g.addColorStop(0.78, `${rayHex}42`);
    g.addColorStop(1, 'rgba(251,191,36,0)');
    ctx.fillStyle = g;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(-len, 0);
    ctx.quadraticCurveTo(0, -width, len, 0);
    ctx.quadraticCurveTo(0, width, -len, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  drawRay(0, c * 0.99, size * 0.0075, 1.0);
  drawRay(Math.PI * 0.5, c * 0.99 * aspectStretch, size * 0.0075, 1.0);
  drawRay(0, c * 0.54, size * 0.016, 0.42);
  drawRay(Math.PI * 0.5, c * 0.54 * aspectStretch, size * 0.016, 0.42);

  const core = ctx.createRadialGradient(c, c, 0, c, c, size * 0.044);
  core.addColorStop(0, '#ffffff');
  core.addColorStop(0.45, coreHex);
  core.addColorStop(1, 'rgba(251, 191, 36, 0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a dedicated razor-sharp vertical white-gold harmonic kiss blade texture (Look I-C).
 */
export function createVerticalLightBladeTexture(size = 512): THREE.Texture {
  if (typeof document === 'undefined') return createFallbackDataTexture();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return createFallbackDataTexture();
  canvas.width = size;
  canvas.height = size;
  const c = size * 0.5;
  ctx.clearRect(0, 0, size, size);

  ctx.globalCompositeOperation = 'lighter';

  // Soft warm champagne center aura (NEVER dark orange!)
  const aura = ctx.createRadialGradient(c, c, 0, c, c, c * 0.48);
  aura.addColorStop(0, 'rgba(255, 252, 236, 0.92)');
  aura.addColorStop(0.28, 'rgba(254, 240, 178, 0.36)');
  aura.addColorStop(0.65, 'rgba(245, 198, 92, 0.08)');
  aura.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = aura;
  ctx.fillRect(0, 0, size, size);

  // Razor-sharp vertical luminous light-sword needle
  const g = ctx.createLinearGradient(c, 0, c, size);
  g.addColorStop(0, 'rgba(254,243,199,0)');
  g.addColorStop(0.22, 'rgba(254,240,168,0.42)');
  g.addColorStop(0.46, 'rgba(255,253,245,0.96)');
  g.addColorStop(0.50, '#ffffff');
  g.addColorStop(0.54, 'rgba(255,253,245,0.96)');
  g.addColorStop(0.78, 'rgba(254,240,168,0.42)');
  g.addColorStop(1, 'rgba(254,243,199,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(c, 0);
  ctx.quadraticCurveTo(c + size * 0.022, c, c, size);
  ctx.quadraticCurveTo(c - size * 0.022, c, c, 0);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a soft optical mist/corona radial glow texture.
 */
export function createSoftGlowTexture(innerRgba: string, midRgba: string, size = 256): THREE.Texture {
  if (typeof document === 'undefined') return createFallbackDataTexture();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return createFallbackDataTexture();
  canvas.width = size;
  canvas.height = size;
  const c = size * 0.5;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, innerRgba);
  g.addColorStop(0.30, midRgba);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Creates crisp hairline concentric rings in the XY plane with optional vertical vignette fade.
 */
export function createConcentricHairlineRings(
  radii: number[],
  colorHex: number,
  opacities: number[],
  segments = 128,
  verticalFadeSpan = 0
): THREE.Group {
  const group = new THREE.Group();
  const baseCol = new THREE.Color(colorHex);

  for (let rIdx = 0; rIdx < radii.length; rIdx++) {
    const r = radii[rIdx];
    const op = opacities[rIdx] ?? 0.25;
    const pts = new Float32Array((segments + 1) * 3);
    const cols = new Float32Array((segments + 1) * 3);
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      pts[i * 3] = x;
      pts[i * 3 + 1] = y;
      pts[i * 3 + 2] = 0;

      let vig = 1.0;
      if (verticalFadeSpan > 0) {
        const yNorm = Math.abs(y) / verticalFadeSpan;
        vig = Math.max(0, 1 - Math.pow(yNorm, 1.8));
      }
      cols[i * 3] = baseCol.r * vig;
      cols[i * 3 + 1] = baseCol.g * vig;
      cols[i * 3 + 2] = baseCol.b * vig;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: op,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    group.add(new THREE.Line(geo, mat));
  }
  return group;
}

/**
 * Jewel-Like Translucent Blown-Glass Phase Pearl Shader (Pass 4).
 * High-contrast dark amber/cobalt crystal rim + glowing internal jewel core + sharp specular crescent!
 */
export function createPhasePearlMaterial(isGold: boolean, incandescent = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uIsGold: { value: isGold ? 1.0 : 0.0 },
      uIncandescent: { value: incandescent ? 1.0 : 0.0 },
      uPulse: { value: 0.45 },
      uGoldBlend: { value: isGold ? 1.0 : 0.0 }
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
      uniform float uIsGold;
      uniform float uIncandescent;
      uniform float uPulse;
      uniform float uGoldBlend;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float core = pow(ndotv, 2.2);
        float rim  = pow(1.0 - ndotv, 2.6) * smoothstep(0.04, 0.18, ndotv);

        if (uIncandescent > 0.5) {
          float g = clamp(uGoldBlend, 0.0, 1.0);
          vec3 edgeCol = mix(vec3(0.04, 0.48, 1.15), vec3(1.25, 0.44, 0.015), g);
          vec3 hotCol  = mix(vec3(1.15, 1.95, 2.55), vec3(2.55, 2.15, 1.25), g);
          vec3 col = mix(edgeCol, hotCol, smoothstep(0.10, 0.68, ndotv));
          gl_FragColor = vec4(col * (1.05 + uPulse * 0.20), smoothstep(0.0, 0.24, ndotv) * 0.98);
          return;
        }

        // High-contrast translucent glass jewel orb (deep rich amber-gold vs deep opalescent sapphire!)
        vec3 darkRim  = uIsGold > 0.5 ? vec3(0.08, 0.015, 0.0005) : vec3(0.008, 0.04, 0.16);
        vec3 midCol   = uIsGold > 0.5 ? vec3(0.82, 0.28, 0.008)   : vec3(0.12, 0.36, 0.78);
        vec3 hotCol   = uIsGold > 0.5 ? vec3(1.85, 1.25, 0.38)    : vec3(1.10, 1.28, 1.55);

        // Offset internal jewel core slightly toward lower-right where the plasma beam enters!
        float offCore = pow(clamp(dot(N, normalize(vec3(0.22, -0.22, 0.95))), 0.0, 1.0), 3.6);
        vec3 col = mix(darkRim, midCol, smoothstep(0.08, 0.62, ndotv));
        col = mix(col, hotCol, clamp(core * 0.45 + offCore * 0.65, 0.0, 0.92));
        col += midCol * rim * 1.15;

        // Crisp upper-left glass studio crescent highlight
        vec3 L = normalize(vec3(-0.46, 0.66, 0.58));
        float glint = pow(clamp(dot(N, normalize(L + V)), 0.0, 1.0), 56.0);
        col += vec3(1.55, 1.50, 1.45) * glint * 1.25;

        float alpha = clamp(0.56 + rim * 0.42 + glint * 0.40 + offCore * 0.32, 0.0, 0.96);
        gl_FragColor = vec4(col * (0.98 + uPulse * 0.16), alpha);
      }
    `,
    transparent: true,
    depthWrite: false
  });
}

/**
 * Physical Additive Birkeland Current & Diffused Plasma Mantle Shader (Look I-A).
 * Crossing 3D helical magnetic strands sum physically via AdditiveBlending into bright Z-pinch nodes
 * with zero muddy alpha overlap, morphing smoothly from electric cyan to 24k molten gold via aGoldHist.
 */
export function createBirkelandPlasmaMaterial(opts?: {
  isDiffuseMantle?: boolean;
  hdrScale?: number;
  phaseOffset?: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0.0 },
      uPulse: { value: 0.45 },
      uHdrScale: { value: opts?.hdrScale ?? 1.0 },
      uPhaseOff: { value: opts?.phaseOffset ?? 0.0 },
      uIsMantle: { value: opts?.isDiffuseMantle ? 1.0 : 0.0 },
      uFlowSpeed: { value: 5.2 },
      uUseVertexGold: { value: 1.0 },
      uBhWorld: { value: new THREE.Vector3(2.38, 0.06, -1.18) },
      uBhRad: { value: 0.62 },
      uBhActive: { value: 1.0 }
    },
    vertexShader: /* glsl */ `
      attribute float aGoldHist;
      attribute float aWallAlpha;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;
      varying float vGoldHist;
      varying float vWallAlpha;
      void main() {
        vUv = uv;
        vGoldHist = aGoldHist;
        vWallAlpha = aWallAlpha;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mvPos = viewMatrix * wp;
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPulse;
      uniform float uHdrScale;
      uniform float uPhaseOff;
      uniform float uIsMantle;
      uniform float uFlowSpeed;
      uniform vec3 uBhWorld;
      uniform float uBhRad;
      uniform float uBhActive;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vWorldPos;
      varying float vGoldHist;
      varying float vWallAlpha;

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float endFade = smoothstep(0.0, 0.025, vUv.x) * smoothstep(1.0, 0.96, vUv.x);
        float vis = clamp(vWallAlpha, 0.0, 1.85);
        float g = clamp(vGoldHist, 0.0, 1.0);

        // Smooth relativistic limb-darkening behind the stationary Black Hole shadow:
        // Replaces blunt Pac-Man wire chopping with natural optical horizon fading on far-side arcs!
        float bhFade = 1.0;
        if (uBhActive > 0.05) {
          vec3 rayDir = normalize(vWorldPos - cameraPosition);
          vec3 toBh = uBhWorld - cameraPosition;
          float tBh = dot(toBh, rayDir);
          float tFrag = length(vWorldPos - cameraPosition);
          // Only attenuate fragments actually BEHIND the black hole sphere along the camera ray
          if (tFrag > tBh) {
            vec3 closest = cameraPosition + rayDir * tBh;
            float dRay = length(closest - uBhWorld);
            float behindSoft = smoothstep(uBhRad * 0.94, uBhRad * 1.30, dRay);
            float depthRamp = smoothstep(0.0, uBhRad * 0.45, tFrag - tBh);
            bhFade = mix(1.0, behindSoft, depthRamp * uBhActive);
          }
        }

        vec3 col;
        if (uIsMantle > 0.5) {
          float vol = pow(ndotv, 2.8);
          float shimmer = 0.72 + 0.28 * sin(vUv.x * 16.0 - uTime * 2.8 + vUv.y * 12.5663);
          vec3 cGas = vec3(0.008, 0.11, 0.38);
          vec3 gGas = vec3(0.18, 0.048, 0.001);
          col = mix(cGas, gGas, g) * vol * shimmer * (0.90 + uPulse * 0.14);
        } else {
          float core = pow(ndotv, 5.4);
          float sheath = pow(ndotv, 2.2);
          float wave1 = pow(0.5 + 0.5 * sin(vUv.x * 26.0 - uTime * uFlowSpeed + uPhaseOff), 2.2);
          float wave2 = pow(0.5 + 0.5 * sin(vUv.x * 52.0 - uTime * (uFlowSpeed * 1.6) - vUv.y * 6.28318 + uPhaseOff), 3.0);
          float flow = 0.66 + 0.34 * wave1 + 0.24 * wave2;

          vec3 cSheath = vec3(0.015, 0.28, 0.96);
          vec3 cCore = vec3(0.65, 1.38, 2.05);
          vec3 gSheath = vec3(0.68, 0.18, 0.004);
          vec3 gCore = vec3(1.52, 0.86, 0.09);

          col = (mix(cSheath, gSheath, g) * sheath * 0.85 + mix(cCore, gCore, g) * core * 1.15)
            * flow * (0.92 + uPulse * 0.18);
        }

        gl_FragColor = vec4(col * uHdrScale * endFade * vis * bhFade, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide
  });
}

// Shared GLSL 2.5D Analytical Closest-Point + C2 Cubic `smin` Primitives for Look I-A (Zero Raymarch Loops)
const RIBBON_SDF_COMMON_GLSL = /* glsl */ `
  uniform sampler2D uCurveTex;
  uniform float uCurveW;
  uniform float uLeftX;
  uniform float uNowX;
  uniform vec3 uBoxMin;
  uniform vec3 uBoxMax;
  uniform float uMeniscusWidth;
  uniform float uQualityTier;

  const float ROW_BREATH = 0.1666667;
  const float ROW_HEART  = 0.50;
  const float ROW_ENV    = 0.8333333;

  vec4 sampleRowFast(float u, float rowV) {
    float maxIdx = uCurveW - 1.0;
    float idx = floor(clamp(u, 0.0, 1.0) * maxIdx + 0.5);
    return texture2D(uCurveTex, vec2((idx + 0.5) / uCurveW, rowV));
  }

  vec4 sampleRowEnv(float u) {
    float maxIdx = uCurveW - 1.0;
    float fx = clamp(u, 0.0, 1.0) * maxIdx;
    float i0 = floor(fx);
    float i1 = min(maxIdx, i0 + 1.0);
    float f = fx - i0;
    vec4 a = texture2D(uCurveTex, vec2((i0 + 0.5) / uCurveW, ROW_ENV));
    vec4 b = texture2D(uCurveTex, vec2((i1 + 0.5) / uCurveW, ROW_ENV));
    return mix(a, b, f);
  }

  vec4 sampleRowLin(float u, float rowV) {
    float maxIdx = uCurveW - 1.0;
    float fx = clamp(u, 0.0, 1.0) * maxIdx;
    float i0 = floor(fx);
    float i1 = min(maxIdx, i0 + 1.0);
    float f = fx - i0;
    vec4 a = texture2D(uCurveTex, vec2((i0 + 0.5) / uCurveW, rowV));
    vec4 b = texture2D(uCurveTex, vec2((i1 + 0.5) / uCurveW, rowV));
    vec4 res = mix(a, b, f);
    res.z = max(0.012, res.z);
    res.w = clamp(res.w, 0.0, 1.0);
    return res;
  }

  void sampleRowWithDeriv(float u, float rowV, out vec4 val, out vec4 dValDu) {
    float maxIdx = uCurveW - 1.0;
    float fx = clamp(u, 0.0, 1.0) * maxIdx;
    float i1 = floor(fx);
    float t = fx - i1;
    float i0 = max(0.0, i1 - 1.0);
    float i2 = min(maxIdx, i1 + 1.0);
    float i3 = min(maxIdx, i1 + 2.0);

    vec4 p0 = texture2D(uCurveTex, vec2((i0 + 0.5) / uCurveW, rowV));
    vec4 p1 = texture2D(uCurveTex, vec2((i1 + 0.5) / uCurveW, rowV));
    vec4 p2 = texture2D(uCurveTex, vec2((i2 + 0.5) / uCurveW, rowV));
    vec4 p3 = texture2D(uCurveTex, vec2((i3 + 0.5) / uCurveW, rowV));

    vec4 cA = 2.0 * p1;
    vec4 cB = -p0 + p2;
    vec4 cC = 2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3;
    vec4 cD = -p0 + 3.0 * p1 - 3.0 * p2 + p3;

    float t2 = t * t;
    float t3 = t2 * t;
    vec4 res = 0.5 * (cA + cB * t + cC * t2 + cD * t3);
    dValDu = 0.5 * (cB + 2.0 * cC * t + 3.0 * cD * t2) * maxIdx;
    res.z = max(0.012, res.z);
    res.w = clamp(res.w, 0.0, 1.0);
    val = res;
  }

  vec4 sampleRow(float u, float rowV) {
    float maxIdx = uCurveW - 1.0;
    float fx = clamp(u, 0.0, 1.0) * maxIdx;
    float i1 = floor(fx);
    float t = fx - i1;
    float i0 = max(0.0, i1 - 1.0);
    float i2 = min(maxIdx, i1 + 1.0);
    float i3 = min(maxIdx, i1 + 2.0);

    vec4 p0 = texture2D(uCurveTex, vec2((i0 + 0.5) / uCurveW, rowV));
    vec4 p1 = texture2D(uCurveTex, vec2((i1 + 0.5) / uCurveW, rowV));
    vec4 p2 = texture2D(uCurveTex, vec2((i2 + 0.5) / uCurveW, rowV));
    vec4 p3 = texture2D(uCurveTex, vec2((i3 + 0.5) / uCurveW, rowV));

    float t2 = t * t;
    float t3 = t2 * t;
    vec4 res = 0.5 * (
      (2.0 * p1) +
      (-p0 + p2) * t +
      (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2 +
      (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
    );
    res.z = max(0.012, res.z);
    res.w = clamp(res.w, 0.0, 1.0);
    return res;
  }

  struct CurveEval2D {
    float d2;
    float u;
    vec2 grad2;
    float radialDist;
    vec4 rowVal;
  };

  // Analytical 2.5D closest-point on Catmull-Rom curve: continuous linearly-interpolated bracket (ZERO texel sawtooth!)
  // + exact analytical Newton polish + exact Catmull-Rom on-curve sample
  CurveEval2D sdCurve2D(vec2 p2, float rowV) {
    float spanX = max(1e-4, uNowX - uLeftX);
    float uCenter = clamp((p2.x - uLeftX) / spanX, 0.0, 1.0);
    const float duStep = 0.32 / 10.0;

    float uPrev = clamp(uCenter - 0.16, 0.0, 1.0);
    vec4 cPrev = sampleRowLin(uPrev, rowV);
    vec2 PPrev = vec2(uLeftX + uPrev * spanX, cPrev.x);

    float uBest = uCenter;
    float bestScore = 1e9;
    vec2 pS = vec2(p2.x, p2.y * 0.94);
    for (int k = 1; k <= 10; k++) {
      float uCurr = clamp(uCenter - 0.16 + float(k) * duStep, 0.0, 1.0);
      vec4 cCurr = sampleRowLin(uCurr, rowV);
      vec2 PCurr = vec2(uLeftX + uCurr * spanX, cCurr.x);

      vec2 seg = PCurr - PPrev;
      vec2 segS = vec2(seg.x, seg.y * 0.94);
      vec2 relS = vec2(p2.x - PPrev.x, (p2.y - PPrev.y) * 0.94);
      float h = clamp(dot(relS, segS) / max(dot(segS, segS), 1e-6), 0.0, 1.0);
      vec2 qS = vec2(PPrev.x, PPrev.y * 0.94) + segS * h;
      float rad = mix(cPrev.z, cCurr.z, h);
      float score = length(pS - qS) - rad;
      if (score < bestScore) {
        bestScore = score;
        uBest = mix(uPrev, uCurr, h);
      }

      uPrev = uCurr;
      cPrev = cCurr;
      PPrev = PCurr;
    }

    vec4 c;
    vec4 dc;
    sampleRowWithDeriv(uBest, rowV, c, dc);
    vec2 diffS = vec2(p2.x - (uLeftX + uBest * spanX), (p2.y - c.x) * 0.94);
    vec2 dCS = vec2(spanX, dc.x * 0.94);
    float stepU = dot(diffS, dCS) / max(dot(dCS, dCS), 1e-5);
    float u = clamp(uBest + clamp(stepU, -0.035, 0.035) * 0.90, 0.0, 1.0);

    vec4 cFinal = sampleRow(u, rowV);
    vec2 delta = p2 - vec2(uLeftX + u * spanX, cFinal.x);
    vec2 sDelta = vec2(delta.x, delta.y * 0.94);
    float distEllip = length(sDelta);
    float d2 = (distEllip - cFinal.z) * 0.78;
    // Uniform-length C1-smooth 2D outward normal direction that vanishes smoothly at centerline
    vec2 gRaw = vec2(sDelta.x, sDelta.y * 0.94);
    vec2 grad2 = gRaw * inversesqrt(dot(gRaw, gRaw) + 0.00035);

    CurveEval2D outEval;
    outEval.d2 = d2;
    outEval.u = u;
    outEval.grad2 = grad2;
    outEval.radialDist = distEllip;
    outEval.rowVal = cFinal;
    return outEval;
  }

  // C2-continuous cubic polynomial smooth minimum + analytical C1 gradient blend weight
  // Returns vec3(sminDist, colorBlendM, gradWeightA)
  vec3 sminCubicGrad(float a, float b, float k) {
    float hk = max(k, 1e-4);
    float h = max(hk - abs(a - b), 0.0) / hk;
    float m = h * h * h * 0.5;
    float s = m * hk * (1.0 / 3.0);
    float dm = h * h * 0.5;
    if (a < b) {
      return vec3(a - s, m, 1.0 - dm);
    }
    return vec3(b - s, 1.0 - m, dm);
  }

  float computeLocalK(float uNorm, vec4 cB, vec4 cH) {
    float zGap = max(0.0, abs(cH.y - cB.y) - (cB.z + cH.z));
    float zFade = clamp(1.0 - zGap / 0.25, 0.25, 1.0);
    return max(uMeniscusWidth * pow(max(0.0, 1.0 - uNorm * 0.94), 0.36) * zFade, 0.025);
  }
`;

const RIBBON_SDF_VERTEX_GLSL = /* glsl */ `
  uniform vec2 uPlaneOffset;
  varying vec3 vViewPos;
  varying vec2 vLocalXY;
  varying vec3 vViewX;
  varying vec3 vViewY;
  varying vec3 vViewZ;
  void main() {
    vLocalXY = position.xy + uPlaneOffset;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vViewPos = mv.xyz;
    vViewX = normalize((modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
    vViewY = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    vViewZ = normalize((modelViewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

/**
 * Look I-A Pass 1: 2.5D Analytical C2-Smooth Smoked Glass Back Wall + Cavity-Confined Volumetric Plasma.
 * Evaluates SDF in ribbon-local XY space so oblique 3D Z-tunnel perspective preserves exact smoothness.
 */
export function createRibbonSdfBackPlasmaMaterial(
  curveTex: THREE.DataTexture,
  curveWidth: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCurveTex: { value: curveTex },
      uCurveW: { value: curveWidth },
      uPlaneOffset: { value: new THREE.Vector2(-2.175, 0.0) },
      uLeftX: { value: -6.35 },
      uNowX: { value: 2.18 },
      uBoxMin: { value: new THREE.Vector3(-7.1, -3.45, -1.18) },
      uBoxMax: { value: new THREE.Vector3(2.75, 3.45, 1.18) },
      uMarchSteps: { value: 36 },
      uPlasmaSamples: { value: 5 },
      uQualityTier: { value: 2.0 },
      uTime: { value: 0.0 },
      uPulse: { value: 0.45 },
      uMeniscusWidth: { value: 0.42 },
      uPlasmaSpillReach: { value: 0.78 },
      uPlasmaDiffusionSoftness: { value: 0.62 },
      uPlasmaDensity: { value: 0.76 },
      uPlasmaWallInset: { value: 0.08 },
      uFlowSpeed: { value: 5.2 },
      uGoldMix: { value: 0.25 },
      uBackTint: { value: new THREE.Color(0x0c3468) },
      uBackOpacity: { value: 0.58 },
      uMouthFade: { value: 1.0 }
    },
    vertexShader: RIBBON_SDF_VERTEX_GLSL,
    fragmentShader: /* glsl */ `
      ${RIBBON_SDF_COMMON_GLSL}
      uniform float uMarchSteps;
      uniform float uPlasmaSamples;
      uniform float uTime;
      uniform float uPulse;
      uniform float uPlasmaSpillReach;
      uniform float uPlasmaDiffusionSoftness;
      uniform float uPlasmaDensity;
      uniform float uPlasmaWallInset;
      uniform float uFlowSpeed;
      uniform float uGoldMix;
      uniform vec3 uBackTint;
      uniform float uBackOpacity;
      uniform float uMouthFade;
      varying vec3 vViewPos;
      varying vec2 vLocalXY;
      varying vec3 vViewX;
      varying vec3 vViewY;
      varying vec3 vViewZ;

      void main() {
        vec2 p2 = vLocalXY;
        float spanX = max(1e-4, uNowX - uLeftX);
        if (p2.x < uBoxMin.x || p2.x > uBoxMax.x || p2.y < uBoxMin.y || p2.y > uBoxMax.y) discard;

        // Smooth linearly-interpolated sky cull envelope (unclamped ROW_ENV — ZERO edge tearing or Y-band cuts!)
        float uGuess = clamp((p2.x - uLeftX) / spanX, 0.0, 1.0);
        vec4 env = sampleRowEnv(uGuess);
        if (p2.y < env.x || p2.y > env.y) discard;
        bool nearH = (p2.y >= env.z && p2.y <= env.w);

        CurveEval2D evB = sdCurve2D(p2, ROW_BREATH);
        CurveEval2D evH;
        if (nearH) {
          evH = sdCurve2D(p2, ROW_HEART);
        } else {
          evH.d2 = 4.0;
          evH.u = uGuess;
          evH.grad2 = vec2(0.0, 1.0);
          evH.radialDist = 4.0;
          evH.rowVal = vec4(0.0, 0.0, 0.1, 0.0);
        }

        vec4 cB = evB.rowVal;
        vec4 cH = evH.rowVal;
        float u = clamp((p2.x - uLeftX) / spanX, 0.0, 1.0);
        vec4 cBAtU = nearH ? sampleRowLin(u, ROW_BREATH) : cB;
        vec4 cHAtU = nearH ? sampleRowLin(u, ROW_HEART) : cH;
        float kEff = nearH
          ? computeLocalK(u, cBAtU, cHAtU)
          : max(uMeniscusWidth * pow(max(0.0, 1.0 - u * 0.94), 0.36), 0.025);

        vec3 sm = sminCubicGrad(evB.d2, evH.d2, kEff);
        float d2 = sm.x;
        float fw = max(fwidth(d2), 0.0025);
        float insideAA = 1.0 - smoothstep(-fw * 1.15, fw * 0.65, d2);
        if (insideAA <= 0.001) discard;

        float blendM = sm.y;
        float rEff = max(0.025, mix(cB.z, cH.z, blendM) * 0.78);
        float depthFrac = clamp(-d2 / rEff, 0.0, 1.0);
        float rho = clamp(1.0 - depthFrac, 0.0, 1.0);
        float sqrtTerm = sqrt(max(0.0, 1.0 - rho * rho));
        float chordLen = clamp(2.15 * rEff * sqrtTerm, 0.02, 2.0);

        float leftEdgeFade = smoothstep(0.0, 0.025, u);
        // Option A: Smooth smoked-glass dissolve right before uPeelMain (0.80) so naked braided Birkeland ropes emerge cleanly!
        float mouthOpenFade = 1.0 - smoothstep(0.52, 0.82, u) * clamp(uMouthFade, 0.0, 1.0);
        float chordFade = smoothstep(0.0, 0.04, chordLen);

        vec2 g2 = evB.grad2 * sm.z + evH.grad2 * (1.0 - sm.z);
        vec2 gSafe = g2 / max(length(g2), 0.14);
        vec3 Nlocal = normalize(vec3(gSafe * rho, -max(0.05, sqrtTerm) * 1.06));
        vec3 Nview = normalize(vViewX * Nlocal.x + vViewY * Nlocal.y + vViewZ * Nlocal.z);
        vec3 Vview = normalize(-(vViewPos - vViewZ * (chordLen * 0.5)));
        float ndotvBack = clamp(abs(dot(Nview, Vview)), 0.0, 1.0);
        float aaBack = smoothstep(0.08, 0.26, ndotvBack) * insideAA;
        float rimBack = pow(1.0 - ndotvBack, 3.6) * aaBack;
        // Deep jet-obsidian crystal backing (NEVER milky baby-blue slime!)
        vec3 backCol = (vec3(0.0004, 0.0009, 0.0020) + uBackTint * rimBack * 0.28);
        float backAlpha = clamp((0.12 + rimBack * 0.36) * uBackOpacity, 0.0, 0.54) * leftEdgeFade * mouthOpenFade * chordFade * insideAA;

        // C0-continuous signed wall gap across crossing merges (zero medial-axis jumps)
        float zSep = nearH ? max(0.0, abs(cHAtU.y - cBAtU.y) - 0.16) : 0.0;
        float gap = (evB.d2 + evH.d2) / 0.78 + zSep * 0.65;
        float kReach = max(0.05, kEff * (0.30 + uPlasmaSpillReach * 0.95));
        float bridgeOpen = 1.0 - smoothstep(-0.04, kReach, gap);
        float spillSpan = max(0.10, uPlasmaDiffusionSoftness * (0.42 + uPlasmaSpillReach * 1.15) * (0.30 + 0.70 * bridgeOpen));

        float dHrXY = max(0.0, evH.d2 / 0.78 + cH.z);
        float dBXY  = max(0.0, evB.d2 / 0.78 + cB.z);
        float zMid = mix(cB.y, cH.y, blendM);
        float halfZ = chordLen * 0.5;
        float wallMask = smoothstep(-0.001, max(0.015, uPlasmaWallInset + 0.03), -d2) * insideAA;

        float g = clamp(cH.w, 0.0, 1.0);
        // Restraint: delicate smoky sapphire/amber internal plasma veil instead of opaque blue milk
        vec3 cGas = vec3(0.005, 0.072, 0.25);
        vec3 gGas = vec3(0.16, 0.042, 0.0012);
        vec3 baseGas = mix(cGas, gGas, g);
        float edgeFade = smoothstep(0.0, 0.025, u) * smoothstep(1.0, 0.985, u) * mouthOpenFade;

        vec3 plasmaAccum = vec3(0.0);
        int zSamples = (uQualityTier < 0.5) ? 2 : 3;
        float invS = 1.0 / float(zSamples);
        for (int i = 0; i < 3; i++) {
          if (i >= zSamples) break;
          float frac = (float(i) + 0.5) * invS;
          float zCurr = zMid + (frac * 2.0 - 1.0) * halfZ;
          float dzH = (zCurr - cH.y) * 1.18;
          float dHr3 = (sqrt(dHrXY * dHrXY + dzH * dzH) - cH.z) * 0.78;
          float dzB = (zCurr - cB.y) * 1.18;
          float dBr3 = (sqrt(dBXY * dBXY + dzB * dzB) - cB.z) * 0.78;
          float dGlass3 = min(d2, sminCubicGrad(dBr3, dHr3, kEff).x);
          if (dGlass3 >= 0.0) continue;

          float inHr = smoothstep(0.04, -max(0.06, cH.z * 0.58), dHr3);
          float dFromHrWall = max(0.0, dHr3);
          float spillField = exp(-pow(dFromHrWall / spillSpan, 1.55)) * bridgeOpen;
          float fillFactor = max(inHr * (0.58 + 0.42 * bridgeOpen), spillField * 0.92);
          float shimmer = 0.76 + 0.24 * sin(u * 20.0 - uTime * (uFlowSpeed * 0.58) + p2.y * 2.4 + zCurr * 2.2);

          plasmaAccum += baseGas
            * fillFactor
            * wallMask
            * shimmer
            * edgeFade
            * (0.90 + uPulse * 0.14)
            * chordLen
            * invS
            * uPlasmaDensity;
        }

        // Premultiplied output (CustomBlending: One, OneMinusSrcAlpha)
        gl_FragColor = vec4(backCol * backAlpha + plasmaAccum, backAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    side: THREE.FrontSide
  });
}

/**
 * Look I-A Pass 2: 2.5D Analytical C2-Smooth Venetian Double-Wall Smoked Blown-Glass Outer Shell.
 * Computes exact closest-point `smin`, spherical-dome C1 normals, Venetian softboxes, and fwidth AA with zero raymarch loops.
 */
export function createRibbonSdfFrontGlassMaterial(
  curveTex: THREE.DataTexture,
  curveWidth: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCurveTex: { value: curveTex },
      uCurveW: { value: curveWidth },
      uPlaneOffset: { value: new THREE.Vector2(-2.175, 0.0) },
      uLeftX: { value: -6.35 },
      uNowX: { value: 2.18 },
      uBoxMin: { value: new THREE.Vector3(-7.1, -3.45, -1.18) },
      uBoxMax: { value: new THREE.Vector3(2.75, 3.45, 1.18) },
      uMarchSteps: { value: 36 },
      uQualityTier: { value: 2.0 },
      uMeniscusWidth: { value: 0.42 },
      uCausticTint: { value: new THREE.Color(0x0c68c0) },
      uCausticStrength: { value: 0.52 },
      uBaseAlpha: { value: 0.042 },
      uRimBoost: { value: 1.12 },
      uStripBoost: { value: 1.16 },
      uGoldMix: { value: 0.25 },
      uPulse: { value: 0.45 },
      uMouthFade: { value: 1.0 }
    },
    vertexShader: RIBBON_SDF_VERTEX_GLSL,
    fragmentShader: /* glsl */ `
      ${RIBBON_SDF_COMMON_GLSL}
      uniform float uMarchSteps;
      uniform vec3 uCausticTint;
      uniform float uCausticStrength;
      uniform float uBaseAlpha;
      uniform float uRimBoost;
      uniform float uStripBoost;
      uniform float uGoldMix;
      uniform float uPulse;
      uniform float uMouthFade;
      varying vec3 vViewPos;
      varying vec2 vLocalXY;
      varying vec3 vViewX;
      varying vec3 vViewY;
      varying vec3 vViewZ;

      float studioStrip(vec3 R, float cx, float cy, float halfW, float halfH, float soft) {
        float dx = abs(R.x - cx);
        float dy = abs(R.y - cy);
        float bx = 1.0 - smoothstep(halfW - soft, halfW + soft, dx);
        float by = 1.0 - smoothstep(halfH - soft, halfH + soft, dy);
        float frontFacing = smoothstep(-0.20, 0.25, R.z);
        return bx * by * frontFacing;
      }

      void main() {
        vec2 p2 = vLocalXY;
        float spanX = max(1e-4, uNowX - uLeftX);
        if (p2.x < uBoxMin.x || p2.x > uBoxMax.x || p2.y < uBoxMin.y || p2.y > uBoxMax.y) discard;

        // Smooth linearly-interpolated sky cull envelope (unclamped ROW_ENV Front Glass pass — ZERO edge tearing or Y-band cuts!)
        float uGuess = clamp((p2.x - uLeftX) / spanX, 0.0, 1.0);
        vec4 env = sampleRowEnv(uGuess);
        if (p2.y < env.x || p2.y > env.y) discard;
        bool nearH = (p2.y >= env.z && p2.y <= env.w);

        CurveEval2D evB = sdCurve2D(p2, ROW_BREATH);
        CurveEval2D evH;
        if (nearH) {
          evH = sdCurve2D(p2, ROW_HEART);
        } else {
          evH.d2 = 4.0;
          evH.u = uGuess;
          evH.grad2 = vec2(0.0, 1.0);
          evH.radialDist = 4.0;
          evH.rowVal = vec4(0.0, 0.0, 0.1, 0.0);
        }

        vec4 cB = evB.rowVal;
        vec4 cH = evH.rowVal;
        float u = clamp((p2.x - uLeftX) / spanX, 0.0, 1.0);
        vec4 cBAtU = nearH ? sampleRowLin(u, ROW_BREATH) : cB;
        vec4 cHAtU = nearH ? sampleRowLin(u, ROW_HEART) : cH;
        float kEff = nearH
          ? computeLocalK(u, cBAtU, cHAtU)
          : max(uMeniscusWidth * pow(max(0.0, 1.0 - u * 0.94), 0.36), 0.025);

        vec3 sm = sminCubicGrad(evB.d2, evH.d2, kEff);
        float d2 = sm.x;
        float fw = max(fwidth(d2), 0.0025);
        float insideAA = 1.0 - smoothstep(-fw * 1.15, fw * 0.65, d2);
        if (insideAA <= 0.001) discard;

        float blendM = sm.y;
        float leftEdgeFade = smoothstep(0.0, 0.025, u) * (1.0 - smoothstep(0.52, 0.82, u) * clamp(uMouthFade, 0.0, 1.0));

        float rEff = max(0.025, mix(cB.z, cH.z, blendM) * 0.78);
        float depthFrac = clamp(-d2 / rEff, 0.0, 1.0);
        float rho = clamp(1.0 - depthFrac, 0.0, 1.0);
        float nZ = sqrt(max(0.0, 1.0 - rho * rho));

        vec2 g2 = evB.grad2 * sm.z + evH.grad2 * (1.0 - sm.z);
        vec2 gSafe = g2 / max(length(g2), 0.14);
        vec3 Nlocal = normalize(vec3(gSafe * rho, max(0.02, nZ) * 1.06));
        vec3 N = normalize(vViewX * Nlocal.x + vViewY * Nlocal.y + vViewZ * Nlocal.z);
        vec3 V = normalize(-(vViewPos + vViewZ * (rEff * nZ * 1.06)));
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);

        float aaEdge = smoothstep(0.04, 0.22, ndotv) * insideAA;
        float fresnelMid   = pow(1.0 - ndotv, 3.0) * smoothstep(0.03, 0.16, ndotv) * insideAA;
        float fresnelRim   = pow(1.0 - ndotv, 4.6) * aaEdge;
        float fresnelRazor = pow(1.0 - ndotv, 8.0) * aaEdge;

        // Thick Venetian blown-crystal secondary inner-wall refraction band
        float innerWallBand = exp(-pow((ndotv - 0.52) / 0.068, 2.0)) * 0.48 * insideAA;

        vec3 R = reflect(-V, N);
        float topArc   = studioStrip(R, 0.00, 0.74, 0.78, 0.070, 0.035);
        float topHot   = studioStrip(R, 0.00, 0.75, 0.68, 0.026, 0.015);
        float botArc   = studioStrip(R, 0.00, -0.76, 0.72, 0.060, 0.032);
        float leftArc  = studioStrip(R, -0.75, 0.10, 0.068, 0.74, 0.032);
        float leftHot  = studioStrip(R, -0.76, 0.12, 0.026, 0.64, 0.015);
        float rightArc = studioStrip(R, 0.75, 0.06, 0.064, 0.70, 0.030);
        float rightHot = studioStrip(R, 0.76, 0.08, 0.024, 0.60, 0.015);
        float diagArc1 = studioStrip(R, -0.54, 0.54, 0.18, 0.052, 0.030) * 0.68;
        float diagArc2 = studioStrip(R, 0.54, -0.52, 0.18, 0.052, 0.030) * 0.55;

        float stripBroad = clamp((topArc * 0.70 + botArc * 0.42 + leftArc * 0.65 + rightArc * 0.60 + diagArc1 + diagArc2) * uStripBoost, 0.0, 1.25) * insideAA;
        float stripHot   = clamp((topHot * 1.15 + leftHot * 1.00 + rightHot * 0.92 + diagArc1 * 0.55) * uStripBoost, 0.0, 1.45) * insideAA;

        float vertexGold = mix(cB.w, cH.w, blendM);
        float gm = clamp(vertexGold * uGoldMix, 0.0, 1.0);

        vec3 jetObsidian = vec3(0.0005, 0.0010, 0.0022);
        vec3 coolSteel   = vec3(0.085, 0.175, 0.30);
        vec3 platinum    = vec3(0.82, 0.91, 1.02);
        vec3 warmGold    = vec3(0.92, 0.34, 0.012);
        vec3 causticCol  = mix(uCausticTint, warmGold, gm);

        vec3 col = jetObsidian;
        col += coolSteel * (fresnelRim * 0.85 * uRimBoost + innerWallBand * 0.72 + stripBroad * 0.55);
        col += platinum * (fresnelRazor * 1.20 * uRimBoost + stripHot * 1.05 + innerWallBand * stripBroad * 0.68);
        col += causticCol * (fresnelMid * 0.36 + fresnelRim * 0.64 + innerWallBand * 0.50) * uCausticStrength * (0.86 + uPulse * 0.20);

        float alpha = clamp(
          uBaseAlpha + fresnelMid * 0.14 + fresnelRim * 0.58 * uRimBoost + innerWallBand * 0.26 + stripBroad * 0.28 + stripHot * 0.54,
          0.02,
          0.94
        ) * leftEdgeFade * insideAA;

        gl_FragColor = vec4(col * leftEdgeFade * insideAA, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide
  });
}

/**
 * Pure-Math Schwarzschild Relativistic Damping Well & Grazing-Lit Superfluid BAO Backdrop (Look I-A, Study V3-2).
 * Evaluates exact General Relativity null geodesics (RK4 on d^2u/dphi^2 + u = 3u^2) sampling
 * Richard Merrick's Interference Eq. (1.5) I(x) = sqrt(5) * x^2 * Phi^(-|x|) + counter-rotating
 * Fibonacci Spira Mirabilis harmonics (2,3)..(21,34) + Keplerian Doppler beaming g^2.35, surrounded
 * by a physical dark cosmic superfluid standing-wave surface (Helmholtz BAO + J_5/J_12 cymatics)
 * illuminated by grazing golden light from the stationary black hole + pixel-exact 1/Phi^n hairlines.
 */
export function createSuperfluidBaoMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uOrigin: { value: new THREE.Vector2(2.55, 0.06) },
      uOriginZ: { value: -1.32 },
      uTime: { value: 0.0 },
      uLock: { value: 0.5 },
      uApproach: { value: 0.3 },
      uIgnited: { value: 0.0 },
      uIgnitionShock: { value: 0.0 },
      uPastGoldFill: { value: 0.0 },
      uBeatPulse: { value: 0.4 },
      uBreathVal: { value: 0.5 },
      uBaoIntensity: { value: 0.78 },
      uBaoSpeed: { value: 1.0 },
      uBaoDensity: { value: 1.0 },
      uBaoTurbulence: { value: 0.55 },
      uWellStrength: { value: 0.85 },
      uPhiDamping: { value: 0.78 },
      uCoriolisSpiral: { value: 0.68 },
      uWellCapture: { value: 0.0 },
      uCinematic: { value: 1.0 },
      uQualityTier: { value: 2.0 }
    },
    vertexShader: /* glsl */ `
      varying vec2 vWorldXY;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldXY = wp.xy;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec2 uOrigin;
      uniform float uOriginZ;
      uniform float uTime;
      uniform float uLock;
      uniform float uApproach;
      uniform float uIgnited;
      uniform float uIgnitionShock;
      uniform float uPastGoldFill;
      uniform float uBeatPulse;
      uniform float uBreathVal;
      uniform float uBaoIntensity;
      uniform float uBaoSpeed;
      uniform float uBaoDensity;
      uniform float uBaoTurbulence;
      uniform float uWellStrength;
      uniform float uPhiDamping;
      uniform float uCoriolisSpiral;
      uniform float uWellCapture;
      uniform float uCinematic;
      uniform float uQualityTier;
      varying vec2 vWorldXY;

      const float PI = 3.14159265;
      const float LN_PHI = 0.481211825;
      const float INV_LN_PHI = 2.07808692;
      const float B_CRIT = 5.19615242; // 3 * sqrt(3) * M (exact Schwarzschild shadow radius)

      // Exact peak-normalized Merrick Interference Eq. (1.5): I(x) = sqrt(5) * x^2 * Phi^(-|x|)
      float merrickInterference(float x) {
        float ax = abs(x);
        return (ax * ax * exp(-ax * LN_PHI)) * 0.42776;
      }

      // Fast analytic cylindrical Bessel J_m(z) for Helmholtz superfluid cymatics (Merrick Fig. 106 & p. 322)
      float besselJ(float m, float z) {
        float zs = max(z, 0.08);
        float env = smoothstep(0.0, max(0.35, m * 0.72), zs) * inversesqrt(0.65 + 1.570796 * zs);
        return env * cos(zs - m * 1.5707963 - 0.7853982);
      }

      // Single-pass analytical gradient (dh/dr, dh/dth) of the dark superfluid BAO standing-wave field:
      // 3x faster than 3-tap finite differences with zero banding and exact radial+angular wave relief!
      vec2 superfluidGradPolar(float r, float th, float logPhi, float rEH, float tSlow, float dens, float turb) {
        float rs = max(r - rEH * 0.76, 0.04);
        float kB = 2.55 * dens;
        float invR = inversesqrt(r + 0.55);

        // Exact radial slope of Merrick-weighted harmonic BAO standing waves (n=1,2,3,5,8)
        float dhDr = (
            0.34 * cos(kB * 1.00 * rs - tSlow * 0.85)
          + 0.74 * cos(kB * 2.00 * rs - tSlow * 1.15)
          + 0.96 * cos(kB * 3.00 * rs - tSlow * 1.40)
          + 0.88 * cos(kB * 4.80 * rs - tSlow * 1.65)
          + 0.42 * cos(kB * 7.20 * rs - tSlow * 1.90)
        ) * 0.42 * invR;

        // Fine acoustic superfluid ripples + Phi-nested harmonic wave slopes
        float p1 = 13.5 * dens * r - tSlow * 1.25 - 0.48 * turb * sin(5.0 * th);
        float p2 = 22.0 * dens * r - tSlow * 1.60 + 0.30 * turb * cos(12.0 * th);
        float pPhi = PI * 4.0 * logPhi - tSlow * 0.50;
        dhDr += (-0.42 * 13.5 * sin(p1) - 0.24 * 22.0 * sin(p2)) * 0.14 * invR;
        dhDr += (-0.22 * (PI * 4.0 * INV_LN_PHI / max(r, 0.25)) * sin(pPhi)) * 0.12 * invR;

        // Hans-Jenny / Merrick Fig. 106 5-fold pentagonal & 12-fold Chromatic Dual Ring Bessel cymatics
        float ph5 = 5.0 * th - 0.85 * logPhi - tSlow * 0.22;
        float ph12 = 12.0 * th + 0.52 * logPhi + tSlow * 0.18;
        float j5 = besselJ(5.0, 6.2 * r);
        float j12 = besselJ(12.0, 9.8 * r);
        float cymScale = 0.46 * (0.55 + 0.45 * turb);
        dhDr += (-0.50 * 6.2 * sin(6.2 * r - 8.639) * cos(ph5) - 0.32 * 9.8 * sin(9.8 * r - 19.635) * cos(ph12))
          * 0.10 * cymScale * invR;
        float dhDth = (-0.50 * 5.0 * j5 * sin(ph5) - 0.32 * 12.0 * j12 * sin(ph12)) * cymScale / max(r, 0.35);

        return vec2(dhDr, dhDth);
      }

      void main() {
        if (uBaoIntensity <= 0.004) discard;

        // Project stationary Black Hole (uOrigin, uOriginZ) along camera ray onto backdrop plane (z = -4.4)
        float tPlane = (-4.4 - cameraPosition.z) / min(-0.1, uOriginZ - cameraPosition.z);
        vec2 bhOnPlane = cameraPosition.xy + (uOrigin - cameraPosition.xy) * tPlane;
        vec2 delta = (vWorldXY - bhOnPlane) / max(0.85, tPlane);
        float r = length(delta);

        // Early radial discard outside the superfluid acoustic horizon (keeps SwiftShader fast!)
        float rOuterCut = mix(3.2, 4.35, smoothstep(0.15, 0.90, uLock));
        if (r > rOuterCut && uIgnitionShock < 0.005) discard;

        float cin = clamp(uCinematic, 0.0, 1.0);
        // Stationary event horizon shadow radius in world units at z = uOriginZ (matches 3D occluder sphere!)
        float rEH = mix(0.38, 0.64, cin) * (0.90 + 0.12 * clamp(uWellStrength, 0.0, 1.5));
        float scaleBH = B_CRIT / max(rEH, 0.22);

        // V3-2 orientation: -20 deg roll, 54 deg observer inclination (opens the full golden-spiral well!)
        float cr = 0.93969;
        float sr = -0.34202;
        vec2 sxy = vec2(delta.x * cr + delta.y * sr, -delta.x * sr + delta.y * cr) * scaleBH;
        float b = length(sxy);
        float alphaSc = atan(sxy.y, sxy.x);

        float sinO = 0.80902; // sin(54 deg)
        float cosO = 0.58779; // cos(54 deg)
        float sinA = sin(alphaSc);
        float cosA = cos(alphaSc);

        float lockVis = smoothstep(0.18, 0.88, uLock);
        float goldMix = smoothstep(0.22, 0.78, max(uLock * 0.92, uPastGoldFill));
        // Subtle living standing-wave drift (BLACK HOLE STAYS STILL — zero tacky pinwheel rotation!)
        float tStill = uTime * 0.065 * uBaoSpeed;
        float tSuper = uTime * 0.34 * uBaoSpeed;

        vec3 cSapphire = vec3(0.055, 0.44, 1.15);
        vec3 cGold = vec3(1.28, 0.44, 0.018);
        vec3 cHot = vec3(2.32, 1.74, 0.88);
        vec3 cCopper = vec3(0.54, 0.11, 0.005);

        // ======================================================================
        // 1. EXACT GENERAL RELATIVITY SCHWARZSCHILD NULL-GEODESIC RK4 RAYTRACER
        //    Unmistakable brooding sapphire relativistic silhouette even in Stage 1!
        // ======================================================================
        vec3 diskHdr = vec3(0.0);
        float diskPower = (0.38 + 0.34 * uApproach + 0.68 * lockVis) * (0.86 + 0.18 * uBeatPulse + 0.20 * uWellCapture);
        float spiralTwist = 0.78 + 0.65 * clamp(uCoriolisSpiral, 0.0, 1.4);
        float canyonPow = mix(0.85, 1.75, clamp(uPhiDamping, 0.0, 1.4) * 0.75);

        if (b < 21.5 && diskPower > 0.01) {
          float u = 1.0 / 34.0;
          float invB2 = 1.0 / max(b * b, 0.01);
          float du = sqrt(max(invB2 - u * u * (1.0 - 2.0 * u), 0.0));
          float phi = 0.0;
          float prevCt = cosO;
          int maxSteps = (uQualityTier < 0.5) ? 24 : (uQualityTier < 1.5) ? 30 : (uQualityTier > 2.5) ? 44 : 36;
          int hits = 0;

          for (int st = 0; st < 44; st++) {
            if (st >= maxSteps) break;
            float dphi = mix(0.185, 0.076, smoothstep(0.08, 0.34, u));

            // RK4 step on exact Schwarzschild photon orbit equation: du/dphi = v, dv/dphi = 3u^2 - u
            float k1u = du;
            float k1v = 3.0 * u * u - u;
            float u2 = u + 0.5 * dphi * k1u;
            float v2 = du + 0.5 * dphi * k1v;
            float k2u = v2;
            float k2v = 3.0 * u2 * u2 - u2;
            float u3 = u + 0.5 * dphi * k2u;
            float v3 = du + 0.5 * dphi * k2v;
            float k3u = v3;
            float k3v = 3.0 * u3 * u3 - u3;
            float u4 = u + dphi * k3u;
            float v4 = du + dphi * k3v;
            float k4u = v4;
            float k4v = 3.0 * u4 * u4 - u4;

            float uNext = u + (dphi * 0.1666667) * (k1u + 2.0 * k2u + 2.0 * k3u + k4u);
            float vNext = du + (dphi * 0.1666667) * (k1v + 2.0 * k2v + 2.0 * k3v + k4v);
            float phiNext = phi + dphi;
            float curCt = cosO * cos(phiNext) + sinO * sinA * sin(phiNext);

            // Exact equatorial plane crossing (primary disk + secondary Einstein arch + photon ring echo)
            if (prevCt * curCt <= 0.0 && uNext > 0.045 && uNext < 0.45) {
              float frac = abs(prevCt) / max(abs(prevCt) + abs(curCt), 1e-5);
              float phiHit = mix(phi, phiNext, frac);
              float uHit = mix(u, uNext, frac);
              float rh = 1.0 / max(uHit, 0.028);

              if (rh >= 3.04 && rh <= 21.0) {
                float rho = log(max(rh / 3.04, 1.001)) * INV_LN_PHI;
                float drNorm = (rh - 3.04) / 9.2;
                float outerFade = exp(-drNorm * drNorm * 1.25) * smoothstep(21.0, 14.5, rh);
                float innerRise = smoothstep(3.04, 3.32, rh);
                float env = merrickInterference(rho * 1.82 + 0.42) * innerRise * outerFade;

                if (env > 0.004) {
                  float cPh = cos(phiHit);
                  float sPh = sin(phiHit);
                  float xEq = sinO * cPh - cosO * sinA * sPh;
                  float yEq = cosA * sPh;
                  float az = atan(yEq, xEq);

                  // Counter-rotating multi-scale Fibonacci Spira Mirabilis filaments (still monument, quiet breath)
                  float s23 = cos(2.0 * az - 3.0 * 1.44 * spiralTwist * rho + tStill);
                  float s35 = cos(3.0 * az - 5.0 * 1.44 * spiralTwist * rho + 0.35 * s23 + tStill * 1.15);
                  float s58ccw = cos(5.0 * az + 8.0 * 1.44 * spiralTwist * rho - tStill * 0.90);
                  float s813 = cos(8.0 * az - 13.0 * 1.44 * spiralTwist * rho + 0.45 * s35 + tStill * 1.35);
                  float s1321 = cos(13.0 * az - 21.0 * 1.52 * spiralTwist * rho + 0.55 * s813 + tStill * 1.50);
                  float s2134 = cos(21.0 * az - 34.0 * 1.62 * spiralTwist * rho + tStill * 1.70);

                  // Concentric acoustic Bessel J_0 groove etched into the relativistic superfluid disk
                  float j0Disk = 0.5 + 0.5 * besselJ(0.0, 2.85 * (rh - 3.04));

                  float canyonGate = pow(clamp(0.5 + 0.5 * s35, 0.0, 1.0), canyonPow);
                  float f1 = pow(clamp(0.5 + 0.5 * s813, 0.0, 1.0), 3.3) * (0.22 + 0.78 * canyonGate);
                  float f2 = pow(clamp(0.5 + 0.5 * s1321, 0.0, 1.0), 5.0);
                  float f3 = pow(clamp(0.5 + 0.5 * s2134, 0.0, 1.0), 6.2) * 0.62;
                  float fCcw = pow(clamp(0.5 + 0.5 * s58ccw, 0.0, 1.0), 4.5) * 0.22;

                  // Exact gravitational redshift + Keplerian relativistic Doppler beaming g^2.35
                  float omega = inversesqrt(rh) / rh;
                  float vLos = -omega * b * sinO * cosA;
                  float gFac = sqrt(max(1.0 - 3.0 / rh, 0.035)) / max(1.0 - vLos, 0.36);
                  float beaming = clamp(pow(gFac, 2.35), 0.14, 3.6);

                  float orderW = (phiHit < 3.60) ? 1.0 : (phiHit < 6.50) ? 0.86 : 0.62;
                  float lum = (f1 * 0.90 + f2 * 0.72 + f3 + fCcw + 0.16 * j0Disk * canyonGate) * env * beaming * orderW;

                  float hotT = clamp((beaming - 0.90) / 1.45, 0.0, 1.0);
                  float coolT = clamp((0.88 - beaming) / 0.68, 0.0, 1.0);
                  vec3 goldTone = cGold * (1.0 - hotT - 0.52 * coolT) + cHot * hotT + cCopper * (0.65 * coolT);
                  vec3 sapTone = cSapphire * (0.68 + 0.62 * hotT) + vec3(0.62, 0.92, 1.48) * hotT;
                  diskHdr += mix(sapTone, goldTone, goldMix) * lum * 1.18;
                }
                hits++;
                if (hits >= 3 || (hits >= 1 && b < B_CRIT * 0.985)) break;
              }
            }

            u = uNext;
            du = vNext;
            phi = phiNext;
            prevCt = curCt;
            if (u >= 0.495 || u <= 0.010) break;
          }
        }

        // ======================================================================
        // 2. WHISPER-DELICATE GRAZING-LIT SUPERFLUID BAO STANDING WAVES & 1/Phi^n
        //    Single-pass analytical polar gradient (3x faster, zero flat halo!)
        // ======================================================================
        float shadowMask = smoothstep(B_CRIT * 0.992, B_CRIT * 1.022, b);
        vec3 superfluidCol = vec3(0.0);

        if (shadowMask > 0.001) {
          float th = atan(delta.y, delta.x);
          float logPhiR = log(max(r / max(rEH, 0.2), 0.25)) * INV_LN_PHI;
          vec2 gradP = superfluidGradPolar(r, th, logPhiR, rEH, tSuper, uBaoDensity, uBaoTurbulence);
          vec2 eR = delta / max(r, 0.001);
          vec2 eT = vec2(-eR.y, eR.x);
          vec2 gradH = eR * gradP.x + eT * gradP.y;

          // Physical obsidian liquid mirror normal N lit by grazing light L from the Black Hole
          vec3 N = normalize(vec3(-gradH * 0.22, 1.0));
          vec3 L = normalize(vec3(-delta, 0.52));
          vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
          float relief = clamp((dot(N, H) - H.z) * 4.2, 0.0, 1.0);
          float specSharp = pow(relief, 2.3);
          float specSilk = pow(clamp((dot(N, H) - H.z) * 2.5, 0.0, 1.0), 1.4) * 0.30;
          float rimRel = clamp((dot(N, normalize(vec3(delta, 0.42))) - 0.38) * 2.2, 0.0, 1.0);
          float rimCool = pow(rimRel, 2.8) * 0.16;

          // Pixel-exact analytical 1/Phi^n Merrick recursive harmonic hairlines (subtle silk threads!)
          float phiS = sin(PI * 2.0 * logPhiR);
          float dPhiWorld = abs(phiS) * (r * LN_PHI) / (PI * 2.0);
          float phiHair = exp(-pow(dPhiWorld / 0.010, 2.0)) * 0.22;

          // Restrained cosmic fade into pure #010205 void so the Black Hole & 3D Birkeland spiral own the frame!
          float outEH = smoothstep(rEH * 1.08, rEH * 1.55, r);
          float drSf = max(0.0, r - rEH) / 2.45;
          float sfEnv = outEH * exp(-drSf * drSf * 1.05) * smoothstep(4.25, 2.85, r);
          float sfVis = (0.28 + 0.72 * smoothstep(0.18, 0.86, max(uLock, uPastGoldFill))) * (0.86 + 0.16 * uBeatPulse);

          vec3 cGlint = mix(vec3(0.24, 0.62, 1.22), vec3(1.18, 0.52, 0.09), goldMix);
          vec3 cSilk = mix(vec3(0.06, 0.28, 0.72), vec3(0.70, 0.26, 0.025), goldMix);
          vec3 cIce = vec3(0.24, 0.52, 0.90);

          superfluidCol = (
            cGlint * (specSharp * 0.36 + phiHair * 0.36)
            + cSilk * (specSilk * 0.24)
            + cIce * (rimCool * 0.26)
          ) * sfEnv * sfVis * shadowMask;
        }

        // ======================================================================
        // 3. RAZOR 1-2 PX EINSTEIN PHOTON HAIRLINE & SUBTLE IGNITION RIPPLE
        // ======================================================================
        float photonDiff = (b - B_CRIT * 1.006) / 0.082;
        float photonRing = exp(-photonDiff * photonDiff);
        float dopRim = 0.66 + 0.58 * clamp(-sxy.x / max(b, 0.4), -1.0, 1.0);
        vec3 cPhoton = mix(vec3(0.55, 0.95, 1.58), vec3(2.45, 1.98, 1.24), goldMix);

        // Delicate razor acoustic pulse on Stage 3 lock ignition (NO thick cream hula-hoop!)
        float shockR = rEH * 1.18 + (1.0 - uIgnitionShock) * 4.0;
        float shockDiff = (r - shockR) / 0.038;
        float shockEnv = sin(clamp(uIgnitionShock, 0.0, 1.0) * PI);
        float shockWave = exp(-shockDiff * shockDiff) * shockEnv * shadowMask;

        vec3 col = superfluidCol;
        col += diskHdr * diskPower;
        col += cPhoton * photonRing * dopRim * (0.58 + 0.62 * diskPower);
        col += cHot * shockWave * 0.055;

        float edgeFade = smoothstep(14.5, 8.2, abs(vWorldXY.x)) * smoothstep(9.0, 4.5, abs(vWorldXY.y));
        gl_FragColor = vec4(col * uBaoIntensity * edgeFade, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide
  });
}
