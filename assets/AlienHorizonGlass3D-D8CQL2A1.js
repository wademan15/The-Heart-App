import{R as Ao,r as ke,j as Ro}from"./vendor-react-CF_Gg6lI.js";import{z as Ut,r as Gt,a9 as Dt,a7 as po,C as ce,K as Ge,U as Po,Z as _t,G as $e,B as Je,d as Be,L as xt,A as Le,c as yt,D as ho,V as E,u as Bo,x as To,H as ko,w as Qt,i as $t,a as ie,b as vo,e as fo,a0 as Qe,aa as Io,a6 as Jt,a5 as eo,S as Wt,$ as at,X as vt,l as wt,ab as Go,h as Bt,k as zo,P as Fo,_ as Lo,g as Eo,Y as jt,Q as No,W as Vo,s as Oo}from"./vendor-three-BTMRIgVw.js";import{d as Ho}from"./ThreeStage-CILOFWAP.js";import{F as Uo}from"./fastHdrBloom-BlSGl6Gt.js";import{D as go,c as Do,s as to}from"./index-D8LtSj2N.js";import"./useVisibilityPause-BwJX9QuI.js";import"./vendor-icons-BWmwD9BY.js";function Tt(t){const o=t?.causticTint??new ce(679592);return new Ge({uniforms:{uCausticTint:{value:o},uCausticStrength:{value:t?.causticStrength??.34},uBaseAlpha:{value:t?.baseAlpha??.03},uRimBoost:{value:t?.rimBoost??1},uStripBoost:{value:t?.stripBoost??1},uGoldMix:{value:0},uPulse:{value:.4}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1,side:_t})}function kt(t){const o=new ce(t?.tintHex??730437);return new Ge({uniforms:{uTint:{value:o},uOpacity:{value:t?.opacity??.5}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1,side:Po})}function Et(t,o=.25){return new Ge({uniforms:{uAccent:{value:new ce(t)},uAccentStr:{value:o}},vertexShader:`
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
    `,transparent:!0,depthWrite:!0})}function Mt(t){const o=t?.palette==="sapphire"?1:t?.palette==="dual"?2:0;return new Ge({uniforms:{uPaletteMode:{value:o},uTime:{value:0},uPulse:{value:.45},uHdrScale:{value:t?.hdrScale??1},uFadeEnds:{value:t?.fadeEnds?1:0},uCometMode:{value:t?.cometMode?1:0},uCometSharpness:{value:t?.cometSharpness??2.6},uCometFloor:{value:t?.cometBaseFloor??.04},uHeadU:{value:0},uMaskStart:{value:0},uMaskEnd:{value:1},uRingBands:{value:t?.ringBands?1:0},uGoldBlend:{value:t?.palette==="sapphire"?0:1},uReward:{value:0},uUseHistoryTex:{value:0},uHistoryTex:{value:it()}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1,side:_t})}function ot(t,o=2.65){return new Ge({uniforms:{uIsGold:{value:t?1:0},uTime:{value:0},uHdr:{value:o}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1,blending:Le,side:_t})}function oo(t){return new Ge({uniforms:{uIsGold:{value:t?1:0},uTime:{value:0},uPulse:{value:.45},uEnergy:{value:.85}},vertexShader:`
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
    `,transparent:!0,depthWrite:!0,side:ho})}function _o(){return new Ge({uniforms:{uTime:{value:0},uEnergy:{value:.12},uFreqSeed:{value:1}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1})}function Wo(){return new Ge({uniforms:{uFlowZ:{value:0},uBreath:{value:.55},uPulse:{value:.45},uCoherence:{value:.85},uReward:{value:0}},vertexShader:`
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
    `,transparent:!0,depthWrite:!0,side:ho})}function jo(){return new Ge({uniforms:{uFlowZ:{value:0},uCoherence:{value:.85}},vertexShader:`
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
    `})}function it(){const t=new Uint8Array([255,245,220,255]),o=new Dt(t,1,1,po);return o.needsUpdate=!0,o}function Xo(t="#fffef6",o="#f59e0b",e=512,r=1){if(typeof document>"u")return it();const s=document.createElement("canvas"),n=s.getContext("2d");if(!n)return it();s.width=e,s.height=e;const a=e*.5;n.clearRect(0,0,e,e),n.globalCompositeOperation="lighter";const l=n.createRadialGradient(a,a,0,a,a,a*.22);l.addColorStop(0,"rgba(255, 253, 240, 0.86)"),l.addColorStop(.24,"rgba(251, 191, 36, 0.26)"),l.addColorStop(.68,"rgba(180, 83, 9, 0.03)"),l.addColorStop(1,"rgba(0, 0, 0, 0)"),n.fillStyle=l,n.fillRect(0,0,e,e);const i=(c,u,d,p)=>{n.save(),n.translate(a,a),n.rotate(c);const P=n.createLinearGradient(-u,0,u,0);P.addColorStop(0,"rgba(251,191,36,0)"),P.addColorStop(.22,`${o}42`),P.addColorStop(.45,`${t}f8`),P.addColorStop(.5,"#ffffff"),P.addColorStop(.55,`${t}f8`),P.addColorStop(.78,`${o}42`),P.addColorStop(1,"rgba(251,191,36,0)"),n.fillStyle=P,n.globalAlpha=p,n.beginPath(),n.moveTo(-u,0),n.quadraticCurveTo(0,-d,u,0),n.quadraticCurveTo(0,d,-u,0),n.closePath(),n.fill(),n.restore()};i(0,a*.99,e*.0075,1),i(Math.PI*.5,a*.99*r,e*.0075,1),i(0,a*.54,e*.016,.42),i(Math.PI*.5,a*.54*r,e*.016,.42);const m=n.createRadialGradient(a,a,0,a,a,e*.044);m.addColorStop(0,"#ffffff"),m.addColorStop(.45,t),m.addColorStop(1,"rgba(251, 191, 36, 0)"),n.fillStyle=m,n.fillRect(0,0,e,e);const w=new Ut(s);return w.colorSpace=Gt,w.needsUpdate=!0,w}function qo(t=512){if(typeof document>"u")return it();const o=document.createElement("canvas"),e=o.getContext("2d");if(!e)return it();o.width=t,o.height=t;const r=t*.5;e.clearRect(0,0,t,t),e.globalCompositeOperation="lighter";const s=e.createRadialGradient(r,r,0,r,r,r*.48);s.addColorStop(0,"rgba(255, 252, 236, 0.92)"),s.addColorStop(.28,"rgba(254, 240, 178, 0.36)"),s.addColorStop(.65,"rgba(245, 198, 92, 0.08)"),s.addColorStop(1,"rgba(0,0,0,0)"),e.fillStyle=s,e.fillRect(0,0,t,t);const n=e.createLinearGradient(r,0,r,t);n.addColorStop(0,"rgba(254,243,199,0)"),n.addColorStop(.22,"rgba(254,240,168,0.42)"),n.addColorStop(.46,"rgba(255,253,245,0.96)"),n.addColorStop(.5,"#ffffff"),n.addColorStop(.54,"rgba(255,253,245,0.96)"),n.addColorStop(.78,"rgba(254,240,168,0.42)"),n.addColorStop(1,"rgba(254,243,199,0)"),e.fillStyle=n,e.beginPath(),e.moveTo(r,0),e.quadraticCurveTo(r+t*.022,r,r,t),e.quadraticCurveTo(r-t*.022,r,r,0),e.closePath(),e.fill();const a=new Ut(o);return a.colorSpace=Gt,a.needsUpdate=!0,a}function ao(t,o,e=256){if(typeof document>"u")return it();const r=document.createElement("canvas"),s=r.getContext("2d");if(!s)return it();r.width=e,r.height=e;const n=e*.5,a=s.createRadialGradient(n,n,0,n,n,n);a.addColorStop(0,t),a.addColorStop(.3,o),a.addColorStop(1,"rgba(0,0,0,0)"),s.fillStyle=a,s.fillRect(0,0,e,e);const l=new Ut(r);return l.colorSpace=Gt,l.needsUpdate=!0,l}function Xt(t,o,e,r=128,s=0){const n=new $e,a=new ce(o);for(let l=0;l<t.length;l++){const i=t[l],m=e[l]??.25,w=new Float32Array((r+1)*3),c=new Float32Array((r+1)*3);for(let p=0;p<=r;p++){const P=p/r*Math.PI*2,N=Math.cos(P)*i,A=Math.sin(P)*i;w[p*3]=N,w[p*3+1]=A,w[p*3+2]=0;let V=1;if(s>0){const b=Math.abs(A)/s;V=Math.max(0,1-Math.pow(b,1.8))}c[p*3]=V,c[p*3+1]=V,c[p*3+2]=V}const u=new Je;u.setAttribute("position",new Be(w,3)),u.setAttribute("color",new Be(c,3));const d=new xt({color:a,vertexColors:!0,transparent:!0,opacity:m,blending:Le,depthWrite:!1});n.add(new yt(u,d))}return n}function wo(t,o=!1){return new Ge({uniforms:{uIsGold:{value:1},uIncandescent:{value:o?1:0},uPulse:{value:.45},uGoldBlend:{value:1}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1})}function ro(t){return new Ge({uniforms:{uIsInner:{value:t?1:0},uAngle:{value:Math.PI*.5},uGoldBlend:{value:0},uLock:{value:0},uPulse:{value:.35}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1})}function Zo(t=3.2){return new Ge({uniforms:{uHalfSize:{value:t},uBreathAng:{value:Math.PI*.5},uHrAng:{value:Math.PI*.25},uPhaseErr:{value:-.75},uGoldBlend:{value:0},uLock:{value:0},uReward:{value:0},uPulse:{value:.35}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1})}const g=(t,o,e)=>t<o?o:t>e?e:t,Oe=(t,o,e)=>{const r=g((e-t)/Math.max(1e-6,o-t),0,1);return r*r*(3-2*r)};function Yo(){let t=null,o=-1;return e=>{if(e===t&&e.nowSec===o)return{dt:0,reset:!1};const r=e.nowSec-o,s=t===null||r<=0||r>.25;return t=e,o=e.nowSec,{dt:s?0:r,reset:s}}}function bt(){const t=Yo();let o=0,e=0,r=0;return s=>{const{dt:n,reset:a}=t(s),l=g(Math.max(s.mayerLock,s.coherence),0,1),i=Oe(.24,.84,l),m=Oe(.68,.9,l),w=g(.76+Math.min(.24,(s.streakCount||0)*.04),.76,1),c=m*w;if(a)o=l,e=i,r=c;else if(n>0){o+=(l-o)*(1-Math.exp(-n*3.2)),e+=(i-e)*(1-Math.exp(-n*2.8));const u=c>r?2.2:1.8;r+=(c-r)*(1-Math.exp(-n*u))}return{dt:n,reset:a,lock:o,goldBlend:e,accomplished:Oe(.68,.9,o),reward:r}}}function zt(){let t=null,o=null,e=0,r=0,s=65,n=6,a=0,l=0;const i=w=>{if(!t||e<2)return 0;const c=g(w,0,1);if(e===2){const p=t[0]*(1-c)+t[1]*c;return to(p,s,n)}const u=(1-c)*(e-2);let d;if(u<=r&&r>1e-5){const p=u/r;d=t[e-1]*(1-p)+t[e-2]*p}else{const p=g(e-2-(u-r),0,e-2),P=Math.floor(p),N=Math.min(e-1,P+1),A=p-P;d=t[P]*(1-A)+t[N]*A}return to(d,s,n)};return{update:(w,c,u,d)=>{if(!w||w.length<4){e=0,a=0,l=0;return}const p=w.length;e=p,r=g(c??0,0,.999),(!t||t.length!==p)&&(t=new Float64Array(p),o=new Float64Array(p));for(let S=0;S<p;S++)t[S]=w[S];for(let S=0;S<2;S++){for(let M=0;M<p;M++){const y=Math.min(3,M,p-1-M);if(y<=0){o[M]=t[M];continue}let I=0,T=0;for(let O=-y;O<=y;O++){const _=y+1-Math.abs(O);I+=t[M+O]*_,T+=_}o[M]=I/T}t.set(o)}const P=Math.max(0,p-Math.max(16,Math.round(p*.42)));let N=t[P],A=t[P];for(let S=P+1;S<p;S++){const M=t[S];M<N&&(N=M),M>A&&(A=M)}const V=.5*(N+A),b=g(.5*(A-N),4.5,22);if(d)s=V,n=b;else if(u>0){const S=1-Math.exp(-u*2.4),M=b>n?1-Math.exp(-u*12):1-Math.exp(-u*2.2);s+=(V-s)*S,n+=(b-n)*M}a=i(1),l=g((i(1)-i(.95))*2.6,-1.5,1.5)},sampleNorm:i,get len(){return e},get range(){return n},get mean(){return s},get curNorm(){return a},get slope(){return l}}}new E;const At=new E;new E;const Fe=new E,Rt=new E,Ie=new E,lt=new E,Nt=new E,no=new No,Vt=new E,so=new E,lo=new E;let io=0,qt=new Float32Array(0),Zt=new Float32Array(0),Yt=new Float32Array(0);const co=new Map;function Ko(t){let o=co.get(t);if(o)return o;const e=t+1,r=new Float32Array(e),s=new Float32Array(e);for(let n=0;n<e;n++){const a=n/t*Math.PI*2;r[n]=Math.cos(a),s[n]=Math.sin(a)}return o={cos:r,sin:s},co.set(t,o),o}function Qo(t){io>=t||(io=t,qt=new Float32Array(t),Zt=new Float32Array(t),Yt=new Float32Array(t))}function Ve(t,o){const e=o+1,r=(t+1)*e,s=new Float32Array(r*3),n=new Float32Array(r*3),a=new Float32Array(r*2),l=[];for(let m=0;m<=t;m++){const w=m/t;for(let c=0;c<e;c++){const u=(m*e+c)*2;a[u]=w,a[u+1]=c/o}if(m<t){const c=m*e,u=(m+1)*e;for(let d=0;d<o;d++)l.push(c+d,u+d,c+d+1,c+d+1,u+d,u+d+1)}}const i=new Je;return i.setAttribute("position",new Be(s,3).setUsage(vt)),i.setAttribute("normal",new Be(n,3).setUsage(vt)),i.setAttribute("uv",new Be(a,2)),i.setIndex(l),i.boundingSphere=new jt(new E(0,0,0),40),i}function Kt(t,o,e,r=!1){Qo((t+1)*3);const s=qt,n=Zt,a=Yt;for(let i=0;i<=t;i++){e(i/t,At);const m=i*3;s[m]=At.x,s[m+1]=At.y,s[m+2]=At.z}for(let i=0;i<=t;i++){const m=i===0?o?t-1:0:i-1,w=i===t?o?1:t:i+1,c=m*3,u=w*3;if(Fe.set(s[u]-s[c],s[u+1]-s[c+1],s[u+2]-s[c+2]),Fe.lengthSq()<1e-10?Fe.set(1,0,0):Fe.normalize(),i===0)r?(Ie.set(0,1,0),Math.abs(Fe.dot(Ie))>.92&&Ie.set(0,0,1)):(Ie.set(0,0,1),Math.abs(Fe.dot(Ie))>.92&&Ie.set(0,1,0)),lt.crossVectors(Fe,Ie).normalize(),Ie.crossVectors(lt,Fe).normalize(),Vt.copy(Ie),Rt.copy(Fe);else{Nt.crossVectors(Rt,Fe);const p=Nt.length();if(p>1e-6){const P=g(Rt.dot(Fe),-1,1);no.setFromAxisAngle(Nt.divideScalar(p),Math.acos(P)),Ie.applyQuaternion(no).normalize()}lt.crossVectors(Fe,Ie).normalize(),Ie.crossVectors(lt,Fe).normalize(),Rt.copy(Fe)}const d=i*3;n[d]=Ie.x,n[d+1]=Ie.y,n[d+2]=Ie.z,a[d]=lt.x,a[d+1]=lt.y,a[d+2]=lt.z}let l=0;if(o){const i=t*3;so.set(n[i],n[i+1],n[i+2]),lo.set(a[i],a[i+1],a[i+2]);const m=g(so.dot(Vt),-1,1),w=lo.dot(Vt);l=Math.atan2(w,m)}return l}function It(t,o,e,r,s,n,a=1,l=1){const i=t.getAttribute("position"),m=t.getAttribute("normal"),w=i.array,c=m.array,u=e+1,d=qt,p=Zt,P=Yt,N=Ko(e),A=N.cos,V=N.sin;for(let b=0;b<=o;b++){const S=b/o,M=n(S),y=b*3,I=d[y],T=d[y+1],O=d[y+2];let _=p[y],W=p[y+1],X=p[y+2],ne=P[y],de=P[y+1],ee=P[y+2];if(r&&Math.abs(s)>1e-5){const f=s*S,k=Math.cos(f),q=Math.sin(f),Q=_*k+ne*q,te=W*k+de*q,re=X*k+ee*q,v=-_*q+ne*k,z=-W*q+de*k,pe=-X*q+ee*k;_=Q,W=te,X=re,ne=v,de=z,ee=pe}const ae=b*u;for(let f=0;f<u;f++){const k=A[f]*l,q=V[f]*a,Q=ne*k+_*q,te=de*k+W*q,re=ee*k+X*q,v=(ae+f)*3;w[v]=I+Q*M,w[v+1]=T+te*M,w[v+2]=O+re*M;const z=1/Math.max(1e-6,Math.hypot(Q,te,re));c[v]=Q*z,c[v+1]=te*z,c[v+2]=re*z}}i.needsUpdate=!0,m.needsUpdate=!0}function Ht(t,o,e,r,s,n,a=1,l=1,i=!1){const m=Kt(o,r,s,i);It(t,o,e,r,m,n,a,l)}function $o(t,o){const e=new $e,r=148,s=30,n=bt();let a={...go};const l=160,i=new Float32Array(l),m=new Uint8Array(l*4),w=new Dt(m,l,1,po,Io);w.minFilter=Jt,w.magFilter=Jt,w.wrapS=eo,w.wrapT=eo;let c=0;const u=new Float32Array(r+1),d=new Float32Array(r+1);let p=!1;const P=Ve(r,s),N=Ve(r,16),A=kt({tintHex:799848,opacity:a.glassBackOpacity}),V=Tt({causticTint:new ce(10108934),causticStrength:a.glassCausticStrength,baseAlpha:a.glassBaseAlpha,rimBoost:a.glassRimIntensity,stripBoost:a.glassStripIntensity});V.uniforms.uGoldMix.value=.5;const b=Mt({palette:"gold",hdrScale:a.coreHdrScale,fadeEnds:!1,cometMode:!1});b.uniforms.uMaskStart.value=0,b.uniforms.uMaskEnd.value=1,b.uniforms.uUseHistoryTex.value=1,b.uniforms.uHistoryTex.value=w;const S=new ie(P,A);S.renderOrder=1;const M=new ie(N,b);M.renderOrder=3;const y=new ie(P,V);y.renderOrder=6,e.add(S,M,y);const I=wo(!0,!0),T=new ie(new Wt(1,22,16),I);T.scale.setScalar(a.orbRadius),T.renderOrder=7,e.add(T);const O=new $e,_=[],W=128,X=new Float32Array((W+1)*3);for(let G=0;G<=W;G++){const we=G/W*Math.PI*2;X[G*3]=Math.cos(we),X[G*3+1]=Math.sin(we),X[G*3+2]=0}const ne=5;for(let G=0;G<ne;G++){const we=new Je;we.setAttribute("position",new Be(X.slice(),3));const H=new xt({color:13935688,transparent:!0,opacity:.25,blending:Le,depthWrite:!1}),Y=new yt(we,H);Y.position.z=.08,O.add(Y),_.push({line:Y,mat:H,phaseOff:G/ne})}const de=new at({map:o,color:16639626,transparent:!0,opacity:0,blending:Le,depthWrite:!1}),ee=new Qe(de);ee.position.z=.12,ee.scale.set(2.8,2.8,1),O.add(ee);const ae=new at({map:t,color:16777215,transparent:!0,opacity:1,blending:Le,depthWrite:!1}),f=new Qe(ae);f.position.z=.18,f.scale.set(3.25,3.45,1),O.add(f),e.add(O);const k=new ce(799848),q=new ce(3807235),Q=new ce(3718648),te=new ce(13935688),re=new ce(12248829),v=new ce(16777215),z=38,pe=new Float32Array(z*2*3),$=new Je;$.setAttribute("position",new Be(pe,3).setUsage(vt));const he=new xt({color:10859772,transparent:!0,opacity:a.dashOpacity,blending:Le,depthWrite:!1}),ge=new vo($,he);ge.renderOrder=4,e.add(ge);const D=zt();let se=56,h=0,C=0;const Z={future_arc:new E(3.4,0,.02),hr_scattered:new E(-1.8,0,0),now_star:new E(2.18,0,.18),past_gold:new E(.7,0,0)},ve=new E,fe=new E;return{group:e,update:(G,we=5.5)=>{const{dt:H,reset:Y,goldBlend:le,reward:ye}=n(G),He=60/g(G.breathRateBpm||5.5,4,12),je=He*g(a.waveCycles,1.2,3.6),x=g(G.rmssd||56,15,110);Y?se=x:H>0&&(se+=(x-se)*(1-Math.exp(-H*2.5)));const U=-6.35,J=Math.min(2.18,Math.max(.85,we*.44)),Ae=Math.max(J+1.8,Math.min(6.35,we*.96)),xe=12.7,be=1.24*g(a.waveAmplitude,.4,1.75)*(.86+.16*g(se/70,.3,1.1)),Se=L=>{const j=(L-J)/xe*je,ue=G.breathPhaseRad+j/He*Math.PI*2;return-Math.cos(ue)*be};D.update(G.waveformSmooth,G.hrScrollFrac,H,Y);const B=a.historySpeed>=.02;b.uniforms.uUseHistoryTex.value=B?1:0;const K=je*((J-U)/xe),me=Math.max(.02,K/l);if(Y)i.fill(le),c=0;else if(H>0&&B){c+=H*g(a.historySpeed,.02,2.5);const L=Math.min(l,Math.floor(c/me));if(L>0)if(c-=L*me,L>=l)i.fill(le);else{i.copyWithin(0,L);for(let j=l-L;j<l;j++)i[j]=le}i[l-1]=le,i[l-2]=i[l-2]*.5+le*.5}for(let L=0;L<l;L++){const j=Math.round(g(i[L],0,1)*255),ue=L*4;m[ue]=j,m[ue+1]=j,m[ue+2]=j,m[ue+3]=255}w.needsUpdate=!0;const Re=J-U,Ue=Do(le,Re,g(a.scatteredDrift,0,1));Y||!p?h=Ue:H>0&&(h+=(Ue-h)*(1-Math.exp(-H*2.4)));const De=J-h,Xe=Math.max(4,G.waveformSpanSec||He*2.6),Ze=D.len>2?Xe*((D.len-2)/D.len):Xe,Ye=Re/xe*je,rt=L=>{const j=(1-L)*Ye,ue=g(1-j/Math.max(1,Ze),0,1);return D.sampleNorm(ue)*be},Ke=Se(J),ct=g(a.hrFluidity,0,1);for(let L=0;L<=r;L++)d[L]=rt(L/r);if(ct>.2){const L=g((ct-.2)/.8,0,1)*.55;u[0]=d[0],u[r]=d[r];for(let j=1;j<r;j++){const ue=.25*d[j-1]+.5*d[j]+.25*d[j+1];u[j]=d[j]*(1-L)+ue*L}}else u.set(d);p=!0;const et=(L,j)=>{const ue=g(L,0,1),Ne=De-(1-ue)*Re,We=ue*r,Te=Math.floor(We),pt=Math.min(r,Te+1),ht=We-Te,Pe=u[Te]*(1-ht)+u[pt]*ht,Ft=Math.sin(ue*Math.PI*2+.4)*g(a.depthSwing,0,.6)*(1-Math.pow(ue,3.5));j.set(Ne,Pe,Ft)},ut=L=>{const j=g(L,0,1),ue=Oe(0,.08,j),Ne=g(1-a.starTaperSpan,.08,.96),We=1-Oe(Ne,1,j),Te=Math.pow(g(We,0,1),g(a.starTaperCurve,.4,3.2)),pt=g(a.tubeTaper,0,1),ht=1-pt+pt*Math.sin(j*Math.PI);return Math.max(.006,a.tubeTipRadius+a.tubeRadius*ht*ue*Te)},dt=g(a.tubeOvalRatio,.6,1.8),St=1/Math.sqrt(dt),ft=Math.sqrt(dt),nt=Kt(r,!1,et,!1);It(P,r,s,!1,nt,ut,St,ft),It(N,r,16,!1,nt,L=>Math.max(.005,ut(L)*g(a.coreRatio,.06,.92)),St,ft*.92),b.uniforms.uTime.value=G.nowSec,b.uniforms.uPulse.value=G.beatPulse,b.uniforms.uGoldBlend.value=le,b.uniforms.uReward.value=ye,b.uniforms.uHdrScale.value=a.coreHdrScale,V.uniforms.uPulse.value=G.beatPulse,V.uniforms.uGoldMix.value=.04+le*.72+ye*.2,V.uniforms.uRimBoost.value=a.glassRimIntensity,V.uniforms.uStripBoost.value=a.glassStripIntensity,V.uniforms.uCausticStrength.value=a.glassCausticStrength,V.uniforms.uBaseAlpha.value=a.glassBaseAlpha,A.uniforms.uTint.value.copy(k).lerp(q,le),A.uniforms.uOpacity.value=a.glassBackOpacity,et(1,fe),T.visible=a.orbRadius>=.005,T.position.set(fe.x,fe.y,.1),T.scale.setScalar(Math.max(.005,a.orbRadius)*(1+G.beatPulse*.18+ye*.12)),I.uniforms.uGoldBlend.value=le,I.uniforms.uPulse.value=G.beatPulse,O.position.set(J,Ke,0);const st=(1.55+le*1.65+ye*.65+G.beatPulse*(.28+ye*.32))*g(a.starScale,.2,2.5);f.scale.set(st,st*1.12,1),ae.opacity=.28+le*.62+ye*.1,ae.color.copy(re).lerp(v,le);const mt=(1.8+ye*2.4+G.beatPulse*.45*ye)*g(a.starScale,.35,2.2);ee.scale.set(mt,mt,1),de.opacity=g(ye*(.28+G.beatPulse*.18)*a.starHaloOpacity,0,1);const gt=(.3+le*.26+ye*.1)*g(a.ringSpeed,.15,2.8);for(let L=0;L<_.length;L++){const j=_[L],ue=((G.nowSec*gt+j.phaseOff)%1+1)%1,Ne=.22+ue*(.55+le*.68+ye*.38);j.line.scale.setScalar(Ne);const We=Math.sin(ue*Math.PI)*(1-ue*.38);j.mat.opacity=g(We*(.02+le*.36+ye*.24+G.beatPulse*.12*ye)*a.ringOpacity,0,1),j.mat.color.copy(Q).lerp(te,le)}ge.visible=a.dashOpacity>.005,he.opacity=g(a.dashOpacity,0,1);const Ct=$.getAttribute("position"),R=Ct.array,F=Ae-J,oe=xe/Math.max(4,je)/Math.max(.5,F)*z;Y?C=0:H>0&&(C=(C+H*oe)%1);for(let L=0;L<z;L++){const j=g((L-C)/z,0,1),ue=g((L-C+.52)/z,0,1),Ne=J+j*F,We=J+ue*F,Te=L*6;R[Te]=Ne,R[Te+1]=Se(Ne),R[Te+2]=.02,R[Te+3]=We,R[Te+4]=Se(We),R[Te+5]=.02}Ct.needsUpdate=!0;const Ce=g(J+F*.52,J+.4,Ae-.25);Z.future_arc.set(Ce,Se(Ce),.02);const ze=Math.max(U+.8,-Math.min(2.1,we*.45)),qe=g((ze-U)/(J-U),.35,.82);et(qe,ve),Z.hr_scattered.copy(ve),Z.now_star.set(J,Ke,.18);const tt=g(J-Math.min(1.6,we*.35),-we*.3,J-.45),_e=g((tt-U)/(J-U),.65,.93);et(_e,ve),Z.past_gold.copy(ve)},anchors:Z,setTuning:G=>{a=G}}}function Jo(t,o,e){const r=new $e,s=1.94,n=.4,a=1.02,l=.3,i=[2.36,2.55,2.75,2.96,3.18,3.41,3.65,3.9,4.16],m=[.38,.31,.25,.2,.16,.12,.09,.06,.04],w=Xt(i,13935688,m,160);w.position.z=-.25,r.add(w);const c=w.children.map(h=>h.material),u=bt(),d=new ce(6583435),p=new ce(16103746),P=new ce(331292),N=new ce(6037762),A=new wt(s,n,44,150),V=new wt(s,n*.44,28,150),b=kt({tintHex:734826,opacity:.56}),S=Mt({palette:"sapphire",hdrScale:1.32,cometMode:!0,cometSharpness:3.4,cometBaseFloor:0,ringBands:!0}),M=Tt({causticTint:new ce(814264),causticStrength:.36,baseAlpha:.025,rimBoost:1.18,stripBoost:1.25}),y=new ie(A,b);y.renderOrder=1;const I=new ie(V,S);I.renderOrder=2;const T=new ie(A,M);T.renderOrder=5,r.add(y,I,T);const O=new wt(a,l,40,128),_=new wt(a,l*.46,26,128),W=kt({tintHex:4332035,opacity:.58}),X=Mt({palette:"gold",hdrScale:1.38,cometMode:!0,cometSharpness:2.5,cometBaseFloor:.03,ringBands:!0}),ne=Tt({causticTint:new ce(10108934),causticStrength:.48,baseAlpha:.025,rimBoost:1.14,stripBoost:1.22});ne.uniforms.uGoldMix.value=.86;const de=new ie(O,W);de.renderOrder=1;const ee=new ie(_,X);ee.renderOrder=2;const ae=new ie(O,ne);ae.renderOrder=5,r.add(de,ee,ae);const f=Zo(3.2),k=new ie(new Go(.55,2.56,96,1),f);k.position.z=.08,k.renderOrder=6,r.add(k);const q=ro(!1),Q=new ie(new Bt(.78,.78),q);Q.renderOrder=8;const te=ro(!0),re=new ie(new Bt(.58,.58),te);re.renderOrder=8,r.add(Q,re);const v=new E,z=new E,pe=new E,$=zt();let he=-.72,ge=0;const D={ib_breath_pearl:new E(0,-s,.28),ib_hr_pearl:new E(0,-a,.28),ib_bridge:new E(0,-2.96*.5,.14),ib_halo_rings:new E(0,2.75,-.25)};return{group:r,update:h=>{const{dt:C,reset:Z,lock:ve,goldBlend:fe,reward:Me}=u(h),G=-Math.PI*.5-h.breathPhaseRad;$.update(h.waveformSmooth,h.hrScrollFrac,C,Z);const we=Math.pow(1-ve,1.25);let H=-.86*we;if($.len>=12){const B=Math.atan2($.slope,-$.curNorm),K=-Math.PI*.5-B,me=Math.atan2(Math.sin(K-G),Math.cos(K-G));H=(-.86-.24*Math.sin(me*.7)+.14*Math.sin(h.nowSec*.55))*we}if(Z)he=H;else if(C>0){const B=Math.atan2(Math.sin(H-he),Math.cos(H-he));he+=B*(1-Math.exp(-C*4.4))}const Y=G+he,le=Math.cos(G)*s,ye=Math.sin(G)*s,Ee=Math.cos(Y)*a,He=Math.sin(Y)*a;z.set(le,ye,.28),v.set(Ee,He,.28),Q.position.copy(z),re.position.copy(v),Q.scale.setScalar(1+h.breathVal*.025),re.scale.setScalar(1+h.beatPulse*.028);const je=Math.atan2(Math.sin(Y-G),Math.cos(Y-G)),x=g(Math.cos(je),0,1),U=Math.pow(x,8)*Oe(.76,.96,x),J=g(U*Oe(.32,.86,ve),0,1);if(Z)ge=J;else if(C>0){const B=1-Math.exp(-C*5.5);ge+=(J-ge)*B}const Ae=ge,xe=g(fe*.62+Ae*.45,0,1);pe.addVectors(v,z).multiplyScalar(.5),f.uniforms.uBreathAng.value=G,f.uniforms.uHrAng.value=Y,f.uniforms.uPhaseErr.value=je,f.uniforms.uGoldBlend.value=fe,f.uniforms.uLock.value=Ae,f.uniforms.uReward.value=Me,f.uniforms.uPulse.value=h.beatPulse,q.uniforms.uAngle.value=G,q.uniforms.uLock.value=Ae,q.uniforms.uPulse.value=h.beatPulse,te.uniforms.uAngle.value=Y,te.uniforms.uGoldBlend.value=xe,te.uniforms.uLock.value=Ae,te.uniforms.uPulse.value=h.beatPulse;const be=B=>(B/(Math.PI*2)%1+1)%1;S.uniforms.uHeadU.value=be(G+.16),S.uniforms.uTime.value=h.nowSec,S.uniforms.uPulse.value=h.beatPulse,S.uniforms.uReward.value=Me*.25,M.uniforms.uPulse.value=h.beatPulse,M.uniforms.uGoldMix.value=fe*.08+Me*.12,X.uniforms.uHeadU.value=be(Y+.22),X.uniforms.uTime.value=h.nowSec,X.uniforms.uPulse.value=h.beatPulse,X.uniforms.uGoldBlend.value=fe,X.uniforms.uReward.value=Me,X.uniforms.uHdrScale.value=.12+fe*.86+Me*.22,ne.uniforms.uPulse.value=h.beatPulse,ne.uniforms.uGoldMix.value=fe*.94,ne.uniforms.uCausticStrength.value=.14+fe*.36,W.uniforms.uTint.value.copy(P).lerp(N,fe);const Se=(h.nowSec*.65%1+1)%1;for(let B=0;B<c.length;B++){const K=B/Math.max(1,c.length-1),me=Math.abs(K-Se),Re=Math.exp(-(me*me)*24)*Me*(.55+h.beatPulse*.35);c[B].color.copy(d).lerp(p,fe),c[B].opacity=g(m[B]*(.48+fe*.56+Me*.42)+Re*.26,.025,.88)}w.scale.setScalar(.97+h.breathVal*.04+Me*.02),D.ib_breath_pearl.copy(z),D.ib_hr_pearl.copy(v),D.ib_bridge.copy(pe)},anchors:D}}function uo(t,o){const e=o+1,r=(t+1)*e,s=new Float32Array(r*3),n=new Float32Array(r*3),a=new Float32Array(r*2),l=[];for(let m=0;m<=t;m++){const w=m/t;for(let c=0;c<e;c++){const u=(m*e+c)*2;a[u]=w,a[u+1]=c/o}if(m<t){const c=m*e,u=(m+1)*e;for(let d=0;d<o;d++)l.push(c+d,u+d,c+d+1,c+d+1,u+d,u+d+1)}}const i=new Je;return i.setAttribute("position",new Be(s,3).setUsage(vt)),i.setAttribute("normal",new Be(n,3).setUsage(vt)),i.setAttribute("uv",new Be(a,2)),i.setIndex(l),i.boundingSphere=new jt(new E(0,0,0),10),i}function mo(t,o,e,r,s,n,a,l,i){const m=t.getAttribute("position"),w=t.getAttribute("normal"),c=m.array,u=w.array,d=e+1;for(let p=0;p<=o;p++){const P=p/o,N=n+P*(s-n),A=Math.pow(Math.sin(P*Math.PI),.68),V=Math.pow(Math.abs(Math.sin(P*Math.PI*3)),.62),b=a*A*(.24+.76*V),S=Math.sin(P*Math.PI*3+l*.3)*.055*A*i,M=i*(P*Math.PI*2.55+l),y=Math.cos(M),I=Math.sin(M),T=p*d;for(let O=0;O<d;O++){const _=O/e*2-1,W=_*b,ne=(Math.sin(_*Math.PI*2.5)*.14+(1-_*_)*.4)*b,de=W*y-ne*I,ee=W*I+ne*y,ae=(T+O)*3;c[ae]=r+S+de,c[ae+1]=N,c[ae+2]=ee}}for(let p=0;p<=o;p++){const P=p>0?p-1:0,N=p<o?p+1:o;for(let A=0;A<d;A++){const V=A>0?A-1:0,b=A<e?A+1:e,S=(p*d+A)*3,M=(p*d+V)*3,y=(p*d+b)*3,I=(P*d+A)*3,T=(N*d+A)*3,O=c[y]-c[M],_=c[y+1]-c[M+1],W=c[y+2]-c[M+2],X=c[T]-c[I],ne=c[T+1]-c[I+1],de=c[T+2]-c[I+2];let ee=_*de-W*ne,ae=W*X-O*de,f=O*ne-_*X;const k=Math.hypot(ee,ae,f);if(k>1e-8){const q=1/k;u[S]=ee*q,u[S+1]=ae*q,u[S+2]=f*q}else u[S]=0,u[S+1]=0,u[S+2]=1}}m.needsUpdate=!0,w.needsUpdate=!0}function ea(t,o){const e=new $e,r=12,s=7.1,n=5,a=6,l=v=>-s*.5+v/(r-1)*s,i=v=>{const z=v/(r-1)*2-1;return 2.18+z*z*.34},m=[],w=[];for(let v=0;v<15;v++){const z=v/14;m.push(.44+z*3.15),w.push(g((1-z*.88)*.42,.03,.42))}const c=Xt(m,13935688,w,160,2.08);c.position.set(0,0,-.35),e.add(c);const u=c.children.map(v=>v.material),d=bt(),p=new ce(3718648),P=new ce(16103746),N=new xt({color:4674921,transparent:!0,opacity:.32,depthWrite:!1});for(const v of[1,-1]){const z=[];for(let pe=0;pe<=48;pe++){const $=pe/48*2-1;z.push(new E($*s*.51,v*(2.18+$*$*.34),-.02))}e.add(new yt(new Je().setFromPoints(z),N))}const A=[.04,.055,.07,.085,.095,.1,.115,.145,.185,.235,.295,.36],V=new Wt(.132,24,20),b=Et(1981023,.38),S=Et(16096779,1.05),M=Et(8246268,1.05),y=[];for(let v=0;v<r;v++){const z=l(v),pe=i(v),$=v===n,he=v===a,ge=$?S:he?M:b,D=new ie(V,ge);D.position.set(z,pe+.04,0),D.renderOrder=6;const se=new ie(V,ge);if(se.position.set(z,-pe-.04,0),se.renderOrder=6,e.add(D,se),!$&&!he){const h=_o();h.uniforms.uFreqSeed.value=v+1;const C=new ie(new zo(.015,.015,pe*2,8,72),h);C.position.set(z,0,0),C.renderOrder=3,e.add(C),y.push({mesh:C,mat:h,x:z,idx:v,targetHz:A[v]})}}const I=140,T=20,O=uo(I,T),_=oo(!0),W=new ie(O,_);W.renderOrder=5;const X=uo(I,T),ne=oo(!1),de=new ie(X,ne);de.renderOrder=5,e.add(W,de);const ee=new Qe(new at({map:o,color:16774084,transparent:!0,opacity:.34,blending:Le,depthWrite:!1}));ee.scale.set(2.55,1.45,1),ee.position.set(0,0,-.14),ee.renderOrder=4;const ae=new Qe(new at({map:t,color:16777215,transparent:!0,opacity:.96,blending:Le,depthWrite:!1}));ae.scale.set(1.25,3.85,1),ae.position.set(0,0,.25),ae.renderOrder=8,e.add(ee,ae);const f=(v,z)=>{if(!v||v.length===0)return 0;let pe=0,$=1/0;for(let he=0;he<v.length;he++){const ge=Math.abs(v[he].f-z);ge<$&&($=ge,pe=v[he].p)}return pe},k=new Float64Array(r);let q=350,Q=.5;const te={ic_outer_strings:new E(l(2),.35,0),ic_gold_pillar:new E(l(n),.15,.1),ic_kiss_blade:new E(0,0,.25),ic_acoustic_rings:new E(2.25,.85,-.35)};return{group:e,update:v=>{const{dt:z,reset:pe,lock:$,reward:he}=d(v),ge=v.spectrum||[],D=g(v.breathRateBpm||5.5,4,10),se=g(D/60,.065,.14);let h=1e-4,C=1e-4;const Z=new Array(r);for(let B=0;B<r;B++){const K=Math.max(0,f(ge,A[B]));Z[B]=K,h+=K,K>C&&(C=K)}const ve=Math.max(Z[n],f(ge,se)),fe=Math.max(Z[a],f(ge,se+.015)),Me=ge.length>0&&h>1,G=Me?(ve+fe)/h:$,we=g(Me?g(G*2.15,0,1)*.55+$*.45:$,.06,1);if(pe){for(let B=0;B<r;B++)k[B]=Z[B];q=C,Q=we}else if(z>0){const B=1-Math.exp(-z*3),K=1-Math.exp(-z*2.5);for(let me=0;me<r;me++)k[me]+=(Z[me]-k[me])*B;q+=(C-q)*K,Q+=(we-Q)*B}const H=Q,Y=g(Math.max(he*.85,Oe(.68,.92,H)),0,1),le=.88+v.breathVal*.24,ye=g((D-5.5)/1.5,-.25,.25),Ee=(.048+H*.285+Y*.045+v.beatPulse*.024*H)*le*(1-ye*.16),He=(.048+H*.285+Y*.045+v.beatPulse*.024*H)*le*(1+ye*.16),je=l(n),x=l(a),U=i(n),J=i(a),Ae=Math.sin(v.nowSec*.55)*(.2+(1-H)*.38)+(v.breathVal-.5)*.18;mo(O,I,T,je,U,-U,Ee,Ae,1),mo(X,I,T,x,J,-J,He,Ae,-1),_.uniforms.uTime.value=v.nowSec,_.uniforms.uPulse.value=v.beatPulse,_.uniforms.uEnergy.value=g(H+Y*.18,0,1.15),ne.uniforms.uTime.value=v.nowSec,ne.uniforms.uPulse.value=v.beatPulse,ne.uniforms.uEnergy.value=g(H+Y*.15,0,1.12);for(let B=0;B<y.length;B++){const K=y[B],me=g(k[K.idx]/Math.max(q,350),0,1),Re=Me?0:(1-H)*(.3+.22*Math.abs(Math.sin(v.nowSec*1.1+K.idx*1.1))),Ue=Me?me*(1.05-H*.72):Re,De=g(Ue*(1-Y*.55),.02,1);K.mat.uniforms.uTime.value=v.nowSec,K.mat.uniforms.uEnergy.value=De;const Xe=.85+De*.9;K.mesh.scale.set(Xe,1,Xe)}const xe=.32+H*.62+Y*.26+v.beatPulse*.2*H;ae.scale.set(.68*xe,(3.25+v.breathVal*.7)*xe,1),ae.material.opacity=.05+H*.72+Y*.16,ee.material.opacity=.02+H*.2+Y*.16+v.beatPulse*.08*H;const be=(v.nowSec*.58%1+1)%1,Se=Oe(.28,.82,H);for(let B=0;B<u.length;B++){const K=B/Math.max(1,u.length-1),me=Math.abs(K-be),Re=Math.exp(-(me*me)*28)*Y*(.45+v.beatPulse*.3);u[B].color.copy(p).lerp(P,Se),u[B].opacity=g(w[B]*(.24+Se*.76+Y*.45)+Re*.24,.012,.92)}c.scale.setScalar(.92+v.breathVal*.1+Y*.04)},anchors:te}}function ta(t,o,e){const r=t*2,s=(o+1)*(e+1),n=r*s,a=new Float32Array(n*3),l=new Float32Array(n*2),i=new Float32Array(n),m=new Float32Array(n),w=[];let c=0;for(const d of[-1,1])for(let p=0;p<t;p++){const P=p/Math.max(1,t-1),N=c*s;for(let A=0;A<=o;A++){const V=A/o;for(let b=0;b<=e;b++){const S=b/e,M=N+A*(e+1)+b;l[M*2]=V,l[M*2+1]=S,i[M]=P,m[M]=d}if(A<o)for(let b=0;b<e;b++){const S=N+A*(e+1)+b,M=N+(A+1)*(e+1)+b,y=N+(A+1)*(e+1)+(b+1),I=N+A*(e+1)+(b+1);w.push(S,M,I,M,y,I)}}c++}const u=new Je;return u.setAttribute("position",new Be(a,3)),u.setAttribute("uv",new Be(l,2)),u.setAttribute("aLayerIdx",new Be(i,1)),u.setAttribute("aSide",new Be(m,1)),u.setIndex(w),u.boundingSphere=new jt(new E(0,1.5,-16),30),u}function oa(t,o){const e=new $e,r=new Bt(34,42,4,4);r.rotateX(-Math.PI*.5),r.translate(0,0,-17.5);const s=jo(),n=new ie(r,s);n.renderOrder=1,e.add(n);const a=ta(14,136,12),l=Wo(),i=new ie(a,l);i.frustumCulled=!1,i.renderOrder=3,e.add(i);const m=95,w=new Float32Array(m*3);for(let f=0;f<m;f++){const k=Math.sin(f*12.9898)*43758.5453,q=Math.sin(f*78.233+1.3)*28461.123,Q=k-Math.floor(k),te=q-Math.floor(q);w[f*3]=(Q-.5)*44,w[f*3+1]=3.2+te*12.5,w[f*3+2]=-39.5}const c=new Je;c.setAttribute("position",new Be(w,3));const u=new fo(c,new Fo({color:9741240,size:.055,transparent:!0,opacity:.22,sizeAttenuation:!0,depthWrite:!1}));e.add(u);const d=new $e;d.position.set(0,2.02,-31.5);const p=new Qe(new at({map:o,color:1981023,transparent:!0,opacity:.36,blending:Le,depthWrite:!1}));p.scale.set(17.5,11.5,1),p.position.set(0,.25,-1.8),d.add(p);const P=new ie(new Lo(2.24,64),new Eo({color:66312}));P.position.z=-.05,P.renderOrder=2,d.add(P);const N=new Ge({uniforms:{uPulse:{value:.45},uCoherence:{value:.85}},vertexShader:`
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
    `,transparent:!0}),A=new ie(new wt(2.28,.056,16,108),N);A.renderOrder=4,d.add(A);const V=new Ge({uniforms:{uRadius:{value:.62},uColor:{value:new ce(16639626)},uOpacity:{value:.45}},vertexShader:`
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
    `,transparent:!0,blending:Le,depthWrite:!1}),b=new ie(new Bt(9.6,9.6),V);b.position.z=.28,b.renderOrder=7,d.add(b);const S=new Qe(new at({map:t,color:16639626,transparent:!0,opacity:.36,blending:Le,depthWrite:!1}));S.scale.set(8.2,8.2,1),S.position.z=-.15,d.add(S);const M=new Qe(new at({map:o,color:14412542,transparent:!0,opacity:.72,blending:Le,depthWrite:!1}));M.scale.set(10.2,3.8,1),M.position.set(0,-1.72,.8),M.renderOrder=5,d.add(M),e.add(d);const y=152,I=[{geo:Ve(y,10),mat:ot(!0,2.75),mesh:null,lat:-.95,ph:0,y:.06,rad:.032},{geo:Ve(y,8),mat:ot(!0,2.1),mesh:null,lat:-.42,ph:1.2,y:.055,rad:.018},{geo:Ve(y,8),mat:ot(!0,1.65),mesh:null,lat:-.05,ph:2.5,y:.052,rad:.012},{geo:Ve(y,10),mat:ot(!1,2.85),mesh:null,lat:1,ph:2.1,y:.06,rad:.03},{geo:Ve(y,8),mat:ot(!1,2.15),mesh:null,lat:.48,ph:3.4,y:.055,rad:.018},{geo:Ve(y,8),mat:ot(!1,1.6),mesh:null,lat:.12,ph:4.7,y:.052,rad:.012},{geo:Ve(y,8),mat:ot(!0,.52),mesh:null,lat:-.68,ph:0,y:.012,rad:.095},{geo:Ve(y,8),mat:ot(!1,.48),mesh:null,lat:.72,ph:2.1,y:.012,rad:.095}];for(let f=0;f<I.length;f++){const k=new ie(I[f].geo,I[f].mat);k.renderOrder=f<6?6:2,I[f].mesh=k,e.add(k)}const T=f=>{for(let k=0;k<I.length;k++)f==="performance"?I[k].mesh.visible=k===0||k===1||k===3||k===4:f==="balanced"?I[k].mesh.visible=k<6:I[k].mesh.visible=!0},O=new ce(3718648),_=new ce(16639626),W=new ce(9684477),X=new ce(16708551),ne=bt(),de=zt(),ee={id_eclipse_breath:new E(0,3.8,-31.2),id_river_stream:new E(0,.15,-7.5),id_canyon_strata:new E(-4.2,1.35,-10),id_golden_highway:new E(0,.18,-14)};return{group:e,update:f=>{const{dt:k,reset:q,lock:Q,goldBlend:te,reward:re}=ne(f),v=f.nowSec*.82;de.update(f.waveformSmooth,f.hrScrollFrac,k,q),s.uniforms.uFlowZ.value=v,s.uniforms.uCoherence.value=Q,l.uniforms.uFlowZ.value=v,l.uniforms.uBreath.value=f.breathVal,l.uniforms.uCoherence.value=Q,l.uniforms.uPulse.value=f.beatPulse,l.uniforms.uReward.value=re,N.uniforms.uPulse.value=f.beatPulse,N.uniforms.uCoherence.value=Q;const z=S.material;z.opacity=.16+te*.24+re*.28+f.beatPulse*.1,z.color.copy(O).lerp(_,te);const pe=7.4+f.breathVal*1.6+re*2.8;S.scale.set(pe,pe,1),V.uniforms.uRadius.value=.5+f.breathVal*.28,V.uniforms.uColor.value.copy(O).lerp(_,te),V.uniforms.uOpacity.value=.38+f.breathVal*.44+re*.16,M.material.color.copy(W).lerp(X,te),d.position.y=1.92+f.breathVal*.26;const $=h=>{const C=g((-h-2)/34,0,1),Z=g(C/.1,0,1)*(1-g((C-.78)/.22,0,1)),ve=Z*Z*(3-2*Z);return Math.sin(h*.52+v*.85)*1.45*(.28+.72*(1-C))*(.45+.55*ve)+Math.sin(h*.22+v*.32)*.55*(1-C)},he=3.2,ge=-30.2,D=.16+(1-Q)*.32-re*.04,se=.025+(1-Q)*.11;for(let h=0;h<I.length;h++){const C=I[h];if(!C.mesh.visible)continue;const Z=h>=6,ve=h<3||h===6,fe=h===0||h===3?10:8;Ht(C.geo,y,fe,!1,(Me,G)=>{const we=he+Me*(ge-he),H=$(we),le=(de.len>4?de.sampleNorm(1-Me):0)*(.36*(1-Q)+.08)*(1-Me*.65),ye=Math.sin(Me*Math.PI*(6.5+(1-Q)*4)-v*1.4+C.ph)*se,Ee=D*(1-Me*.74);G.set(H+C.lat*Ee+ye+le*(ve?1:-.6),C.y,we)},Me=>(Z?.025:.009)+(1-Me)*C.rad*(1+re*.15),Z?.12:.42,Z?2.4:1.5,!0),C.mat.uniforms.uTime.value=f.nowSec,ve?C.mat.uniforms.uIsGold.value=h===0?Math.max(te,Oe(.16,.72,Q)):te:C.mat.uniforms.uIsGold.value=re*.68}ee.id_eclipse_breath.set(0,d.position.y+1.85,-31.2),ee.id_river_stream.set($(-7.5),.15,-7.5),ee.id_golden_highway.set($(-14),.18,-14)},anchors:ee,setQuality:T}}function aa(t){const o=new $e,e=228,r=30,s=3.16,n=1.48,a=.62,l=new $e,i=9,m=180,w=new Float32Array(m+1),c=new Float32Array(m+1),u=new Float32Array(m+1),d=new Float32Array(m+1),p=new Float32Array(m+1),P=new Float32Array(m+1),N=new Float32Array(m+1),A=new Float32Array(m+1),V=new Float32Array(m+1);for(let x=0;x<=m;x++){const U=x/m*Math.PI*2;w[x]=Math.sin(U),c[x]=Math.sin(U*2),u[x]=Math.cos(U*2),d[x]=Math.sin(U*3),p[x]=Math.cos(U*3),P[x]=Math.sin(U*4),N[x]=Math.cos(U*4),A[x]=Math.sin(U*5),V[x]=Math.cos(U*5)}const b=new Float32Array(e+1),S=new Float32Array(e+1),M=new Float32Array(e+1),y=new Float32Array(e+1),I=new Float32Array(e+1);for(let x=0;x<=e;x++){const U=x/e*Math.PI*4;y[x]=Math.sin(U),I[x]=Math.cos(U)}const T=[];for(let x=0;x<i;x++){const U=x/(i-1)*2-1,J=1+U*.25,Ae=new Float32Array(543),xe=new Je;xe.setAttribute("position",new Be(Ae,3).setUsage(vt));const be=x%2!==0,Se=new xt({color:be?13935688:9741240,transparent:!0,opacity:g(.058-Math.abs(U)*.032,.015,.058),blending:Le,depthWrite:!1});l.add(new yt(xe,Se)),T.push({geo:xe,mat:Se,scale:J,phaseOff:U*.055,isGold:be})}l.position.z=-.75,o.add(l);const O=Ve(e,r),_=kt({tintHex:730437,opacity:.62}),W=Tt({causticTint:new ce(679592),causticStrength:.36,baseAlpha:.055,rimBoost:1.16,stripBoost:1.14});W.uniforms.uGoldMix.value=.28;const X=new ie(O,_);X.renderOrder=1;const ne=new ie(O,W);ne.renderOrder=6,o.add(X,ne);const de=Ve(e,18),ee=Ve(e,18),ae=Mt({palette:"gold",hdrScale:1.32,cometMode:!0,cometSharpness:1.75,cometBaseFloor:.015}),f=Mt({palette:"sapphire",hdrScale:1.24,cometMode:!0,cometSharpness:2.95,cometBaseFloor:.005}),k=new ie(de,ae);k.renderOrder=2;const q=new ie(ee,f);q.renderOrder=3,o.add(k,q);const Q=wo(!0,!0),te=new ie(new Wt(.24,32,24),Q);te.renderOrder=4;const re=new Qe(new at({map:t,color:16639626,transparent:!0,opacity:.92,blending:Le,depthWrite:!1}));re.scale.set(2.15,2.15,1),re.renderOrder=5,o.add(te,re);const v=Xt([.48,.78,1.12,1.5],16103746,[.46,.34,.22,.12],128);v.position.set(0,0,-.18),o.add(v);const z=v.children.map(x=>x.material),pe=bt(),$=zt(),he=new ce(3718648),ge=new ce(16639626),D=new ce(3718648),se=new ce(16103746),h=128,C=new Float32Array(h),Z=new Float32Array(h),ve=new Float32Array(h),fe=new Float32Array(h),Me=new Float32Array(h),G=new Float32Array(h);let we=.05,H=.95,Y=0,le=0;const ye={ie_orbiter_pearl:new E(-2.2,-1,0),ie_knot_loop:new E(s,0,0),ie_crossover_heart:new E(0,0,.55),ie_ghost_echoes:new E(-2.9,1.65,-.75)},Ee=new E,He=(x,U,J,Ae,xe,be,Se,B)=>{const K=x*Math.PI*2,me=Math.sin(K),Re=Math.exp(-(me*me)/.28),Ue=(x%1+1)%1*h,De=Math.floor(Ue)%h,Xe=(De+1)%h,Ze=Ue-Math.floor(Ue),Ye=(C[De]*(1-Ze)+C[Xe]*Ze)*be,rt=(Z[De]*(1-Ze)+Z[Xe]*Ze)*be,Ke=(Math.sin(K*3+Se*.72)*.34+Ae*.32*Math.cos(K))*J,ct=(Math.cos(K*3-Se*.62)*.32+Ae*.28*Math.sin(K))*J,et=Ye*xe+Ke*(1-xe),ut=rt*xe+ct*(1-xe),dt=Math.sin(K*3+Se*.45)*.28*J;B.set(me*s+et,Math.sin(K*2+U)*n+ut,Math.cos(K)*a*Re+dt)};return{group:o,update:x=>{const{dt:U,reset:J,lock:Ae,goldBlend:xe,reward:be}=pe(x),Se=x.waveformSmooth,B=x.breathHistory,K=Math.min(x.breathHistoryCount||0,B?B.length:0);$.update(Se,x.hrScrollFrac,U,J);let me=.2,Re=.8;if(B&&K>=16){me=1/0,Re=-1/0;for(let R=0;R<K;R++)B[R]<me&&(me=B[R]),B[R]>Re&&(Re=B[R])}if(J)we=me,H=Re;else if(U>0){const R=1-Math.exp(-U*2.2);we+=(me-we)*R,H+=(Re-H)*R}const Ue=Math.max(1e-4,H-we),De=K>=16&&$.len>=16?Oe(.03,.14,Ue)*Oe(.4,2,$.range):0;if(J?Y=De:U>0&&(Y+=(De-Y)*(1-Math.exp(-U*2.5))),Se&&Se.length>=16&&B&&K>=16){for(let R=0;R<h;R++){const F=R/(h-1),oe=F*(K-1),Ce=Math.floor(oe),ze=Math.min(K-1,Ce+1),qe=B[Ce]*(1-(oe-Ce))+B[ze]*(oe-Ce),tt=g((qe-we)/Ue*2-1,-1,1),_e=$.sampleNorm(F),L=_e-tt,j=F*Math.PI*2,ue=.5-.5*Math.cos(j),Ne=L*(.35+.65*ue);ve[R]=Ne*Math.cos(j*2)*.42,fe[R]=((_e*.34-Math.sin(j*2)*.2)*(.35+.65*ue)+Ne*.24*Math.sin(j))*.85}for(let R=0;R<3;R++){for(let F=0;F<h;F++){let oe=0,Ce=0,ze=0;for(let qe=-6;qe<=6;qe++){const tt=(F+qe+h)%h,_e=7-Math.abs(qe);oe+=ve[tt]*_e,Ce+=fe[tt]*_e,ze+=_e}Me[F]=oe/ze,G[F]=Ce/ze}ve.set(Me),fe.set(G)}if(J)C.set(ve),Z.set(fe);else if(U>0){const R=1-Math.exp(-U*2.8);for(let F=0;F<h;F++)C[F]+=(ve[F]-C[F])*R,Z[F]+=(fe[F]-Z[F])*R}}const Xe=-Math.cos(x.breathPhaseRad),Ze=g($.curNorm-Xe,-1.5,1.5);J?le=Ze:U>0&&(le+=(Ze-le)*(1-Math.exp(-U*2.8)));const Ye=Math.pow(1-Ae,1.45),rt=g(1-Oe(.18,.88,xe)*.88,0,1),Ke=Math.pow(1-Ae,1.3)*(.42*le+.28*Math.sin(x.nowSec*.55)),ct=Math.cos(-x.nowSec*.55),et=Math.sin(-x.nowSec*.55),ut=Math.cos(x.nowSec*.85),dt=Math.sin(x.nowSec*.85);for(let R=0;R<T.length;R++){const F=T[R],oe=F.geo.getAttribute("position"),Ce=oe.array,ze=Ye*(1+Math.abs(F.phaseOff)*7.5),qe=s*F.scale,tt=n*F.scale,_e=x.nowSec*.72+F.phaseOff*14,L=Math.cos(_e),j=Math.sin(_e),ue=-x.nowSec*.62-F.phaseOff*14,Ne=Math.cos(ue),We=Math.sin(ue),Te=Ke+F.phaseOff,pt=Math.cos(Te),ht=Math.sin(Te);for(let Pe=0;Pe<=m;Pe++){const Ft=d[Pe]*L+p[Pe]*j,xo=V[Pe]*ct-A[Pe]*et,Mo=p[Pe]*Ne-d[Pe]*We,yo=P[Pe]*ut+N[Pe]*dt,bo=c[Pe]*pt+u[Pe]*ht,So=(Ft*.44+xo*.22)*ze,Co=(Mo*.4+yo*.24)*ze,Lt=Pe*3;Ce[Lt]=w[Pe]*qe+So,Ce[Lt+1]=bo*tt+Co,Ce[Lt+2]=0}oe.needsUpdate=!0,F.mat.color.copy(D).lerp(se,F.isGold?xe:be*.65),F.mat.opacity=g((.045-Math.abs(F.phaseOff)*.35)*(.55+xe*.65+be*.65),.012,.14)}for(let R=0;R<=e;R++)He(R/e,Ke,Ye,le,Y,rt,x.nowSec,Ee),b[R]=Ee.x,S[R]=Ee.y,M[R]=Ee.z;const St=Kt(e,!0,(R,F)=>{const oe=Math.min(e,Math.max(0,Math.round(R*e)));F.set(b[oe],S[oe],M[oe])},!1);It(O,e,r,!0,St,()=>.54-Ye*.1,.95,1.05);const ft=x.nowSec*.45,nt=Math.cos(ft),st=Math.sin(ft);Ht(de,e,18,!0,(R,F)=>{const oe=Math.min(e,Math.max(0,Math.round(R*e))),Ce=y[oe]*nt+I[oe]*st,ze=I[oe]*nt-y[oe]*st;F.set(b[oe],S[oe]+Ce*.11,M[oe]+ze*.11)},R=>{const F=Math.min(e,Math.max(0,Math.round(R*e)));return .108+.028*y[F]},.9,1.05),Ht(ee,e,18,!0,(R,F)=>{const oe=Math.min(e,Math.max(0,Math.round(R*e))),Ce=y[oe]*nt+I[oe]*st,ze=I[oe]*nt-y[oe]*st;F.set(b[oe],S[oe]-Ce*.11,M[oe]-ze*.11)},R=>{const F=Math.min(e,Math.max(0,Math.round(R*e)));return .094+.024*I[F]},.9,1.05);const mt=((x.breathPhaseRad/(Math.PI*2)+0)%1+1)%1;He(mt,Ke,Ye,le,Y,rt,x.nowSec,te.position),re.position.copy(te.position);const gt=1+x.beatPulse*.12+be*.08;te.scale.setScalar(gt),re.scale.set((2.15+be*.45)*gt,(2.15+be*.45)*gt,1),re.material.color.copy(he).lerp(ge,xe),ae.uniforms.uHeadU.value=(mt+.22)%1,ae.uniforms.uTime.value=x.nowSec,ae.uniforms.uPulse.value=x.beatPulse,ae.uniforms.uGoldBlend.value=xe,ae.uniforms.uReward.value=be,f.uniforms.uHeadU.value=(mt+.36)%1,f.uniforms.uTime.value=x.nowSec,f.uniforms.uPulse.value=x.beatPulse,f.uniforms.uReward.value=be*.55,W.uniforms.uPulse.value=x.beatPulse,W.uniforms.uGoldMix.value=.04+xe*.34+be*.22,Q.uniforms.uPulse.value=x.beatPulse,Q.uniforms.uGoldBlend.value=xe;const Ct=(x.nowSec*.55%1+1)%1;for(let R=0;R<z.length;R++){const F=R/Math.max(1,z.length-1),oe=Math.abs(F-Ct),Ce=Math.exp(-(oe*oe)*20)*.35;z[R].opacity=g(be*([.44,.32,.2,.11][R]+Ce*.28),0,.72)}v.scale.setScalar(.9+be*.16+x.breathVal*.08),ye.ie_orbiter_pearl.copy(te.position),He(.25,Ke,Ye,le,Y,rt,x.nowSec,Ee),ye.ie_knot_loop.copy(Ee),o.rotation.x=Math.sin(x.nowSec*.35)*.012,o.rotation.y=Math.cos(x.nowSec*.28)*.008},anchors:ye}}class ra{constructor(o=16/9){this._proj=new E,this.activeLook=0,this.lastCamLook=-1,this.lastCamAspect=-1,this.scene=new Bo,this.scene.background=new ce(66053),this.camera=new To(36,Math.max(.4,o),.1,120);const e=new ko(13362425,66053,.55);this.scene.add(e);const r=new Qt(15660799,1.8);r.position.set(-5.5,4.5,6),this.scene.add(r);const s=new Qt(14412542,1.2);s.position.set(5.5,2.5,5.5),this.scene.add(s);const n=Xo("#fffef6","#f59e0b",512,1),a=qo(512),l=ao("rgba(255, 245, 210, 0.85)","rgba(245, 158, 11, 0.28)",256),i=ao("rgba(215, 242, 255, 0.82)","rgba(37, 150, 230, 0.24)",256);this.sharedTextures=[n,a,l,i];const m=$o(n,l),w=Jo(),c=ea(a,l),u=oa(l,i),d=aa(l);this.lookGroups=[m.group,w.group,c.group,u.group,d.group],this.lookUpdaters=[m.update,w.update,c.update,u.update,d.update],this.lookAnchors=[m.anchors,w.anchors,c.anchors,u.anchors,d.anchors],this.lookQualitySetters=[void 0,void 0,void 0,u.setQuality,void 0],this.setLook1ATuningCb=m.setTuning;for(let p=0;p<this.lookGroups.length;p++)this.lookGroups[p].visible=p===0,this.scene.add(this.lookGroups[p]);this.applyCameraForLook(0,o,0,0)}setLook(o,e){this.activeLook=o;for(let r=0;r<this.lookGroups.length;r++)this.lookGroups[r].visible=r===o;this.applyCameraForLook(o,e,0,0)}applyCameraForLook(o,e,r=0,s=0,n=.5){const a=Math.max(.35,e),l=o!==this.lastCamLook||Math.abs(a-this.lastCamAspect)>1e-5;if(l&&(this.camera.aspect=a,this.lastCamLook=o,this.lastCamAspect=a),o===3)l&&(this.camera.fov=a<.85?54:44),this.camera.position.set(r*.45,1.92+n*.24+s*.25,4.6),this.camera.lookAt(0,1.02+(n-.5)*.1,-24);else{if(l&&(this.camera.fov=36),o===4){const i=Math.tan($t.degToRad(this.camera.fov*.5)),w=Math.max(10.2,5.35/(i*a));this.camera.position.set(r*.25,s*.25,w)}else{const i=o===1?8.1:o===2?9.2:10.6,m=a<1?i/Math.max(.56,a*1.08):i;this.camera.position.set(r*.45,s*.35,m)}this.camera.lookAt(0,0,0)}l&&this.camera.updateProjectionMatrix()}update(o,e,r,s=0,n=0){o!==this.activeLook&&this.setLook(o,r),this.applyCameraForLook(o,r,s,n,e.breathVal);const l=Math.tan($t.degToRad(this.camera.fov*.5))*this.camera.position.z*Math.max(.35,r);this.lookUpdaters[o](e,l)}setQuality(o){for(let e=0;e<this.lookQualitySetters.length;e++)this.lookQualitySetters[e]?.(o)}setLook1ATuning(o){this.setLook1ATuningCb?.(o)}projectAnchors(o,e){const r=this.lookAnchors[o];if(!r)return;this.camera.updateMatrixWorld();const s=this.lookGroups[o];s&&s.updateMatrixWorld();for(const n in r){this._proj.copy(r[n]),s&&this._proj.applyMatrix4(s.matrixWorld),this._proj.project(this.camera);const a=g((this._proj.x*.5+.5)*100,2,98),l=g((-this._proj.y*.5+.5)*100,4,96);e[n]?(e[n].xPct=a,e[n].yPct=l):e[n]={xPct:a,yPct:l}}}dispose(){for(const o of this.sharedTextures)o.dispose();this.scene.traverse(o=>{if(o instanceof ie||o instanceof yt||o instanceof vo||o instanceof fo){o.geometry?.dispose();const e=o.material,r=s=>{if(s instanceof Ge&&s.uniforms)for(const n in s.uniforms){const a=s.uniforms[n]?.value;a instanceof Dt&&a.dispose()}s.dispose()};Array.isArray(e)?e.forEach(r):e&&r(e)}else o instanceof Qe&&o.material.dispose()})}}const Pt={performance:{maxDpr:1,maxPixels:105e4,useBloom:!1,bloomScale:.25,samples:0},balanced:{maxDpr:1.15,maxPixels:145e4,useBloom:!0,bloomScale:.3,samples:0},high:{maxDpr:1.35,maxPixels:2e6,useBloom:!0,bloomScale:.38,samples:0},ultra:{maxDpr:1.75,maxPixels:32e5,useBloom:!0,bloomScale:.5,samples:0}},Ot=(t,o,e)=>t<o?o:t>e?e:t,ma=Ao.memo(({look:t,frameRef:o,anchorsRef:e,projectAnchorsEnabled:r=!1,quality:s="high",look1ATuning:n=go,onFpsSample:a,onFallbackChange:l,renderStepRef:i})=>{const m=ke.useRef(null),[w,c]=ke.useState(!1),u=ke.useRef(t);u.current=t;const d=ke.useRef(e);d.current=e;const p=ke.useRef(r);p.current=r;const P=ke.useRef(s);P.current=s;const N=ke.useRef(n);N.current=n;const A=ke.useRef(null),V=ke.useRef(null),b=ke.useRef(a);b.current=a;const S=ke.useRef(l);S.current=l;const M=ke.useRef(i);return M.current=i,ke.useEffect(()=>{A.current?.(s)},[s]),ke.useEffect(()=>{V.current?.(t,n)},[t,n]),ke.useEffect(()=>{const y=m.current;if(!y)return;c(!1),S.current?.(!1);const I=Ho();let T;try{T=new Vo({antialias:!1,powerPreference:"default",alpha:!1})}catch{c(!0),S.current?.(!0);return}T.outputColorSpace=Gt,T.toneMapping=Oo,T.toneMappingExposure=1.08,T.setClearColor(66053,1);let O=Math.max(1,y.clientWidth),_=Math.max(1,y.clientHeight);T.setSize(O,_),T.domElement.style.display="block",T.domElement.style.width="100%",T.domElement.style.height="100%",y.innerHTML="",y.appendChild(T.domElement);const W=new ra(O/_);W.setLook(u.current,O/_),I||T.compile(W.scene,W.camera);const X=new Uo(T,{strength:u.current===0?N.current.bloomStrength:.24,radius:u.current===0?N.current.bloomRadius:.38,threshold:u.current===0?N.current.bloomThreshold:.86,exposure:1.08,enabled:!I}),ne=(D,se)=>{W.setLook1ATuning(se),D===0?X.setBloomParams({strength:se.bloomStrength,radius:se.bloomRadius,threshold:se.bloomThreshold}):X.setBloomParams({strength:.24,radius:.38,threshold:.86})};V.current=ne,ne(u.current,N.current);const de=D=>{const se=Pt[D]??Pt.high,h=O,C=_,Z=Math.sqrt(se.maxPixels/Math.max(1,h*C)),ve=I?1:Math.min(window.devicePixelRatio||1,se.maxDpr,Math.max(1,Z));T.setPixelRatio(ve),T.setSize(h,C,!1),W.setQuality(D),X.setBloomParams({enabled:!I&&se.useBloom,exposure:1.08}),X.setSize(h,C,ve)};A.current=de,de(P.current);let ee=0,ae=0,f=0,k=0;const q=D=>{const se=D.clientX/Math.max(1,window.innerWidth)*2-1,h=D.clientY/Math.max(1,window.innerHeight)*2-1;ee=Ot(se,-1,1),ae=Ot(-h,-1,1)};window.addEventListener("pointermove",q,{passive:!0});const Q=new ResizeObserver(D=>{for(const se of D){const h=Math.max(1,Math.floor(se.contentRect.width)),C=Math.max(1,Math.floor(se.contentRect.height));if(h===O&&C===_)continue;O=h,_=C;const Z=Pt[P.current]??Pt.high,ve=Math.sqrt(Z.maxPixels/Math.max(1,h*C)),fe=I?1:Math.min(window.devicePixelRatio||1,Z.maxDpr,Math.max(1,ve));T.setPixelRatio(fe),T.setSize(h,C,!1),W.applyCameraForLook(u.current,h/C,f,k),X.setSize(h,C,fe)}});Q.observe(y);const te=D=>{D.preventDefault(),c(!0),S.current?.(!0)};T.domElement.addEventListener("webglcontextlost",te);let re=0,v=performance.now(),z=0,pe=v;const $=!!M.current,he=D=>{const se=Ot((D-v)/1e3,.001,.05);if(v=D,!$&&b.current){z++;const Z=D-pe;if(Z>=500){const ve=z*1e3/Z;b.current(Math.round(ve)),z=0,pe=D}}const h=1-Math.exp(-se*3);f+=(ee-f)*h,k+=(ae-k)*h;const C=o.current;C&&(W.update(u.current,C,O/_,f,k),p.current&&d.current&&W.projectAnchors(u.current,d.current.current),X.render(W.scene,W.camera))};M.current&&(M.current.current=he);const ge=D=>{re=requestAnimationFrame(ge),he(D)};return $||(re=requestAnimationFrame(ge)),()=>{A.current=null,V.current=null,M.current&&M.current.current===he&&(M.current.current=null),re&&cancelAnimationFrame(re),window.removeEventListener("pointermove",q),Q.disconnect(),T.domElement.removeEventListener("webglcontextlost",te),X.dispose(),W.dispose(),T.dispose(),T.domElement.parentNode===y&&y.removeChild(T.domElement)}},[]),w?null:Ro.jsx("div",{ref:m,className:"pointer-events-none absolute inset-0 z-10 w-full h-full","aria-label":"Chamber I Smoked Blown-Glass and Molten-Gold 3D Biofeedback Visualizer"})});export{ma as AlienHorizonGlass3D,ma as default};
