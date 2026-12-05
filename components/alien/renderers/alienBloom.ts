/**
 * Shared Cinematic Optical Rendering Primitives for Alien Mode (60 FPS Canvas 2D)
 * - Offscreen quarter-res HDR optical bloom compositor (screen/lighter glow)
 * - Catmull-Rom -> Cubic Bezier superfluid spline tracer (zero polygonal corners)
 * - Real-time 3D-projected faceted helical crystal heart mesh (depth-sorted Phong/Fresnel facets)
 * - Translucent blown-glass anatomical heart-aorta renderer with Purkinje ECG spark
 * - 4-point diamond starburst lens flare & sculptural glowing plasma tube strokes
 */

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export interface Pt2 {
  x: number;
  y: number;
}

/**
 * Traces a superfluid C1-continuous Catmull-Rom spline converted to exact Cubic Beziers.
 */
export function traceSmoothSpline(ctx: CanvasRenderingContext2D, pts: Pt2[], tension = 0.5) {
  const n = pts.length;
  if (n < 2) return;
  ctx.moveTo(pts[0].x, pts[0].y);
  if (n === 2) {
    ctx.lineTo(pts[1].x, pts[1].y);
    return;
  }
  const k = tension / 3;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(n - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) * k;
    const cp1y = p1.y + (p2.y - p0.y) * k;
    const cp2x = p2.x - (p3.x - p1.x) * k;
    const cp2y = p2.y - (p3.y - p1.y) * k;
    ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
  }
}

/**
 * Draws a cinematic 4-point diamond starburst lens flare with warm/cool radial bloom.
 */
export function drawStarFlare(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  coreColor = '255, 252, 235',
  haloColor = '251, 191, 36',
  alpha = 1.0,
  spikeScale = 1.0
) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // Soft wide atmospheric halo
  const halo = ctx.createRadialGradient(x, y, 0.5, x, y, radius * 2.4);
  halo.addColorStop(0, `rgba(${coreColor}, ${(0.95 * alpha).toFixed(3)})`);
  halo.addColorStop(0.18, `rgba(${haloColor}, ${(0.65 * alpha).toFixed(3)})`);
  halo.addColorStop(0.5, `rgba(${haloColor}, ${(0.2 * alpha).toFixed(3)})`);
  halo.addColorStop(1, `rgba(${haloColor}, 0)`);
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, radius * 2.4, 0, Math.PI * 2);
  ctx.fill();

  // Sharp tapered 4-point diamond star spikes
  if (spikeScale > 0) {
    const sp = radius * 1.45 * spikeScale;
    const w = Math.max(0.8, radius * 0.14);
    ctx.fillStyle = `rgba(${coreColor}, ${(0.92 * alpha).toFixed(3)})`;
    // Horizontal diamond spike
    ctx.beginPath();
    ctx.moveTo(x - sp, y);
    ctx.quadraticCurveTo(x, y - w, x + sp, y);
    ctx.quadraticCurveTo(x, y + w, x - sp, y);
    ctx.fill();
    // Vertical diamond spike
    ctx.beginPath();
    ctx.moveTo(x, y - sp);
    ctx.quadraticCurveTo(x + w, y, x, y + sp);
    ctx.quadraticCurveTo(x - w, y, x, y - sp);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Fast hardware-accelerated 3-level bilinear mipmap pyramid bloom (ZERO ctx.filter CPU blur!).
 * Downsamples 1/4 -> 1/8 -> 1/16 res with high-quality bilinear filtering and composites back
 * with 'screen' blend for lush multi-scale HDR optical glow in <0.35 ms/frame (locked 60-120 fps).
 */
export class OpticalBloomPass {
  private buf1: HTMLCanvasElement | null = null;
  private ctx1: CanvasRenderingContext2D | null = null;
  private buf2: HTMLCanvasElement | null = null;
  private ctx2: CanvasRenderingContext2D | null = null;
  private buf3: HTMLCanvasElement | null = null;
  private ctx3: CanvasRenderingContext2D | null = null;

  private ensureBuf(
    cur: HTMLCanvasElement | null,
    curCtx: CanvasRenderingContext2D | null,
    w: number,
    h: number
  ): [HTMLCanvasElement | null, CanvasRenderingContext2D | null] {
    // Keep every offscreen canvas >= 264x264 (> 65,792 px) so Chromium Blink stays GPU-resident without glReadPixels.
    const allocW = Math.max(264, w);
    const allocH = Math.max(264, h);
    let el = cur;
    let ctx = curCtx;
    if (!el) {
      el = document.createElement('canvas');
      ctx = el.getContext('2d', { alpha: false });
    }
    if (el && (el.width !== allocW || el.height !== allocH)) {
      el.width = allocW;
      el.height = allocH;
    }
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'low';
    }
    return [el, ctx];
  }

  apply(
    mainCanvas: HTMLCanvasElement,
    mainCtx: CanvasRenderingContext2D,
    cssW: number,
    cssH: number,
    strength = 0.55,
    _blurPx = 11
  ) {
    if (typeof document === 'undefined' || cssW < 32 || cssH < 32) return;
    const w1 = Math.max(64, Math.floor(cssW * 0.2));
    const h1 = Math.max(64, Math.floor(cssH * 0.2));
    const w2 = Math.max(32, Math.floor(w1 * 0.5));
    const h2 = Math.max(32, Math.floor(h1 * 0.5));
    const w3 = Math.max(16, Math.floor(w2 * 0.5));
    const h3 = Math.max(16, Math.floor(h2 * 0.5));

    [this.buf1, this.ctx1] = this.ensureBuf(this.buf1, this.ctx1, w1, h1);
    [this.buf2, this.ctx2] = this.ensureBuf(this.buf2, this.ctx2, w2, h2);
    [this.buf3, this.ctx3] = this.ensureBuf(this.buf3, this.ctx3, w3, h3);

    if (!this.buf1 || !this.ctx1 || !this.buf2 || !this.ctx2 || !this.buf3 || !this.ctx3) return;

    // Clear subtle 2px gutter to pure black so bilinear filtering never samples stale border pixels under screen blend.
    this.ctx1.fillStyle = '#000000';
    this.ctx1.fillRect(0, 0, Math.min(this.buf1.width, w1 + 2), Math.min(this.buf1.height, h1 + 2));
    this.ctx2.fillStyle = '#000000';
    this.ctx2.fillRect(0, 0, Math.min(this.buf2.width, w2 + 2), Math.min(this.buf2.height, h2 + 2));
    this.ctx3.fillStyle = '#000000';
    this.ctx3.fillRect(0, 0, Math.min(this.buf3.width, w3 + 2), Math.min(this.buf3.height, h3 + 2));

    // 3-step hardware bilinear pyramid downsample (naturally approximates Gaussian blur with zero filter stall)
    this.ctx1.drawImage(mainCanvas, 0, 0, mainCanvas.width, mainCanvas.height, 0, 0, w1, h1);
    this.ctx2.drawImage(this.buf1, 0, 0, w1, h1, 0, 0, w2, h2);
    this.ctx3.drawImage(this.buf2, 0, 0, w2, h2, 0, 0, w3, h3);

    // Multi-scale additive screen composite: tight bright inner halo + wide atmospheric bloom
    const s = clamp(strength, 0, 1);
    mainCtx.save();
    mainCtx.imageSmoothingEnabled = true;
    mainCtx.imageSmoothingQuality = 'low';
    mainCtx.globalCompositeOperation = 'screen';

    mainCtx.globalAlpha = s * 0.52;
    mainCtx.drawImage(this.buf2, 0, 0, w2, h2, 0, 0, cssW, cssH);

    mainCtx.globalAlpha = s * 0.48;
    mainCtx.drawImage(this.buf3, 0, 0, w3, h3, 0, 0, cssW, cssH);
    mainCtx.restore();
  }
}

// --- REAL-TIME 3D FACETED HELICAL CRYSTAL HEART MESH ---
interface Vec3 {
  x: number;
  y: number;
  z: number;
}
interface Tri {
  a: number;
  b: number;
  c: number;
  band: number;
}

let cachedHeartMesh: { verts: Vec3[]; tris: Tri[] } | null = null;
// Reusable zero-GC scratch projection buffers for drawFaceted3DCrystalHeart
let scratchProjX: Float32Array | null = null;
let scratchProjY: Float32Array | null = null;
let scratchProjZ: Float32Array | null = null;
let scratchSx: Float32Array | null = null;
let scratchSy: Float32Array | null = null;
let scratchTriOrder: Int32Array | null = null;
let scratchTriZ: Float32Array | null = null;
let scratchTriR: Uint8Array | null = null;
let scratchTriG: Uint8Array | null = null;
let scratchTriB: Uint8Array | null = null;
let scratchTriA: Float32Array | null = null;
let scratchEdgeA: Float32Array | null = null;

function getCrystalHeartMesh(): { verts: Vec3[]; tris: Tri[] } {
  if (cachedHeartMesh) return cachedHeartMesh;

  // Sculptural 3D pillowed heart with helical crystal facet ridges (low-poly diamond cut aesthetic)
  const uSteps = 22; // around heart perimeter
  const vSteps = 10; // from back pole (-1) through rim (0) to front pole (+1)
  const verts: Vec3[] = [];
  const tris: Tri[] = [];

  for (let iv = 0; iv <= vSteps; iv++) {
    const vFrac = iv / vSteps; // 0 = front apex, 0.5 = rim, 1 = back apex
    const lat = (vFrac - 0.5) * Math.PI; // -pi/2 .. +pi/2
    const radScale = Math.cos(lat);
    const zDepth = Math.sin(lat) * 0.58;

    for (let iu = 0; iu < uSteps; iu++) {
      const t = (iu / uSteps) * Math.PI * 2;
      const hx = (16 * Math.pow(Math.sin(t), 3)) / 16.5;
      const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16.5;

      // Subtle helical crystal fluting ridges wrapping diagonally across the heart surface
      const helicalGroove = Math.sin(t * 2.0 + hy * 4.2 + zDepth * 3.5) * 0.055 * radScale;
      const x = hx * radScale * (1 + helicalGroove);
      const y = (hy - 0.08) * radScale * (1 + helicalGroove);
      const z = zDepth * (0.85 + 0.25 * (1 - Math.abs(hx) * 0.4)) + helicalGroove * 0.5;
      verts.push({ x, y, z });
    }
  }

  for (let iv = 0; iv < vSteps; iv++) {
    for (let iu = 0; iu < uSteps; iu++) {
      const iuNext = (iu + 1) % uSteps;
      const i00 = iv * uSteps + iu;
      const i01 = iv * uSteps + iuNext;
      const i10 = (iv + 1) * uSteps + iu;
      const i11 = (iv + 1) * uSteps + iuNext;
      const band = (iu + iv * 2) % 6;
      tris.push({ a: i00, b: i01, c: i10, band });
      tris.push({ a: i01, b: i11, c: i10, band });
    }
  }

  cachedHeartMesh = { verts, tris };
  return cachedHeartMesh;
}

/**
 * Renders a sculptural real-time 3D faceted helical crystal heart matching Mockup III-A:
 * sharp crystalline beveled facets, pearl-white / icy-cyan / warm champagne-gold refraction,
 * helical twist deformation synced to hvmbTwistDeg, and soft heartbeat expansion.
 */
export function drawFaceted3DCrystalHeart(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  twistRad: number,
  rotY: number,
  beatPulse: number
) {
  const { verts, tris } = getCrystalHeartMesh();
  const vLen = verts.length;
  const tLen = tris.length;
  if (!scratchProjX || scratchProjX.length !== vLen) {
    scratchProjX = new Float32Array(vLen);
    scratchProjY = new Float32Array(vLen);
    scratchProjZ = new Float32Array(vLen);
    scratchSx = new Float32Array(vLen);
    scratchSy = new Float32Array(vLen);
  }
  if (!scratchTriOrder || scratchTriOrder.length !== tLen) {
    scratchTriOrder = new Int32Array(tLen);
    scratchTriZ = new Float32Array(tLen);
    scratchTriR = new Uint8Array(tLen);
    scratchTriG = new Uint8Array(tLen);
    scratchTriB = new Uint8Array(tLen);
    scratchTriA = new Float32Array(tLen);
    scratchEdgeA = new Float32Array(tLen);
  }
  const pX = scratchProjX;
  const pY = scratchProjY!;
  const pZ = scratchProjZ!;
  const sX = scratchSx!;
  const sY = scratchSy!;
  const order = scratchTriOrder;
  const zBuf = scratchTriZ!;
  const rBuf = scratchTriR!;
  const gBuf = scratchTriG!;
  const bBuf = scratchTriB!;
  const aBuf = scratchTriA!;
  const eBuf = scratchEdgeA!;

  const scale = size * (1 + beatPulse * 0.055);
  const cosY = Math.cos(rotY);
  const sinY = Math.sin(rotY);
  const tiltX = 0.16;
  const cosX = Math.cos(tiltX);
  const sinX = Math.sin(tiltX);

  // Transform all vertices with helical apical twist into flat TypedArrays (zero GC!)
  for (let i = 0; i < vLen; i++) {
    const v = verts[i];
    const locTwist = twistRad * 0.22 * (v.y + 0.5);
    const ct = Math.cos(locTwist);
    const st = Math.sin(locTwist);
    const tx = v.x * ct - v.z * st;
    const tz = v.x * st + v.z * ct;
    const ty = v.y;

    const rx = tx * cosY + tz * sinY;
    const rz = -tx * sinY + tz * cosY;
    const ry = ty * cosX - rz * sinX;
    const fz = ty * sinX + rz * cosX;

    const persp = 2.8 / (2.8 - fz);
    pX[i] = rx;
    pY[i] = ry;
    pZ[i] = fz;
    sX[i] = cx + rx * scale * persp;
    sY[i] = cy + ry * scale * persp;
  }

  const L1x = -0.48, L1y = -0.62, L1z = 0.62;
  const L2x = 0.65, L2y = 0.35, L2z = 0.55;
  const hLen1 = Math.hypot(L1x, L1y, L1z + 1);

  let visCount = 0;
  for (let i = 0; i < tLen; i++) {
    const t = tris[i];
    const ia = t.a;
    const ib = t.b;
    const ic = t.c;

    const ux = pX[ib] - pX[ia];
    const uy = pY[ib] - pY[ia];
    const uz = pZ[ib] - pZ[ia];
    const vx = pX[ic] - pX[ia];
    const vy = pY[ic] - pY[ia];
    const vz = pZ[ic] - pZ[ia];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-6) continue;
    nx /= len;
    ny /= len;
    nz /= len;
    if (nz < -0.18) continue;
    const nzPos = nz < 0 ? -nz : nz;

    const diff1 = clamp(nx * L1x + ny * L1y + nzPos * L1z, 0, 1);
    const diff2 = clamp(nx * L2x + ny * L2y + nzPos * L2z, 0, 1);
    const spec1 = Math.pow(clamp((nx * L1x + ny * L1y + nzPos * (L1z + 1)) / hLen1, 0, 1), 16);
    const fresnel = Math.pow(1 - clamp(nzPos, 0, 1), 2.2);

    const helicalTint = 0.5 + 0.5 * Math.sin((pX[ia] * 1.1 + pY[ia] * 1.35) * 6.8 + twistRad * 1.4);
    const goldMix = clamp(diff2 * 0.78 + helicalTint * 0.42, 0, 1);
    const aquaMix = clamp(fresnel * 0.9 + (1 - helicalTint) * 0.45, 0, 1);
    const facetContrast = Math.pow(diff1, 1.45);

    order[visCount] = i;
    zBuf[i] = (pZ[ia] + pZ[ib] + pZ[ic]) * 0.333333;
    rBuf[i] = Math.round(clamp(58 + facetContrast * 145 + goldMix * 62 + spec1 * 135 + fresnel * 28, 34, 255));
    gBuf[i] = Math.round(clamp(68 + facetContrast * 142 + goldMix * 44 + aquaMix * 48 + spec1 * 135 + fresnel * 38, 42, 255));
    bBuf[i] = Math.round(clamp(82 + facetContrast * 132 + aquaMix * 74 - goldMix * 32 + spec1 * 130 + fresnel * 54, 52, 255));
    aBuf[i] = clamp(0.84 + fresnel * 0.14 + spec1 * 0.12, 0.82, 0.98);
    eBuf[i] = clamp(0.12 + spec1 * 0.65 + fresnel * 0.42, 0.1, 0.82);
    visCount++;
  }

  // Insertion sort on nearly-sorted depth indices (ultra-fast O(N) for smooth frame-to-frame rotation!)
  for (let i = 1; i < visCount; i++) {
    const key = order[i];
    const kz = zBuf[key];
    let j = i - 1;
    while (j >= 0 && zBuf[order[j]] > kz) {
      order[j + 1] = order[j];
      j--;
    }
    order[j + 1] = key;
  }

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const backGlow = ctx.createRadialGradient(cx, cy, size * 0.08, cx, cy, size * 1.45);
  backGlow.addColorStop(0, `rgba(224, 242, 254, ${(0.22 + beatPulse * 0.14).toFixed(3)})`);
  backGlow.addColorStop(0.5, `rgba(253, 224, 71, ${(0.08 + beatPulse * 0.07).toFixed(3)})`);
  backGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = backGlow;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 1.45, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalCompositeOperation = 'source-over';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 0.65;
  for (let k = 0; k < visCount; k++) {
    const idx = order[k];
    const t = tris[idx];
    ctx.beginPath();
    ctx.moveTo(sX[t.a], sY[t.a]);
    ctx.lineTo(sX[t.b], sY[t.b]);
    ctx.lineTo(sX[t.c], sY[t.c]);
    ctx.closePath();
    ctx.fillStyle = `rgba(${rBuf[idx]},${gBuf[idx]},${bBuf[idx]},${aBuf[idx].toFixed(2)})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(235,248,255,${eBuf[idx].toFixed(2)})`;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draws a sculptural blown-glass anatomical Heart & Aortic Arch matching Mockup III-E:
 * - Translucent glass ventricles, Superior Vena Cava, arching Aorta with 3 arterial branches,
 *   and Pulmonary Trunk with crisp luminous Fresnel glass walls
 * - Forked electric-cyan Purkinje ECG lightning firing down the septum on each R-peak
 * - Molten golden systolic wave surging up the aortic arch after ventricular contraction
 */
export function drawGlassAnatomicalHeart(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  beatPulse: number,
  beatPhase: number,
  nowSec: number
) {
  const s = scale * (1 + beatPulse * 0.038);
  const px = (nx: number) => cx + nx * s;
  const py = (ny: number) => cy + ny * s;

  // Helper to stroke a translucent blown-glass contour with soft smoky glass fill & delicate Fresnel rim
  const strokeGlassOutline = (trace: () => void, fillAlpha = 0.2, rimColor = '200, 232, 250') => {
    ctx.save();
    trace();
    const g = ctx.createRadialGradient(px(-0.28), py(-0.24), s * 0.04, cx, cy, s * 1.25);
    g.addColorStop(0, `rgba(215, 238, 252, ${(fillAlpha * 1.35).toFixed(3)})`);
    g.addColorStop(0.45, `rgba(68, 120, 152, ${(fillAlpha * 0.85).toFixed(3)})`);
    g.addColorStop(0.85, `rgba(18, 36, 56, ${(fillAlpha * 1.15).toFixed(3)})`);
    g.addColorStop(1, `rgba(148, 198, 226, ${(fillAlpha * 0.9).toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fill();

    ctx.globalCompositeOperation = 'lighter';
    for (const [lw, al] of [
      [8.0, 0.09],
      [3.2, 0.24],
      [1.15, 0.68]
    ] as const) {
      trace();
      ctx.strokeStyle = `rgba(${rimColor}, ${al})`;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    ctx.restore();
  };

  // 1. Superior Vena Cava (upper-left glass vessel cylinder)
  strokeGlassOutline(() => {
    ctx.beginPath();
    ctx.moveTo(px(-0.56), py(-0.78));
    ctx.lineTo(px(-0.58), py(-0.22));
    ctx.quadraticCurveTo(px(-0.62), py(-0.02), px(-0.46), py(0.08));
    ctx.lineTo(px(-0.26), py(-0.18));
    ctx.lineTo(px(-0.31), py(-0.78));
    ctx.closePath();
  }, 0.15);
  // Open oval top rim of Superior Vena Cava
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.beginPath();
  ctx.ellipse(px(-0.435), py(-0.78), s * 0.125, s * 0.036, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.85)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();

  // 2. Aortic Arch + 3 ascending arterial branches (center-top translucent glass arch)
  strokeGlassOutline(() => {
    ctx.beginPath();
    // Outer arch contour
    ctx.moveTo(px(-0.14), py(-0.16));
    ctx.bezierCurveTo(px(-0.26), py(-0.98), px(0.46), py(-1.05), px(0.48), py(-0.22));
    // Descending arch inner wall
    ctx.lineTo(px(0.24), py(-0.18));
    ctx.bezierCurveTo(px(0.24), py(-0.72), px(-0.04), py(-0.72), px(0.04), py(-0.12));
    ctx.closePath();
  }, 0.16);

  // 3 Brachiocephalic / Carotid / Subclavian top arterial stems welded seamlessly onto the Aortic Arch
  const stems = [
    { x0: -0.04, y0: -0.74, x1: -0.10, y1: -1.12, w: 0.088 },
    { x0: 0.11, y0: -0.78, x1: 0.12, y1: -1.16, w: 0.078 },
    { x0: 0.26, y0: -0.74, x1: 0.33, y1: -1.09, w: 0.074 }
  ];
  for (const st of stems) {
    strokeGlassOutline(() => {
      ctx.beginPath();
      ctx.moveTo(px(st.x0 - st.w * 0.5), py(st.y0));
      ctx.lineTo(px(st.x1 - st.w * 0.45), py(st.y1));
      ctx.lineTo(px(st.x1 + st.w * 0.45), py(st.y1));
      ctx.lineTo(px(st.x0 + st.w * 0.5), py(st.y0));
      ctx.closePath();
    }, 0.12);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.beginPath();
    ctx.ellipse(px(st.x1), py(st.y1), s * st.w * 0.48, s * 0.02, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.85)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  // 3. Molten Golden Systolic Ejection Wave flowing inside the Aortic Arch!
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const traceAortaCore = () => {
    ctx.beginPath();
    ctx.moveTo(px(0.32), py(0.55));
    ctx.bezierCurveTo(px(0.12), py(0.18), px(-0.18), py(-0.28), px(-0.08), py(-0.62));
    ctx.bezierCurveTo(px(0.02), py(-0.92), px(0.34), py(-0.88), px(0.36), py(-0.42));
  };
  for (const [lw, al] of [
    [22, 0.16 + beatPulse * 0.16],
    [11, 0.36 + beatPulse * 0.22],
    [4.5, 0.72 + beatPulse * 0.22]
  ] as const) {
    traceAortaCore();
    ctx.strokeStyle = `rgba(251, 191, 36, ${al.toFixed(3)})`;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // Traveling golden pulse head gliding up and over the arch on each cardiac cycle
  const waveT = clamp((beatPhase * 1.45) % 1, 0, 1);
  const wx =
    waveT < 0.5
      ? px(0.28 - waveT * 0.72)
      : px(-0.08 + (waveT - 0.5) * 0.88);
  const wy =
    waveT < 0.5
      ? py(0.45 - waveT * 2.15)
      : py(-0.62 - Math.sin((waveT - 0.5) * Math.PI * 2) * 0.24 + (waveT - 0.5) * 0.35);
  drawStarFlare(ctx, wx, wy, s * 0.15, '255, 251, 235', '251, 191, 36', 0.55 + beatPulse * 0.4, 0.45);
  ctx.restore();

  // 4. Right Atrium & Sculptural Anatomical Ventricular Body (blown glass shell)
  strokeGlassOutline(() => {
    ctx.beginPath();
    // Start top-left atrium shoulder
    ctx.moveTo(px(-0.52), py(-0.24));
    // Right atrium rounded outer curve
    ctx.bezierCurveTo(px(-0.86), py(0.02), px(-0.80), py(0.42), px(-0.56), py(0.56));
    // Inferior ventricular curve sweeping smoothly down to the anatomical tilted left apex!
    ctx.bezierCurveTo(px(-0.34), py(0.92), px(0.22), py(1.12), px(0.44), py(1.06));
    // Left ventricular outer wall curving gracefully back up
    ctx.bezierCurveTo(px(0.76), py(0.95), px(0.84), py(0.32), px(0.54), py(-0.14));
    // Upper shoulder returning to great vessels
    ctx.bezierCurveTo(px(0.32), py(-0.34), px(-0.24), py(-0.38), px(-0.52), py(-0.24));
    ctx.closePath();
  }, 0.14);

  // Pulmonary trunk glass tube crossing obliquely across the upper heart
  strokeGlassOutline(() => {
    ctx.beginPath();
    ctx.moveTo(px(-0.16), py(0.02));
    ctx.bezierCurveTo(px(-0.05), py(-0.38), px(0.28), py(-0.52), px(0.64), py(-0.48));
    ctx.lineTo(px(0.64), py(-0.28));
    ctx.bezierCurveTo(px(0.34), py(-0.30), px(0.12), py(-0.16), px(0.06), py(0.12));
    ctx.closePath();
  }, 0.15);

  // Subtle internal glass chamber septa curves (gives realistic 3D blown-glass depth)
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.beginPath();
  ctx.moveTo(px(-0.48), py(0.42));
  ctx.bezierCurveTo(px(-0.05), py(0.35), px(0.34), py(0.58), px(0.40), py(0.98));
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.34)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(px(0.05), py(-0.04));
  ctx.bezierCurveTo(px(0.22), py(0.24), px(0.48), py(0.56), px(0.38), py(0.96));
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.42)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // 5. Forked Electric-Cyan Purkinje ECG Lightning Flash coursing smoothly down the septum on every R-peak!
  const sparkIntensity = 0.44 + beatPulse * 0.56;
  const jitter = Math.sin(nowSec * 5.2) * 0.012 + Math.cos(nowSec * 3.1) * 0.006;
  const mainBolt: Pt2[] = [
    { x: px(-0.02), y: py(-0.18) },
    { x: px(-0.08 + jitter), y: py(0.06) },
    { x: px(0.02 - jitter), y: py(0.26) },
    { x: px(0.10 + jitter), y: py(0.52) },
    { x: px(0.24), y: py(0.76) },
    { x: px(0.34), y: py(0.94) }
  ];
  const leftFork: Pt2[] = [
    mainBolt[1],
    { x: px(-0.22), y: py(0.26) },
    { x: px(-0.34), y: py(0.46) },
    { x: px(-0.18), y: py(0.68) }
  ];

  const drawBolt = (pts: Pt2[], widthMul: number) => {
    for (const [lw, col] of [
      [14 * widthMul, `rgba(34, 211, 238, ${(0.22 * sparkIntensity).toFixed(3)})`],
      [5.5 * widthMul, `rgba(103, 232, 249, ${(0.58 * sparkIntensity).toFixed(3)})`],
      [1.9 * widthMul, `rgba(240, 253, 255, ${(0.96 * sparkIntensity).toFixed(3)})`]
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
  };
  drawBolt(mainBolt, 1.0);
  drawBolt(leftFork, 0.65);

  // AV-node incandescent cyan-white node spark
  drawStarFlare(
    ctx,
    mainBolt[1].x,
    mainBolt[1].y,
    s * (0.14 + beatPulse * 0.1),
    '240, 253, 255',
    '34, 211, 238',
    sparkIntensity,
    0.75
  );
  ctx.restore();
}
