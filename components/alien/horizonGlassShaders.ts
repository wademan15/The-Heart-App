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
      uUseVertexGold: { value: 1.0 }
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
      uniform float uTime;
      uniform float uPulse;
      uniform float uHdrScale;
      uniform float uPhaseOff;
      uniform float uIsMantle;
      uniform float uFlowSpeed;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vGoldHist;
      varying float vWallAlpha;

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float endFade = smoothstep(0.0, 0.025, vUv.x) * smoothstep(1.0, 0.992, vUv.x);
        float vis = clamp(vWallAlpha, 0.0, 1.0);
        float g = clamp(vGoldHist, 0.0, 1.0);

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
          float wave1 = pow(0.5 + 0.5 * sin(vUv.x * 24.0 - uTime * uFlowSpeed + uPhaseOff), 2.2);
          float wave2 = pow(0.5 + 0.5 * sin(vUv.x * 48.0 - uTime * (uFlowSpeed * 1.6) - vUv.y * 6.28318 + uPhaseOff), 3.0);
          float flow = 0.66 + 0.34 * wave1 + 0.24 * wave2;

          vec3 cSheath = vec3(0.015, 0.28, 0.96);
          vec3 cCore = vec3(0.65, 1.38, 2.05);
          vec3 gSheath = vec3(0.68, 0.18, 0.004);
          vec3 gCore = vec3(1.52, 0.86, 0.09);

          col = (mix(cSheath, gSheath, g) * sheath * 0.85 + mix(cCore, gCore, g) * core * 1.15)
            * flow * (0.92 + uPulse * 0.18);
        }

        gl_FragColor = vec4(col * uHdrScale * endFade * vis, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide
  });
}

// Shared GLSL Ray-Box + C2-Smooth Cubic `smin` Double-Curve SDF Primitives for Look I-A
const RIBBON_SDF_COMMON_GLSL = /* glsl */ `
  uniform sampler2D uCurveTex;
  uniform float uCurveW;
  uniform float uLeftX;
  uniform float uNowX;
  uniform vec3 uBoxMin;
  uniform vec3 uBoxMax;
  uniform float uMeniscusWidth;

  vec2 intersectBox(vec3 ro, vec3 rd, vec3 bMin, vec3 bMax) {
    vec3 invD = 1.0 / rd;
    vec3 t0 = (bMin - ro) * invD;
    vec3 t1 = (bMax - ro) * invD;
    vec3 tsmall = min(t0, t1);
    vec3 tbig = max(t0, t1);
    float tNear = max(max(tsmall.x, tsmall.y), tsmall.z);
    float tFar = min(min(tbig.x, tbig.y), tbig.z);
    return vec2(max(tNear, 0.001), tFar);
  }

  const float ROW_BREATH = 0.1666667;
  const float ROW_HEART  = 0.50;
  const float ROW_ENV    = 0.8333333;

  vec4 sampleRowFast(float u, float rowV) {
    float maxIdx = uCurveW - 1.0;
    float idx = floor(clamp(u, 0.0, 1.0) * maxIdx + 0.5);
    return texture2D(uCurveTex, vec2((idx + 0.5) / uCurveW, rowV));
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

  // Fast 5-sample closest-point polyline bracket (5 fetches/curve) for rapid sphere-tracing & back/plasma chord
  float sdCurveTubeFast(vec3 p, float rowV) {
    float spanX = max(1e-4, uNowX - uLeftX);
    float uCenter = clamp((p.x - uLeftX) / spanX, 0.0, 1.0);
    const float duStep = 0.22 / 4.0;

    float uPrev = clamp(uCenter - 0.11, 0.0, 1.0);
    vec4 cPrev = sampleRowFast(uPrev, rowV);
    vec3 PPrev = vec3(uLeftX + uPrev * spanX, cPrev.x, cPrev.y);

    float bestScore = 1e9;
    for (int k = 1; k <= 4; k++) {
      float uCurr = clamp(uCenter + (float(k) - 2.0) * duStep, 0.0, 1.0);
      vec4 cCurr = sampleRowFast(uCurr, rowV);
      vec3 PCurr = vec3(uLeftX + uCurr * spanX, cCurr.x, cCurr.y);

      vec3 seg = PCurr - PPrev;
      float h = clamp(dot(p - PPrev, seg) / max(dot(seg, seg), 1e-6), 0.0, 1.0);
      vec3 q = PPrev + seg * h;
      vec3 dScaled = (p - q) * vec3(1.0, 0.94, 1.18);
      float rad = mix(cPrev.z, cCurr.z, h);
      bestScore = min(bestScore, length(dScaled) - rad);

      cPrev = cCurr;
      PPrev = PCurr;
    }
    return bestScore * 0.78;
  }

  // High-precision 7-sample bracket + 2 Catmull-Rom Newton steps for exact C1 surface & glass normals
  vec3 sdCurveTube(vec3 p, float rowV) {
    float spanX = max(1e-4, uNowX - uLeftX);
    float uCenter = clamp((p.x - uLeftX) / spanX, 0.0, 1.0);
    const float duStep = 0.22 / 6.0;

    float uPrev = clamp(uCenter - 0.11, 0.0, 1.0);
    vec4 cPrev = sampleRowFast(uPrev, rowV);
    vec3 PPrev = vec3(uLeftX + uPrev * spanX, cPrev.x, cPrev.y);

    float uBest = uCenter;
    float bestScore = 1e9;

    for (int k = 1; k <= 6; k++) {
      float uCurr = clamp(uCenter + (float(k) - 3.0) * duStep, 0.0, 1.0);
      vec4 cCurr = sampleRowFast(uCurr, rowV);
      vec3 PCurr = vec3(uLeftX + uCurr * spanX, cCurr.x, cCurr.y);

      vec3 seg = PCurr - PPrev;
      float h = clamp(dot(p - PPrev, seg) / max(dot(seg, seg), 1e-6), 0.0, 1.0);
      vec3 q = PPrev + seg * h;
      vec3 dScaled = (p - q) * vec3(1.0, 0.94, 1.18);
      float rad = mix(cPrev.z, cCurr.z, h);
      float score = length(dScaled) - rad;
      if (score < bestScore) {
        bestScore = score;
        uBest = mix(uPrev, uCurr, h);
      }

      uPrev = uCurr;
      cPrev = cCurr;
      PPrev = PCurr;
    }

    float u = uBest;
    float du = 0.5 / max(16.0, uCurveW - 1.0);
    for (int iter = 0; iter < 2; iter++) {
      float uM = max(0.0, u - du);
      float uP = min(1.0, u + du);
      float uSpan = max(1e-5, uP - uM);
      vec4 c = sampleRow(u, rowV);
      vec4 cM = sampleRow(uM, rowV);
      vec4 cP = sampleRow(uP, rowV);
      vec3 C = vec3(uLeftX + u * spanX, c.x, c.y);
      vec3 dCdu = vec3(uSpan * spanX, cP.x - cM.x, cP.y - cM.y) / uSpan;
      float stepU = dot(p - C, dCdu) / max(dot(dCdu, dCdu), 1e-5);
      u = clamp(u + stepU * 0.90, 0.0, 1.0);
    }

    vec4 c = sampleRow(u, rowV);
    vec3 delta = p - vec3(uLeftX + u * spanX, c.x, c.y);
    vec3 scaledDelta = vec3(delta.x, delta.y * 0.94, delta.z * 1.18);
    float d = (length(scaledDelta) - c.z) * 0.78;
    return vec3(d, u, c.w);
  }

  // C2-continuous cubic polynomial smooth minimum: zero curvature creases in glass highlights!
  vec2 sminCubic(float a, float b, float k) {
    float hk = max(k, 1e-4);
    float h = max(hk - abs(a - b), 0.0) / hk;
    float m = h * h * h * 0.5;
    float s = m * hk * (1.0 / 3.0);
    return (a < b) ? vec2(a - s, m) : vec2(b - s, 1.0 - m);
  }

  vec4 mapGlassFast(vec3 p) {
    float dB = sdCurveTubeFast(p, ROW_BREATH);
    float dH = sdCurveTubeFast(p, ROW_HEART);
    float uNorm = clamp((p.x - uLeftX) / max(1e-4, uNowX - uLeftX), 0.0, 1.0);
    float kEff = max(uMeniscusWidth * pow(max(0.0, 1.0 - uNorm * 0.94), 0.36), 0.025);
    vec2 sm = sminCubic(dB, dH, kEff);
    return vec4(sm.x, sm.y, dB, dH);
  }

  vec4 mapGlass(vec3 p) {
    vec3 resB = sdCurveTube(p, ROW_BREATH);
    vec3 resH = sdCurveTube(p, ROW_HEART);
    float uNorm = clamp((p.x - uLeftX) / max(1e-4, uNowX - uLeftX), 0.0, 1.0);
    // Meniscus tapers gracefully toward the converging NOW star tip
    float kEff = max(uMeniscusWidth * pow(max(0.0, 1.0 - uNorm * 0.94), 0.36), 0.025);
    vec2 sm = sminCubic(resB.x, resH.x, kEff);
    return vec4(sm.x, sm.y, resB.x, resH.x);
  }

  vec3 calcGlassNormalFast(vec3 p) {
    const float e = 0.009;
    const vec2 k = vec2(1.0, -1.0);
    return normalize(
      k.xyy * mapGlassFast(p + k.xyy * e).x +
      k.yyx * mapGlassFast(p + k.yyx * e).x +
      k.yxy * mapGlassFast(p + k.yxy * e).x +
      k.xxx * mapGlassFast(p + k.xxx * e).x
    );
  }

  vec3 calcGlassNormal(vec3 p) {
    const float e = 0.0075;
    const vec2 k = vec2(1.0, -1.0);
    return normalize(
      k.xyy * mapGlass(p + k.xyy * e).x +
      k.yyx * mapGlass(p + k.yyx * e).x +
      k.yxy * mapGlass(p + k.yxy * e).x +
      k.xxx * mapGlass(p + k.xxx * e).x
    );
  }

  bool rayMissesEnvelope(vec3 ro, vec3 rd, vec2 boxHit) {
    vec3 pNear = ro + rd * boxHit.x;
    vec3 pFar  = ro + rd * boxHit.y;
    float rayMinY = min(pNear.y, pFar.y);
    float rayMaxY = max(pNear.y, pFar.y);
    float spanX = max(1e-4, uNowX - uLeftX);
    float uNear = clamp((pNear.x - uLeftX) / spanX, 0.0, 1.0);
    float uFar  = clamp((pFar.x - uLeftX) / spanX, 0.0, 1.0);
    vec4 env0 = sampleRowFast(uNear, ROW_ENV);
    vec4 env1 = sampleRowFast(uFar, ROW_ENV);
    float envMinY = min(env0.x, env1.x);
    float envMaxY = max(env0.y, env1.y);
    return (rayMaxY < envMinY || rayMinY > envMaxY);
  }
`;

const RIBBON_SDF_VERTEX_GLSL = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

/**
 * Look I-A Pass 1: C2-Smooth Fluid-Coalescing Smoked Glass Back Wall + Cavity-Confined Diffused Plasma.
 * Separate bubbles confine ionized plasma strictly inside Heart while keeping Breath hollow sapphire;
 * any touch, crossing, or lock opens a seamless smin meniscus so plasma bills across the merged void!
 */
export function createRibbonSdfBackPlasmaMaterial(
  curveTex: THREE.DataTexture,
  curveWidth: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCurveTex: { value: curveTex },
      uCurveW: { value: curveWidth },
      uLeftX: { value: -6.35 },
      uNowX: { value: 2.18 },
      uBoxMin: { value: new THREE.Vector3(-7.1, -2.75, -1.18) },
      uBoxMax: { value: new THREE.Vector3(2.75, 2.75, 1.18) },
      uMarchSteps: { value: 36 },
      uPlasmaSamples: { value: 5 },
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
      uBackOpacity: { value: 0.58 }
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
      varying vec3 vWorldPos;

      void main() {
        vec3 ro = cameraPosition;
        vec3 rd = normalize(vWorldPos - cameraPosition);
        vec2 boxHit = intersectBox(ro, rd, uBoxMin, uBoxMax);
        if (boxHit.y <= boxHit.x) discard;
        if (rayMissesEnvelope(ro, rd, boxHit)) discard;

        // 1. Rapid sphere trace via mapGlassFast (7x fewer texture reads per step!)
        float tFront = boxHit.x;
        bool hitFront = false;
        int maxSteps = int(clamp(uMarchSteps, 12.0, 48.0));
        for (int i = 0; i < 48; i++) {
          if (i >= maxSteps) break;
          float d = mapGlassFast(ro + rd * tFront).x;
          if (d < 0.0045) {
            tFront += d;
            hitFront = true;
            break;
          }
          tFront += max(d, 0.004);
          if (tFront > boxHit.y) break;
        }
        if (!hitFront) discard;

        // 2. Bounded backward sphere trace to exact far inner wall
        float tBack = min(boxHit.y, tFront + 2.05);
        for (int i = 0; i < 28; i++) {
          float d = mapGlassFast(ro + rd * tBack).x;
          if (d < 0.0045 || tBack <= tFront) {
            tBack -= d;
            break;
          }
          tBack -= max(d, 0.005);
        }
        tBack = max(tBack, tFront + 0.004);

        vec3 pBack = ro + rd * tBack;
        float uBack = clamp((pBack.x - uLeftX) / max(1e-4, uNowX - uLeftX), 0.0, 1.0);
        float leftEdgeFade = smoothstep(0.0, 0.025, uBack);

        float chordLen = clamp(tBack - tFront, 0.0, 2.0);
        float chordFade = smoothstep(0.0, 0.04, chordLen);

        // Shade smoked-obsidian back wall (soft outer aaBack eliminates any 1px fast-march fringe!)
        vec3 Nw = calcGlassNormalFast(pBack);
        vec3 Nview = normalize((viewMatrix * vec4(Nw, 0.0)).xyz);
        vec3 Vview = normalize(-(viewMatrix * vec4(pBack, 1.0)).xyz);
        float ndotvBack = clamp(abs(dot(Nview, Vview)), 0.0, 1.0);
        float aaBack = smoothstep(0.14, 0.34, ndotvBack);
        float rimBack = pow(1.0 - ndotvBack, 3.6) * aaBack;
        vec3 backCol = (vec3(0.0005, 0.0010, 0.0022) + uBackTint * rimBack * 0.50);
        float backAlpha = clamp((0.10 + rimBack * 0.48) * uBackOpacity, 0.0, 0.68) * leftEdgeFade * chordFade;

        // 3. Adaptive volumetric diffused plasma integration inside unified SDF cavity
        vec3 plasmaAccum = vec3(0.0);
        int sampleCount = int(clamp(uPlasmaSamples, 2.0, 6.0));
        float invS = 1.0 / float(sampleCount);

        for (int i = 0; i < 6; i++) {
          if (i >= sampleCount) break;
          float frac = (float(i) + 0.5) * invS;
          vec3 p = ro + rd * (tFront + chordLen * frac);
          vec4 res = mapGlassFast(p);
          float dGlass = res.x;
          if (dGlass >= 0.0) continue;

          float u = clamp((p.x - uLeftX) / max(1e-4, uNowX - uLeftX), 0.0, 1.0);
          vec4 cB = sampleRowFast(u, ROW_BREATH);
          vec4 cH = sampleRowFast(u, ROW_HEART);

          float centerSep = length(cH.xy - cB.xy);
          float gap = centerSep - (cB.z + cH.z);
          float kLocal = max(uMeniscusWidth * pow(max(0.0, 1.0 - u * 0.94), 0.36), 0.025);
          float kReach = max(0.05, kLocal * (0.30 + uPlasmaSpillReach * 0.95));
          float bridgeOpen = 1.0 - smoothstep(-0.04, kReach, gap);

          float dHr = res.w;
          float inHr = smoothstep(0.04, -max(0.06, cH.z * 0.58), dHr);
          float dFromHrWall = max(0.0, dHr);
          float spillSpan = max(0.10, uPlasmaDiffusionSoftness * (0.42 + uPlasmaSpillReach * 1.15) * (0.30 + 0.70 * bridgeOpen));
          float spillField = exp(-pow(dFromHrWall / spillSpan, 1.55)) * bridgeOpen;

          float fillFactor = max(inHr * (0.58 + 0.42 * bridgeOpen), spillField * 0.92);
          float wallMask = smoothstep(-0.001, max(0.015, uPlasmaWallInset + 0.03), -dGlass);

          float shimmer = 0.76 + 0.24 * sin(u * 20.0 - uTime * (uFlowSpeed * 0.58) + p.y * 2.4 + p.z * 2.2);
          float g = clamp(cH.w, 0.0, 1.0);
          vec3 cGas = vec3(0.014, 0.175, 0.56);
          vec3 gGas = vec3(0.19, 0.052, 0.0015);
          float edgeFade = smoothstep(0.0, 0.025, u) * smoothstep(1.0, 0.985, u);

          plasmaAccum += mix(cGas, gGas, g)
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
    side: THREE.BackSide
  });
}

/**
 * Look I-A Pass 2: C2-Smooth Fluid-Coalescing Venetian Double-Wall Smoked Blown-Glass Outer Shell.
 * Uses fast envelope-culled sphere-tracing + exact Catmull-Rom surface polish and C1 normals on hit!
 */
export function createRibbonSdfFrontGlassMaterial(
  curveTex: THREE.DataTexture,
  curveWidth: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCurveTex: { value: curveTex },
      uCurveW: { value: curveWidth },
      uLeftX: { value: -6.35 },
      uNowX: { value: 2.18 },
      uBoxMin: { value: new THREE.Vector3(-7.1, -2.75, -1.18) },
      uBoxMax: { value: new THREE.Vector3(2.75, 2.75, 1.18) },
      uMarchSteps: { value: 36 },
      uMeniscusWidth: { value: 0.42 },
      uCausticTint: { value: new THREE.Color(0x0c68c0) },
      uCausticStrength: { value: 0.52 },
      uBaseAlpha: { value: 0.042 },
      uRimBoost: { value: 1.12 },
      uStripBoost: { value: 1.16 },
      uGoldMix: { value: 0.25 },
      uPulse: { value: 0.45 }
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
      varying vec3 vWorldPos;

      float studioStrip(vec3 R, float cx, float cy, float halfW, float halfH, float soft) {
        float dx = abs(R.x - cx);
        float dy = abs(R.y - cy);
        float bx = 1.0 - smoothstep(halfW - soft, halfW + soft, dx);
        float by = 1.0 - smoothstep(halfH - soft, halfH + soft, dy);
        float frontFacing = smoothstep(-0.20, 0.25, R.z);
        return bx * by * frontFacing;
      }

      void main() {
        vec3 ro = cameraPosition;
        vec3 rd = normalize(vWorldPos - cameraPosition);
        vec2 boxHit = intersectBox(ro, rd, uBoxMin, uBoxMax);
        if (boxHit.y <= boxHit.x) discard;
        if (rayMissesEnvelope(ro, rd, boxHit)) discard;

        float t = boxHit.x;
        bool hit = false;
        int maxSteps = int(clamp(uMarchSteps, 12.0, 48.0));
        for (int i = 0; i < 48; i++) {
          if (i >= maxSteps) break;
          float dFast = mapGlassFast(ro + rd * t).x;
          if (dFast < 0.032) {
            float tCand = t;
            for (int p = 0; p < 3; p++) {
              float dExact = mapGlass(ro + rd * tCand).x;
              if (abs(dExact) < 0.0012) {
                tCand += dExact;
                hit = true;
                break;
              }
              tCand += dExact * 0.92;
            }
            if (hit) {
              t = tCand;
              break;
            }
            if (abs(mapGlass(ro + rd * tCand).x) < 0.006) {
              t = tCand;
              hit = true;
              break;
            }
          }
          t += max(dFast, 0.005);
          if (t > boxHit.y) break;
        }
        if (!hit) discard;

        vec3 p = ro + rd * t;
        vec4 res = mapGlass(p);
        float u = clamp((p.x - uLeftX) / max(1e-4, uNowX - uLeftX), 0.0, 1.0);
        float leftEdgeFade = smoothstep(0.0, 0.025, u);

        vec3 Nw = calcGlassNormal(p);
        vec3 N = normalize((viewMatrix * vec4(Nw, 0.0)).xyz);
        vec3 V = normalize(-(viewMatrix * vec4(p, 1.0)).xyz);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);

        float aaEdge = smoothstep(0.085, 0.28, ndotv);
        float fresnelMid   = pow(1.0 - ndotv, 3.0) * smoothstep(0.05, 0.20, ndotv);
        float fresnelRim   = pow(1.0 - ndotv, 4.6) * aaEdge;
        float fresnelRazor = pow(1.0 - ndotv, 8.0) * aaEdge;

        // Thick Venetian blown-crystal secondary inner-wall refraction band
        float innerWallBand = exp(-pow((ndotv - 0.52) / 0.068, 2.0)) * 0.48;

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

        float stripBroad = clamp((topArc * 0.70 + botArc * 0.42 + leftArc * 0.65 + rightArc * 0.60 + diagArc1 + diagArc2) * uStripBoost, 0.0, 1.25);
        float stripHot   = clamp((topHot * 1.15 + leftHot * 1.00 + rightHot * 0.92 + diagArc1 * 0.55) * uStripBoost, 0.0, 1.45);

        vec4 cB = sampleRow(u, ROW_BREATH);
        vec4 cH = sampleRow(u, ROW_HEART);
        float vertexGold = mix(cB.w, cH.w, res.y);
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
        ) * leftEdgeFade;

        gl_FragColor = vec4(col * leftEdgeFade, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide
  });
}

/**
 * Superfluid Baryon Acoustic Oscillations (BAO) Backdrop Shader (Look I-A).
 * Closed-form (<0.15ms) physical acoustic compression shells, rarefaction troughs, superfluid dispersion warp,
 * cosmic-web filament caustics, and Ignition shockfront radiating from the live NOW Star through obsidian space.
 */
export function createSuperfluidBaoMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uOrigin: { value: new THREE.Vector2(2.18, 0.0) },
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
      uBaoTurbulence: { value: 0.55 }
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
      varying vec2 vWorldXY;

      void main() {
        // Project NOW Star (uOrigin.x, uOrigin.y, 0.18) along camera ray onto BAO plane (z = -2.2)
        float tPlane = (-2.2 - cameraPosition.z) / min(-0.1, 0.18 - cameraPosition.z);
        vec2 starOnPlane = cameraPosition.xy + (uOrigin - cameraPosition.xy) * tPlane;
        vec2 delta = vWorldXY - starOnPlane;
        float r = length(delta);
        float ang = atan(delta.y, delta.x);

        // Organic superfluid dispersion & soft 2D interference shimmer
        float tFlow = uTime * uBaoSpeed;
        float nearSmooth = smoothstep(0.18, 1.65, r);
        float warp1 = sin(ang * 3.0 - r * 0.68 + tFlow * 0.36);
        float warp2 = cos(ang * 5.0 + r * 0.44 - tFlow * 0.25);
        float warp3 = sin(ang * 2.0 + tFlow * 0.18 - r * 0.26);
        float fluidWarp = (warp1 * 0.10 + warp2 * 0.07 + warp3 * 0.08) * uBaoTurbulence * nearSmooth;

        float fluidField = 0.5 + 0.5 * (
          sin(delta.x * 1.35 + sin(delta.y * 1.15 - tFlow * 0.25)) *
          cos(delta.y * 1.25 - cos(delta.x * 1.05 + tFlow * 0.20))
        );

        // Expanding acoustic horizon through dark obsidian superfluid space
        float rHorizon = mix(1.45, 8.2, smoothstep(0.18, 0.92, uLock)) + uPastGoldFill * 3.0 + uBreathVal * 0.5;
        float radialEnv = exp(-pow(max(0.0, r - 0.10) / max(0.85, rHorizon), 1.75));

        // Dual incommensurate BAO waves (1 : 1.618 phi harmonic) + leading compression-slope specular glint
        float kFreq = (2.85 + uPastGoldFill * 0.40) * uBaoDensity;
        float ph1 = r * kFreq - tFlow * (1.85 + uIgnited * 0.65) + fluidWarp * 2.2;
        float ph2 = r * (kFreq * 1.618) - tFlow * 2.45 - fluidWarp * 1.2;

        float w1 = sin(ph1 + 0.62 * sin(ph1));
        float w1Lead = cos(ph1 + 0.62 * sin(ph1));
        // Sharp asymmetric leading-slope glint catching oblique NOW Star light over pitch-black rarefaction troughs
        float leadGlint = pow(clamp(w1 * 0.5 + 0.5, 0.0, 1.0), 14.0) * (0.45 + 0.55 * clamp(w1Lead, 0.0, 1.0));
        float crestWake = pow(clamp(w1 * 0.5 + 0.5, 0.0, 1.0), 4.8) * 0.14;
        float phiHarm   = pow(clamp(sin(ph2) * 0.5 + 0.5, 0.0, 1.0), 12.0) * 0.30;

        float webCaustic = pow(clamp(0.5 + 0.5 * (warp1 * 0.55 + warp2 * 0.45), 0.0, 1.0), 1.8);
        float crestMod = mix(1.0, 0.36 + 0.42 * webCaustic + 0.22 * fluidField, nearSmooth);
        float waveField = ((leadGlint + crestWake) * crestMod + phiHarm * (0.45 + 0.55 * fluidField)) * radialEnv;

        // Stage 2: quiet cold-sapphire -> warm champagne standing convergence ripples around NOW
        float standPh = r * 4.8 * uBaoDensity + tFlow * 0.85 + fluidWarp;
        float approachWave = pow(clamp(0.5 + 0.5 * cos(standPh), 0.0, 1.0), 10.0)
          * exp(-r * 0.78) * uApproach * (1.0 - 0.65 * uIgnited) * 0.38;

        // Stage 3: razor-crisp BAO Ignition shockfront sweeping cleanly outward across the superfluid
        float shockR = 0.25 + (1.0 - uIgnitionShock) * 8.2;
        float shockDist = r - (shockR + fluidWarp * 0.26);
        float shockFront = exp(-(shockDist * shockDist) / 0.042) * uIgnitionShock * (0.65 + 0.35 * fluidField);

        // Crisp live-heartbeat acoustic ripple launching outward from Star
        float beatRingR = 0.18 + (1.0 - uBeatPulse) * 2.6;
        float beatDist = r - (beatRingR + fluidWarp * 0.10);
        float beatWave = exp(-(beatDist * beatDist) / 0.036) * uBeatPulse * smoothstep(0.18, 0.80, uLock) * 0.48;

        // Calibrated obsidian contrast palette so glass foreground pops cleanly over cosmic soundwaves
        float cohAmp = smoothstep(0.08, 0.86, uLock) * (0.24 + 0.76 * uPastGoldFill);
        float goldMix = smoothstep(0.32, 0.80, max(uLock * 0.86, uPastGoldFill));

        vec3 cCool  = vec3(0.035, 0.38, 1.05);
        vec3 cAmber = vec3(0.88, 0.32, 0.012);
        vec3 cChamp = vec3(1.38, 0.94, 0.28);

        vec3 baseTone = mix(cCool, cAmber, goldMix);
        float amp = waveField * (0.04 + cohAmp * 0.28)
                  + approachWave * 0.24
                  + beatWave * 0.18;

        vec3 col = baseTone * amp + cChamp * (leadGlint * crestMod * radialEnv * cohAmp * 0.18 + shockFront * 0.42 + beatWave * 0.12);

        // Smooth border vignette fade so acoustic crests never clip at viewport edges
        float edgeScreenFade = smoothstep(10.8, 5.8, abs(vWorldXY.x)) * smoothstep(4.6, 2.3, abs(vWorldXY.y));
        gl_FragColor = vec4(col * uBaoIntensity * edgeScreenFade, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide
  });
}
