import{R as mo,r as Re,j as po}from"./vendor-react-CF_Gg6lI.js";import{z as Ct,r as ft,a9 as Rt,a7 as $t,C as le,K as Be,U as ho,Z as Pt,G as _e,B as We,d as Me,L as rt,A as ze,c as st,D as Jt,V as H,u as vo,x as fo,H as go,w as Nt,i as Vt,a as se,b as eo,e as to,a0 as De,aa as wo,a6 as Ot,a5 as Ht,S as At,$ as qe,X as et,l as at,ab as xo,h as mt,k as Mo,P as yo,_ as bo,g as So,Y as Bt,Q as Co,W as Ro,s as Po}from"./vendor-three-BTMRIgVw.js";import{d as Ao}from"./ThreeStage-BRsbvS9l.js";import{F as Bo}from"./fastHdrBloom-BlSGl6Gt.js";import{D as oo}from"./index-DgpzFcvu.js";import"./useVisibilityPause-BwJX9QuI.js";import"./vendor-icons-YFs_sb9r.js";function pt(a){const t=a?.causticTint??new le(679592);return new Be({uniforms:{uCausticTint:{value:t},uCausticStrength:{value:a?.causticStrength??.34},uBaseAlpha:{value:a?.baseAlpha??.03},uRimBoost:{value:a?.rimBoost??1},uStripBoost:{value:a?.stripBoost??1},uGoldMix:{value:0},uPulse:{value:.4}},vertexShader:`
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
    `,fragmentShader:`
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
    `,transparent:!0,depthWrite:!1,side:Pt})}function ht(a){const t=new le(a?.tintHex??730437);return new Be({uniforms:{uTint:{value:t},uOpacity:{value:a?.opacity??.5}},vertexShader:`
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,fragmentShader:`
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
    `,transparent:!0,depthWrite:!1,side:ho})}function xt(a,t=.25){return new Be({uniforms:{uAccent:{value:new le(a)},uAccentStr:{value:t}},vertexShader:`
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,fragmentShader:`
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
    `,transparent:!0,depthWrite:!0})}function nt(a){const t=a?.palette==="sapphire"?1:a?.palette==="dual"?2:0;return new Be({uniforms:{uPaletteMode:{value:t},uTime:{value:0},uPulse:{value:.45},uHdrScale:{value:a?.hdrScale??1},uFadeEnds:{value:a?.fadeEnds?1:0},uCometMode:{value:a?.cometMode?1:0},uCometSharpness:{value:a?.cometSharpness??2.6},uCometFloor:{value:a?.cometBaseFloor??.04},uHeadU:{value:0},uMaskStart:{value:0},uMaskEnd:{value:1},uRingBands:{value:a?.ringBands?1:0},uGoldBlend:{value:a?.palette==="sapphire"?0:1},uReward:{value:0},uUseHistoryTex:{value:0},uHistoryTex:{value:Ze()}},vertexShader:`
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
    `,fragmentShader:`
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
    `,transparent:!0,depthWrite:!1,side:Pt})}function je(a,t=2.65){return new Be({uniforms:{uIsGold:{value:a?1:0},uTime:{value:0},uHdr:{value:t}},vertexShader:`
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
    `,fragmentShader:`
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
    `,transparent:!0,depthWrite:!1,blending:ze,side:Pt})}function Ut(a){return new Be({uniforms:{uIsGold:{value:a?1:0},uTime:{value:0},uPulse:{value:.45},uEnergy:{value:.85}},vertexShader:`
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
    `,fragmentShader:`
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
          col = mix(coolMuted * (0.50 + tone * 0.82) + vec3(0.24, 0.44, 0.76) * spec1 * 0.45, col, smoothstep(0.10, 0.66, uEnergy));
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
    `,transparent:!0,depthWrite:!0,side:Jt})}function To(){return new Be({uniforms:{uTime:{value:0},uEnergy:{value:.12},uFreqSeed:{value:1}},vertexShader:`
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
    `,fragmentShader:`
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
    `,transparent:!0,depthWrite:!1})}function Io(){return new Be({uniforms:{uFlowZ:{value:0},uBreath:{value:.55},uPulse:{value:.45},uCoherence:{value:.85},uReward:{value:0}},vertexShader:`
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
    `,fragmentShader:`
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
    `,transparent:!0,depthWrite:!0,side:Jt})}function ko(){return new Be({uniforms:{uFlowZ:{value:0},uCoherence:{value:.85}},vertexShader:`
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,fragmentShader:`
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
    `})}function Ze(){const a=new Uint8Array([255,245,220,255]),t=new Rt(a,1,1,$t);return t.needsUpdate=!0,t}function Go(a="#fffef6",t="#f59e0b",e=512,r=1){if(typeof document>"u")return Ze();const i=document.createElement("canvas"),n=i.getContext("2d");if(!n)return Ze();i.width=e,i.height=e;const o=e*.5;n.clearRect(0,0,e,e),n.globalCompositeOperation="lighter";const l=n.createRadialGradient(o,o,0,o,o,o*.22);l.addColorStop(0,"rgba(255, 253, 240, 0.86)"),l.addColorStop(.24,"rgba(251, 191, 36, 0.26)"),l.addColorStop(.68,"rgba(180, 83, 9, 0.03)"),l.addColorStop(1,"rgba(0, 0, 0, 0)"),n.fillStyle=l,n.fillRect(0,0,e,e);const p=(u,c,d,h)=>{n.save(),n.translate(o,o),n.rotate(u);const P=n.createLinearGradient(-c,0,c,0);P.addColorStop(0,"rgba(251,191,36,0)"),P.addColorStop(.22,`${t}42`),P.addColorStop(.45,`${a}f8`),P.addColorStop(.5,"#ffffff"),P.addColorStop(.55,`${a}f8`),P.addColorStop(.78,`${t}42`),P.addColorStop(1,"rgba(251,191,36,0)"),n.fillStyle=P,n.globalAlpha=h,n.beginPath(),n.moveTo(-c,0),n.quadraticCurveTo(0,-d,c,0),n.quadraticCurveTo(0,d,-c,0),n.closePath(),n.fill(),n.restore()};p(0,o*.99,e*.0075,1),p(Math.PI*.5,o*.99*r,e*.0075,1),p(0,o*.54,e*.016,.42),p(Math.PI*.5,o*.54*r,e*.016,.42);const m=n.createRadialGradient(o,o,0,o,o,e*.044);m.addColorStop(0,"#ffffff"),m.addColorStop(.45,a),m.addColorStop(1,"rgba(251, 191, 36, 0)"),n.fillStyle=m,n.fillRect(0,0,e,e);const v=new Ct(i);return v.colorSpace=ft,v.needsUpdate=!0,v}function zo(a=512){if(typeof document>"u")return Ze();const t=document.createElement("canvas"),e=t.getContext("2d");if(!e)return Ze();t.width=a,t.height=a;const r=a*.5;e.clearRect(0,0,a,a),e.globalCompositeOperation="lighter";const i=e.createRadialGradient(r,r,0,r,r,r*.48);i.addColorStop(0,"rgba(255, 252, 236, 0.92)"),i.addColorStop(.28,"rgba(254, 240, 178, 0.36)"),i.addColorStop(.65,"rgba(245, 198, 92, 0.08)"),i.addColorStop(1,"rgba(0,0,0,0)"),e.fillStyle=i,e.fillRect(0,0,a,a);const n=e.createLinearGradient(r,0,r,a);n.addColorStop(0,"rgba(254,243,199,0)"),n.addColorStop(.22,"rgba(254,240,168,0.42)"),n.addColorStop(.46,"rgba(255,253,245,0.96)"),n.addColorStop(.5,"#ffffff"),n.addColorStop(.54,"rgba(255,253,245,0.96)"),n.addColorStop(.78,"rgba(254,240,168,0.42)"),n.addColorStop(1,"rgba(254,243,199,0)"),e.fillStyle=n,e.beginPath(),e.moveTo(r,0),e.quadraticCurveTo(r+a*.022,r,r,a),e.quadraticCurveTo(r-a*.022,r,r,0),e.closePath(),e.fill();const o=new Ct(t);return o.colorSpace=ft,o.needsUpdate=!0,o}function Dt(a,t,e=256){if(typeof document>"u")return Ze();const r=document.createElement("canvas"),i=r.getContext("2d");if(!i)return Ze();r.width=e,r.height=e;const n=e*.5,o=i.createRadialGradient(n,n,0,n,n,n);o.addColorStop(0,a),o.addColorStop(.3,t),o.addColorStop(1,"rgba(0,0,0,0)"),i.fillStyle=o,i.fillRect(0,0,e,e);const l=new Ct(r);return l.colorSpace=ft,l.needsUpdate=!0,l}function Tt(a,t,e,r=128,i=0){const n=new _e,o=new le(t);for(let l=0;l<a.length;l++){const p=a[l],m=e[l]??.25,v=new Float32Array((r+1)*3),u=new Float32Array((r+1)*3);for(let h=0;h<=r;h++){const P=h/r*Math.PI*2,E=Math.cos(P)*p,f=Math.sin(P)*p;v[h*3]=E,v[h*3+1]=f,v[h*3+2]=0;let G=1;if(i>0){const R=Math.abs(f)/i;G=Math.max(0,1-Math.pow(R,1.8))}u[h*3]=G,u[h*3+1]=G,u[h*3+2]=G}const c=new We;c.setAttribute("position",new Me(v,3)),c.setAttribute("color",new Me(u,3));const d=new rt({color:o,vertexColors:!0,transparent:!0,opacity:m,blending:ze,depthWrite:!1});n.add(new st(c,d))}return n}function ao(a,t=!1){return new Be({uniforms:{uIsGold:{value:1},uIncandescent:{value:t?1:0},uPulse:{value:.45},uGoldBlend:{value:1}},vertexShader:`
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,fragmentShader:`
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
    `,transparent:!0,depthWrite:!1})}function _t(a){return new Be({uniforms:{uIsInner:{value:a?1:0},uAngle:{value:Math.PI*.5},uGoldBlend:{value:0},uLock:{value:0},uPulse:{value:.35}},vertexShader:`
      varying vec2 vLocal;
      void main() {
        vLocal = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,fragmentShader:`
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
    `,transparent:!0,depthWrite:!1})}function Lo(a=3.2){return new Be({uniforms:{uHalfSize:{value:a},uBreathAng:{value:Math.PI*.5},uHrAng:{value:Math.PI*.25},uPhaseErr:{value:-.75},uGoldBlend:{value:0},uLock:{value:0},uReward:{value:0},uPulse:{value:.35}},vertexShader:`
      varying vec2 vWorldXY;
      void main() {
        vWorldXY = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,fragmentShader:`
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
    `,transparent:!0,depthWrite:!1})}const w=(a,t,e)=>a<t?t:a>e?e:a,Ae=(a,t,e)=>{const r=w((e-a)/Math.max(1e-6,t-a),0,1);return r*r*(3-2*r)};function Eo(){let a=null,t=-1;return e=>{if(e===a&&e.nowSec===t)return{dt:0,reset:!1};const r=e.nowSec-t,i=a===null||r<=0||r>.25;return a=e,t=e.nowSec,{dt:i?0:r,reset:i}}}function lt(){const a=Eo();let t=0,e=0,r=0;return i=>{const{dt:n,reset:o}=a(i),l=w(Math.max(i.mayerLock,i.coherence),0,1),p=Ae(.24,.84,l),m=Ae(.68,.9,l),v=w(.76+Math.min(.24,(i.streakCount||0)*.04),.76,1),u=m*v;if(o)t=l,e=p,r=u;else if(n>0){t+=(l-t)*(1-Math.exp(-n*3.2)),e+=(p-e)*(1-Math.exp(-n*2.8));const c=u>r?2.2:1.8;r+=(u-r)*(1-Math.exp(-n*c))}return{dt:n,reset:o,lock:t,goldBlend:e,accomplished:Ae(.68,.9,t),reward:r}}}function gt(){let a=null,t=null,e=0,r=0,i=65,n=6,o=0,l=0;const p=v=>{if(!a||e<2)return 0;const u=w(w(v,0,1)*(e-2)+r,0,e-1),c=Math.floor(u),d=Math.min(e-1,c+1),h=u-c,P=a[c]*(1-h)+a[d]*h;return w((P-i)/Math.max(4.5,n),-1,1)};return{update:(v,u,c,d)=>{if(!v||v.length<4){e=0,o=0,l=0;return}const h=v.length;e=h,r=w(u??0,0,.999),(!a||a.length!==h)&&(a=new Float64Array(h),t=new Float64Array(h));for(let f=0;f<h;f++)a[f]=v[f];for(let f=0;f<3;f++){for(let G=0;G<h;G++){let R=0,O=0;for(let z=-4;z<=4;z++){const L=w(G+z,0,h-1),B=5-Math.abs(z);R+=a[L]*B,O+=B}t[G]=R/O}a.set(t)}let P=0;for(let f=0;f<h;f++)P+=a[f];P/=h;let E=4.5;for(let f=0;f<h;f++)E=Math.max(E,Math.abs(a[f]-P));if(E=w(E,4.5,22),d)i=P,n=E;else if(c>0){const f=1-Math.exp(-c*2.4);i+=(P-i)*f,n+=(E-n)*f}o=p(.98),l=w((p(.99)-p(.94))*2.4,-1.5,1.5)},sampleNorm:p,get len(){return e},get range(){return n},get mean(){return i},get curNorm(){return o},get slope(){return l}}}const Wt=new H,ct=new H,jt=new H,Ge=new H,ut=new H,Pe=new H,Ye=new H,Mt=new H,qt=new Co,yt=new H,Xt=new H,Yt=new H;let Zt=0,It=new Float32Array(0),kt=new Float32Array(0),Gt=new Float32Array(0);function Fo(a){Zt>=a||(Zt=a,It=new Float32Array(a),kt=new Float32Array(a),Gt=new Float32Array(a))}function Ne(a,t){const e=t+1,r=(a+1)*e,i=new Float32Array(r*3),n=new Float32Array(r*3),o=new Float32Array(r*2),l=[];for(let m=0;m<=a;m++){const v=m/a;for(let u=0;u<e;u++){const c=(m*e+u)*2;o[c]=v,o[c+1]=u/t}if(m<a){const u=m*e,c=(m+1)*e;for(let d=0;d<t;d++)l.push(u+d,c+d,u+d+1,u+d+1,c+d,c+d+1)}}const p=new We;return p.setAttribute("position",new Me(i,3).setUsage(et)),p.setAttribute("normal",new Me(n,3).setUsage(et)),p.setAttribute("uv",new Me(o,2)),p.setIndex(l),p.boundingSphere=new Bt(new H(0,0,0),40),p}function zt(a,t,e,r=!1){Fo((a+1)*3);const i=It,n=kt,o=Gt,l=1/a;for(let m=0;m<=a;m++){const v=m/a,u=t?(v-l+1)%1:Math.max(0,v-l*.5),c=t?(v+l)%1:Math.min(1,v+l*.5);if(e(u,Wt),e(v,ct),e(c,jt),Ge.subVectors(jt,Wt),Ge.lengthSq()<1e-10?Ge.set(1,0,0):Ge.normalize(),m===0)r?(Pe.set(0,1,0),Math.abs(Ge.dot(Pe))>.92&&Pe.set(0,0,1)):(Pe.set(0,0,1),Math.abs(Ge.dot(Pe))>.92&&Pe.set(0,1,0)),Ye.crossVectors(Ge,Pe).normalize(),Pe.crossVectors(Ye,Ge).normalize(),yt.copy(Pe),ut.copy(Ge);else{Mt.crossVectors(ut,Ge);const h=Mt.length();if(h>1e-6){const P=w(ut.dot(Ge),-1,1);qt.setFromAxisAngle(Mt.divideScalar(h),Math.acos(P)),Pe.applyQuaternion(qt).normalize()}Ye.crossVectors(Ge,Pe).normalize(),Pe.crossVectors(Ye,Ge).normalize(),ut.copy(Ge)}const d=m*3;i[d]=ct.x,i[d+1]=ct.y,i[d+2]=ct.z,n[d]=Pe.x,n[d+1]=Pe.y,n[d+2]=Pe.z,o[d]=Ye.x,o[d+1]=Ye.y,o[d+2]=Ye.z}let p=0;if(t){const m=a*3;Xt.set(n[m],n[m+1],n[m+2]),Yt.set(o[m],o[m+1],o[m+2]);const v=w(Xt.dot(yt),-1,1),u=Yt.dot(yt);p=Math.atan2(u,v)}return p}function vt(a,t,e,r,i,n,o=1,l=1){const p=a.getAttribute("position"),m=a.getAttribute("normal"),v=p.array,u=m.array,c=e+1,d=It,h=kt,P=Gt;for(let E=0;E<=t;E++){const f=E/t,G=n(f),R=E*3,O=d[R],z=d[R+1],L=d[R+2];let B=h[R],A=h[R+1],j=h[R+2],Z=P[R],W=P[R+1],K=P[R+2];if(r&&Math.abs(i)>1e-5){const re=i*f,X=Math.cos(re),T=Math.sin(re),x=B*X+Z*T,I=A*X+W*T,J=j*X+K*T,Y=-B*T+Z*X,ee=-A*T+W*X,ie=-j*T+K*X;B=x,A=I,j=J,Z=Y,W=ee,K=ie}const ue=E*c;for(let re=0;re<c;re++){const X=re/e*Math.PI*2,T=Math.cos(X)*l,x=Math.sin(X)*o,I=Z*T+B*x,J=W*T+A*x,Y=K*T+j*x,ee=(ue+re)*3;v[ee]=O+I*G,v[ee+1]=z+J*G,v[ee+2]=L+Y*G;const ie=1/Math.max(1e-6,Math.hypot(I,J,Y));u[ee]=I*ie,u[ee+1]=J*ie,u[ee+2]=Y*ie}}p.needsUpdate=!0,m.needsUpdate=!0}function St(a,t,e,r,i,n,o=1,l=1,p=!1){const m=zt(t,r,i,p);vt(a,t,e,r,m,n,o,l)}function No(a,t){const e=new _e,r=148,i=30,n=lt();let o={...oo};const l=160,p=new Float32Array(l),m=new Uint8Array(l*4),v=new Rt(m,l,1,$t,wo);v.minFilter=Ot,v.magFilter=Ot,v.wrapS=Ht,v.wrapT=Ht;let u=0;const c=new Float32Array(r+1),d=new Float32Array(r+1);let h=!1;const P=Ne(r,i),E=Ne(r,16),f=ht({tintHex:799848,opacity:o.glassBackOpacity}),G=pt({causticTint:new le(10108934),causticStrength:o.glassCausticStrength,baseAlpha:o.glassBaseAlpha,rimBoost:o.glassRimIntensity,stripBoost:o.glassStripIntensity});G.uniforms.uGoldMix.value=.5;const R=nt({palette:"gold",hdrScale:o.coreHdrScale,fadeEnds:!1,cometMode:!1});R.uniforms.uMaskStart.value=0,R.uniforms.uMaskEnd.value=1,R.uniforms.uUseHistoryTex.value=1,R.uniforms.uHistoryTex.value=v;const O=new se(P,f);O.renderOrder=1;const z=new se(E,R);z.renderOrder=3;const L=new se(P,G);L.renderOrder=6,e.add(O,z,L);const B=ao(!0,!0),A=new se(new At(1,22,16),B);A.scale.setScalar(o.orbRadius),A.renderOrder=7,e.add(A);const j=new _e,Z=[],W=128,K=new Float32Array((W+1)*3);for(let M=0;M<=W;M++){const k=M/W*Math.PI*2;K[M*3]=Math.cos(k),K[M*3+1]=Math.sin(k),K[M*3+2]=0}const ue=5;for(let M=0;M<ue;M++){const k=new We;k.setAttribute("position",new Me(K.slice(),3));const Q=new rt({color:13935688,transparent:!0,opacity:.25,blending:ze,depthWrite:!1}),ne=new st(k,Q);ne.position.z=.08,j.add(ne),Z.push({line:ne,mat:Q,phaseOff:M/ue})}const re=new qe({map:t,color:16639626,transparent:!0,opacity:0,blending:ze,depthWrite:!1}),X=new De(re);X.position.z=.12,X.scale.set(2.8,2.8,1),j.add(X);const T=new qe({map:a,color:16777215,transparent:!0,opacity:1,blending:ze,depthWrite:!1}),x=new De(T);x.position.z=.18,x.scale.set(3.25,3.45,1),j.add(x),e.add(j);const I=new le(799848),J=new le(3807235),Y=new le(3718648),ee=new le(13935688),ie=new le(12248829),g=new le(16777215),U=38,te=new Float32Array(U*2*3),q=new We;q.setAttribute("position",new Me(te,3).setUsage(et));const ce=new rt({color:10859772,transparent:!0,opacity:o.dashOpacity,blending:ze,depthWrite:!1}),me=new eo(q,ce);me.renderOrder=4,e.add(me);const D=gt();let ae=56;const s={future_arc:new H(3.4,0,.02),hr_scattered:new H(-1.8,0,0),now_star:new H(2.18,0,.18),past_gold:new H(.7,0,0)},y=new H,_=new H;return{group:e,update:(M,k=5.5)=>{const{dt:Q,reset:ne,goldBlend:C,reward:F}=n(M),xe=60/w(M.breathRateBpm||5.5,4,12),be=xe*w(o.waveCycles,1.2,3.6),Oe=w(M.rmssd||56,15,110);ne?ae=Oe:Q>0&&(ae+=(Oe-ae)*(1-Math.exp(-Q*2.5)));const ve=-6.35,oe=Math.min(2.18,Math.max(.85,k*.44)),Se=Math.max(oe+1.8,Math.min(6.35,k*.96)),ge=12.7,Te=1.24*w(o.waveAmplitude,.4,1.75)*(.86+.16*w(ae/70,.3,1.1)),Ce=V=>{const $=(V-oe)/ge*be,pe=M.breathPhaseRad+$/xe*Math.PI*2;return-Math.cos(pe)*Te};D.update(M.waveformSmooth,M.hrScrollFrac,Q,ne);const Le=o.historySpeed>=.02;R.uniforms.uUseHistoryTex.value=Le?1:0;const Ve=be*((oe-ve)/ge),N=Math.max(.02,Ve/l);if(ne)p.fill(C),u=0;else if(Q>0&&Le){u+=Q*w(o.historySpeed,.02,2.5);const V=Math.min(l,Math.floor(u/N));if(V>0)if(u-=V*N,V>=l)p.fill(C);else{p.copyWithin(0,V);for(let $=l-V;$<l;$++)p[$]=C}p[l-1]=C,p[l-2]=p[l-2]*.5+C*.5}for(let V=0;V<l;V++){const $=Math.round(w(p[V],0,1)*255),pe=V*4;m[pe]=$,m[pe+1]=$,m[pe+2]=$,m[pe+3]=255}v.needsUpdate=!0;const b=V=>{const $=ve+V*(oe-ve),pe=D.sampleNorm(V),Fe=(1-C)*Math.sin(V*Math.PI*2-M.nowSec*.38)*.22*w(o.scatteredDrift,0,1),Ue=pe*Te*.94+Fe,ke=Ce($),$e=Ae(.24,.86,C),Je=Math.pow(Ae(.55,1,V),1.4),it=w(Math.pow(C,1.55)*.82+Je*$e*.85,0,1);return Ue*(1-it)+ke*it},S=Ce(oe),de=w(o.hrFluidity,0,1),we=18-de*13.5,Ee=Q>0?1-Math.exp(-Q*we):1;for(let V=0;V<=r;V++){const $=V/r,pe=Math.pow($,3.8)*Math.pow(C,1.35),Fe=b($)*(1-pe)+S*pe;ne||!h?d[V]=Fe:d[V]=c[V]+(Fe-c[V])*Ee}if(de>.2){const V=w((de-.2)/.8,0,1)*.65;c[0]=d[0],c[r]=d[r];for(let $=1;$<r;$++){const pe=.25*d[$-1]+.5*d[$]+.25*d[$+1];c[$]=d[$]*(1-V)+pe*V}}else c.set(d);h=!0;const fe=(V,$)=>{const pe=w(V,0,1),Fe=ve+pe*(oe-ve),Ue=pe*r,ke=Math.floor(Ue),$e=Math.min(r,ke+1),Je=Ue-ke,it=c[ke]*(1-Je)+c[$e]*Je,uo=Math.sin(pe*Math.PI*2+.4)*w(o.depthSwing,0,.6)*(1-Math.pow(pe,3.5));$.set(Fe,it,uo)},Ie=V=>{const $=w(V,0,1),pe=Ae(0,.08,$),Fe=w(1-o.starTaperSpan,.08,.96),Ue=1-Ae(Fe,1,$),ke=Math.pow(w(Ue,0,1),w(o.starTaperCurve,.4,3.2)),$e=w(o.tubeTaper,0,1),Je=1-$e+$e*Math.sin($*Math.PI);return Math.max(.006,o.tubeTipRadius+o.tubeRadius*Je*pe*ke)},He=w(o.tubeOvalRatio,.6,1.8),Ke=1/Math.sqrt(He),Xe=Math.sqrt(He),tt=zt(r,!1,fe,!1);vt(P,r,i,!1,tt,Ie,Ke,Xe),vt(E,r,16,!1,tt,V=>Math.max(.005,Ie(V)*w(o.coreRatio,.06,.92)),Ke,Xe*.92),R.uniforms.uTime.value=M.nowSec,R.uniforms.uPulse.value=M.beatPulse,R.uniforms.uGoldBlend.value=C,R.uniforms.uReward.value=F,R.uniforms.uHdrScale.value=o.coreHdrScale,G.uniforms.uPulse.value=M.beatPulse,G.uniforms.uGoldMix.value=.04+C*.72+F*.2,G.uniforms.uRimBoost.value=o.glassRimIntensity,G.uniforms.uStripBoost.value=o.glassStripIntensity,G.uniforms.uCausticStrength.value=o.glassCausticStrength,G.uniforms.uBaseAlpha.value=o.glassBaseAlpha,f.uniforms.uTint.value.copy(I).lerp(J,C),f.uniforms.uOpacity.value=o.glassBackOpacity,fe(1,_),A.visible=o.orbRadius>=.005,A.position.set(_.x,_.y,.1),A.scale.setScalar(Math.max(.005,o.orbRadius)*(1+M.beatPulse*.18+F*.12)),B.uniforms.uGoldBlend.value=C,B.uniforms.uPulse.value=M.beatPulse,j.position.set(oe,S,0);const ot=(1.55+C*1.65+F*.65+M.beatPulse*(.28+F*.32))*w(o.starScale,.2,2.5);x.scale.set(ot,ot*1.12,1),T.opacity=.28+C*.62+F*.1,T.color.copy(ie).lerp(g,C);const Lt=(1.8+F*2.4+M.beatPulse*.45*F)*w(o.starScale,.35,2.2);X.scale.set(Lt,Lt,1),re.opacity=w(F*(.28+M.beatPulse*.18)*o.starHaloOpacity,0,1);const ro=(.3+C*.26+F*.1)*w(o.ringSpeed,.15,2.8);for(let V=0;V<Z.length;V++){const $=Z[V],pe=((M.nowSec*ro+$.phaseOff)%1+1)%1,Fe=.22+pe*(.55+C*.68+F*.38);$.line.scale.setScalar(Fe);const Ue=Math.sin(pe*Math.PI)*(1-pe*.38);$.mat.opacity=w(Ue*(.02+C*.36+F*.24+M.beatPulse*.12*F)*o.ringOpacity,0,1),$.mat.color.copy(Y).lerp(ee,C)}me.visible=o.dashOpacity>.005,ce.opacity=w(o.dashOpacity,0,1);const Et=q.getAttribute("position"),Qe=Et.array,wt=Se-oe,no=(M.nowSec*.55%1+1)%1;for(let V=0;V<U;V++){const $=(V+no*.5)/U,pe=Math.min(1,$+.48/U),Fe=oe+$*wt,Ue=oe+pe*wt,ke=V*6;Qe[ke]=Fe,Qe[ke+1]=Ce(Fe),Qe[ke+2]=.02,Qe[ke+3]=Ue,Qe[ke+4]=Ce(Ue),Qe[ke+5]=.02}Et.needsUpdate=!0;const Ft=w(oe+wt*.52,oe+.4,Se-.25);s.future_arc.set(Ft,Ce(Ft),.02);const so=Math.max(ve+.8,-Math.min(2.1,k*.45)),lo=w((so-ve)/(oe-ve),.35,.82);fe(lo,y),s.hr_scattered.copy(y),s.now_star.set(oe,S,.18);const io=w(oe-Math.min(1.6,k*.35),-k*.3,oe-.45),co=w((io-ve)/(oe-ve),.65,.93);fe(co,y),s.past_gold.copy(y)},anchors:s,setTuning:M=>{o=M}}}function Vo(a,t,e){const r=new _e,i=1.94,n=.4,o=1.02,l=.3,p=[2.36,2.55,2.75,2.96,3.18,3.41,3.65,3.9,4.16],m=[.38,.31,.25,.2,.16,.12,.09,.06,.04],v=Tt(p,13935688,m,160);v.position.z=-.25,r.add(v);const u=v.children.map(s=>s.material),c=lt(),d=new le(6583435),h=new le(16103746),P=new le(331292),E=new le(6037762),f=new at(i,n,44,150),G=new at(i,n*.44,28,150),R=ht({tintHex:734826,opacity:.56}),O=nt({palette:"sapphire",hdrScale:1.32,cometMode:!0,cometSharpness:3.4,cometBaseFloor:0,ringBands:!0}),z=pt({causticTint:new le(814264),causticStrength:.36,baseAlpha:.025,rimBoost:1.18,stripBoost:1.25}),L=new se(f,R);L.renderOrder=1;const B=new se(G,O);B.renderOrder=2;const A=new se(f,z);A.renderOrder=5,r.add(L,B,A);const j=new at(o,l,40,128),Z=new at(o,l*.46,26,128),W=ht({tintHex:4332035,opacity:.58}),K=nt({palette:"gold",hdrScale:1.38,cometMode:!0,cometSharpness:2.5,cometBaseFloor:.03,ringBands:!0}),ue=pt({causticTint:new le(10108934),causticStrength:.48,baseAlpha:.025,rimBoost:1.14,stripBoost:1.22});ue.uniforms.uGoldMix.value=.86;const re=new se(j,W);re.renderOrder=1;const X=new se(Z,K);X.renderOrder=2;const T=new se(j,ue);T.renderOrder=5,r.add(re,X,T);const x=Lo(3.2),I=new se(new xo(.55,2.56,96,1),x);I.position.z=.08,I.renderOrder=6,r.add(I);const J=_t(!1),Y=new se(new mt(.78,.78),J);Y.renderOrder=8;const ee=_t(!0),ie=new se(new mt(.58,.58),ee);ie.renderOrder=8,r.add(Y,ie);const g=new H,U=new H,te=new H,q=gt();let ce=-.72,me=0;const D={ib_breath_pearl:new H(0,-i,.28),ib_hr_pearl:new H(0,-o,.28),ib_bridge:new H(0,-2.96*.5,.14),ib_halo_rings:new H(0,2.75,-.25)};return{group:r,update:s=>{const{dt:y,reset:_,lock:he,goldBlend:M,reward:k}=c(s),Q=-Math.PI*.5-s.breathPhaseRad;q.update(s.waveformSmooth,s.hrScrollFrac,y,_);const ne=Math.pow(1-he,1.25);let C=-.86*ne;if(q.len>=12){const N=Math.atan2(q.slope,-q.curNorm),b=-Math.PI*.5-N,S=Math.atan2(Math.sin(b-Q),Math.cos(b-Q));C=(-.86-.24*Math.sin(S*.7)+.14*Math.sin(s.nowSec*.55))*ne}if(_)ce=C;else if(y>0){const N=Math.atan2(Math.sin(C-ce),Math.cos(C-ce));ce+=N*(1-Math.exp(-y*4.4))}const F=Q+ce,ye=Math.cos(Q)*i,xe=Math.sin(Q)*i,be=Math.cos(F)*o,Oe=Math.sin(F)*o;U.set(ye,xe,.28),g.set(be,Oe,.28),Y.position.copy(U),ie.position.copy(g),Y.scale.setScalar(1+s.breathVal*.025),ie.scale.setScalar(1+s.beatPulse*.028);const ve=Math.atan2(Math.sin(F-Q),Math.cos(F-Q)),oe=w(Math.cos(ve),0,1),Se=Math.pow(oe,8)*Ae(.76,.96,oe),ge=w(Se*Ae(.32,.86,he),0,1);if(_)me=ge;else if(y>0){const N=1-Math.exp(-y*5.5);me+=(ge-me)*N}const Te=me,Ce=w(M*.62+Te*.45,0,1);te.addVectors(g,U).multiplyScalar(.5),x.uniforms.uBreathAng.value=Q,x.uniforms.uHrAng.value=F,x.uniforms.uPhaseErr.value=ve,x.uniforms.uGoldBlend.value=M,x.uniforms.uLock.value=Te,x.uniforms.uReward.value=k,x.uniforms.uPulse.value=s.beatPulse,J.uniforms.uAngle.value=Q,J.uniforms.uLock.value=Te,J.uniforms.uPulse.value=s.beatPulse,ee.uniforms.uAngle.value=F,ee.uniforms.uGoldBlend.value=Ce,ee.uniforms.uLock.value=Te,ee.uniforms.uPulse.value=s.beatPulse;const Le=N=>(N/(Math.PI*2)%1+1)%1;O.uniforms.uHeadU.value=Le(Q+.16),O.uniforms.uTime.value=s.nowSec,O.uniforms.uPulse.value=s.beatPulse,O.uniforms.uReward.value=k*.25,z.uniforms.uPulse.value=s.beatPulse,z.uniforms.uGoldMix.value=M*.08+k*.12,K.uniforms.uHeadU.value=Le(F+.22),K.uniforms.uTime.value=s.nowSec,K.uniforms.uPulse.value=s.beatPulse,K.uniforms.uGoldBlend.value=M,K.uniforms.uReward.value=k,K.uniforms.uHdrScale.value=.12+M*.86+k*.22,ue.uniforms.uPulse.value=s.beatPulse,ue.uniforms.uGoldMix.value=M*.94,ue.uniforms.uCausticStrength.value=.14+M*.36,W.uniforms.uTint.value.copy(P).lerp(E,M);const Ve=(s.nowSec*.65%1+1)%1;for(let N=0;N<u.length;N++){const b=N/Math.max(1,u.length-1),S=Math.abs(b-Ve),de=Math.exp(-(S*S)*24)*k*(.55+s.beatPulse*.35);u[N].color.copy(d).lerp(h,M),u[N].opacity=w(m[N]*(.48+M*.56+k*.42)+de*.26,.025,.88)}v.scale.setScalar(.97+s.breathVal*.04+k*.02),D.ib_breath_pearl.copy(U),D.ib_hr_pearl.copy(g),D.ib_bridge.copy(te)},anchors:D}}function Kt(a,t){const e=t+1,r=(a+1)*e,i=new Float32Array(r*3),n=new Float32Array(r*3),o=new Float32Array(r*2),l=[];for(let m=0;m<=a;m++){const v=m/a;for(let u=0;u<e;u++){const c=(m*e+u)*2;o[c]=v,o[c+1]=u/t}if(m<a){const u=m*e,c=(m+1)*e;for(let d=0;d<t;d++)l.push(u+d,c+d,u+d+1,u+d+1,c+d,c+d+1)}}const p=new We;return p.setAttribute("position",new Me(i,3).setUsage(et)),p.setAttribute("normal",new Me(n,3).setUsage(et)),p.setAttribute("uv",new Me(o,2)),p.setIndex(l),p.boundingSphere=new Bt(new H(0,0,0),10),p}function Qt(a,t,e,r,i,n,o,l,p){const m=a.getAttribute("position"),v=a.getAttribute("normal"),u=m.array,c=v.array,d=e+1;for(let h=0;h<=t;h++){const P=h/t,E=n+P*(i-n),f=Math.pow(Math.sin(P*Math.PI),.68),G=Math.pow(Math.abs(Math.sin(P*Math.PI*3)),.62),R=o*f*(.24+.76*G),O=Math.sin(P*Math.PI*3+l*.3)*.055*f*p,z=p*(P*Math.PI*2.55+l),L=Math.cos(z),B=Math.sin(z),A=h*d;for(let j=0;j<d;j++){const Z=j/e*2-1,W=Z*R,ue=(Math.sin(Z*Math.PI*2.5)*.14+(1-Z*Z)*.4)*R,re=W*L-ue*B,X=W*B+ue*L,T=(A+j)*3;u[T]=r+O+re,u[T+1]=E,u[T+2]=X}}for(let h=0;h<=t;h++){const P=h>0?h-1:0,E=h<t?h+1:t;for(let f=0;f<d;f++){const G=f>0?f-1:0,R=f<e?f+1:e,O=(h*d+f)*3,z=(h*d+G)*3,L=(h*d+R)*3,B=(P*d+f)*3,A=(E*d+f)*3,j=u[L]-u[z],Z=u[L+1]-u[z+1],W=u[L+2]-u[z+2],K=u[A]-u[B],ue=u[A+1]-u[B+1],re=u[A+2]-u[B+2];let X=Z*re-W*ue,T=W*K-j*re,x=j*ue-Z*K;const I=Math.hypot(X,T,x);if(I>1e-8){const J=1/I;c[O]=X*J,c[O+1]=T*J,c[O+2]=x*J}else c[O]=0,c[O+1]=0,c[O+2]=1}}m.needsUpdate=!0,v.needsUpdate=!0}function Oo(a,t){const e=new _e,r=12,i=7.1,n=5,o=6,l=g=>-i*.5+g/(r-1)*i,p=g=>{const U=g/(r-1)*2-1;return 2.18+U*U*.34},m=[],v=[];for(let g=0;g<15;g++){const U=g/14;m.push(.44+U*3.15),v.push(w((1-U*.88)*.42,.03,.42))}const u=Tt(m,13935688,v,160,2.08);u.position.set(0,0,-.35),e.add(u);const c=u.children.map(g=>g.material),d=lt(),h=new le(3718648),P=new le(16103746),E=new rt({color:4674921,transparent:!0,opacity:.32,depthWrite:!1});for(const g of[1,-1]){const U=[];for(let te=0;te<=48;te++){const q=te/48*2-1;U.push(new H(q*i*.51,g*(2.18+q*q*.34),-.02))}e.add(new st(new We().setFromPoints(U),E))}const f=[.04,.055,.07,.085,.095,.1,.115,.145,.185,.235,.295,.36],G=new At(.132,24,20),R=xt(1981023,.38),O=xt(16096779,1.05),z=xt(8246268,1.05),L=[];for(let g=0;g<r;g++){const U=l(g),te=p(g),q=g===n,ce=g===o,me=q?O:ce?z:R,D=new se(G,me);D.position.set(U,te+.04,0),D.renderOrder=6;const ae=new se(G,me);if(ae.position.set(U,-te-.04,0),ae.renderOrder=6,e.add(D,ae),!q&&!ce){const s=To();s.uniforms.uFreqSeed.value=g+1;const y=new se(new Mo(.015,.015,te*2,8,72),s);y.position.set(U,0,0),y.renderOrder=3,e.add(y),L.push({mesh:y,mat:s,x:U,idx:g,targetHz:f[g]})}}const B=140,A=20,j=Kt(B,A),Z=Ut(!0),W=new se(j,Z);W.renderOrder=5;const K=Kt(B,A),ue=Ut(!1),re=new se(K,ue);re.renderOrder=5,e.add(W,re);const X=new De(new qe({map:t,color:16774084,transparent:!0,opacity:.34,blending:ze,depthWrite:!1}));X.scale.set(2.55,1.45,1),X.position.set(0,0,-.14),X.renderOrder=4;const T=new De(new qe({map:a,color:16777215,transparent:!0,opacity:.96,blending:ze,depthWrite:!1}));T.scale.set(1.25,3.85,1),T.position.set(0,0,.25),T.renderOrder=8,e.add(X,T);const x=(g,U)=>{if(!g||g.length===0)return 0;let te=0,q=1/0;for(let ce=0;ce<g.length;ce++){const me=Math.abs(g[ce].f-U);me<q&&(q=me,te=g[ce].p)}return te},I=new Float64Array(r);let J=350,Y=.5;const ee={ic_outer_strings:new H(l(2),.35,0),ic_gold_pillar:new H(l(n),.15,.1),ic_kiss_blade:new H(0,0,.25),ic_acoustic_rings:new H(2.25,.85,-.35)};return{group:e,update:g=>{const{dt:U,reset:te,lock:q,reward:ce}=d(g),me=g.spectrum||[],D=w(g.breathRateBpm||5.5,4,10),ae=w(D/60,.065,.14);let s=1e-4,y=1e-4;const _=new Array(r);for(let N=0;N<r;N++){const b=Math.max(0,x(me,f[N]));_[N]=b,s+=b,b>y&&(y=b)}const he=Math.max(_[n],x(me,ae)),M=Math.max(_[o],x(me,ae+.015)),k=me.length>0&&s>1,Q=k?(he+M)/s:q,ne=w(k?w(Q*2.15,0,1)*.55+q*.45:q,.06,1);if(te){for(let N=0;N<r;N++)I[N]=_[N];J=y,Y=ne}else if(U>0){const N=1-Math.exp(-U*3),b=1-Math.exp(-U*2.5);for(let S=0;S<r;S++)I[S]+=(_[S]-I[S])*N;J+=(y-J)*b,Y+=(ne-Y)*N}const C=Y,F=w(Math.max(ce*.85,Ae(.68,.92,C)),0,1),ye=.88+g.breathVal*.24,xe=w((D-5.5)/1.5,-.25,.25),be=(.048+C*.285+F*.045+g.beatPulse*.024*C)*ye*(1-xe*.16),Oe=(.048+C*.285+F*.045+g.beatPulse*.024*C)*ye*(1+xe*.16),ve=l(n),oe=l(o),Se=p(n),ge=p(o),Te=Math.sin(g.nowSec*.55)*(.2+(1-C)*.38)+(g.breathVal-.5)*.18;Qt(j,B,A,ve,Se,-Se,be,Te,1),Qt(K,B,A,oe,ge,-ge,Oe,Te,-1),Z.uniforms.uTime.value=g.nowSec,Z.uniforms.uPulse.value=g.beatPulse,Z.uniforms.uEnergy.value=w(C+F*.18,0,1.15),ue.uniforms.uTime.value=g.nowSec,ue.uniforms.uPulse.value=g.beatPulse,ue.uniforms.uEnergy.value=w(C+F*.15,0,1.12);for(let N=0;N<L.length;N++){const b=L[N],S=w(I[b.idx]/Math.max(J,350),0,1),de=k?0:(1-C)*(.3+.22*Math.abs(Math.sin(g.nowSec*1.1+b.idx*1.1))),we=k?S*(1.05-C*.72):de,Ee=w(we*(1-F*.55),.02,1);b.mat.uniforms.uTime.value=g.nowSec,b.mat.uniforms.uEnergy.value=Ee;const fe=.85+Ee*.9;b.mesh.scale.set(fe,1,fe)}const Ce=.32+C*.62+F*.26+g.beatPulse*.2*C;T.scale.set(.68*Ce,(3.25+g.breathVal*.7)*Ce,1),T.material.opacity=.05+C*.72+F*.16,X.material.opacity=.02+C*.2+F*.16+g.beatPulse*.08*C;const Le=(g.nowSec*.58%1+1)%1,Ve=Ae(.28,.82,C);for(let N=0;N<c.length;N++){const b=N/Math.max(1,c.length-1),S=Math.abs(b-Le),de=Math.exp(-(S*S)*28)*F*(.45+g.beatPulse*.3);c[N].color.copy(h).lerp(P,Ve),c[N].opacity=w(v[N]*(.24+Ve*.76+F*.45)+de*.24,.012,.92)}u.scale.setScalar(.92+g.breathVal*.1+F*.04)},anchors:ee}}function Ho(a,t,e){const r=a*2,i=(t+1)*(e+1),n=r*i,o=new Float32Array(n*3),l=new Float32Array(n*2),p=new Float32Array(n),m=new Float32Array(n),v=[];let u=0;for(const d of[-1,1])for(let h=0;h<a;h++){const P=h/Math.max(1,a-1),E=u*i;for(let f=0;f<=t;f++){const G=f/t;for(let R=0;R<=e;R++){const O=R/e,z=E+f*(e+1)+R;l[z*2]=G,l[z*2+1]=O,p[z]=P,m[z]=d}if(f<t)for(let R=0;R<e;R++){const O=E+f*(e+1)+R,z=E+(f+1)*(e+1)+R,L=E+(f+1)*(e+1)+(R+1),B=E+f*(e+1)+(R+1);v.push(O,z,B,z,L,B)}}u++}const c=new We;return c.setAttribute("position",new Me(o,3)),c.setAttribute("uv",new Me(l,2)),c.setAttribute("aLayerIdx",new Me(p,1)),c.setAttribute("aSide",new Me(m,1)),c.setIndex(v),c.boundingSphere=new Bt(new H(0,1.5,-16),30),c}function Uo(a,t){const e=new _e,r=new mt(34,42,4,4);r.rotateX(-Math.PI*.5),r.translate(0,0,-17.5);const i=ko(),n=new se(r,i);n.renderOrder=1,e.add(n);const o=Ho(14,136,12),l=Io(),p=new se(o,l);p.frustumCulled=!1,p.renderOrder=3,e.add(p);const m=95,v=new Float32Array(m*3);for(let x=0;x<m;x++){const I=Math.sin(x*12.9898)*43758.5453,J=Math.sin(x*78.233+1.3)*28461.123,Y=I-Math.floor(I),ee=J-Math.floor(J);v[x*3]=(Y-.5)*44,v[x*3+1]=3.2+ee*12.5,v[x*3+2]=-39.5}const u=new We;u.setAttribute("position",new Me(v,3));const c=new to(u,new yo({color:9741240,size:.055,transparent:!0,opacity:.22,sizeAttenuation:!0,depthWrite:!1}));e.add(c);const d=new _e;d.position.set(0,2.02,-31.5);const h=new De(new qe({map:t,color:1981023,transparent:!0,opacity:.36,blending:ze,depthWrite:!1}));h.scale.set(17.5,11.5,1),h.position.set(0,.25,-1.8),d.add(h);const P=new se(new bo(2.24,64),new So({color:66312}));P.position.z=-.05,P.renderOrder=2,d.add(P);const E=new Be({uniforms:{uPulse:{value:.45},uCoherence:{value:.85}},vertexShader:`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,fragmentShader:`
      uniform float uPulse;
      uniform float uCoherence;
      varying vec2 vUv;
      void main() {
        float warm = smoothstep(0.22, 0.86, uCoherence);
        vec3 coolCol = vec3(0.42, 0.88, 1.55);
        vec3 goldCol = vec3(2.15, 1.56, 0.58);
        vec3 col = mix(coolCol, goldCol, warm) * (1.08 + uPulse * 0.22);
        gl_FragColor = vec4(col, 1.0);
      }
    `,transparent:!0}),f=new se(new at(2.28,.056,16,108),E);f.renderOrder=4,d.add(f);const G=new Be({uniforms:{uRadius:{value:.62},uColor:{value:new le(16639626)},uOpacity:{value:.45}},vertexShader:`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,fragmentShader:`
      uniform float uRadius;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float d = r - uRadius;
        float spine = exp(-(d * d) / 0.00055);
        float halo = exp(-(d * d) / 0.0075) * 0.36;
        float mask = smoothstep(1.0, 0.92, r);
        float a = (spine + halo) * uOpacity * mask;
        vec3 col = uColor * (0.85 + spine * 0.65);
        gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
      }
    `,transparent:!0,blending:ze,depthWrite:!1}),R=new se(new mt(9.6,9.6),G);R.position.z=.28,R.renderOrder=7,d.add(R);const O=new De(new qe({map:a,color:16639626,transparent:!0,opacity:.36,blending:ze,depthWrite:!1}));O.scale.set(8.2,8.2,1),O.position.z=-.15,d.add(O);const z=new De(new qe({map:t,color:14412542,transparent:!0,opacity:.72,blending:ze,depthWrite:!1}));z.scale.set(10.2,3.8,1),z.position.set(0,-1.72,.8),z.renderOrder=5,d.add(z),e.add(d);const L=152,B=[{geo:Ne(L,10),mat:je(!0,2.75),mesh:null,lat:-.95,ph:0,y:.06,rad:.032},{geo:Ne(L,8),mat:je(!0,2.1),mesh:null,lat:-.42,ph:1.2,y:.055,rad:.018},{geo:Ne(L,8),mat:je(!0,1.65),mesh:null,lat:-.05,ph:2.5,y:.052,rad:.012},{geo:Ne(L,10),mat:je(!1,2.85),mesh:null,lat:1,ph:2.1,y:.06,rad:.03},{geo:Ne(L,8),mat:je(!1,2.15),mesh:null,lat:.48,ph:3.4,y:.055,rad:.018},{geo:Ne(L,8),mat:je(!1,1.6),mesh:null,lat:.12,ph:4.7,y:.052,rad:.012},{geo:Ne(L,8),mat:je(!0,.52),mesh:null,lat:-.68,ph:0,y:.012,rad:.095},{geo:Ne(L,8),mat:je(!1,.48),mesh:null,lat:.72,ph:2.1,y:.012,rad:.095}];for(let x=0;x<B.length;x++){const I=new se(B[x].geo,B[x].mat);I.renderOrder=x<6?6:2,B[x].mesh=I,e.add(I)}const A=x=>{for(let I=0;I<B.length;I++)x==="performance"?B[I].mesh.visible=I===0||I===1||I===3||I===4:x==="balanced"?B[I].mesh.visible=I<6:B[I].mesh.visible=!0},j=new le(3718648),Z=new le(16639626),W=new le(9684477),K=new le(16708551),ue=lt(),re=gt(),X={id_eclipse_breath:new H(0,3.8,-31.2),id_river_stream:new H(0,.15,-7.5),id_canyon_strata:new H(-4.2,1.35,-10),id_golden_highway:new H(0,.18,-14)};return{group:e,update:x=>{const{dt:I,reset:J,lock:Y,goldBlend:ee,reward:ie}=ue(x),g=x.nowSec*.82;re.update(x.waveformSmooth,x.hrScrollFrac,I,J),i.uniforms.uFlowZ.value=g,i.uniforms.uCoherence.value=Y,l.uniforms.uFlowZ.value=g,l.uniforms.uBreath.value=x.breathVal,l.uniforms.uCoherence.value=Y,l.uniforms.uPulse.value=x.beatPulse,l.uniforms.uReward.value=ie,E.uniforms.uPulse.value=x.beatPulse,E.uniforms.uCoherence.value=Y;const U=O.material;U.opacity=.16+ee*.24+ie*.28+x.beatPulse*.1,U.color.copy(j).lerp(Z,ee);const te=7.4+x.breathVal*1.6+ie*2.8;O.scale.set(te,te,1),G.uniforms.uRadius.value=.5+x.breathVal*.28,G.uniforms.uColor.value.copy(j).lerp(Z,ee),G.uniforms.uOpacity.value=.38+x.breathVal*.44+ie*.16,z.material.color.copy(W).lerp(K,ee),d.position.y=1.92+x.breathVal*.26;const q=s=>{const y=w((-s-2)/34,0,1),_=w(y/.1,0,1)*(1-w((y-.78)/.22,0,1)),he=_*_*(3-2*_);return Math.sin(s*.52+g*.85)*1.45*(.28+.72*(1-y))*(.45+.55*he)+Math.sin(s*.22+g*.32)*.55*(1-y)},ce=3.2,me=-30.2,D=.16+(1-Y)*.32-ie*.04,ae=.025+(1-Y)*.11;for(let s=0;s<B.length;s++){const y=B[s];if(!y.mesh.visible)continue;const _=s>=6,he=s<3||s===6,M=s===0||s===3?10:8;St(y.geo,L,M,!1,(k,Q)=>{const ne=ce+k*(me-ce),C=q(ne),ye=(re.len>4?re.sampleNorm(1-k):0)*(.36*(1-Y)+.08)*(1-k*.65),xe=Math.sin(k*Math.PI*(6.5+(1-Y)*4)-g*1.4+y.ph)*ae,be=D*(1-k*.74);Q.set(C+y.lat*be+xe+ye*(he?1:-.6),y.y,ne)},k=>(_?.025:.009)+(1-k)*y.rad*(1+ie*.15),_?.12:.42,_?2.4:1.5,!0),y.mat.uniforms.uTime.value=x.nowSec,he?y.mat.uniforms.uIsGold.value=s===0?Math.max(ee,Ae(.16,.72,Y)):ee:y.mat.uniforms.uIsGold.value=ie*.68}X.id_eclipse_breath.set(0,d.position.y+1.85,-31.2),X.id_river_stream.set(q(-7.5),.15,-7.5),X.id_golden_highway.set(q(-14),.18,-14)},anchors:X,setQuality:A}}function Do(a){const t=new _e,e=228,r=30,i=3.16,n=1.48,o=.62,l=new _e,p=9,m=[];for(let s=0;s<p;s++){const y=s/(p-1)*2-1,_=1+y*.25,he=new Float32Array(543),M=new We;M.setAttribute("position",new Me(he,3).setUsage(et));const k=s%2!==0,Q=new rt({color:k?13935688:9741240,transparent:!0,opacity:w(.058-Math.abs(y)*.032,.015,.058),blending:ze,depthWrite:!1});l.add(new st(M,Q)),m.push({geo:M,mat:Q,scale:_,phaseOff:y*.055,isGold:k})}l.position.z=-.75,t.add(l);const v=Ne(e,r),u=ht({tintHex:730437,opacity:.62}),c=pt({causticTint:new le(679592),causticStrength:.36,baseAlpha:.055,rimBoost:1.16,stripBoost:1.14});c.uniforms.uGoldMix.value=.28;const d=new se(v,u);d.renderOrder=1;const h=new se(v,c);h.renderOrder=6,t.add(d,h);const P=Ne(e,18),E=Ne(e,18),f=nt({palette:"gold",hdrScale:1.32,cometMode:!0,cometSharpness:1.75,cometBaseFloor:.015}),G=nt({palette:"sapphire",hdrScale:1.24,cometMode:!0,cometSharpness:2.95,cometBaseFloor:.005}),R=new se(P,f);R.renderOrder=2;const O=new se(E,G);O.renderOrder=3,t.add(R,O);const z=ao(!0,!0),L=new se(new At(.24,32,24),z);L.renderOrder=4;const B=new De(new qe({map:a,color:16639626,transparent:!0,opacity:.92,blending:ze,depthWrite:!1}));B.scale.set(2.15,2.15,1),B.renderOrder=5,t.add(L,B);const A=Tt([.48,.78,1.12,1.5],16103746,[.46,.34,.22,.12],128);A.position.set(0,0,-.18),t.add(A);const j=A.children.map(s=>s.material),Z=lt(),W=gt(),K=new le(3718648),ue=new le(16639626),re=new le(3718648),X=new le(16103746),T=128,x=new Float32Array(T),I=new Float32Array(T),J=new Float32Array(T),Y=new Float32Array(T),ee=new Float32Array(T),ie=new Float32Array(T);let g=.05,U=.95,te=0,q=0;const ce={ie_orbiter_pearl:new H(-2.2,-1,0),ie_knot_loop:new H(i,0,0),ie_crossover_heart:new H(0,0,.55),ie_ghost_echoes:new H(-2.9,1.65,-.75)},me=new H,D=(s,y,_,he,M,k,Q,ne)=>{const C=s*Math.PI*2,F=Math.sin(C),ye=Math.exp(-(F*F)/.28),xe=(s%1+1)%1*T,be=Math.floor(xe)%T,Oe=(be+1)%T,ve=xe-Math.floor(xe),oe=(x[be]*(1-ve)+x[Oe]*ve)*k,Se=(I[be]*(1-ve)+I[Oe]*ve)*k,ge=(Math.sin(C*3+Q*.72)*.34+he*.32*Math.cos(C))*_,Te=(Math.cos(C*3-Q*.62)*.32+he*.28*Math.sin(C))*_,Ce=oe*M+ge*(1-M),Le=Se*M+Te*(1-M),Ve=Math.sin(C*3+Q*.45)*.28*_;ne.set(F*i+Ce,Math.sin(C*2+y)*n+Le,Math.cos(C)*o*ye+Ve)};return{group:t,update:s=>{const{dt:y,reset:_,lock:he,goldBlend:M,reward:k}=Z(s),Q=s.waveformSmooth,ne=s.breathHistory,C=Math.min(s.breathHistoryCount||0,ne?ne.length:0);W.update(Q,s.hrScrollFrac,y,_);let F=.2,ye=.8;if(ne&&C>=16){F=1/0,ye=-1/0;for(let b=0;b<C;b++)ne[b]<F&&(F=ne[b]),ne[b]>ye&&(ye=ne[b])}if(_)g=F,U=ye;else if(y>0){const b=1-Math.exp(-y*2.2);g+=(F-g)*b,U+=(ye-U)*b}const xe=Math.max(1e-4,U-g),be=C>=16&&W.len>=16?Ae(.03,.14,xe)*Ae(.4,2,W.range):0;if(_?te=be:y>0&&(te+=(be-te)*(1-Math.exp(-y*2.5))),Q&&Q.length>=16&&ne&&C>=16){for(let b=0;b<T;b++){const S=b/(T-1),de=S*(C-1),we=Math.floor(de),Ee=Math.min(C-1,we+1),fe=ne[we]*(1-(de-we))+ne[Ee]*(de-we),Ie=w((fe-g)/xe*2-1,-1,1),He=W.sampleNorm(S),Ke=He-Ie,Xe=S*Math.PI*2,tt=.5-.5*Math.cos(Xe),ot=Ke*(.35+.65*tt);J[b]=ot*Math.cos(Xe*2)*.42,Y[b]=((He*.34-Math.sin(Xe*2)*.2)*(.35+.65*tt)+ot*.24*Math.sin(Xe))*.85}for(let b=0;b<3;b++){for(let S=0;S<T;S++){let de=0,we=0,Ee=0;for(let fe=-6;fe<=6;fe++){const Ie=(S+fe+T)%T,He=7-Math.abs(fe);de+=J[Ie]*He,we+=Y[Ie]*He,Ee+=He}ee[S]=de/Ee,ie[S]=we/Ee}J.set(ee),Y.set(ie)}if(_)x.set(J),I.set(Y);else if(y>0){const b=1-Math.exp(-y*2.8);for(let S=0;S<T;S++)x[S]+=(J[S]-x[S])*b,I[S]+=(Y[S]-I[S])*b}}const Oe=-Math.cos(s.breathPhaseRad),ve=w(W.curNorm-Oe,-1.5,1.5);_?q=ve:y>0&&(q+=(ve-q)*(1-Math.exp(-y*2.8)));const oe=Math.pow(1-he,1.45),Se=w(1-Ae(.18,.88,M)*.88,0,1),ge=Math.pow(1-he,1.3)*(.42*q+.28*Math.sin(s.nowSec*.55));for(let b=0;b<m.length;b++){const S=m[b],de=S.geo.getAttribute("position"),we=de.array,Ee=oe*(1+Math.abs(S.phaseOff)*7.5);for(let fe=0;fe<=180;fe++){const Ie=fe/180*Math.PI*2,He=(Math.sin(Ie*3+s.nowSec*.72+S.phaseOff*14)*.44+Math.cos(Ie*5-s.nowSec*.55)*.22)*Ee,Ke=(Math.cos(Ie*3-s.nowSec*.62-S.phaseOff*14)*.4+Math.sin(Ie*4+s.nowSec*.85)*.24)*Ee;we[fe*3]=Math.sin(Ie)*i*S.scale+He,we[fe*3+1]=Math.sin(Ie*2+ge+S.phaseOff)*n*S.scale+Ke,we[fe*3+2]=0}de.needsUpdate=!0,S.mat.color.copy(re).lerp(X,S.isGold?M:k*.65),S.mat.opacity=w((.045-Math.abs(S.phaseOff)*.35)*(.55+M*.65+k*.65),.012,.14)}const Te=zt(e,!0,(b,S)=>D(b,ge,oe,q,te,Se,s.nowSec,S),!1);vt(v,e,r,!0,Te,()=>.54-oe*.1,.95,1.05);const Ce=s.nowSec*.45;St(P,e,18,!0,(b,S)=>{D(b,ge,oe,q,te,Se,s.nowSec,S);const de=b*Math.PI*4+Ce;S.y+=Math.sin(de)*.11,S.z+=Math.cos(de)*.11},b=>.108+.028*Math.sin(b*Math.PI*4),.9,1.05),St(E,e,18,!0,(b,S)=>{D(b,ge,oe,q,te,Se,s.nowSec,S);const de=b*Math.PI*4+Ce+Math.PI;S.y+=Math.sin(de)*.11,S.z+=Math.cos(de)*.11},b=>.094+.024*Math.cos(b*Math.PI*4),.9,1.05);const Le=((s.breathPhaseRad/(Math.PI*2)+0)%1+1)%1;D(Le,ge,oe,q,te,Se,s.nowSec,L.position),B.position.copy(L.position);const Ve=1+s.beatPulse*.12+k*.08;L.scale.setScalar(Ve),B.scale.set((2.15+k*.45)*Ve,(2.15+k*.45)*Ve,1),B.material.color.copy(K).lerp(ue,M),f.uniforms.uHeadU.value=(Le+.22)%1,f.uniforms.uTime.value=s.nowSec,f.uniforms.uPulse.value=s.beatPulse,f.uniforms.uGoldBlend.value=M,f.uniforms.uReward.value=k,G.uniforms.uHeadU.value=(Le+.36)%1,G.uniforms.uTime.value=s.nowSec,G.uniforms.uPulse.value=s.beatPulse,G.uniforms.uReward.value=k*.55,c.uniforms.uPulse.value=s.beatPulse,c.uniforms.uGoldMix.value=.04+M*.34+k*.22,z.uniforms.uPulse.value=s.beatPulse,z.uniforms.uGoldBlend.value=M;const N=(s.nowSec*.55%1+1)%1;for(let b=0;b<j.length;b++){const S=b/Math.max(1,j.length-1),de=Math.abs(S-N),we=Math.exp(-(de*de)*20)*.35;j[b].opacity=w(k*([.44,.32,.2,.11][b]+we*.28),0,.72)}A.scale.setScalar(.9+k*.16+s.breathVal*.08),ce.ie_orbiter_pearl.copy(L.position),D(.25,ge,oe,q,te,Se,s.nowSec,me),ce.ie_knot_loop.copy(me),t.rotation.x=Math.sin(s.nowSec*.35)*.012,t.rotation.y=Math.cos(s.nowSec*.28)*.008},anchors:ce}}class _o{constructor(t=16/9){this._proj=new H,this.activeLook=0,this.lastCamLook=-1,this.lastCamAspect=-1,this.scene=new vo,this.scene.background=new le(66053),this.camera=new fo(36,Math.max(.4,t),.1,120);const e=new go(13362425,66053,.55);this.scene.add(e);const r=new Nt(15660799,1.8);r.position.set(-5.5,4.5,6),this.scene.add(r);const i=new Nt(14412542,1.2);i.position.set(5.5,2.5,5.5),this.scene.add(i);const n=Go("#fffef6","#f59e0b",512,1),o=zo(512),l=Dt("rgba(255, 245, 210, 0.85)","rgba(245, 158, 11, 0.28)",256),p=Dt("rgba(215, 242, 255, 0.82)","rgba(37, 150, 230, 0.24)",256);this.sharedTextures=[n,o,l,p];const m=No(n,l),v=Vo(),u=Oo(o,l),c=Uo(l,p),d=Do(l);this.lookGroups=[m.group,v.group,u.group,c.group,d.group],this.lookUpdaters=[m.update,v.update,u.update,c.update,d.update],this.lookAnchors=[m.anchors,v.anchors,u.anchors,c.anchors,d.anchors],this.lookQualitySetters=[void 0,void 0,void 0,c.setQuality,void 0],this.setLook1ATuningCb=m.setTuning;for(let h=0;h<this.lookGroups.length;h++)this.lookGroups[h].visible=h===0,this.scene.add(this.lookGroups[h]);this.applyCameraForLook(0,t,0,0)}setLook(t,e){this.activeLook=t;for(let r=0;r<this.lookGroups.length;r++)this.lookGroups[r].visible=r===t;this.applyCameraForLook(t,e,0,0)}applyCameraForLook(t,e,r=0,i=0,n=.5){const o=Math.max(.35,e),l=t!==this.lastCamLook||Math.abs(o-this.lastCamAspect)>1e-5;if(l&&(this.camera.aspect=o,this.lastCamLook=t,this.lastCamAspect=o),t===3)l&&(this.camera.fov=o<.85?54:44),this.camera.position.set(r*.45,1.92+n*.24+i*.25,4.6),this.camera.lookAt(0,1.02+(n-.5)*.1,-24);else{if(l&&(this.camera.fov=36),t===4){const p=Math.tan(Vt.degToRad(this.camera.fov*.5)),v=Math.max(10.2,5.35/(p*o));this.camera.position.set(r*.25,i*.25,v)}else{const p=t===1?8.1:t===2?9.2:10.6,m=o<1?p/Math.max(.56,o*1.08):p;this.camera.position.set(r*.45,i*.35,m)}this.camera.lookAt(0,0,0)}l&&this.camera.updateProjectionMatrix()}update(t,e,r,i=0,n=0){t!==this.activeLook&&this.setLook(t,r),this.applyCameraForLook(t,r,i,n,e.breathVal);const l=Math.tan(Vt.degToRad(this.camera.fov*.5))*this.camera.position.z*Math.max(.35,r);this.lookUpdaters[t](e,l)}setQuality(t){for(let e=0;e<this.lookQualitySetters.length;e++)this.lookQualitySetters[e]?.(t)}setLook1ATuning(t){this.setLook1ATuningCb?.(t)}projectAnchors(t,e){const r=this.lookAnchors[t];if(!r)return;this.camera.updateMatrixWorld();const i=this.lookGroups[t];i&&i.updateMatrixWorld();for(const n in r){this._proj.copy(r[n]),i&&this._proj.applyMatrix4(i.matrixWorld),this._proj.project(this.camera);const o=w((this._proj.x*.5+.5)*100,2,98),l=w((-this._proj.y*.5+.5)*100,4,96);e[n]?(e[n].xPct=o,e[n].yPct=l):e[n]={xPct:o,yPct:l}}}dispose(){for(const t of this.sharedTextures)t.dispose();this.scene.traverse(t=>{if(t instanceof se||t instanceof st||t instanceof eo||t instanceof to){t.geometry?.dispose();const e=t.material,r=i=>{if(i instanceof Be&&i.uniforms)for(const n in i.uniforms){const o=i.uniforms[n]?.value;o instanceof Rt&&o.dispose()}i.dispose()};Array.isArray(e)?e.forEach(r):e&&r(e)}else t instanceof De&&t.material.dispose()})}}const dt={performance:{maxDpr:1,maxPixels:105e4,useBloom:!1,bloomScale:.25,samples:0},balanced:{maxDpr:1.15,maxPixels:145e4,useBloom:!0,bloomScale:.3,samples:0},high:{maxDpr:1.35,maxPixels:2e6,useBloom:!0,bloomScale:.38,samples:0},ultra:{maxDpr:1.75,maxPixels:32e5,useBloom:!0,bloomScale:.5,samples:0}},bt=(a,t,e)=>a<t?t:a>e?e:a,Qo=mo.memo(({look:a,frameRef:t,anchorsRef:e,projectAnchorsEnabled:r=!1,quality:i="high",look1ATuning:n=oo,onFpsSample:o,onFallbackChange:l,renderStepRef:p})=>{const m=Re.useRef(null),[v,u]=Re.useState(!1),c=Re.useRef(a);c.current=a;const d=Re.useRef(e);d.current=e;const h=Re.useRef(r);h.current=r;const P=Re.useRef(i);P.current=i;const E=Re.useRef(n);E.current=n;const f=Re.useRef(null),G=Re.useRef(null),R=Re.useRef(o);R.current=o;const O=Re.useRef(l);O.current=l;const z=Re.useRef(p);return z.current=p,Re.useEffect(()=>{f.current?.(i)},[i]),Re.useEffect(()=>{G.current?.(a,n)},[a,n]),Re.useEffect(()=>{const L=m.current;if(!L)return;u(!1),O.current?.(!1);const B=Ao();let A;try{A=new Ro({antialias:!1,powerPreference:"default",alpha:!1})}catch{u(!0),O.current?.(!0);return}A.outputColorSpace=ft,A.toneMapping=Po,A.toneMappingExposure=1.08,A.setClearColor(66053,1);let j=Math.max(1,L.clientWidth),Z=Math.max(1,L.clientHeight);A.setSize(j,Z),A.domElement.style.display="block",A.domElement.style.width="100%",A.domElement.style.height="100%",L.innerHTML="",L.appendChild(A.domElement);const W=new _o(j/Z);W.setLook(c.current,j/Z),B||A.compile(W.scene,W.camera);const K=new Bo(A,{strength:c.current===0?E.current.bloomStrength:.24,radius:c.current===0?E.current.bloomRadius:.38,threshold:c.current===0?E.current.bloomThreshold:.86,exposure:1.08,enabled:!B}),ue=(D,ae)=>{W.setLook1ATuning(ae),D===0?K.setBloomParams({strength:ae.bloomStrength,radius:ae.bloomRadius,threshold:ae.bloomThreshold}):K.setBloomParams({strength:.24,radius:.38,threshold:.86})};G.current=ue,ue(c.current,E.current);const re=D=>{const ae=dt[D]??dt.high,s=j,y=Z,_=Math.sqrt(ae.maxPixels/Math.max(1,s*y)),he=B?1:Math.min(window.devicePixelRatio||1,ae.maxDpr,Math.max(1,_));A.setPixelRatio(he),A.setSize(s,y,!1),W.setQuality(D),K.setBloomParams({enabled:!B&&ae.useBloom,exposure:1.08}),K.setSize(s,y,he)};f.current=re,re(P.current);let X=0,T=0,x=0,I=0;const J=D=>{const ae=D.clientX/Math.max(1,window.innerWidth)*2-1,s=D.clientY/Math.max(1,window.innerHeight)*2-1;X=bt(ae,-1,1),T=bt(-s,-1,1)};window.addEventListener("pointermove",J,{passive:!0});const Y=new ResizeObserver(D=>{for(const ae of D){const s=Math.max(1,Math.floor(ae.contentRect.width)),y=Math.max(1,Math.floor(ae.contentRect.height));if(s===j&&y===Z)continue;j=s,Z=y;const _=dt[P.current]??dt.high,he=Math.sqrt(_.maxPixels/Math.max(1,s*y)),M=B?1:Math.min(window.devicePixelRatio||1,_.maxDpr,Math.max(1,he));A.setPixelRatio(M),A.setSize(s,y,!1),W.applyCameraForLook(c.current,s/y,x,I),K.setSize(s,y,M)}});Y.observe(L);const ee=D=>{D.preventDefault(),u(!0),O.current?.(!0)};A.domElement.addEventListener("webglcontextlost",ee);let ie=0,g=performance.now(),U=0,te=g;const q=!!z.current,ce=D=>{const ae=bt((D-g)/1e3,.001,.05);if(g=D,!q&&R.current){U++;const _=D-te;if(_>=500){const he=U*1e3/_;R.current(Math.round(he)),U=0,te=D}}const s=1-Math.exp(-ae*3);x+=(X-x)*s,I+=(T-I)*s;const y=t.current;y&&(W.update(c.current,y,j/Z,x,I),h.current&&d.current&&W.projectAnchors(c.current,d.current.current),K.render(W.scene,W.camera))};z.current&&(z.current.current=ce);const me=D=>{ie=requestAnimationFrame(me),ce(D)};return q||(ie=requestAnimationFrame(me)),()=>{f.current=null,G.current=null,z.current&&z.current.current===ce&&(z.current.current=null),ie&&cancelAnimationFrame(ie),window.removeEventListener("pointermove",J),Y.disconnect(),A.domElement.removeEventListener("webglcontextlost",ee),K.dispose(),W.dispose(),A.dispose(),A.domElement.parentNode===L&&L.removeChild(A.domElement)}},[]),v?null:po.jsx("div",{ref:m,className:"pointer-events-none absolute inset-0 z-10 w-full h-full","aria-label":"Chamber I Smoked Blown-Glass and Molten-Gold 3D Biofeedback Visualizer"})});export{Qo as AlienHorizonGlass3D,Qo as default};
