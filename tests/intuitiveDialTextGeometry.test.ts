import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drawSonicSteadinessDialCanvas } from '../components/modules/sonic/sonicIntuitiveCanvas.ts';
import { drawPlanetaryAlignmentDialCanvas } from '../components/modules/planetary/planetaryIntuitiveCanvas.ts';
import { drawHarmonicsSweetnessDialCanvas } from '../components/modules/harmonics/harmonicsIntuitiveCanvas.ts';
import { drawBentovClarityDialCanvas } from '../components/modules/bentov/bentovIntuitiveCanvas.ts';
import { drawInteroSenseDialCanvas } from '../components/modules/interoception/interoceptionIntuitiveCanvas.ts';
import { drawTimeDilationDialCanvas } from '../components/modules/timeDilation/timeDilationIntuitiveCanvas.ts';
import { drawPreStimulusReadinessDialCanvas } from '../components/modules/prestimulus/prestimulusIntuitiveCanvas.ts';
import { drawHvmbSpiralDialCanvas } from '../components/modules/hvmb/hvmbIntuitiveCanvas.ts';
import { drawMcgFieldDialCanvas } from '../components/modules/mcg/mcgIntuitiveCanvas.ts';
import { drawHeartDnaDialCanvas } from '../components/modules/heartDna/heartDnaIntuitiveCanvas.ts';
import { drawBioinfoAlignmentDialCanvas } from '../components/modules/bioinfo/bioinfoIntuitiveCanvas.ts';
import { drawCalmJournalDialCanvas } from '../components/modules/coherenceMemory/coherenceMemoryIntuitiveCanvas.ts';
import { drawTwoHeartSyncDialCanvas } from '../components/modules/dyadicSync/dyadicSyncIntuitiveCanvas.ts';
import { drawSpaceWeatherDialCanvas } from '../components/modules/spaceWeather/spaceWeatherIntuitiveCanvas.ts';
import { drawTelemetryDialCanvas } from '../components/modules/telemetry/telemetryIntuitiveCanvas.ts';
import { drawDiagnosticsDialCanvas } from '../components/modules/diagnostics/diagnosticsIntuitiveCanvas.ts';
import {
  DIAL_GEOMETRY,
  computeSafeChordWidth,
  estimateSvgCaptionWidth,
  formatDialCaption
} from '../services/dialCaption.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const MODULES_DIR = path.join(ROOT, 'components/modules');

interface RecordedText {
  text: string;
  x: number;
  y: number;
  maxWidth?: number;
  fontSize: number;
  textAlign: string;
  textBaseline: string;
}

interface RecordedArc {
  x: number;
  y: number;
  radius: number;
  startAngle: number;
  endAngle: number;
}

function parseFontSizePx(font: string): number {
  const m = font.match(/(\d+(?:\.\d+)?)px/);
  return m ? parseFloat(m[1]) : 12;
}

function estimateTextWidth(text: string, fontSize: number): number {
  let w = 0;
  for (const ch of text) {
    if (ch === ' ') w += 0.34 * fontSize;
    else if (ch === '-' || ch === '.' || ch === ':') w += 0.38 * fontSize;
    else if (ch === '%' || ch === 'M' || ch === 'W') w += 0.85 * fontSize;
    else if (/[0-9A-Z]/.test(ch)) w += 0.62 * fontSize;
    else w += 0.54 * fontSize;
  }
  return w;
}

function createMockCtx() {
  const texts: RecordedText[] = [];
  const arcs: RecordedArc[] = [];
  const state = {
    font: '10px sans-serif',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    globalAlpha: 1
  };
  const noop = () => {};
  const ctx = {
    get font() { return state.font; },
    set font(v: string) { state.font = v; },
    get textAlign() { return state.textAlign; },
    set textAlign(v: string) { state.textAlign = v; },
    get textBaseline() { return state.textBaseline; },
    set textBaseline(v: string) { state.textBaseline = v; },
    get fillStyle() { return state.fillStyle; },
    set fillStyle(v: string) { state.fillStyle = v; },
    get strokeStyle() { return state.strokeStyle; },
    set strokeStyle(v: string) { state.strokeStyle = v; },
    get lineWidth() { return state.lineWidth; },
    set lineWidth(v: number) { state.lineWidth = v; },
    get lineCap() { return state.lineCap; },
    set lineCap(v: string) { state.lineCap = v; },
    get globalAlpha() { return state.globalAlpha; },
    set globalAlpha(v: number) { state.globalAlpha = v; },
    clearRect: noop,
    beginPath: noop,
    closePath: noop,
    stroke: noop,
    fill: noop,
    save: noop,
    restore: noop,
    setLineDash: noop,
    arc(x: number, y: number, radius: number, startAngle: number, endAngle: number) {
      arcs.push({ x, y, radius, startAngle, endAngle });
    },
    fillText(text: string, x: number, y: number, maxWidth?: number) {
      texts.push({
        text: String(text),
        x,
        y,
        maxWidth,
        fontSize: parseFontSizePx(state.font),
        textAlign: state.textAlign,
        textBaseline: state.textBaseline
      });
    }
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, arcs };
}

function glyphBounds(t: RecordedText) {
  const hasDescender = /[gjpqy]/.test(t.text);
  const top =
    t.textBaseline === 'middle'
      ? t.y - 0.38 * t.fontSize
      : t.textBaseline === 'top'
        ? t.y
        : t.y - 0.74 * t.fontSize;
  const bottom =
    t.textBaseline === 'middle'
      ? t.y + (hasDescender ? 0.60 : 0.38) * t.fontSize
      : t.textBaseline === 'top'
        ? t.y + (hasDescender ? 1.0 : 0.78) * t.fontSize
        : t.y + (hasDescender ? 0.26 : 0.04) * t.fontSize;
  const rawW = estimateTextWidth(t.text, t.fontSize);
  const width = t.maxWidth !== undefined ? Math.min(t.maxWidth, rawW) : rawW;
  return { top, bottom, width, hasDescender };
}

function assertDialGeometry(
  label: string,
  width: number,
  height: number,
  texts: RecordedText[],
  arcs: RecordedArc[]
) {
  const cy = height / 2;
  const fullCircles = arcs.filter(a => Math.abs(Math.abs(a.endAngle - a.startAngle) - Math.PI * 2) < 0.01);
  assert.ok(fullCircles.length >= 1, `${label}: expected concentric full circle ring`);
  const innerRingR = Math.min(...fullCircles.map(a => a.radius));

  assert.ok(texts.length <= 2, `${label}: expected <= 2 lines inside dial ring, got ${texts.length}`);
  assert.ok(texts.length === 2, `${label}: expected 2 lines inside dial ring, got ${texts.length}`);

  const sorted = [...texts].sort((a, b) => a.y - b.y);
  const line1 = sorted[0];
  const line2 = sorted[1];

  // Primary readout above center must never draw words with lowercase descenders [gjpqy]
  assert.equal(
    /[gjpqy]/.test(line1.text),
    false,
    `${label}: Line 1 ("${line1.text}") must not contain descender glyphs [gjpqy]`
  );

  const b1 = glyphBounds(line1);
  const b2 = glyphBounds(line2);
  const gap = b2.top - b1.bottom;
  assert.ok(
    gap >= 8,
    `${label}: vertical gap between "${line1.text}" and "${line2.text}" is ${gap.toFixed(1)}px (< 8px required)`
  );

  for (const [t, b] of [[line1, b1], [line2, b2]] as const) {
    const dy = Math.abs(t.y - cy);
    assert.ok(dy < innerRingR, `${label}: "${t.text}" y offset ${dy.toFixed(1)} exceeds inner ring r=${innerRingR.toFixed(1)}`);
    const chord = 2 * Math.sqrt(Math.max(0, innerRingR * innerRingR - dy * dy));
    assert.ok(
      b.width <= chord - 10,
      `${label}: "${t.text}" width ${b.width.toFixed(1)}px overflows inner ring chord ${chord.toFixed(1)}px (needs >=10px margin)`
    );
  }
}

test('Wave 5 dials enforce 2-line geometry, zero descenders, >=8px air gap, and inner-ring fit (LM-007)', () => {
  const sizes: Array<[number, number]> = [
    [240, 184],
    [300, 200]
  ];
  const pctCases: Array<number | null> = [null, 100];
  const themes = [true, false];

  for (const [w, h] of sizes) {
    for (const pct of pctCases) {
      for (const isDarkMode of themes) {
        const tag = `${w}x${h} pct=${pct} dark=${isDarkMode}`;

        const s = createMockCtx();
        drawSonicSteadinessDialCanvas(s.ctx, w, h, {
          pct,
          tierLabel: pct === null ? 'Ready to Hum' : 'Steady & Smooth',
          tierTone: pct === null ? 'slate' : 'teal',
          targetHz: 136.1,
          activeHum: pct !== null,
          isDarkMode,
          phaseSec: 0
        });
        assertDialGeometry(`Voice Mirror ${tag}`, w, h, s.texts, s.arcs);

        const p = createMockCtx();
        drawPlanetaryAlignmentDialCanvas(p.ctx, w, h, {
          pct,
          tierLabel: pct === null ? 'Listening' : 'In Tune',
          tierTone: pct === null ? 'slate' : 'teal',
          moodLabel: 'Earth Calm',
          ready: pct !== null,
          isDarkMode,
          phaseSec: 0
        });
        assertDialGeometry(`Harmonic Drone ${tag}`, w, h, p.texts, p.arcs);

        const hm = createMockCtx();
        drawHarmonicsSweetnessDialCanvas(hm.ctx, w, h, {
          pct,
          tierLabel: pct === null ? 'Tuning In' : 'Sweet Chord',
          tierTone: pct === null ? 'slate' : 'teal',
          ready: pct !== null,
          isDarkMode,
          phaseSec: 0
        });
        assertDialGeometry(`Heart Music ${tag}`, w, h, hm.texts, hm.arcs);
      }
    }
  }
});

test('Wave 6 dials enforce 2-line geometry, zero descenders, >=8px air gap, and inner-ring fit (LM-007)', () => {
  const sizes: Array<[number, number]> = [
    [240, 184],
    [300, 200]
  ];
  const pctCases: Array<number | null> = [null, 100];
  const themes = [true, false];

  for (const [w, h] of sizes) {
    for (const pct of pctCases) {
      for (const isDarkMode of themes) {
        const tag = `${w}x${h} pct=${pct} dark=${isDarkMode}`;

        const bv = createMockCtx();
        drawBentovClarityDialCanvas(bv.ctx, w, h, {
          pct,
          tierTone: pct === null ? 'slate' : 'teal',
          active: pct !== null,
          isDarkMode,
          phaseSec: 0
        });
        assertDialGeometry(`Chest Pulse Echo ${tag}`, w, h, bv.texts, bv.arcs);

        const it = createMockCtx();
        drawInteroSenseDialCanvas(it.ctx, w, h, {
          pct,
          caption: pct === null ? 'BLIND ROUND' : 'PULSE ACCURACY',
          tierTone: pct === null ? 'slate' : 'teal',
          active: pct !== null,
          isDarkMode,
          phaseSec: 0
        });
        assertDialGeometry(`Heartbeat Sense ${tag}`, w, h, it.texts, it.arcs);

        const td = createMockCtx();
        drawTimeDilationDialCanvas(td.ctx, w, h, {
          pct,
          tierTone: pct === null ? 'slate' : 'amber',
          active: pct !== null,
          isDarkMode,
          phaseSec: 0
        });
        assertDialGeometry(`Time Perception ${tag}`, w, h, td.texts, td.arcs);

        const ps = createMockCtx();
        drawPreStimulusReadinessDialCanvas(ps.ctx, w, h, {
          pct,
          caption: pct === null ? 'HEART HUNCH' : 'CLEAN ROUNDS',
          tierTone: pct === null ? 'slate' : 'teal',
          active: pct !== null,
          isDarkMode,
          phaseSec: 0
        });
        assertDialGeometry(`Heart Hunch Check ${tag}`, w, h, ps.texts, ps.arcs);
      }
    }
  }
});

test('Wave 7 dials enforce 2-line geometry, zero descenders, >=8px air gap, and inner-ring fit (LM-007)', () => {
  const sizes: Array<[number, number]> = [
    [240, 184],
    [300, 200]
  ];
  const pctCases: Array<number | null> = [null, 100];
  const themes = [true, false];

  for (const [w, h] of sizes) {
    for (const pct of pctCases) {
      for (const isDarkMode of themes) {
        const tag = `${w}x${h} pct=${pct} dark=${isDarkMode}`;

        const hv = createMockCtx();
        drawHvmbSpiralDialCanvas(hv.ctx, w, h, {
          pct,
          tierTone: pct === null ? 'slate' : 'teal',
          active: pct !== null,
          isDarkMode,
          phaseSec: 0
        });
        assertDialGeometry(`3D Twisting Heart ${tag}`, w, h, hv.texts, hv.arcs);

        const mc = createMockCtx();
        drawMcgFieldDialCanvas(mc.ctx, w, h, {
          pct,
          tierTone: pct === null ? 'slate' : 'teal',
          active: pct !== null,
          isDarkMode,
          phaseSec: 0
        });
        assertDialGeometry(`Magnetic Field ${tag}`, w, h, mc.texts, mc.arcs);

        const hd = createMockCtx();
        drawHeartDnaDialCanvas(hd.ctx, w, h, {
          pct,
          tierTone: pct === null ? 'slate' : 'teal',
          active: pct !== null,
          isDarkMode,
          phaseSec: 0
        });
        assertDialGeometry(`Harmonic Braid ${tag}`, w, h, hd.texts, hd.arcs);

        const bi = createMockCtx();
        drawBioinfoAlignmentDialCanvas(bi.ctx, w, h, {
          pct,
          tierTone: pct === null ? 'slate' : 'teal',
          active: pct !== null,
          isDarkMode,
          phaseSec: 0
        });
        assertDialGeometry(`Four Heart Views ${tag}`, w, h, bi.texts, bi.arcs);
      }
    }
  }
});

test('Wave 8 dials enforce 2-line geometry, zero descenders, >=8px air gap, and inner-ring fit (LM-007)', () => {
  const sizes: Array<[number, number]> = [
    [240, 184],
    [300, 200]
  ];
  const pctCases: Array<number | null> = [null, 100];
  const themes = [true, false];

  for (const [w, h] of sizes) {
    for (const pct of pctCases) {
      for (const isDarkMode of themes) {
        const tag = `${w}x${h} pct=${pct} dark=${isDarkMode}`;

        const cm = createMockCtx();
        drawCalmJournalDialCanvas(cm.ctx, w, h, {
          pct,
          caption: pct === null ? 'CALM JOURNAL' : 'SETTLED CALM',
          tierTone: pct === null ? 'slate' : 'teal',
          active: pct !== null,
          isDarkMode,
          phaseSec: 0
        });
        assertDialGeometry(`Calm Journal ${tag}`, w, h, cm.texts, cm.arcs);

        const ds = createMockCtx();
        drawTwoHeartSyncDialCanvas(ds.ctx, w, h, {
          pct,
          caption: pct === null ? 'TWO-HEART SYNC' : 'IN-STEP SCORE',
          tierTone: pct === null ? 'slate' : 'teal',
          active: pct !== null,
          isDarkMode,
          phaseSec: 0
        });
        assertDialGeometry(`Two-Heart Sync ${tag}`, w, h, ds.texts, ds.arcs);

        const sw = createMockCtx();
        drawSpaceWeatherDialCanvas(sw.ctx, w, h, {
          pct,
          caption: pct === null ? 'EARTH SKY' : 'SKY CALMNESS',
          tierTone: pct === null ? 'slate' : 'teal',
          active: pct !== null,
          isDarkMode,
          phaseSec: 0
        });
        assertDialGeometry(`Space Weather ${tag}`, w, h, sw.texts, sw.arcs);
      }
    }
  }
});

test('Wave 9 Signal Quality & Raw Data dials obey 2-line chord-bounded geometry', () => {
  for (const [w, h] of [[240, 184], [300, 200]] as const) {
    for (const pct of [null, 100] as const) {
      for (const isDarkMode of [true, false] as const) {
        const tag = `${w}x${h} pct=${pct} dark=${isDarkMode}`;

        const tm = createMockCtx();
        drawTelemetryDialCanvas(tm.ctx, w, h, {
          pct,
          caption: pct === null ? 'STRAP CHECK' : 'SIGNAL CLARITY',
          tierTone: pct === null ? 'slate' : 'teal',
          active: pct !== null,
          isDarkMode,
          phaseSec: 0
        });
        assertDialGeometry(`Strap & Signal Quality ${tag}`, w, h, tm.texts, tm.arcs);

        const dg = createMockCtx();
        drawDiagnosticsDialCanvas(dg.ctx, w, h, {
          pct,
          caption: pct === null ? 'RAW NUMBERS' : 'DATA READINESS',
          tierTone: pct === null ? 'slate' : 'teal',
          active: pct !== null,
          isDarkMode,
          phaseSec: 0
        });
        assertDialGeometry(`All Raw Numbers ${tag}`, w, h, dg.texts, dg.arcs);
      }
    }
  }
});

test('No Intuitive dial canvas draws large literal descender words (LM-007 source guard)', () => {
  const dirs = fs.readdirSync(MODULES_DIR, { withFileTypes: true }).filter(d => d.isDirectory());
  for (const d of dirs) {
    const fullDir = path.join(MODULES_DIR, d.name);
    for (const f of fs.readdirSync(fullDir)) {
      if (!f.endsWith('IntuitiveCanvas.ts')) continue;
      const src = fs.readFileSync(path.join(fullDir, f), 'utf8');
      const rel = `components/modules/${d.name}/${f}`;
      // Catch regression patterns like `pct !== null ? ... : 'Ready'` / `'Standby'` / `'Tuning'` on big primary readout
      assert.equal(
        /fillText\([^;\n]*:\s*'(Ready|Standby|Tuning)'/.test(src),
        false,
        `${rel} must not draw descender word Ready/Standby/Tuning as a large primary dial readout (LM-007)`
      );
    }
  }
});

test('SculptedBalanceDial captions never exceed inner ring chord or use ellipsis truncation', () => {
  const safeChord = computeSafeChordWidth(DIAL_GEOMETRY.captionY, DIAL_GEOMETRY.captionFontSize);
  const labels = [
    'SPONTANEOUS COHERENCE',
    'STRONG VAGAL RESERVE',
    'CALM RESTING BALANCE',
    'RESONANT LOCK',
    'TUNING RESONANCE',
    'SYMPATHETIC TILT',
    'EXERTION / ABOVE VT1',
    'HRF PARADOX',
    'SIGNAL SETTLING',
    'ECTOPIC RHYTHM PATTERN',
    'IRREGULAR RHYTHM PATTERN',
    'AWAITING SIGNAL',
    'WARMING UP',
    'Ready to Connect',
    'Natural Flow',
    'Deep Resonance',
    'Finding Your Rhythm',
    'Deep Recovery',
    'Calm & Balanced',
    'Elevated Tension',
    'High Physical Strain',
    'Skipped-Beat Pattern',
    'Irregular Beat Timing',
    'Check Strap Contact',
    'Choppy Rhythm',
    'Breathe In',
    'Breathe Out',
    'Hold Softly',
    'Very Unexpected Extremely Long Status Label'
  ];

  // Scrape every literal stateLabel / plainStateLabel in holisticDashboardDsp.ts
  const dspSrc = fs.readFileSync(path.join(ROOT, 'services/holisticDashboardDsp.ts'), 'utf8');
  for (const m of dspSrc.matchAll(/(?:plainStateLabel|stateLabel):\s*'([^']+)'/g)) {
    labels.push(m[1]);
  }

  for (const raw of new Set(labels)) {
    const cap = formatDialCaption(raw);
    assert.ok(cap.length > 0, `Caption for "${raw}" must be non-empty`);
    assert.ok(cap.length <= DIAL_GEOMETRY.maxCaptionChars, `Caption "${cap}" for "${raw}" exceeds ${DIAL_GEOMETRY.maxCaptionChars} chars`);
    assert.equal(cap.includes('...'), false, `Caption "${cap}" must never contain ellipsis`);
    const est = estimateSvgCaptionWidth(cap, DIAL_GEOMETRY.captionFontSize, 0.04);
    assert.ok(
      est <= safeChord,
      `Caption "${cap}" for "${raw}" estimated width ${est.toFixed(1)} exceeds safe chord ${safeChord.toFixed(1)}`
    );
  }

  const dialSrc = fs.readFileSync(path.join(ROOT, 'components/shared/SculptedBalanceDial.tsx'), 'utf8');
  assert.equal(/max-w-\[84px\]/.test(dialSrc), false, 'SculptedBalanceDial must not use max-w-[84px] HTML overlay');
  assert.equal(/\btruncate\b/.test(dialSrc), false, 'SculptedBalanceDial must not truncate caption text with CSS ellipsis');
});
