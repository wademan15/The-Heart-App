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
      uPulse: { value: 0.4 }
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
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
      uniform float uPulse;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec2 vUv;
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
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);

        // Silky anti-aliased silhouette rolloff -> ZERO dotted grazing pixel stippling or harsh specular hooks!
        float aaEdge = smoothstep(0.14, 0.38, ndotv);
        float om = 1.0 - ndotv;
        float om2 = om * om;
        float om4 = om2 * om2;
        float fresnelMid   = om2 * sqrt(max(om, 0.0001)) * smoothstep(0.06, 0.24, ndotv);
        float fresnelRim   = om4 * aaEdge;
        float fresnelRazor = om4 * om4 * aaEdge;

        // Thick blown-crystal secondary inner-wall refraction ribbon
        float iw = (ndotv - 0.54) * 13.8889;
        float innerWallBand = exp(-(iw * iw)) * 0.44;

        vec3 R = reflect(-V, N);
        float stripFade = smoothstep(0.22, 0.52, ndotv);

        // Soft-feathered Venetian studio softbox highlight arcs (zero sharp box-clipping kinks on tight curves)
        float topArc    = studioStrip(R, 0.00, 0.74, 0.76, 0.082, 0.064);
        float topHot    = studioStrip(R, 0.00, 0.75, 0.62, 0.032, 0.038);
        float botArc    = studioStrip(R, 0.00, -0.76, 0.70, 0.072, 0.060);
        float leftArc   = studioStrip(R, -0.75, 0.10, 0.078, 0.72, 0.064);
        float leftHot   = studioStrip(R, -0.76, 0.12, 0.030, 0.58, 0.036);
        float rightArc  = studioStrip(R, 0.75, 0.06, 0.074, 0.68, 0.062);
        float rightHot  = studioStrip(R, 0.76, 0.08, 0.028, 0.54, 0.035);
        float diagArc1  = studioStrip(R, -0.54, 0.54, 0.20, 0.062, 0.058) * 0.60;
        float diagArc2  = studioStrip(R, 0.54, -0.52, 0.20, 0.062, 0.058) * 0.48;

        float stripBroad = clamp((topArc * 0.62 + botArc * 0.38 + leftArc * 0.56 + rightArc * 0.52 + diagArc1 + diagArc2) * uStripBoost * stripFade, 0.0, 1.05);
        float stripHot   = clamp((topHot * 0.88 + leftHot * 0.76 + rightHot * 0.70 + diagArc1 * 0.42) * uStripBoost * stripFade, 0.0, 1.05);

        vec3 jetObsidian = vec3(0.0004, 0.0008, 0.0018);
        vec3 coolSteel   = vec3(0.062, 0.135, 0.25);
        vec3 platinum    = vec3(0.72, 0.82, 0.96);
        vec3 warmGold    = vec3(1.12, 0.42, 0.014);

        vec3 causticCol = mix(uCausticTint, warmGold, clamp(uGoldMix, 0.0, 1.0));
        vec3 rimSpecCol = mix(platinum, vec3(1.02, 0.84, 0.52), clamp(uGoldMix * 0.45, 0.0, 0.45));

        vec3 col = jetObsidian;
        col += coolSteel * (fresnelRim * 0.82 * uRimBoost + innerWallBand * 0.70 + stripBroad * 0.44);
        col += rimSpecCol * (fresnelRazor * 0.92 * uRimBoost + stripHot * 0.84 + innerWallBand * stripBroad * 0.52);
        col += causticCol * (fresnelMid * 0.44 + fresnelRim * 0.78 + innerWallBand * 0.62) * uCausticStrength * (0.86 + uPulse * 0.22);

        // Smoked dark-crystal wall density gives thick Venetian glass depth around suspended liquid-metal cores
        float wallShadow = smoothstep(0.65, 0.15, ndotv) * 0.16;
        float alpha = clamp(
          uBaseAlpha + wallShadow + fresnelMid * 0.14 + fresnelRim * 0.58 * uRimBoost + innerWallBand * 0.26 + stripBroad * 0.24 + stripHot * 0.44,
          0.03,
          0.94
        );
        gl_FragColor = vec4(col, alpha);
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
}): THREE.ShaderMaterial {
  const tint = new THREE.Color(opts?.tintHex ?? 0x0b2545);
  return new THREE.ShaderMaterial({
    uniforms: {
      uTint: { value: tint },
      uOpacity: { value: opts?.opacity ?? 0.50 }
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
      uniform vec3 uTint;
      uniform float uOpacity;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float aa = smoothstep(0.06, 0.22, ndotv);
        float om = 1.0 - ndotv;
        float om2 = om * om;
        float rim = om2 * om2 * aa;
        vec3 base = vec3(0.0006, 0.0012, 0.0024);
        vec3 col = base + uTint * rim * 0.48;
        gl_FragColor = vec4(col, clamp((0.10 + rim * 0.46) * uOpacity, 0.0, 0.68));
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
      uReward: { value: 0.0 },
      uUseHistoryTex: { value: 0.0 },
      uHistoryTex: { value: createFallbackDataTexture() }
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
      uniform float uReward;
      uniform float uUseHistoryTex;
      uniform sampler2D uHistoryTex;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);

        float n2 = ndotv * ndotv;
        float n4 = n2 * n2;
        float midBody  = n2;
        float hotSpine = n4 * n4;
        float om = 1.0 - ndotv;
        float rimEdge  = om * om * om * smoothstep(0.06, 0.22, ndotv);

        // Deeply sculpted liquid-metal veins (dark obsidian-bronze valleys -> razor liquid 24k gold crests!)
        float wPhase = vUv.y * 18.8495 + sin(vUv.x * 12.5663 - uTime * 0.85) * 1.15;
        float sA = 0.5 + 0.5 * sin(wPhase);
        float sA2 = sA * sA;
        float veinA = sA2 * sA2 * sqrt(max(sA, 0.0001));
        float sB = 0.5 + 0.5 * sin(wPhase * 2.0 + vUv.x * 25.1327 + uTime * 1.15);
        float sB2 = sB * sB;
        float veinB = sB2 * sB2 * sB;
        // Optional crisp concentric dark-glass refraction bands (gives I-B tori true blown-crystal depth!)
        float bandCut = uRingBands > 0.5
          ? (0.04 + 0.96 * pow(0.5 + 0.5 * cos((ndotv * 3.14159) * 3.4), 3.4))
          : 1.0;
        float liquidMix = clamp((0.04 + 0.98 * veinA + 0.42 * veinB) * bandCut, 0.015, 1.36);

        // TRUE LINEAR-sRGB 24k Molten Gold (ink-bronze valleys -> rich 24k liquid gold -> focused champagne glint)
        vec3 gDeep = vec3(0.003, 0.0005, 0.0001);
        vec3 gMid  = vec3(0.66, 0.14, 0.0012);
        vec3 gHi   = vec3(1.36, 0.44, 0.007);
        vec3 gHot  = vec3(2.00, 1.22, 0.24);
        vec3 goldCol = mix(gDeep, gMid, smoothstep(0.10, 0.54, ndotv) * liquidMix);
        goldCol = mix(goldCol, gHi, clamp(midBody * liquidMix, 0.0, 1.0));
        goldCol = mix(goldCol, gHot, clamp(hotSpine * (0.45 + 0.55 * veinA), 0.0, 0.86));
        goldCol += vec3(0.82, 0.22, 0.003) * rimEdge * (0.40 + uReward * 0.26);

        // TRUE LINEAR-sRGB Electric Ice-Sapphire Crystal (deep midnight navy -> rich cobalt-sapphire -> crisp icy ridge)
        vec3 sDeep = vec3(0.0002, 0.0025, 0.016);
        vec3 sMid  = vec3(0.005, 0.15, 0.60);
        vec3 sHi   = vec3(0.10, 0.52, 1.20);
        vec3 sHot  = vec3(0.76, 0.96, 1.50);
        vec3 sapCol = mix(sDeep, sMid, smoothstep(0.10, 0.54, ndotv) * liquidMix);
        sapCol = mix(sapCol, sHi, clamp(midBody * liquidMix, 0.0, 1.0));
        sapCol = mix(sapCol, sHot, clamp(hotSpine * (0.45 + 0.55 * veinA), 0.0, 0.80));
        sapCol += vec3(0.05, 0.34, 0.88) * rimEdge * 0.42;

        // Per-segment earned scrolling golden history when enabled (I-A), otherwise smooth live uGoldBlend
        float histVal = uUseHistoryTex > 0.5 ? texture2D(uHistoryTex, vec2(clamp(vUv.x, 0.01, 0.99), 0.5)).r : uGoldBlend;
        float gb = clamp(uUseHistoryTex > 0.5 ? histVal : uGoldBlend, 0.0, 1.0);
        vec3 midChampagne = mix(
          vec3(0.003, 0.004, 0.008),
          vec3(1.14, 0.92, 0.58),
          smoothstep(0.10, 0.78, ndotv) * liquidMix
        ) + vec3(0.84, 0.76, 0.62) * hotSpine * 0.42;
        vec3 morphedCol = gb < 0.5
          ? mix(sapCol, midChampagne, smoothstep(0.0, 0.5, gb))
          : mix(midChampagne, goldCol, smoothstep(0.5, 1.0, gb));
        vec3 col = uPaletteMode > 0.5 ? sapCol : morphedCol;
        // Living golden resonance wave traveling smoothly along locked liquid-gold conduits
        float rewardWave = 0.5 + 0.5 * sin(vUv.x * 18.8495 - uTime * 2.4);
        col += vec3(0.92, 0.40, 0.025) * clamp(uReward, 0.0, 1.0) * gb * (0.10 + 0.16 * rewardWave) * midBody;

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
          float oppArc = uRingBands > 0.5 ? exp(-oppDist * oppDist * 38.0) * (0.48 + uReward * 0.25) : 0.0;
          wakeMul = uCometFloor + 1.05 * tailDecay * frontSoft + 0.62 * headGlow + oppArc;
        }

        // Optional smooth U-range mask (for crisp sapphire-left -> molten-gold-right color choreography on I-A!)
        float rangeMask = 1.0;
        if (uMaskStart > 0.001) rangeMask *= smoothstep(uMaskStart - 0.14, uMaskStart + 0.14, vUv.x);
        if (uMaskEnd < 0.999)   rangeMask *= 1.0 - smoothstep(uMaskEnd - 0.14, uMaskEnd + 0.14, vUv.x);

        float endFade = uFadeEnds > 0.5
          ? smoothstep(0.0, 0.025, vUv.x) * smoothstep(1.0, 0.975, vUv.x)
          : 1.0;

        float hdr = (0.82 + hotSpine * 0.42 + uPulse * (0.12 + uReward * 0.10) + uReward * 0.18) * uHdrScale * wakeMul * rangeMask;
        float alpha = clamp((0.62 + midBody * 0.34) * endFade * rangeMask * clamp(wakeMul * 1.45, 0.03, 0.96), 0.0, 0.96);
        gl_FragColor = vec4(col * hdr, alpha);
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
        float spec1 = pow(clamp(abs(dot(N, H1)), 0.0, 1.0), 56.0);
        float spec2 = pow(clamp(abs(dot(N, H2)), 0.0, 1.0), 30.0);
        float diff  = clamp(abs(dot(N, L1)) * 0.56 + abs(dot(N, L2)) * 0.44, 0.0, 1.0);

        float widthEdge = pow(abs(vUv.y * 2.0 - 1.0), 3.8);

        vec3 col;
        float alpha;
        float endTaper = smoothstep(0.0, 0.02, vUv.x) * smoothstep(1.0, 0.98, vUv.x);

        if (uIsGold > 0.5) {
          vec3 gDeep = vec3(0.004, 0.0006, 0.0001);
          vec3 gMid  = vec3(0.68, 0.18, 0.002);
          vec3 gHi   = vec3(1.32, 0.46, 0.008);
          vec3 gSpec = vec3(1.85, 1.18, 0.28);
          vec3 coolMuted = vec3(0.04, 0.10, 0.22);
          float tone = clamp(diff * 0.34 + ridgeA * 0.68 + ridgeB * 0.30, 0.0, 1.18);
          col = mix(gDeep, gMid, smoothstep(0.14, 0.56, tone));
          col = mix(col, gHi, smoothstep(0.54, 1.02, tone));
          col += gSpec * (spec1 * 0.95 + spec2 * 0.42 + fresnel * 0.32 + widthEdge * 0.48);
          // Blue until earned, then through candle white to gold, so halfway never turns brown
          vec3 blue = coolMuted * (0.50 + tone * 1.9) + vec3(0.24, 0.44, 0.76) * (spec1 * 0.60 + fresnel * 0.45 + widthEdge * 0.35);
          vec3 candle = vec3(0.86, 0.74, 0.56) * (0.10 + tone * 0.62 + spec1 * 0.5 + widthEdge * 0.3);
          col = mix(mix(blue, candle, smoothstep(0.28, 0.52, uEnergy)), col, smoothstep(0.48, 0.74, uEnergy));
          alpha = clamp((0.68 + fresnel * 0.26 + widthEdge * 0.22) * endTaper, 0.0, 0.98);
        } else {
          vec3 sDeep = vec3(0.0008, 0.006, 0.032);
          vec3 sMid  = vec3(0.012, 0.14, 0.56);
          vec3 sHi   = vec3(0.16, 0.58, 1.28);
          vec3 sSpec = vec3(0.88, 1.12, 1.54);
          float tone = clamp(diff * 0.28 + ridgeA * 0.58 + ridgeB * 0.26, 0.0, 1.14);
          col = mix(sDeep, sMid, smoothstep(0.14, 0.58, tone));
          col = mix(col, sHi, smoothstep(0.56, 1.02, tone));
          col += sSpec * (spec1 * 0.96 + spec2 * 0.44 + fresnel * 0.62 + widthEdge * 0.68);
          alpha = clamp((0.40 + fresnel * 0.50 + widthEdge * 0.44 + ridgeA * 0.22) * endTaper, 0.0, 0.96);
        }

        // Warm champagne kiss illumination on inner center belly facing the vertical light blade — razor ridges preserved!
        float resGlow = smoothstep(0.25, 0.92, uEnergy);
        float midWarm = exp(-vLocalPos.y * vLocalPos.y * 2.6) * (0.06 + resGlow * 0.28 + uPulse * 0.12 * resGlow);
        col += vec3(1.12, 0.66, 0.14) * midWarm * (uIsGold > 0.5 ? 0.24 : 0.16);

        gl_FragColor = vec4(col * (0.42 + uEnergy * 0.54), alpha);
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
        // Serene taut multi-harmonic harp string shimmer pinned cleanly at top & bottom crystal anchor beads (zero strobing)
        float env = pow(sin(uv.y * 3.14159265), 0.85);
        float h1 = sin(uv.y * 3.14159265 * (3.0 + floor(mod(uFreqSeed, 3.0))));
        float h2 = sin(uv.y * 3.14159265 * (6.0 + floor(mod(uFreqSeed, 2.0)))) * 0.38;
        float wave = sin(uTime * (3.6 + uFreqSeed * 0.55) + uFreqSeed * 2.1);
        float dispX = env * (h1 + h2) * wave * (0.003 + uEnergy * 0.036);
        vDisp = abs(dispX);
        vec3 p = position;
        p.x += dispX;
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
      uCoherence: { value: 0.85 },
      uReward: { value: 0.0 }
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
        float nearEase = 0.54 + 0.46 * smoothstep(2.8, -5.0, z);
        // Live breath tide smoothly lifts the canyon walls on inhale & settles them on exhale!
        float breathLift = 0.82 + uBreath * 0.34;
        // Organic non-uniform mountain-swell modulation breaks architectural contour uniformity into liquid blown glass!
        float layerJitter = 0.93 + 0.14 * sin(layerIdx * 11.3 + side * 1.7);
        float baseH = (0.24 + pow(layerIdx, 1.28) * 4.15 * layerJitter) * nearEase * breathLift;
        float ph = layerIdx * 1.45 + side * 0.85;
        float swell = sin(zScroll * 0.27 + ph) * (0.28 + layerIdx * 0.88)
                    + cos(zScroll * 0.54 - ph * 0.92 + layerIdx * 2.1) * (0.14 + layerIdx * 0.36);
        // Low coherence adds choppy higher-frequency wave turbulence; high coherence smooths it to pure blown glass!
        float chopAmp = (1.0 - clamp(uCoherence, 0.0, 1.0)) * (0.20 + layerIdx * 0.34);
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

        // Smooth organic blown-glass crest arch (strictly monotonic Y so ridge lip never folds into depth-fighting stitches)
        float archOut = sin(uv.y * 2.05) * (0.34 + aLayerIdx * 0.26) * aSide;
        float x = xBase + archOut;
        float lipRoll = sin(uv.y * 1.48) / sin(1.48);
        float y = h * lipRoll;
        vCrestH = h;

        float eps = 0.25;
        float hNext = waveCrestY(z - eps, aLayerIdx, aSide);
        float xNext = waveLatX(z - eps, aLayerIdx, aSide) + archOut;
        vec3 tanZ = normalize(vec3(xNext - x, (hNext - h) * lipRoll, -eps));
        vec3 tanY = normalize(vec3(aSide * 0.38 * cos(uv.y * 2.05), max(0.06, h * cos(uv.y * 1.48) * 1.48), 0.0));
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
      uniform float uReward;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      varying float vLayerIdx;
      varying float vCrestH;

      void main() {
        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);

        float om = 1.0 - ndotv;
        float fresnel = om * om * om;
        vec3 R = reflect(-V, N);

        // Organic blown-glass ridge sheen: softer broad crystal roll + deep mirror-black troughs between crests!
        float edgeFeather = smoothstep(1.0, 0.88, vUv.y);
        float ridgeMod = 0.68 + 0.32 * sin(vWorldPos.z * 0.35 + vLayerIdx * 7.2);
        float dTop = (vUv.y - 0.90) * 11.7647;
        float dRaz = (vUv.y - 0.92) * 20.8333;
        float dSub = (vUv.y - 0.64) * 11.7647;
        float dLow = (vUv.y - 0.38) * 11.1111;
        float topLip   = exp(-(dTop * dTop)) * edgeFeather * ridgeMod;
        float topRazor = exp(-(dRaz * dRaz)) * edgeFeather * ridgeMod;
        float subRib   = exp(-(dSub * dSub)) * 0.34;
        float lowerRib = exp(-(dLow * dLow)) * 0.14;
        float troughShadow = smoothstep(0.0, 0.48, vUv.y);

        float skySheen = pow(clamp(R.y, 0.0, 1.0), 4.2);
        vec3 toEclipse = normalize(vec3(0.0, 2.0, -31.5) - vWorldPos);
        float eclipseCatch = pow(clamp(abs(dot(N, normalize(toEclipse + V))), 0.0, 1.0), 36.0);

        // Warm 24k molten-gold reflection gleaming along inner-to-mid canyon ridges while tall outer peaks stay deep obsidian!
        float cohWarm = smoothstep(0.24, 0.86, uCoherence);
        float reward = clamp(uReward, 0.0, 1.0);
        float innerGoldZone = (1.0 - smoothstep(0.04, 0.52 + cohWarm * 0.16 + reward * 0.10, vLayerIdx)) * smoothstep(-31.0, -1.5, vWorldPos.z);
        float goldEdge = innerGoldZone * (topLip * 1.02 + subRib * 0.88 + lowerRib * 0.50) * (0.04 + cohWarm * 0.96) * (0.82 + uPulse * 0.18 + reward * 0.30);

        // TRUE LINEAR-sRGB VENETIAN DARK OBSIDIAN GLASS (deep smoky liquid crystal with refined silver/gold lips!)
        vec3 jetGlass    = vec3(0.0005, 0.0010, 0.0024);
        vec3 steelSlate  = vec3(0.016, 0.038, 0.076);
        vec3 silverIce   = vec3(0.11, 0.20, 0.34);
        vec3 hotPlatinum = vec3(0.46, 0.58, 0.74);
        vec3 moltenGold  = vec3(1.12, 0.44, 0.014);

        vec3 col = jetGlass;
        col += steelSlate  * (fresnel * 0.56 + skySheen * 0.58 + lowerRib * 0.42) * (0.35 + 0.65 * troughShadow);
        col += silverIce   * (topLip * 0.54 + subRib * 0.48 + eclipseCatch * 0.64);
        col += mix(hotPlatinum, vec3(1.12, 0.86, 0.42), cohWarm * 0.45 + reward * 0.25) * (topRazor * 0.62 + topLip * eclipseCatch * 0.88);
        col += moltenGold  * goldEdge * 0.78;

        float distFog = smoothstep(-20.0, -34.2, vWorldPos.z);
        vec3 mistCol = mix(vec3(0.016, 0.042, 0.088), vec3(0.072, 0.058, 0.038), cohWarm * 0.75 + reward * 0.25);
        col = mix(col, mistCol, distFog * 0.88);

        float farFade = 1.0 - smoothstep(0.90, 1.0, vUv.x);
        float alpha = clamp((0.88 + topLip * 0.10) * farFade * smoothstep(1.0, 0.93, vUv.y), 0.0, 0.98);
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

        vec3 jetBlack = vec3(0.0004, 0.0008, 0.0018);
        float cohWarm = smoothstep(0.24, 0.88, uCoherence);
        vec3 eclipseTint = mix(vec3(0.06, 0.16, 0.34), vec3(0.58, 0.32, 0.08), cohWarm);
        vec3 col = jetBlack;
        col += eclipseTint * eclipseRefl * (0.48 + cohWarm * 0.62);
        vec3 riverLeft = mix(vec3(0.03, 0.44, 0.92), vec3(1.05, 0.42, 0.015), cohWarm);
        vec3 riverRight = mix(vec3(0.03, 0.44, 0.92), vec3(0.72, 0.36, 0.08), cohWarm * 0.82);
        col += mix(riverLeft, riverRight, smoothstep(-0.3, 0.3, vWorldPos.x - rcx)) * riverGlow * (0.16 + cohWarm * 0.14);

        // Melt far floor into soft blue-silver/warm-gold eclipse mist basin
        float distFog = smoothstep(-22.0, -35.0, vWorldPos.z);
        vec3 basinMist = mix(vec3(0.0006, 0.0014, 0.0036), mix(vec3(0.04, 0.10, 0.22), vec3(0.14, 0.10, 0.055), cohWarm), exp(-vWorldPos.x * vWorldPos.x * 0.10));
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
      cols[i * 3] = vig;
      cols[i * 3 + 1] = vig;
      cols[i * 3 + 2] = vig;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const mat = new THREE.LineBasicMaterial({
      color: baseCol,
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
          vec3 edgeCol = mix(vec3(0.04, 0.42, 1.05), vec3(1.12, 0.36, 0.012), g);
          vec3 midCol  = mix(vec3(0.32, 0.82, 1.48), vec3(1.48, 0.86, 0.14), g);
          vec3 hotCol  = mix(vec3(0.95, 1.38, 1.85), vec3(1.88, 1.48, 0.68), g);
          vec3 col = mix(edgeCol, midCol, smoothstep(0.12, 0.62, ndotv));
          col = mix(col, hotCol, pow(ndotv, 4.4) * 0.82);
          gl_FragColor = vec4(col * (0.96 + uPulse * 0.16), smoothstep(0.02, 0.34, ndotv) * 0.96);
          return;
        }

        // High-contrast translucent blown-crystal jewel orb (morphs cleanly cyan <-> deep 24k amber-gold via uGoldBlend!)
        float g = uIsGold > 0.5 ? clamp(uGoldBlend, 0.0, 1.0) : 0.0;
        vec3 darkRim  = mix(vec3(0.003, 0.018, 0.10), vec3(0.045, 0.008, 0.0003), g);
        vec3 midCol   = mix(vec3(0.05, 0.30, 0.82),   vec3(0.84, 0.24, 0.004),   g);
        vec3 hotCol   = mix(vec3(0.62, 0.92, 1.30),   vec3(1.28, 0.78, 0.16),    g);

        // Deep jewel glass marble look: rich dark outer crystal rim + crisp glowing core + razor crescent glint!
        float offCore = pow(clamp(dot(N, normalize(vec3(0.22, -0.22, 0.95))), 0.0, 1.0), 5.0);
        vec3 col = mix(darkRim, midCol, smoothstep(0.18, 0.72, ndotv));
        col = mix(col, hotCol, clamp(core * 0.30 + offCore * 0.48, 0.0, 0.78));
        col += midCol * rim * 0.72;

        // Crisp upper-left glass studio crescent highlight
        vec3 L = normalize(vec3(-0.46, 0.66, 0.58));
        float glint = pow(clamp(dot(N, normalize(L + V)), 0.0, 1.0), 84.0);
        col += vec3(1.25, 1.30, 1.38) * glint * 1.05;

        float alpha = clamp(0.74 + rim * 0.24 + glint * 0.26 + offCore * 0.20, 0.0, 0.98);
        gl_FragColor = vec4(col * (0.90 + uPulse * 0.12), alpha);
      }
    `,
    transparent: true,
    depthWrite: false
  });
}

/**
 * Precision Horological Machined Bezel & Optical Jewel Cursor Shader (Look I-B).
 * - Outer Breath Cursor (`isInner = false`): brushed dark-titanium chamfered bezel housing a deep
 *   refractive smoked-sapphire dome lens + razor-sharp inward white-ice vernier index hairline.
 * - Inner Heart Cursor (`isInner = true`): brushed gunmetal -> 24k bronze-gold chamfered bezel housing
 *   an 8-facet cut crystal jewel morphing smoothly from smoked teal-cyan to fiery cognac-amber gold.
 */
export function createHorologicalBezelMaterial(isInner: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uIsInner: { value: isInner ? 1.0 : 0.0 },
      uAngle: { value: Math.PI * 0.5 },
      uGoldBlend: { value: 0.0 },
      uLock: { value: 0.0 },
      uPulse: { value: 0.35 }
    },
    vertexShader: /* glsl */ `
      varying vec2 vLocal;
      void main() {
        vLocal = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uIsInner;
      uniform float uAngle;
      uniform float uGoldBlend;
      uniform float uLock;
      uniform float uPulse;
      varying vec2 vLocal;

      const float PI = 3.14159265359;

      void main() {
        vec2 p = vLocal;
        float r = length(p);
        if (r > 1.0) discard;

        float aa = max(fwidth(r), 0.008);
        float outerMask = 1.0 - smoothstep(0.945 - aa, 0.985, r);
        float g = clamp(uGoldBlend, 0.0, 1.0);
        float lk = clamp(uLock, 0.0, 1.0);
        float ang = atan(p.y, p.x);

        // Soft ambient drop-shadow seating the bezel naturally onto the glass torus
        float outerShadowRing = smoothstep(1.0, 0.93, r) * (1.0 - smoothstep(0.93, 0.88, r));

        float innerR = uIsInner > 0.5 ? 0.66 : 0.71;
        float bezelMask = smoothstep(innerR - aa, innerR + aa, r) * outerMask;
        float lensMask = 1.0 - smoothstep(innerR - aa, innerR + aa, r);

        // --- 1. ANISOTROPIC RADIAL BRUSHED WATCH BEZEL ---
        float lobeA = pow(0.5 + 0.5 * cos(2.0 * (ang - 0.74)), 2.6);
        float lobeB = pow(0.5 + 0.5 * cos(2.0 * (ang + 0.85)), 4.5) * 0.36;
        float radialGrain = 0.96 + 0.03 * sin(ang * 190.0 + r * 14.0) + 0.025 * sin(r * 130.0);
        float bezelT = clamp((r - innerR) / max(0.01, 0.955 - innerR), 0.0, 1.0);
        float outerRimCatch = exp(-pow((bezelT - 0.88) / 0.06, 2.0));
        float innerRimCatch = exp(-pow((bezelT - 0.08) / 0.06, 2.0));
        float topKey = clamp(dot(normalize(p + vec2(1e-5)), normalize(vec2(-0.52, 0.85))), 0.0, 1.0);

        vec3 tiDark   = vec3(0.014, 0.018, 0.024);
        vec3 tiMid    = vec3(0.092, 0.112, 0.142);
        vec3 tiBright = vec3(0.54, 0.60, 0.70);

        vec3 auDark   = vec3(0.052, 0.026, 0.006);
        vec3 auMid    = vec3(0.26, 0.15, 0.038);
        vec3 auBright = vec3(1.05, 0.72, 0.25);

        float bezelGold = uIsInner > 0.5 ? g : lk * 0.14;
        vec3 mDark   = mix(tiDark, auDark, bezelGold);
        vec3 mMid    = mix(tiMid, auMid, bezelGold);
        vec3 mBright = mix(tiBright, auBright, bezelGold);

        float metalShade = clamp(0.12 + lobeA * 0.52 + lobeB * 0.24 + topKey * 0.20, 0.0, 1.10) * radialGrain;
        vec3 bezelCol = mix(mDark, mMid, smoothstep(0.10, 0.58, metalShade));
        bezelCol = mix(bezelCol, mBright, smoothstep(0.58, 1.04, metalShade));
        bezelCol += mBright * (outerRimCatch * (0.24 + topKey * 0.44) + innerRimCatch * (0.18 + (1.0 - topKey) * 0.24));
        bezelCol *= (0.64 + 0.36 * smoothstep(0.0, 0.16, bezelT));
        bezelCol *= (1.0 - smoothstep(0.84, 1.0, bezelT) * 0.38);

        // --- 2. OPTICAL LENS OR FACETED HOROLOGICAL JEWEL ---
        vec3 lensCol = vec3(0.0);
        vec2 lp = p / max(0.001, innerR);
        float lr = clamp(length(lp), 0.0, 1.0);

        if (uIsInner < 0.5) {
          // OUTER BREATH CURSOR: Deep Coated Smoked-Sapphire Optical Dome Lens
          float lz = sqrt(max(0.02, 1.0 - lr * lr * 0.88));
          vec3 N = normalize(vec3(lp * 0.92, lz));
          vec3 V = vec3(0.0, 0.0, 1.0);
          float ndotv = clamp(dot(N, V), 0.0, 1.0);
          float fres = pow(1.0 - ndotv, 3.0);

          vec3 sapDeep = vec3(0.005, 0.013, 0.036);
          vec3 sapMid  = vec3(0.036, 0.108, 0.26);
          vec3 sapIce  = vec3(0.45, 0.70, 0.98);

          float innerCaustic = exp(-pow(length(lp - vec2(0.08, -0.22)) / 0.48, 2.0));
          float upperDome = exp(-pow(length(lp - vec2(-0.22, 0.32)) / 0.34, 2.0));
          vec3 L1 = normalize(vec3(-0.44, 0.72, 0.54));
          float specArc = pow(clamp(dot(N, normalize(L1 + V)), 0.0, 1.0), 54.0);
          float crescent = smoothstep(0.54, 0.80, lr) * smoothstep(0.96, 0.84, lr) *
                           pow(clamp(dot(normalize(lp + vec2(1e-5)), normalize(vec2(-0.40, 0.91))), 0.0, 1.0), 2.8);

          lensCol = mix(sapDeep, sapMid, clamp(innerCaustic * 0.65 + upperDome * 0.42 + fres * 0.28, 0.0, 1.0));
          lensCol += sapIce * (upperDome * 0.26 + specArc * 0.85 + crescent * 0.58);
          lensCol += vec3(1.10, 0.68, 0.20) * exp(-pow(length(lp - vec2(0.0, -0.58)) / 0.38, 2.0)) * lk * 0.16;
          lensCol *= (1.0 - smoothstep(0.68, 1.0, lr) * 0.70);

          // Razor-sharp inward white-ice vernier hairline from lens center toward dial center
          vec2 inwardDir = vec2(-cos(uAngle), -sin(uAngle));
          float proj = dot(lp, inwardDir);
          float perp = abs(lp.x * (-inwardDir.y) + lp.y * inwardDir.x);
          float needleMask = smoothstep(-0.01, 0.03, proj) * (1.0 - smoothstep(0.97, 1.02, proj));
          float needleCore = (1.0 - smoothstep(0.008, 0.024, perp)) * needleMask;
          float needleGlow = exp(-pow(perp / 0.044, 2.0)) * needleMask * 0.28;
          vec3 needleCol = mix(vec3(0.95, 1.08, 1.25), vec3(1.26, 1.15, 0.90), lk * 0.72);
          lensCol += needleCol * (needleCore * 1.15 + needleGlow * (0.65 + lk * 0.55));
        } else {
          // INNER HEART CURSOR: Multi-Tier Brilliant-Cut Horological Crystal Jewel (deep internal pavilion contrast, zero flat lines)
          float rawAng = atan(lp.y, lp.x) + PI;
          float fIdx = floor(rawAng / (PI * 0.25));
          float fMid = (fIdx + 0.5) * (PI * 0.25) - PI;
          float fSub = fract(rawAng / (PI * 0.25)) - 0.5;

          // Star/pavilion sub-triangular bevel split across each of 8 crown sectors + rotated inner pavilion star
          float rotAng = rawAng + PI * 0.125;
          float sIdx = floor(rotAng / (PI * 0.25));
          float sSub = fract(rotAng / (PI * 0.25)) - 0.5;
          float octR = lr / max(0.80, cos(abs(fSub) * PI * 0.25));

          vec3 N;
          float tierSeed;
          if (octR < 0.34) {
            // Crisp pavilion star depth inside center culet
            float starTilt = 0.28;
            float starAng = sIdx * (PI * 0.25) + sign(sSub) * 0.35;
            N = normalize(vec3(cos(starAng) * starTilt, sin(starAng) * starTilt, 0.94));
            tierSeed = fract(sin(sIdx * 19.31 + step(0.0, sSub) * 7.13) * 43758.5453);
          } else if (octR < 0.62) {
            // Alternating kite/bezel mid-crown triangular facets
            float midTilt = 0.54 + 0.14 * step(0.0, sSub);
            float midAng = fMid + sign(sSub) * 0.42;
            N = normalize(vec3(cos(midAng) * midTilt, sin(midAng) * midTilt, 0.78));
            tierSeed = fract(sin((fIdx * 3.0 + sIdx) * 14.77) * 43758.5453);
          } else {
            // Steep outer girdle facets with crisp pavilion dark-shadow pockets
            float outerTilt = 0.82;
            float outerAng = fMid + sign(fSub) * 0.34;
            N = normalize(vec3(cos(outerAng) * outerTilt, sin(outerAng) * outerTilt, 0.56));
            tierSeed = fract(sin((fIdx * 5.0 + step(0.0, fSub)) * 21.19) * 43758.5453);
          }

          vec3 V = vec3(0.0, 0.0, 1.0);
          vec3 L1 = normalize(vec3(-0.54, 0.72, 0.43));
          vec3 L2 = normalize(vec3(0.68, -0.44, 0.58));
          vec3 L3 = normalize(vec3(-0.18, -0.84, 0.51));
          float d1 = clamp(dot(N, L1), 0.0, 1.0);
          float d2 = clamp(dot(N, L2), 0.0, 1.0);
          float s1 = pow(clamp(dot(N, normalize(L1 + V)), 0.0, 1.0), 56.0);
          float s2 = pow(clamp(dot(N, normalize(L2 + V)), 0.0, 1.0), 34.0);
          float s3 = pow(clamp(dot(N, normalize(L3 + V)), 0.0, 1.0), 24.0);

          // Internal crystal caustic depth + high-contrast dark pavilion shadows
          float internalFire = pow(clamp(d1 * 0.66 + d2 * 0.34 + tierSeed * 0.34 - 0.14, 0.0, 1.15), 1.65);
          float rimShadow = 1.0 - smoothstep(0.68, 0.99, lr) * 0.72;

          vec3 jDeep = mix(vec3(0.003, 0.028, 0.056), vec3(0.055, 0.010, 0.001), g);
          vec3 jMid  = mix(vec3(0.025, 0.21, 0.34),   vec3(0.58, 0.18, 0.006),  g);
          vec3 jFire = mix(vec3(0.18, 0.64, 0.84),    vec3(1.26, 0.62, 0.05),   g);
          vec3 jSpec = mix(vec3(0.88, 1.18, 1.38),    vec3(2.10, 1.54, 0.66),   g);

          lensCol = mix(jDeep, jMid, smoothstep(0.16, 0.58, internalFire));
          lensCol = mix(lensCol, jFire, smoothstep(0.54, 0.98, internalFire));
          lensCol += jSpec * (s1 * 1.15 + s2 * 0.58 + s3 * 0.28);
          lensCol *= (0.94 + uPulse * (0.06 + g * 0.10)) * rimShadow;
        }

        vec3 col = bezelCol * bezelMask + lensCol * lensMask;
        float alpha = clamp(max(bezelMask, lensMask) + outerShadowRing * 0.25, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false
  });
}

/**
 * Calibrated Horological Dial, 360-Degree Etched Scale, Live Phase-Delta Arc & Vernier Sightline Shader (Look I-B).
 * Rendered on a static PlaneGeometry (zero vertex displacement) in exact world coordinates.
 */
export function createAstrolabeDialMaterial(halfSize = 3.2): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uHalfSize: { value: halfSize },
      uBreathAng: { value: Math.PI * 0.5 },
      uHrAng: { value: Math.PI * 0.25 },
      uPhaseErr: { value: -0.75 },
      uGoldBlend: { value: 0.0 },
      uLock: { value: 0.0 },
      uReward: { value: 0.0 },
      uPulse: { value: 0.35 }
    },
    vertexShader: /* glsl */ `
      varying vec2 vWorldXY;
      void main() {
        vWorldXY = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uBreathAng;
      uniform float uHrAng;
      uniform float uPhaseErr;
      uniform float uGoldBlend;
      uniform float uLock;
      uniform float uReward;
      uniform float uPulse;
      varying vec2 vWorldXY;

      const float PI = 3.14159265359;
      const float TAU = 6.28318530718;

      float wrapSigned(float a) {
        return mod(a + PI, TAU) - PI;
      }

      void main() {
        vec2 p = vWorldXY;
        float r = length(p);
        if (r < 0.56 || r > 2.55) discard;
        float ang = atan(p.y, p.x);

        float g = clamp(uGoldBlend, 0.0, 1.0);
        float lk = clamp(uLock, 0.0, 1.0);
        float rw = clamp(uReward, 0.0, 1.0);
        float px = max(fwidth(r), 0.0045);

        vec3 col = vec3(0.0);
        float alpha = 0.0;

        // --- 1. INNER VOID RAZOR-HOT GOLD RIM + WARM CENTER KISS (PEAK LOCKED-IN SIGNATURE) ---
        float innerRimR = 0.725;
        float dInnerRim = abs(r - innerRimR);
        float innerRimLine = exp(-pow(dInnerRim / 0.013, 2.0));
        float innerRimHalo = exp(-pow((r - innerRimR) / 0.068, 2.0)) * smoothstep(0.58, 0.72, r);
        vec3 rimCol = mix(vec3(0.22, 0.34, 0.50), vec3(1.38, 0.86, 0.22), g);
        float rimStrength = (0.05 + g * 0.60 + rw * 0.24 + uPulse * 0.10 * g);
        col += rimCol * (innerRimLine * 0.88 + innerRimHalo * 0.20 * g) * rimStrength;
        alpha = max(alpha, (innerRimLine * 0.82 + innerRimHalo * 0.18 * g) * clamp(rimStrength, 0.0, 1.0));

        // --- 2. 360-DEGREE ETCHED HOROLOGICAL DEGREE SCALE (r = 1.335..1.435) ---
        float scaleIn = 1.335;
        float scaleOut = 1.435;
        float innerCircle = 1.0 - smoothstep(px * 0.45, px * 1.35, abs(r - scaleIn));
        float outerCircle = 1.0 - smoothstep(px * 0.45, px * 1.35, abs(r - scaleOut));

        float angPos = mod(ang + TAU, TAU);
        float dAngMinor = abs(fract(angPos / (TAU / 240.0) + 0.5) - 0.5) * (TAU / 240.0) * r;
        float dAngMed   = abs(fract(angPos / (TAU / 48.0) + 0.5) - 0.5) * (TAU / 48.0) * r;
        float dAngMajor = abs(fract(angPos / (TAU / 12.0) + 0.5) - 0.5) * (TAU / 12.0) * r;

        float minorTick = (1.0 - smoothstep(px * 0.35, px * 1.05, dAngMinor)) *
                          step(scaleIn, r) * step(r, scaleIn + 0.036);
        float medTick   = (1.0 - smoothstep(px * 0.42, px * 1.15, dAngMed)) *
                          step(scaleIn, r) * step(r, scaleIn + 0.066);
        float majorTick = (1.0 - smoothstep(px * 0.48, px * 1.25, dAngMajor)) *
                          step(scaleIn, r) * step(r, scaleOut);

        float scaleMask = clamp(innerCircle * 0.48 + outerCircle * 0.52 + minorTick * 0.42 + medTick * 0.68 + majorTick * 0.92, 0.0, 1.0);
        float dFromBreath = abs(wrapSigned(ang - uBreathAng));
        float lockScaleBloom = exp(-pow(dFromBreath / 0.54, 2.0)) * (0.20 + lk * 0.92 + rw * 0.42);
        vec3 scaleCool = vec3(0.42, 0.52, 0.64);
        vec3 scaleGold = vec3(1.24, 0.86, 0.30);
        vec3 scaleCol = mix(scaleCool, scaleGold, g);
        float scaleOp = (0.34 + g * 0.32 + lockScaleBloom * g * 0.52);
        col += scaleCol * scaleMask * scaleOp;
        alpha = max(alpha, scaleMask * clamp(scaleOp, 0.0, 0.95));

        // --- 3. WARM GOLDEN CHANNEL CAUSTIC REFLECTION (PEAK LOCKED-IN) ---
        float causticRing = exp(-pow((r - 1.50) / 0.12, 2.0)) * (0.62 + 0.38 * exp(-pow(dFromBreath / 1.35, 2.0)));
        float causticStr = g * (0.20 + lk * 0.34 + rw * 0.22 + uPulse * 0.08);
        col += vec3(1.02, 0.54, 0.08) * causticRing * causticStr;
        alpha = max(alpha, causticRing * causticStr * 0.62);

        // --- 4. CARDINAL PERIMETER FIDUCIALS (12 / 3 / 6 / 9 O'CLOCK OUTSIDE OUTER RING) ---
        float cardIn = 2.34;
        float cardOut = 2.52;
        float dAngCard = abs(fract(angPos / (TAU / 4.0) + 0.5) - 0.5) * (TAU / 4.0) * r;
        float cardTick = (1.0 - smoothstep(px * 0.48, px * 1.35, dAngCard)) *
                         step(cardIn, r) * step(r, cardOut);
        float cardOuterRing = (1.0 - smoothstep(px * 0.45, px * 1.35, abs(r - cardIn))) * 0.30;
        float cardMask = clamp(cardTick + cardOuterRing, 0.0, 1.0);
        vec3 cardCol = mix(vec3(0.46, 0.54, 0.64), vec3(1.08, 0.80, 0.34), g);
        float cardOp = 0.42 + g * 0.34;
        col += cardCol * cardMask * cardOp;
        alpha = max(alpha, cardMask * cardOp);

        // --- 5. LIVE CURVED ICE-BLUE PHASE-DELTA ARC (REGULAR / OUT-OF-SYNC TRACKING) ---
        float errAbs = abs(uPhaseErr);
        float arcVis = smoothstep(0.05, 0.22, errAbs) * (1.0 - smoothstep(0.56, 0.92, lk));
        if (arcVis > 0.005) {
          float arcR = 1.485;
          float relFromBreath = wrapSigned(ang - uBreathAng);
          float tArc = relFromBreath / (uPhaseErr + (uPhaseErr >= 0.0 ? 1e-5 : -1e-5));
          float inArc = smoothstep(-0.008, 0.008, tArc) * (1.0 - smoothstep(0.992, 1.008, tArc));
          float arcCore = exp(-pow((r - arcR) / 0.0075, 2.0)) * inArc;
          float arcGlow = exp(-pow((r - arcR) / 0.024, 2.0)) * inArc * 0.28;

          float dPerpBreath = abs(wrapSigned(ang - uBreathAng)) * r;
          float dPerpHr     = abs(wrapSigned(ang - uHrAng)) * r;
          float leadOuter = (1.0 - smoothstep(px * 0.45, px * 1.30, dPerpBreath)) *
                            step(arcR - 0.006, r) * step(r, 1.555);
          float leadInner = (1.0 - smoothstep(px * 0.45, px * 1.30, dPerpHr)) *
                            step(1.305, r) * step(r, arcR + 0.006);

          vec3 arcCol = vec3(0.56, 0.88, 1.34);
          vec3 leadCol = vec3(0.80, 0.94, 1.14);
          col += arcCol * (arcCore * 1.15 + arcGlow) * arcVis;
          col += leadCol * clamp(leadOuter + leadInner, 0.0, 1.0) * 0.88 * arcVis;
          alpha = max(alpha, clamp((arcCore + arcGlow * 0.65 + leadOuter * 0.88 + leadInner * 0.88) * arcVis, 0.0, 0.98));
        }

        // --- 6. SINGLE RAZOR-THIN CHAMPAGNE-GOLD OPTICAL VERNIER SIGHTLINE (PEAK LOCKED-IN) ---
        float sightVis = smoothstep(0.18, 0.90, lk);
        if (sightVis > 0.005) {
          float sightAng = uBreathAng + uPhaseErr * 0.5;
          float dPerpSight = abs(wrapSigned(ang - sightAng)) * r;
          float inSightR = smoothstep(1.16, 1.20, r) * (1.0 - smoothstep(1.58, 1.62, r));
          float sightCore = exp(-pow(dPerpSight / 0.007, 2.0)) * inSightR;
          float sightGlow = exp(-pow(dPerpSight / 0.026, 2.0)) * inSightR * 0.40;
          vec2 notchPos = vec2(cos(sightAng), sin(sightAng)) * scaleOut;
          float dNotch = length(p - notchPos);
          float notchPin = exp(-pow(dNotch / 0.024, 2.0)) * 0.88 + exp(-pow(dNotch / 0.072, 2.0)) * 0.24;

          vec3 sightCol = vec3(1.52, 1.24, 0.68);
          vec3 sightHaloCol = vec3(1.18, 0.72, 0.16);
          col += (sightCol * sightCore + sightHaloCol * sightGlow + sightCol * notchPin) * sightVis;
          alpha = max(alpha, clamp((sightCore * 0.98 + sightGlow * 0.6 + notchPin * 0.75) * sightVis, 0.0, 0.98));
        }

        if (alpha < 0.003) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false
  });
}
