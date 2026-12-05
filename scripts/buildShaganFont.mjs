#!/usr/bin/env node
/**
 * Shag-An ("Heart-Star") Neo-Sumerian Cuneiform TrueType Font Compiler
 * Zero-dependency SFNT/TTF generator producing OTS-compliant binary outlines
 * built strictly from the four Mesopotamian reed-stylus primitives:
 *   1. Vertical nail-wedge (wedgeV)
 *   2. Horizontal reed-wedge (wedgeH)
 *   3. Oblique wedge (wedgeDiag)
 *   4. Tilted-reed Winkelhaken corner impression (winkelhaken)
 *
 * Output: public/fonts/ShaganCuneiform.ttf
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, '..', 'public', 'fonts', 'ShaganCuneiform.ttf');

// ---------------------------------------------------------------------------
// 1. Reed-Stylus Geometry Primitives (Y-up 1000 UPM coordinate space)
// ---------------------------------------------------------------------------

/**
 * Enforce clockwise winding in Y-up TrueType space (signed shoelace area < 0)
 * and strip consecutive duplicates / collinear micro-artifacts.
 */
function normalizeContour(pts) {
  const rounded = pts.map(([x, y]) => [Math.round(x), Math.round(y)]);
  const dedup = [];
  for (const p of rounded) {
    const prev = dedup[dedup.length - 1];
    if (!prev || prev[0] !== p[0] || prev[1] !== p[1]) {
      dedup.push(p);
    }
  }
  if (dedup.length > 1) {
    const first = dedup[0];
    const last = dedup[dedup.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) {
      dedup.pop();
    }
  }
  if (dedup.length < 3) return null;

  let twiceArea = 0;
  for (let i = 0; i < dedup.length; i++) {
    const [x1, y1] = dedup[i];
    const [x2, y2] = dedup[(i + 1) % dedup.length];
    twiceArea += x1 * y2 - x2 * y1;
  }
  // In Y-up space, clockwise outer contours must have negative signed area
  if (twiceArea > 0) {
    dedup.reverse();
  }
  return dedup;
}

/**
 * Vertical nail-wedge: concave V-notched top crown flaring cleanly to a razor spine.
 */
function wedgeV(cx, topY, botY, headW = 74, headH = 122, tailW = 14) {
  const dir = topY >= botY ? 1 : -1;
  const span = Math.abs(topY - botY);
  const hH = Math.min(headH, span * 0.48);
  const hw = headW * 0.5;
  const tw = tailW * 0.5;
  const notchY = topY - dir * (hH * 0.28);
  const neckY = topY - dir * hH;
  const tipStartY = botY + dir * Math.min(28, span * 0.14);

  return normalizeContour([
    [cx - hw, topY],
    [cx, notchY],
    [cx + hw, topY],
    [cx + tw * 1.35, neckY],
    [cx + tw, tipStartY],
    [cx, botY],
    [cx - tw, tipStartY],
    [cx - tw * 1.35, neckY]
  ]);
}

/**
 * Horizontal reed-wedge: left concave crown tapering rightward to a needle tip.
 */
function wedgeH(leftX, rightX, cy, headH = 70, headW = 118, tailH = 14) {
  const dir = rightX >= leftX ? 1 : -1;
  const span = Math.abs(rightX - leftX);
  const hW = Math.min(headW, span * 0.48);
  const hh = headH * 0.5;
  const th = tailH * 0.5;
  const notchX = leftX + dir * (hW * 0.28);
  const neckX = leftX + dir * hW;
  const tipStartX = rightX - dir * Math.min(28, span * 0.14);

  return normalizeContour([
    [leftX, cy + hh],
    [notchX, cy],
    [leftX, cy - hh],
    [neckX, cy - th * 1.35],
    [tipStartX, cy - th],
    [rightX, cy],
    [tipStartX, cy + th],
    [neckX, cy + th * 1.35]
  ]);
}

/**
 * Oblique/diagonal reed-wedge from notched head (x0, y0) tapering to tip (x1, y1).
 */
function wedgeDiag(x0, y0, x1, y1, headW = 66, headL = 108, tailW = 12) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 20) return null;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;

  const hL = Math.min(headL, len * 0.48);
  const hw = headW * 0.5;
  const tw = tailW * 0.5;
  const tipLen = Math.min(26, len * 0.14);

  const notchX = x0 + ux * (hL * 0.28);
  const notchY = y0 + uy * (hL * 0.28);
  const neckX = x0 + ux * hL;
  const neckY = y0 + uy * hL;
  const tipBaseX = x1 - ux * tipLen;
  const tipBaseY = y1 - uy * tipLen;

  return normalizeContour([
    [x0 + px * hw, y0 + py * hw],
    [notchX, notchY],
    [x0 - px * hw, y0 - py * hw],
    [neckX - px * (tw * 1.35), neckY - py * (tw * 1.35)],
    [tipBaseX - px * tw, tipBaseY - py * tw],
    [x1, y1],
    [tipBaseX + px * tw, tipBaseY + py * tw],
    [neckX + px * (tw * 1.35), neckY + py * (tw * 1.35)]
  ]);
}

/**
 * Signature Mesopotamian Winkelhaken: tilted-reed corner impression chevron.
 * Default rotDeg=0 opens rightward (`<` pointing left).
 */
function winkelhaken(cx, cy, size = 115, rotDeg = 0) {
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const s = size;
  const local = [
    [-s * 0.55, 0],
    [s * 0.48, s * 0.68],
    [s * 0.20, s * 0.14],
    [s * 0.46, 0],
    [s * 0.20, -s * 0.14],
    [s * 0.48, -s * 0.68]
  ];
  return normalizeContour(
    local.map(([lx, ly]) => [cx + lx * cos - ly * sin, cy + lx * sin + ly * cos])
  );
}

// ---------------------------------------------------------------------------
// 2. Glyph Definitions (16 Logograms, 26 Phonetics, 10 Numerals, 4 Dividers)
// ---------------------------------------------------------------------------

function makeGlyph(codePoints, advanceWidth, contours) {
  const clean = contours.filter(Boolean);
  return { codePoints, advanceWidth, contours: clean };
}

const GLYPHS = [];

// Glyph 0: .notdef (sleek notched cuneiform diamond)
GLYPHS.push({
  codePoints: [],
  advanceWidth: 620,
  contours: [
    wedgeDiag(140, 620, 480, 620, 56, 95, 12),
    wedgeDiag(480, 120, 140, 120, 56, 95, 12),
    wedgeV(310, 720, 20, 62, 100, 12)
  ].filter(Boolean)
});

// Glyph 1: Space (U+0020, U+00A0)
GLYPHS.push({
  codePoints: [0x0020, 0x00a0],
  advanceWidth: 420,
  contours: []
});

// --- 16 Sacred Biofeedback Logograms (U+E100 .. U+E10F) ---

// U+E100 AN (Star / Cosmos — classic Sumerian DINGIR 8-ray cuneiform star)
GLYPHS.push(
  makeGlyph([0xe100], 880, [
    wedgeV(440, 790, -40, 72, 118, 13),
    wedgeH(80, 800, 375, 68, 118, 13),
    wedgeDiag(160, 655, 720, 95, 60, 105, 11),
    wedgeDiag(160, 95, 720, 655, 60, 105, 11)
  ])
);

// U+E101 SHAG (Heart — symmetrical folded chamber + twin inner Winkelhaken)
GLYPHS.push(
  makeGlyph([0xe101], 880, [
    wedgeDiag(140, 680, 440, 30, 76, 120, 14),
    wedgeDiag(740, 680, 440, 30, 76, 120, 14),
    wedgeH(210, 670, 680, 64, 110, 12),
    winkelhaken(350, 430, 110, -22),
    winkelhaken(530, 430, 110, 202),
    wedgeV(440, 590, 210, 54, 96, 12)
  ])
);

// U+E102 ZI (Breath / Life — twin ascending/descending air wedges + diagonal vents)
GLYPHS.push(
  makeGlyph([0xe102], 840, [
    wedgeH(90, 750, 610, 68, 118, 14),
    wedgeH(90, 750, 170, 68, 118, 14),
    wedgeDiag(220, 510, 650, 280, 58, 100, 12),
    wedgeDiag(220, 270, 650, 500, 58, 100, 12),
    wedgeV(155, 730, 50, 64, 106, 13)
  ])
);

// U+E103 SHIR (Song / Harmonic Wave — triple horizontal resonance bars + harmonic ticks)
GLYPHS.push(
  makeGlyph([0xe103], 860, [
    wedgeH(90, 770, 630, 62, 112, 12),
    wedgeH(130, 770, 390, 62, 112, 12),
    wedgeH(90, 770, 150, 62, 112, 12),
    wedgeV(460, 760, 20, 66, 108, 13),
    wedgeV(630, 710, 70, 56, 94, 11)
  ])
);

// U+E104 KU (Pure Gold / Coherence Lock — tripartite crowned radiant anvil)
GLYPHS.push(
  makeGlyph([0xe104], 860, [
    wedgeV(250, 760, 80, 68, 116, 13),
    wedgeV(430, 800, 40, 74, 124, 14),
    wedgeV(610, 760, 80, 68, 116, 13),
    wedgeH(110, 750, 450, 60, 108, 12),
    wedgeH(170, 690, 210, 56, 100, 12),
    winkelhaken(430, 650, 95, 90)
  ])
);

// U+E105 ME (Cosmic Law / 1/f Fractality — nested architectural cuneiform lattice)
GLYPHS.push(
  makeGlyph([0xe105], 860, [
    wedgeV(200, 760, 40, 68, 112, 13),
    wedgeV(430, 690, 110, 58, 96, 12),
    wedgeV(660, 760, 40, 68, 112, 13),
    wedgeH(100, 760, 680, 62, 110, 12),
    wedgeH(160, 700, 390, 56, 98, 11),
    wedgeH(100, 760, 100, 62, 110, 12)
  ])
);

// U+E106 KI (Earth / Somatic Vessel — grounded enclosure + inner seed Winkelhaken)
GLYPHS.push(
  makeGlyph([0xe106], 860, [
    wedgeH(110, 750, 710, 68, 116, 13),
    wedgeH(110, 750, 70, 68, 116, 13),
    wedgeV(170, 710, 70, 64, 106, 13),
    wedgeV(690, 710, 70, 64, 106, 13),
    winkelhaken(385, 390, 130, 0),
    wedgeV(530, 550, 230, 56, 96, 12)
  ])
);

// U+E107 A (Water / Tide — Sumerian A twin tall vertical streams + ripple chevron)
GLYPHS.push(
  makeGlyph([0xe107], 820, [
    wedgeV(235, 780, 20, 74, 124, 14),
    wedgeV(435, 780, 20, 74, 124, 14),
    wedgeV(615, 650, 140, 60, 102, 12),
    winkelhaken(615, 725, 92, -90),
    wedgeH(120, 720, 340, 52, 92, 11)
  ])
);

// U+E108 SILIM (Peace / Union — twin symmetric mirror wedges across stillness axis)
GLYPHS.push(
  makeGlyph([0xe108], 880, [
    wedgeH(90, 790, 390, 68, 120, 14),
    wedgeDiag(180, 680, 440, 455, 66, 106, 13),
    wedgeDiag(700, 680, 440, 455, 66, 106, 13),
    wedgeDiag(180, 100, 440, 325, 66, 106, 13),
    wedgeDiag(700, 100, 440, 325, 66, 106, 13),
    wedgeV(440, 770, 10, 58, 98, 12)
  ])
);

// U+E109 U (Cycle / Time / Orbit — opposing celestial Winkelhaken crescents)
GLYPHS.push(
  makeGlyph([0xe109], 820, [
    winkelhaken(255, 390, 180, 0),
    winkelhaken(565, 390, 180, 180),
    wedgeV(410, 720, 530, 58, 92, 12),
    wedgeV(410, 250, 60, 58, 92, 12)
  ])
);

// U+E10A NE (Spark / Bioelectric Impulse — three-ray oblique wedge burst)
GLYPHS.push(
  makeGlyph([0xe10a], 860, [
    wedgeDiag(130, 390, 750, 390, 74, 122, 14),
    wedgeDiag(170, 690, 690, 180, 66, 110, 13),
    wedgeDiag(170, 90, 690, 600, 66, 110, 13),
    wedgeV(340, 760, 20, 60, 102, 12)
  ])
);

// U+E10B DIM (Loom / Weave — interlocking crossed cuneiform trellis)
GLYPHS.push(
  makeGlyph([0xe10b], 860, [
    wedgeDiag(140, 720, 720, 80, 64, 108, 12),
    wedgeDiag(720, 720, 140, 80, 64, 108, 12),
    wedgeV(250, 740, 60, 58, 98, 12),
    wedgeV(610, 740, 60, 58, 98, 12),
    wedgeH(120, 740, 390, 58, 102, 12)
  ])
);

// U+E10C KUR (Horizon / Ridge — stepped tripartite mountain-horizon wedges)
GLYPHS.push(
  makeGlyph([0xe10c], 880, [
    wedgeDiag(100, 500, 320, 220, 68, 108, 13),
    wedgeDiag(310, 720, 560, 220, 74, 118, 14),
    wedgeDiag(540, 540, 780, 220, 68, 108, 13),
    wedgeH(90, 790, 135, 66, 118, 13)
  ])
);

// U+E10D GAL (Great / Cathedral Resonance — towering vertical spine + triple ribs)
GLYPHS.push(
  makeGlyph([0xe10d], 840, [
    wedgeV(240, 790, -20, 78, 128, 15),
    wedgeH(310, 760, 640, 64, 110, 13),
    wedgeH(310, 720, 400, 64, 110, 13),
    wedgeH(310, 760, 160, 64, 110, 13),
    winkelhaken(130, 400, 105, 0)
  ])
);

// U+E10E IGI (Inner Eye / Aperture — ocular Winkelhaken diamond + vertical pupil wedge)
GLYPHS.push(
  makeGlyph([0xe10e], 860, [
    winkelhaken(230, 390, 155, 0),
    winkelhaken(630, 390, 155, 180),
    wedgeV(430, 700, 80, 66, 108, 13),
    wedgeH(130, 730, 710, 56, 98, 12),
    wedgeH(130, 730, 70, 56, 98, 12)
  ])
);

// U+E10F GUR (Torus / Ring / Loop — four-quadrant cyclic cuneiform seal)
GLYPHS.push(
  makeGlyph([0xe10f], 860, [
    wedgeH(140, 720, 700, 62, 108, 12),
    wedgeH(720, 140, 90, 62, 108, 12),
    wedgeV(140, 700, 90, 62, 108, 12),
    wedgeV(720, 90, 700, 62, 108, 12),
    winkelhaken(430, 395, 118, 45)
  ])
);

// --- 26 Neo-Sumerian Phonetic Wedge Glyphs (U+E110 .. U+E129 + ASCII A-Z / a-z) ---

const PHONETIC_SPECS = [
  // A (a): twin converging obliques + base horizontal
  [680, [wedgeDiag(140, 730, 340, 80, 68, 112, 13), wedgeDiag(540, 730, 340, 80, 68, 112, 13), wedgeH(140, 540, 310, 56, 98, 12)]],
  // B (ba): tall vertical spine + twin right horizontals
  [660, [wedgeV(190, 740, 40, 70, 116, 13), wedgeH(250, 580, 580, 60, 104, 12), wedgeH(250, 580, 220, 60, 104, 12)]],
  // C (ca): wide left Winkelhaken + upper/lower cap wedges
  [640, [winkelhaken(280, 390, 165, 0), wedgeH(180, 560, 680, 56, 98, 12), wedgeH(180, 560, 100, 56, 98, 12)]],
  // D (da): vertical spine + right-pointing oblique cradle
  [660, [wedgeV(190, 740, 40, 70, 116, 13), wedgeDiag(240, 670, 570, 390, 62, 104, 12), wedgeDiag(240, 110, 570, 390, 62, 104, 12)]],
  // E (en): three crisp stepped horizontals + left reed bar
  [660, [wedgeV(175, 740, 40, 64, 108, 13), wedgeH(235, 580, 650, 58, 100, 12), wedgeH(235, 530, 390, 58, 100, 12), wedgeH(235, 580, 130, 58, 100, 12)]],
  // F (fa): vertical + upper twin horizontals + corner hook
  [640, [wedgeV(195, 740, 40, 70, 114, 13), wedgeH(245, 570, 640, 60, 104, 12), wedgeH(245, 500, 380, 58, 100, 12)]],
  // G (ga): vertical + twin horizontals + downward sentinel wedge
  [680, [wedgeH(130, 570, 670, 60, 104, 12), wedgeV(190, 670, 80, 66, 110, 13), wedgeH(250, 580, 130, 60, 104, 12), wedgeV(510, 420, 80, 60, 100, 12)]],
  // H (ha): twin tall verticals + twin bridge bars
  [680, [wedgeV(195, 740, 40, 68, 114, 13), wedgeV(485, 740, 40, 68, 114, 13), wedgeH(140, 540, 470, 54, 96, 11), wedgeH(140, 540, 290, 54, 96, 11)]],
  // I (i): single majestic notched vertical + twin flanking hooks
  [540, [wedgeV(270, 760, 30, 76, 124, 14), winkelhaken(135, 400, 85, 0), winkelhaken(405, 400, 85, 180)]],
  // J (ja): tall vertical + basal upward hook
  [580, [wedgeV(340, 750, 80, 70, 116, 13), wedgeDiag(140, 260, 340, 80, 60, 100, 12), wedgeH(160, 480, 670, 56, 96, 12)]],
  // K (ku): vertical spine + diverging twin chevron blades
  [660, [wedgeV(190, 740, 40, 70, 116, 13), wedgeDiag(550, 700, 230, 390, 64, 106, 13), wedgeDiag(230, 390, 560, 70, 64, 106, 13)]],
  // L (la): vertical spine + strong basal horizontal
  [640, [wedgeV(200, 740, 60, 70, 116, 13), wedgeH(160, 560, 120, 66, 112, 13), winkelhaken(410, 420, 100, 0)]],
  // M (ma): twin outer verticals + suspended center chevron
  [720, [wedgeV(180, 740, 40, 68, 112, 13), wedgeV(540, 740, 40, 68, 112, 13), wedgeDiag(180, 690, 360, 310, 60, 100, 12), wedgeDiag(540, 690, 360, 310, 60, 100, 12)]],
  // N (na): twin verticals + diagonal bridge
  [680, [wedgeV(185, 740, 40, 68, 112, 13), wedgeV(495, 740, 40, 68, 112, 13), wedgeDiag(185, 690, 495, 90, 62, 104, 12)]],
  // O (u2): double nested Winkelhaken diamond
  [680, [winkelhaken(225, 390, 145, 0), winkelhaken(455, 390, 145, 180), wedgeH(220, 460, 660, 50, 88, 11)]],
  // P (pa): vertical + upper wedge bracket
  [640, [wedgeV(195, 740, 40, 70, 116, 13), wedgeH(240, 560, 670, 60, 104, 12), wedgeV(515, 670, 360, 60, 100, 12), wedgeH(240, 530, 380, 56, 98, 12)]],
  // Q (qa): diamond eye + descending tail wedge
  [680, [winkelhaken(230, 430, 140, 0), winkelhaken(450, 430, 140, 180), wedgeDiag(380, 320, 590, 30, 62, 104, 13)]],
  // R (ra): vertical + bracket + descending leg
  [660, [wedgeV(190, 740, 40, 70, 116, 13), wedgeH(235, 550, 670, 58, 100, 12), wedgeH(235, 520, 410, 58, 100, 12), wedgeDiag(260, 410, 560, 60, 64, 106, 13)]],
  // S (sa): opposing staggered horizontals + center oblique
  [640, [wedgeH(140, 540, 670, 60, 104, 12), wedgeDiag(200, 620, 460, 160, 60, 102, 12), wedgeH(140, 540, 110, 60, 104, 12)]],
  // T (ta): wide crown horizontal + central vertical
  [660, [wedgeH(100, 560, 675, 70, 118, 14), wedgeV(330, 675, 40, 72, 120, 14), winkelhaken(190, 340, 88, 0)]],
  // U (u): twin uprights + basal tie wedge
  [660, [wedgeV(195, 740, 120, 68, 114, 13), wedgeV(465, 740, 120, 68, 114, 13), wedgeH(150, 520, 110, 62, 108, 13)]],
  // V (va): converging twin descending obliques
  [660, [wedgeDiag(145, 730, 330, 50, 70, 114, 13), wedgeDiag(515, 730, 330, 50, 70, 114, 13)]],
  // W (wa): double W-chevron wedge assembly
  [760, [wedgeDiag(120, 730, 260, 60, 62, 104, 12), wedgeDiag(380, 620, 260, 60, 58, 98, 12), wedgeDiag(380, 620, 500, 60, 58, 98, 12), wedgeDiag(640, 730, 500, 60, 62, 104, 12)]],
  // X (xa): clean crossed oblique blades
  [660, [wedgeDiag(140, 720, 520, 60, 68, 112, 13), wedgeDiag(520, 720, 140, 60, 68, 112, 13)]],
  // Y (ya): twin upper converging arms + vertical stem
  [640, [wedgeDiag(140, 730, 320, 390, 66, 108, 13), wedgeDiag(500, 730, 320, 390, 66, 108, 13), wedgeV(320, 440, 40, 70, 112, 13)]],
  // Z (zi): twin parallel bars + diagonal Z-slash
  [660, [wedgeH(130, 550, 670, 62, 106, 12), wedgeDiag(520, 670, 140, 110, 64, 108, 13), wedgeH(130, 550, 110, 62, 106, 12)]]
];

PHONETIC_SPECS.forEach(([adv, contours], idx) => {
  const upperCp = 0x41 + idx;
  const lowerCp = 0x61 + idx;
  const puaCp = 0xe110 + idx;
  GLYPHS.push(makeGlyph([upperCp, lowerCp, puaCp], adv, contours));
});

// --- 10 Sexagesimal-Inspired Cuneiform Numerals (U+E12A .. U+E133 + ASCII 0-9) ---

function makeDigitContours(n) {
  if (n === 0) {
    return [winkelhaken(220, 390, 135, 0), winkelhaken(400, 390, 135, 180)];
  }
  const contours = [];
  const rows = n <= 3 ? [n] : n <= 6 ? [3, n - 3] : [3, 3, n - 6];
  const rowCount = rows.length;
  const totalH = rowCount === 1 ? 660 : rowCount === 2 ? 320 : 210;
  const gapY = rowCount === 1 ? 0 : rowCount === 2 ? 70 : 48;
  const startTop = 730;
  for (let r = 0; r < rowCount; r++) {
    const count = rows[r];
    const topY = startTop - r * (totalH + gapY);
    const botY = topY - totalH;
    const spacing = 148;
    const startX = 330 - ((count - 1) * spacing) / 2;
    for (let c = 0; c < count; c++) {
      contours.push(
        wedgeV(
          startX + c * spacing,
          topY,
          botY,
          rowCount === 1 ? 74 : 62,
          rowCount === 1 ? 120 : 88,
          13
        )
      );
    }
  }
  return contours;
}

for (let d = 0; d <= 9; d++) {
  GLYPHS.push(makeGlyph([0x30 + d, 0xe12a + d], 660, makeDigitContours(d)));
}

// --- 4 Cuneiform Structural Dividers (U+E134 .. U+E137 + ASCII punctuation) ---

// U+E134 Word divider (also · U+00B7, : U+003A)
GLYPHS.push(
  makeGlyph([0xe134, 0x00b7, 0x003a], 420, [
    wedgeV(210, 580, 410, 62, 85, 12),
    wedgeV(210, 340, 170, 62, 85, 12)
  ])
);

// U+E135 Compound hyphen-wedge (also - U+002D, — U+2014)
GLYPHS.push(
  makeGlyph([0xe135, 0x002d, 0x2014], 480, [wedgeH(90, 390, 390, 56, 95, 12)])
);

// U+E136 Tablet register bar (also . U+002E, / U+002F)
GLYPHS.push(
  makeGlyph([0xe136, 0x002e, 0x002f], 440, [
    wedgeV(220, 740, 40, 62, 102, 12),
    wedgeH(120, 320, 540, 44, 72, 10),
    wedgeH(120, 320, 240, 44, 72, 10)
  ])
);

// U+E137 Clause pause Winkelhaken (also , U+002C, ; U+003B)
GLYPHS.push(
  makeGlyph([0xe137, 0x002c, 0x003b], 380, [winkelhaken(190, 250, 115, 0)])
);

// ---------------------------------------------------------------------------
// 3. Binary SFNT / TrueType Table Builders
// ---------------------------------------------------------------------------

class BinWriter {
  constructor(size) {
    this.buf = Buffer.alloc(size);
    this.pos = 0;
  }
  u8(v) {
    this.buf.writeUInt8(v & 0xff, this.pos);
    this.pos += 1;
  }
  u16(v) {
    this.buf.writeUInt16BE(v & 0xffff, this.pos);
    this.pos += 2;
  }
  i16(v) {
    this.buf.writeInt16BE(v, this.pos);
    this.pos += 2;
  }
  u32(v) {
    this.buf.writeUInt32BE(v >>> 0, this.pos);
    this.pos += 4;
  }
  i32(v) {
    this.buf.writeInt32BE(v, this.pos);
    this.pos += 4;
  }
  ascii(str) {
    this.buf.write(str, this.pos, str.length, 'ascii');
    this.pos += str.length;
  }
  bytes(b) {
    b.copy(this.buf, this.pos);
    this.pos += b.length;
  }
}

function calcChecksum(buf) {
  let sum = 0;
  const len = buf.length;
  for (let i = 0; i < len; i += 4) {
    const word =
      ((buf[i] ?? 0) << 24) |
      ((buf[i + 1] ?? 0) << 16) |
      ((buf[i + 2] ?? 0) << 8) |
      (buf[i + 3] ?? 0);
    sum = (sum + (word >>> 0)) >>> 0;
  }
  return sum >>> 0;
}

function pad4(buf) {
  const rem = buf.length % 4;
  if (rem === 0) return buf;
  return Buffer.concat([buf, Buffer.alloc(4 - rem)]);
}

function encodeSimpleGlyph(contours) {
  if (contours.length === 0) {
    return { buf: Buffer.alloc(0), xMin: 0, yMin: 0, xMax: 0, yMax: 0, nPts: 0, nContours: 0 };
  }
  let xMin = Infinity;
  let yMin = Infinity;
  let xMax = -Infinity;
  let yMax = -Infinity;
  const endPts = [];
  const allPts = [];
  for (const c of contours) {
    for (const [x, y] of c) {
      if (x < xMin) xMin = x;
      if (y < yMin) yMin = y;
      if (x > xMax) xMax = x;
      if (y > yMax) yMax = y;
      allPts.push([x, y]);
    }
    endPts.push(allPts.length - 1);
  }
  const nContours = contours.length;
  const nPts = allPts.length;
  // 10 (header) + nContours*2 (endPts) + 2 (instLen) + nPts (flags) + nPts*2 (dx) + nPts*2 (dy)
  const rawSize = 10 + nContours * 2 + 2 + nPts * 5;
  const paddedSize = Math.ceil(rawSize / 4) * 4;
  const w = new BinWriter(paddedSize);
  w.i16(nContours);
  w.i16(xMin);
  w.i16(yMin);
  w.i16(xMax);
  w.i16(yMax);
  for (const ep of endPts) w.u16(ep);
  w.u16(0); // instructionLength
  for (let i = 0; i < nPts; i++) w.u8(0x01); // ON_CURVE, 16-bit dx & dy
  let px = 0;
  for (const [x] of allPts) {
    w.i16(x - px);
    px = x;
  }
  let py = 0;
  for (const [, y] of allPts) {
    w.i16(y - py);
    py = y;
  }
  return { buf: w.buf, xMin, yMin, xMax, yMax, nPts, nContours };
}

function buildFont() {
  const numGlyphs = GLYPHS.length;
  const encoded = GLYPHS.map((g) => encodeSimpleGlyph(g.contours));

  // Global metrics
  let gXMin = Infinity;
  let gYMin = Infinity;
  let gXMax = -Infinity;
  let gYMax = -Infinity;
  let maxPts = 0;
  let maxContours = 0;
  let advMax = 0;
  let minLsb = Infinity;
  let minRsb = Infinity;
  let xMaxExtent = -Infinity;
  let advSum = 0;

  for (let i = 0; i < numGlyphs; i++) {
    const g = GLYPHS[i];
    const e = encoded[i];
    advSum += g.advanceWidth;
    if (g.advanceWidth > advMax) advMax = g.advanceWidth;
    if (e.nPts > maxPts) maxPts = e.nPts;
    if (e.nContours > maxContours) maxContours = e.nContours;
    if (e.nPts > 0) {
      if (e.xMin < gXMin) gXMin = e.xMin;
      if (e.yMin < gYMin) gYMin = e.yMin;
      if (e.xMax > gXMax) gXMax = e.xMax;
      if (e.yMax > gYMax) gYMax = e.yMax;
      const lsb = e.xMin;
      const rsb = g.advanceWidth - e.xMax;
      if (lsb < minLsb) minLsb = lsb;
      if (rsb < minRsb) minRsb = rsb;
      if (e.xMax > xMaxExtent) xMaxExtent = e.xMax;
    }
  }
  if (!Number.isFinite(gXMin)) {
    gXMin = 0;
    gYMin = 0;
    gXMax = 500;
    gYMax = 700;
    minLsb = 0;
    minRsb = 0;
    xMaxExtent = 500;
  }

  // 1. glyf + loca
  const glyfChunks = [];
  const locaW = new BinWriter((numGlyphs + 1) * 4);
  let glyfOffset = 0;
  for (let i = 0; i < numGlyphs; i++) {
    locaW.u32(glyfOffset);
    const b = encoded[i].buf;
    if (b.length > 0) {
      glyfChunks.push(b);
      glyfOffset += b.length;
    }
  }
  locaW.u32(glyfOffset);
  const glyfTable = pad4(Buffer.concat(glyfChunks));
  const locaTable = locaW.buf;

  // 2. hmtx
  const hmtxW = new BinWriter(numGlyphs * 4);
  for (let i = 0; i < numGlyphs; i++) {
    hmtxW.u16(GLYPHS[i].advanceWidth);
    hmtxW.i16(encoded[i].nPts > 0 ? encoded[i].xMin : 0);
  }
  const hmtxTable = hmtxW.buf;

  // 3. head (54 bytes + 2 pad -> 56 bytes in SFNT, unpadded length = 54)
  const headW = new BinWriter(54);
  headW.u16(1); // majorVersion
  headW.u16(0); // minorVersion
  headW.u32(0x00010000); // fontRevision 1.0
  headW.u32(0); // checkSumAdjustment placeholder
  headW.u32(0x5f0f3cf5); // magicNumber
  headW.u16(0x000b); // flags
  headW.u16(1000); // unitsPerEm
  headW.u32(0);
  headW.u32(3800000000); // created
  headW.u32(0);
  headW.u32(3800000000); // modified
  headW.i16(gXMin);
  headW.i16(gYMin);
  headW.i16(gXMax);
  headW.i16(gYMax);
  headW.u16(0); // macStyle
  headW.u16(8); // lowestRecPPEM
  headW.i16(2); // fontDirectionHint
  headW.i16(1); // indexToLocFormat = 1 (long 32-bit offsets)
  headW.i16(0); // glyphDataFormat
  const headTableRaw = headW.buf;

  // 4. hhea (36 bytes)
  const hheaW = new BinWriter(36);
  hheaW.u16(1);
  hheaW.u16(0);
  hheaW.i16(820); // ascender
  hheaW.i16(-180); // descender
  hheaW.i16(120); // lineGap
  hheaW.u16(advMax);
  hheaW.i16(minLsb);
  hheaW.i16(minRsb);
  hheaW.i16(xMaxExtent);
  hheaW.i16(1); // caretSlopeRise
  hheaW.i16(0); // caretSlopeRun
  hheaW.i16(0); // caretOffset
  hheaW.i16(0);
  hheaW.i16(0);
  hheaW.i16(0);
  hheaW.i16(0);
  hheaW.i16(0); // metricDataFormat
  hheaW.u16(numGlyphs); // numberOfHMetrics
  const hheaTable = hheaW.buf;

  // 5. maxp (32 bytes, version 1.0)
  const maxpW = new BinWriter(32);
  maxpW.u32(0x00010000);
  maxpW.u16(numGlyphs);
  maxpW.u16(maxPts);
  maxpW.u16(maxContours);
  maxpW.u16(0);
  maxpW.u16(0);
  maxpW.u16(2); // maxZones
  maxpW.u16(0);
  maxpW.u16(0);
  maxpW.u16(0);
  maxpW.u16(0);
  maxpW.u16(0);
  maxpW.u16(0);
  maxpW.u16(0);
  maxpW.u16(0);
  const maxpTable = maxpW.buf;

  // 6. OS/2 (version 4, 96 bytes)
  const os2W = new BinWriter(96);
  os2W.u16(4); // version
  os2W.i16(Math.round(advSum / numGlyphs)); // xAvgCharWidth
  os2W.u16(400); // usWeightClass
  os2W.u16(5); // usWidthClass
  os2W.u16(0); // fsType (Installable)
  os2W.i16(650); // ySubscriptXSize
  os2W.i16(600); // ySubscriptYSize
  os2W.i16(0); // ySubscriptXOffset
  os2W.i16(140); // ySubscriptYOffset
  os2W.i16(650); // ySuperscriptXSize
  os2W.i16(600); // ySuperscriptYSize
  os2W.i16(0); // ySuperscriptXOffset
  os2W.i16(480); // ySuperscriptYOffset
  os2W.i16(50); // yStrikeoutSize
  os2W.i16(260); // yStrikeoutPosition
  os2W.i16(0); // sFamilyClass
  for (const p of [2, 0, 5, 3, 0, 0, 0, 0, 0, 0]) os2W.u8(p); // panose
  os2W.u32(0x00000001); // ulUnicodeRange1: Basic Latin
  os2W.u32(0x00000000);
  os2W.u32(0x10000000); // ulUnicodeRange3: Private Use Area (bit 60 -> bit 28 of word 3)
  os2W.u32(0x00000000);
  os2W.ascii('HRMS'); // achVendID
  os2W.u16(0x00c0); // fsSelection: REGULAR (0x40) | USE_TYPO_METRICS (0x80)
  os2W.u16(0x0020); // usFirstCharIndex
  os2W.u16(0xe137); // usLastCharIndex
  os2W.i16(820); // sTypoAscender
  os2W.i16(-180); // sTypoDescender
  os2W.i16(120); // sTypoLineGap
  os2W.u16(880); // usWinAscent
  os2W.u16(200); // usWinDescent
  os2W.u32(1); // ulCodePageRange1 (Latin 1)
  os2W.u32(0); // ulCodePageRange2
  os2W.i16(560); // sxHeight
  os2W.i16(760); // sCapHeight
  os2W.u16(0); // usDefaultChar
  os2W.u16(0x0020); // usBreakChar
  os2W.u16(0); // usMaxContext
  const os2Table = os2W.buf;

  // 7. cmap (Format 4 referenced by platform 0/3 and 3/1)
  const mappings = [];
  for (let gid = 0; gid < numGlyphs; gid++) {
    for (const cp of GLYPHS[gid].codePoints) {
      mappings.push([cp, gid]);
    }
  }
  mappings.sort((a, b) => a[0] - b[0]);

  const segments = [];
  for (const [cp, gid] of mappings) {
    const prev = segments[segments.length - 1];
    if (prev && cp === prev.end + 1 && gid === prev.startGid + (cp - prev.start)) {
      prev.end = cp;
    } else {
      segments.push({ start: cp, end: cp, startGid: gid });
    }
  }
  segments.push({ start: 0xffff, end: 0xffff, startGid: 0, sentinel: true });

  const segCount = segments.length;
  const segCountX2 = segCount * 2;
  const log2Seg = Math.floor(Math.log2(segCount));
  const searchRange = 2 * (1 << log2Seg);
  const entrySelector = log2Seg;
  const rangeShift = segCountX2 - searchRange;

  const fmt4Len = 16 + segCount * 8;
  const cmapHeaderLen = 4 + 2 * 8; // 20 bytes
  const cmapW = new BinWriter(cmapHeaderLen + fmt4Len);
  cmapW.u16(0); // version
  cmapW.u16(2); // numTables
  cmapW.u16(0);
  cmapW.u16(3);
  cmapW.u32(cmapHeaderLen);
  cmapW.u16(3);
  cmapW.u16(1);
  cmapW.u32(cmapHeaderLen);

  // Format 4 subtable
  cmapW.u16(4); // format
  cmapW.u16(fmt4Len);
  cmapW.u16(0); // language
  cmapW.u16(segCountX2);
  cmapW.u16(searchRange);
  cmapW.u16(entrySelector);
  cmapW.u16(rangeShift);
  for (const s of segments) cmapW.u16(s.end);
  cmapW.u16(0); // reservedPad
  for (const s of segments) cmapW.u16(s.start);
  for (const s of segments) {
    const delta = s.sentinel ? 1 : (s.startGid - s.start) & 0xffff;
    cmapW.i16(delta > 0x7fff ? delta - 0x10000 : delta);
  }
  for (let i = 0; i < segCount; i++) cmapW.u16(0); // idRangeOffset
  const cmapTableRaw = cmapW.buf;

  // 8. name (Platform 3, Encoding 1, Lang 0x0409, Name IDs 1..6)
  const nameEntries = [
    [1, 'ShaganCuneiform'],
    [2, 'Regular'],
    [3, 'ShaganCuneiform-1.0'],
    [4, 'ShaganCuneiform Regular'],
    [5, 'Version 1.000'],
    [6, 'ShaganCuneiform-Regular']
  ];
  const encodedStrings = nameEntries.map(([id, text]) => {
    const b = Buffer.alloc(text.length * 2);
    for (let i = 0; i < text.length; i++) {
      b.writeUInt16BE(text.charCodeAt(i), i * 2);
    }
    return { id, b };
  });
  const strStorageLen = encodedStrings.reduce((acc, s) => acc + s.b.length, 0);
  const nameHdrLen = 6 + nameEntries.length * 12;
  const nameW = new BinWriter(nameHdrLen + strStorageLen);
  nameW.u16(0); // format
  nameW.u16(nameEntries.length);
  nameW.u16(nameHdrLen); // stringOffset
  let strOff = 0;
  for (const s of encodedStrings) {
    nameW.u16(3); // platformID
    nameW.u16(1); // encodingID
    nameW.u16(0x0409); // languageID
    nameW.u16(s.id);
    nameW.u16(s.b.length);
    nameW.u16(strOff);
    strOff += s.b.length;
  }
  for (const s of encodedStrings) nameW.bytes(s.b);
  const nameTableRaw = nameW.buf;

  // 9. post (Version 3.0, 32 bytes)
  const postW = new BinWriter(32);
  postW.u32(0x00030000);
  postW.u32(0); // italicAngle
  postW.i16(-100); // underlinePosition
  postW.i16(50); // underlineThickness
  postW.u32(0); // isFixedPitch
  postW.u32(0);
  postW.u32(0);
  postW.u32(0);
  postW.u32(0);
  const postTable = postW.buf;

  // Assemble SFNT sorted strictly by ASCII tag
  const tables = [
    { tag: 'OS/2', raw: os2Table },
    { tag: 'cmap', raw: cmapTableRaw },
    { tag: 'glyf', raw: glyfTable },
    { tag: 'head', raw: headTableRaw },
    { tag: 'hhea', raw: hheaTable },
    { tag: 'hmtx', raw: hmtxTable },
    { tag: 'loca', raw: locaTable },
    { tag: 'maxp', raw: maxpTable },
    { tag: 'name', raw: nameTableRaw },
    { tag: 'post', raw: postTable }
  ].sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));

  const numTables = tables.length;
  const log2Tables = Math.floor(Math.log2(numTables));
  const sfntSearchRange = (1 << log2Tables) * 16;
  const sfntEntrySelector = log2Tables;
  const sfntRangeShift = numTables * 16 - sfntSearchRange;

  const dirEnd = 12 + numTables * 16;
  let cursor = dirEnd;
  for (const t of tables) {
    t.padded = pad4(t.raw);
    t.offset = cursor;
    t.length = t.raw.length;
    t.checkSum = calcChecksum(t.padded);
    cursor += t.padded.length;
  }

  const out = Buffer.alloc(cursor);
  out.writeUInt32BE(0x00010000, 0);
  out.writeUInt16BE(numTables, 4);
  out.writeUInt16BE(sfntSearchRange, 6);
  out.writeUInt16BE(sfntEntrySelector, 8);
  out.writeUInt16BE(sfntRangeShift, 10);

  let dirPos = 12;
  let headOffset = 0;
  for (const t of tables) {
    out.write(t.tag, dirPos, 4, 'ascii');
    out.writeUInt32BE(t.checkSum, dirPos + 4);
    out.writeUInt32BE(t.offset, dirPos + 8);
    out.writeUInt32BE(t.length, dirPos + 12);
    dirPos += 16;
    t.padded.copy(out, t.offset);
    if (t.tag === 'head') headOffset = t.offset;
  }

  const wholeCheckSum = calcChecksum(out);
  const checkSumAdjustment = (0xb1b0afba - wholeCheckSum) >>> 0;
  out.writeUInt32BE(checkSumAdjustment, headOffset + 8);

  return out;
}

const fontBuf = buildFont();
fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
fs.writeFileSync(OUT_PATH, fontBuf);
console.log(
  `Generated ${OUT_PATH} (${fontBuf.length} bytes, ${GLYPHS.length} glyphs: .notdef, space, 16 logograms, 26 letters, 10 numerals, 4 dividers)`
);
