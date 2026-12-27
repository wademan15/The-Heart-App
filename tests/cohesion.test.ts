import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Cohesion ratchet (docs/COHESION_CONTRACT.md).
 *
 * Instrument pictures should take their colors from the active theme. Most still use
 * fixed color codes, so these limits only stop the count from growing. Lower them
 * after a cleanup; never raise them.
 */
const MAX_FIXED_COLORS_IN_MODULES = 1228;
const MAX_TEXT_UNDER_10PX = 107;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .filter(f => /\.tsx?$/.test(f))
    .map(f => path.join(ROOT, dir, f));
}

function countMatches(files: string[], pattern: RegExp): number {
  return files.reduce((n, f) => n + (fs.readFileSync(f, 'utf8').match(pattern)?.length ?? 0), 0);
}

test('Fixed color codes in instrument modules do not grow', () => {
  const count = countMatches(sourceFiles('components/modules'), /#[0-9a-f]{6}\b/gi);
  assert.ok(count > 0, 'the scan must find the module files');
  assert.ok(
    count <= MAX_FIXED_COLORS_IN_MODULES,
    `${count} fixed colors, limit ${MAX_FIXED_COLORS_IN_MODULES}. Use getActiveThemeCanvasPalette() instead.`
  );
});

test('Text smaller than 10 px does not grow', () => {
  const count = countMatches(sourceFiles('components'), /text-\[[0-9](?:\.[0-9]+)?px\]/g);
  assert.ok(count <= MAX_TEXT_UNDER_10PX, `${count} uses of text under 10 px, limit ${MAX_TEXT_UNDER_10PX}.`);
});

test('Agents are pointed at the cohesion contract', () => {
  assert.match(fs.readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8'), /docs\/COHESION_CONTRACT\.md/);
});

test('Beat sounds fade in instead of starting sharply', () => {
  // The Alien engine is checked by ear and by its own tests while its soundscapes are being built.
  const files = sourceFiles('services').filter(f => !f.endsWith('alienAudioEngine.ts'));
  for (const f of files) {
    const sharp = fs.readFileSync(f, 'utf8').match(/RampToValueAtTime\([^;]*\+ 0\.00\d+\)/g) ?? [];
    assert.deepEqual(sharp, [], `${path.basename(f)}: a sound reaches full volume in under 10 ms`);
  }
});
