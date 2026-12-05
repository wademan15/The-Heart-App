import{R as Bt,r as xe,j as Gt}from"./vendor-react-CF_Gg6lI.js";import{z as vt,r as it,a6 as zt,a7 as Vt,C as X,K as ye,U as kt,X as ht,G as Pe,B as Ce,d as ce,L as je,A as se,c as Ze,D as Pt,V as J,u as It,x as Ft,H as Lt,w as ft,a as T,b as Ct,e as At,_ as ge,Z as Me,l as _e,S as st,k as nt,g as rt,h as Wt,P as Ht,Y as Et,a8 as Nt,Q as Tt,W as Dt,s as Ot,$ as Ut,a0 as _t,a1 as jt,a2 as qt,a3 as Xt,n as Zt,a4 as Yt}from"./vendor-three-DrNEAJRy.js";import{d as Qt}from"./ThreeStage-Vnw_r305.js";import"./useVisibilityPause-BwJX9QuI.js";import"./vendor-icons-usldl5RL.js";function qe(a){const t=a?.causticTint??new X(679592);return new ye({uniforms:{uCausticTint:{value:t},uCausticStrength:{value:a?.causticStrength??.34},uBaseAlpha:{value:a?.baseAlpha??.03},uRimBoost:{value:a?.rimBoost??1},uStripBoost:{value:a?.stripBoost??1},uGoldMix:{value:0},uPulse:{value:.4}},vertexShader:`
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

        vec3 causticCol = mix(uCausticTint, warmGold, clamp(uGoldMix, 0.0, 1.0));

        vec3 col = jetObsidian;
        col += coolSteel * (fresnelRim * 0.85 * uRimBoost + innerWallBand * 0.72 + stripBroad * 0.55);
        col += platinum * (fresnelRazor * 1.20 * uRimBoost + stripHot * 1.05 + innerWallBand * stripBroad * 0.68);
        col += causticCol * (fresnelMid * 0.36 + fresnelRim * 0.64 + innerWallBand * 0.50) * uCausticStrength * (0.86 + uPulse * 0.20);

        float alpha = clamp(
          uBaseAlpha + fresnelMid * 0.14 + fresnelRim * 0.58 * uRimBoost + innerWallBand * 0.26 + stripBroad * 0.28 + stripHot * 0.54,
          0.02,
          0.94
        );
        gl_FragColor = vec4(col, alpha);
      }
    `,transparent:!0,depthWrite:!1,side:ht})}function Xe(a){const t=new X(a?.tintHex??730437);return new ye({uniforms:{uTint:{value:t},uOpacity:{value:a?.opacity??.5}},vertexShader:`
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
        float rim = pow(1.0 - ndotv, 3.6) * aa;
        vec3 base = vec3(0.0006, 0.0012, 0.0024);
        vec3 col = base + uTint * rim * 0.48;
        gl_FragColor = vec4(col, clamp((0.10 + rim * 0.46) * uOpacity, 0.0, 0.68));
      }
    `,transparent:!0,depthWrite:!1,side:kt})}function dt(a,t=.25){return new ye({uniforms:{uAccent:{value:new X(a)},uAccentStr:{value:t}},vertexShader:`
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
    `,transparent:!0,depthWrite:!0})}function Ee(a){const t=a?.palette==="sapphire"?1:a?.palette==="dual"?2:0;return new ye({uniforms:{uPaletteMode:{value:t},uTime:{value:0},uPulse:{value:.45},uHdrScale:{value:a?.hdrScale??1},uFadeEnds:{value:a?.fadeEnds?1:0},uCometMode:{value:a?.cometMode?1:0},uCometSharpness:{value:a?.cometSharpness??2.6},uCometFloor:{value:a?.cometBaseFloor??.04},uHeadU:{value:0},uMaskStart:{value:0},uMaskEnd:{value:1},uRingBands:{value:a?.ringBands?1:0},uGoldBlend:{value:a?.palette==="sapphire"?0:1}},vertexShader:`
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
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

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

        // Smooth biofeedback color morph: cool sapphire-cyan (scattered) <-> blazing 24k molten gold (coherent lock!)
        vec3 col = uPaletteMode > 0.5 ? sapCol : mix(sapCol, goldCol, clamp(uGoldBlend, 0.0, 1.0));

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
        gl_FragColor = vec4(col * hdr, alpha);
      }
    `,transparent:!0,depthWrite:!1,side:ht})}function Be(a,t=2.65){return new ye({uniforms:{uIsGold:{value:a?1:0},uTime:{value:0},uHdr:{value:t}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1,blending:se,side:ht})}function wt(a){return new ye({uniforms:{uIsGold:{value:a?1:0},uTime:{value:0},uPulse:{value:.45},uEnergy:{value:.85}},vertexShader:`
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
    `,transparent:!0,depthWrite:!0,side:Pt})}function $t(){return new ye({uniforms:{uTime:{value:0},uEnergy:{value:.12},uFreqSeed:{value:1}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1})}function Kt(){return new ye({uniforms:{uFlowZ:{value:0},uBreath:{value:.55},uPulse:{value:.45},uCoherence:{value:.85}},vertexShader:`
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
    `,fragmentShader:`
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
    `,transparent:!0,depthWrite:!0,side:Pt})}function Jt(){return new ye({uniforms:{uFlowZ:{value:0},uCoherence:{value:.85}},vertexShader:`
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
    `})}function Ne(){const a=new Uint8Array([255,245,220,255]),t=new zt(a,1,1,Vt);return t.needsUpdate=!0,t}function eo(a="#fffef6",t="#f59e0b",e=512,o=1){if(typeof document>"u")return Ne();const i=document.createElement("canvas"),n=i.getContext("2d");if(!n)return Ne();i.width=e,i.height=e;const r=e*.5;n.clearRect(0,0,e,e),n.globalCompositeOperation="lighter";const h=n.createRadialGradient(r,r,0,r,r,r*.22);h.addColorStop(0,"rgba(255, 253, 240, 0.86)"),h.addColorStop(.24,"rgba(251, 191, 36, 0.26)"),h.addColorStop(.68,"rgba(180, 83, 9, 0.03)"),h.addColorStop(1,"rgba(0, 0, 0, 0)"),n.fillStyle=h,n.fillRect(0,0,e,e);const g=(f,w,u,S)=>{n.save(),n.translate(r,r),n.rotate(f);const M=n.createLinearGradient(-w,0,w,0);M.addColorStop(0,"rgba(251,191,36,0)"),M.addColorStop(.22,`${t}42`),M.addColorStop(.45,`${a}f8`),M.addColorStop(.5,"#ffffff"),M.addColorStop(.55,`${a}f8`),M.addColorStop(.78,`${t}42`),M.addColorStop(1,"rgba(251,191,36,0)"),n.fillStyle=M,n.globalAlpha=S,n.beginPath(),n.moveTo(-w,0),n.quadraticCurveTo(0,-u,w,0),n.quadraticCurveTo(0,u,-w,0),n.closePath(),n.fill(),n.restore()};g(0,r*.99,e*.0075,1),g(Math.PI*.5,r*.99*o,e*.0075,1),g(0,r*.54,e*.016,.42),g(Math.PI*.5,r*.54*o,e*.016,.42);const b=n.createRadialGradient(r,r,0,r,r,e*.044);b.addColorStop(0,"#ffffff"),b.addColorStop(.45,a),b.addColorStop(1,"rgba(251, 191, 36, 0)"),n.fillStyle=b,n.fillRect(0,0,e,e);const G=new vt(i);return G.colorSpace=it,G.needsUpdate=!0,G}function to(a=512){if(typeof document>"u")return Ne();const t=document.createElement("canvas"),e=t.getContext("2d");if(!e)return Ne();t.width=a,t.height=a;const o=a*.5;e.clearRect(0,0,a,a),e.globalCompositeOperation="lighter";const i=e.createRadialGradient(o,o,0,o,o,o*.48);i.addColorStop(0,"rgba(255, 252, 236, 0.92)"),i.addColorStop(.28,"rgba(254, 240, 178, 0.36)"),i.addColorStop(.65,"rgba(245, 198, 92, 0.08)"),i.addColorStop(1,"rgba(0,0,0,0)"),e.fillStyle=i,e.fillRect(0,0,a,a);const n=e.createLinearGradient(o,0,o,a);n.addColorStop(0,"rgba(254,243,199,0)"),n.addColorStop(.22,"rgba(254,240,168,0.42)"),n.addColorStop(.46,"rgba(255,253,245,0.96)"),n.addColorStop(.5,"#ffffff"),n.addColorStop(.54,"rgba(255,253,245,0.96)"),n.addColorStop(.78,"rgba(254,240,168,0.42)"),n.addColorStop(1,"rgba(254,243,199,0)"),e.fillStyle=n,e.beginPath(),e.moveTo(o,0),e.quadraticCurveTo(o+a*.022,o,o,a),e.quadraticCurveTo(o-a*.022,o,o,0),e.closePath(),e.fill();const r=new vt(t);return r.colorSpace=it,r.needsUpdate=!0,r}function gt(a,t,e=256){if(typeof document>"u")return Ne();const o=document.createElement("canvas"),i=o.getContext("2d");if(!i)return Ne();o.width=e,o.height=e;const n=e*.5,r=i.createRadialGradient(n,n,0,n,n,n);r.addColorStop(0,a),r.addColorStop(.3,t),r.addColorStop(1,"rgba(0,0,0,0)"),i.fillStyle=r,i.fillRect(0,0,e,e);const h=new vt(o);return h.colorSpace=it,h.needsUpdate=!0,h}function Rt(a,t,e,o=128,i=0){const n=new Pe,r=new X(t);for(let h=0;h<a.length;h++){const g=a[h],b=e[h]??.25,G=new Float32Array((o+1)*3),f=new Float32Array((o+1)*3);for(let S=0;S<=o;S++){const M=S/o*Math.PI*2,F=Math.cos(M)*g,y=Math.sin(M)*g;G[S*3]=F,G[S*3+1]=y,G[S*3+2]=0;let N=1;if(i>0){const p=Math.abs(y)/i;N=Math.max(0,1-Math.pow(p,1.8))}f[S*3]=r.r*N,f[S*3+1]=r.g*N,f[S*3+2]=r.b*N}const w=new Ce;w.setAttribute("position",new ce(G,3)),w.setAttribute("color",new ce(f,3));const u=new je({vertexColors:!0,transparent:!0,opacity:b,blending:se,depthWrite:!1});n.add(new Ze(w,u))}return n}function mt(a,t=!1){return new ye({uniforms:{uIsGold:{value:a?1:0},uIncandescent:{value:t?1:0},uPulse:{value:.45},uGoldBlend:{value:a?1:0}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1})}const O=(a,t,e)=>a<t?t:a>e?e:a,He=(a,t,e)=>{const o=O((e-a)/Math.max(1e-6,t-a),0,1);return o*o*(3-2*o)},Mt=new J,tt=new J,yt=new J,ve=new J,ot=new J,we=new J,Ie=new J,ut=new J,xt=new Tt;function ue(a,t){const e=t+1,o=(a+1)*e,i=new Float32Array(o*3),n=new Float32Array(o*3),r=new Float32Array(o*2),h=[];for(let b=0;b<=a;b++){const G=b/a;for(let f=0;f<e;f++){const w=(b*e+f)*2;r[w]=G,r[w+1]=f/t}if(b<a){const f=b*e,w=(b+1)*e;for(let u=0;u<t;u++)h.push(f+u,w+u,f+u+1,f+u+1,w+u,w+u+1)}}const g=new Ce;return g.setAttribute("position",new ce(i,3)),g.setAttribute("normal",new ce(n,3)),g.setAttribute("uv",new ce(r,2)),g.setIndex(h),g}function Ge(a,t,e,o,i,n,r=1,h=1){const g=a.getAttribute("position"),b=a.getAttribute("normal"),G=g.array,f=b.array,w=e+1,u=new J,S=new Array((t+1)*3),M=new Array((t+1)*3),F=new Array((t+1)*3),y=1/t;for(let p=0;p<=t;p++){const P=p/t,R=o?(P-y+1)%1:Math.max(0,P-y*.5),I=o?(P+y)%1:Math.min(1,P+y*.5);if(i(R,Mt),i(P,tt),i(I,yt),ve.subVectors(yt,Mt),ve.lengthSq()<1e-10?ve.set(1,0,0):ve.normalize(),p===0)we.set(0,0,1),Math.abs(ve.dot(we))>.92&&we.set(0,1,0),Ie.crossVectors(ve,we).normalize(),we.crossVectors(Ie,ve).normalize(),u.copy(we),ot.copy(ve);else{ut.crossVectors(ot,ve);const D=ut.length();if(D>1e-6){const j=O(ot.dot(ve),-1,1);xt.setFromAxisAngle(ut.divideScalar(D),Math.acos(j)),we.applyQuaternion(xt).normalize()}Ie.crossVectors(ve,we).normalize(),we.crossVectors(Ie,ve).normalize(),ot.copy(ve)}const z=p*3;S[z]=tt.x,S[z+1]=tt.y,S[z+2]=tt.z,M[z]=we.x,M[z+1]=we.y,M[z+2]=we.z,F[z]=Ie.x,F[z+1]=Ie.y,F[z+2]=Ie.z}let N=0;if(o){const p=t*3,P=new J(M[p],M[p+1],M[p+2]),R=new J(F[p],F[p+1],F[p+2]),I=O(P.dot(u),-1,1),z=R.dot(u);N=Math.atan2(z,I)}for(let p=0;p<=t;p++){const P=p/t,R=n(P),I=p*3,z=S[I],D=S[I+1],j=S[I+2];let ae=M[I],V=M[I+1],L=M[I+2],U=F[I],_=F[I+1],c=F[I+2];if(o&&Math.abs(N)>1e-5){const W=N*P,k=Math.cos(W),A=Math.sin(W),E=ae*k+U*A,x=V*k+_*A,s=L*k+c*A,C=-ae*A+U*k,d=-V*A+_*k,B=-L*A+c*k;ae=E,V=x,L=s,U=C,_=d,c=B}const l=p*w;for(let W=0;W<w;W++){const k=W/e*Math.PI*2,A=Math.cos(k)*h,E=Math.sin(k)*r,x=U*A+ae*E,s=_*A+V*E,C=c*A+L*E,d=(l+W)*3;G[d]=z+x*R,G[d+1]=D+s*R,G[d+2]=j+C*R;const B=1/Math.max(1e-6,Math.hypot(x,s,C));f[d]=x*B,f[d+1]=s*B,f[d+2]=C*B}}g.needsUpdate=!0,b.needsUpdate=!0,a.computeBoundingSphere()}function oo(a){const t=new Pe,e=156,o=30,i=ue(e,o),n=ue(e,16),r=Xe({tintHex:799848,opacity:.56}),h=qe({causticTint:new X(679592),causticStrength:.44,baseAlpha:.03,rimBoost:1.08,stripBoost:1.1}),g=Ee({palette:"sapphire",hdrScale:1.14,fadeEnds:!0,cometMode:!1});g.uniforms.uMaskEnd.value=.44;const b=new T(i,r);b.renderOrder=1;const G=new T(n,g);G.renderOrder=2;const f=new T(i,h);f.renderOrder=5,t.add(b,G,f);const w=ue(e,o),u=ue(e,16),S=Xe({tintHex:3807235,opacity:.54}),M=qe({causticTint:new X(10108934),causticStrength:.5,baseAlpha:.03,rimBoost:1.08,stripBoost:1.14});M.uniforms.uGoldMix.value=.72;const F=Ee({palette:"gold",hdrScale:1.24,fadeEnds:!0,cometMode:!1});F.uniforms.uMaskStart.value=.34;const y=new T(w,S);y.renderOrder=1;const N=new T(u,F);N.renderOrder=3;const p=new T(w,M);p.renderOrder=6,t.add(y,N,p);const P=new Pe,R=[],I=128,z=new Float32Array((I+1)*3);for(let m=0;m<=I;m++){const q=m/I*Math.PI*2;z[m*3]=Math.cos(q),z[m*3+1]=Math.sin(q),z[m*3+2]=0}for(let m=0;m<4;m++){const q=new Ce;q.setAttribute("position",new ce(z.slice(),3));const H=new je({color:13935688,transparent:!0,opacity:.25,blending:se,depthWrite:!1}),Z=new Ze(q,H);Z.position.z=.08,P.add(Z),R.push({line:Z,mat:H,phaseOff:m*.25})}const D=new Me({map:a,color:16777215,transparent:!0,opacity:1,blending:se,depthWrite:!1}),j=new ge(D);j.position.z=.18,j.scale.set(3.25,3.45,1),P.add(j),t.add(P);const ae=new X(799848),V=new X(3807235),L=new X(3718648),U=new X(13935688),_=new X(12248829),c=new X(16777215),l=38,W=new Float32Array(l*2*3),k=new Ce;k.setAttribute("position",new ce(W,3));const A=new je({color:10859772,transparent:!0,opacity:.65,blending:se,depthWrite:!1}),E=new Ct(k,A);E.renderOrder=4,t.add(E);let x=null,s=null;const C={future_arc:new J(4.2,0,.02),hr_scattered:new J(-3.3,0,0),now_star:new J(2.18,0,.18),past_gold:new J(-1.2,0,0)},d=new J;return{group:t,update:m=>{const q=O(Math.max(m.mayerLock,m.coherence),0,1),H=He(.28,.84,q),ne=60/O(m.breathRateBpm||5.5,4,12),he=ne*2.28,ie=-6.35,Y=2.18,pe=6.35,ee=pe-ie,Ae=1.24*(.86+.16*O(m.rmssd/70,.3,1.1)),fe=v=>{const $=(v-Y)/ee*he,te=m.breathPhaseRad+$/ne*Math.PI*2;return-Math.cos(te)*Ae},le=m.waveformSmooth,Q=le.length;(!x||x.length!==Q)&&(x=new Float64Array(Q),s=new Float64Array(Q));for(let v=0;v<Q;v++)x[v]=le[v];for(let v=0;v<3;v++){for(let $=0;$<Q;$++){let te=0,oe=0;for(let K=-4;K<=4;K++){const re=O($+K,0,Q-1),de=5-Math.abs(K);te+=x[re]*de,oe+=de}s[$]=te/oe}x.set(s)}let Re=0;for(let v=0;v<Q;v++)Re+=x[v];Re/=Math.max(1,Q);let ze=6;for(let v=0;v<Q;v++)ze=Math.max(ze,Math.abs(x[v]-Re));ze=O(ze,6,22);const lt=O(m.hrScrollFrac??0,0,.999),Ve=v=>{const $=ie+v*(Y-ie),te=O(v*(Q-2)+lt,0,Q-1),oe=Math.floor(te),K=Math.min(Q-1,oe+1),re=x[oe]*(1-(te-oe))+x[K]*(te-oe),de=O((re-Re)/ze,-1,1),We=(1-H)*Math.sin(v*Math.PI*7-m.nowSec*1.6)*.24,Ke=de*Ae*.92+We,ct=fe($),Je=v>.72?Math.pow((v-.72)/.28,1.3):0,et=O(.1+H*.85+Je*(.28+H*.55),0,1),Se=Math.sin(v*Math.PI*3+.35)*(.34-H*.24)*(1-Je);return Ke*(1-et)+(ct+Se)*et},Fe=fe(Y),Te=(v,$)=>{const te=ie+v*(Y-ie),oe=1-Math.pow(v,4.6),K=fe(te)+Math.sin(v*Math.PI*2.5)*.06*oe,re=Math.sin(v*Math.PI*3+.5)*.32*oe;$.set(te,K,re)},ke=(v,$)=>{const te=ie+v*(Y-ie),oe=1-Math.pow(v,4.2),K=Math.pow(v,5)*(.3+H*.7),re=Ve(v)*(1-K)+Fe*K,de=-Math.sin(v*Math.PI*3+.5)*.28*oe;$.set(te,re,de)},De=v=>.018+.48*Math.pow(1-v,.52)*(.78+.22*Math.cos(v*Math.PI*.55)),Ye=v=>.018+.46*Math.pow(1-v,.42)*(.76+.24*Math.sin(v*Math.PI*.85));Ge(i,e,o,!1,Te,De,.85,1.15),Ge(n,e,16,!1,Te,v=>De(v)*(.46*(1-v*.45)),.85,1),Ge(w,e,o,!1,ke,Ye,.85,1.15),Ge(u,e,16,!1,ke,v=>Ye(v)*(.44+.14*Math.sin(v*Math.PI)),.85,1),g.uniforms.uHeadU.value=.28,g.uniforms.uTime.value=m.nowSec,g.uniforms.uPulse.value=m.beatPulse,h.uniforms.uPulse.value=m.beatPulse,F.uniforms.uHeadU.value=.9,F.uniforms.uTime.value=m.nowSec,F.uniforms.uPulse.value=m.beatPulse,F.uniforms.uGoldBlend.value=H,F.uniforms.uMaskStart.value=.34*H,M.uniforms.uPulse.value=m.beatPulse,M.uniforms.uGoldMix.value=.05+H*.67,S.uniforms.uTint.value.copy(ae).lerp(V,H),P.position.set(Y,Fe,0);const Qe=1.85+H*1.4+m.beatPulse*.42;j.scale.set(Qe,Qe*1.12,1),D.opacity=.35+H*.65,D.color.copy(_).lerp(c,H);const me=.34+H*.26;for(let v=0;v<R.length;v++){const $=R[v],te=((m.nowSec*me+$.phaseOff)%1+1)%1,oe=.24+te*(.58+H*.56);$.line.scale.setScalar(oe);const K=Math.sin(te*Math.PI)*(1-te*.42);$.mat.opacity=K*(.04+H*.36+m.beatPulse*.08*H),$.mat.color.copy(L).lerp(U,H)}const Oe=k.getAttribute("position"),be=Oe.array,Le=pe-Y,$e=(m.nowSec*.55%1+1)%1;for(let v=0;v<l;v++){const $=(v+$e*.5)/l,te=Math.min(1,$+.48/l),oe=Y+$*Le,K=Y+te*Le,re=v*6;be[re]=oe,be[re+1]=fe(oe),be[re+2]=.02,be[re+3]=K,be[re+4]=fe(K),be[re+5]=.02}Oe.needsUpdate=!0;const Ue=Y+Le*.42;C.future_arc.set(Ue,fe(Ue),.02),ke(.35,d),C.hr_scattered.copy(d),C.now_star.set(Y,Fe,.18),ke(.62,d),C.past_gold.copy(d)},anchors:C}}function ao(a,t,e){const o=new Pe,i=1.94,n=.4,r=1.02,h=.3,G=Rt([2.36,2.55,2.75,2.96,3.18,3.41,3.65,3.9,4.16],13935688,[.38,.31,.25,.2,.16,.12,.09,.06,.04],160);G.position.z=-.25,o.add(G);const f=new _e(i,n,44,150),w=new _e(i,n*.44,28,150),u=Xe({tintHex:734826,opacity:.56}),S=Ee({palette:"sapphire",hdrScale:1.32,cometMode:!0,cometSharpness:3.4,cometBaseFloor:0,ringBands:!0}),M=qe({causticTint:new X(814264),causticStrength:.36,baseAlpha:.025,rimBoost:1.18,stripBoost:1.25}),F=new T(f,u);F.renderOrder=1;const y=new T(w,S);y.renderOrder=2;const N=new T(f,M);N.renderOrder=5,o.add(F,y,N);const p=new _e(r,h,40,128),P=new _e(r,h*.46,26,128),R=Xe({tintHex:4332035,opacity:.58}),I=Ee({palette:"gold",hdrScale:1.38,cometMode:!0,cometSharpness:2.5,cometBaseFloor:.03,ringBands:!0}),z=qe({causticTint:new X(10108934),causticStrength:.48,baseAlpha:.025,rimBoost:1.14,stripBoost:1.22});z.uniforms.uGoldMix.value=.86;const D=new T(p,R);D.renderOrder=1;const j=new T(P,I);j.renderOrder=2;const ae=new T(p,z);ae.renderOrder=5,o.add(D,j,ae);const V=mt(!1,!1),L=new T(new st(.28,32,24),V);L.renderOrder=7;const U=new ge(new Me({map:e,color:12248829,transparent:!0,opacity:.16,blending:se,depthWrite:!1}));U.scale.set(.82,.82,1),U.renderOrder=8,o.add(L,U);const _=mt(!0,!1),c=new T(new st(.23,32,24),_);c.renderOrder=7;const l=new ge(new Me({map:t,color:16498468,transparent:!0,opacity:.07,blending:se,depthWrite:!1}));l.scale.set(.54,.54,1),l.renderOrder=8,o.add(c,l);const W=new nt(.026,.026,1,12,1,!0),k=new rt({color:new X(2.4,1.9,.9),transparent:!0,opacity:1,blending:se,depthWrite:!1}),A=new T(W,k);A.renderOrder=9;const E=new nt(.095,.095,1,12,1,!0),x=new rt({color:new X(1.4,.58,.04),transparent:!0,opacity:.58,blending:se,depthWrite:!1}),s=new T(E,x);s.renderOrder=8;const C=new ge(new Me({map:a,color:16775388,transparent:!0,opacity:1,blending:se,depthWrite:!1}));C.scale.set(1.05,1.05,1),C.renderOrder=10,o.add(A,s,C);const d=new nt(.011,.011,i-r,8,1,!0),B=new rt({color:new X(1.9,1.25,.28),transparent:!0,opacity:0,blending:se,depthWrite:!1}),m=new T(d,B),q=new T(d,B);m.renderOrder=8,q.renderOrder=8,o.add(m,q);const H=new J(0,1,0),Z=new J,ne=new J,he=new J,ie=new J,Y=new J;return{group:o,update:ee=>{const Ae=O(Math.max(ee.mayerLock,ee.coherence),0,1),fe=He(.24,.82,Ae),le=-Math.PI*.5-ee.breathPhaseRad,Q=ee.waveformSmooth;let Re=le+Math.sin(ee.nowSec*.95)*1.45;if(Q&&Q.length>=12){const K=Math.min(Q.length,48),re=Q.length-K;let de=0;for(let Se=re;Se<Q.length;Se++)de+=Q[Se];de/=K;let We=2;for(let Se=re;Se<Q.length;Se++)We=Math.max(We,Math.abs(Q[Se]-de));const Ke=(Q[Q.length-1]-de)/We,ct=(Q[Q.length-5]-de)/We,Je=O((Ke-ct)*2.2,-1.5,1.5),et=Math.atan2(Je,-Ke);Re=-Math.PI*.5-et}const ze=Math.atan2(Math.sin(Re-le),Math.cos(Re-le)),lt=(1-Ae)*(.85*ze+.55*Math.sin(ee.nowSec*.85+.9)),Ve=le+lt,Fe=Math.cos(le)*i,Te=Math.sin(le)*i,ke=Math.cos(Ve)*r,De=Math.sin(Ve)*r;ne.set(Fe,Te,.24),Z.set(ke,De,.24),L.position.copy(ne),U.position.set(Fe,Te,.3),c.position.copy(Z),l.position.set(ke,De,.3),L.scale.setScalar(1+ee.breathVal*.08),c.scale.setScalar(1+ee.beatPulse*.1),V.uniforms.uPulse.value=ee.beatPulse,_.uniforms.uPulse.value=ee.beatPulse;const Ye=Math.atan2(Math.sin(Ve-le),Math.cos(Ve-le)),Qe=Math.pow(O(Math.cos(Ye),0,1),4),me=O(Qe*He(.22,.88,Ae),0,1);he.subVectors(ne,Z);const Oe=he.length(),be=.3*me,Le=he.clone().divideScalar(Math.max(1e-5,Oe)),$e=ne.clone().addScaledVector(Le,be),Ue=Oe+be;ie.addVectors(Z,$e).multiplyScalar(.5),A.position.copy(ie),A.quaternion.setFromUnitVectors(H,Le),A.scale.set(.75+me*.35,Ue,.75+me*.35),s.position.copy(ie),s.quaternion.copy(A.quaternion),s.scale.set(.7+me*.5,Ue,.7+me*.5),k.opacity=me*1,x.opacity=me*(.48+ee.beatPulse*.14),C.position.copy($e).setZ(.32);const v=.52+me*.58+ee.beatPulse*.22*me;C.scale.set(v,v,1),C.material.opacity=me;const $=He(.62,.94,me)*(.28+ee.beatPulse*.14);B.opacity=$;const te=(i+r)*.5;for(const[K,re]of[[m,-1],[q,1]]){const de=le+re*.22;Y.set(Math.cos(de),Math.sin(de),0),K.position.set(Y.x*te,Y.y*te,.2),K.quaternion.setFromUnitVectors(H,Y),K.visible=$>.01}const oe=K=>(K/(Math.PI*2)%1+1)%1;S.uniforms.uHeadU.value=oe(le+.16),S.uniforms.uTime.value=ee.nowSec,S.uniforms.uPulse.value=ee.beatPulse,M.uniforms.uPulse.value=ee.beatPulse,I.uniforms.uHeadU.value=oe(Ve+.22),I.uniforms.uTime.value=ee.nowSec,I.uniforms.uPulse.value=ee.beatPulse,I.uniforms.uGoldBlend.value=.2+fe*.8,z.uniforms.uPulse.value=ee.beatPulse,z.uniforms.uGoldMix.value=.22+fe*.64,G.scale.setScalar(.98+ee.breathVal*.03)}}}function bt(a,t){const e=t+1,o=(a+1)*e,i=new Float32Array(o*3),n=new Float32Array(o*3),r=new Float32Array(o*2),h=[];for(let b=0;b<=a;b++){const G=b/a;for(let f=0;f<e;f++){const w=(b*e+f)*2;r[w]=G,r[w+1]=f/t}if(b<a){const f=b*e,w=(b+1)*e;for(let u=0;u<t;u++)h.push(f+u,w+u,f+u+1,f+u+1,w+u,w+u+1)}}const g=new Ce;return g.setAttribute("position",new ce(i,3)),g.setAttribute("normal",new ce(n,3)),g.setAttribute("uv",new ce(r,2)),g.setIndex(h),g}function St(a,t,e,o,i,n,r,h,g){const b=a.getAttribute("position"),G=b.array,f=e+1;for(let w=0;w<=t;w++){const u=w/t,S=n+u*(i-n),M=Math.pow(Math.sin(u*Math.PI),.68),F=Math.pow(Math.abs(Math.sin(u*Math.PI*3)),.62),y=r*M*(.24+.76*F),N=Math.sin(u*Math.PI*3+h*.3)*.055*M*g,p=g*(u*Math.PI*2.55+h),P=Math.cos(p),R=Math.sin(p),I=w*f;for(let z=0;z<f;z++){const D=z/e*2-1,j=D*y,V=(Math.sin(D*Math.PI*2.5)*.14+(1-D*D)*.4)*y,L=j*P-V*R,U=j*R+V*P,_=(I+z)*3;G[_]=o+N+L,G[_+1]=S,G[_+2]=U}}b.needsUpdate=!0,a.computeVertexNormals(),a.computeBoundingSphere()}function no(a,t){const e=new Pe,o=12,i=7.1,n=5,r=6,h=c=>-i*.5+c/(o-1)*i,g=c=>{const l=c/(o-1)*2-1;return 2.18+l*l*.34},b=[],G=[];for(let c=0;c<15;c++){const l=c/14;b.push(.44+l*3.15),G.push(O((1-l*.88)*.42,.03,.42))}const f=Rt(b,13935688,G,160,2.08);f.position.set(0,0,-.35),e.add(f);const w=new je({color:4674921,transparent:!0,opacity:.32,depthWrite:!1});for(const c of[1,-1]){const l=[];for(let W=0;W<=48;W++){const k=W/48*2-1;l.push(new J(k*i*.51,c*(2.18+k*k*.34),-.02))}e.add(new Ze(new Ce().setFromPoints(l),w))}const u=[.04,.055,.07,.085,.095,.1,.115,.145,.185,.235,.295,.36],S=new st(.132,24,20),M=dt(1981023,.38),F=dt(16096779,1.05),y=dt(8246268,1.05),N=[];for(let c=0;c<o;c++){const l=h(c),W=g(c),k=c===n,A=c===r,E=k?F:A?y:M,x=new T(S,E);x.position.set(l,W+.04,0),x.renderOrder=6;const s=new T(S,E);if(s.position.set(l,-W-.04,0),s.renderOrder=6,e.add(x,s),!k&&!A){const C=$t();C.uniforms.uFreqSeed.value=c+1;const d=new T(new nt(.014,.014,W*2,8,48),C);d.position.set(l,0,0),d.renderOrder=3,e.add(d),N.push({mesh:d,mat:C,x:l,idx:c,targetHz:u[c]})}}const p=140,P=20,R=bt(p,P),I=wt(!0),z=new T(R,I);z.renderOrder=5;const D=bt(p,P),j=wt(!1),ae=new T(D,j);ae.renderOrder=5,e.add(z,ae);const V=new ge(new Me({map:t,color:16774084,transparent:!0,opacity:.34,blending:se,depthWrite:!1}));V.scale.set(2.55,1.45,1),V.position.set(0,0,-.14),V.renderOrder=4;const L=new ge(new Me({map:a,color:16777215,transparent:!0,opacity:.96,blending:se,depthWrite:!1}));L.scale.set(1.25,3.85,1),L.position.set(0,0,.25),L.renderOrder=8,e.add(V,L);const U=(c,l)=>{if(!c||c.length===0)return 0;let W=0,k=1/0;for(let A=0;A<c.length;A++){const E=Math.abs(c[A].f-l);E<k&&(k=E,W=c[A].p)}return W};return{group:e,update:c=>{const l=O(Math.max(c.mayerLock,c.coherence),0,1),W=c.spectrum||[];let k=1e-4,A=1e-4;const E=new Array(o);for(let Y=0;Y<o;Y++){const pe=Math.max(0,U(W,u[Y]));E[Y]=pe,k+=pe,pe>A&&(A=pe)}const x=(E[n]+E[r])/k,s=O(l*.72+O(x*1.8,0,1)*.34,.08,1),C=O(c.breathRateBpm||5.5,4,10),d=O((C-5.5)/1.5,-.25,.25),B=(.06+s*.285+c.beatPulse*.02)*(1-d*.18),m=(.06+s*.285+c.beatPulse*.02)*(1+d*.18),q=h(n),H=h(r),Z=g(n),ne=g(r),he=Math.sin(c.nowSec*.55)*(.22+(1-s)*.35);St(R,p,P,q,Z,-Z,B,he,1),St(D,p,P,H,ne,-ne,m,he,-1),I.uniforms.uTime.value=c.nowSec,I.uniforms.uPulse.value=c.beatPulse,I.uniforms.uEnergy.value=s,j.uniforms.uTime.value=c.nowSec,j.uniforms.uPulse.value=c.beatPulse,j.uniforms.uEnergy.value=s;for(let Y=0;Y<N.length;Y++){const pe=N[Y],ee=O(E[pe.idx]/Math.max(A,350),0,1),Ae=(1-s)*(.38+.32*Math.abs(Math.sin(c.nowSec*1.4+pe.idx*1.1))),fe=O(Math.max(ee*(1.05-s*.65),Ae),.04,1);pe.mat.uniforms.uTime.value=c.nowSec,pe.mat.uniforms.uEnergy.value=fe;const le=.95+fe*.95;pe.mesh.scale.set(le,1,le)}const ie=.45+s*.65+c.beatPulse*.2*s;L.scale.set(.72*ie,3.85*ie,1),L.material.opacity=.14+s*.84,V.material.opacity=.05+s*.29+c.beatPulse*.08*s,f.scale.setScalar(.95+c.breathVal*.05+s*.02)}}}function ro(a,t,e){const o=a*2,i=(t+1)*(e+1),n=o*i,r=new Float32Array(n*3),h=new Float32Array(n*2),g=new Float32Array(n),b=new Float32Array(n),G=[];let f=0;for(const u of[-1,1])for(let S=0;S<a;S++){const M=S/Math.max(1,a-1),F=f*i;for(let y=0;y<=t;y++){const N=y/t;for(let p=0;p<=e;p++){const P=p/e,R=F+y*(e+1)+p;h[R*2]=N,h[R*2+1]=P,g[R]=M,b[R]=u}if(y<t)for(let p=0;p<e;p++){const P=F+y*(e+1)+p,R=F+(y+1)*(e+1)+p,I=F+(y+1)*(e+1)+(p+1),z=F+y*(e+1)+(p+1);G.push(P,R,z,R,I,z)}}f++}const w=new Ce;return w.setAttribute("position",new ce(r,3)),w.setAttribute("uv",new ce(h,2)),w.setAttribute("aLayerIdx",new ce(g,1)),w.setAttribute("aSide",new ce(b,1)),w.setIndex(G),w.boundingSphere=new Nt(new J(0,1.5,-16),30),w}function so(a,t){const e=new Pe,o=new Wt(34,42,4,4);o.rotateX(-Math.PI*.5),o.translate(0,0,-17.5);const i=Jt(),n=new T(o,i);n.renderOrder=1,e.add(n);const r=ro(14,136,12),h=Kt(),g=new T(r,h);g.frustumCulled=!1,g.renderOrder=3,e.add(g);const b=95,G=new Float32Array(b*3);for(let V=0;V<b;V++){const L=Math.sin(V*12.9898)*43758.5453,U=Math.sin(V*78.233+1.3)*28461.123,_=L-Math.floor(L),c=U-Math.floor(U);G[V*3]=(_-.5)*44,G[V*3+1]=3.2+c*12.5,G[V*3+2]=-39.5}const f=new Ce;f.setAttribute("position",new ce(G,3));const w=new At(f,new Ht({color:9741240,size:.055,transparent:!0,opacity:.22,sizeAttenuation:!0,depthWrite:!1}));e.add(w);const u=new Pe;u.position.set(0,2.02,-31.5);const S=new ge(new Me({map:t,color:1981023,transparent:!0,opacity:.36,blending:se,depthWrite:!1}));S.scale.set(17.5,11.5,1),S.position.set(0,.25,-1.8),u.add(S);const M=new T(new Et(2.24,64),new rt({color:66312}));M.position.z=-.05,M.renderOrder=2,u.add(M);const F=new ye({uniforms:{uPulse:{value:.45},uCoherence:{value:.85}},vertexShader:`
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
    `,transparent:!0}),y=new T(new _e(2.28,.056,16,108),F);y.renderOrder=4,u.add(y);const N=new ge(new Me({map:a,color:16639626,transparent:!0,opacity:.36,blending:se,depthWrite:!1}));N.scale.set(8.2,8.2,1),N.position.z=-.15,u.add(N);const p=new ge(new Me({map:t,color:14412542,transparent:!0,opacity:.72,blending:se,depthWrite:!1}));p.scale.set(10.2,3.8,1),p.position.set(0,-1.72,.8),p.renderOrder=5,u.add(p),e.add(u);const P=152,R=[{geo:ue(P,10),mat:Be(!0,2.75),lat:-.95,ph:0,y:.06,rad:.032},{geo:ue(P,8),mat:Be(!0,2.1),lat:-.42,ph:1.2,y:.055,rad:.018},{geo:ue(P,8),mat:Be(!0,1.65),lat:-.05,ph:2.5,y:.052,rad:.012},{geo:ue(P,10),mat:Be(!1,2.85),lat:1,ph:2.1,y:.06,rad:.03},{geo:ue(P,8),mat:Be(!1,2.15),lat:.48,ph:3.4,y:.055,rad:.018},{geo:ue(P,8),mat:Be(!1,1.6),lat:.12,ph:4.7,y:.052,rad:.012},{geo:ue(P,8),mat:Be(!0,.52),lat:-.68,ph:0,y:.012,rad:.095},{geo:ue(P,8),mat:Be(!1,.48),lat:.72,ph:2.1,y:.012,rad:.095}];for(let V=0;V<R.length;V++){const L=new T(R[V].geo,R[V].mat);L.renderOrder=V<6?6:2,e.add(L)}const I=new X(3718648),z=new X(16639626),D=new X(9684477),j=new X(16708551);return{group:e,update:V=>{const L=O(Math.max(V.mayerLock,V.coherence),0,1),U=He(.24,.86,L),_=V.nowSec*.82;i.uniforms.uFlowZ.value=_,i.uniforms.uCoherence.value=L,h.uniforms.uFlowZ.value=_,h.uniforms.uBreath.value=V.breathVal,h.uniforms.uCoherence.value=L,h.uniforms.uPulse.value=V.beatPulse,F.uniforms.uPulse.value=V.beatPulse,F.uniforms.uCoherence.value=L;const c=N.material;c.opacity=.22+U*.18+V.beatPulse*.08,c.color.copy(I).lerp(z,U),p.material.color.copy(D).lerp(j,U),u.position.y=1.94+V.breathVal*.16;const l=x=>{const s=O((-x-2)/34,0,1),C=O(s/.1,0,1)*(1-O((s-.78)/.22,0,1)),d=C*C*(3-2*C);return Math.sin(x*.52+_*.85)*1.45*(.28+.72*(1-s))*(.45+.55*d)+Math.sin(x*.22+_*.32)*.55*(1-s)},W=3.2,k=-30.2,A=.22+(1-L)*.24,E=.04+(1-L)*.085;for(let x=0;x<R.length;x++){const s=R[x],C=x>=6,d=x<3||x===6,B=x===0||x===3?10:8;Ge(s.geo,P,B,!1,(m,q)=>{const H=W+m*(k-W),Z=l(H),ne=Math.sin(m*Math.PI*(6.5+(1-L)*4)-_*1.4+s.ph)*E,he=A*(1-m*.74);q.set(Z+s.lat*he+ne,s.y,H)},m=>(C?.025:.008)+(1-m)*s.rad,C?.12:.42,C?2.4:1.5),s.mat.uniforms.uTime.value=V.nowSec,d&&(s.mat.uniforms.uIsGold.value=U)}}}}function io(a,t){const e=new Pe,o=228,i=30,n=3.16,r=1.48,h=.62,g=new Pe,b=9,G=[];for(let l=0;l<b;l++){const W=l/(b-1)*2-1,k=1+W*.25,A=new Float32Array(543),E=new Ce;E.setAttribute("position",new ce(A,3));const x=l%2!==0,s=new je({color:x?13935688:9741240,transparent:!0,opacity:O(.058-Math.abs(W)*.032,.015,.058),blending:se,depthWrite:!1});g.add(new Ze(E,s)),G.push({geo:E,mat:s,scale:k,phaseOff:W*.055,isGold:x})}g.position.z=-.75,e.add(g);const f=ue(o,i),w=Xe({tintHex:730437,opacity:.56}),u=qe({causticTint:new X(679592),causticStrength:.34,baseAlpha:.035,rimBoost:1.14,stripBoost:1.15});u.uniforms.uGoldMix.value=.28;const S=new T(f,w);S.renderOrder=1;const M=new T(f,u);M.renderOrder=6,e.add(S,M);const F=ue(o,18),y=ue(o,18),N=Ee({palette:"gold",hdrScale:1.32,cometMode:!0,cometSharpness:1.75,cometBaseFloor:.015}),p=Ee({palette:"sapphire",hdrScale:1.24,cometMode:!0,cometSharpness:2.95,cometBaseFloor:.005}),P=new T(F,N);P.renderOrder=2;const R=new T(y,p);R.renderOrder=3,e.add(P,R);const I=mt(!0,!0),z=new T(new st(.24,32,24),I);z.renderOrder=4;const D=new ge(new Me({map:a,color:16639626,transparent:!0,opacity:.92,blending:se,depthWrite:!1}));D.scale.set(2.15,2.15,1),D.renderOrder=5;const j=new ge(new Me({map:t,color:16776690,transparent:!0,opacity:.34,blending:se,depthWrite:!1}));j.scale.set(1.25,1.25,1),j.renderOrder=7,e.add(z,D,j);const ae=new X(3718648),V=new X(16639626),L=new X(3718648),U=new X(13935688),_=(l,W,k,A,E)=>{const x=l*Math.PI*2,s=Math.sin(x),C=Math.exp(-(s*s)/.28),d=(Math.sin(x*3+A*.85)*.56+Math.cos(x*5-A*.62)*.28)*k,B=(Math.cos(x*3-A*.72)*.52+Math.sin(x*4+A*1.05)*.3)*k,m=Math.sin(x*3+A*.5)*.42*k;E.set(s*n+d,Math.sin(x*2+W)*r+B,Math.cos(x)*h*C+m)};return{group:e,update:l=>{const W=O(Math.max(l.mayerLock,l.coherence),0,1),k=He(.28,.84,W),A=Math.pow(1-W,1.45),E=Math.pow(1-W,1.35)*.68*Math.sin(l.nowSec*.55);for(let d=0;d<G.length;d++){const B=G[d],m=B.geo.getAttribute("position"),q=m.array,H=A*(1+Math.abs(B.phaseOff)*7.5);for(let Z=0;Z<=180;Z++){const ne=Z/180*Math.PI*2,he=(Math.sin(ne*3+l.nowSec*.85+B.phaseOff*14)*.62+Math.cos(ne*5-l.nowSec*.62)*.32)*H,ie=(Math.cos(ne*3-l.nowSec*.72-B.phaseOff*14)*.56+Math.sin(ne*4+l.nowSec*1.05)*.34)*H;q[Z*3]=Math.sin(ne)*n*B.scale+he,q[Z*3+1]=Math.sin(ne*2+E+B.phaseOff)*r*B.scale+ie,q[Z*3+2]=0}m.needsUpdate=!0,B.isGold&&B.mat.color.copy(L).lerp(U,k)}Ge(f,o,i,!0,(d,B)=>_(d,E,A,l.nowSec,B),()=>.52-A*.12,.95,1.05);const x=l.nowSec*.45;Ge(F,o,18,!0,(d,B)=>{_(d,E,A,l.nowSec,B);const m=d*Math.PI*4+x;B.y+=Math.sin(m)*.12,B.z+=Math.cos(m)*.12},d=>.132+.036*Math.sin(d*Math.PI*4),.9,1.05),Ge(y,o,18,!0,(d,B)=>{_(d,E,A,l.nowSec,B);const m=d*Math.PI*4+x+Math.PI;B.y+=Math.sin(m)*.12,B.z+=Math.cos(m)*.12},d=>.115+.032*Math.cos(d*Math.PI*4),.9,1.05);const s=((l.breathPhaseRad/(Math.PI*2)+0)%1+1)%1;_(s,E,A,l.nowSec,z.position),D.position.copy(z.position),j.position.copy(z.position);const C=1+l.beatPulse*.1;z.scale.setScalar(C),D.scale.set(2.15*C,2.15*C,1),D.material.color.copy(ae).lerp(V,k),N.uniforms.uHeadU.value=(s+.22)%1,N.uniforms.uTime.value=l.nowSec,N.uniforms.uPulse.value=l.beatPulse,N.uniforms.uGoldBlend.value=k,p.uniforms.uHeadU.value=(s+.36)%1,p.uniforms.uTime.value=l.nowSec,p.uniforms.uPulse.value=l.beatPulse,u.uniforms.uPulse.value=l.beatPulse,u.uniforms.uGoldMix.value=.04+k*.26,I.uniforms.uPulse.value=l.beatPulse,I.uniforms.uGoldBlend.value=k,e.rotation.x=Math.sin(l.nowSec*.35)*.012,e.rotation.y=Math.cos(l.nowSec*.28)*.008}}}class lo{constructor(t=16/9){this._proj=new J,this.activeLook=0,this.scene=new It,this.scene.background=new X(66053),this.camera=new Ft(36,Math.max(.4,t),.1,120);const e=new Lt(13362425,66053,.55);this.scene.add(e);const o=new ft(15660799,1.8);o.position.set(-5.5,4.5,6),this.scene.add(o);const i=new ft(14412542,1.2);i.position.set(5.5,2.5,5.5),this.scene.add(i);const n=eo("#fffef6","#f59e0b",512,1),r=to(512),h=gt("rgba(255, 245, 210, 0.85)","rgba(245, 158, 11, 0.28)",256),g=gt("rgba(215, 242, 255, 0.82)","rgba(37, 150, 230, 0.24)",256);this.sharedTextures=[n,r,h,g];const b=oo(n),G=ao(n,h,g),f=no(r,h),w=so(h,g),u=io(h,n);this.lookGroups=[b.group,G.group,f.group,w.group,u.group],this.lookUpdaters=[b.update,G.update,f.update,w.update,u.update],this.lookAnchors=[b.anchors,void 0,void 0,void 0,void 0];for(let S=0;S<this.lookGroups.length;S++)this.lookGroups[S].visible=S===0,this.scene.add(this.lookGroups[S]);this.applyCameraForLook(0,t,0,0)}setLook(t,e){this.activeLook=t;for(let o=0;o<this.lookGroups.length;o++)this.lookGroups[o].visible=o===t;this.applyCameraForLook(t,e,0,0)}applyCameraForLook(t,e,o=0,i=0,n=.5){const r=Math.max(.45,e);if(this.camera.aspect=r,t===3)this.camera.fov=r<.85?54:44,this.camera.position.set(o*.45,1.92+n*.24+i*.25,4.6),this.camera.lookAt(0,1.02+(n-.5)*.1,-24);else{this.camera.fov=36;const h=t===1?8.1:t===2?9.2:t===4?8.3:10.6,g=r<1?h/Math.max(.56,r*1.08):h;this.camera.position.set(o*.45,i*.35,g),this.camera.lookAt(0,0,0)}this.camera.updateProjectionMatrix()}update(t,e,o,i=0,n=0){t!==this.activeLook&&this.setLook(t,o),this.applyCameraForLook(t,o,i,n,e.breathVal),this.lookUpdaters[t](e)}setQuality(t){}projectAnchors(t,e){const o=this.lookAnchors[t];if(o){this.camera.updateMatrixWorld();for(const i in o){this._proj.copy(o[i]).project(this.camera);const n=O((this._proj.x*.5+.5)*100,2,98),r=O((-this._proj.y*.5+.5)*100,4,96);e[i]?(e[i].xPct=n,e[i].yPct=r):e[i]={xPct:n,yPct:r}}}}dispose(){for(const t of this.sharedTextures)t.dispose();this.scene.traverse(t=>{if(t instanceof T||t instanceof Ze||t instanceof Ct||t instanceof At){t.geometry?.dispose();const e=t.material;Array.isArray(e)?e.forEach(o=>o.dispose()):e?.dispose()}else t instanceof ge&&t.material.dispose()})}}const at={performance:{maxDpr:1,maxPixels:11e5,useBloom:!1,bloomScale:.5,samples:0},balanced:{maxDpr:1.25,maxPixels:18e5,useBloom:!0,bloomScale:.5,samples:0},high:{maxDpr:1.5,maxPixels:28e5,useBloom:!0,bloomScale:.5,samples:0},ultra:{maxDpr:2,maxPixels:6e6,useBloom:!0,bloomScale:1,samples:2}},pt=(a,t,e)=>a<t?t:a>e?e:a,ho=Bt.memo(({look:a,frameRef:t,anchorsRef:e,quality:o="high",onFpsSample:i,onFallbackChange:n})=>{const r=xe.useRef(null),[h,g]=xe.useState(!1),b=xe.useRef(a);b.current=a;const G=xe.useRef(e);G.current=e;const f=xe.useRef(o);f.current=o;const w=xe.useRef(null),u=xe.useRef(i);u.current=i;const S=xe.useRef(n);return S.current=n,xe.useEffect(()=>{w.current?.(o)},[o]),xe.useEffect(()=>{const M=r.current;if(!M)return;g(!1),S.current?.(!1);const F=Qt();let y;try{y=new Dt({antialias:!F,powerPreference:"high-performance",alpha:!1})}catch{g(!0),S.current?.(!0);return}y.outputColorSpace=it,y.toneMapping=Ot,y.toneMappingExposure=1.08,y.setClearColor(66053,1);const N=Math.max(1,M.clientWidth),p=Math.max(1,M.clientHeight);y.setSize(N,p),y.domElement.style.display="block",y.domElement.style.width="100%",y.domElement.style.height="100%",M.innerHTML="",M.appendChild(y.domElement);const P=new lo(N/p);P.setLook(b.current,N/p);let R=null,I=null,z=null,D=.5;const j=s=>{const C=at[s]??at.high;D=C.bloomScale;const d=Math.max(1,M.clientWidth),B=Math.max(1,M.clientHeight),m=Math.sqrt(C.maxPixels/Math.max(1,d*B)),q=F?1:Math.min(window.devicePixelRatio||1,C.maxDpr,Math.max(1,m));if(y.setPixelRatio(q),y.setSize(d,B,!1),P.setQuality(s),z?.dispose(),R?.dispose(),z=null,R=null,I=null,!F&&C.useBloom){z=new Ut(Math.max(1,Math.floor(d*q)),Math.max(1,Math.floor(B*q)),{type:_t,samples:C.samples}),R=new jt(y,z),R.setPixelRatio(q),R.setSize(d,B),R.addPass(new qt(P.scene,P.camera));const H=Math.max(1,Math.floor(d*C.bloomScale)),Z=Math.max(1,Math.floor(B*C.bloomScale));I=new Xt(new Zt(H,Z),.24,.38,.86),R.addPass(I),I.setSize(H,Z),R.addPass(new Yt)}};w.current=j,j(f.current);let ae=0,V=0,L=0,U=0;const _=s=>{const C=s.clientX/Math.max(1,window.innerWidth)*2-1,d=s.clientY/Math.max(1,window.innerHeight)*2-1;ae=pt(C,-1,1),V=pt(-d,-1,1)};window.addEventListener("pointermove",_,{passive:!0});const c=new ResizeObserver(s=>{for(const C of s){const d=Math.max(1,Math.floor(C.contentRect.width)),B=Math.max(1,Math.floor(C.contentRect.height)),m=at[f.current]??at.high,q=Math.sqrt(m.maxPixels/Math.max(1,d*B)),H=F?1:Math.min(window.devicePixelRatio||1,m.maxDpr,Math.max(1,q));y.setPixelRatio(H),y.setSize(d,B,!1),P.applyCameraForLook(b.current,d/B,L,U),R&&I&&(R.setPixelRatio(H),R.setSize(d,B),I.setSize(Math.max(1,Math.floor(d*D)),Math.max(1,Math.floor(B*D))))}});c.observe(M);const l=s=>{s.preventDefault(),g(!0),S.current?.(!0)};y.domElement.addEventListener("webglcontextlost",l);let W=0,k=performance.now(),A=0,E=k;const x=s=>{W=requestAnimationFrame(x);const C=pt((s-k)/1e3,.001,.05);k=s,A++;const d=s-E;if(d>=500){const Z=A*1e3/d;u.current?.(Math.round(Z)),A=0,E=s}const B=1-Math.exp(-C*3);L+=(ae-L)*B,U+=(V-U)*B;const m=t.current;if(!m)return;const q=Math.max(1,M.clientWidth),H=Math.max(1,M.clientHeight);P.update(b.current,m,q/H,L,U),G.current&&P.projectAnchors(b.current,G.current.current),R?R.render():y.render(P.scene,P.camera)};return W=requestAnimationFrame(x),()=>{w.current=null,cancelAnimationFrame(W),window.removeEventListener("pointermove",_),c.disconnect(),y.domElement.removeEventListener("webglcontextlost",l),z?.dispose(),R?.dispose(),P.dispose(),y.dispose(),y.domElement.parentNode===M&&M.removeChild(y.domElement)}},[]),h?null:Gt.jsx("div",{ref:r,className:"pointer-events-none absolute inset-0 z-10 w-full h-full","aria-label":"Chamber I Smoked Blown-Glass and Molten-Gold 3D Biofeedback Visualizer"})});export{ho as AlienHorizonGlass3D,ho as default};
