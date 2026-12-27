import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HEART_THEMES, contrastRatio } from '../config/themes.ts';
import { buildChartColors, fade } from '../services/chartColors.ts';

const MODULES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../components/modules');

/** Files whose pictures follow the theme. Add each suite here once it is converted. */
const THEMED = [
  /^(Ecg|Pulse|Alternans|CardiacLoop|CarrierWave|ChronoStrata|VagalDynamics|AutonomicCompass|FragmentationLens|Hysteresis|VagalAge|NeuroCapacitance|Mayer|ResonanceTuner|SpectralCoherence|CardioPulmonaryLock|BreathStudio|Resilience|Poincare|DistributionTopology|Lorenz|Recurrence|SyntropyWave|Seismic|SparkThud|VascularTransit|BiomechanicalField|ZeroPoint|SonicMirror|Harmonics|PlanetaryTuner|Telemetry|Diagnostics)Module\.tsx$/,
  /^(ecg|pulse|alternans|loop|carrier|strata|vagal|compass|lens|hysteresis|vagalAge|neuro|reflex|mayer|resonance|spectral|cardiopulmonary|pacer|resilience|poincare|distribution|lorenz|recurrence|syntropy_wave|seismic|spark|vascular|biomechanical|zeropoint|sonic|harmonics|planetary|telemetry|diagnostics)[\\/]/,
  /ProvocativeReflexBattery\.tsx$/
];

test('Chart colors read on every theme, in pictures and on cards', () => {
  for (const theme of HEART_THEMES) {
    for (const on of ['picture', 'card'] as const) {
      const c = buildChartColors(theme, on);
      for (const key of ['heart', 'heartSoft', 'breath', 'neutral', 'attention', 'goal'] as const) {
        assert.ok(contrastRatio(c[key], c.surface) >= 3, `${theme.id} ${on} ${key} ${c[key]} on ${c.surface}`);
      }
      for (const key of ['ink', 'muted', 'heartText', 'heartSoftText', 'breathText', 'attentionText', 'goalText', 'zoneText'] as const) {
        assert.ok(contrastRatio(c[key], c.surface) >= 4.5, `${theme.id} ${on} ${key} ${c[key]} on ${c.surface}`);
      }
      assert.equal(new Set([c.heart, c.heartSoft, c.breath, c.attention]).size, 4, `${theme.id} ${on}: one color, one meaning`);
    }
  }
});

test('fade keeps the color and clamps the opacity', () => {
  assert.equal(fade('#102030', 0.5), 'rgba(16, 32, 48, 0.500)');
  assert.equal(fade('#102030', 4), 'rgba(16, 32, 48, 1.000)');
});

test('Converted instruments hold no fixed colors or fonts', () => {
  const files = fs.readdirSync(MODULES, { recursive: true, encoding: 'utf8' }).filter(f => /\.tsx?$/.test(f) && THEMED.some(re => re.test(f)));
  assert.ok(files.length >= 18);
  for (const f of files) {
    const src = fs.readFileSync(path.join(MODULES, f), 'utf8');
    assert.deepEqual(src.match(/#[0-9a-f]{6}\b|rgba?\(\s*\d*[1-9]\d*\s*,/gi) ?? [], [], `${f}: use getChartColors() instead`);
    assert.doesNotMatch(src, /ctx\.font\s*=/, `${f}: use setChartFont() instead`);
    // Gold only through the person's own goal (instrumentJourney.isAtGoal), never at a fixed score
    assert.doesNotMatch(src, /(?<!\batGoal\s*\?\s*)\b(c|chart|colors)\.goal/, `${f}: gold needs atGoal`);
    for (const tag of src.match(/<CanvasStage\b[\s\S]*?\/>/g) ?? []) assert.match(tag, /\bthemed\b/, `${f}: CanvasStage needs themed`);
  }
});
