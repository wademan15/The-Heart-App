/**
 * Chamber V: The Planetary Peace Loom — Goal: Shared Sync & World Peace
 * Photorealistic 60 fps implementations faithful to mockups V-A through V-E:
 *   0 (V-A): Twin-Torus Magnetosphere & Peace Constellation (full geodesic celestial star-vault dome + dark-side continental Earth with north & south polar auroras + sculptural thick glowing 3D cyan & rose-coral diagonal plasma tubes fusing in molten gold across front!)
 *   1 (V-B): Circadian Peace Galaxy (360-degree 24h polar clock + blazing golden live heart-sun + archived stars)
 *   2 (V-C): Two-Heart Interference Bridge (sculptural cyan & rose glass hearts + golden standing-wave interference torus)
 *   3 (V-D): Planetary Schumann Horizon (sweeping dark-side Earth limb + live emerald/violet aurora + hovering golden-cyan ring)
 *   4 (V-E): Global Peace Ripple Dome (crystalline polar Earth globe + golden star-beacons + expanding golden peace ripples)
 */

import type { AlienLookIndex, AlienRenderFrame } from '../alienTypes';
import { drawStarFlare } from './alienBloom';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** 0 with no second heart measured, 1 once there is one. Two unrelated hearts already read above 0.15. */
export const partnerPresence = (dyadicPlv: number) => {
  const t = clamp(dyadicPlv / 0.15, 0, 1);
  return t * t * (3 - 2 * t);
};

// Cached geodesic Peace Constellation vault geometry (eliminates per-frame 92x92 link search!)
interface VaultCache {
  key: string;
  pts: { x: number; y: number; isGold: boolean; bright: number }[];
  links: { ax: number; ay: number; bx: number; by: number; weight: number }[];
}
let cachedVault: VaultCache | null = null;

function drawVoidBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, accentRgba: string) {
  ctx.fillStyle = '#02040a';
  ctx.fillRect(0, 0, w, h);
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.47, 10, w * 0.5, h * 0.47, Math.max(w, h) * 0.62);
  bg.addColorStop(0, accentRgba);
  bg.addColorStop(1, 'rgba(2, 4, 10, 0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
}

/**
 * Helper: renders a sculptural thick glowing 3D neon-glass plasma tube arc with depth-masked
 * molten-gold front overlap, soft neon bloom, translucent hollow glass center, and crisp inner specular core!
 */
function drawNeonPlasmaLoop(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  tiltRad: number,
  tStart: number,
  tEnd: number,
  baseRgb: string,
  goldBlend: number,
  tubeWidth: number
) {
  const segs = 68;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const traceArc = () => {
    ctx.beginPath();
    for (let i = 0; i <= segs; i++) {
      const th = tStart + (i / segs) * (tEnd - tStart);
      const lx = Math.cos(th) * rx;
      const ly = Math.sin(th) * ry;
      const px = cx + lx * Math.cos(tiltRad) - ly * Math.sin(tiltRad);
      const py = cy + lx * Math.sin(tiltRad) + ly * Math.cos(tiltRad);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  };

  // Blend color smoothly toward molten gold on front Earth-crossing intersection
  const rgb = goldBlend > 0.5 ? '253, 212, 104' : baseRgb;

  // Pass 1: Wide soft atmospheric plasma aura
  traceArc();
  ctx.strokeStyle = `rgba(${rgb}, 0.22)`;
  ctx.lineWidth = tubeWidth * 2.5;
  ctx.stroke();

  // Pass 2: Volumetric glowing neon glass tube shell
  traceArc();
  ctx.strokeStyle = `rgba(${rgb}, 0.56)`;
  ctx.lineWidth = tubeWidth;
  ctx.stroke();

  // Pass 3: Bright translucent glass specular walls
  traceArc();
  ctx.strokeStyle = `rgba(${rgb}, 0.85)`;
  ctx.lineWidth = tubeWidth * 0.52;
  ctx.stroke();

  // Pass 4: Incandescent pearl-white inner filament core
  traceArc();
  ctx.strokeStyle = goldBlend > 0.5 ? 'rgba(255, 253, 232, 0.96)' : 'rgba(240, 252, 255, 0.92)';
  ctx.lineWidth = Math.max(2.0, tubeWidth * 0.18);
  ctx.stroke();

  ctx.restore();
}

/**
 * Look V-A: Twin-Torus Magnetosphere & Peace Constellation (exact match to chamber5_a_twin_torus_constellation!)
 * - Full sweeping hemispherical geodesic Peace Constellation vault arching completely across the sky
 *   down to the bottom orbital rim (78 twinkling golden & pearl 4-point diamond stars + triangulated golden threads!)
 * - Sculptural thick glowing 3D neon-glass diagonal plasma loops: electric sky-cyan (+36 deg) &
 *   warm rose-coral (-36 deg) passing BEHIND the Earth on their outer shoulders and crossing IN FRONT
 *   of the Earth in a blazing molten-gold X-convergence!
 * - Dark-side glowing Earth sphere with stylized rotating continents, deep sapphire atmospheric rim,
 *   and billowing emerald-green + violet polar aurora crowns at BOTH North & South poles!
 */
function drawTwinTorusConstellation(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const cy = H * 0.49;
  const earthR = Math.min(W, H) * 0.178;
  const sync = clamp(f.dyadicPlv, 0, 1);
  const coh = clamp(f.coherence, 0, 1);
  const kpNorm = clamp(f.kpIndex / 6.5, 0.25, 1);
  const pulse = f.beatPulse;

  drawVoidBackdrop(ctx, W, H, `rgba(14, 34, 62, ${(0.14 + coh * 0.08).toFixed(3)})`);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // 1. Cached Full Hemispherical Geodesic Peace Constellation Vault arching cleanly OVER THE ZENITH!
  const stars = f.peaceStars;
  const cacheKey = `${Math.round(W)}x${Math.round(H)}:${stars.length}`;
  if (!cachedVault || cachedVault.key !== cacheKey) {
    const vaultRx = Math.min(W * 0.46, H * 0.74);
    const vaultRy = H * 0.69;
    const vaultBaseY = H * 0.78;
    const domePts: { x: number; y: number; isGold: boolean; bright: number }[] = [];
    const totalVaultStars = 92;
    for (let i = 0; i < totalVaultStars; i++) {
      const isReal = i < stars.length;
      const st = isReal ? stars[i] : null;
      const h1 = Math.sin(i * 12.9898 + 4.1414) * 43758.5453;
      const r1 = h1 - Math.floor(h1);
      const h2 = Math.sin(i * 78.233 + 1.618) * 24634.6345;
      const r2 = h2 - Math.floor(h2);

      const archAng = Math.PI + (0.03 + ((i + 0.5) / totalVaultStars) * 0.94) * Math.PI;
      const shellDepth = i < 58 ? 0.88 + r1 * 0.12 : 0.68 + r2 * 0.24;
      const sx = cx + Math.cos(archAng) * vaultRx * shellDepth;
      const sy = vaultBaseY + Math.sin(archAng) * vaultRy * shellDepth;

      if (Math.hypot((sx - cx) / 1.55, (sy - cy) / 1.15) < earthR * 1.18) continue;
      if (sy < H * 0.04) continue;

      domePts.push({
        x: sx,
        y: sy,
        isGold: isReal ? st!.coherence >= 50 : i % 2 === 0,
        bright: isReal ? 0.92 : 0.52 + r1 * 0.44
      });
    }

    const maxLinkDist = Math.min(W, H) * 0.145;
    const domeLinks: { ax: number; ay: number; bx: number; by: number; weight: number }[] = [];
    for (let i = 0; i < domePts.length; i++) {
      let links = 0;
      for (let j = i + 1; j < domePts.length && links < 3; j++) {
        const d = Math.hypot(domePts[i].x - domePts[j].x, domePts[i].y - domePts[j].y);
        if (d < maxLinkDist) {
          links++;
          domeLinks.push({
            ax: domePts[i].x,
            ay: domePts[i].y,
            bx: domePts[j].x,
            by: domePts[j].y,
            weight: 1 - d / maxLinkDist
          });
        }
      }
    }
    cachedVault = { key: cacheKey, pts: domePts, links: domeLinks };
  }

  const domePts = cachedVault.pts;
  // Single batched stroke for all gossamer constellation web threads (zero state switches!)
  ctx.beginPath();
  for (let i = 0; i < cachedVault.links.length; i++) {
    const lk = cachedVault.links[i];
    ctx.moveTo(lk.ax, lk.ay);
    ctx.lineTo(lk.bx, lk.by);
  }
  ctx.strokeStyle = `rgba(253, 224, 138, ${(0.14 + coh * 0.1).toFixed(3)})`;
  ctx.lineWidth = 0.65;
  ctx.stroke();

  // Twinkling 4-point diamond stars across the Peace Vault
  for (let i = 0; i < domePts.length; i++) {
    const p = domePts[i];
    const twinkle = 0.72 + 0.28 * Math.sin(nowSec * 2.0 + i * 1.73);
    if (p.bright > 0.68 || i % 3 === 0) {
      drawStarFlare(
        ctx,
        p.x,
        p.y,
        (3.8 + p.bright * 3.8) * twinkle,
        '255, 253, 240',
        p.isGold ? '251, 191, 36' : '186, 230, 253',
        p.bright * twinkle,
        0.95
      );
    } else {
      ctx.fillStyle = `rgba(254, 249, 215, ${(p.bright * twinkle).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 2. BACK HALVES of the Twin Diagonal Sculptural Neon-Glass Plasma Tubes (passing BEHIND the Earth!)
  const loopRx = earthR * 2.02;
  const loopRy = earthR * 0.86;
  const tilt = 0.62; // ~35.5 deg crisp diagonal X-interlock matching mockup!
  const tubeW = Math.max(10, earthR * 0.125);

  // Back shoulder of Cyan Loop (+tilt) & Back shoulder of Rose-Coral Loop (-tilt)
  drawNeonPlasmaLoop(ctx, cx, cy, loopRx, loopRy, tilt, Math.PI * 0.96, Math.PI * 2.04, '72, 214, 248', 0, tubeW);
  drawNeonPlasmaLoop(ctx, cx, cy, loopRx, loopRy, -tilt, Math.PI * 0.96, Math.PI * 2.04, '248, 152, 148', 0, tubeW);

  // 3. Polar Emerald & Violet Aurora Crowns radiating cleanly off BOTH North & South Earth Poles!
  const drawPolarAurora = (poleSign: -1 | 1) => {
    const py = cy + poleSign * earthR * 0.92;
    const rays = 28;
    for (let r = 0; r < rays; r++) {
      const u = (r / (rays - 1)) * 2 - 1; // -1..+1
      const rx = cx + u * earthR * 0.56;
      const edgeFade = Math.cos(u * Math.PI * 0.5);
      const wave = 0.6 + 0.4 * Math.sin(u * 6 + nowSec * 1.1 * poleSign);
      const hRay = earthR * (0.36 + kpNorm * 0.24) * edgeFade * wave;
      const g = ctx.createLinearGradient(rx, py, rx, py + poleSign * hRay);
      g.addColorStop(0, `rgba(52, 211, 153, ${(0.55 * edgeFade).toFixed(3)})`);
      g.addColorStop(0.45, `rgba(45, 212, 191, ${(0.34 * edgeFade).toFixed(3)})`);
      g.addColorStop(0.78, `rgba(168, 85, 247, ${(0.32 * edgeFade).toFixed(3)})`);
      g.addColorStop(1, 'rgba(168, 85, 247, 0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = (earthR * 1.2) / rays;
      ctx.beginPath();
      ctx.moveTo(rx, py - poleSign * 6);
      ctx.lineTo(rx + Math.sin(u * 4 + nowSec * 0.8) * 5, py + poleSign * hRay);
      ctx.stroke();
    }
  };
  drawPolarAurora(-1);
  drawPolarAurora(1);

  // 4. Sculptural Dark-Side Earth Sphere with Stylized Rotating Continents & Sapphire Atmospheric Rim!
  ctx.globalCompositeOperation = 'source-over';
  const earthBg = ctx.createRadialGradient(
    cx - earthR * 0.22,
    cy - earthR * 0.28,
    earthR * 0.08,
    cx,
    cy,
    earthR
  );
  earthBg.addColorStop(0, '#1e3554');
  earthBg.addColorStop(0.58, '#0f1e36');
  earthBg.addColorStop(0.88, '#081224');
  earthBg.addColorStop(1, '#1d3c62');
  ctx.beginPath();
  ctx.arc(cx, cy, earthR, 0, Math.PI * 2);
  ctx.fillStyle = earthBg;
  ctx.fill();

  // Stylized dark-slate rotating continents clipped inside Earth sphere (Eurasia, Africa, Americas silhouettes!)
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, earthR * 0.985, 0, Math.PI * 2);
  ctx.clip();
  const lonDrift = ((nowSec * 6) % (earthR * 3.4)) - earthR * 1.4;
  ctx.fillStyle = 'rgba(10, 18, 30, 0.72)';

  const drawContinentBlob = (ox: number, oy: number, pts: [number, number][]) => {
    for (const wrap of [-earthR * 3.4, 0, earthR * 3.4]) {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const px = cx + ox * earthR + pts[i][0] * earthR + lonDrift * 0.16 + wrap;
        const py = cy + oy * earthR + pts[i][1] * earthR;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }
  };
  // Stylized Africa / Arabia
  drawContinentBlob(0.14, 0.14, [
    [-0.22, -0.32], [0.16, -0.34], [0.34, -0.05], [0.18, 0.42], [-0.02, 0.56], [-0.18, 0.24], [-0.32, -0.05]
  ]);
  // Stylized Europe / Eurasia
  drawContinentBlob(0.28, -0.52, [
    [-0.42, 0.14], [-0.18, -0.22], [0.46, -0.26], [0.76, 0.08], [0.44, 0.28], [-0.08, 0.22]
  ]);
  // Stylized Americas (left limb)
  drawContinentBlob(-0.88, -0.08, [
    [-0.22, -0.52], [0.22, -0.44], [0.12, -0.02], [0.28, 0.34], [0.04, 0.66], [-0.18, 0.24], [-0.28, -0.18]
  ]);

  // Soft green/cyan polar aurora glow reflected onto Earth's north & south atmospheric caps
  ctx.globalCompositeOperation = 'lighter';
  for (const sign of [-1, 1] as const) {
    const capG = ctx.createRadialGradient(cx, cy + sign * earthR * 0.88, 4, cx, cy + sign * earthR * 0.88, earthR * 0.62);
    capG.addColorStop(0, `rgba(52, 211, 153, ${(0.34 + kpNorm * 0.25).toFixed(3)})`);
    capG.addColorStop(1, 'rgba(52, 211, 153, 0)');
    ctx.fillStyle = capG;
    ctx.fillRect(cx - earthR, cy - earthR, earthR * 2, earthR * 2);
  }
  ctx.restore();

  // Crisp glowing atmospheric blue Fresnel rim around Earth
  ctx.globalCompositeOperation = 'lighter';
  ctx.beginPath();
  ctx.arc(cx, cy, earthR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(125, 200, 255, 0.62)';
  ctx.lineWidth = 2.0;
  ctx.stroke();

  // 5. SEAMLESS FRONT HALVES of Twin Diagonal Neon-Glass Plasma Tubes crossing IN FRONT of Earth!
  // Smooth continuous linear gradient from Cyan/Rose outer shoulders -> Molten Gold front X-crossing (ZERO seam breaks!)
  // The gold where the loops cross is the two hearts fusing, so alone each loop keeps its own color
  const fuse = partnerPresence(f.dyadicPlv) * (0.35 + 0.65 * sync);
  const drawSeamlessFrontLoop = (tiltAngle: number, outer: [number, number, number]) => {
    const outerRgb = outer.join(', ');
    const crossRgb = [253, 212, 104].map((g, i) => Math.round(outer[i] + (g - outer[i]) * fuse)).join(', ');
    const segs = 84;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const grad = ctx.createLinearGradient(cx - loopRx * 0.9, cy, cx + loopRx * 0.9, cy);
    grad.addColorStop(0.0, `rgba(${outerRgb}, 0.92)`);
    grad.addColorStop(0.26, `rgba(${outerRgb}, 0.92)`);
    grad.addColorStop(0.42, `rgba(${crossRgb}, 0.98)`);
    grad.addColorStop(0.58, `rgba(${crossRgb}, 0.98)`);
    grad.addColorStop(0.74, `rgba(${outerRgb}, 0.92)`);
    grad.addColorStop(1.0, `rgba(${outerRgb}, 0.92)`);

    const traceFront = () => {
      ctx.beginPath();
      for (let i = 0; i <= segs; i++) {
        const th = -0.05 + (i / segs) * (Math.PI + 0.1);
        const lx = Math.cos(th) * loopRx;
        const ly = Math.sin(th) * loopRy;
        const px = cx + lx * Math.cos(tiltAngle) - ly * Math.sin(tiltAngle);
        const py = cy + lx * Math.sin(tiltAngle) + ly * Math.cos(tiltAngle);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
    };

    // Pass 1: Soft wide aura
    traceFront();
    ctx.strokeStyle = grad;
    ctx.globalAlpha = 0.24;
    ctx.lineWidth = tubeW * 2.5;
    ctx.stroke();

    // Pass 2: Volumetric glowing glass tube
    traceFront();
    ctx.globalAlpha = 0.62;
    ctx.lineWidth = tubeW;
    ctx.stroke();

    // Pass 3: Luminous glass walls
    traceFront();
    ctx.globalAlpha = 0.88;
    ctx.lineWidth = tubeW * 0.48;
    ctx.stroke();

    // Pass 4: Incandescent inner white-gold filament core
    traceFront();
    ctx.globalAlpha = 0.94;
    ctx.strokeStyle = 'rgba(255, 252, 238, 0.96)';
    ctx.lineWidth = Math.max(2.0, tubeW * 0.18);
    ctx.stroke();
    ctx.restore();
  };

  drawSeamlessFrontLoop(tilt, [72, 214, 248]);
  drawSeamlessFrontLoop(-tilt, [248, 152, 148]);

  // Soft warm golden constructive-interference radiance at the front X crossing (no harsh cross-spike!)
  if (fuse > 0.01) {
    drawStarFlare(
      ctx,
      cx,
      cy + loopRy * 0.72,
      28 + pulse * 10 + sync * 10,
      '255, 253, 238',
      '251, 191, 36',
      (0.72 + sync * 0.22) * fuse,
      0.0
    );
  }

  ctx.restore();
}

/**
 * Look V-B: Circadian Peace Galaxy (faithful to chamber5_b_peace_galaxy mockup)
 */
function drawCircadianPeaceGalaxy(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const cy = H * 0.46;
  const maxR = Math.min(W, H) * 0.355;
  const coh = clamp(f.coherence, 0, 1);
  const pulse = f.beatPulse;

  drawVoidBackdrop(ctx, W, H, `rgba(48, 36, 14, ${(0.11 + coh * 0.08).toFixed(3)})`);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  for (let rIdx = 1; rIdx <= 5; rIdx++) {
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * (rIdx / 5), 0, Math.PI * 2);
    ctx.strokeStyle = rIdx === 5 ? 'rgba(148, 163, 184, 0.32)' : 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = rIdx === 5 ? 1.15 : 0.7;
    ctx.stroke();
  }
  for (let h = 0; h < 24; h++) {
    const a = -Math.PI / 2 + (h / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * maxR * 0.2, cy + Math.sin(a) * maxR * 0.2);
    ctx.lineTo(cx + Math.cos(a) * maxR, cy + Math.sin(a) * maxR);
    ctx.strokeStyle = h % 6 === 0 ? 'rgba(186, 230, 253, 0.22)' : 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = h % 6 === 0 ? 0.9 : 0.6;
    ctx.stroke();
  }

  const stars = f.peaceStars;
  const count = Math.max(36, stars.length);
  const plotted: { x: number; y: number; isGold: boolean; coh: number }[] = [];
  for (let i = 0; i < count; i++) {
    const isSaved = i < stars.length;
    const st = isSaved ? stars[i] : null;
    const ang = st ? st.hourAngleRad - Math.PI / 2 : -Math.PI / 2 + ((i * 2.39996) % (Math.PI * 2));
    const radFrac = st ? 0.28 + (1 - clamp(st.coherence / 100, 0, 1)) * 0.64 : 0.34 + ((i * 47) % 60) / 100;
    const rr = maxR * radFrac;
    const sx = cx + Math.cos(ang) * rr;
    const sy = cy + Math.sin(ang) * rr;
    const sCoh = st ? st.coherence / 100 : (i % 3 === 0 ? 0.82 : 0.45);
    const isGold = isSaved ? st!.coherence >= 58 : i % 3 === 0;
    plotted.push({ x: sx, y: sy, isGold, coh: sCoh });
  }

  const goldStars = plotted.filter((p) => p.isGold);
  for (let i = 0; i < goldStars.length; i++) {
    const g = goldStars[i];
    if (i % 2 === 0) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(g.x, g.y);
      ctx.strokeStyle = `rgba(251, 191, 36, ${(0.14 + coh * 0.18).toFixed(3)})`;
      ctx.lineWidth = 0.75;
      ctx.stroke();
    }
    for (let j = i + 1; j < goldStars.length; j++) {
      const h = goldStars[j];
      const d = Math.hypot(g.x - h.x, g.y - h.y);
      if (d < maxR * 0.42) {
        ctx.beginPath();
        ctx.moveTo(g.x, g.y);
        ctx.lineTo(h.x, h.y);
        ctx.strokeStyle = `rgba(253, 224, 71, ${(0.18 + coh * 0.14).toFixed(3)})`;
        ctx.lineWidth = 0.75;
        ctx.stroke();
      }
    }
  }

  for (let i = 0; i < plotted.length; i++) {
    const p = plotted[i];
    const twinkle = 0.78 + 0.22 * Math.sin(nowSec * 1.8 + i * 2.1);
    drawStarFlare(
      ctx,
      p.x,
      p.y,
      (p.isGold ? 6.5 : 4.8) * twinkle,
      '255, 255, 255',
      p.isGold ? '251, 191, 36' : '56, 189, 248',
      0.88 * twinkle,
      p.isGold ? 0.6 : 0.3
    );
  }

  const sunR = maxR * (0.165 + pulse * 0.025 + f.breathVal * 0.02);
  drawStarFlare(ctx, cx, cy, sunR * 1.35, '255, 253, 240', '245, 158, 11', 0.98, 0.5);
  ctx.beginPath();
  ctx.arc(cx, cy, sunR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(254, 249, 195, 0.9)';
  ctx.lineWidth = 2.0;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, cy, sunR * 1.18, sunR * 0.95, nowSec * 0.22, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.48)';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.restore();
}

function traceGlassHeart(ctx: CanvasRenderingContext2D, hx: number, hy: number, s: number) {
  ctx.beginPath();
  const steps = 90;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const px = 16 * Math.pow(Math.sin(t), 3);
    const py = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    const x = hx + (px / 16) * s;
    const y = hy + (py / 15) * s;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/**
 * Look V-C: Two-Heart Interference Bridge (faithful to chamber5_c_dyadic_bridge mockup)
 * Alone: your heart sends its waves across to an open, faintly outlined place. Once a second
 * heart is measured it lights up there, answers with its own waves, and the bridge grows with
 * the measured phase lock.
 */
function drawTwoHeartBridge(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cy = H * 0.465;
  const spanX = Math.min(W * 0.26, 295);
  const lx = W * 0.5 - spanX;
  const rx = W * 0.5 + spanX;
  const restS = Math.min(W, H) * 0.14;
  // Only your own heart moves with your own beat
  const heartS = restS * (1 + f.beatPulse * 0.04);
  const sync = clamp(f.dyadicPlv, 0, 1);
  const here = partnerPresence(f.dyadicPlv);
  const coh = clamp(f.coherence, 0, 1);

  drawVoidBackdrop(ctx, W, H, `rgba(38, 30, 20, ${(0.12 + sync * 0.1).toFixed(3)})`);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  const waveCount = 9;
  for (let i = 0; i < waveCount; i++) {
    const ph = ((nowSec * 0.3 + i / waveCount) % 1);
    const rad = heartS * (0.95 + ph * 2.55);
    const alpha = Math.sin(ph * Math.PI) * (0.24 + coh * 0.26);

    ctx.beginPath();
    ctx.arc(lx, cy, rad, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(45, 212, 191, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 1.65;
    ctx.stroke();

    if (here < 0.01) continue;
    const phR = ((nowSec * 0.3 + (1 - sync) * 0.22 + i / waveCount) % 1);
    const radR = heartS * (0.95 + phR * 2.55);
    const alphaR = Math.sin(phR * Math.PI) * (0.24 + sync * 0.26) * here;
    ctx.beginPath();
    ctx.arc(rx, cy, radR, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(251, 146, 120, ${alphaR.toFixed(3)})`;
    ctx.lineWidth = 1.65;
    ctx.stroke();
  }

  const bridgeRx = spanX * 0.78;
  const bridgeRy = heartS * 1.18;
  const cx = W * 0.5;
  const loopCount = 24;
  for (let k = 0; here > 0.01 && k < loopCount; k++) {
    const phi = (k / loopCount) * Math.PI * 2 + nowSec * 0.18;
    const xShift = Math.cos(phi) * bridgeRx * 0.42;
    const elRx = bridgeRx * (0.34 + Math.abs(Math.sin(phi)) * 0.32);
    const elRy = bridgeRy * (0.72 + Math.abs(Math.cos(phi)) * 0.28);
    const alpha = (0.06 + sync * 0.46 + f.beatPulse * 0.14 * sync) * (0.55 + Math.abs(Math.sin(phi)) * 0.45);

    ctx.beginPath();
    ctx.ellipse(cx + xShift, cy, elRx, elRy, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(253, 224, 71, ${(clamp(alpha, 0.08, 0.78) * here).toFixed(3)})`;
    ctx.lineWidth = 1.35 + sync * 0.7;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.ellipse(cx, cy, bridgeRx * 0.98, bridgeRy * 1.02, 0, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(254, 240, 138, ${((0.12 + sync * 0.57) * here).toFixed(3)})`;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const drawGlassHeart = (hx: number, size: number, primary: string, core: string, rim: string) => {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    traceGlassHeart(ctx, hx, cy, size);
    const fill = ctx.createRadialGradient(hx - size * 0.22, cy - size * 0.24, 2, hx, cy, size * 1.25);
    fill.addColorStop(0, core);
    fill.addColorStop(0.5, primary);
    fill.addColorStop(1, 'rgba(8, 20, 36, 0.82)');
    ctx.fillStyle = fill;
    ctx.fill();

    ctx.globalCompositeOperation = 'lighter';
    drawStarFlare(ctx, hx, cy + size * 0.06, size * 0.36, '255, 255, 255', '94, 234, 212', 0.65, 0.25);
    traceGlassHeart(ctx, hx, cy, size);
    ctx.strokeStyle = rim;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.restore();
  };

  drawGlassHeart(lx, heartS, 'rgba(20, 148, 166, 0.58)', 'rgba(130, 244, 230, 0.9)', 'rgba(186, 246, 255, 0.94)');
  if (here < 0.99) {
    // The open place beside you
    ctx.save();
    ctx.globalAlpha = 1 - here;
    ctx.setLineDash([2, 9]);
    ctx.lineCap = 'round';
    traceGlassHeart(ctx, rx, cy, restS);
    ctx.strokeStyle = `rgba(254, 214, 190, ${(0.34 + 0.1 * Math.sin(nowSec * 0.8)).toFixed(3)})`;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();
  }
  ctx.globalAlpha = here;
  if (here > 0.01) drawGlassHeart(rx, restS, 'rgba(186, 98, 118, 0.54)', 'rgba(254, 200, 152, 0.9)', 'rgba(254, 224, 196, 0.94)');

  ctx.restore();
}

/**
 * Look V-D: Planetary Schumann Horizon (faithful to chamber5_d_schumann_horizon mockup)
 */
function drawSchumannHorizon(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const planetR = Math.max(W * 0.78, H * 1.18);
  const planetCy = H * 0.44 + planetR;
  const kpNorm = clamp(f.kpIndex / 6.5, 0.24, 1);
  const windSpeed = clamp((f.solarWindKms || 380) / 450, 0.5, 1.8);
  const coh = clamp(f.coherence, 0, 1);

  drawVoidBackdrop(ctx, W, H, 'rgba(12, 32, 52, 0.16)');

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  const rayCount = 100;
  const halfSpan = Math.min(0.46, (W * 0.48) / planetR);
  for (let i = 0; i < rayCount; i++) {
    const u = i / (rayCount - 1);
    const ang = -Math.PI / 2 + (u - 0.5) * 2 * halfSpan;
    const bx = cx + Math.cos(ang) * planetR;
    const by = planetCy + Math.sin(ang) * planetR;

    const curtainWave =
      0.5 +
      0.5 * Math.sin(u * 14 + nowSec * 0.55 * windSpeed) * Math.cos(u * 6 - nowSec * 0.35);
    const edgeFade = Math.sin(u * Math.PI);
    const rayH = H * (0.14 + kpNorm * 0.16) * (0.45 + curtainWave * 0.85) * (0.4 + edgeFade * 0.75);

    const grad = ctx.createLinearGradient(bx, by + 6, bx, by - rayH);
    const isVioletBand = Math.sin(u * 9 + nowSec * 0.25) > 0.16;
    grad.addColorStop(0, `rgba(52, 211, 153, ${(0.36 * edgeFade).toFixed(3)})`);
    grad.addColorStop(0.35, `rgba(45, 212, 191, ${(0.26 * edgeFade).toFixed(3)})`);
    grad.addColorStop(
      0.72,
      isVioletBand
        ? `rgba(168, 85, 247, ${(0.25 * edgeFade * (0.6 + kpNorm * 0.5)).toFixed(3)})`
        : `rgba(56, 189, 248, ${(0.18 * edgeFade).toFixed(3)})`
    );
    grad.addColorStop(1, 'rgba(168, 85, 247, 0)');

    ctx.strokeStyle = grad;
    ctx.lineWidth = (W / rayCount) * 1.95;
    ctx.beginPath();
    ctx.moveTo(bx, by + 8);
    ctx.lineTo(bx + Math.sin(u * 8 + nowSec * 0.4) * 8, by - rayH);
    ctx.stroke();
  }

  ctx.globalCompositeOperation = 'source-over';
  const earthBody = ctx.createRadialGradient(cx, planetCy - planetR * 0.96, 12, cx, planetCy, planetR);
  earthBody.addColorStop(0, 'rgba(18, 56, 72, 0.95)');
  earthBody.addColorStop(0.14, 'rgba(6, 18, 34, 0.98)');
  earthBody.addColorStop(0.5, 'rgba(2, 5, 12, 1)');
  ctx.beginPath();
  ctx.arc(cx, planetCy, planetR, 0, Math.PI * 2);
  ctx.fillStyle = earthBody;
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, planetCy, planetR, 0, Math.PI * 2);
  ctx.clip();
  ctx.globalCompositeOperation = 'lighter';
  const refGrad = ctx.createRadialGradient(cx, H * 0.49, 10, cx, H * 0.53, W * 0.44);
  refGrad.addColorStop(0, 'rgba(52, 211, 153, 0.28)');
  refGrad.addColorStop(0.55, 'rgba(56, 189, 248, 0.12)');
  refGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = refGrad;
  ctx.fillRect(0, H * 0.35, W, H * 0.55);
  ctx.restore();

  ctx.globalCompositeOperation = 'lighter';
  for (const [lw, al] of [
    [12, 0.16],
    [4, 0.44],
    [1.6, 0.94]
  ] as const) {
    ctx.beginPath();
    ctx.arc(cx, planetCy, planetR, -Math.PI / 2 - halfSpan * 1.12, -Math.PI / 2 + halfSpan * 1.12);
    ctx.strokeStyle = `rgba(186, 230, 253, ${al})`;
    ctx.lineWidth = lw;
    ctx.stroke();
  }

  const ringCy = H * 0.275 - f.breathVal * 10;
  const ringRx = Math.min(W * 0.19, 215) * (0.94 + f.breathVal * 0.1 + f.beatPulse * 0.025);
  const ringRy = ringRx * 0.215;

  for (let i = 0; i < 8; i++) {
    const frac = i / 7;
    const sc = 0.74 + frac * 0.36;
    const isInnerCyan = i < 3;
    const al = (isInnerCyan ? 0.48 : 0.36 + coh * 0.35) * (0.72 + f.beatPulse * 0.28);
    ctx.beginPath();
    ctx.ellipse(cx, ringCy, ringRx * sc, ringRy * sc, 0, 0, Math.PI * 2);
    ctx.strokeStyle = isInnerCyan
      ? `rgba(103, 232, 249, ${al.toFixed(3)})`
      : `rgba(253, 224, 71, ${al.toFixed(3)})`;
    ctx.lineWidth = i === 0 || i === 7 ? 2.1 : 1.1;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.ellipse(cx, ringCy, ringRx * 1.02, ringRy * 1.02, 0, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(251, 191, 36, ${(0.24 + coh * 0.22).toFixed(3)})`;
  ctx.lineWidth = 11;
  ctx.stroke();

  ctx.restore();
}

/**
 * Look V-E: Global Peace Ripple Dome (faithful to chamber5_e_peace_ripple_dome_v2 mockup)
 */
function drawPeaceRippleDome(ctx: CanvasRenderingContext2D, f: AlienRenderFrame) {
  const { width: W, height: H, nowSec } = f;
  const cx = W * 0.5;
  const cy = H * 0.455;
  const R = Math.min(W, H) * 0.355;
  const coh = clamp(f.coherence, 0, 1);
  const pulse = f.beatPulse;

  drawVoidBackdrop(ctx, W, H, `rgba(18, 44, 78, ${(0.16 + coh * 0.1).toFixed(3)})`);

  ctx.save();

  const globeBg = ctx.createRadialGradient(cx, cy, R * 0.08, cx, cy, R);
  globeBg.addColorStop(0, 'rgba(30, 64, 118, 0.38)');
  globeBg.addColorStop(0.52, 'rgba(14, 38, 76, 0.54)');
  globeBg.addColorStop(0.88, 'rgba(10, 26, 56, 0.74)');
  globeBg.addColorStop(1, 'rgba(56, 189, 248, 0.42)');
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fillStyle = globeBg;
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();
  ctx.globalCompositeOperation = 'lighter';

  for (let l = 1; l <= 4; l++) {
    ctx.beginPath();
    ctx.arc(cx, cy, R * (l / 4.4), 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.2)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  const rot = nowSec * 0.035;
  for (let m = 0; m < 16; m++) {
    const a = rot + (m / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.16)';
    ctx.lineWidth = 0.75;
    ctx.stroke();
  }

  for (let i = 0; i < 4; i++) {
    const ph = (nowSec * 0.18 + i * 0.25) % 1;
    const rad = R * (0.08 + ph * 0.98);
    const al = Math.sin(ph * Math.PI) * (0.3 + coh * 0.36);
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.strokeStyle =
      i % 2 === 0
        ? `rgba(253, 224, 71, ${al.toFixed(3)})`
        : `rgba(103, 232, 249, ${(al * 0.85).toFixed(3)})`;
    ctx.lineWidth = 2.1 + (1 - ph) * 2.2;
    ctx.stroke();
  }
  for (let i = 0; i < f.peaceRipples.length; i++) {
    const age = (f.clockSec ?? nowSec) - f.peaceRipples[i].bornAt;
    if (age < 0 || age > 7.5) continue;
    const ph = age / 7.5;
    const rad = R * (0.06 + ph * 1.05);
    const al = (1 - ph) * (0.48 + f.peaceRipples[i].strength * 0.45);
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(254, 240, 138, ${al.toFixed(3)})`;
    ctx.lineWidth = 3.2 * (1 - ph * 0.6);
    ctx.stroke();
  }

  const beaconCount = Math.max(9, Math.min(20, f.peaceStars.length));
  for (let i = 0; i < beaconCount; i++) {
    const st = i < f.peaceStars.length ? f.peaceStars[i] : null;
    const a = rot + (st ? st.hourAngleRad : i * 2.39996);
    const dist = R * (st ? 0.28 + st.radiusNorm * 0.56 : 0.32 + ((i * 29) % 52) / 100);
    const bx = cx + Math.cos(a) * dist;
    const by = cy + Math.sin(a) * dist;

    if (i < 5) {
      const bPh = (nowSec * 0.22 + i * 0.21) % 1;
      ctx.beginPath();
      ctx.arc(bx, by, 10 + bPh * R * 0.48, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(253, 224, 71, ${(Math.sin(bPh * Math.PI) * 0.34).toFixed(3)})`;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
    drawStarFlare(ctx, bx, by, 8.5, '255, 253, 240', '251, 191, 36', 0.92, 0.7);
  }

  const coreR = R * (0.14 + pulse * 0.03 + f.breathVal * 0.02);
  drawStarFlare(ctx, cx, cy, coreR * 1.4, '255, 253, 240', '251, 191, 36', 0.98, 0.65);

  ctx.restore();

  ctx.globalCompositeOperation = 'lighter';
  for (const [lw, al] of [
    [10, 0.16],
    [2.2, 0.76]
  ] as const) {
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(125, 211, 252, ${al})`;
    ctx.lineWidth = lw;
    ctx.stroke();
  }

  ctx.restore();
}

export function renderChamber5Peace(
  ctx: CanvasRenderingContext2D,
  look: AlienLookIndex,
  frame: AlienRenderFrame
) {
  switch (look) {
    case 0:
      drawTwinTorusConstellation(ctx, frame);
      break;
    case 1:
      drawCircadianPeaceGalaxy(ctx, frame);
      break;
    case 2:
      drawTwoHeartBridge(ctx, frame);
      break;
    case 3:
      drawSchumannHorizon(ctx, frame);
      break;
    case 4:
      drawPeaceRippleDome(ctx, frame);
      break;
  }
}
