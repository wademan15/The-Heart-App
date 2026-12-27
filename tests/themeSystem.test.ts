import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_DARK_THEME_ID,
  DEFAULT_LIGHT_THEME_ID,
  HEART_THEMES,
  LEGACY_THEME_ID_MAP,
  MATERIAL_CLASSES,
  SCALE_STOPS,
  THEME_CATEGORIES,
  contrastRatio,
  getHeartThemeById,
  perceivedBrightness255,
  readableOn,
  relativeLuminance,
  resolveThemeId,
  rgbTripletToHex
} from '../config/themes.ts';
import { canvasFont } from '../services/themeRuntime.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('Theme registry ships exactly 20 distinct materiality themes across 4 balanced collections', () => {
  assert.equal(HEART_THEMES.length, 20, `Expected 20 themes, got ${HEART_THEMES.length}`);

  const ids = new Set(HEART_THEMES.map(t => t.id));
  const names = new Set(HEART_THEMES.map(t => t.name));
  assert.equal(ids.size, 20, 'Theme IDs must be unique');
  assert.equal(names.size, 20, 'Theme names must be unique');

  assert.equal(DEFAULT_DARK_THEME_ID, 'redwood_hearth');
  assert.equal(DEFAULT_LIGHT_THEME_ID, 'kyoto_sanctuary');
  assert.equal(getHeartThemeById(DEFAULT_DARK_THEME_ID).mode, 'dark');
  assert.equal(getHeartThemeById(DEFAULT_LIGHT_THEME_ID).mode, 'light');

  const darkCount = HEART_THEMES.filter(t => t.mode === 'dark').length;
  const lightCount = HEART_THEMES.filter(t => t.mode === 'light').length;
  assert.equal(darkCount, 11, `Expected 11 dark themes, got ${darkCount}`);
  assert.equal(lightCount, 9, `Expected 9 light themes (incl. hybrid), got ${lightCount}`);

  assert.equal(THEME_CATEGORIES.length, 4);
  for (const cat of THEME_CATEGORIES) {
    const count = HEART_THEMES.filter(t => t.category === cat.id).length;
    assert.equal(count, 5, `Expected 5 themes in collection ${cat.id}, got ${count}`);
  }
});

test('Every theme has a verified WebP backdrop plate under 260 KB and valid material/dial definitions', () => {
  const dialSrc = fs.readFileSync(path.join(ROOT, 'components/shared/SculptedBalanceDial.tsx'), 'utf8');
  const hexPattern = /^#[0-9a-f]{6}$/i;

  for (const t of HEART_THEMES) {
    const assetPath = path.join(ROOT, 'public', t.backdropFile);
    assert.ok(fs.existsSync(assetPath), `Missing backdrop asset for ${t.id}: ${assetPath}`);
    const stat = fs.statSync(assetPath);
    assert.ok(stat.size >= 5_000, `Backdrop ${t.backdropFile} suspiciously small (${stat.size} bytes)`);
    assert.ok(stat.size <= 260_000, `Backdrop ${t.backdropFile} exceeds 260 KB ceiling (${stat.size} bytes)`);

    assert.ok(
      MATERIAL_CLASSES.includes(t.materialClass),
      `Theme ${t.id} uses unknown materialClass: ${t.materialClass}`
    );
    assert.equal(t.canvas.waveStops.length, 3, `Theme ${t.id} must define 3 polychromatic waveStops`);
    for (const stop of t.canvas.waveStops) {
      assert.ok(hexPattern.test(stop), `Theme ${t.id} has invalid waveStop hex: ${stop}`);
    }
    assert.ok(
      dialSrc.includes(`case '${t.dialStyle}':`),
      `SculptedBalanceDial.tsx is missing explicit case for dialStyle '${t.dialStyle}' (${t.id})`
    );
  }
});

test('LEGACY_THEME_ID_MAP cleanly upgrades every Phase 1 theme ID to a valid Phase 3 theme', () => {
  const validIds = new Set(HEART_THEMES.map(t => t.id));
  for (const [legacyId, targetId] of Object.entries(LEGACY_THEME_ID_MAP)) {
    assert.ok(validIds.has(targetId), `Legacy map ${legacyId} -> ${targetId} points to invalid theme`);
    assert.equal(resolveThemeId(legacyId), targetId);
  }
});

test('Theme names, taglines, ThemeGalleryModal, and SculptedBalanceDial contain zero emojis or wingding symbols', () => {
  const emojiPattern = /\p{Extended_Pictographic}/u;
  const forbiddenSymbols = /[\u25CF\u25CB\u2605\u25C6\u26A1\u2713\u2192\u03A6\u0394\u00D7]/;

  for (const t of HEART_THEMES) {
    assert.ok(t.tagline.trim().length >= 16, `Theme ${t.id} needs a descriptive tagline`);
    assert.equal(emojiPattern.test(`${t.name} ${t.tagline}`), false, `Emoji found in ${t.id}`);
    assert.equal(forbiddenSymbols.test(`${t.name} ${t.tagline}`), false, `Forbidden symbol found in ${t.id}`);
  }

  for (const rel of ['components/system/ThemeGalleryModal.tsx', 'components/shared/SculptedBalanceDial.tsx']) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(emojiPattern.test(src), false, `${rel} must contain zero emojis`);
    assert.equal(forbiddenSymbols.test(src), false, `${rel} must contain zero forbidden symbols`);
  }
});

test('All 20 themes satisfy monotonic 50->950 scale luminance and WCAG contrast floors', () => {
  for (const t of HEART_THEMES) {
    for (const [scaleName, scale] of Object.entries(t.scales)) {
      let prevLum = Infinity;
      for (const stop of SCALE_STOPS) {
        const hex = rgbTripletToHex(scale[stop]);
        const lum = relativeLuminance(hex);
        assert.ok(
          lum < prevLum,
          `Theme ${t.id} scale ${scaleName} stop ${stop} (${hex}, lum=${lum.toFixed(4)}) must be darker than previous (${prevLum.toFixed(4)})`
        );
        prevLum = lum;
      }
    }

    const textOnCard = contrastRatio(t.ink.text, t.surfaces.card);
    const textOnBg = contrastRatio(t.ink.text, t.surfaces.bg);
    const btnContrast = contrastRatio(t.accents.primaryOnFill, t.accents.primary);
    assert.ok(
      textOnCard >= 7.0,
      `Theme ${t.id} text on card contrast too low: ${textOnCard.toFixed(2)} (expected >= 7.0)`
    );
    assert.ok(
      textOnBg >= 5.5,
      `Theme ${t.id} text on bg contrast too low: ${textOnBg.toFixed(2)} (expected >= 5.5)`
    );
    assert.ok(
      btnContrast >= 4.5,
      `Theme ${t.id} primaryOnFill on primary contrast too low: ${btnContrast.toFixed(2)} (expected >= 4.5)`
    );

    const canvasLum = perceivedBrightness255(t.canvas.canvasBg);
    if (t.mode === 'light' && !t.oledCharts) {
      assert.ok(
        canvasLum >= 200,
        `Pure light theme ${t.id} canvasBg (${t.canvas.canvasBg}) brightness=${canvasLum.toFixed(1)} must be >= 200`
      );
    } else {
      assert.ok(
        canvasLum <= 35,
        `Dark/OLED theme ${t.id} canvasBg (${t.canvas.canvasBg}) brightness=${canvasLum.toFixed(1)} must be <= 35`
      );
    }
  }
});

test('StyleEditor FACTORY_PRESETS maps directly from all 20 HEART_THEMES', () => {
  const styleEditorSrc = fs.readFileSync(path.join(ROOT, 'components/system/StyleEditor.tsx'), 'utf8');
  assert.match(styleEditorSrc, /FACTORY_PRESETS:\s*UIPreset\[\]\s*=\s*HEART_THEMES\.map/);
  assert.match(styleEditorSrc, /DEFAULT_DARK_THEME_ID/);
  assert.match(styleEditorSrc, /DEFAULT_LIGHT_THEME_ID/);
  assert.match(styleEditorSrc, /Browse All 20 Themes/);
});

test('Small gray words, colored words and white button words read on all 20 themes', () => {
  for (const t of HEART_THEMES) {
    const paper = [t.surfaces.bg, t.surfaces.bgElevated, t.surfaces.card, t.surfaces.cardInner];
    const reads = (what: string, hex: string, on: string) =>
      assert.ok(contrastRatio(hex, on) >= 4.5, `${t.id}: ${what} ${hex} on ${on} is ${contrastRatio(hex, on).toFixed(2)}`);
    for (const [name, scale] of Object.entries(t.scales)) {
      if (name === 'slate') continue;
      reads(`white on ${name}-600`, '#ffffff', rgbTripletToHex(scale[600]));
      if (t.mode === 'light') for (const on of paper) for (const stop of [600, 700] as const) reads(`${name}-${stop}`, rgbTripletToHex(scale[stop]), on);
    }
    if (t.mode === 'light') {
      for (const on of paper) {
        reads('muted text', t.ink.textMuted, on);
        for (const stop of [400, 500, 600] as const) reads(`slate-${stop}`, rgbTripletToHex(t.scales.slate[stop]), on);
      }
    }
  }
});

test('An accent color used as small text is deepened in Day, lightened in Night, and left alone when it already reads', () => {
  const [paper, night] = ['#efe7d9', '#101820'];
  for (const accent of ['#10b981', '#0284c7', '#22d3ee', '#ea580c', '#94a3b8']) {
    assert.ok(contrastRatio(readableOn(accent, paper), paper) >= 4.5, accent);
    assert.ok(contrastRatio(readableOn(accent, night), night) >= 4.5, accent);
  }
  assert.equal(readableOn('#0f3d38', paper), '#0f3d38');
});

test('The palest Day accents are a wash of the theme paper that colored words still read on', () => {
  for (const t of HEART_THEMES.filter(t => t.mode === 'light')) {
    for (const [name, scale] of Object.entries(t.scales)) {
      if (name === 'slate') continue;
      const ratio = contrastRatio(rgbTripletToHex(scale[700]), rgbTripletToHex(scale[50]));
      assert.ok(ratio >= 4.5, `${t.id}: ${name}-700 on ${name}-50 is ${ratio.toFixed(2)}`);
    }
  }
});

test('The goal gold reads on every theme chart', () => {
  for (const t of HEART_THEMES) assert.ok(contrastRatio(t.canvas.goal, t.canvas.canvasBg) >= 4.5, `${t.id}: ${t.canvas.goal}`);
});

test('Font utilities follow the active theme, and canvas text can ask for the same faces', () => {
  const tailwind = fs.readFileSync(path.join(ROOT, 'tailwind.config.js'), 'utf8');
  assert.match(tailwind, /sans: \['var\(--ht-font-body\)'\]/);
  assert.match(tailwind, /mono: \['var\(--ht-font-mono\)'\]/);
  assert.match(canvasFont(11), /^500 11px 'Plus Jakarta Sans'/);
  assert.match(canvasFont(10, 'number', 600), /^600 10px 'JetBrains Mono'/);
});
