import{R as Ao,r as Ie,j as Ro}from"./vendor-react-BZbkVuWJ.js";import{t as Ut,s as It,aa as _t,a8 as ho,C as ue,X as ze,Y as Po,_ as Wt,G as Ke,B as Qe,d as Te,L as xt,A as Ee,c as yt,l as vo,V as E,x as Bo,K as To,H as ko,J as Jt,i as $t,a as ce,b as fo,e as go,a1 as Ye,ab as Io,a7 as eo,a6 as to,S as jt,a0 as at,D as vt,m as wt,ac as Go,h as Pt,k as zo,P as Fo,$ as Lo,g as Eo,Z as Xt,Q as No,W as Vo,v as Oo}from"./vendor-three-PbcSoOcS.js";import{d as Ho}from"./ThreeStage-xu7F3BAA.js";import{D as wo,a as Do,c as Uo,s as oo,i as _o}from"./index-BoRvQ1Ed.js";import{F as Wo}from"./fastHdrBloom-BfL56xOY.js";import"./vendor-icons-Bd1dPZvA.js";function Bt(t){const o=t?.causticTint??new ue(679592);return new ze({uniforms:{uCausticTint:{value:o},uCausticStrength:{value:t?.causticStrength??.34},uBaseAlpha:{value:t?.baseAlpha??.03},uRimBoost:{value:t?.rimBoost??1},uStripBoost:{value:t?.stripBoost??1},uGoldMix:{value:0},uPulse:{value:.4}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1,side:Wt})}function Tt(t){const o=new ue(t?.tintHex??730437);return new ze({uniforms:{uTint:{value:o},uOpacity:{value:t?.opacity??.5}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1,side:Po})}function Nt(t,o=.25){return new ze({uniforms:{uAccent:{value:new ue(t)},uAccentStr:{value:o}},vertexShader:`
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
    `,transparent:!0,depthWrite:!0})}function Mt(t){const o=t?.palette==="sapphire"?1:t?.palette==="dual"?2:0;return new ze({uniforms:{uPaletteMode:{value:o},uTime:{value:0},uPulse:{value:.45},uHdrScale:{value:t?.hdrScale??1},uFadeEnds:{value:t?.fadeEnds?1:0},uCometMode:{value:t?.cometMode?1:0},uCometSharpness:{value:t?.cometSharpness??2.6},uCometFloor:{value:t?.cometBaseFloor??.04},uHeadU:{value:0},uMaskStart:{value:0},uMaskEnd:{value:1},uRingBands:{value:t?.ringBands?1:0},uGoldBlend:{value:t?.palette==="sapphire"?0:1},uReward:{value:0},uUseHistoryTex:{value:0},uHistoryTex:{value:it()}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1,side:Wt})}function ot(t,o=2.65){return new ze({uniforms:{uIsGold:{value:t?1:0},uTime:{value:0},uHdr:{value:o}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1,blending:Ee,side:Wt})}function ao(t){return new ze({uniforms:{uIsGold:{value:t?1:0},uTime:{value:0},uPulse:{value:.45},uEnergy:{value:.85}},vertexShader:`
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
    `,transparent:!0,depthWrite:!0,side:vo})}function jo(){return new ze({uniforms:{uTime:{value:0},uEnergy:{value:.12},uFreqSeed:{value:1}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1})}function Xo(){return new ze({uniforms:{uFlowZ:{value:0},uBreath:{value:.55},uPulse:{value:.45},uCoherence:{value:.85},uReward:{value:0}},vertexShader:`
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
    `,transparent:!0,depthWrite:!0,side:vo})}function qo(){return new ze({uniforms:{uFlowZ:{value:0},uCoherence:{value:.85}},vertexShader:`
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
    `})}function it(){const t=new Uint8Array([255,245,220,255]),o=new _t(t,1,1,ho);return o.needsUpdate=!0,o}function Zo(t="#fffef6",o="#f59e0b",e=512,r=1){if(typeof document>"u")return it();const s=document.createElement("canvas"),n=s.getContext("2d");if(!n)return it();s.width=e,s.height=e;const a=e*.5;n.clearRect(0,0,e,e),n.globalCompositeOperation="lighter";const l=n.createRadialGradient(a,a,0,a,a,a*.22);l.addColorStop(0,"rgba(255, 253, 240, 0.86)"),l.addColorStop(.24,"rgba(251, 191, 36, 0.26)"),l.addColorStop(.68,"rgba(180, 83, 9, 0.03)"),l.addColorStop(1,"rgba(0, 0, 0, 0)"),n.fillStyle=l,n.fillRect(0,0,e,e);const i=(c,u,d,p)=>{n.save(),n.translate(a,a),n.rotate(c);const B=n.createLinearGradient(-u,0,u,0);B.addColorStop(0,"rgba(251,191,36,0)"),B.addColorStop(.22,`${o}42`),B.addColorStop(.45,`${t}f8`),B.addColorStop(.5,"#ffffff"),B.addColorStop(.55,`${t}f8`),B.addColorStop(.78,`${o}42`),B.addColorStop(1,"rgba(251,191,36,0)"),n.fillStyle=B,n.globalAlpha=p,n.beginPath(),n.moveTo(-u,0),n.quadraticCurveTo(0,-d,u,0),n.quadraticCurveTo(0,d,-u,0),n.closePath(),n.fill(),n.restore()};i(0,a*.99,e*.0075,1),i(Math.PI*.5,a*.99*r,e*.0075,1),i(0,a*.54,e*.016,.42),i(Math.PI*.5,a*.54*r,e*.016,.42);const m=n.createRadialGradient(a,a,0,a,a,e*.044);m.addColorStop(0,"#ffffff"),m.addColorStop(.45,t),m.addColorStop(1,"rgba(251, 191, 36, 0)"),n.fillStyle=m,n.fillRect(0,0,e,e);const x=new Ut(s);return x.colorSpace=It,x.needsUpdate=!0,x}function Yo(t=512){if(typeof document>"u")return it();const o=document.createElement("canvas"),e=o.getContext("2d");if(!e)return it();o.width=t,o.height=t;const r=t*.5;e.clearRect(0,0,t,t),e.globalCompositeOperation="lighter";const s=e.createRadialGradient(r,r,0,r,r,r*.48);s.addColorStop(0,"rgba(255, 252, 236, 0.92)"),s.addColorStop(.28,"rgba(254, 240, 178, 0.36)"),s.addColorStop(.65,"rgba(245, 198, 92, 0.08)"),s.addColorStop(1,"rgba(0,0,0,0)"),e.fillStyle=s,e.fillRect(0,0,t,t);const n=e.createLinearGradient(r,0,r,t);n.addColorStop(0,"rgba(254,243,199,0)"),n.addColorStop(.22,"rgba(254,240,168,0.42)"),n.addColorStop(.46,"rgba(255,253,245,0.96)"),n.addColorStop(.5,"#ffffff"),n.addColorStop(.54,"rgba(255,253,245,0.96)"),n.addColorStop(.78,"rgba(254,240,168,0.42)"),n.addColorStop(1,"rgba(254,243,199,0)"),e.fillStyle=n,e.beginPath(),e.moveTo(r,0),e.quadraticCurveTo(r+t*.022,r,r,t),e.quadraticCurveTo(r-t*.022,r,r,0),e.closePath(),e.fill();const a=new Ut(o);return a.colorSpace=It,a.needsUpdate=!0,a}function ro(t,o,e=256){if(typeof document>"u")return it();const r=document.createElement("canvas"),s=r.getContext("2d");if(!s)return it();r.width=e,r.height=e;const n=e*.5,a=s.createRadialGradient(n,n,0,n,n,n);a.addColorStop(0,t),a.addColorStop(.3,o),a.addColorStop(1,"rgba(0,0,0,0)"),s.fillStyle=a,s.fillRect(0,0,e,e);const l=new Ut(r);return l.colorSpace=It,l.needsUpdate=!0,l}function qt(t,o,e,r=128,s=0){const n=new Ke,a=new ue(o);for(let l=0;l<t.length;l++){const i=t[l],m=e[l]??.25,x=new Float32Array((r+1)*3),c=new Float32Array((r+1)*3);for(let p=0;p<=r;p++){const B=p/r*Math.PI*2,N=Math.cos(B)*i,A=Math.sin(B)*i;x[p*3]=N,x[p*3+1]=A,x[p*3+2]=0;let V=1;if(s>0){const b=Math.abs(A)/s;V=Math.max(0,1-Math.pow(b,1.8))}c[p*3]=V,c[p*3+1]=V,c[p*3+2]=V}const u=new Qe;u.setAttribute("position",new Te(x,3)),u.setAttribute("color",new Te(c,3));const d=new xt({color:a,vertexColors:!0,transparent:!0,opacity:m,blending:Ee,depthWrite:!1});n.add(new yt(u,d))}return n}function xo(t,o=!1){return new ze({uniforms:{uIsGold:{value:1},uIncandescent:{value:o?1:0},uPulse:{value:.45},uGoldBlend:{value:1}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1})}function no(t){return new ze({uniforms:{uIsInner:{value:t?1:0},uAngle:{value:Math.PI*.5},uGoldBlend:{value:0},uLock:{value:0},uPulse:{value:.35}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1})}function Ko(t=3.2){return new ze({uniforms:{uHalfSize:{value:t},uBreathAng:{value:Math.PI*.5},uHrAng:{value:Math.PI*.25},uPhaseErr:{value:-.75},uGoldBlend:{value:0},uLock:{value:0},uReward:{value:0},uPulse:{value:.35}},vertexShader:`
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
    `,transparent:!0,depthWrite:!1})}const g=(t,o,e)=>t<o?o:t>e?e:t,Ve=(t,o,e)=>{const r=g((e-t)/Math.max(1e-6,o-t),0,1);return r*r*(3-2*r)};function Qo(){let t=null,o=-1;return e=>{const r=e.clockSec??e.nowSec;if(e===t&&r===o)return{dt:0,reset:!1};const s=r-o,n=t===null||s<=0||s>.25;return t=e,o=r,{dt:n?0:s,reset:n}}}function bt(){const t=Qo();let o=0,e=0,r=0;return s=>{const{dt:n,reset:a}=t(s),l=g(Math.max(s.mayerLock,s.coherence),0,1),i=Ve(.24,.84,l),m=Ve(.68,.9,l),x=g(.76+Math.min(.24,(s.streakCount||0)*.04),.76,1),c=m*x;if(a)o=l,e=i,r=c;else if(n>0){o+=(l-o)*(1-Math.exp(-n*3.2)),e+=(i-e)*(1-Math.exp(-n*2.8));const u=c>r?2.2:1.8;r+=(c-r)*(1-Math.exp(-n*u))}return{dt:n,reset:a,lock:o,goldBlend:e,accomplished:Ve(.68,.9,o),reward:r}}}function Gt(){let t=null,o=null,e=0,r=0,s=65,n=6,a=0,l=0;const i=x=>{if(!t||e<2)return 0;const c=g(x,0,1);if(e===2){const p=t[0]*(1-c)+t[1]*c;return oo(p,s,n)}const u=(1-c)*(e-2);let d;if(u<=r&&r>1e-5){const p=u/r;d=t[e-1]*(1-p)+t[e-2]*p}else{const p=g(e-2-(u-r),0,e-2),B=Math.floor(p),N=Math.min(e-1,B+1),A=p-B;d=t[B]*(1-A)+t[N]*A}return oo(d,s,n)};return{update:(x,c,u,d)=>{if(!x||x.length<4){e=0,a=0,l=0;return}const p=x.length;e=p,r=g(c??0,0,.999),(!t||t.length!==p)&&(t=new Float64Array(p),o=new Float64Array(p));for(let S=0;S<p;S++)t[S]=x[S];for(let S=0;S<2;S++){for(let M=0;M<p;M++){const y=Math.min(3,M,p-1-M);if(y<=0){o[M]=t[M];continue}let I=0,T=0;for(let O=-y;O<=y;O++){const U=y+1-Math.abs(O);I+=t[M+O]*U,T+=U}o[M]=I/T}t.set(o)}const B=Math.max(0,p-Math.max(16,Math.round(p*.42)));let N=t[B],A=t[B];for(let S=B+1;S<p;S++){const M=t[S];M<N&&(N=M),M>A&&(A=M)}const V=.5*(N+A),b=g(.5*(A-N),4.5,22);if(d)s=V,n=b;else if(u>0){const S=1-Math.exp(-u*2.4),M=b>n?1-Math.exp(-u*12):1-Math.exp(-u*2.2);s+=(V-s)*S,n+=(b-n)*M}a=i(1),l=g((i(1)-i(.95))*2.6,-1.5,1.5)},sampleNorm:i,get len(){return e},get range(){return n},get mean(){return s},get curNorm(){return a},get slope(){return l}}}new E;const Ct=new E;new E;const Le=new E,At=new E,Ge=new E,lt=new E,Vt=new E,so=new No,Ot=new E,lo=new E,io=new E;let co=0,Zt=new Float32Array(0),Yt=new Float32Array(0),Kt=new Float32Array(0);const uo=new Map;function Jo(t){let o=uo.get(t);if(o)return o;const e=t+1,r=new Float32Array(e),s=new Float32Array(e);for(let n=0;n<e;n++){const a=n/t*Math.PI*2;r[n]=Math.cos(a),s[n]=Math.sin(a)}return o={cos:r,sin:s},uo.set(t,o),o}function $o(t){co>=t||(co=t,Zt=new Float32Array(t),Yt=new Float32Array(t),Kt=new Float32Array(t))}function Ne(t,o){const e=o+1,r=(t+1)*e,s=new Float32Array(r*3),n=new Float32Array(r*3),a=new Float32Array(r*2),l=[];for(let m=0;m<=t;m++){const x=m/t;for(let c=0;c<e;c++){const u=(m*e+c)*2;a[u]=x,a[u+1]=c/o}if(m<t){const c=m*e,u=(m+1)*e;for(let d=0;d<o;d++)l.push(c+d,u+d,c+d+1,c+d+1,u+d,u+d+1)}}const i=new Qe;return i.setAttribute("position",new Te(s,3).setUsage(vt)),i.setAttribute("normal",new Te(n,3).setUsage(vt)),i.setAttribute("uv",new Te(a,2)),i.setIndex(l),i.boundingSphere=new Xt(new E(0,0,0),40),i}function Qt(t,o,e,r=!1){$o((t+1)*3);const s=Zt,n=Yt,a=Kt;for(let i=0;i<=t;i++){e(i/t,Ct);const m=i*3;s[m]=Ct.x,s[m+1]=Ct.y,s[m+2]=Ct.z}for(let i=0;i<=t;i++){const m=i===0?o?t-1:0:i-1,x=i===t?o?1:t:i+1,c=m*3,u=x*3;if(Le.set(s[u]-s[c],s[u+1]-s[c+1],s[u+2]-s[c+2]),Le.lengthSq()<1e-10?Le.set(1,0,0):Le.normalize(),i===0)r?(Ge.set(0,1,0),Math.abs(Le.dot(Ge))>.92&&Ge.set(0,0,1)):(Ge.set(0,0,1),Math.abs(Le.dot(Ge))>.92&&Ge.set(0,1,0)),lt.crossVectors(Le,Ge).normalize(),Ge.crossVectors(lt,Le).normalize(),Ot.copy(Ge),At.copy(Le);else{Vt.crossVectors(At,Le);const p=Vt.length();if(p>1e-6){const B=g(At.dot(Le),-1,1);so.setFromAxisAngle(Vt.divideScalar(p),Math.acos(B)),Ge.applyQuaternion(so).normalize()}lt.crossVectors(Le,Ge).normalize(),Ge.crossVectors(lt,Le).normalize(),At.copy(Le)}const d=i*3;n[d]=Ge.x,n[d+1]=Ge.y,n[d+2]=Ge.z,a[d]=lt.x,a[d+1]=lt.y,a[d+2]=lt.z}let l=0;if(o){const i=t*3;lo.set(n[i],n[i+1],n[i+2]),io.set(a[i],a[i+1],a[i+2]);const m=g(lo.dot(Ot),-1,1),x=io.dot(Ot);l=Math.atan2(x,m)}return l}function kt(t,o,e,r,s,n,a=1,l=1){const i=t.getAttribute("position"),m=t.getAttribute("normal"),x=i.array,c=m.array,u=e+1,d=Zt,p=Yt,B=Kt,N=Jo(e),A=N.cos,V=N.sin;for(let b=0;b<=o;b++){const S=b/o,M=n(S),y=b*3,I=d[y],T=d[y+1],O=d[y+2];let U=p[y],X=p[y+1],K=p[y+2],$=B[y],me=B[y+1],se=B[y+2];if(r&&Math.abs(s)>1e-5){const f=s*S,R=Math.cos(f),q=Math.sin(f),J=U*R+$*q,te=X*R+me*q,oe=K*R+se*q,v=-U*q+$*R,L=-X*q+me*R,le=-K*q+se*R;U=J,X=te,K=oe,$=v,me=L,se=le}const ee=b*u;for(let f=0;f<u;f++){const R=A[f]*l,q=V[f]*a,J=$*R+U*q,te=me*R+X*q,oe=se*R+K*q,v=(ee+f)*3;x[v]=I+J*M,x[v+1]=T+te*M,x[v+2]=O+oe*M;const L=1/Math.max(1e-6,Math.hypot(J,te,oe));c[v]=J*L,c[v+1]=te*L,c[v+2]=oe*L}}i.needsUpdate=!0,m.needsUpdate=!0}function Dt(t,o,e,r,s,n,a=1,l=1,i=!1){const m=Qt(o,r,s,i);kt(t,o,e,r,m,n,a,l)}function ea(t,o){const e=new Ke,r=148,s=30,n=bt();let a={...wo};const l=160,i=new Float32Array(l),m=new Uint8Array(l*4),x=new _t(m,l,1,ho,Io);x.minFilter=eo,x.magFilter=eo,x.wrapS=to,x.wrapT=to;let c=0;const u=new Float32Array(r+1),d=new Float32Array(r+1);let p=!1;const B=Ne(r,s),N=Ne(r,16),A=Tt({tintHex:799848,opacity:a.glassBackOpacity}),V=Bt({causticTint:new ue(10108934),causticStrength:a.glassCausticStrength,baseAlpha:a.glassBaseAlpha,rimBoost:a.glassRimIntensity,stripBoost:a.glassStripIntensity});V.uniforms.uGoldMix.value=.5;const b=Mt({palette:"gold",hdrScale:a.coreHdrScale,fadeEnds:!1,cometMode:!1});b.uniforms.uMaskStart.value=0,b.uniforms.uMaskEnd.value=1,b.uniforms.uUseHistoryTex.value=1,b.uniforms.uHistoryTex.value=x;const S=new ce(B,A);S.renderOrder=1;const M=new ce(N,b);M.renderOrder=3;const y=new ce(B,V);y.renderOrder=6,e.add(S,M,y);const I=xo(!0,!0),T=new ce(new jt(1,22,16),I);T.scale.setScalar(a.orbRadius),T.renderOrder=7,e.add(T);const O=new Ke,U=[],X=Uo(),K=128,$=new Float32Array((K+1)*3);for(let z=0;z<=K;z++){const H=z/K*Math.PI*2;$[z*3]=Math.cos(H),$[z*3+1]=Math.sin(H),$[z*3+2]=0}const me=5;for(let z=0;z<me;z++){const H=new Qe;H.setAttribute("position",new Te($.slice(),3));const D=new xt({color:13935688,transparent:!0,opacity:.25,blending:Ee,depthWrite:!1}),be=new yt(H,D);be.position.z=.08,O.add(be),U.push({line:be,mat:D,phaseOff:z/me})}const se=new at({map:o,color:16639626,transparent:!0,opacity:0,blending:Ee,depthWrite:!1}),ee=new Ye(se);ee.position.z=.12,ee.scale.set(2.8,2.8,1),O.add(ee);const f=new at({map:t,color:16777215,transparent:!0,opacity:1,blending:Ee,depthWrite:!1}),R=new Ye(f);R.position.z=.18,R.scale.set(3.25,3.45,1),O.add(R),e.add(O);const q=new ue(799848),J=new ue(3807235),te=new ue(3718648),oe=new ue(13935688),v=new ue(12248829),L=new ue(16777215),le=38,ae=new Float32Array(le*2*3),pe=new Qe;pe.setAttribute("position",new Te(ae,3).setUsage(vt));const Me=new xt({color:10859772,transparent:!0,opacity:a.dashOpacity,blending:Ee,depthWrite:!1}),_=new fo(pe,Me);_.renderOrder=4,e.add(_);const re=Gt();let h=56,P=0,Z=0;const de={future_arc:new E(3.4,0,.02),hr_scattered:new E(-1.8,0,0),now_star:new E(2.18,0,.18),past_gold:new E(.7,0,0)},ie=new E,he=new E;return{group:e,update:(z,H=5.5)=>{const{dt:D,reset:be,goldBlend:ve,reward:we}=n(z),Xe=60/g(z.breathRateBpm||5.5,4,12),w=Xe*g(a.waveCycles,1.2,3.6),Q=g(z.rmssd||56,15,110);be?h=Q:D>0&&(h+=(Q-h)*(1-Math.exp(-D*2.5)));const ye=-6.35,ne=Math.min(2.18,Math.max(.85,H*.44)),Se=Math.max(ne+1.8,Math.min(6.35,H*.96)),xe=12.7,Pe=1.24*g(a.waveAmplitude,.4,1.75)*(.86+.16*g(h/70,.3,1.1)),C=F=>{const j=(F-ne)/xe*w,fe=z.breathPhaseRad+j/Xe*Math.PI*2;return-Math.cos(fe)*Pe};re.update(z.waveformSmooth,z.hrScrollFrac,D,be);const W=a.historySpeed>=.02;b.uniforms.uUseHistoryTex.value=W?1:0;const ge=w*((ne-ye)/xe),Be=Math.max(.02,ge/l);if(be)i.fill(ve),c=0;else if(D>0&&W){c+=D*g(a.historySpeed,.02,2.5);const F=Math.min(l,Math.floor(c/Be));if(F>0)if(c-=F*Be,F>=l)i.fill(ve);else{i.copyWithin(0,F);for(let j=l-F;j<l;j++)i[j]=ve}i[l-1]=ve,i[l-2]=i[l-2]*.5+ve*.5}for(let F=0;F<l;F++){const j=Math.round(g(i[F],0,1)*255),fe=F*4;m[fe]=j,m[fe+1]=j,m[fe+2]=j,m[fe+3]=255}x.needsUpdate=!0;const Oe=ne-ye,He=Do(ve,Oe,g(a.scatteredDrift,0,1));be||!p?P=He:D>0&&(P+=(He-P)*(1-Math.exp(-D*2.4)));const qe=ne-P,_e=Math.max(4,z.waveformSpanSec||Xe*2.6),Ze=re.len>2?_e*((re.len-2)/re.len):_e,rt=Oe/xe*w,$e=F=>{const j=(1-F)*rt,fe=g(1-j/Math.max(1,Ze),0,1);return re.sampleNorm(fe)*Pe},ct=C(ne),ut=g(a.hrFluidity,0,1);for(let F=0;F<=r;F++)d[F]=$e(F/r);if(ut>.2){const F=g((ut-.2)/.8,0,1)*.55;u[0]=d[0],u[r]=d[r];for(let j=1;j<r;j++){const fe=.25*d[j-1]+.5*d[j]+.25*d[j+1];u[j]=d[j]*(1-F)+fe*F}}else u.set(d);p=!0;const et=(F,j)=>{const fe=g(F,0,1),je=qe-(1-fe)*Oe,De=fe*r,Fe=Math.floor(De),ht=Math.min(r,Fe+1),Ae=De-Fe,Ft=u[Fe]*(1-Ae)+u[ht]*Ae,Lt=Math.sin(fe*Math.PI*2+.4)*g(a.depthSwing,0,.6)*(1-Math.pow(fe,3.5));j.set(je,Ft,Lt)},dt=F=>{const j=g(F,0,1),fe=Ve(0,.08,j),je=g(1-a.starTaperSpan,.08,.96),De=1-Ve(je,1,j),Fe=Math.pow(g(De,0,1),g(a.starTaperCurve,.4,3.2)),ht=g(a.tubeTaper,0,1),Ae=1-ht+ht*Math.sin(j*Math.PI);return Math.max(.006,a.tubeTipRadius+a.tubeRadius*Ae*fe*Fe)},St=g(a.tubeOvalRatio,.6,1.8),ft=1/Math.sqrt(St),nt=Math.sqrt(St),st=Qt(r,!1,et,!1);kt(B,r,s,!1,st,dt,ft,nt),kt(N,r,16,!1,st,F=>Math.max(.005,dt(F)*g(a.coreRatio,.06,.92)),ft,nt*.92),b.uniforms.uTime.value=z.nowSec,b.uniforms.uPulse.value=z.beatPulse,b.uniforms.uGoldBlend.value=ve,b.uniforms.uReward.value=we,b.uniforms.uHdrScale.value=a.coreHdrScale,V.uniforms.uPulse.value=z.beatPulse,V.uniforms.uGoldMix.value=.04+ve*.72+we*.2,V.uniforms.uRimBoost.value=a.glassRimIntensity,V.uniforms.uStripBoost.value=a.glassStripIntensity,V.uniforms.uCausticStrength.value=a.glassCausticStrength,V.uniforms.uBaseAlpha.value=a.glassBaseAlpha,A.uniforms.uTint.value.copy(q).lerp(J,ve),A.uniforms.uOpacity.value=a.glassBackOpacity,et(1,he),T.visible=a.orbRadius>=.005,T.position.set(he.x,he.y,.1),T.scale.setScalar(Math.max(.005,a.orbRadius)*(1+z.beatPulse*.18+we*.12)),I.uniforms.uGoldBlend.value=ve,I.uniforms.uPulse.value=z.beatPulse,O.position.set(ne,ct,0);const mt=(1.55+ve*1.65+we*.65+z.beatPulse*(.28+we*.32))*g(a.starScale,.2,2.5);R.scale.set(mt,mt*1.12,1),f.opacity=.28+ve*.62+we*.1,f.color.copy(v).lerp(L,ve);const pt=(1.8+we*2.4+z.beatPulse*.45*we)*g(a.starScale,.35,2.2);ee.scale.set(pt,pt,1),se.opacity=g(we*(.28+z.beatPulse*.18)*a.starHaloOpacity,0,1);const zt=X(z.nowSec,(.3+ve*.26+we*.1)*g(a.ringSpeed,.15,2.8));for(let F=0;F<U.length;F++){const j=U[F],fe=(zt+j.phaseOff)%1,je=.22+fe*(.55+ve*.68+we*.38);j.line.scale.setScalar(je);const De=Math.sin(fe*Math.PI)*(1-fe*.38);j.mat.opacity=g(De*(.02+ve*.36+we*.24+z.beatPulse*.12*we)*a.ringOpacity,0,1),j.mat.color.copy(te).lerp(oe,ve)}_.visible=a.dashOpacity>.005,Me.opacity=g(a.dashOpacity,0,1);const k=pe.getAttribute("position"),G=k.array,Y=Se-ne,Ce=xe/Math.max(4,w)/Math.max(.5,Y)*le;be?Z=0:D>0&&(Z=(Z+D*Ce)%1);for(let F=0;F<le;F++){const j=g((F-Z)/le,0,1),fe=g((F-Z+.52)/le,0,1),je=ne+j*Y,De=ne+fe*Y,Fe=F*6;G[Fe]=je,G[Fe+1]=C(je),G[Fe+2]=.02,G[Fe+3]=De,G[Fe+4]=C(De),G[Fe+5]=.02}k.needsUpdate=!0;const ke=g(ne+Y*.52,ne+.4,Se-.25);de.future_arc.set(ke,C(ke),.02);const We=Math.max(ye+.8,-Math.min(2.1,H*.45)),tt=g((We-ye)/(ne-ye),.35,.82);et(tt,ie),de.hr_scattered.copy(ie),de.now_star.set(ne,ct,.18);const Ue=g(ne-Math.min(1.6,H*.35),-H*.3,ne-.45),gt=g((Ue-ye)/(ne-ye),.65,.93);et(gt,ie),de.past_gold.copy(ie)},anchors:de,setTuning:z=>{a=z}}}function ta(t,o,e){const r=new Ke,s=1.94,n=.4,a=1.02,l=.3,i=[2.36,2.55,2.75,2.96,3.18,3.41,3.65,3.9,4.16],m=[.38,.31,.25,.2,.16,.12,.09,.06,.04],x=qt(i,13935688,m,160);x.position.z=-.25,r.add(x);const c=x.children.map(h=>h.material),u=bt(),d=new ue(6583435),p=new ue(16103746),B=new ue(331292),N=new ue(6037762),A=new wt(s,n,44,150),V=new wt(s,n*.44,28,150),b=Tt({tintHex:734826,opacity:.56}),S=Mt({palette:"sapphire",hdrScale:1.32,cometMode:!0,cometSharpness:3.4,cometBaseFloor:0,ringBands:!0}),M=Bt({causticTint:new ue(814264),causticStrength:.36,baseAlpha:.025,rimBoost:1.18,stripBoost:1.25}),y=new ce(A,b);y.renderOrder=1;const I=new ce(V,S);I.renderOrder=2;const T=new ce(A,M);T.renderOrder=5,r.add(y,I,T);const O=new wt(a,l,40,128),U=new wt(a,l*.46,26,128),X=Tt({tintHex:4332035,opacity:.58}),K=Mt({palette:"gold",hdrScale:1.38,cometMode:!0,cometSharpness:2.5,cometBaseFloor:.03,ringBands:!0}),$=Bt({causticTint:new ue(10108934),causticStrength:.48,baseAlpha:.025,rimBoost:1.14,stripBoost:1.22});$.uniforms.uGoldMix.value=.86;const me=new ce(O,X);me.renderOrder=1;const se=new ce(U,K);se.renderOrder=2;const ee=new ce(O,$);ee.renderOrder=5,r.add(me,se,ee);const f=Ko(3.2),R=new ce(new Go(.55,2.56,96,1),f);R.position.z=.08,R.renderOrder=6,r.add(R);const q=no(!1),J=new ce(new Pt(.78,.78),q);J.renderOrder=8;const te=no(!0),oe=new ce(new Pt(.58,.58),te);oe.renderOrder=8,r.add(J,oe);const v=new E,L=new E,le=new E,ae=Gt();let pe=-.72,Me=0;const _={ib_breath_pearl:new E(0,-s,.28),ib_hr_pearl:new E(0,-a,.28),ib_bridge:new E(0,-2.96*.5,.14),ib_halo_rings:new E(0,2.75,-.25)};return{group:r,update:h=>{const{dt:P,reset:Z,lock:de,goldBlend:ie,reward:he}=u(h),Re=-Math.PI*.5-h.breathPhaseRad;ae.update(h.waveformSmooth,h.hrScrollFrac,P,Z);const z=Math.pow(1-de,1.25);let H=-.86*z;if(ae.len>=12){const C=Math.atan2(ae.slope,-ae.curNorm),W=-Math.PI*.5-C,ge=Math.atan2(Math.sin(W-Re),Math.cos(W-Re));H=(-.86-.24*Math.sin(ge*.7)+.14*Math.sin(h.nowSec*.55))*z}if(Z)pe=H;else if(P>0){const C=Math.atan2(Math.sin(H-pe),Math.cos(H-pe));pe+=C*(1-Math.exp(-P*4.4))}const D=Re+pe,be=Math.cos(Re)*s,ve=Math.sin(Re)*s,we=Math.cos(D)*a,Je=Math.sin(D)*a;L.set(be,ve,.28),v.set(we,Je,.28),J.position.copy(L),oe.position.copy(v),J.scale.setScalar(1+h.breathVal*.025),oe.scale.setScalar(1+h.beatPulse*.028);const Xe=Math.atan2(Math.sin(D-Re),Math.cos(D-Re)),w=g(Math.cos(Xe),0,1),Q=Math.pow(w,8)*Ve(.76,.96,w),ye=g(Q*Ve(.32,.86,de),0,1);if(Z)Me=ye;else if(P>0){const C=1-Math.exp(-P*5.5);Me+=(ye-Me)*C}const ne=Me,Se=g(ie*.62+ne*.45,0,1);le.addVectors(v,L).multiplyScalar(.5),f.uniforms.uBreathAng.value=Re,f.uniforms.uHrAng.value=D,f.uniforms.uPhaseErr.value=Xe,f.uniforms.uGoldBlend.value=ie,f.uniforms.uLock.value=ne,f.uniforms.uReward.value=he,f.uniforms.uPulse.value=h.beatPulse,q.uniforms.uAngle.value=Re,q.uniforms.uLock.value=ne,q.uniforms.uPulse.value=h.beatPulse,te.uniforms.uAngle.value=D,te.uniforms.uGoldBlend.value=Se,te.uniforms.uLock.value=ne,te.uniforms.uPulse.value=h.beatPulse;const xe=C=>(C/(Math.PI*2)%1+1)%1;S.uniforms.uHeadU.value=xe(Re+.16),S.uniforms.uTime.value=h.nowSec,S.uniforms.uPulse.value=h.beatPulse,S.uniforms.uReward.value=he*.25,M.uniforms.uPulse.value=h.beatPulse,M.uniforms.uGoldMix.value=ie*.08+he*.12,K.uniforms.uHeadU.value=xe(D+.22),K.uniforms.uTime.value=h.nowSec,K.uniforms.uPulse.value=h.beatPulse,K.uniforms.uGoldBlend.value=ie,K.uniforms.uReward.value=he,K.uniforms.uHdrScale.value=.12+ie*.86+he*.22,$.uniforms.uPulse.value=h.beatPulse,$.uniforms.uGoldMix.value=ie*.94,$.uniforms.uCausticStrength.value=.14+ie*.36,X.uniforms.uTint.value.copy(B).lerp(N,ie);const Pe=(h.nowSec*.65%1+1)%1;for(let C=0;C<c.length;C++){const W=C/Math.max(1,c.length-1),ge=Math.abs(W-Pe),Be=Math.exp(-(ge*ge)*24)*he*(.55+h.beatPulse*.35);c[C].color.copy(d).lerp(p,ie),c[C].opacity=g(m[C]*(.48+ie*.56+he*.42)+Be*.26,.025,.88)}x.scale.setScalar(.97+h.breathVal*.04+he*.02),_.ib_breath_pearl.copy(L),_.ib_hr_pearl.copy(v),_.ib_bridge.copy(le)},anchors:_}}function mo(t,o){const e=o+1,r=(t+1)*e,s=new Float32Array(r*3),n=new Float32Array(r*3),a=new Float32Array(r*2),l=[];for(let m=0;m<=t;m++){const x=m/t;for(let c=0;c<e;c++){const u=(m*e+c)*2;a[u]=x,a[u+1]=c/o}if(m<t){const c=m*e,u=(m+1)*e;for(let d=0;d<o;d++)l.push(c+d,u+d,c+d+1,c+d+1,u+d,u+d+1)}}const i=new Qe;return i.setAttribute("position",new Te(s,3).setUsage(vt)),i.setAttribute("normal",new Te(n,3).setUsage(vt)),i.setAttribute("uv",new Te(a,2)),i.setIndex(l),i.boundingSphere=new Xt(new E(0,0,0),10),i}function po(t,o,e,r,s,n,a,l,i){const m=t.getAttribute("position"),x=t.getAttribute("normal"),c=m.array,u=x.array,d=e+1;for(let p=0;p<=o;p++){const B=p/o,N=n+B*(s-n),A=Math.pow(Math.sin(B*Math.PI),.68),V=Math.pow(Math.abs(Math.sin(B*Math.PI*3)),.62),b=a*A*(.24+.76*V),S=Math.sin(B*Math.PI*3+l*.3)*.055*A*i,M=i*(B*Math.PI*2.55+l),y=Math.cos(M),I=Math.sin(M),T=p*d;for(let O=0;O<d;O++){const U=O/e*2-1,X=U*b,$=(Math.sin(U*Math.PI*2.5)*.14+(1-U*U)*.4)*b,me=X*y-$*I,se=X*I+$*y,ee=(T+O)*3;c[ee]=r+S+me,c[ee+1]=N,c[ee+2]=se}}for(let p=0;p<=o;p++){const B=p>0?p-1:0,N=p<o?p+1:o;for(let A=0;A<d;A++){const V=A>0?A-1:0,b=A<e?A+1:e,S=(p*d+A)*3,M=(p*d+V)*3,y=(p*d+b)*3,I=(B*d+A)*3,T=(N*d+A)*3,O=c[y]-c[M],U=c[y+1]-c[M+1],X=c[y+2]-c[M+2],K=c[T]-c[I],$=c[T+1]-c[I+1],me=c[T+2]-c[I+2];let se=U*me-X*$,ee=X*K-O*me,f=O*$-U*K;const R=Math.hypot(se,ee,f);if(R>1e-8){const q=1/R;u[S]=se*q,u[S+1]=ee*q,u[S+2]=f*q}else u[S]=0,u[S+1]=0,u[S+2]=1}}m.needsUpdate=!0,x.needsUpdate=!0}function oa(t,o){const e=new Ke,r=12,s=7.1,n=5,a=6,l=v=>-s*.5+v/(r-1)*s,i=v=>{const L=v/(r-1)*2-1;return 2.18+L*L*.34},m=[],x=[];for(let v=0;v<15;v++){const L=v/14;m.push(.44+L*3.15),x.push(g((1-L*.88)*.42,.03,.42))}const c=qt(m,13935688,x,160,2.08);c.position.set(0,0,-.35),e.add(c);const u=c.children.map(v=>v.material),d=bt(),p=new ue(3718648),B=new ue(16103746),N=new xt({color:4674921,transparent:!0,opacity:.32,depthWrite:!1});for(const v of[1,-1]){const L=[];for(let le=0;le<=48;le++){const ae=le/48*2-1;L.push(new E(ae*s*.51,v*(2.18+ae*ae*.34),-.02))}e.add(new yt(new Qe().setFromPoints(L),N))}const A=[.04,.055,.07,.085,.095,.1,.115,.145,.185,.235,.295,.36],V=new jt(.132,24,20),b=Nt(1981023,.38),S=Nt(16096779,1.05),M=Nt(8246268,1.05),y=[];for(let v=0;v<r;v++){const L=l(v),le=i(v),ae=v===n,pe=v===a,Me=ae?S:pe?M:b,_=new ce(V,Me);_.position.set(L,le+.04,0),_.renderOrder=6;const re=new ce(V,Me);if(re.position.set(L,-le-.04,0),re.renderOrder=6,e.add(_,re),!ae&&!pe){const h=jo();h.uniforms.uFreqSeed.value=v+1;const P=new ce(new zo(.015,.015,le*2,8,72),h);P.position.set(L,0,0),P.renderOrder=3,e.add(P),y.push({mesh:P,mat:h,x:L,idx:v,targetHz:A[v]})}}const I=140,T=20,O=mo(I,T),U=ao(!0),X=new ce(O,U);X.renderOrder=5;const K=mo(I,T),$=ao(!1),me=new ce(K,$);me.renderOrder=5,e.add(X,me);const se=new Ye(new at({map:o,color:16774084,transparent:!0,opacity:.34,blending:Ee,depthWrite:!1}));se.scale.set(2.55,1.45,1),se.position.set(0,0,-.14),se.renderOrder=4;const ee=new Ye(new at({map:t,color:16777215,transparent:!0,opacity:.96,blending:Ee,depthWrite:!1}));ee.scale.set(1.25,3.85,1),ee.position.set(0,0,.25),ee.renderOrder=8,e.add(se,ee);const f=(v,L)=>{if(!v||v.length===0)return 0;let le=0,ae=1/0;for(let pe=0;pe<v.length;pe++){const Me=Math.abs(v[pe].f-L);Me<ae&&(ae=Me,le=v[pe].p)}return le},R=new Float64Array(r);let q=350,J=.5;const te={ic_outer_strings:new E(l(2),.35,0),ic_gold_pillar:new E(l(n),.15,.1),ic_kiss_blade:new E(0,0,.25),ic_acoustic_rings:new E(2.25,.85,-.35)};return{group:e,update:v=>{const{dt:L,reset:le,lock:ae,reward:pe}=d(v),Me=v.spectrum||[],_=g(v.breathRateBpm||5.5,4,10),re=g(_/60,.065,.14);let h=1e-4,P=1e-4;const Z=new Array(r);for(let C=0;C<r;C++){const W=Math.max(0,f(Me,A[C]));Z[C]=W,h+=W,W>P&&(P=W)}const de=Math.max(Z[n],f(Me,re)),ie=Math.max(Z[a],f(Me,re+.015)),he=Me.length>0&&h>1,Re=he?(de+ie)/h:ae,z=g(he?g(Re*2.15,0,1)*.55+ae*.45:ae,.06,1);if(le){for(let C=0;C<r;C++)R[C]=Z[C];q=P,J=z}else if(L>0){const C=1-Math.exp(-L*3),W=1-Math.exp(-L*2.5);for(let ge=0;ge<r;ge++)R[ge]+=(Z[ge]-R[ge])*C;q+=(P-q)*W,J+=(z-J)*C}const H=J,D=g(Math.max(pe*.85,Ve(.68,.92,H)),0,1),be=.88+v.breathVal*.24,ve=g((_-5.5)/1.5,-.25,.25),we=(.048+H*.285+D*.045+v.beatPulse*.024*H)*be*(1-ve*.16),Je=(.048+H*.285+D*.045+v.beatPulse*.024*H)*be*(1+ve*.16),Xe=l(n),w=l(a),Q=i(n),ye=i(a),ne=Math.sin(v.nowSec*.55)*(.2+(1-H)*.38)+(v.breathVal-.5)*.18;po(O,I,T,Xe,Q,-Q,we,ne,1),po(K,I,T,w,ye,-ye,Je,ne,-1),U.uniforms.uTime.value=v.nowSec,U.uniforms.uPulse.value=v.beatPulse,U.uniforms.uEnergy.value=g(H+D*.18,0,1.15),$.uniforms.uTime.value=v.nowSec,$.uniforms.uPulse.value=v.beatPulse,$.uniforms.uEnergy.value=g(H+D*.15,0,1.12);for(let C=0;C<y.length;C++){const W=y[C],ge=g(R[W.idx]/Math.max(q,350),0,1),Be=he?0:(1-H)*(.3+.22*Math.abs(Math.sin(v.nowSec*1.1+W.idx*1.1))),Oe=he?ge*(1.05-H*.72):Be,He=g(Oe*(1-D*.55),.02,1);W.mat.uniforms.uTime.value=v.nowSec,W.mat.uniforms.uEnergy.value=He;const qe=.85+He*.9;W.mesh.scale.set(qe,1,qe)}const Se=.32+H*.62+D*.26+v.beatPulse*.2*H;ee.scale.set(.68*Se,(3.25+v.breathVal*.7)*Se,1),ee.material.opacity=.05+H*.72+D*.16,se.material.opacity=.02+H*.2+D*.16+v.beatPulse*.08*H;const xe=(v.nowSec*.58%1+1)%1,Pe=Ve(.28,.82,H);for(let C=0;C<u.length;C++){const W=C/Math.max(1,u.length-1),ge=Math.abs(W-xe),Be=Math.exp(-(ge*ge)*28)*D*(.45+v.beatPulse*.3);u[C].color.copy(p).lerp(B,Pe),u[C].opacity=g(x[C]*(.24+Pe*.76+D*.45)+Be*.24,.012,.92)}c.scale.setScalar(.92+v.breathVal*.1+D*.04)},anchors:te}}function aa(t,o,e){const r=t*2,s=(o+1)*(e+1),n=r*s,a=new Float32Array(n*3),l=new Float32Array(n*2),i=new Float32Array(n),m=new Float32Array(n),x=[];let c=0;for(const d of[-1,1])for(let p=0;p<t;p++){const B=p/Math.max(1,t-1),N=c*s;for(let A=0;A<=o;A++){const V=A/o;for(let b=0;b<=e;b++){const S=b/e,M=N+A*(e+1)+b;l[M*2]=V,l[M*2+1]=S,i[M]=B,m[M]=d}if(A<o)for(let b=0;b<e;b++){const S=N+A*(e+1)+b,M=N+(A+1)*(e+1)+b,y=N+(A+1)*(e+1)+(b+1),I=N+A*(e+1)+(b+1);x.push(S,M,I,M,y,I)}}c++}const u=new Qe;return u.setAttribute("position",new Te(a,3)),u.setAttribute("uv",new Te(l,2)),u.setAttribute("aLayerIdx",new Te(i,1)),u.setAttribute("aSide",new Te(m,1)),u.setIndex(x),u.boundingSphere=new Xt(new E(0,1.5,-16),30),u}function ra(t,o){const e=new Ke,r=new Pt(34,42,4,4);r.rotateX(-Math.PI*.5),r.translate(0,0,-17.5);const s=qo(),n=new ce(r,s);n.renderOrder=1,e.add(n);const a=aa(14,136,12),l=Xo(),i=new ce(a,l);i.frustumCulled=!1,i.renderOrder=3,e.add(i);const m=95,x=new Float32Array(m*3);for(let f=0;f<m;f++){const R=Math.sin(f*12.9898)*43758.5453,q=Math.sin(f*78.233+1.3)*28461.123,J=R-Math.floor(R),te=q-Math.floor(q);x[f*3]=(J-.5)*44,x[f*3+1]=3.2+te*12.5,x[f*3+2]=-39.5}const c=new Qe;c.setAttribute("position",new Te(x,3));const u=new go(c,new Fo({color:9741240,size:.055,transparent:!0,opacity:.22,sizeAttenuation:!0,depthWrite:!1}));e.add(u);const d=new Ke;d.position.set(0,2.02,-31.5);const p=new Ye(new at({map:o,color:1981023,transparent:!0,opacity:.36,blending:Ee,depthWrite:!1}));p.scale.set(17.5,11.5,1),p.position.set(0,.25,-1.8),d.add(p);const B=new ce(new Lo(2.24,64),new Eo({color:66312}));B.position.z=-.05,B.renderOrder=2,d.add(B);const N=new ze({uniforms:{uPulse:{value:.45},uCoherence:{value:.85}},vertexShader:`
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
    `,transparent:!0}),A=new ce(new wt(2.28,.056,16,108),N);A.renderOrder=4,d.add(A);const V=new ze({uniforms:{uRadius:{value:.62},uColor:{value:new ue(16639626)},uOpacity:{value:.45}},vertexShader:`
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
    `,transparent:!0,blending:Ee,depthWrite:!1}),b=new ce(new Pt(9.6,9.6),V);b.position.z=.28,b.renderOrder=7,d.add(b);const S=new Ye(new at({map:t,color:16639626,transparent:!0,opacity:.36,blending:Ee,depthWrite:!1}));S.scale.set(8.2,8.2,1),S.position.z=-.15,d.add(S);const M=new Ye(new at({map:o,color:14412542,transparent:!0,opacity:.72,blending:Ee,depthWrite:!1}));M.scale.set(10.2,3.8,1),M.position.set(0,-1.72,.8),M.renderOrder=5,d.add(M),e.add(d);const y=152,I=[{geo:Ne(y,10),mat:ot(!0,2.75),mesh:null,lat:-.95,ph:0,y:.06,rad:.032},{geo:Ne(y,8),mat:ot(!0,2.1),mesh:null,lat:-.42,ph:1.2,y:.055,rad:.018},{geo:Ne(y,8),mat:ot(!0,1.65),mesh:null,lat:-.05,ph:2.5,y:.052,rad:.012},{geo:Ne(y,10),mat:ot(!1,2.85),mesh:null,lat:1,ph:2.1,y:.06,rad:.03},{geo:Ne(y,8),mat:ot(!1,2.15),mesh:null,lat:.48,ph:3.4,y:.055,rad:.018},{geo:Ne(y,8),mat:ot(!1,1.6),mesh:null,lat:.12,ph:4.7,y:.052,rad:.012},{geo:Ne(y,8),mat:ot(!0,.52),mesh:null,lat:-.68,ph:0,y:.012,rad:.095},{geo:Ne(y,8),mat:ot(!1,.48),mesh:null,lat:.72,ph:2.1,y:.012,rad:.095}];for(let f=0;f<I.length;f++){const R=new ce(I[f].geo,I[f].mat);R.renderOrder=f<6?6:2,I[f].mesh=R,e.add(R)}const T=f=>{for(let R=0;R<I.length;R++)f==="performance"?I[R].mesh.visible=R===0||R===1||R===3||R===4:f==="balanced"?I[R].mesh.visible=R<6:I[R].mesh.visible=!0},O=new ue(3718648),U=new ue(16639626),X=new ue(9684477),K=new ue(16708551),$=bt(),me=Gt(),se={id_eclipse_breath:new E(0,3.8,-31.2),id_river_stream:new E(0,.15,-7.5),id_canyon_strata:new E(-4.2,1.35,-10),id_golden_highway:new E(0,.18,-14)};return{group:e,update:f=>{const{dt:R,reset:q,lock:J,goldBlend:te,reward:oe}=$(f),v=f.nowSec*.82;me.update(f.waveformSmooth,f.hrScrollFrac,R,q),s.uniforms.uFlowZ.value=v,s.uniforms.uCoherence.value=J,l.uniforms.uFlowZ.value=v,l.uniforms.uBreath.value=f.breathVal,l.uniforms.uCoherence.value=J,l.uniforms.uPulse.value=f.beatPulse,l.uniforms.uReward.value=oe,N.uniforms.uPulse.value=f.beatPulse,N.uniforms.uCoherence.value=J;const L=S.material;L.opacity=.16+te*.24+oe*.28+f.beatPulse*.1,L.color.copy(O).lerp(U,te);const le=7.4+f.breathVal*1.6+oe*2.8;S.scale.set(le,le,1),V.uniforms.uRadius.value=.5+f.breathVal*.28,V.uniforms.uColor.value.copy(O).lerp(U,te),V.uniforms.uOpacity.value=.38+f.breathVal*.44+oe*.16,M.material.color.copy(X).lerp(K,te),d.position.y=1.92+f.breathVal*.26;const ae=h=>{const P=g((-h-2)/34,0,1),Z=g(P/.1,0,1)*(1-g((P-.78)/.22,0,1)),de=Z*Z*(3-2*Z);return Math.sin(h*.52+v*.85)*1.45*(.28+.72*(1-P))*(.45+.55*de)+Math.sin(h*.22+v*.32)*.55*(1-P)},pe=3.2,Me=-30.2,_=.16+(1-J)*.32-oe*.04,re=.025+(1-J)*.11;for(let h=0;h<I.length;h++){const P=I[h];if(!P.mesh.visible)continue;const Z=h>=6,de=h<3||h===6,ie=h===0||h===3?10:8;Dt(P.geo,y,ie,!1,(he,Re)=>{const z=pe+he*(Me-pe),H=ae(z),be=(me.len>4?me.sampleNorm(1-he):0)*(.36*(1-J)+.08)*(1-he*.65),ve=Math.sin(he*Math.PI*(6.5+(1-J)*4)-v*1.4+P.ph)*re,we=_*(1-he*.74);Re.set(H+P.lat*we+ve+be*(de?1:-.6),P.y,z)},he=>(Z?.025:.009)+(1-he)*P.rad*(1+oe*.15),Z?.12:.42,Z?2.4:1.5,!0),P.mat.uniforms.uTime.value=f.nowSec,de?P.mat.uniforms.uIsGold.value=h===0?Math.max(te,Ve(.16,.72,J)):te:P.mat.uniforms.uIsGold.value=oe*.68}se.id_eclipse_breath.set(0,d.position.y+1.85,-31.2),se.id_river_stream.set(ae(-7.5),.15,-7.5),se.id_golden_highway.set(ae(-14),.18,-14)},anchors:se,setQuality:T}}function na(t){const o=new Ke,e=228,r=30,s=3.16,n=1.48,a=.62,l=new Ke,i=9,m=180,x=new Float32Array(m+1),c=new Float32Array(m+1),u=new Float32Array(m+1),d=new Float32Array(m+1),p=new Float32Array(m+1),B=new Float32Array(m+1),N=new Float32Array(m+1),A=new Float32Array(m+1),V=new Float32Array(m+1);for(let w=0;w<=m;w++){const Q=w/m*Math.PI*2;x[w]=Math.sin(Q),c[w]=Math.sin(Q*2),u[w]=Math.cos(Q*2),d[w]=Math.sin(Q*3),p[w]=Math.cos(Q*3),B[w]=Math.sin(Q*4),N[w]=Math.cos(Q*4),A[w]=Math.sin(Q*5),V[w]=Math.cos(Q*5)}const b=new Float32Array(e+1),S=new Float32Array(e+1),M=new Float32Array(e+1),y=new Float32Array(e+1),I=new Float32Array(e+1);for(let w=0;w<=e;w++){const Q=w/e*Math.PI*4;y[w]=Math.sin(Q),I[w]=Math.cos(Q)}const T=[];for(let w=0;w<i;w++){const Q=w/(i-1)*2-1,ye=1+Q*.25,ne=new Float32Array(543),Se=new Qe;Se.setAttribute("position",new Te(ne,3).setUsage(vt));const xe=w%2!==0,Pe=new xt({color:xe?13935688:9741240,transparent:!0,opacity:g(.058-Math.abs(Q)*.032,.015,.058),blending:Ee,depthWrite:!1});l.add(new yt(Se,Pe)),T.push({geo:Se,mat:Pe,scale:ye,phaseOff:Q*.055,isGold:xe})}l.position.z=-.75,o.add(l);const O=Ne(e,r),U=Tt({tintHex:730437,opacity:.62}),X=Bt({causticTint:new ue(679592),causticStrength:.36,baseAlpha:.055,rimBoost:1.16,stripBoost:1.14});X.uniforms.uGoldMix.value=.28;const K=new ce(O,U);K.renderOrder=1;const $=new ce(O,X);$.renderOrder=6,o.add(K,$);const me=Ne(e,18),se=Ne(e,18),ee=Mt({palette:"gold",hdrScale:1.32,cometMode:!0,cometSharpness:1.75,cometBaseFloor:.015}),f=Mt({palette:"sapphire",hdrScale:1.24,cometMode:!0,cometSharpness:2.95,cometBaseFloor:.005}),R=new ce(me,ee);R.renderOrder=2;const q=new ce(se,f);q.renderOrder=3,o.add(R,q);const J=xo(!0,!0),te=new ce(new jt(.24,32,24),J);te.renderOrder=4;const oe=new Ye(new at({map:t,color:16639626,transparent:!0,opacity:.92,blending:Ee,depthWrite:!1}));oe.scale.set(2.15,2.15,1),oe.renderOrder=5,o.add(te,oe);const v=qt([.48,.78,1.12,1.5],16103746,[.46,.34,.22,.12],128);v.position.set(0,0,-.18),o.add(v);const L=v.children.map(w=>w.material),le=bt(),ae=Gt(),pe=new ue(3718648),Me=new ue(16639626),_=new ue(3718648),re=new ue(16103746),h=128,P=new Float32Array(h),Z=new Float32Array(h),de=new Float32Array(h),ie=new Float32Array(h),he=new Float32Array(h),Re=new Float32Array(h);let z=.05,H=.95,D=0,be=0;const ve={ie_orbiter_pearl:new E(-2.2,-1,0),ie_knot_loop:new E(s,0,0),ie_crossover_heart:new E(0,0,.55),ie_ghost_echoes:new E(-2.9,1.65,-.75)},we=new E,Je=(w,Q,ye,ne,Se,xe,Pe,C)=>{const W=w*Math.PI*2,ge=Math.sin(W),Be=Math.exp(-(ge*ge)/.28),Oe=(w%1+1)%1*h,He=Math.floor(Oe)%h,qe=(He+1)%h,_e=Oe-Math.floor(Oe),Ze=(P[He]*(1-_e)+P[qe]*_e)*xe,rt=(Z[He]*(1-_e)+Z[qe]*_e)*xe,$e=(Math.sin(W*3+Pe*.72)*.34+ne*.32*Math.cos(W))*ye,ct=(Math.cos(W*3-Pe*.62)*.32+ne*.28*Math.sin(W))*ye,ut=Ze*Se+$e*(1-Se),et=rt*Se+ct*(1-Se),dt=Math.sin(W*3+Pe*.45)*.28*ye;C.set(ge*s+ut,Math.sin(W*2+Q)*n+et,Math.cos(W)*a*Be+dt)};return{group:o,update:w=>{const{dt:Q,reset:ye,lock:ne,goldBlend:Se,reward:xe}=le(w),Pe=w.waveformSmooth,C=w.breathHistory,W=Math.min(w.breathHistoryCount||0,C?C.length:0);ae.update(Pe,w.hrScrollFrac,Q,ye);let ge=.2,Be=.8;if(C&&W>=16){ge=1/0,Be=-1/0;for(let k=0;k<W;k++)C[k]<ge&&(ge=C[k]),C[k]>Be&&(Be=C[k])}if(ye)z=ge,H=Be;else if(Q>0){const k=1-Math.exp(-Q*2.2);z+=(ge-z)*k,H+=(Be-H)*k}const Oe=Math.max(1e-4,H-z),He=W>=16&&ae.len>=16?Ve(.03,.14,Oe)*Ve(.4,2,ae.range):0;if(ye?D=He:Q>0&&(D+=(He-D)*(1-Math.exp(-Q*2.5))),Pe&&Pe.length>=16&&C&&W>=16){for(let k=0;k<h;k++){const G=k/(h-1),Y=G*(W-1),Ce=Math.floor(Y),ke=Math.min(W-1,Ce+1),We=C[Ce]*(1-(Y-Ce))+C[ke]*(Y-Ce),tt=g((We-z)/Oe*2-1,-1,1),Ue=ae.sampleNorm(G),gt=Ue-tt,F=G*Math.PI*2,j=.5-.5*Math.cos(F),fe=gt*(.35+.65*j);de[k]=fe*Math.cos(F*2)*.42,ie[k]=((Ue*.34-Math.sin(F*2)*.2)*(.35+.65*j)+fe*.24*Math.sin(F))*.85}for(let k=0;k<3;k++){for(let G=0;G<h;G++){let Y=0,Ce=0,ke=0;for(let We=-6;We<=6;We++){const tt=(G+We+h)%h,Ue=7-Math.abs(We);Y+=de[tt]*Ue,Ce+=ie[tt]*Ue,ke+=Ue}he[G]=Y/ke,Re[G]=Ce/ke}de.set(he),ie.set(Re)}if(ye)P.set(de),Z.set(ie);else if(Q>0){const k=1-Math.exp(-Q*2.8);for(let G=0;G<h;G++)P[G]+=(de[G]-P[G])*k,Z[G]+=(ie[G]-Z[G])*k}}const qe=-Math.cos(w.breathPhaseRad),_e=g(ae.curNorm-qe,-1.5,1.5);ye?be=_e:Q>0&&(be+=(_e-be)*(1-Math.exp(-Q*2.8)));const Ze=Math.pow(1-ne,1.45),rt=g(1-Ve(.18,.88,Se)*.88,0,1),$e=Math.pow(1-ne,1.3)*(.42*be+.28*Math.sin(w.nowSec*.55)),ct=Math.cos(-w.nowSec*.55),ut=Math.sin(-w.nowSec*.55),et=Math.cos(w.nowSec*.85),dt=Math.sin(w.nowSec*.85);for(let k=0;k<T.length;k++){const G=T[k],Y=G.geo.getAttribute("position"),Ce=Y.array,ke=Ze*(1+Math.abs(G.phaseOff)*7.5),We=s*G.scale,tt=n*G.scale,Ue=w.nowSec*.72+G.phaseOff*14,gt=Math.cos(Ue),F=Math.sin(Ue),j=-w.nowSec*.62-G.phaseOff*14,fe=Math.cos(j),je=Math.sin(j),De=$e+G.phaseOff,Fe=Math.cos(De),ht=Math.sin(De);for(let Ae=0;Ae<=m;Ae++){const Ft=d[Ae]*gt+p[Ae]*F,Lt=V[Ae]*ct-A[Ae]*ut,Mo=p[Ae]*fe-d[Ae]*je,yo=B[Ae]*et+N[Ae]*dt,bo=c[Ae]*Fe+u[Ae]*ht,So=(Ft*.44+Lt*.22)*ke,Co=(Mo*.4+yo*.24)*ke,Et=Ae*3;Ce[Et]=x[Ae]*We+So,Ce[Et+1]=bo*tt+Co,Ce[Et+2]=0}Y.needsUpdate=!0,G.mat.color.copy(_).lerp(re,G.isGold?Se:xe*.65),G.mat.opacity=g((.045-Math.abs(G.phaseOff)*.35)*(.55+Se*.65+xe*.65),.012,.14)}for(let k=0;k<=e;k++)Je(k/e,$e,Ze,be,D,rt,w.nowSec,we),b[k]=we.x,S[k]=we.y,M[k]=we.z;const St=Qt(e,!0,(k,G)=>{const Y=Math.min(e,Math.max(0,Math.round(k*e)));G.set(b[Y],S[Y],M[Y])},!1);kt(O,e,r,!0,St,()=>.54-Ze*.1,.95,1.05);const ft=w.nowSec*.45,nt=Math.cos(ft),st=Math.sin(ft);Dt(me,e,18,!0,(k,G)=>{const Y=Math.min(e,Math.max(0,Math.round(k*e))),Ce=y[Y]*nt+I[Y]*st,ke=I[Y]*nt-y[Y]*st;G.set(b[Y],S[Y]+Ce*.11,M[Y]+ke*.11)},k=>{const G=Math.min(e,Math.max(0,Math.round(k*e)));return .108+.028*y[G]},.9,1.05),Dt(se,e,18,!0,(k,G)=>{const Y=Math.min(e,Math.max(0,Math.round(k*e))),Ce=y[Y]*nt+I[Y]*st,ke=I[Y]*nt-y[Y]*st;G.set(b[Y],S[Y]-Ce*.11,M[Y]-ke*.11)},k=>{const G=Math.min(e,Math.max(0,Math.round(k*e)));return .094+.024*I[G]},.9,1.05);const mt=((w.breathPhaseRad/(Math.PI*2)+0)%1+1)%1;Je(mt,$e,Ze,be,D,rt,w.nowSec,te.position),oe.position.copy(te.position);const pt=1+w.beatPulse*.12+xe*.08;te.scale.setScalar(pt),oe.scale.set((2.15+xe*.45)*pt,(2.15+xe*.45)*pt,1),oe.material.color.copy(pe).lerp(Me,Se),ee.uniforms.uHeadU.value=(mt+.22)%1,ee.uniforms.uTime.value=w.nowSec,ee.uniforms.uPulse.value=w.beatPulse,ee.uniforms.uGoldBlend.value=Se,ee.uniforms.uReward.value=xe,f.uniforms.uHeadU.value=(mt+.36)%1,f.uniforms.uTime.value=w.nowSec,f.uniforms.uPulse.value=w.beatPulse,f.uniforms.uReward.value=xe*.55,X.uniforms.uPulse.value=w.beatPulse,X.uniforms.uGoldMix.value=.04+Se*.34+xe*.22,J.uniforms.uPulse.value=w.beatPulse,J.uniforms.uGoldBlend.value=Se;const zt=(w.nowSec*.55%1+1)%1;for(let k=0;k<L.length;k++){const G=k/Math.max(1,L.length-1),Y=Math.abs(G-zt),Ce=Math.exp(-(Y*Y)*20)*.35;L[k].opacity=g(xe*([.44,.32,.2,.11][k]+Ce*.28),0,.72)}v.scale.setScalar(.9+xe*.16+w.breathVal*.08),ve.ie_orbiter_pearl.copy(te.position),Je(.25,$e,Ze,be,D,rt,w.nowSec,we),ve.ie_knot_loop.copy(we),o.rotation.x=Math.sin(w.nowSec*.35)*.012,o.rotation.y=Math.cos(w.nowSec*.28)*.008},anchors:ve}}class sa{constructor(o=16/9){this._proj=new E,this.activeLook=0,this.lastCamLook=-1,this.lastCamAspect=-1,this.scene=new Bo,this.scene.background=new ue(66053),this.camera=new To(36,Math.max(.4,o),.1,120);const e=new ko(13362425,66053,.55);this.scene.add(e);const r=new Jt(15660799,1.8);r.position.set(-5.5,4.5,6),this.scene.add(r);const s=new Jt(14412542,1.2);s.position.set(5.5,2.5,5.5),this.scene.add(s);const n=Zo("#fffef6","#f59e0b",512,1),a=Yo(512),l=ro("rgba(255, 245, 210, 0.85)","rgba(245, 158, 11, 0.28)",256),i=ro("rgba(215, 242, 255, 0.82)","rgba(37, 150, 230, 0.24)",256);this.sharedTextures=[n,a,l,i];const m=ea(n,l),x=ta(),c=oa(a,l),u=ra(l,i),d=na(l);this.lookGroups=[m.group,x.group,c.group,u.group,d.group],this.lookUpdaters=[m.update,x.update,c.update,u.update,d.update],this.lookAnchors=[m.anchors,x.anchors,c.anchors,u.anchors,d.anchors],this.lookQualitySetters=[void 0,void 0,void 0,u.setQuality,void 0],this.setLook1ATuningCb=m.setTuning;for(let p=0;p<this.lookGroups.length;p++)this.lookGroups[p].visible=p===0,this.scene.add(this.lookGroups[p]);this.applyCameraForLook(0,o,0,0)}setLook(o,e){this.activeLook=o;for(let r=0;r<this.lookGroups.length;r++)this.lookGroups[r].visible=r===o;this.applyCameraForLook(o,e,0,0)}applyCameraForLook(o,e,r=0,s=0,n=.5){const a=Math.max(.35,e),l=o!==this.lastCamLook||Math.abs(a-this.lastCamAspect)>1e-5;if(l&&(this.camera.aspect=a,this.lastCamLook=o,this.lastCamAspect=a),o===3)l&&(this.camera.fov=a<.85?54:44),this.camera.position.set(r*.45,1.92+n*.24+s*.25,4.6),this.camera.lookAt(0,1.02+(n-.5)*.1,-24);else{if(l&&(this.camera.fov=36),o===4){const i=Math.tan($t.degToRad(this.camera.fov*.5)),x=Math.max(10.2,5.35/(i*a));this.camera.position.set(r*.25,s*.25,x)}else{const i=o===1?8.1:o===2?9.2:10.6,m=a<1?i/Math.max(.56,a*1.08):i;this.camera.position.set(r*.45,s*.35,m)}this.camera.lookAt(0,0,0)}l&&this.camera.updateProjectionMatrix()}update(o,e,r,s=0,n=0){o!==this.activeLook&&this.setLook(o,r),this.applyCameraForLook(o,r,s,n,e.breathVal);const l=Math.tan($t.degToRad(this.camera.fov*.5))*this.camera.position.z*Math.max(.35,r);this.lookUpdaters[o](e,l)}setQuality(o){for(let e=0;e<this.lookQualitySetters.length;e++)this.lookQualitySetters[e]?.(o)}setLook1ATuning(o){this.setLook1ATuningCb?.(o)}projectAnchors(o,e){const r=this.lookAnchors[o];if(!r)return;this.camera.updateMatrixWorld();const s=this.lookGroups[o];s&&s.updateMatrixWorld();for(const n in r){this._proj.copy(r[n]),s&&this._proj.applyMatrix4(s.matrixWorld),this._proj.project(this.camera);const a=g((this._proj.x*.5+.5)*100,2,98),l=g((-this._proj.y*.5+.5)*100,4,96);e[n]?(e[n].xPct=a,e[n].yPct=l):e[n]={xPct:a,yPct:l}}}dispose(){for(const o of this.sharedTextures)o.dispose();this.scene.traverse(o=>{if(o instanceof ce||o instanceof yt||o instanceof fo||o instanceof go){o.geometry?.dispose();const e=o.material,r=s=>{if(s instanceof ze&&s.uniforms)for(const n in s.uniforms){const a=s.uniforms[n]?.value;a instanceof _t&&a.dispose()}s.dispose()};Array.isArray(e)?e.forEach(r):e&&r(e)}else o instanceof Ye&&o.material.dispose()})}}const Rt={performance:{maxDpr:1,maxPixels:105e4,useBloom:!1,bloomScale:.25,samples:0},balanced:{maxDpr:1.15,maxPixels:145e4,useBloom:!0,bloomScale:.3,samples:0},high:{maxDpr:1.35,maxPixels:2e6,useBloom:!0,bloomScale:.38,samples:0},ultra:{maxDpr:1.75,maxPixels:32e5,useBloom:!0,bloomScale:.5,samples:0}},Ht=(t,o,e)=>t<o?o:t>e?e:t,pa=Ao.memo(({look:t,frameRef:o,anchorsRef:e,projectAnchorsEnabled:r=!1,quality:s="high",look1ATuning:n=wo,onFpsSample:a,onFallbackChange:l,renderStepRef:i})=>{const m=Ie.useRef(null),[x,c]=Ie.useState(!1),u=Ie.useRef(t);u.current=t;const d=Ie.useRef(e);d.current=e;const p=Ie.useRef(r);p.current=r;const B=Ie.useRef(s);B.current=s;const N=Ie.useRef(n);N.current=n;const A=Ie.useRef(null),V=Ie.useRef(null),b=Ie.useRef(a);b.current=a;const S=Ie.useRef(l);S.current=l;const M=Ie.useRef(i);return M.current=i,Ie.useEffect(()=>{A.current?.(s)},[s]),Ie.useEffect(()=>{V.current?.(t,n)},[t,n]),Ie.useEffect(()=>{const y=m.current;if(!y)return;c(!1),S.current?.(!1);const I=Ho();let T;try{T=new Vo({antialias:!1,powerPreference:"default",alpha:!1})}catch{c(!0),S.current?.(!0);return}T.outputColorSpace=It,T.toneMapping=Oo,T.toneMappingExposure=1.08,T.setClearColor(66053,1);let O=Math.max(1,y.clientWidth),U=Math.max(1,y.clientHeight);T.setSize(O,U),T.domElement.style.display="block",T.domElement.style.width="100%",T.domElement.style.height="100%",y.innerHTML="",y.appendChild(T.domElement);const X=new sa(O/U);X.setLook(u.current,O/U),I||T.compile(X.scene,X.camera);const K=new Wo(T,{strength:u.current===0?N.current.bloomStrength:.24,radius:u.current===0?N.current.bloomRadius:.38,threshold:u.current===0?N.current.bloomThreshold:.86,exposure:1.08,enabled:!I}),$=(_,re)=>{X.setLook1ATuning(re),_===0?K.setBloomParams({strength:re.bloomStrength,radius:re.bloomRadius,threshold:re.bloomThreshold}):K.setBloomParams({strength:.24,radius:.38,threshold:.86})};V.current=$,$(u.current,N.current);const me=_=>{const re=Rt[_]??Rt.high,h=O,P=U,Z=Math.sqrt(re.maxPixels/Math.max(1,h*P)),de=I?1:Math.min(window.devicePixelRatio||1,re.maxDpr,Math.max(1,Z));T.setPixelRatio(de),T.setSize(h,P,!1),X.setQuality(_),K.setBloomParams({enabled:!I&&re.useBloom,exposure:1.08}),K.setSize(h,P,de)};A.current=me,me(B.current);let se=0,ee=0,f=0,R=0;const q=_=>{const re=_.clientX/Math.max(1,window.innerWidth)*2-1,h=_.clientY/Math.max(1,window.innerHeight)*2-1;se=Ht(re,-1,1),ee=Ht(-h,-1,1)};window.addEventListener("pointermove",q,{passive:!0});const J=new ResizeObserver(_=>{for(const re of _){const h=Math.max(1,Math.floor(re.contentRect.width)),P=Math.max(1,Math.floor(re.contentRect.height));if(h===O&&P===U)continue;O=h,U=P;const Z=Rt[B.current]??Rt.high,de=Math.sqrt(Z.maxPixels/Math.max(1,h*P)),ie=I?1:Math.min(window.devicePixelRatio||1,Z.maxDpr,Math.max(1,de));T.setPixelRatio(ie),T.setSize(h,P,!1),X.applyCameraForLook(u.current,h/P,f,R),K.setSize(h,P,ie)}});J.observe(y);const te=_=>{_.preventDefault(),c(!0),S.current?.(!0)};T.domElement.addEventListener("webglcontextlost",te);let oe=0,v=performance.now(),L=0,le=v;const ae=!!M.current,pe=_=>{const re=Ht((_-v)/1e3,.001,.05);if(v=_,!ae&&b.current){L++;const de=_-le;if(de>=500){const ie=L*1e3/de;b.current(Math.round(ie)),L=0,le=_}}const h=1-Math.exp(-re*3),P=_o()?0:1;f+=(se*P-f)*h,R+=(ee*P-R)*h;const Z=o.current;Z&&(X.update(u.current,Z,O/U,f,R),p.current&&d.current&&X.projectAnchors(u.current,d.current.current),K.render(X.scene,X.camera))};M.current&&(M.current.current=pe);const Me=_=>{oe=requestAnimationFrame(Me),pe(_)};return ae||(oe=requestAnimationFrame(Me)),()=>{A.current=null,V.current=null,M.current&&M.current.current===pe&&(M.current.current=null),oe&&cancelAnimationFrame(oe),window.removeEventListener("pointermove",q),J.disconnect(),T.domElement.removeEventListener("webglcontextlost",te),K.dispose(),X.dispose(),T.dispose(),T.domElement.parentNode===y&&y.removeChild(T.domElement)}},[]),x?null:Ro.jsx("div",{ref:m,className:"pointer-events-none absolute inset-0 z-10 w-full h-full","aria-label":"Chamber I Smoked Blown-Glass and Molten-Gold 3D Biofeedback Visualizer"})});export{pa as AlienHorizonGlass3D,pa as default};
