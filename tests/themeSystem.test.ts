import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_DARK_THEME_ID,
  DEFAULT_LIGHT_THEME_ID,
  HEART_THEMES,
  SCALE_STOPS,
  THEME_CATEGORIES,
  contrastRatio,
  getHeartThemeById,
  perceivedBrightness255,
  relativeLuminance,
  rgbTripletToHex
} from '../config/themes.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('Theme registry ships exactly 20 distinct curated themes across 4 balanced collections', () => {
  assert.equal(HEART_THEMES.length, 20, `Expected 20 themes, got ${HEART_THEMES.length}`);

  const ids = new Set(HEART_THEMES.map(t => t.id));
  const names = new Set(HEART_THEMES.map(t => t.name));
  assert.equal(ids.size, 20, 'Theme IDs must be unique');
  assert.equal(names.size, 20, 'Theme names must be unique');

  assert.equal(getHeartThemeById(DEFAULT_DARK_THEME_ID).mode, 'dark');
  assert.equal(getHeartThemeById(DEFAULT_LIGHT_THEME_ID).mode, 'light');

  const darkCount = HEART_THEMES.filter(t => t.mode === 'dark').length;
  const lightCount = HEART_THEMES.filter(t => t.mode === 'light').length;
  assert.equal(darkCount, 12, `Expected 12 dark themes, got ${darkCount}`);
  assert.equal(lightCount, 8, `Expected 8 light themes, got ${lightCount}`);

  assert.equal(THEME_CATEGORIES.length, 4);
  for (const cat of THEME_CATEGORIES) {
    const count = HEART_THEMES.filter(t => t.category === cat.id).length;
    assert.equal(count, 5, `Expected 5 themes in collection ${cat.id}, got ${count}`);
  }
});

test('Theme names, taglines, and ThemeGalleryModal contain zero emojis or wingding symbols', () => {
  const emojiPattern = /\p{Extended_Pictographic}/u;
  const forbiddenSymbols = /[\u25CF\u25CB\u2605\u25C6\u26A1\u2713\u2192\u03A6\u0394\u00D7]/;

  for (const t of HEART_THEMES) {
    assert.ok(t.tagline.trim().length >= 16, `Theme ${t.id} needs a descriptive tagline`);
    assert.equal(emojiPattern.test(`${t.name} ${t.tagline}`), false, `Emoji found in ${t.id}`);
    assert.equal(forbiddenSymbols.test(`${t.name} ${t.tagline}`), false, `Forbidden symbol found in ${t.id}`);
  }

  const gallerySrc = fs.readFileSync(path.join(ROOT, 'components/system/ThemeGalleryModal.tsx'), 'utf8');
  assert.equal(emojiPattern.test(gallerySrc), false, 'ThemeGalleryModal.tsx must contain zero emojis');
  assert.equal(forbiddenSymbols.test(gallerySrc), false, 'ThemeGalleryModal.tsx must contain zero forbidden symbols');
});

test('All 20 themes satisfy monotonic 50->950 scale luminance and WCAG contrast floors', () => {
  for (const t of HEART_THEMES) {
    // 1. Strict monotonic luminance across all 5 color scales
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

    // 2. WCAG contrast ratios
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

    // 3. Canvas luminance matches Day/Night live-qa contract (DARK_IN_DAY floor >= 38)
    const canvasLum = perceivedBrightness255(t.canvas.canvasBg);
    if (t.mode === 'light') {
      assert.ok(
        canvasLum >= 200,
        `Light theme ${t.id} canvasBg (${t.canvas.canvasBg}) brightness=${canvasLum.toFixed(1)} must be >= 200`
      );
    } else {
      assert.ok(
        canvasLum <= 35,
        `Dark theme ${t.id} canvasBg (${t.canvas.canvasBg}) brightness=${canvasLum.toFixed(1)} must be <= 35`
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
